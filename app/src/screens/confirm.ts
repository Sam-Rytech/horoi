// Confirm + result screens for actions.
//
// ADD MARGIN  BTCUSDT                       ● LIVE 1s
// ▶ Suggested $450         (1/2 · swipe)
//   OK · uses $450 of $500 room
//   Liq 88,140 → 79,140
// Tap = confirm   Double-tap = back   12s

import type { PreviewOption, PreviewView } from '../../../shared/protocol';
import type { Freshness } from '../g2/freshness';
import type { Screen } from '../g2/screen';
import { lines } from '../g2/text';

export type Choice = 'suggested' | 'requested';

export function optionFor(p: PreviewView, c: Choice): PreviewOption {
  return c === 'requested' && p.requested ? p.requested : p.suggested;
}

export function confirmScreen(p: PreviewView, choice: Choice, fresh: Freshness, sending: boolean): Screen {
  const o = optionFor(p, choice);
  const two = !!p.requested;
  const secs = Math.max(0, Math.ceil((p.expiresAt - Date.now()) / 1000));
  const pager = two ? `   (${choice === 'suggested' ? 1 : 2}/2 · swipe)` : '';
  let foot: string;
  if (sending) foot = 'Sending to Bybit…';
  else if (fresh.locked) foot = `LOCKED · ${fresh.reason}`;
  else if (!o.ok) foot = `Not allowed${two ? ' · swipe for the size that fits' : ''} · Double-tap = back`;
  else foot = `Tap = confirm   Double-tap = back   ${secs}s`;
  return {
    key: 'confirm',
    boxes: [
      { id: 1, name: 'c-title', x: 16, y: 8, w: 400, h: 36, content: p.title },
      { id: 2, name: 'c-badge', x: 420, y: 8, w: 148, h: 36, content: fresh.badge() },
      { id: 3, name: 'c-body', x: 16, y: 52, w: 544, h: 180, capture: true, content: lines(`▶ ${o.label}${pager}`, `  ${o.ruleCheck}`, ...o.lines.map((l) => '  ' + l)) },
      { id: 4, name: 'c-foot', x: 16, y: 240, w: 544, h: 40, color: 3, content: foot },
    ],
  };
}

export function resultScreen(ok: boolean, message: string, detail?: string): Screen {
  return {
    key: 'result',
    boxes: [
      { id: 1, name: 'r-title', x: 16, y: 16, w: 544, h: 40, content: ok ? 'DONE' : 'NOT DONE' },
      { id: 2, name: 'r-body', x: 16, y: 72, w: 544, h: 150, capture: true, content: lines(message, detail ?? '') },
      { id: 3, name: 'r-foot', x: 16, y: 240, w: 544, h: 40, color: 3, content: 'Tap = back to card' },
    ],
  };
}

export function busyScreen(title: string): Screen {
  return {
    key: 'busy',
    boxes: [{ id: 1, name: 'b-body', x: 16, y: 100, w: 544, h: 80, capture: true, content: lines(title, 'Checking rules and fresh data…') }],
  };
}
