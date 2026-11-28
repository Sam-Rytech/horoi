// Telegram bot (grammY): /start, /pair <code>, /unpair, /rules. Alerts + daily report come in F3.
import { Bot, InlineKeyboard } from 'grammy';
import type { PreviewView } from '../../shared/protocol.js';
import type { Actions } from './actions.js';
import type { Alerts } from './alerts.js';
import { devices } from './db.js';
import type { Feed } from './feed.js';
import type { Hub } from './hub.js';
import { ensureRules, RULE_FIELDS, saveRules } from './rules.js';
import { LIMITS } from './limits.js';
import { evaluateFor } from './state.js';

const usd = (n: number) => (n < 0 ? '−' : '') + '$' + Math.abs(n).toLocaleString('en-US', { maximumFractionDigits: 0 });

function rulesText(feed: Feed, chatId: number): string {
  const eq = feed.picture().equity;
  if (!(eq > 0)) return 'No account data yet. Try again in a few seconds.';
  const cfg = ensureRules(chatId, eq);
  const ev = evaluateFor(feed, chatId)!;
  const r = ev.room;
  return [
    '*Your rules*',
    `Daily loss limit: ${cfg.dailyLossPct}% of start-of-day equity`,
    `Max drawdown floor: ${cfg.maxDrawdownPct}% below ${usd(cfg.startingBalance)}`,
    `Per-trade risk cap: ${cfg.riskCapPct}% of equity`,
    `Cooldown after a losing close: ${cfg.cooldownMin} min`,
    'Day resets 00:00 UTC',
    '',
    '*Today*',
    `Room ${usd(r.room)} of ${usd(r.dailyLimit)} (used ${usd(r.used)})`,
    `Equity ${usd(eq)} · floor ${usd(ev.floor)}`,
    `Worst open risk ${r.riskPerTradePct.toFixed(1)}% of ${cfg.riskCapPct}%`,
    ev.locks.length ? `Locked: ${ev.locks.join('; ')}` : 'No locks',
    '',
    'Change one: `/rules daily 4` · `/rules floor 8` · `/rules risk 2` · `/rules cooldown 15`',
    "Restart the floor from today's equity: `/rules reset`",
  ].join('\n');
}

function previewText(p: PreviewView, choice: 'suggested' | 'requested'): string {
  const o = choice === 'requested' && p.requested ? p.requested : p.suggested;
  return [`*${p.title}*`, `▶ ${o.label}`, o.ruleCheck, ...o.lines, '', o.ok ? 'Confirm within 15 s.' : 'Not allowed by your rules.'].join('\n');
}

function previewKeyboard(p: PreviewView, choice: 'suggested' | 'requested'): InlineKeyboard {
  const o = choice === 'requested' && p.requested ? p.requested : p.suggested;
  const kb = new InlineKeyboard();
  if (o.ok) kb.text('Confirm', `h:c:${p.previewId}:${choice === 'requested' ? 'r' : 's'}`);
  if (p.requested) kb.text(choice === 'suggested' ? 'Show requested' : 'Show suggested', `h:t:${p.previewId}:${choice === 'suggested' ? 'r' : 's'}`);
  return kb.row().text('↩ Back', 'h:x');
}

export function startBot(token: string, hub: Hub, feed: Feed, actions: Actions, alerts: () => Alerts | undefined): Bot {
  const bot = new Bot(token);
  // Previews shown in Telegram, so "Show requested" can re-render without a new preview.
  const shown = new Map<string, PreviewView>();

  // Alert buttons → same pipeline as the glasses: preview (rules + fresh data) → Confirm → re-check → execute once.
  bot.callbackQuery(/^h:p:(cut_half|sl_breakeven|close):([A-Z0-9]{2,20})$/, async (ctx) => {
    const chatId = ctx.chat?.id;
    if (!chatId || !devices.byChat(chatId).length) return ctx.answerCallbackQuery({ text: 'Pair your glasses first.' });
    const r = await actions.preview(chatId, ctx.match[1] as any, ctx.match[2]);
    if (!r.ok) {
      await ctx.answerCallbackQuery({ text: r.reason, show_alert: true });
      return;
    }
    shown.set(r.preview.previewId, r.preview);
    await ctx.answerCallbackQuery();
    await ctx.editMessageText(previewText(r.preview, 'suggested'), { parse_mode: 'Markdown', reply_markup: previewKeyboard(r.preview, 'suggested') });
  });

  bot.callbackQuery(/^h:t:(h[0-9a-f]{24}):(s|r)$/, async (ctx) => {
    const p = shown.get(ctx.match[1]);
    if (!p) return ctx.answerCallbackQuery({ text: 'Preview expired. Use a fresh alert or the glasses.' });
    const choice = ctx.match[2] === 'r' ? 'requested' : 'suggested';
    await ctx.answerCallbackQuery();
    await ctx.editMessageText(previewText(p, choice), { parse_mode: 'Markdown', reply_markup: previewKeyboard(p, choice) });
  });

  bot.callbackQuery(/^h:c:(h[0-9a-f]{24}):(s|r)$/, async (ctx) => {
    const chatId = ctx.chat!.id;
    const res = await actions.confirm(chatId, ctx.match[1], ctx.match[2] === 'r' ? 'requested' : 'suggested', { quiet: true });
    shown.delete(ctx.match[1]);
    await ctx.answerCallbackQuery({ text: res.ok ? 'Done' : res.message, show_alert: !res.ok });
    await ctx.editMessageText([res.ok ? 'DONE' : 'NOT DONE', res.message, res.detail ?? ''].filter(Boolean).join('\n'));
  });

  bot.callbackQuery('h:x', async (ctx) => {
    await ctx.answerCallbackQuery();
    await ctx.editMessageText('Cancelled. Nothing was sent to Bybit.');
  });

  bot.command('report', (ctx) => {
    const a = alerts();
    return ctx.reply(a ? a.report(ctx.chat.id) : 'Reports are not running.');
  });


  bot.command('start', (ctx) =>
    ctx.reply(
      [
        '*Horoi* keeps you inside your prop-firm rules, at a glance on Even G2.',
        '',
        '*Get started*',
        '1. Open Horoi on your glasses. It shows a 6-digit code.',
        '2. Send it here: `/pair 123456`',
        '3. The glasses show the loss room left today, your position and its distance to liquidation. Hold the touchpad for actions.',
        '',
        '*Your rules* (defaults, change them with /rules)',
        '• Daily loss limit: 5% of start-of-day equity',
        '• Drawdown floor: 10% below the starting balance',
        '• Risk per trade: 3% · Cooldown: 10 min after a losing close',
        '',
        'With the glasses off, I send one alert near a breach, with buttons that only reduce risk. /report shows today so far.',
        '',
        'Bybit Demo Trading only. No withdrawals. Not financial advice.',
      ].join('\n'),
      {
        parse_mode: 'Markdown',
        reply_markup: new InlineKeyboard().url('How Horoi works', 'https://horoi.vercel.app'),
        link_preview_options: { is_disabled: true },
      },
    ),
  );

  bot.command('pair', async (ctx) => {
    const code = (ctx.match ?? '').replace(/\D/g, '');
    if (code.length !== 6) return ctx.reply('Send the 6-digit code from your glasses, e.g. `/pair 123456`.', { parse_mode: 'Markdown' });
    const label = ctx.from?.first_name ?? 'glasses';
    // Codes are 6 digits and pairing grants trading actions: cap wrong guesses per chat.
    const key = `pair:${ctx.chat.id}`;
    const wait = LIMITS.pairFailsPerChat.retryAfter(key);
    if (wait) return ctx.reply(`Too many wrong codes. Try again in ${Math.ceil(wait / 60)} min.`);
    const r = hub.claimPair(code, ctx.chat.id, label);
    if (!r.ok) {
      LIMITS.pairFailsPerChat.take(key);
      return ctx.reply(r.reason);
    }
    return ctx.reply('Paired. Your glasses now show the live card.');
  });

  bot.command('rules', (ctx) => {
    const [field, raw] = (ctx.match ?? '').trim().toLowerCase().split(/\s+/);
    const chatId = ctx.chat.id;
    const eq = feed.picture().equity;
    if (field && eq > 0) {
      const cfg = ensureRules(chatId, eq);
      if (field === 'reset') {
        saveRules(chatId, { ...cfg, startingBalance: eq });
        hub.pushNow();
        return ctx.reply(`Floor now measured from ${usd(eq)}.\n\n` + rulesText(feed, chatId), { parse_mode: 'Markdown' });
      }
      const f = RULE_FIELDS[field];
      const v = Number(raw);
      if (!f) return ctx.reply('Unknown rule. Use daily, floor, risk, cooldown or reset.');
      if (!Number.isFinite(v) || v < f.min || v > f.max) return ctx.reply(`${f.label}: give a number from ${f.min} to ${f.max}.`);
      saveRules(chatId, { ...cfg, [f.key]: v });
      hub.pushNow();
      return ctx.reply(`${f.label} → ${v}\n\n` + rulesText(feed, chatId), { parse_mode: 'Markdown' });
    }
    return ctx.reply(rulesText(feed, chatId), { parse_mode: 'Markdown' });
  });

  bot.command('unpair', (ctx) => {
    devices.removeByChat(ctx.chat.id);
    return ctx.reply('All glasses unpaired from this chat.');
  });

  bot.catch((e) => console.error('[telegram]', e.message));
  void bot.api.setMyCommands([
    { command: 'pair', description: 'Pair glasses with a 6-digit code' },
    { command: 'rules', description: 'Show or change your rules' },
    { command: 'report', description: 'Today so far' },
    { command: 'unpair', description: 'Unpair all glasses' },
    { command: 'start', description: 'About Horoi' },
  ]);
  void bot.start({ drop_pending_updates: true, onStart: (me) => console.log(`[telegram] @${me.username} polling`) });
  return bot;
}
