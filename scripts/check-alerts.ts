// F3 checks: near-breach detection, alert target, texts. Run: npx tsx scripts/check-alerts.ts
import { rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { PositionView, RoomView } from '../shared/protocol.js';

const dbPath = join(tmpdir(), `horoi-alerts-${Date.now()}.db`);
process.env.DB_PATH = dbPath;
const A = await import('../server/src/alerts.js');
const { dayStats } = await import('../server/src/db.js');

let fail = 0;
const check = (name: string, cond: boolean, detail = '') => {
  if (!cond) fail++;
  console.log(`${cond ? 'PASS' : 'FAIL'}  ${name}${detail ? '  ' + detail.replace(/\n/g, ' | ') : ''}`);
};
const room = (r: number, limit = 3_499): RoomView => ({
  dailyLimit: limit, used: limit - r, room: r, startOfDayEquity: 69_988, floor: 62_989, riskPerTradePct: 0, riskCapPct: 3, cooldownUntil: 0,
});
const pos = (o: Partial<PositionView> = {}): PositionView => ({
  symbol: 'BTCUSDT', side: 'LONG', size: 0.01, entry: 60_700, mark: 60_700, pnl: 0, liq: 54_800, liqDistPct: -9.7, stopLoss: 0, isolated: true, ...o,
});

check('healthy account: no alert', A.nearBreach(room(3_000), [pos()]).length === 0);
const lowRoom = A.nearBreach(room(800), [pos()]);
check('room < 25% left → alert', lowRoom.length === 1 && lowRoom[0].kind === 'room', lowRoom[0]?.text);
check('room exactly 25% → no alert', A.nearBreach(room(3_499 * 0.25), []).length === 0);
const nearLiq = A.nearBreach(room(3_000), [pos(), pos({ symbol: 'ETHUSDT', liqDistPct: -2.1, liq: 2_100, mark: 2_145 })]);
check('liq within 3% → alert for that symbol', nearLiq.length === 1 && nearLiq[0].symbol === 'ETHUSDT', nearLiq[0]?.text);
check('short side counts too (+2.5%)', A.nearBreach(room(3_000), [pos({ side: 'SHORT', liqDistPct: 2.5 })]).length === 1);
check('no liq price → no liq alert', A.nearBreach(room(3_000), [pos({ liq: 0, liqDistPct: 0 })]).length === 0);

const both = A.nearBreach(room(500), [pos({ liqDistPct: -1.5 })]);
check('dedupe key is stable and order-free', A.breachKey(both) === A.breachKey([...both].reverse()) && A.breachKey(both) === 'liq:BTCUSDT|room:');
check('buttons target the position near liquidation', A.targetPosition(nearLiq, [pos(), pos({ symbol: 'ETHUSDT', liqDistPct: -2.1 })])?.symbol === 'ETHUSDT');
check('room-only alert targets the largest position', A.targetPosition(lowRoom, [pos({ size: 0.001 }), pos({ symbol: 'ETHUSDT', size: 1, mark: 2_000 })])?.symbol === 'ETHUSDT');

const t = A.alertText(both, room(500), pos({ liqDistPct: -1.5, pnl: -12.3 }));
check('alert text: headline, reasons, position, call to action', t.startsWith('⚠️ Near breach (glasses closed)') && t.includes('• Room today $500 of $3,499 (14% left)') && t.includes('BTCUSDT liq 54,800 is 1.5% away') && t.includes('PnL −$12.30') && t.includes('checked against your rules'), t);

// Report
const day = '2026-11-26';
dayStats.noteUsed(day, 7, 120);
dayStats.noteUsed(day, 7, 90); // max stays 120
dayStats.bump(day, 7, 'blocked');
dayStats.bump(day, 7, 'alerts');
const st = dayStats.get(day, 7);
check('day stats keep the max loss and counts', st.max_used === 120 && st.blocked === 1 && st.alerts === 1, JSON.stringify(st));
const r = A.reportText({ day, startEquity: 69_988, endEquity: 69_950.5, dailyLimit: 3_499, stats: st, actions: [{ kind: 'add_margin', n: 1 }, { kind: 'close', n: 2 }], final: true });
check('report text', r.includes('daily report · 2026-11-26') && r.includes('Equity $69,988 → $69,951 (−$37.50)') && r.includes('Max room used $120 of $3,499 (3%)') && r.includes('Add margin ×1, Close ×2') && r.includes('stopped by rules or stale data: 1'), r);
const clean = A.reportText({ day, startEquity: 70_000, endEquity: 70_010, dailyLimit: 3_500, stats: { max_used: 0, blocked: 0, alerts: 0 }, actions: [], final: false });
check('clean day note + "so far" title', clean.includes('today so far') && clean.includes('Clean day') && clean.includes('Actions taken: none'));

(await import('../server/src/db.js')).db.close();
for (const s of ['', '-wal', '-shm']) rmSync(dbPath + s, { force: true });
process.exit(fail ? 1 : 0);
