// A Feed keeps the latest account picture (equity + positions) and says how fresh it is.
// Implementations: BybitFeed (bybit/streams.ts) and MockFeed (below, for building without keys).

import { EventEmitter } from 'node:events';
import type { PositionView } from '../../shared/protocol.js';

export interface AccountPicture {
  equity: number;
  walletBalance: number;
  positions: PositionView[];
  exchangeTs: number;
}

export interface Feed extends EventEmitter {
  /** 'change' is emitted whenever the picture changes. */
  readonly name: string;
  start(): Promise<void>;
  picture(): AccountPicture;
  /** Wall-clock ms of the last data received from upstream (any topic, incl. pongs). */
  lastDataAt(): number;
  connected(): boolean;
  /** Epoch ms of the most recent close with negative realised PnL (0 = none seen). Drives the cooldown rule. */
  lastLosingCloseAt(): number;
  /** Optional feed-specific health (overrides the generic lastDataAt check). */
  health?(): { ok: boolean; reason: string };
  /** Debug: stop/resume upstream data to prove stale-locking. */
  setKilled(killed: boolean): void;
}

export const FEED_STALE_MS = 5_000;

export function feedHealth(f: Feed): { ok: boolean; reason: string; exchangeTs: number } {
  const ts = f.picture().exchangeTs;
  if (!f.connected()) return { ok: false, reason: 'exchange feed disconnected', exchangeTs: ts };
  if (f.health) return { ...f.health(), exchangeTs: ts };
  const age = Date.now() - f.lastDataAt();
  if (age > FEED_STALE_MS) return { ok: false, reason: `exchange silent ${Math.round(age / 1000)}s`, exchangeTs: ts };
  return { ok: true, reason: '', exchangeTs: ts };
}

export function liqDistPct(mark: number, liq: number): number {
  if (!liq || !mark) return 0;
  return ((liq - mark) / mark) * 100;
}

export function pnlOf(p: Pick<PositionView, 'side' | 'size' | 'entry'>, mark: number): number {
  return (mark - p.entry) * p.size * (p.side === 'LONG' ? 1 : -1);
}

/** Fake BTC long with a random-walk mark price. 1 tick per second. */
export class MockFeed extends EventEmitter implements Feed {
  readonly name = 'mock';
  private killed = false;
  private last = Date.now();
  private walletBalance = 10_000;
  private pos: PositionView = {
    symbol: 'BTCUSDT',
    side: 'LONG',
    size: 0.05,
    entry: 96_840,
    mark: 96_312,
    pnl: 0,
    liq: 88_140,
    liqDistPct: 0,
    stopLoss: 0,
    isolated: true,
  };

  async start() {
    this.recompute();
    setInterval(() => {
      if (this.killed) return;
      this.pos.mark = Math.max(1, this.pos.mark + (Math.random() - 0.5) * 60);
      this.recompute();
      this.last = Date.now();
      this.emit('change');
    }, 1000);
  }

  private recompute() {
    this.pos.pnl = pnlOf(this.pos, this.pos.mark);
    this.pos.liqDistPct = liqDistPct(this.pos.mark, this.pos.liq);
  }

  picture(): AccountPicture {
    return {
      equity: this.walletBalance + this.pos.pnl,
      walletBalance: this.walletBalance,
      positions: this.pos.size > 0 ? [{ ...this.pos }] : [],
      exchangeTs: this.last,
    };
  }
  lastDataAt() {
    return this.last;
  }
  connected() {
    return true;
  }
  lastLosingCloseAt() {
    return 0;
  }
  setKilled(k: boolean) {
    this.killed = k;
  }
}
