// Horoi glasses app: pairing → live card (room today, position, freshness)
// → long-press menu → confirm screen with the size that fits → result.

import type { PreviewView, ServerMsg, StateView } from '../../shared/protocol';
import { exitApp, initBridge, isMirrorMode } from './g2/bridge';
import { Freshness } from './g2/freshness';
import { enableKeyboardMirror, onGesture } from './g2/input';
import { clearDeviceToken, getDeviceToken, pairingScreen, setDeviceToken } from './g2/pairing';
import { invalidate, render, setMirrorElement } from './g2/screen';
import { defaultWsUrl, Socket } from './g2/socket';
import { mountPhone, renderPhone } from './phone';
import { cardScreen, lockReason, MENU_ACTION, MENU_IDS, messageScreen } from './screens/card';
import { busyScreen, type Choice, confirmScreen, optionFor, resultScreen } from './screens/confirm';

const APP = 'horoi';
const VERSION = '0.2.0';
const BOT = (import.meta.env.VITE_BOT_NAME as string | undefined) ?? '@Horoitradebot';
const WS_URL = (import.meta.env.VITE_WS_URL as string | undefined) || defaultWsUrl();
const RESULT_MS = 5_000;

type Mode = 'connecting' | 'pairing' | 'card' | 'busy' | 'confirm' | 'sending' | 'result';

let mode: Mode = 'connecting';
let state: StateView | null = null;
let posIdx = 0;
let pairCode = '';
let preview: PreviewView | null = null;
let choice: Choice = 'suggested';
let result: { ok: boolean; message: string; detail?: string; until: number } | null = null;
let busyTitle = '';
const fresh = new Freshness();

function backToCard() {
  preview = null;
  result = null;
  mode = state ? 'card' : 'connecting';
  draw();
}

function showResult(ok: boolean, message: string, detail?: string) {
  preview = null;
  result = { ok, message, detail, until: Date.now() + RESULT_MS };
  mode = 'result';
  draw();
}

function draw() {
  renderPhone({
    mode: mode === 'pairing' ? 'pairing' : state ? 'live' : 'connecting',
    online: socket.open,
    bot: BOT,
    code: pairCode,
    fresh: fresh.state,
    state,
  });
  switch (mode) {
    case 'pairing':
      return void render(pairingScreen({ app: 'Horoi', bot: BOT, code: pairCode }));
    case 'card':
      if (!state) break;
      posIdx = Math.min(posIdx, Math.max(0, state.positions.length - 1));
      return void render(cardScreen(state, fresh, posIdx));
    case 'busy':
      return void render(busyScreen(busyTitle));
    case 'confirm':
    case 'sending':
      if (!preview) break;
      return void render(confirmScreen(preview, choice, fresh, mode === 'sending'));
    case 'result':
      if (!result) break;
      return void render(resultScreen(result.ok, result.message, result.detail));
  }
  void render(messageScreen('HOROI', socket.open ? 'Syncing…' : 'Connecting to server…'));
}

const socket = new Socket({
  url: WS_URL,
  async onOpen() {
    fresh.startResync('reconnected');
    const deviceToken = (await getDeviceToken()) || undefined;
    socket.send({ t: 'hello', deviceToken, app: APP, version: VERSION });
    draw();
  },
  onClose() {
    // A pending confirm can't complete without the server; drop it.
    if (mode === 'confirm' || mode === 'busy') backToCard();
    draw();
  },
  onMessage(m: ServerMsg) {
    switch (m.t) {
      case 'pair':
        mode = 'pairing';
        pairCode = m.code;
        break;
      case 'paired':
        void setDeviceToken(m.deviceToken);
        mode = 'connecting';
        fresh.startResync('paired');
        socket.send({ t: 'sync' });
        break;
      case 'snapshot':
        fresh.onSnapshot(m.seq);
        fresh.setFeed(m.feed.ok, m.feed.reason);
        state = m;
        if (mode === 'connecting' || mode === 'pairing') mode = 'card';
        break;
      case 'delta':
        if (!fresh.onDelta(m.seq)) {
          socket.send({ t: 'sync' });
          break;
        }
        fresh.setFeed(m.feed.ok, m.feed.reason);
        state = m;
        break;
      case 'hb':
        if (!fresh.onDelta(m.seq)) {
          socket.send({ t: 'sync' });
          break;
        }
        fresh.setFeed(m.feed.ok, m.feed.reason);
        break;
      case 'preview':
        if (mode !== 'busy') break; // user backed out meanwhile
        preview = m.preview;
        // Start on the suggested option: it is the one that fits the rules.
        choice = 'suggested';
        mode = 'confirm';
        break;
      case 'result':
        if (mode === 'busy' || mode === 'sending' || (mode === 'confirm' && m.previewId === preview?.previewId)) {
          showResult(m.ok, m.message, m.detail);
          return;
        }
        break;
      case 'error':
        if (m.code === 'bad_token') {
          void clearDeviceToken().then(() => socket.send({ t: 'hello', app: APP, version: VERSION }));
        }
        console.warn('[horoi] server error', m.code, m.message);
        break;
    }
    draw();
  },
});

function resync(reason: string, force = true) {
  // The OS contextual menu also fires foreground events. If data is still flowing,
  // don't lock: the menu choice that follows must not bounce as "Locked".
  if (force || !socket.open || fresh.ageMs > 3_000) fresh.startResync(reason);
  socket.ensureAlive();
  socket.send({ t: 'sync' });
  draw();
}

function startAction(itemID: number) {
  const kind = MENU_ACTION[itemID];
  if (!kind || !state) return;
  const why = lockReason(state, fresh, kind, posIdx);
  if (why) return showResult(false, 'Locked', why);
  const p = state.positions[posIdx];
  busyTitle = p.symbol;
  mode = 'busy';
  socket.send({ t: 'action.preview', kind, symbol: p.symbol });
  draw();
}

onGesture((g) => {
  if (g.kind === 'foreground') {
    invalidate(); // host may have dropped our page while we were away
    return resync('resumed', false);
  }

  switch (mode) {
    case 'card':
      if (g.kind === 'double') void exitApp();
      else if (g.kind === 'up' && posIdx > 0) posIdx--;
      else if (g.kind === 'down' && state && posIdx < state.positions.length - 1) posIdx++;
      else if (g.kind === 'menu') {
        if (g.itemID === MENU_IDS.refresh) return resync('refresh');
        return startAction(g.itemID);
      }
      break;
    case 'confirm':
      if (!preview) break;
      if (g.kind === 'double') return backToCard();
      if ((g.kind === 'up' || g.kind === 'down') && preview.requested) choice = choice === 'suggested' ? 'requested' : 'suggested';
      if (g.kind === 'tap') {
        if (fresh.locked) return showResult(false, 'Locked', fresh.reason);
        if (Date.now() > preview.expiresAt) return showResult(false, 'Preview expired', 'Open the action again.');
        if (!optionFor(preview, choice).ok) break; // footer already says why
        mode = 'sending';
        socket.send({ t: 'action.confirm', previewId: preview.previewId, choice });
      }
      break;
    case 'result':
    case 'busy':
      if (g.kind === 'tap' || g.kind === 'double') return backToCard();
      break;
    default:
      if (g.kind === 'double') void exitApp();
  }
  draw();
});

async function boot() {
  await initBridge();
  mountPhone(document.getElementById('phone'));
  if (isMirrorMode()) {
    document.getElementById('mirror-wrap')?.removeAttribute('hidden');
    setMirrorElement(document.getElementById('mirror'));
    enableKeyboardMirror();
  }
  draw();
  socket.connect();
  // Heartbeat: while the app is open the server holds Telegram alerts back.
  setInterval(() => socket.send({ t: 'ping' }), 10_000);
  // Tick: badge age, confirm countdown, expiry and result auto-return.
  setInterval(() => {
    if (mode === 'confirm' && preview && Date.now() > preview.expiresAt + 1000) return showResult(false, 'Preview expired', 'Open the action again.');
    if (mode === 'result' && result && Date.now() > result.until) return backToCard();
    if (mode === 'card' || mode === 'confirm') draw();
  }, 1000);
}

void boot();
