// F3: Telegram near-breach alerts (only while the glasses app is closed) and the
// daily report at the 00:00 UTC reset.
//
// Near breach = less than 25% of today's loss room left, OR a position within 3%
// of liquidation. One alert per episode: repeated only after 15 min, or when the
// reason changes. Buttons run the same action pipeline as the glasses.

import type { PositionView, RoomView } from '../../shared/protocol.js';
import { dayStats, type DayStats, db, devices, kv } from './db.js';
import { type Feed, feedHealth } from './feed.js';
import type { Hub } from './hub.js';
import { utcDay } from './rules.js';
import { evaluateFor } from './state.js';

export const ROOM_ALERT_FRAC = 0.25;
export const LIQ_ALERT_PCT = 3;
export const REALERT_MS = 15 * 60_000;
const TICK_MS = 5_000;

export interface Breach {
  kind: 'room' | 'liq';
  symbol: string; // '' for account-wide (room)
  text: string;
}

const usd = (n: number) => (n < 0 ? '−' : '') + '$' + Math.round(Math.abs(n)).toLocaleString('en-US');
const px = (n: number) => (n >= 1000 ? Math.round(n).toLocaleString('en-US') : n.toPrecision(6));

/** Pure: why is this account near a breach? (checked in scripts/check-alerts.ts) */
export function nearBreach(room: RoomView | null, positions: PositionView[]): Breach[] {
  const out: Breach[] = [];
  if (room && room.dailyLimit > 0 && room.room / room.dailyLimit < ROOM_ALERT_FRAC) {
    const pct = Math.max(0, Math.round((room.room / room.dailyLimit) * 100));
    out.push({ kind: 'room', symbol: '', text: `Room today ${usd(room.room)} of ${usd(room.dailyLimit)} (${pct}% left)` });
  }
  for (const p of positions) {
    if (p.liq > 0 && Math.abs(p.liqDistPct) < LIQ_ALERT_PCT) {
      out.push({ kind: 'liq', symbol: p.symbol, text: `${p.symbol} liq ${px(p.liq)} is ${Math.abs(p.liqDistPct).toFixed(1)}% away` });
    }
  }
  return out;
}

export const breachKey = (b: Breach[]) =>
  b
    .map((x) => `${x.kind}:${x.symbol}`)
    .sort()
    .join('|');

/** Which position the alert's buttons act on: the one nearest liquidation, else the largest. */
export function targetPosition(breaches: Breach[], positions: PositionView[]): PositionView | undefined {
  const liq = breaches.find((b) => b.kind === 'liq');
  if (liq) return positions.find((p) => p.symbol === liq.symbol);
  return [...positions].sort((a, b) => b.size * b.mark - a.size * a.mark)[0];
}

export function alertText(breaches: Breach[], room: RoomView | null, p: PositionView | undefined): string {
  return [
    '⚠️ Near breach (glasses closed)',
    ...breaches.map((b) => `• ${b.text}`),
    p ? `${p.symbol} ${p.side} ${p.size} @ ${px(p.entry)} · mark ${px(p.mark)} · PnL ${p.pnl >= 0 ? '+' : '−'}$${Math.abs(p.pnl).toFixed(2)}` : '',
    room && !breaches.some((b) => b.kind === 'room') ? `Room today ${usd(room.room)} of ${usd(room.dailyLimit)}` : '',
    '',
    p ? 'Pick an action. It is previewed and checked against your rules and fresh data first.' : 'No open position to act on.',
  ]
    .filter((l) => l !== '')
    .join('\n');
}

const ACTION_NAMES: Record<string, string> = {
  add_margin: 'Add margin',
  add_size: 'Add size',
  sl_breakeven: 'SL to breakeven',
  cut_half: 'Cut',
  close: 'Close',
};

/** Pure: the daily report text. */
export function reportText(input: {
  day: string;
  startEquity: number | null;
  endEquity: number;
  dailyLimit: number | null;
  stats: DayStats;
  actions: { kind: string; n: number }[];
  final: boolean;
}): string {
  const { day, startEquity, endEquity, dailyLimit, stats, actions } = input;
  const change = startEquity != null ? endEquity - startEquity : null;
  const usedPct = dailyLimit ? Math.round((stats.max_used / dailyLimit) * 100) : null;
  const acts = actions.length ? actions.map((a) => `${ACTION_NAMES[a.kind] ?? a.kind} ×${a.n}`).join(', ') : 'none';
  return [
    `📊 Horoi ${input.final ? 'daily report' : 'today so far'} · ${day} (UTC)`,
    startEquity != null ? `Equity ${usd(startEquity)} → ${usd(endEquity)} (${change! >= 0 ? '+' : '−'}$${Math.abs(change!).toFixed(2)})` : `Equity ${usd(endEquity)}`,
    dailyLimit ? `Max room used ${usd(stats.max_used)} of ${usd(dailyLimit)} (${usedPct}%)` : '',
    `Actions taken: ${acts}`,
    `Actions stopped by rules or stale data: ${stats.blocked}`,
    `Near-breach alerts: ${stats.alerts}`,
    stats.max_used === 0 && dailyLimit ? 'Clean day: no loss against the start-of-day equity.' : '',
  ]
    .filter(Boolean)
    .join('\n');
}

export type AlertButton = { text: string; data: string };
export type SendFn = (chatId: number, text: string, buttons?: AlertButton[][]) => Promise<void>;

export class Alerts {
  private episodes = new Map<number, { key: string; at: number }>();

  constructor(
    private feed: Feed,
    private hub: Hub,
    private send: SendFn,
  ) {}

  start() {
    setInterval(() => void this.tick().catch((e) => console.warn('[alerts]', (e as Error).message)), TICK_MS);
    setInterval(() => void this.dailyReports().catch((e) => console.warn('[report]', (e as Error).message)), 60_000);
    if (!kv.get('last_report_day')) kv.set('last_report_day', utcDay());
  }

  private async tick() {
    if (!feedHealth(this.feed).ok) return; // never alert on stale data
    const day = utcDay();
    const positions = this.feed.picture().positions;
    for (const chatId of devices.chats()) {
      const ev = evaluateFor(this.feed, chatId);
      if (!ev) continue;
      dayStats.noteUsed(day, chatId, ev.room.used);
      if (this.hub.glassesActive(chatId)) {
        this.episodes.delete(chatId); // they can see it on the glasses
        continue;
      }
      const breaches = nearBreach(ev.room, positions);
      if (!breaches.length) {
        this.episodes.delete(chatId);
        continue;
      }
      const key = breachKey(breaches);
      const prev = this.episodes.get(chatId);
      if (prev && prev.key === key && Date.now() - prev.at < REALERT_MS) continue;
      this.episodes.set(chatId, { key, at: Date.now() });
      dayStats.bump(day, chatId, 'alerts');
      const p = targetPosition(breaches, positions);
      const buttons: AlertButton[][] = p
        ? [
            [
              { text: '✂️ Cut 50%', data: `h:p:cut_half:${p.symbol}` },
              { text: '🛡 SL to BE', data: `h:p:sl_breakeven:${p.symbol}` },
            ],
            [{ text: '⛔ Close', data: `h:p:close:${p.symbol}` }],
          ]
        : [];
      await this.send(chatId, alertText(breaches, ev.room, p), buttons);
    }
  }

  /** On the first tick of a new UTC day, report the previous day to every paired chat. */
  private async dailyReports() {
    const today = utcDay();
    const last = kv.get('last_report_day');
    if (!last || last === today) return;
    kv.set('last_report_day', today); // claim first: never double-send
    for (const chatId of devices.chats()) await this.send(chatId, this.report(chatId, last, true));
  }

  /** Report for a UTC day (final at reset, or "so far" for /report). */
  report(chatId: number, day = utcDay(), final = false): string {
    const from = Date.parse(`${day}T00:00:00Z`);
    const sod = sodEquity(day) ?? null;
    const ev = evaluateFor(this.feed, chatId);
    return reportText({
      day,
      startEquity: sod,
      endEquity: this.feed.picture().equity,
      dailyLimit: ev?.room.dailyLimit ?? null,
      stats: dayStats.get(day, chatId),
      actions: dayStats.actionsOk(chatId, from, from + 86_400_000),
      final,
    });
  }
}

/** Start-of-day equity snapshot for a UTC day, if one was taken. */
function sodEquity(day: string): number | undefined {
  return (db.prepare('SELECT equity FROM sod_equity WHERE day = ?').get(day) as { equity: number } | undefined)?.equity;
}
