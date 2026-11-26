// Glasses ⇄ server protocol (JSON over WebSocket). Types only; imported by both sides.
// `seq` increases by 1 per server message on a connection; a gap → client sends
// `sync` and stays locked until the next `snapshot`.

export interface PositionView {
  symbol: string;
  side: 'LONG' | 'SHORT';
  size: number;
  entry: number;
  mark: number;
  pnl: number; // unrealised, USDT
  liq: number; // 0 = none
  liqDistPct: number; // signed % from mark to liq, negative = price must fall
  stopLoss: number; // 0 = none
  isolated: boolean;
}

export interface RoomView {
  dailyLimit: number; // $ allowed to lose today
  used: number; // $ lost so far today (floating incl.)
  room: number; // dailyLimit - used
  startOfDayEquity: number;
  floor: number; // equity floor (max drawdown)
  riskPerTradePct: number; // current worst-case risk of open positions as % of equity
  riskCapPct: number;
  cooldownUntil: number; // epoch ms, 0 = off
}

export interface FeedView {
  ok: boolean;
  reason: string;
  exchangeTs: number; // last exchange data timestamp
}

export type ActionKind = 'add_margin' | 'sl_breakeven' | 'cut_half' | 'close' | 'add_size';

export interface StateView {
  equity: number;
  positions: PositionView[];
  room: RoomView | null;
  locks: string[]; // human-readable lock reasons, empty = actions allowed by rules
  actionLocks: Partial<Record<ActionKind, string | null>>; // per action: reason, null = allowed
  feed: FeedView;
}

/** One choice on the confirm screen (suggested or requested). */
export interface PreviewOption {
  label: string; // "Suggested $450" / "Requested 0.050 BTC"
  ok: boolean; // inside the rules?
  ruleCheck: string; // "OK · room $9,119 → $8,669" / "Over room by $320"
  lines: string[]; // before → after, e.g. "Liq 88,140 → 85,900"
}

export interface PreviewView {
  previewId: string;
  kind: ActionKind;
  symbol: string;
  title: string; // "ADD MARGIN  BTCUSDT"
  suggested: PreviewOption;
  requested: PreviewOption | null; // null when there is only one sensible size
  expiresAt: number;
}

// ---- server → client ----
export type ServerMsg =
  | { t: 'pair'; code: string; expiresAt: number }
  | { t: 'paired'; deviceToken: string; label: string }
  | ({ t: 'snapshot'; seq: number; serverTs: number } & StateView)
  | ({ t: 'delta'; seq: number; serverTs: number } & StateView)
  | { t: 'hb'; seq: number; serverTs: number; feed: FeedView }
  | { t: 'preview'; preview: PreviewView }
  | { t: 'result'; previewId: string; ok: boolean; message: string; detail?: string }
  | { t: 'error'; seq?: number; code: string; message: string };

// ---- client → server ----
export type ClientMsg =
  | { t: 'hello'; deviceToken?: string; app: string; version: string }
  | { t: 'sync' }
  | { t: 'ping' } // glasses heartbeat every 10 s: tells the server the app is open (F3 alerts)
  | { t: 'action.preview'; kind: ActionKind; symbol: string }
  | { t: 'action.confirm'; previewId: string; choice: 'suggested' | 'requested' };
