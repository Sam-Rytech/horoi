// Rule engine: prop-firm style limits, evaluated on every state push.
//
//   room  = dailyLimit − max(0, startOfDayEquity − equity)   (floating PnL included)
//   floor = startingBalance × (1 − maxDrawdownPct)
//   risk  = worst case of each open position as % of equity:
//           loss if price hits the stop-loss; with no stop-loss, loss at liquidation.
//
// Locks (what actions may do):
//   equity ≤ floor     → everything except Close locked
//   room ≤ 0           → risk-adding locked (Cut / Close / SL stay allowed)
//   cooldown active    → risk-adding locked
//
// Pure functions at the top (unit-checked in scripts/check-rules.ts); persistence below.

import type { ActionKind, PositionView, RoomView } from '../../shared/protocol.js';
export type { ActionKind };
import { db } from './db.js';

export interface RuleConfig {
  dailyLossPct: number; // of start-of-day equity
  maxDrawdownPct: number; // below starting balance
  riskCapPct: number; // per trade, of equity
  cooldownMin: number; // after a losing close
  startingBalance: number; // set at first pairing
}

export const DEFAULT_RULES: Omit<RuleConfig, 'startingBalance'> = {
  dailyLossPct: 5,
  maxDrawdownPct: 10,
  riskCapPct: 3,
  cooldownMin: 10,
};


/** Actions that can increase loss exposure. Add margin counts: it puts more money at risk. */
export const RISK_ADDING: ActionKind[] = ['add_margin', 'add_size'];

export interface Evaluation {
  room: RoomView;
  floor: number;
  belowFloor: boolean;
  locks: string[]; // human-readable, most important first
  locked: Record<ActionKind, string | null>; // reason per action, null = allowed
}

/** Loss (positive $) if the position is closed at `price`. */
export function lossAt(p: Pick<PositionView, 'side' | 'size' | 'mark'>, price: number): number {
  const diff = p.side === 'LONG' ? p.mark - price : price - p.mark;
  return Math.max(0, diff * p.size);
}

/** Worst case from here: to the stop-loss, or to liquidation when there is no stop. */
export function worstCase(p: PositionView): { loss: number; basis: 'stop' | 'liq' | 'none' } {
  if (p.stopLoss > 0) return { loss: lossAt(p, p.stopLoss), basis: 'stop' };
  if (p.liq > 0) return { loss: lossAt(p, p.liq), basis: 'liq' };
  return { loss: Infinity, basis: 'none' };
}

export function evaluate(input: {
  cfg: RuleConfig;
  equity: number;
  startOfDayEquity: number;
  positions: PositionView[];
  cooldownUntil: number;
  now?: number;
}): Evaluation {
  const { cfg, equity, startOfDayEquity, positions, cooldownUntil } = input;
  const now = input.now ?? Date.now();
  const dailyLimit = (startOfDayEquity * cfg.dailyLossPct) / 100;
  const used = Math.max(0, startOfDayEquity - equity);
  const room = dailyLimit - used;
  const floor = cfg.startingBalance * (1 - cfg.maxDrawdownPct / 100);
  const belowFloor = equity <= floor;

  const risks = positions.map((p) => worstCase(p));
  const worst = risks.reduce((a, r) => Math.max(a, r.loss), 0);
  const riskPerTradePct = equity > 0 ? (Number.isFinite(worst) ? (worst / equity) * 100 : 100) : 0;

  const locks: string[] = [];
  const cooling = cooldownUntil > now;
  if (belowFloor) locks.push(`equity below floor $${Math.round(floor).toLocaleString('en-US')}`);
  if (room <= 0) locks.push('no room left today');
  if (cooling) locks.push(`cooldown ${Math.ceil((cooldownUntil - now) / 60_000)}m after a loss`);

  const riskReason = belowFloor ? 'below floor' : room <= 0 ? 'no room today' : cooling ? 'cooldown' : null;
  const locked: Record<ActionKind, string | null> = {
    add_margin: riskReason,
    add_size: riskReason,
    sl_breakeven: belowFloor ? 'below floor: close only' : null,
    cut_half: belowFloor ? 'below floor: close only' : null,
    close: null,
  };

  return {
    room: {
      dailyLimit,
      used,
      room,
      startOfDayEquity,
      floor,
      riskPerTradePct,
      riskCapPct: cfg.riskCapPct,
      cooldownUntil: cooling ? cooldownUntil : 0,
    },
    floor,
    belowFloor,
    locks,
    locked,
  };
}

// ---------------- persistence ----------------

export function utcDay(ts = Date.now()): string {
  return new Date(ts).toISOString().slice(0, 10);
}

export function getRules(chatId: number): RuleConfig | undefined {
  const r = db.prepare('SELECT json FROM rule_config WHERE chat_id = ?').get(chatId) as { json: string } | undefined;
  return r ? (JSON.parse(r.json) as RuleConfig) : undefined;
}

/** Create the default preset on first use; starting balance = equity at that moment. */
export function ensureRules(chatId: number, equity: number): RuleConfig {
  const existing = getRules(chatId);
  if (existing) return existing;
  const cfg: RuleConfig = { ...DEFAULT_RULES, startingBalance: equity };
  saveRules(chatId, cfg);
  return cfg;
}

export function saveRules(chatId: number, cfg: RuleConfig) {
  db.prepare('INSERT INTO rule_config (chat_id, json) VALUES (?, ?) ON CONFLICT(chat_id) DO UPDATE SET json = excluded.json').run(
    chatId,
    JSON.stringify(cfg),
  );
}

/** Start-of-day equity for today (UTC). First observation of the day becomes the snapshot. */
export function startOfDayEquity(equity: number, now = Date.now()): number {
  const day = utcDay(now);
  const r = db.prepare('SELECT equity FROM sod_equity WHERE day = ?').get(day) as { equity: number } | undefined;
  if (r) return r.equity;
  if (!(equity > 0)) return equity;
  db.prepare('INSERT OR IGNORE INTO sod_equity (day, equity, at) VALUES (?, ?, ?)').run(day, equity, now);
  return equity;
}

/** Editable fields for /rules, with sane bounds. */
export const RULE_FIELDS: Record<string, { key: keyof RuleConfig; min: number; max: number; label: string }> = {
  daily: { key: 'dailyLossPct', min: 0.5, max: 20, label: 'Daily loss limit (% of start-of-day equity)' },
  floor: { key: 'maxDrawdownPct', min: 1, max: 50, label: 'Max drawdown floor (% below starting balance)' },
  risk: { key: 'riskCapPct', min: 0.25, max: 10, label: 'Per-trade risk cap (% of equity)' },
  cooldown: { key: 'cooldownMin', min: 0, max: 240, label: 'Cooldown after a losing close (min)' },
};
