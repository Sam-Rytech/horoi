// The phone side of the glasses app: what the Even app shows on the phone while
// the glasses run Horoi. Rendered from the same state as the glasses, only when
// the markup actually changes, so buttons stay clickable between ticks.

import type { StateView } from '../../shared/protocol';
import type { FreshState } from './g2/freshness';

export interface PhoneView {
  mode: 'connecting' | 'pairing' | 'live';
  online: boolean;
  bot: string; // "@Horoitradebot"
  code?: string;
  fresh?: FreshState;
  state?: StateView | null;
}

const esc = (s: string) => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
const usd = (n: number) => `${n < 0 ? '−' : ''}$${Math.abs(Math.round(n)).toLocaleString('en-US')}`;
const num = (n: number) => n.toLocaleString('en-US', { maximumFractionDigits: n >= 100 ? 0 : 2 });

function chip(v: PhoneView): { text: string; tone: 'ok' | 'warn' | 'dim' } {
  if (!v.online) return { text: 'Connecting', tone: 'dim' };
  if (v.mode === 'pairing') return { text: 'Not paired', tone: 'warn' };
  if (v.mode !== 'live') return { text: 'Syncing', tone: 'dim' };
  if (v.fresh === 'LIVE') return { text: 'Live', tone: 'ok' };
  if (v.fresh === 'AGING') return { text: 'Delayed', tone: 'warn' };
  return { text: 'Stale · actions locked', tone: 'warn' };
}

function pairing(v: PhoneView): string {
  const code = v.code ?? '';
  const spaced = code.replace(/(\d{3})(\d{3})/, '$1 $2');
  const handle = v.bot.replace(/^@/, '');
  return `
    <section class="panel">
      <p class="eyebrow">Pair these glasses</p>
      <p class="code" aria-label="Pairing code ${esc(code.split('').join(' '))}">${esc(spaced || '······')}</p>
      <ol class="steps">
        <li>Open <b>${esc(v.bot)}</b> in Telegram.</li>
        <li>Send <code>/pair ${esc(code)}</code></li>
        <li>The card appears on the glasses. The code expires in 10 minutes.</li>
      </ol>
      <div class="actions">
        <a class="btn primary" href="https://t.me/${esc(handle)}" target="_blank" rel="noopener">Open ${esc(v.bot)}</a>
        ${code ? `<button class="btn" type="button" data-copy="/pair ${esc(code)}">Copy /pair ${esc(code)}</button>` : ''}
      </div>
    </section>`;
}

function live(s: StateView, fresh: FreshState | undefined): string {
  const r = s.room;
  const share = r && r.dailyLimit > 0 ? Math.max(0, Math.min(1, r.room / r.dailyLimit)) : 0;
  const roomBlock = r
    ? `<p class="eyebrow">Room today</p>
       <p class="big">${usd(r.room)} <span>of ${usd(r.dailyLimit)}</span></p>
       <div class="bar" role="meter" aria-valuemin="0" aria-valuemax="${Math.round(r.dailyLimit)}" aria-valuenow="${Math.round(r.room)}" aria-label="Room left today"><span style="transform:scaleX(${share.toFixed(3)})"></span></div>
       <dl class="facts">
         <div><dt>Equity</dt><dd>${usd(s.equity)}</dd></div>
         <div><dt>Floor</dt><dd>${usd(r.floor)}</dd></div>
         <div><dt>Risk / trade</dt><dd>${r.riskPerTradePct.toFixed(1)}% of ${r.riskCapPct}%</dd></div>
       </dl>`
    : `<p class="eyebrow">Room today</p><p class="muted">Waiting for the first account snapshot.</p>`;

  const positions = s.positions.length
    ? s.positions
        .map(
          (p) => `<li>
            <span><b>${esc(p.symbol)}</b> ${p.side} ${num(p.size)}</span>
            <span class="${p.pnl < 0 ? 'neg' : 'pos'}">${usd(p.pnl)}</span>
            <small>Entry ${num(p.entry)} · Mark ${num(p.mark)}${p.liq ? ` · Liq ${Math.abs(p.liqDistPct).toFixed(1)}% away` : ''}${p.stopLoss ? ` · SL ${num(p.stopLoss)}` : ' · No stop'}</small>
          </li>`,
        )
        .join('')
    : '<li class="muted">No open positions.</li>';

  const locks = [...s.locks];
  if (fresh && fresh !== 'LIVE' && fresh !== 'AGING') locks.unshift('Data is not fresh: every action is locked until it is.');
  const lockBlock = locks.length
    ? `<ul class="locks">${locks.map((l) => `<li>${esc(l)}</li>`).join('')}</ul>`
    : '<p class="muted">No locks. Actions are allowed by your rules.</p>';

  return `
    <section class="panel">${roomBlock}</section>
    <section class="panel">
      <p class="eyebrow">Positions</p>
      <ul class="positions">${positions}</ul>
    </section>
    <section class="panel">
      <p class="eyebrow">Locks</p>
      ${lockBlock}
    </section>
    <p class="hint">On the glasses: swipe between positions, hold the touchpad for actions, double-tap to exit. Change rules in Telegram with /rules.</p>`;
}

let root: HTMLElement | null = null;
let last = '';

export function mountPhone(el: HTMLElement | null) {
  root = el;
  root?.addEventListener('click', (e) => {
    const b = (e.target as HTMLElement).closest<HTMLButtonElement>('[data-copy]');
    if (!b) return;
    const text = b.dataset.copy ?? '';
    void navigator.clipboard?.writeText(text).then(
      () => {
        b.textContent = 'Copied';
        setTimeout(() => (b.textContent = `Copy ${text}`), 1500);
      },
      () => undefined,
    );
  });
}

export function renderPhone(v: PhoneView) {
  if (!root) return;
  const c = chip(v);
  const body =
    v.mode === 'pairing'
      ? pairing(v)
      : v.mode === 'live' && v.state
        ? live(v.state, v.fresh)
        : `<section class="panel"><p class="muted">${v.online ? 'Syncing with your Bybit Demo account…' : 'Connecting to the Horoi server…'}</p></section>`;
  const html = `
    <header class="top">
      <span class="mark">HOROI</span>
      <span class="chip ${c.tone}"><i></i>${esc(c.text)}</span>
    </header>
    ${body}
    <footer class="foot">Bybit Demo Trading only · Not financial advice · <a href="https://horoi.vercel.app" target="_blank" rel="noopener">horoi.vercel.app</a></footer>`;
  if (html === last) return;
  last = html;
  root.innerHTML = html;
}
