// Main card: room today (hero), live badge, one position, risk/lock footer.
//
// ROOM TODAY  $212 / $500                 ● LIVE 1s
// ━━━━━━━━━━━━━━━━━━━──────
// BTCUSDT LONG 0.05 @ 96,840          1/2
// Mark 96,312   PnL −$26.4
// Liq 88,140  (−8.5%)
// Risk/trade 1.9% of 3% · cooldown off

import type { ActionKind, PositionView, StateView } from '../../../shared/protocol';
import type { Freshness } from '../g2/freshness';
import type { MenuItem } from '../g2/menu';
import type { Screen } from '../g2/screen';
import { bar, lines, money, num, pct, signed } from '../g2/text';

export const MENU_IDS = { addMargin: 1, slBreakeven: 2, cutHalf: 3, close: 4, refresh: 5, addSize: 6 } as const;

/** Menu itemID → action. */
export const MENU_ACTION: Record<number, ActionKind> = {
  [MENU_IDS.addMargin]: 'add_margin',
  [MENU_IDS.addSize]: 'add_size',
  [MENU_IDS.slBreakeven]: 'sl_breakeven',
  [MENU_IDS.cutHalf]: 'cut_half',
  [MENU_IDS.close]: 'close',
};

/** Why an action is locked right now, or null. Freshness first, then position, then rules. */
export function lockReason(s: StateView | null, f: Freshness, kind: ActionKind, posIdx: number): string | null {
  if (f.locked) return f.reason || 'data not fresh';
  if (!s || !s.positions[posIdx]) return 'no open position';
  return s.actionLocks?.[kind] ?? null;
}

/** Price with enough precision to see movement: 96,312 · 3,288.10 · 12.345 · 0.012345 */
export function fmtPrice(p: number): string {
  if (!Number.isFinite(p) || p <= 0) return '—';
  if (p >= 10_000) return num(p, 0);
  if (p >= 100) return num(p, 2);
  if (p >= 1) return num(p, 4);
  return p.toPrecision(5); // tiny-price coins keep 5 significant digits
}

/** Size without pointless decimals: 125,000 · 12.5 · 0.050 */
export function fmtSize(q: number): string {
  if (q >= 1000) return num(q, 0);
  if (q >= 1) return num(q, 2).replace(/\.?0+$/, '');
  return num(q, 3);
}

// Bar characters that fit the 400 px hero box on one line (24 wrapped and forced a scrollbar).
const BAR_W = 19;

function heroText(s: StateView): string {
  if (!s.room) return lines(`EQUITY  ${money(s.equity, 2)}`, bar(1, BAR_W));
  const r = s.room;
  const frac = r.dailyLimit > 0 ? r.room / r.dailyLimit : 0;
  // Over the limit: say so plainly instead of showing a negative room.
  if (r.room <= 0) return lines(`NO ROOM TODAY  over by ${money(-r.room)}`, bar(0, BAR_W));
  return lines(`ROOM TODAY  ${money(r.room)} / ${money(r.dailyLimit)}`, bar(frac, BAR_W));
}

function positionText(p: PositionView | undefined, idx: number, total: number): string {
  if (!p) return lines('No open position', '', 'Open one on Bybit Demo;', 'it appears here live.');
  const pager = total > 1 ? `   ${idx + 1}/${total}` : '';
  return lines(
    `${p.symbol} ${p.side} ${fmtSize(p.size)} @ ${fmtPrice(p.entry)}${pager}`,
    `Mark ${fmtPrice(p.mark)}   PnL ${signed(p.pnl, Math.abs(p.pnl) < 100 ? 2 : 0)}`,
    // Same reading for longs and shorts: how far price can move before liquidation.
    p.liq > 0 ? `Liq ${fmtPrice(p.liq)} · ${pct(Math.abs(p.liqDistPct))} away` : 'Liq none',
    p.stopLoss > 0 ? `SL ${fmtPrice(p.stopLoss)}` : 'SL not set',
  );
}

function footerText(s: StateView, f: Freshness): string {
  if (f.locked) return `LOCKED · ${f.reason}`;
  if (s.locks.length) return `LOCKED · ${s.locks[0]}`;
  if (!s.room) return `Equity ${money(s.equity, 2)} · Hold = actions`;
  // Active cooldowns already arrive as a lock (above); otherwise show risk + how to act.
  return `Risk/trade ${pct(s.room.riskPerTradePct)} of ${pct(s.room.riskCapPct, 0)} · Hold = actions`;
}

export function cardMenu(s: StateView, f: Freshness, posIdx: number): MenuItem[] {
  const l = (k: ActionKind) => lockReason(s, f, k, posIdx) !== null;
  return [
    { id: MENU_IDS.addMargin, label: 'Add margin', locked: l('add_margin') },
    { id: MENU_IDS.addSize, label: 'Add size', locked: l('add_size') },
    { id: MENU_IDS.slBreakeven, label: 'SL to breakeven', locked: l('sl_breakeven') },
    { id: MENU_IDS.cutHalf, label: 'Cut 50%', locked: l('cut_half') },
    { id: MENU_IDS.close, label: 'Close position', locked: l('close') },
    { id: MENU_IDS.refresh, label: 'Refresh' },
  ];
}

export function cardScreen(s: StateView, f: Freshness, idx: number): Screen {
  const p = s.positions[idx];
  return {
    key: 'card',
    boxes: [
      { id: 1, name: 'hero', x: 16, y: 4, w: 400, h: 76, content: heroText(s) },
      { id: 2, name: 'badge', x: 420, y: 8, w: 148, h: 32, content: f.badge() },
      { id: 3, name: 'pos', x: 16, y: 86, w: 544, h: 148, capture: true, content: positionText(p, idx, s.positions.length) },
      { id: 4, name: 'foot', x: 16, y: 240, w: 544, h: 40, color: 3, content: footerText(s, f) },
    ],
    menu: cardMenu(s, f, idx),
  };
}

export function messageScreen(title: string, body: string): Screen {
  return {
    key: 'message',
    boxes: [
      { id: 1, name: 'msg-title', x: 24, y: 24, w: 528, h: 40, content: title },
      { id: 2, name: 'msg-body', x: 24, y: 80, w: 528, h: 180, capture: true, content: body },
    ],
  };
}
