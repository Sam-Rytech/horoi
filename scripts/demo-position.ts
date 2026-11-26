// Dev helper for DEMO trading only: open or inspect a test position.
//   npx tsx scripts/demo-position.ts open BTCUSDT 0.01 Buy
//   npx tsx scripts/demo-position.ts show BTCUSDT
// Refuses to run against anything but the demo REST host.
import { BybitRest, credsFromEnv } from '../server/src/bybit/rest.js';

try {
  process.loadEnvFile('.env');
} catch {}
const creds = credsFromEnv();
if (!creds.baseUrl.includes('api-demo.bybit.com')) throw new Error('demo only');
const api = new BybitRest(creds);
const [cmd, symbol = 'BTCUSDT', qty = '0.01', side = 'Buy'] = process.argv.slice(2);

if (cmd === 'open') {
  const r = await api.raw('POST', '/v5/order/create', { category: 'linear', symbol, side, orderType: 'Market', qty, positionIdx: 0, orderLinkId: `dev-${Date.now()}` });
  console.log('order', r.retCode, r.retMsg);
  await new Promise((res) => setTimeout(res, 1500));
}
const p = (await api.positions(symbol)).list.find((x) => Number(x.size) > 0);
console.log(p ? `${p.symbol} ${p.side} ${p.size} @ ${p.avgPrice} mark ${p.markPrice} liq ${p.liqPrice} SL ${p.stopLoss || 'none'} uPnL ${p.unrealisedPnl}` : 'no position');
