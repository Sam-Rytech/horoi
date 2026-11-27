// Gate G1 — Bybit Demo Trading end-to-end check (no UI).
//   1. demo-apply-money gives USDT
//   2. ISOLATED margin + open a small BTCUSDT position
//   3. add-margin changes liqPrice
//   4. private WS `position` topic arrives
// All 4 pass → continue with Bybit. Any fail → switch to OKX demo by 13:00.
//
// Run:  npm run gate:g1            (reads .env)
//       npm run gate:g1 -- --close (also closes the test position at the end)

import WebSocket from 'ws';
import { BybitRest, BybitError, credsFromEnv, wsAuthArgs } from '../server/src/bybit/rest.js';
import { dnsLookup } from '../server/src/net.js';

try {
  process.loadEnvFile('.env');
} catch {
  /* env may come from the shell */
}

const SYMBOL = 'BTCUSDT';
const QTY = '0.001';
const CLOSE_AT_END = process.argv.includes('--close');

const creds = credsFromEnv();
// This script opens and closes real orders: refuse anything but Bybit Demo Trading.
if (!creds.baseUrl.includes('api-demo.bybit.com')) throw new Error('gate-g1 runs against Bybit Demo Trading only');
const api = new BybitRest(creds);
const results: { step: string; ok: boolean; detail: string }[] = [];

function record(step: string, ok: boolean, detail: string) {
  results.push({ step, ok, detail });
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${step}  ${detail}`);
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

// --- Step 4 runs in the background from the start so it can catch events from steps 2-3.
function listenPrivateWs(timeoutMs: number): Promise<string> {
  const url = process.env.BYBIT_WS_PRIVATE ?? 'wss://stream-demo.bybit.com/v5/private';
  return new Promise((resolve, reject) => {
    const ws = new WebSocket(url, { lookup: dnsLookup() });
    const timer = setTimeout(() => {
      ws.close();
      reject(new Error(`no position event within ${timeoutMs / 1000}s`));
    }, timeoutMs);
    const ping = setInterval(() => ws.readyState === ws.OPEN && ws.send(JSON.stringify({ op: 'ping' })), 20_000);
    ws.on('open', () => ws.send(JSON.stringify({ op: 'auth', args: wsAuthArgs(creds.key, creds.secret) })));
    ws.on('message', (buf) => {
      const msg = JSON.parse(buf.toString());
      if (msg.op === 'auth') {
        if (!msg.success) return reject(new Error('WS auth failed: ' + msg.ret_msg));
        ws.send(JSON.stringify({ op: 'subscribe', args: ['position', 'wallet'] }));
      } else if (msg.topic === 'position') {
        clearTimeout(timer);
        clearInterval(ping);
        const p = msg.data?.[0];
        ws.close();
        resolve(`${p?.symbol} size=${p?.size} liq=${p?.liqPrice}`);
      }
    });
    ws.on('error', (e) => reject(e));
  });
}

async function main() {
  console.log(`Gate G1 against ${creds.baseUrl}\n`);

  // Step 0: can we even reach the demo API with these keys? (also answers "access from Nigeria")
  try {
    const w = await api.wallet();
    const eq = w.list?.[0]?.totalEquity;
    record('0 auth/reach', true, `wallet equity=${eq}`);
  } catch (e) {
    record('0 auth/reach', false, String((e as Error).message));
    return;
  }

  const wsPromise = listenPrivateWs(60_000);
  wsPromise.catch(() => {}); // handled below

  // Step 1: demo funds (rate limit 1 req/min; a rate-limit or "already enough" reply still proves the endpoint exists)
  {
    const r = await api.raw('POST', '/v5/account/demo-apply-money', {
      adjustType: 0,
      utaDemoApplyMoney: [{ coin: 'USDT', amountStr: '10000' }],
    });
    const ok = r.retCode === 0;
    record('1 demo-apply-money', ok || r.retCode === 10006, `retCode=${r.retCode} ${r.retMsg}`);
  }

  // Step 2: isolated margin + small market position
  try {
    const mm = await api.raw('POST', '/v5/account/set-margin-mode', { setMarginMode: 'ISOLATED_MARGIN' });
    console.log(`      set-margin-mode → ${mm.retCode} ${mm.retMsg}`);
    const lev = await api.raw('POST', '/v5/position/set-leverage', {
      category: 'linear',
      symbol: SYMBOL,
      buyLeverage: '10',
      sellLeverage: '10',
    });
    console.log(`      set-leverage → ${lev.retCode} ${lev.retMsg}`);

    const existing = (await api.positions(SYMBOL)).list.find((p) => Number(p.size) > 0);
    if (!existing) {
      const order = await api.call('POST', '/v5/order/create', {
        category: 'linear',
        symbol: SYMBOL,
        side: 'Buy',
        orderType: 'Market',
        qty: QTY,
        positionIdx: 0,
        orderLinkId: `g1-${Date.now()}`,
      });
      console.log(`      order → ${order.orderId}`);
      await sleep(1500);
    }
    const pos = (await api.positions(SYMBOL)).list.find((p) => Number(p.size) > 0);
    if (!pos) throw new Error('position not found after order');
    // UTA 2.0: position.tradeMode is always 0; isolated margin is an account-level mode.
    const info = await api.call<{ marginMode: string; unifiedMarginStatus: number }>('GET', '/v5/account/info');
    const isolated = pos.tradeMode === 1 || info.marginMode === 'ISOLATED_MARGIN';
    record(
      '2 isolated position',
      isolated,
      `size=${pos.size} side=${pos.side} avg=${pos.avgPrice} liq=${pos.liqPrice} accountMarginMode=${info.marginMode} uta=${info.unifiedMarginStatus}`,
    );

    // Step 3: add margin moves liqPrice
    const before = pos.liqPrice;
    await api.call('POST', '/v5/position/add-margin', {
      category: 'linear',
      symbol: SYMBOL,
      margin: '20',
      positionIdx: 0,
    });
    await sleep(1500);
    const after = (await api.positions(SYMBOL)).list.find((p) => Number(p.size) > 0)!;
    record('3 add-margin moves liq', after.liqPrice !== before, `liq ${before} → ${after.liqPrice}`);
  } catch (e) {
    const msg = e instanceof BybitError ? e.message : String(e);
    record('2/3 position + margin', false, msg);
  }

  // Step 4
  try {
    const detail = await wsPromise;
    record('4 private WS position', true, detail);
  } catch (e) {
    record('4 private WS position', false, String((e as Error).message));
  }

  if (CLOSE_AT_END) {
    const pos = (await api.positions(SYMBOL)).list.find((p) => Number(p.size) > 0);
    if (pos) {
      const r = await api.raw('POST', '/v5/order/create', {
        category: 'linear',
        symbol: SYMBOL,
        side: pos.side === 'Buy' ? 'Sell' : 'Buy',
        orderType: 'Market',
        qty: pos.size,
        reduceOnly: true,
        positionIdx: 0,
        orderLinkId: `g1-close-${Date.now()}`,
      });
      console.log(`      close → ${r.retCode} ${r.retMsg}`);
    }
  }
}

main()
  .catch((e) => record('unexpected', false, String(e)))
  .finally(() => {
    const required = ['1 demo-apply-money', '2 isolated position', '3 add-margin moves liq', '4 private WS position'];
    const pass = required.every((s) => results.find((r) => r.step === s)?.ok);
    console.log(`\nGATE G1: ${pass ? 'PASS — continue with Bybit' : 'FAIL — switch to OKX demo by 13:00'}`);
    process.exit(pass ? 0 : 1);
  });
