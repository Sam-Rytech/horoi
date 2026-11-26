// Shared G2 toolkit — written during the hackathon (23–29 Nov 2026), reused by khwan.
//
// One bridge, one event subscription, fanned out to listeners.
// Outside the Even app (plain browser) the bridge never arrives; after a timeout
// we run in "mirror" mode so screens render into the page for development.

import { waitForEvenAppBridge, type EvenAppBridge, type EvenHubEvent } from '@evenrealities/even_hub_sdk';

type Listener = (e: EvenHubEvent) => void;

let bridge: EvenAppBridge | null = null;
let ready: Promise<EvenAppBridge | null> | null = null;
const listeners = new Set<Listener>();

export function initBridge(timeoutMs = 4000): Promise<EvenAppBridge | null> {
  if (ready) return ready;
  ready = Promise.race([
    waitForEvenAppBridge(),
    new Promise<null>((r) => setTimeout(() => r(null), timeoutMs)),
  ]).then((b) => {
    bridge = b;
    if (b) b.onEvenHubEvent((e) => listeners.forEach((l) => safe(l, e)));
    return b;
  });
  return ready;
}

function safe(l: Listener, e: EvenHubEvent) {
  try {
    l(e);
  } catch (err) {
    console.error('[g2] listener error', err);
  }
}

export function getBridge(): EvenAppBridge | null {
  return bridge;
}

export function isMirrorMode(): boolean {
  return bridge === null;
}

export function onHubEvent(l: Listener): () => void {
  listeners.add(l);
  return () => listeners.delete(l);
}

/** Lets mirror mode (keyboard in a browser) inject events through the same path. */
export function emitHubEvent(e: EvenHubEvent) {
  listeners.forEach((l) => safe(l, e));
}

// ---- storage: Even app storage, falling back to localStorage ----

export async function storageGet(key: string): Promise<string> {
  if (bridge) {
    try {
      return (await bridge.getLocalStorage(key)) ?? '';
    } catch {
      /* fall through */
    }
  }
  try {
    return localStorage.getItem(key) ?? '';
  } catch {
    return '';
  }
}

export async function storageSet(key: string, value: string): Promise<void> {
  if (bridge) {
    try {
      await bridge.setLocalStorage(key, value);
      return;
    } catch {
      /* fall through */
    }
  }
  try {
    localStorage.setItem(key, value);
  } catch {
    /* ignore */
  }
}

/** Exit from the root screen (double-tap). Mode 1 lets the foreground layer decide. */
export async function exitApp() {
  if (bridge) await bridge.shutDownPageContainer(1);
}
