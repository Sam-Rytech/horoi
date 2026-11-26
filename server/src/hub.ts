// Glasses connections: pairing, per-connection seq, snapshots, deltas, heartbeats.

import { randomBytes, randomInt } from 'node:crypto';
import type { WebSocket } from 'ws';
import type { ClientMsg, ServerMsg, StateView } from '../../shared/protocol.js';
import { devices } from './db.js';
import { type Feed, feedHealth } from './feed.js';
import { buildState as buildChatState } from './state.js';

const PAIR_TTL_MS = 10 * 60_000;
const DELTA_MIN_GAP_MS = 250;
const HB_EVERY_MS = 1_000;

interface Conn {
  ws: WebSocket;
  seq: number;
  token?: string;
  chatId?: number;
  pairCode?: string;
  lastRx: number;
  lastTx: number;
}

export class Hub {
  private conns = new Set<Conn>();
  private codes = new Map<string, { conn: Conn; expiresAt: number }>();
  private pendingDelta = false;
  private lastDeltaAt = 0;

  constructor(
    private feed: Feed,
    private buildState: (chatId: number) => StateView = (chatId) => buildChatState(feed, chatId),
  ) {
    feed.on('change', () => this.scheduleDelta());
    setInterval(() => this.heartbeat(), HB_EVERY_MS);
  }

  attach(ws: WebSocket) {
    const conn: Conn = { ws, seq: 0, lastRx: Date.now(), lastTx: 0 };
    this.conns.add(conn);
    ws.on('message', (buf) => {
      conn.lastRx = Date.now();
      let msg: ClientMsg;
      try {
        msg = JSON.parse(buf.toString());
      } catch {
        return;
      }
      this.onMessage(conn, msg).catch((e) => this.send(conn, { t: 'error', code: 'internal', message: String(e?.message ?? e) }));
    });
    ws.on('close', () => {
      this.conns.delete(conn);
      if (conn.pairCode) this.codes.delete(conn.pairCode);
    });
  }

  private async onMessage(conn: Conn, msg: ClientMsg) {
    switch (msg.t) {
      case 'hello': {
        if (msg.deviceToken) {
          const d = devices.get(msg.deviceToken);
          if (!d) return this.send(conn, { t: 'error', code: 'bad_token', message: 'Unknown device, pair again.' });
          conn.token = d.token;
          conn.chatId = d.chat_id;
          devices.touch(d.token);
          return this.sendSnapshot(conn);
        }
        return this.issueCode(conn);
      }
      case 'sync':
        if (!conn.token) return this.issueCode(conn);
        return this.sendSnapshot(conn);
      case 'ping':
        return; // lastRx already updated: that is the heartbeat
      default:
        if (!conn.token) return this.send(conn, { t: 'error', code: 'unpaired', message: 'Pair first.' });
        this.onAuthedMessage?.(conn.chatId!, msg, (m) => this.send(conn, m));
    }
  }

  /** Hook for F2 actions: set by the action pipeline. */
  onAuthedMessage?: (chatId: number, msg: ClientMsg, reply: (m: ServerMsg) => void) => void;

  private issueCode(conn: Conn) {
    if (conn.pairCode) this.codes.delete(conn.pairCode);
    let code = '';
    do code = String(randomInt(0, 1_000_000)).padStart(6, '0');
    while (this.codes.has(code));
    const expiresAt = Date.now() + PAIR_TTL_MS;
    conn.pairCode = code;
    this.codes.set(code, { conn, expiresAt });
    this.send(conn, { t: 'pair', code, expiresAt });
  }

  /** Called by the Telegram bot on `/pair 123456`. Single use, 10 min TTL. */
  claimPair(code: string, chatId: number, label: string): { ok: true } | { ok: false; reason: string } {
    const entry = this.codes.get(code);
    if (!entry || entry.expiresAt < Date.now() || entry.conn.ws.readyState !== entry.conn.ws.OPEN) {
      if (entry) this.codes.delete(code);
      return { ok: false, reason: 'That code is unknown or expired. Check the glasses for the current code.' };
    }
    this.codes.delete(code);
    const conn = entry.conn;
    conn.pairCode = undefined;
    const token = randomBytes(24).toString('base64url');
    devices.add(token, chatId, label);
    conn.token = token;
    conn.chatId = chatId;
    this.send(conn, { t: 'paired', deviceToken: token, label });
    return { ok: true };
  }

  /** Is any glasses session for this chat connected and talking? (F3 alerts) */
  glassesActive(chatId: number, withinMs = 30_000): boolean {
    for (const c of this.conns) if (c.chatId === chatId && Date.now() - c.lastRx < withinMs) return true;
    return false;
  }

  private send(conn: Conn, m: ServerMsg | Omit<Extract<ServerMsg, { seq: number }>, 'seq'>) {
    if (conn.ws.readyState !== conn.ws.OPEN) return;
    const needsSeq = m.t === 'snapshot' || m.t === 'delta' || m.t === 'hb';
    const out = needsSeq ? { ...m, seq: ++conn.seq } : m;
    conn.ws.send(JSON.stringify(out));
    conn.lastTx = Date.now();
  }

  private sendSnapshot(conn: Conn) {
    conn.seq = 0; // snapshot resets the sequence on the client
    const s = this.buildState(conn.chatId!);
    conn.ws.readyState === conn.ws.OPEN && conn.ws.send(JSON.stringify({ t: 'snapshot', seq: 0, serverTs: Date.now(), ...s }));
    conn.lastTx = Date.now();
  }

  private scheduleDelta() {
    if (this.pendingDelta) return;
    const wait = Math.max(0, DELTA_MIN_GAP_MS - (Date.now() - this.lastDeltaAt));
    this.pendingDelta = true;
    setTimeout(() => {
      this.pendingDelta = false;
      this.lastDeltaAt = Date.now();
      // Rules differ per chat; build once per chat, not once per connection.
      const byChat = new Map<number, StateView>();
      for (const c of this.conns) {
        if (!c.token) continue;
        let s = byChat.get(c.chatId!);
        if (!s) byChat.set(c.chatId!, (s = this.buildState(c.chatId!)));
        this.send(c, { t: 'delta', serverTs: Date.now(), ...s });
      }
    }, wait);
  }

  /** Forces a delta to every paired client (e.g. rules changed). */
  pushNow() {
    this.scheduleDelta();
  }

  private heartbeat() {
    const feed = feedHealth(this.feed);
    for (const c of this.conns) {
      if (!c.token) continue;
      if (Date.now() - c.lastTx < HB_EVERY_MS - 50) continue;
      this.send(c, { t: 'hb', serverTs: Date.now(), feed });
    }
  }
}

export function defaultState(feed: Feed): StateView {
  const p = feed.picture();
  return { equity: p.equity, positions: p.positions, room: null, locks: [], actionLocks: {}, feed: feedHealth(feed) };
}
