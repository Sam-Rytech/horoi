// Horoi server: serves the glasses app at "/", the glasses WebSocket at "/ws",
// and runs the exchange feed + Telegram bot. Keys never leave this process.

import { existsSync } from 'node:fs';
import { resolve } from 'node:path';
import fastifyStatic from '@fastify/static';
import fastifyWebsocket from '@fastify/websocket';
import Fastify from 'fastify';

try {
  process.loadEnvFile('.env');
} catch {
  /* production: env comes from Fly secrets */
}

const { credsFromEnv } = await import('./bybit/rest.js');
const { BybitFeed } = await import('./bybit/streams.js');
const { MockFeed, feedHealth } = await import('./feed.js');
const { Hub } = await import('./hub.js');
const { startBot } = await import('./telegram.js');
const { Actions } = await import('./actions.js');
const { Alerts } = await import('./alerts.js');

const PORT = Number(process.env.PORT ?? 8080);
const useMock = process.env.FEED === 'mock' || !process.env.BYBIT_KEY;
const feed = useMock ? new MockFeed() : new BybitFeed(credsFromEnv());
await feed.start();
console.log(`[feed] ${feed.name}${useMock ? ' (set BYBIT_KEY/BYBIT_SECRET for live demo data)' : ''}`);

const hub = new Hub(feed);
const actions = new Actions(feed);
hub.onAuthedMessage = (chatId, msg, reply) => {
  const fail = (e: unknown) => reply({ t: 'result', previewId: '', ok: false, message: String((e as Error)?.message ?? e) });
  if (msg.t === 'action.preview') {
    actions
      .preview(chatId, msg.kind, msg.symbol)
      .then((r) => reply(r.ok ? { t: 'preview', preview: r.preview } : { t: 'result', previewId: '', ok: false, message: r.reason }))
      .catch(fail);
  } else if (msg.t === 'action.confirm') {
    actions
      .confirm(chatId, msg.previewId, msg.choice)
      .then((r) => reply({ t: 'result', previewId: msg.previewId, ...r }))
      .catch(fail);
  }
};
let alerts: InstanceType<typeof Alerts> | undefined;
if (process.env.TELEGRAM_TOKEN) {
  const bot = startBot(process.env.TELEGRAM_TOKEN, hub, feed, actions, () => alerts);
  actions.onExecuted = (chatId, text) => void bot.api.sendMessage(chatId, text).catch(() => {});
  alerts = new Alerts(feed, hub, async (chatId, text, buttons) => {
    const kb = buttons?.length ? { inline_keyboard: buttons.map((row) => row.map((b) => ({ text: b.text, callback_data: b.data }))) } : undefined;
    await bot.api.sendMessage(chatId, text, { reply_markup: kb }).catch((e) => console.warn('[alerts] send', e.message));
  });
  alerts.start();
}
else console.warn('[telegram] TELEGRAM_TOKEN not set; pairing via POST /debug/pair only');

const { BODY_LIMIT_BYTES } = await import('./limits.js');
const app = Fastify({ logger: { level: 'warn' }, bodyLimit: BODY_LIMIT_BYTES });
await app.register(fastifyWebsocket);

app.get('/ws', { websocket: true }, (socket) => hub.attach(socket));

app.get('/health', async () => ({ server: 'ok', feed: feed.name, ...feedHealth(feed) }));

// ---- debug routes (only with DEBUG_TOKEN set): prove stale-locking, pair without Telegram ----
const DEBUG_TOKEN = process.env.DEBUG_TOKEN;
if (DEBUG_TOKEN) {
  app.addHook('onRequest', async (req, reply) => {
    if (req.url.startsWith('/debug/') && req.headers['x-debug-token'] !== DEBUG_TOKEN) reply.code(403).send({ ok: false });
  });
  app.post('/debug/feed', async (req) => {
    const on = (req.body as { on?: boolean } | undefined)?.on !== false;
    feed.setKilled(!on);
    return { ok: true, feed: on ? 'running' : 'killed' };
  });
  app.post('/debug/pair', async (req) => {
    const { code, chatId } = (req.body ?? {}) as { code?: string; chatId?: number };
    return hub.claimPair(String(code ?? ''), Number(chatId ?? 1), 'debug');
  });
}

const staticRoot = resolve('dist/app');
if (existsSync(staticRoot)) await app.register(fastifyStatic, { root: staticRoot });
else app.get('/', async () => 'Glasses app not built. Run `npm run build`.');

await app.listen({ port: PORT, host: '0.0.0.0' });
console.log(`[horoi] http://localhost:${PORT}  ws://localhost:${PORT}/ws`);
