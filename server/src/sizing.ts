// Pure sizing math for each action. No I/O; checked in scripts/check-sizing.ts.
//
// Principle: the glasses always show a SUGGESTED choice that fits the rules.
// A REQUESTED choice (what a trader would naively do) is shown next to it only
// when it differs, and can be confirmed only if it also fits.

import type { PositionView } from '../../shared/protocol.js';
import { lossAt, worstCase } from './rules.js';

export interface Instrument {
  tickSize: number;
  qtyStep: number;
  minQty: number;
}

export interface Choice {
  ok: boolean;
  ruleCheck: string;
  lines: string[];
  /** What the executor sends: margin $, stop price or quantity. */
  value: number;
  label: string;
}

export interface Plan {
  title: string;
  suggested: Choice;
  requested: Choice | null;
}

/** Fraction of room actions may use: keeps a 10% buffer against slippage and fees. */
export const ROOM_USE = 0.9;
/** Round-trip taker fees buffer for breakeven (2 × 0.055%). */
export const BE_FEE_BUFFER = 0.0011;
/** Default extra margin a trader reaches for: 5% of the position's notional, in $10 steps (min $10). */
export const defaultAddMargin = (p: PositionView) => Math.max(10, Math.round((p.size * p.mark * 0.05) / 10) * 10);

const dec = (step: number) => Math.max(0, Math.round(-Math.log10(step)));
export const floorStep = (x: number, step: number) => Number((Math.floor(x / step + 1e-9) * step).toFixed(dec(step)));
export const ceilStep = (x: number, step: number) => Number((Math.ceil(x / step - 1e-9) * step).toFixed(dec(step)));
export const fmtQty = (q: number, step: number) => q.toFixed(dec(step));

const usd = (n: number) => (n < 0 ? '−' : '') + '$' + Math.round(Math.abs(n)).toLocaleString('en-US');
const px = (n: number) => (n >= 1000 ? Math.round(n).toLocaleString('en-US') : n.toPrecision(6));
const worstText = (n: number) => (Number.isFinite(n) ? usd(n) : 'unlimited');

/** Estimated isolated liquidation after adding margin: liq moves by margin/size away from mark. */
export function liqAfterMargin(p: PositionView, margin: number): number {
  if (!p.liq) return 0;
  const moved = p.side === 'LONG' ? p.liq - margin / p.size : p.liq + margin / p.size;
  return Math.max(0, moved);
}

export function planAddMargin(p: PositionView, room: number, requested = defaultAddMargin(p)): Plan {
  const title = `ADD MARGIN  ${p.symbol}`;
  // With a stop-loss, the worst case is the stop: more margin does not add loss. Without one,
  // the worst case is liquidation, so every extra dollar of margin is a dollar more at risk.
  const costsRoom = p.stopLoss <= 0;
  const cap = costsRoom ? Math.floor(Math.max(0, room) * ROOM_USE) : Infinity;
  const choice = (m: number, label: string): Choice => {
    const ok = m > 0 && m <= cap;
    const after = liqAfterMargin(p, m);
    return {
      ok,
      value: m,
      label,
      ruleCheck: !costsRoom
        ? 'OK · stop-loss caps the loss'
        : ok
          ? `OK · uses ${usd(m)} of ${usd(room)} room`
          : m <= 0
            ? 'No room today'
            : `Over room by ${usd(m - cap)}`,
      lines: [`Liq ${px(p.liq)} → ${px(after)}`],
    };
  };
  const suggested = Math.min(requested, cap);
  if (suggested >= requested) return { title, suggested: choice(requested, `Add ${usd(requested)}`), requested: null };
  return { title, suggested: choice(suggested, `Suggested ${usd(suggested)}`), requested: choice(requested, `Requested ${usd(requested)}`) };
}

export function breakevenPrice(p: PositionView, tick: number): number {
  return p.side === 'LONG' ? ceilStep(p.entry * (1 + BE_FEE_BUFFER), tick) : floorStep(p.entry * (1 - BE_FEE_BUFFER), tick);
}

export function planSlBreakeven(p: PositionView, inst: Instrument): Plan {
  const be = breakevenPrice(p, inst.tickSize);
  const inProfit = p.side === 'LONG' ? p.mark > be : p.mark < be;
  const before = worstCase(p);
  return {
    title: `SL TO BREAKEVEN  ${p.symbol}`,
    suggested: {
      ok: inProfit,
      value: be,
      label: `Stop ${px(be)}`,
      ruleCheck: inProfit ? 'OK · removes the loss' : `Price not past breakeven ${px(be)} yet`,
      lines: [`SL ${p.stopLoss ? px(p.stopLoss) : 'none'} → ${px(be)}`, `Worst case ${worstText(before.loss)} → $0`],
    },
    requested: null,
  };
}

function reducePlan(p: PositionView, qty: number, inst: Instrument, label: string): Choice {
  const rest: PositionView = { ...p, size: Number((p.size - qty).toFixed(dec(inst.qtyStep))) };
  const before = worstCase(p).loss;
  const after = rest.size > 0 ? worstCase(rest).loss : 0;
  const realised = (p.mark - p.entry) * qty * (p.side === 'LONG' ? 1 : -1);
  return {
    ok: qty >= inst.minQty && qty <= p.size,
    value: qty,
    label,
    ruleCheck: 'OK · reduces risk',
    lines: [
      `Size ${fmtQty(p.size, inst.qtyStep)} → ${fmtQty(rest.size, inst.qtyStep)}`,
      `Worst case ${worstText(before)} → ${worstText(after)}`,
      `Books PnL ${realised >= 0 ? '+' : '−'}${Math.abs(realised) < 10 ? '$' + Math.abs(realised).toFixed(2) : usd(Math.abs(realised))}`,
    ],
  };
}

/**
 * Cut 50%. If half is not enough to bring the worst case inside today's room,
 * suggest the cut that is (the trader can still pick plain 50%).
 */
export function planCut(p: PositionView, inst: Instrument, room: number): Plan {
  const title = `CUT  ${p.symbol}`;
  const half = Math.max(inst.minQty, floorStep(p.size / 2, inst.qtyStep));
  const perUnit = worstCase({ ...p, size: 1 }).loss;
  const budget = Math.max(0, room) * ROOM_USE;
  let suggested = half;
  if (Number.isFinite(perUnit) && perUnit > 0) {
    const keep = floorStep(budget / perUnit, inst.qtyStep);
    suggested = Math.min(p.size, Math.max(half, Number((p.size - keep).toFixed(dec(inst.qtyStep)))));
  }
  if (suggested === half) return { title, suggested: reducePlan(p, half, inst, `Cut 50% (${fmtQty(half, inst.qtyStep)})`), requested: null };
  const pct = Math.round((suggested / p.size) * 100);
  const s = reducePlan(p, suggested, inst, `Suggested ${pct}% (${fmtQty(suggested, inst.qtyStep)})`);
  s.ruleCheck = 'OK · worst case fits room';
  const r = reducePlan(p, half, inst, `Requested 50% (${fmtQty(half, inst.qtyStep)})`);
  r.ruleCheck = 'Allowed · worst case still over room';
  return { title, suggested: s, requested: r };
}

export function planClose(p: PositionView, inst: Instrument): Plan {
  return { title: `CLOSE  ${p.symbol}`, suggested: reducePlan(p, p.size, inst, `Close ${fmtQty(p.size, inst.qtyStep)}`), requested: null };
}

/**
 * Add size: needs a stop-loss (otherwise the worst case is liquidation, which no
 * prop firm allows to be sized). Suggested quantity = the most that keeps the total
 * worst case inside both today's room and the per-trade risk cap.
 */
/**
 * Adding at the current price moves the average entry. If the stop was protecting
 * the position (at or past the old entry) but sits on the wrong side of the NEW
 * entry, hitting it now books a loss. Seen live on 26 Nov: a breakeven stop closed
 * −$0.88 after Add size. Returns a warning line, or null.
 */
export function stopPassedWarning(p: PositionView, addQty: number): string | null {
  if (p.stopLoss <= 0 || addQty <= 0) return null;
  const newEntry = (p.entry * p.size + p.mark * addQty) / (p.size + addQty);
  const long = p.side === 'LONG';
  const wasProtecting = long ? p.stopLoss >= p.entry : p.stopLoss <= p.entry;
  const nowLoses = long ? p.stopLoss < newEntry : p.stopLoss > newEntry;
  // Kept to one glasses line (~48 chars).
  return wasProtecting && nowLoses ? `Stop ${px(p.stopLoss)} ${long ? 'below' : 'above'} new entry ${px(newEntry)}: books a loss` : null;
}

export function planAddSize(
  p: PositionView,
  inst: Instrument,
  room: number,
  equity: number,
  riskCapPct: number,
  requestedQty = p.size,
): Plan {
  const title = `ADD SIZE  ${p.symbol}`;
  if (p.stopLoss <= 0) {
    return {
      title,
      suggested: { ok: false, value: 0, label: 'Set a stop-loss first', ruleCheck: 'No stop: worst case is liquidation', lines: ['Use SL to breakeven, or set a stop on Bybit'] },
      requested: null,
    };
  }
  const perUnit = lossAt({ ...p, size: 1 }, p.stopLoss);
  const current = worstCase(p).loss;
  const budget = Math.min(Math.max(0, room) * ROOM_USE, (equity * riskCapPct) / 100) - current;
  const fits = perUnit > 0 ? floorStep(Math.max(0, budget) / perUnit, inst.qtyStep) : requestedQty;
  const choice = (q: number, label: string): Choice => {
    const ok = q >= inst.minQty && q <= fits;
    const worstAfter = current + q * perUnit;
    const lines = [`Size ${fmtQty(p.size, inst.qtyStep)} → ${fmtQty(p.size + q, inst.qtyStep)}`, `Worst case ${usd(current)} → ${usd(worstAfter)}`];
    const warn = stopPassedWarning(p, q);
    if (warn) lines.push(warn);
    return {
      ok,
      value: q,
      label,
      ruleCheck: ok ? `OK · worst case ${usd(worstAfter)} fits` : q < inst.minQty ? 'No room for more size' : `Over limit by ${usd((q - fits) * perUnit)}`,
      lines,
    };
  };
  const suggested = Math.min(requestedQty, fits);
  if (suggested >= requestedQty) return { title, suggested: choice(requestedQty, `Add ${fmtQty(requestedQty, inst.qtyStep)}`), requested: null };
  return {
    title,
    suggested: choice(suggested, `Suggested +${fmtQty(suggested, inst.qtyStep)}`),
    requested: choice(requestedQty, `Requested +${fmtQty(requestedQty, inst.qtyStep)}`),
  };
}
