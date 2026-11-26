// Dev helper (demo only): recent closes, executions and wallet. npx tsx scripts/demo-history.ts
import { BybitRest, credsFromEnv } from '../server/src/bybit/rest.js';
try { process.loadEnvFile('.env'); } catch {}
const api = new BybitRest(credsFromEnv());
const t = (ms: string) => new Date(Number(ms)).toISOString().slice(11, 19);
const cp = await api.call<{ list: any[] }>('GET', '/v5/position/closed-pnl', { category: 'linear', limit: 6 });
console.log('closed-pnl:'); for (const c of cp.list) console.log(' ', t(c.updatedTime), c.symbol, c.side, c.closedSize, 'pnl', Number(c.closedPnl).toFixed(2), c.execType ?? '');
const ex = await api.call<{ list: any[] }>('GET', '/v5/execution/list', { category: 'linear', limit: 8 });
console.log('executions:'); for (const e of ex.list) console.log(' ', t(e.execTime), e.symbol, e.side, e.execQty, '@', e.execPrice, e.execType, e.stopOrderType || '', 'fee', e.execFee, (e.orderLinkId || '').slice(0, 12));
const w = (await api.wallet()).list[0];
console.log('wallet equity', Number(w.totalEquity).toFixed(2), 'balance', Number(w.totalWalletBalance).toFixed(2));
const pos = await api.call<{ list: any[] }>('GET', '/v5/position/list', { category: 'linear', settleCoin: 'USDT' });
console.log('open positions:', pos.list.filter((p) => Number(p.size) > 0).map((p) => `${p.symbol} ${p.side} ${p.size} uPnL ${p.unrealisedPnl}`).join('; ') || 'none');
