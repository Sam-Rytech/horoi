// Dev helper for DEMO trading only: open or inspect a test position.
//   npx tsx scripts/demo-position.ts open BTCUSDT 0.01 Buy [leverage]
//   npx tsx scripts/demo-position.ts show BTCUSDT
//   npx tsx scripts/demo-position.ts close BTCUSDT   (reduce-only market close)
// Refuses to run against anything but the demo REST host.
import { BybitRest, credsFromEnv } from '../server/src/bybit/rest.js';

try {
  process.loadEnvFile('.env');
} catch {}
const creds = credsFromEnv();
if (!creds.baseUrl.includes('api-demo.bybit.com')) throw new Error('demo only');
const api = new BybitRest(creds);
const [cmd, symbol = 'BTCUSDT', qty = '0.01', side = 'Buy', leverage] = process.argv.slice(2);

if (cmd === 'open') {
  if (leverage) {
    const l = await api.raw('POST', '/v5/position/set-leverage', { category: 'linear', symbol, buyLeverage: leverage, sellLeverage: leverage });
    console.log('leverage', leverage, '→', l.retCode, l.retMsg);
  }
  const r = await api.raw('POST', '/v5/order/create', { category: 'linear', symbol, side, orderType: 'Market', qty, positionIdx: 0, orderLinkId: `dev-${Date.now()}` });
  console.log('order', r.retCode, r.retMsg);
  await new Promise((res) => setTimeout(res, 1500));
}
if (cmd === 'close') {
  const open = (await api.positions(symbol)).list.find((x) => Number(x.size) > 0);
  if (open) {
    const r = await api.raw('POST', '/v5/order/create', {
      category: 'linear', symbol, side: open.side === 'Buy' ? 'Sell' : 'Buy', orderType: 'Market',
      qty: open.size, reduceOnly: true, positionIdx: 0, orderLinkId: `dev-close-${Date.now()}`,
    });
    console.log('close', r.retCode, r.retMsg);
    await new Promise((res) => setTimeout(res, 1500));
  }
}
const p = (await api.positions(symbol)).list.find((x) => Number(x.size) > 0);
console.log(p ? `${p.symbol} ${p.side} ${p.size} @ ${p.avgPrice} mark ${p.markPrice} liq ${p.liqPrice} SL ${p.stopLoss || 'none'} uPnL ${p.unrealisedPnl}` : 'no position');
