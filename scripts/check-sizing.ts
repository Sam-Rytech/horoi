// Sizing checks. Run: npx tsx scripts/check-sizing.ts
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { PositionView } from '../shared/protocol.js';

process.env.DB_PATH = join(tmpdir(), `horoi-sizing-${Date.now()}.db`); // rules.ts opens the DB on import
const S = await import('../server/src/sizing.js');

let fail = 0;
const check = (name: string, cond: boolean, detail = '') => {
  if (!cond) fail++;
  console.log(`${cond ? 'PASS' : 'FAIL'}  ${name}${detail ? '  ' + detail : ''}`);
};
const inst = { tickSize: 0.1, qtyStep: 0.001, minQty: 0.001 };
const pos = (o: Partial<PositionView> = {}): PositionView => ({
  symbol: 'BTCUSDT', side: 'LONG', size: 0.05, entry: 96_840, mark: 96_312, pnl: 0,
  liq: 88_140, liqDistPct: 0, stopLoss: 0, isolated: true, ...o,
});

check('floorStep avoids float dust', S.floorStep(0.0249999, 0.001) === 0.024 && S.floorStep(0.025, 0.001) === 0.025);
check('ceilStep to tick', S.ceilStep(96946.524, 0.1) === 96946.6);

// Add margin: no SL → costs room. Room 212 → 90% = 190, requested 500 → suggested 190
{
  check('default margin = 5% of notional, $10 steps', S.defaultAddMargin(pos()) === 240 && S.defaultAddMargin(pos({ size: 0.01, mark: 60_700 })) === 30);
  const p = S.planAddMargin(pos(), 212, 500);
  check('add margin capped to 90% of room', p.suggested.value === 190 && p.suggested.ok, p.suggested.label);
  check('requested $500 shown but over room', !!p.requested && !p.requested.ok && p.requested.ruleCheck.includes('Over room'), p.requested?.ruleCheck);
  check('liq moves down by margin/size (long)', p.suggested.lines[0] === `Liq 88,140 → ${Math.round(88_140 - 190 / 0.05).toLocaleString('en-US')}`, p.suggested.lines[0]);
  const withSl = S.planAddMargin(pos({ stopLoss: 95_000 }), 212, 500);
  check('with SL, margin does not cost room', withSl.requested === null && withSl.suggested.value === 500 && withSl.suggested.ok);
  const none = S.planAddMargin(pos(), 0);
  check('no room → add margin not ok', !none.suggested.ok);
  check('short: liq moves up', S.liqAfterMargin(pos({ side: 'SHORT', liq: 105_000 }), 100) === 105_000 + 100 / 0.05);
}
// SL to breakeven
{
  const inProfit = S.planSlBreakeven(pos({ mark: 98_000 }), inst);
  check('BE = entry + fee buffer, rounded up to tick', inProfit.suggested.value === S.ceilStep(96_840 * 1.0011, 0.1) && inProfit.suggested.ok, String(inProfit.suggested.value));
  const losing = S.planSlBreakeven(pos(), inst);
  check('BE refused while price below breakeven', !losing.suggested.ok);
  const short = S.planSlBreakeven(pos({ side: 'SHORT', mark: 95_000 }), inst);
  check('short BE below entry', short.suggested.value < 96_840 && short.suggested.ok);
}
// Cut
{
  const plain = S.planCut(pos({ stopLoss: 95_000 }), inst, 5_000);
  check('cut 50% when risk already fits', plain.requested === null && plain.suggested.value === 0.025, plain.suggested.label);
  // no SL: worst at liq = (96312-88140)*0.05 = 408.6; room 212 → keep ≤ 190.8/8172 = 0.023 → cut 0.027
  const big = S.planCut(pos(), inst, 212);
  check('cut grows to fit room', big.suggested.value === 0.027 && big.requested?.value === 0.025, big.suggested.label);
  check('plain 50% still allowed (reduces risk)', !!big.requested?.ok);
}
// Close
check('close = full size', S.planClose(pos(), inst).suggested.value === 0.05);
// Add size: the demo-video beat ("try to add size → glasses offer the size that fits")
{
  const noSl = S.planAddSize(pos(), inst, 212, 9_712, 3);
  check('add size needs a stop', !noSl.suggested.ok && noSl.suggested.label.includes('stop'));
  // SL 95,000: per unit 1,312; current worst 65.6; budget min(190.8, 291.36) − 65.6 = 125.2 → 0.095 → capped by requested 0.05
  const fits = S.planAddSize(pos({ stopLoss: 95_000 }), inst, 212, 9_712, 3);
  check('add size fits → single option', fits.requested === null && fits.suggested.value === 0.05 && fits.suggested.ok);
  const tight = S.planAddSize(pos({ stopLoss: 95_000 }), inst, 120, 9_712, 3);
  // budget min(108, 291.36) − 65.6 = 42.4 → 42.4/1312 = 0.0323 → 0.032
  check('add size suggests what fits the room', tight.suggested.value === 0.032 && tight.suggested.ok && !!tight.requested && !tight.requested.ok, tight.suggested.label);
}
// Add size vs an existing breakeven stop (the live 26 Nov case)
{
  const be = pos({ size: 0.01, entry: 60_679.4, mark: 60_835, stopLoss: 60_746.2 });
  const w = S.stopPassedWarning(be, 0.01);
  check('warns when added size moves entry past a BE stop', !!w && w.includes('60,746') && w.includes('60,757'), w ?? '');
  check('warning shows on the add-size confirm', S.planAddSize(be, inst, 3_000, 70_000, 3).suggested.lines.some((l) => l.startsWith('Stop 60,746 below new entry')));
  check('no warning when the stop is still past the new entry', S.stopPassedWarning(pos({ stopLoss: 97_500, mark: 98_000 }), 0.01) === null);
  check('no warning for a plain protective stop below entry', S.stopPassedWarning(pos({ stopLoss: 95_000 }), 0.05) === null);
  check('short mirror case', !!S.stopPassedWarning(pos({ side: 'SHORT', entry: 3_000, mark: 2_900, stopLoss: 2_990, size: 1 }), 1));
}
process.exit(fail ? 1 : 0);
