// Normalise raw Even Hub events into gestures.
// Gotcha: CLICK_EVENT = 0 is often dropped by serialisation and arrives as
// `undefined`. A list/text/sys event with no eventType is treated as a tap,
// and that check runs last.

import { MenuItemClickEvent, OsEventTypeList, Sys_ItemEvent, type EvenHubEvent } from '@evenrealities/even_hub_sdk';
import { emitHubEvent, onHubEvent } from './bridge';

export type Gesture =
  | { kind: 'tap' }
  | { kind: 'double' }
  | { kind: 'up' }
  | { kind: 'down' }
  | { kind: 'longpress' }
  | { kind: 'longrelease' }
  | { kind: 'menu'; itemID: number }
  | { kind: 'foreground' }
  | { kind: 'background' }
  | { kind: 'exit' };

export function normalize(e: EvenHubEvent): Gesture | null {
  if (e.menuItemClickEvent && e.menuItemClickEvent.itemID) {
    return { kind: 'menu', itemID: e.menuItemClickEvent.itemID };
  }
  if (e.audioEvent) return null;
  const src = e.listEvent ?? e.textEvent ?? e.sysEvent;
  if (!src) return null;
  if (e.sysEvent?.imuData) return null;

  const t = src.eventType as OsEventTypeList | undefined | null;
  switch (t) {
    case OsEventTypeList.SCROLL_TOP_EVENT:
      return { kind: 'up' };
    case OsEventTypeList.SCROLL_BOTTOM_EVENT:
      return { kind: 'down' };
    case OsEventTypeList.DOUBLE_CLICK_EVENT:
      return { kind: 'double' };
    case OsEventTypeList.FOREGROUND_ENTER_EVENT:
      return { kind: 'foreground' };
    case OsEventTypeList.FOREGROUND_EXIT_EVENT:
      return { kind: 'background' };
    case OsEventTypeList.ABNORMAL_EXIT_EVENT:
    case OsEventTypeList.SYSTEM_EXIT_EVENT:
      return { kind: 'exit' };
    case OsEventTypeList.LONG_PRESS_EVENT:
      return { kind: 'longpress' };
    case OsEventTypeList.LONG_PRESS_RELEASE_EVENT:
      return { kind: 'longrelease' };
    case OsEventTypeList.IMU_DATA_REPORT:
      return null;
  }
  // Checked last: CLICK_EVENT (0) or a missing type.
  if (t === OsEventTypeList.CLICK_EVENT || t === undefined || t === null) return { kind: 'tap' };
  return null;
}

/**
 * Subscribe to gestures. The same physical input can be reported twice
 * (e.g. text + sys event); identical gestures within 80 ms are dropped.
 */
export function onGesture(fn: (g: Gesture) => void): () => void {
  let last = '';
  let lastAt = 0;
  return onHubEvent((e) => {
    const g = normalize(e);
    if (!g) return;
    const key = JSON.stringify(g);
    const now = performance.now();
    if (key === last && now - lastAt < 80) return;
    last = key;
    lastAt = now;
    fn(g);
  });
}

/** Mirror mode: drive the app from a desktop keyboard. */
export function enableKeyboardMirror() {
  window.addEventListener('keydown', (ev) => {
    const map: Record<string, OsEventTypeList | 'menu'> = {
      Enter: OsEventTypeList.CLICK_EVENT,
      Escape: OsEventTypeList.DOUBLE_CLICK_EVENT,
      ArrowUp: OsEventTypeList.SCROLL_TOP_EVENT,
      ArrowDown: OsEventTypeList.SCROLL_BOTTOM_EVENT,
      f: OsEventTypeList.FOREGROUND_ENTER_EVENT,
    };
    if (/^[1-9]$/.test(ev.key)) {
      emitHubEvent({ menuItemClickEvent: new MenuItemClickEvent({ itemID: Number(ev.key) }) });
      return;
    }
    const t = map[ev.key];
    if (t === undefined || t === 'menu') return;
    emitHubEvent({ sysEvent: new Sys_ItemEvent({ eventType: t }) });
  });
}
