// Bybit live feed: private demo WS (position, wallet) + mainnet public tickers (mark price).
// Demo WS is private-topics only (gotcha #6), so mark price comes from the public stream.
// REST reload on every (re)connect and every 30 s as a safety net.

import { EventEmitter } from 'node:events';
import WebSocket from 'ws';
import type { PositionView } from '../../../shared/protocol.js';
import { dnsLookup } from '../net.js';
import { type AccountPicture, type Feed, liqDistPct, pnlOf } from '../feed.js';
import { type BybitPosition, BybitRest, type BybitCreds, wsAuthArgs } from './rest.js';

const PRIVATE_URL = process.env.BYBIT_WS_PRIVATE ?? 'wss://stream-demo.bybit.com/v5/private';
const PUBLIC_URL = process.env.BYBIT_WS_PUBLIC ?? 'wss://stream.bybit.com/v5/public/linear';
const HEARTBEAT_SYMBOL = 'BTCUSDT';
const SETTLE_COIN = 'USDT';
const PRIV_PING_MS = 5_000; // private demo WS only talks on change, so ping for liveness
const PRIV_STALE_MS = 12_000; // > 2 missed pongs
const PUB_STALE_MS = 5_000;

// UTA 2.0: position.tradeMode is always 0; isolated margin is an account-level mode.
let accountIsolated = false;

function toView(p: BybitPosition | Record<string, string>, markOverride?: number): PositionView | null {
  const size = Number(p.size);
  if (!size) return null;
  const entry = Number((p as any).avgPrice ?? (p as any).entryPrice);
  const mark = markOverride ?? Number(p.markPrice);
  const side = p.side === 'Sell' ? 'SHORT' : 'LONG';
  const liq = Number(p.liqPrice) || 0;
  const v: PositionView = {
    symbol: String(p.symbol),
    side,
    size,
    entry,
    mark,
    pnl: 0,
    liq,
    liqDistPct: 0,
    stopLoss: Number(p.stopLoss) || 0,
    isolated: accountIsolated || Number((p as any).tradeMode) === 1,
  };
  v.pnl = pnlOf(v, mark);
  v.liqDistPct = liqDistPct(mark, liq);
  return v;
}

export class BybitFeed extends EventEmitter implements Feed {
  readonly name = 'bybit-demo';
  readonly rest: BybitRest;
  private positions = new Map<string, PositionView>();
  private marks = new Map<string, number>();
  private walletBalance = 0;
  private equityFromExchange = 0;
  private exchangeTs = 0;
  private lastPriv = 0; // any private WS message incl. pong
  private lastPub = 0; // any public WS message (BTCUSDT ticker always streams)
  private priv: WebSocket | null = null;
  private pub: WebSocket | null = null;
  private privAuthed = false;
  private pubSubs = new Set<string>();
  private killed = false;
  private losingCloseAt = 0;
  private closedPnlBusy = false;

  constructor(private creds: BybitCreds) {
    super();
    this.rest = new BybitRest(creds);
  }

  async start() {
    await this.reload();
    this.connectPrivate();
    this.connectPublic();
    setInterval(() => this.reload().catch((e) => console.warn('[bybit] reload', e.message)), 30_000);
    await this.checkClosedPnl();
  }

  /** Full REST snapshot of positions + wallet. */
  async reload() {
    const [pos, wal, info] = await Promise.all([
      this.rest.positions(),
      this.rest.wallet(),
      this.rest.call<{ marginMode: string }>('GET', '/v5/account/info'),
    ]);
    accountIsolated = info.marginMode === 'ISOLATED_MARGIN';
    const next = new Map<string, PositionView>();
    for (const p of pos.list) {
      const v = toView(p, this.marks.get(p.symbol));
      if (v) next.set(v.symbol, v);
    }
    this.positions = next;
    const w = wal.list[0];
    if (w) {
      this.applyWallet(w);
    }
    this.exchangeTs = Date.now();
    this.syncPublicSubs();
    this.emit('change');
    void this.checkClosedPnl();
  }

  /** Find the latest losing close (realised PnL < 0) for the cooldown rule. */
  private async checkClosedPnl() {
    if (this.closedPnlBusy) return;
    this.closedPnlBusy = true;
    try {
      const r = await this.rest.call<{ list: { closedPnl: string; updatedTime: string }[] }>('GET', '/v5/position/closed-pnl', {
        category: 'linear',
        limit: 20,
      });
      let latest = this.losingCloseAt;
      for (const c of r.list ?? []) if (Number(c.closedPnl) < 0) latest = Math.max(latest, Number(c.updatedTime));
      if (latest !== this.losingCloseAt) {
        this.losingCloseAt = latest;
        this.emit('change');
      }
    } catch (e) {
      console.warn('[bybit] closed-pnl', (e as Error).message);
    } finally {
      this.closedPnlBusy = false;
    }
  }

  lastLosingCloseAt() {
    return this.losingCloseAt;
  }

  /**
   * Rules apply to the settle coin only (USDT for linear perps), like a prop-firm account.
   * Total account equity would swing with any BTC/ETH/USDC the account also holds.
   */
  private applyWallet(w: { coin?: { coin: string; walletBalance: string; equity: string }[] }) {
    const usdt = w.coin?.find((c) => c.coin === SETTLE_COIN);
    if (!usdt) return;
    this.walletBalance = Number(usdt.walletBalance);
    this.equityFromExchange = Number(usdt.equity);
  }

  private connectPrivate() {
    const ws = new WebSocket(PRIVATE_URL, { lookup: dnsLookup() });
    this.priv = ws;
    this.privAuthed = false;
    let ping: NodeJS.Timeout | undefined;
    ws.on('open', () => {
      ws.send(JSON.stringify({ op: 'auth', args: wsAuthArgs(this.creds.key, this.creds.secret) }));
      ping = setInterval(() => ws.readyState === ws.OPEN && ws.send(JSON.stringify({ op: 'ping' })), PRIV_PING_MS);
    });
    ws.on('message', (buf) => {
      if (this.killed) return;
      const msg = JSON.parse(buf.toString());
      this.lastPriv = Date.now();
      if (msg.op === 'auth') {
        this.privAuthed = !!msg.success;
        if (!msg.success) console.error('[bybit] private auth failed:', msg.ret_msg);
        else {
          ws.send(JSON.stringify({ op: 'subscribe', args: ['position', 'wallet'] }));
          this.reload().catch(() => {});
        }
        return;
      }
      if (msg.topic === 'position') {
        let shrank = false;
        for (const p of msg.data ?? []) {
          if (p.category && p.category !== 'linear') continue;
          const prev = this.positions.get(p.symbol);
          if (prev && Number(p.size) < prev.size) shrank = true;
          const v = toView(p, this.marks.get(p.symbol));
          if (v) this.positions.set(v.symbol, v);
          else this.positions.delete(p.symbol);
        }
        this.exchangeTs = Number(msg.creationTime) || Date.now();
        this.syncPublicSubs();
        this.emit('change');
        // Closed-PnL rows land shortly after the fill.
        // Bybit posts the closed-PnL row a few seconds after the fill: look a few times.
        if (shrank) for (const ms of [1500, 4000, 8000]) setTimeout(() => void this.checkClosedPnl(), ms);
      } else if (msg.topic === 'wallet') {
        const w = msg.data?.[0];
        if (w) {
          this.applyWallet(w);
          this.emit('change');
        }
      }
    });
    ws.on('close', () => {
      clearInterval(ping);
      this.privAuthed = false;
      if (this.priv === ws) setTimeout(() => this.connectPrivate(), 2000);
    });
    ws.on('error', (e) => console.warn('[bybit] private ws', e.message));
  }

  private connectPublic() {
    const ws = new WebSocket(PUBLIC_URL, { lookup: dnsLookup() });
    this.pub = ws;
    this.pubSubs.clear();
    let ping: NodeJS.Timeout | undefined;
    ws.on('open', () => {
      this.syncPublicSubs();
      ping = setInterval(() => ws.readyState === ws.OPEN && ws.send(JSON.stringify({ op: 'ping' })), 15_000);
    });
    ws.on('message', (buf) => {
      if (this.killed) return;
      const msg = JSON.parse(buf.toString());
      this.lastPub = Date.now();
      if (typeof msg.topic === 'string' && msg.topic.startsWith('tickers.')) {
        const mark = Number(msg.data?.markPrice);
        const sym = msg.data?.symbol ?? msg.topic.slice(8);
        if (!mark) return;
        this.marks.set(sym, mark);
        const p = this.positions.get(sym);
        if (p && p.mark !== mark) {
          p.mark = mark;
          p.pnl = pnlOf(p, mark);
          p.liqDistPct = liqDistPct(mark, p.liq);
          this.exchangeTs = Number(msg.ts) || Date.now();
          this.emit('change');
        }
      }
    });
    ws.on('close', () => {
      clearInterval(ping);
      if (this.pub === ws) setTimeout(() => this.connectPublic(), 2000);
    });
    ws.on('error', (e) => console.warn('[bybit] public ws', e.message));
  }

  /** Subscribe tickers for every symbol with an open position. */
  private syncPublicSubs() {
    const ws = this.pub;
    if (!ws || ws.readyState !== ws.OPEN) return;
    // BTCUSDT always: its ticker streams constantly, which proves the public feed is alive.
    const want = [...new Set([HEARTBEAT_SYMBOL, ...this.positions.keys()])].filter((s) => !this.pubSubs.has(s));
    if (!want.length) return;
    ws.send(JSON.stringify({ op: 'subscribe', args: want.map((s) => `tickers.${s}`) }));
    want.forEach((s) => this.pubSubs.add(s));
  }

  picture(): AccountPicture {
    const positions = [...this.positions.values()].map((p) => ({ ...p }));
    const livePnl = positions.reduce((a, p) => a + p.pnl, 0);
    // Wallet balance + live PnL tracks the mark tick-by-tick; fall back to exchange equity.
    const equity = this.walletBalance ? this.walletBalance + livePnl : this.equityFromExchange;
    return { equity, walletBalance: this.walletBalance, positions, exchangeTs: this.exchangeTs };
  }

  lastDataAt() {
    return Math.min(this.lastPriv, this.lastPub);
  }

  health() {
    const now = Date.now();
    const pub = now - this.lastPub;
    const priv = now - this.lastPriv;
    if (pub > PUB_STALE_MS) return { ok: false, reason: `prices silent ${Math.round(pub / 1000)}s` };
    if (priv > PRIV_STALE_MS) return { ok: false, reason: `account feed silent ${Math.round(priv / 1000)}s` };
    return { ok: true, reason: '' };
  }

  connected() {
    return this.privAuthed && this.pub?.readyState === WebSocket.OPEN;
  }

  setKilled(k: boolean) {
    this.killed = k;
  }
}
