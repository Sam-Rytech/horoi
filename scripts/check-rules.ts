// Rule engine checks (pure math, throwaway DB). Run: npx tsx scripts/check-rules.ts
import { rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { PositionView } from '../shared/protocol.js';

const dbPath = join(tmpdir(), `horoi-rules-${Date.now()}.db`);
process.env.DB_PATH = dbPath;
const { evaluate, worstCase, startOfDayEquity, ensureRules, DEFAULT_RULES } = await import('../server/src/rules.js');

let fail = 0;
const check = (name: string, cond: boolean, detail = '') => {
  if (!cond) fail++;
  console.log(`${cond ? 'PASS' : 'FAIL'}  ${name}${detail ? '  ' + detail : ''}`);
};
const near = (a: number, b: number, eps = 1e-6) => Math.abs(a - b) < eps;

const cfg = { ...DEFAULT_RULES, startingBalance: 10_000 };
const pos = (o: Partial<PositionView>): PositionView => ({
  symbol: 'BTCUSDT', side: 'LONG', size: 0.05, entry: 96_840, mark: 96_312, pnl: 0,
  liq: 88_140, liqDistPct: 0, stopLoss: 0, isolated: true, ...o,
});
const now = 1_800_000_000_000;

// Room: limit 5% of 10,000 = 500; down 288 → room 212 (the demo-video number)
{
  const e = evaluate({ cfg, equity: 9_712, startOfDayEquity: 10_000, positions: [], cooldownUntil: 0, now });
  check('room = limit − loss today', near(e.room.dailyLimit, 500) && near(e.room.used, 288) && near(e.room.room, 212), `room ${e.room.room}`);
  check('no locks with room left', e.locks.length === 0 && e.locked.add_margin === null);
}
// Profit day does not create extra room
{
  const e = evaluate({ cfg, equity: 10_400, startOfDayEquity: 10_000, positions: [], cooldownUntil: 0, now });
  check('profit does not grow room past limit', near(e.room.room, 500));
}
// Room exhausted → risk-adding locked, reducing allowed
{
  const e = evaluate({ cfg, equity: 9_450, startOfDayEquity: 10_000, positions: [], cooldownUntil: 0, now });
  check('room ≤ 0 locks add margin', e.room.room <= 0 && e.locked.add_margin === 'no room today');
  check('room ≤ 0 still allows cut / SL / close', e.locked.cut_half === null && e.locked.sl_breakeven === null && e.locked.close === null);
}
// Floor: 10% below 10,000 = 9,000
{
  const e = evaluate({ cfg, equity: 8_990, startOfDayEquity: 9_200, positions: [], cooldownUntil: 0, now });
  check('below floor → close only', e.belowFloor && e.locked.close === null && e.locked.cut_half !== null && e.locked.add_margin !== null, e.locks[0]);
}
// Cooldown
{
  const e = evaluate({ cfg, equity: 9_900, startOfDayEquity: 10_000, positions: [], cooldownUntil: now + 4 * 60_000, now });
  check('cooldown locks risk-adding', e.locked.add_margin === 'cooldown' && e.locks.some((l) => l.includes('cooldown 4m')));
  const after = evaluate({ cfg, equity: 9_900, startOfDayEquity: 10_000, positions: [], cooldownUntil: now - 1, now });
  check('expired cooldown releases', after.locked.add_margin === null && after.room.cooldownUntil === 0);
}
// Worst case: SL vs liquidation
{
  const withSl = worstCase(pos({ stopLoss: 95_000 }));
  check('worst case uses stop-loss', withSl.basis === 'stop' && near(withSl.loss, (96_312 - 95_000) * 0.05), withSl.loss.toFixed(2));
  const noSl = worstCase(pos({}));
  check('no stop → worst case at liquidation', noSl.basis === 'liq' && near(noSl.loss, (96_312 - 88_140) * 0.05), noSl.loss.toFixed(2));
  const short = worstCase(pos({ side: 'SHORT', stopLoss: 97_000 }));
  check('short: loss when price rises', near(short.loss, (97_000 - 96_312) * 0.05));
  const sl_in_profit = worstCase(pos({ stopLoss: 97_000 }));
  check('SL above mark on a long = no further loss', sl_in_profit.loss === 0);
  const e = evaluate({ cfg, equity: 9_712, startOfDayEquity: 10_000, positions: [pos({ stopLoss: 95_000 })], cooldownUntil: 0, now });
  check('risk % of equity', near(e.room.riskPerTradePct, ((96_312 - 95_000) * 0.05 / 9_712) * 100), e.room.riskPerTradePct.toFixed(2) + '%');
}
// Persistence: SoD snapshot is the first observation of the UTC day
{
  const d1 = startOfDayEquity(10_000, now);
  const d1b = startOfDayEquity(9_500, now + 3_600_000);
  const d2 = startOfDayEquity(9_400, now + 86_400_000);
  check('start-of-day equity fixed within a day', d1 === 10_000 && d1b === 10_000);
  check('new UTC day takes a new snapshot', d2 === 9_400);
  const r1 = ensureRules(7, 12_345);
  const r2 = ensureRules(7, 1);
  check('starting balance set once at first use', r1.startingBalance === 12_345 && r2.startingBalance === 12_345);
}

(await import('../server/src/db.js')).db.close();
for (const s of ['', '-wal', '-shm']) rmSync(dbPath + s, { force: true });
process.exit(fail ? 1 : 0);
