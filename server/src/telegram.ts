// Telegram bot (grammY): /start, /pair <code>, /unpair, /rules. Alerts + daily report come in F3.
import { Bot } from 'grammy';
import { devices } from './db.js';
import type { Feed } from './feed.js';
import type { Hub } from './hub.js';
import { ensureRules, RULE_FIELDS, saveRules } from './rules.js';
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

export function startBot(token: string, hub: Hub, feed: Feed): Bot {
  const bot = new Bot(token);

  bot.command('start', (ctx) =>
    ctx.reply(
      [
        '*Horoi* keeps you inside your prop-firm rules, at a glance on Even G2.',
        '',
        'Open Horoi on your glasses: it shows a 6-digit code.',
        'Send it here as `/pair 123456`.',
        '',
        'Demo trading only. No withdrawals. No advice.',
      ].join('\n'),
      { parse_mode: 'Markdown' },
    ),
  );

  bot.command('pair', async (ctx) => {
    const code = (ctx.match ?? '').replace(/\D/g, '');
    if (code.length !== 6) return ctx.reply('Send the 6-digit code from your glasses, e.g. `/pair 123456`.', { parse_mode: 'Markdown' });
    const label = ctx.from?.first_name ?? 'glasses';
    const r = hub.claimPair(code, ctx.chat.id, label);
    if (!r.ok) return ctx.reply(r.reason);
    return ctx.reply('Paired ✓ Your glasses now show the live card.');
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
    { command: 'unpair', description: 'Unpair all glasses' },
    { command: 'start', description: 'About Horoi' },
  ]);
  void bot.start({ drop_pending_updates: true, onStart: (me) => console.log(`[telegram] @${me.username} polling`) });
  return bot;
}
