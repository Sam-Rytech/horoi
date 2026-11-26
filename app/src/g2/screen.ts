// Screen renderer. A Screen is a set of text boxes plus an optional menu.
// - First render ever → createStartUpPageContainer (only once per launch).
// - Layout or menu changed → rebuildPageContainer.
// - Same layout, new text → textContainerUpgrade on changed boxes only (no flicker).
// Exactly one box captures events (isEventCapture: 1).

import {
  CreateStartUpPageContainer,
  RebuildPageContainer,
  StartUpPageCreateResult,
  TextContainerProperty,
  TextContainerUpgrade,
} from '@evenrealities/even_hub_sdk';
import { getBridge } from './bridge';
import { buildMenu, menuKey, type MenuItem } from './menu';
import { guard } from './text';

export const SCREEN_W = 576;
export const SCREEN_H = 288;

export interface TextBox {
  id: number; // containerID, unique per screen, 1..12
  name: string; // containerName
  x: number;
  y: number;
  w: number;
  h: number;
  content: string;
  capture?: boolean;
  border?: number;
  padding?: number;
  /** 0..4 brightness. Omit for the device default (4). */
  color?: number;
}

export interface Screen {
  /** Changing the key forces a rebuild (layout identity). */
  key: string;
  boxes: TextBox[];
  menu?: MenuItem[];
}

let created = false;
let current: { layout: string; menu: string; contents: Map<number, string> } | null = null;
let queue: Promise<void> = Promise.resolve();
let mirrorEl: HTMLElement | null = null;

export function setMirrorElement(el: HTMLElement | null) {
  mirrorEl = el;
}

function layoutKey(s: Screen): string {
  return s.key + '#' + s.boxes.map((b) => `${b.id},${b.x},${b.y},${b.w},${b.h},${b.capture ? 1 : 0}`).join(';');
}

function toContainer(b: TextBox, captureId: number): TextContainerProperty {
  const c = new TextContainerProperty({
    xPosition: b.x,
    yPosition: b.y,
    width: b.w,
    height: b.h,
    containerID: b.id,
    containerName: b.name,
    content: guard(b.content),
    isEventCapture: b.id === captureId ? 1 : 0,
  });
  if (b.border) {
    c.borderWidth = b.border;
    c.borderColor = 4;
  }
  if (b.padding !== undefined) c.paddingLength = b.padding;
  if (b.color !== undefined) c.textColor = b.color;
  return c;
}

/** Render a screen. Calls are serialised so the host never sees overlapping commands. */
export function render(s: Screen): Promise<void> {
  queue = queue.then(() => doRender(s)).catch((e) => console.error('[g2] render failed', e));
  return queue;
}

/** Forget what is on the glasses (e.g. after a cold resume) so the next render rebuilds. */
export function invalidate() {
  current = null;
}

async function doRender(s: Screen) {
  const captures = s.boxes.filter((b) => b.capture);
  if (captures.length !== 1) throw new Error(`screen ${s.key}: exactly one capture box required, got ${captures.length}`);
  const captureId = captures[0].id;

  renderMirror(s);
  const bridge = getBridge();
  if (!bridge) return;

  const layout = layoutKey(s);
  const mkey = menuKey(s.menu);

  if (current && current.layout === layout && current.menu === mkey) {
    let healthy = true;
    for (const b of s.boxes) {
      const content = guard(b.content);
      if (current.contents.get(b.id) === content) continue;
      const ok = await bridge.textContainerUpgrade(
        new TextContainerUpgrade({ containerID: b.id, containerName: b.name, content }),
      );
      if (!ok) {
        // The host lost our containers (seen after the OS menu / app switch). Rebuild below.
        healthy = false;
        break;
      }
      current.contents.set(b.id, content);
    }
    if (healthy) return;
    current = null;
  }

  // Omitting menuObject on rebuild clears the custom menu.
  const page: Partial<CreateStartUpPageContainer> = {
    containerTotalNum: s.boxes.length,
    textObject: s.boxes.map((b) => toContainer(b, captureId)),
  };
  const menu = buildMenu(s.menu ?? []);
  if (menu) page.menuObject = menu;

  current = null; // only set again once the host confirms the page
  let ok = false;
  if (created) ok = await bridge.rebuildPageContainer(new RebuildPageContainer(page));
  if (!ok) {
    // First render, or the host no longer has our page: create it again.
    const r = await bridge.createStartUpPageContainer(new CreateStartUpPageContainer(page));
    ok = r === StartUpPageCreateResult.success;
    if (!ok) throw new Error(`page create/rebuild failed (${r})`);
    created = true;
  }
  current = { layout, menu: mkey, contents: new Map(s.boxes.map((b) => [b.id, guard(b.content)])) };
}

function renderMirror(s: Screen) {
  if (!mirrorEl) return;
  const parts = s.boxes.map((b) => b.content);
  const menu = s.menu?.length ? '\n\n[menu] ' + s.menu.map((m) => `${m.id}:${m.label}${m.locked ? '(locked)' : ''}`).join('  ') : '';
  mirrorEl.textContent = parts.join('\n────────\n') + menu;
}
