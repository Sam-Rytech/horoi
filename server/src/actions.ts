// Action pipeline (server). The glasses never trade directly:
//
//   preview(kind)                     confirm(previewId, choice)
//     feed fresh?                       preview not expired (15 s)? same chat?
//     rules allow this action?          feed still fresh?
//     position exists?                  RE-CHECK position via REST: size/side/avgPrice unchanged?
//     sizing → suggested (+requested)   rules still allow? chosen option inside the rules?
//                                       execute once (orderLinkId = previewId; action_log PK)
//                                       → result + Telegram audit line

import { randomBytes } from 'node:crypto';
import type { ActionKind, PositionView, PreviewOption, PreviewView } from '../../shared/protocol.js';
import { BybitError } from './bybit/rest.js';
import type { BybitFeed } from './bybit/streams.js';
import { dayStats, db } from './db.js';
import { utcDay } from './rules.js';
import { type Feed, feedHealth } from './feed.js';
import { type Choice, fmtQty, type Instrument, type Plan, planAddMargin, planAddSize, planClose, planCut, planSlBreakeven } from './sizing.js';
import { evaluateFor } from './state.js';

const PREVIEW_TTL_MS = 15_000;

interface Pending {
  chatId: number;
  kind: ActionKind;
  symbol: string;
  plan: Plan;
  snap: { size: number; side: string; entry: number };
  expiresAt: number;
}

export type ActionResult = { ok: boolean; message: string; detail?: string };

const LABEL: Record<ActionKind, string> = {
  add_margin: 'Add margin',
  sl_breakeven: 'SL to breakeven',
  cut_half: 'Cut',
  close: 'Close',
  add_size: 'Add size',
};

function toOption(c: Choice): PreviewOption {
  return { label: c.label, ok: c.ok, ruleCheck: c.ruleCheck, lines: c.lines };
}

export class Actions {
  private pending = new Map<string, Pending>();
  private instruments = new Map<string, Instrument>();
  /** Set by the Telegram bot: audit line per executed action. */
  onExecuted?: (chatId: number, text: string) => void;

  constructor(private feed: Feed) {
    setInterval(() => {
      const now = Date.now();
      for (const [id, p] of this.pending) if (p.expiresAt < now - 60_000) this.pending.delete(id);
    }, 30_000);
  }

  private get bybit(): BybitFeed | null {
    return 'rest' in this.feed ? (this.feed as BybitFeed) : null;
  }

  private async instrument(symbol: string): Promise<Instrument> {
    const hit = this.instruments.get(symbol);
    if (hit) return hit;
    const r = await this.bybit!.rest.call<{ list: any[] }>('GET', '/v5/market/instruments-info', { category: 'linear', symbol });
    const i = r.list[0];
    const inst: Instrument = {
      tickSize: Number(i.priceFilter.tickSize),
      qtyStep: Number(i.lotSizeFilter.qtyStep),
      minQty: Number(i.lotSizeFilter.minOrderQty),
    };
    this.instruments.set(symbol, inst);
    return inst;
  }

  /** Shared gate for preview and confirm: fresh data + rules allow this action. */
  private gate(chatId: number, kind: ActionKind): { ok: true; room: number; equity: number; riskCapPct: number } | { ok: false; reason: string } {
    if (!this.bybit) return { ok: false, reason: 'Actions need the Bybit demo feed' };
    const h = feedHealth(this.feed);
    if (!h.ok) return { ok: false, reason: `Data not fresh: ${h.reason}` };
    const ev = evaluateFor(this.feed, chatId);
    if (!ev) return { ok: false, reason: 'No account data yet' };
    const lock = ev.locked[kind];
    if (lock) return { ok: false, reason: `Locked: ${lock}` };
    return { ok: true, room: ev.room.room, equity: this.feed.picture().equity, riskCapPct: ev.room.riskCapPct };
  }

  async preview(chatId: number, kind: ActionKind, symbol: string): Promise<{ ok: true; preview: PreviewView } | { ok: false; reason: string }> {
    const g = this.gate(chatId, kind);
    if (!g.ok) {
      dayStats.bump(utcDay(), chatId, 'blocked'); // the rules or stale data stopped it
      return g;
    }
    const p = this.feed.picture().positions.find((x) => x.symbol === symbol);
    if (!p) return { ok: false, reason: `No open ${symbol} position` };
    const inst = await this.instrument(symbol);
    let plan: Plan;
    switch (kind) {
      case 'add_margin':
        if (!p.isolated) return { ok: false, reason: 'Add margin needs isolated margin' };
        plan = planAddMargin(p, g.room);
        break;
      case 'sl_breakeven':
        plan = planSlBreakeven(p, inst);
        break;
      case 'cut_half':
        plan = planCut(p, inst, g.room);
        break;
      case 'close':
        plan = planClose(p, inst);
        break;
      case 'add_size':
        plan = planAddSize(p, inst, g.room, g.equity, g.riskCapPct);
        break;
    }
    const previewId = 'h' + randomBytes(12).toString('hex'); // 25 chars, valid orderLinkId (≤36)
    const expiresAt = Date.now() + PREVIEW_TTL_MS;
    this.pending.set(previewId, { chatId, kind, symbol, plan, snap: { size: p.size, side: p.side, entry: p.entry }, expiresAt });
    return {
      ok: true,
      preview: {
        previewId,
        kind,
        symbol,
        title: plan.title,
        suggested: toOption(plan.suggested),
        requested: plan.requested ? toOption(plan.requested) : null,
        expiresAt,
      },
    };
  }

  async confirm(chatId: number, previewId: string, choice: 'suggested' | 'requested', opts: { quiet?: boolean } = {}): Promise<ActionResult> {
    const pv = this.pending.get(previewId);
    if (!pv || pv.chatId !== chatId) return { ok: false, message: 'Unknown action. Try again.' };
    const logged = db.prepare('SELECT ok, result FROM action_log WHERE id = ?').get(previewId) as { ok: number; result: string } | undefined;
    if (logged) return { ok: !!logged.ok, message: logged.result || 'Already done' }; // idempotent repeat tap
    if (pv.expiresAt < Date.now()) return { ok: false, message: 'Preview expired (15 s). Open it again.' };
    const opt = choice === 'requested' ? pv.plan.requested : pv.plan.suggested;
    if (!opt) return { ok: false, message: 'Nothing to confirm' };
    if (!opt.ok) {
      dayStats.bump(utcDay(), chatId, 'blocked');
      return { ok: false, message: `Not allowed: ${opt.ruleCheck}` };
    }

    const g = this.gate(chatId, pv.kind);
    if (!g.ok) {
      dayStats.bump(utcDay(), chatId, 'blocked');
      return { ok: false, message: g.reason };
    }

    // Re-check the position on the exchange, not our cache.
    const api = this.bybit!.rest;
    const live = (await api.positions(pv.symbol)).list.find((x) => Number(x.size) > 0);
    const side = live?.side === 'Sell' ? 'SHORT' : 'LONG';
    if (!live || Number(live.size) !== pv.snap.size || side !== pv.snap.side || Math.abs(Number(live.avgPrice) - pv.snap.entry) > 1e-6 * pv.snap.entry) {
      return { ok: false, message: 'Position changed since preview. Open it again.' };
    }

    db.prepare('INSERT INTO action_log (id, chat_id, kind, symbol, request, created_at) VALUES (?, ?, ?, ?, ?, ?)').run(
      previewId,
      chatId,
      pv.kind,
      pv.symbol,
      JSON.stringify({ choice, value: opt.value, label: opt.label }),
      Date.now(),
    );
    let res: ActionResult;
    try {
      res = await this.execute(pv, opt, previewId);
    } catch (e) {
      const msg = e instanceof BybitError ? `Bybit: ${e.retMsg}` : String((e as Error).message);
      res = { ok: false, message: msg };
    }
    db.prepare('UPDATE action_log SET result = ?, ok = ? WHERE id = ?').run(res.message, res.ok ? 1 : 0, previewId);
    this.pending.delete(previewId);
    if (res.ok) {
      await this.bybit!.reload().catch(() => {});
      if (!opts.quiet) this.onExecuted?.(chatId, `Done: ${res.message}${res.detail ? ' · ' + res.detail : ''}`);
    }
    return res;
  }

  private async execute(pv: Pending, opt: Choice, orderLinkId: string): Promise<ActionResult> {
    const api = this.bybit!.rest;
    const inst = await this.instrument(pv.symbol);
    const p = this.feed.picture().positions.find((x) => x.symbol === pv.symbol) as PositionView;
    const base = { category: 'linear', symbol: pv.symbol, positionIdx: 0 };
    switch (pv.kind) {
      case 'add_margin': {
        await api.call('POST', '/v5/position/add-margin', { ...base, margin: String(opt.value) });
        const after = (await api.positions(pv.symbol)).list.find((x) => Number(x.size) > 0);
        return { ok: true, message: `Margin +$${opt.value} ${pv.symbol}`, detail: `liq ${Math.round(p.liq).toLocaleString('en-US')} → ${after ? Math.round(Number(after.liqPrice)).toLocaleString('en-US') : '?'}` };
      }
      case 'sl_breakeven':
        await api.call('POST', '/v5/position/trading-stop', {
          ...base,
          tpslMode: 'Full',
          stopLoss: opt.value.toFixed(Math.max(0, Math.round(-Math.log10(inst.tickSize)))),
          slTriggerBy: 'MarkPrice',
        });
        return { ok: true, message: `SL ${pv.symbol} → ${opt.value}`, detail: 'worst case $0' };
      case 'cut_half':
      case 'close':
      case 'add_size': {
        const reduce = pv.kind !== 'add_size';
        const side = (p.side === 'LONG') === reduce ? 'Sell' : 'Buy';
        await api.call('POST', '/v5/order/create', {
          ...base,
          side,
          orderType: 'Market',
          qty: fmtQty(opt.value, inst.qtyStep),
          reduceOnly: reduce,
          orderLinkId,
        });
        return { ok: true, message: `${LABEL[pv.kind]} ${fmtQty(opt.value, inst.qtyStep)} ${pv.symbol}`, detail: opt.lines[0] };
      }
    }
  }
}
