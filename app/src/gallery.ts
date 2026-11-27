// Dev-only screen gallery: every Horoi screen with fixture data, rendered by the
// real toolkit in the simulator. Tap / swipe down = next, swipe up = previous.
// Open with:  npx vite  →  simulator http://localhost:5173/gallery.html
// Used for the F4 layout pass and for demo-video stills. Not shipped in builds.

import type { PositionView, PreviewView, RoomView, StateView } from '../../shared/protocol';
import { initBridge, isMirrorMode } from './g2/bridge';
import { Freshness } from './g2/freshness';
import { enableKeyboardMirror, onGesture } from './g2/input';
import { pairingScreen } from './g2/pairing';
import { render, setMirrorElement, type Screen } from './g2/screen';
import { cardScreen } from './screens/card';
import { confirmScreen, resultScreen } from './screens/confirm';

const room = (o: Partial<RoomView> = {}): RoomView => ({
  dailyLimit: 500, used: 288, room: 212, startOfDayEquity: 10_000, floor: 9_000, riskPerTradePct: 1.9, riskCapPct: 3, cooldownUntil: 0, ...o,
});
const pos = (o: Partial<PositionView> = {}): PositionView => ({
  symbol: 'BTCUSDT', side: 'LONG', size: 0.05, entry: 96_840, mark: 96_312, pnl: -26.4, liq: 88_140, liqDistPct: -8.5, stopLoss: 0, isolated: true, ...o,
});
const state = (o: Partial<StateView> = {}): StateView => ({
  equity: 9_712, positions: [pos()], room: room(), locks: [], actionLocks: {}, feed: { ok: true, reason: '', exchangeTs: Date.now() }, ...o,
});

function live(): Freshness {
  const f = new Freshness();
  f.onSnapshot(0);
  return f;
}
function stale(reason: string): Freshness {
  const f = live();
  f.setFeed(false, reason);
  return f;
}

const preview = (o: Partial<PreviewView>): PreviewView => ({
  previewId: 'hx', kind: 'add_margin', symbol: 'BTCUSDT', title: 'ADD MARGIN  BTCUSDT', expiresAt: Date.now() + 12_000,
  suggested: { label: 'Suggested $190', ok: true, ruleCheck: 'OK · uses $190 of $212 room', lines: ['Liq 88,140 → 84,340'] },
  requested: { label: 'Requested $240', ok: false, ruleCheck: 'Over room by $50', lines: ['Liq 88,140 → 83,340'] },
  ...o,
});

const fixtures: [string, () => Screen][] = [
  ['01 card · demo hero (room $212 / $500)', () => cardScreen(state(), live(), 0)],
  ['02 card · short, SL set, profit', () => cardScreen(state({ positions: [pos({ side: 'SHORT', entry: 3_412.55, mark: 3_288.1, pnl: 124.45, liq: 3_690.2, liqDistPct: 12.2, stopLoss: 3_350, size: 1.2, symbol: 'ETHUSDT' })] }), live(), 0)],
  ['03 card · 1 of 3, tiny price coin', () => cardScreen(state({ positions: [pos({ symbol: '1000PEPEUSDT', entry: 0.012345, mark: 0.011987, size: 125_000, pnl: -44.75, liq: 0.010812, liqDistPct: -9.8 }), pos(), pos()] }), live(), 0)],
  ['04 card · no room left', () => cardScreen(state({ equity: 9_450, room: room({ used: 550, room: -50 }), locks: ['no room left today'], actionLocks: { add_margin: 'no room today', add_size: 'no room today' } }), live(), 0)],
  ['05 card · below floor', () => cardScreen(state({ equity: 8_990, room: room({ used: 210, room: 290, startOfDayEquity: 9_200 }), locks: ['equity below floor $9,000'], actionLocks: { add_margin: 'below floor', add_size: 'below floor', cut_half: 'below floor: close only', sl_breakeven: 'below floor: close only' } }), live(), 0)],
  ['06 card · cooldown', () => cardScreen(state({ room: room({ cooldownUntil: Date.now() + 7 * 60_000 }), locks: ['cooldown 7m after a loss'], actionLocks: { add_margin: 'cooldown', add_size: 'cooldown' } }), live(), 0)],
  ['07 card · stale feed', () => cardScreen(state(), stale('prices silent 12s'), 0)],
  ['08 card · no position', () => cardScreen(state({ positions: [] }), live(), 0)],
  ['09 card · big account numbers', () => cardScreen(state({ equity: 1_234_567.89, room: room({ dailyLimit: 61_728, used: 1_234, room: 60_494, startOfDayEquity: 1_234_567 }), positions: [pos({ size: 12.5, pnl: -12_345.67 })] }), live(), 0)],
  ['10 confirm · add margin, 2 options', () => confirmScreen(preview({}), 'suggested', live(), false)],
  ['11 confirm · requested (not allowed)', () => confirmScreen(preview({}), 'requested', live(), false)],
  ['12 confirm · add size needs stop', () => confirmScreen(preview({ kind: 'add_size', title: 'ADD SIZE  BTCUSDT', requested: null, suggested: { label: 'Set a stop-loss first', ok: false, ruleCheck: 'No stop: worst case is liquidation', lines: ['Use SL to breakeven, or set a stop on Bybit'] } }), 'suggested', live(), false)],
  ['13 confirm · cut grows to fit room', () => confirmScreen(preview({ kind: 'cut_half', title: 'CUT  BTCUSDT', suggested: { label: 'Suggested 54% (0.027)', ok: true, ruleCheck: 'OK · worst case fits room', lines: ['Size 0.050 → 0.023', 'Worst case $409 → $188', 'Books PnL −$14.26'] }, requested: { label: 'Requested 50% (0.025)', ok: true, ruleCheck: 'Allowed · worst case still over room', lines: ['Size 0.050 → 0.025', 'Worst case $409 → $204', 'Books PnL −$13.20'] } }), 'suggested', live(), false)],
  ['14 confirm · sending', () => confirmScreen(preview({ requested: null, suggested: { label: 'Add $190', ok: true, ruleCheck: 'OK · uses $190 of $212 room', lines: ['Liq 88,140 → 84,340'] } }), 'suggested', live(), true)],
  ['15 result · done', () => resultScreen(true, 'Margin +$190 BTCUSDT', 'liq 88,140 → 84,352')],
  ['16 result · not done (long reason)', () => resultScreen(false, 'Position changed since preview. Open it again.', 'Someone (or a stop) changed the position between preview and confirm.')],
  ['18 confirm · add size, stop warning', () => confirmScreen(preview({ kind: 'add_size', title: 'ADD SIZE  BTCUSDT', requested: null, suggested: { label: 'Add 0.010', ok: true, ruleCheck: 'OK · worst case $2 fits', lines: ['Size 0.010 → 0.020', 'Worst case $1 → $2', 'Stop 60,746 below new entry 60,757: books a loss'] } }), 'suggested', live(), false)],
  ['17 pairing', () => pairingScreen({ app: 'Horoi', bot: '@Horoitradebot', code: '804772' })],
];

let i = 0;
function show() {
  const [name, make] = fixtures[i];
  console.log(`[gallery] ${name}`);
  const label = document.getElementById('label');
  if (label) label.textContent = name;
  void render(make());
}

onGesture((g) => {
  if (g.kind === 'tap' || g.kind === 'down') i = (i + 1) % fixtures.length;
  else if (g.kind === 'up') i = (i - 1 + fixtures.length) % fixtures.length;
  else return;
  show();
});

void initBridge().then(() => {
  if (isMirrorMode()) {
    setMirrorElement(document.getElementById('mirror'));
    enableKeyboardMirror();
  }
  show();
});
