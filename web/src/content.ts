/**
 * Every word on the page. The trading day in `day` is an illustration built
 * from Horoi's real rules and a Bybit Demo account's real starting equity;
 * the prices are representative, not a record of one session.
 */

export const links = {
  bot: 'https://t.me/Horoitradebot',
  code: 'https://github.com/Sam-Rytech/horoi',
  security: 'https://github.com/Sam-Rytech/horoi/blob/main/docs/SECURITY.md',
  licence: 'https://github.com/Sam-Rytech/horoi/blob/main/LICENSE',
};

export const nav = [
  {label: 'The day', href: '#day'},
  {label: 'Rules', href: '#rules'},
  {label: 'Screens', href: '#screens'},
  {label: 'Safety', href: '#safety'},
];

export const hero = {
  eyebrow: 'Prop-firm rules · Even Realities G2 · Bybit Demo',
  title: ['Stay inside', 'the line.'],
  body: 'Horoi puts your prop-firm limits in your eyeline: the loss room left today, the distance to liquidation, and only the actions that keep you inside your rules.',
  inscription: 'ΗΟΡΟΣ ΕΙΜΙ ΤΗΣ ΑΓΟΡΑΣ',
  translation: 'I am the boundary of the market. A boundary stone, Athenian Agora.',
  caption: 'The live card on G2, captured in the Even Hub simulator.',
  primary: 'Open the Telegram bot',
  secondary: 'Read the code',
};

/** The trading day the scroll draws. Equity in USDT, time in UTC hours. */
export const day = {
  eyebrow: 'One trading day',
  heading: 'Scroll through a bad day.',
  start: 69988,
  limitPct: 5,
  entry: 96840,
  liq: 88140,
  beats: [
    {
      time: '06:00',
      title: 'A fresh day',
      body: 'Start-of-day equity $69,988. The daily limit sits 5% below it. Everything between is today’s room.',
      lens: 'Rules 5% · 10% · 3% · 10 min',
    },
    {
      time: '08:10',
      title: 'Long 1 BTC at 96,840',
      body: 'Today’s room is the full 5%: $3,499. The card shows it before you look at a chart.',
      lens: 'Risk/trade 1.9% of 3% · Hold = actions',
    },
    {
      time: '11:40',
      title: 'Price slides 2.4%',
      body: 'The bar drains in real time. Floating loss counts, like it does at most prop firms.',
      lens: 'Risk/trade 2.4% of 3% · Hold = actions',
    },
    {
      time: '13:05',
      title: 'You reach for more size',
      body: 'You ask for +0.050 BTC. Horoi offers +0.012: the most today’s room still allows. Nothing bigger can be confirmed.',
      lens: 'ADD SIZE  ▶ Suggested +0.012 · asked +0.050',
    },
    {
      time: '14:20',
      title: 'The room is gone',
      body: 'Every action that adds risk locks, on the glasses and on the server. Cut and close stay open.',
      lens: 'NO ROOM TODAY · Cut or close only',
    },
    {
      time: '14:24',
      title: 'Cut half. The line holds.',
      body: 'A cut goes through preview, confirm, a fresh read from Bybit and a single execution. The day ends inside your rules.',
      lens: 'DONE · Cut 0.500 BTCUSDT',
    },
  ],
};

export const rules = {
  eyebrow: 'The rules',
  heading: 'Four numbers you set once.',
  note: 'Defaults. Change any of them in Telegram with /rules.',
  items: [
    {value: '5%', name: 'Daily loss limit', body: 'of start-of-day equity. Once used, adding risk locks until 00:00 UTC.'},
    {value: '10%', name: 'Drawdown floor', body: 'below the starting balance. Below it, the only action left is close.'},
    {value: '3%', name: 'Risk per trade', body: 'of equity, to the stop, or to liquidation if no stop is set.'},
    {value: '10 min', name: 'Cooldown', body: 'after a losing close. No revenge trades.'},
  ],
};

export const fits = {
  eyebrow: 'The size that fits',
  heading: 'It offers what you can afford, next to what you asked for.',
  body: 'Hold the touchpad for actions: add margin, add size, stop to breakeven, cut half, close. Every one opens a preview with both sizes. Swipe to compare. Only a size that fits can be confirmed.',
  shots: [
    {src: '/img/confirm-suggested.png', alt: 'Add margin preview showing the suggested size that fits today’s room', caption: 'Suggested: the most margin today’s room allows.'},
    {src: '/img/confirm-requested.png', alt: 'Add margin preview showing the requested size marked as not allowed', caption: 'Requested: shown, explained, not allowed.'},
  ],
  steps: [
    {name: 'Preview', body: 'Fresh data and the rules must allow it. The size that fits is worked out here.'},
    {name: 'Confirm', body: 'One tap within 15 seconds. An old preview can’t be confirmed.'},
    {name: 'Re-check', body: 'The server re-reads the position from Bybit and runs the rules again.'},
    {name: 'Execute once', body: 'Logged before it is sent, with a unique order id. A double tap can’t repeat it.'},
  ],
};

export const screens = {
  eyebrow: 'On the glasses',
  heading: 'Every screen, as G2 draws it.',
  body: 'Captured in the official Even Hub simulator at the display’s own 576 × 288 pixels.',
  items: [
    {src: '/img/card.png', tag: 'Live', title: 'The card', body: 'Room today, position, liquidation, risk.'},
    {src: '/img/short.png', tag: 'Live', title: 'A short, in profit', body: 'Stop set, swipe between positions.'},
    {src: '/img/cut-fits.png', tag: 'Preview', title: 'Cut grows to fit', body: 'Cut enough to get back inside today’s room.'},
    {src: '/img/stop-warning.png', tag: 'Preview', title: 'Past the stop', body: 'Added size would put the stop beyond entry.'},
    {src: '/img/done.png', tag: 'Result', title: 'Done', body: 'Executed once, logged, sent to Telegram.'},
    {src: '/img/no-room.png', tag: 'Locked', title: 'No room left', body: 'Only cut or close.'},
    {src: '/img/stale.png', tag: 'Locked', title: 'Stale data', body: 'Ten seconds without prices locks every action.'},
  ],
};

export const telegram = {
  eyebrow: 'Glasses off',
  heading: 'One alert, with only the ways out.',
  body: 'If less than a quarter of today’s room is left, or a position comes within 3% of liquidation while the glasses are closed, the bot sends one alert. Its buttons run the same four steps. At 00:00 UTC it sends the day’s report.',
  alert: ['Near breach (glasses closed)', 'BTCUSDT liq 59,577 is 1.7% away', 'BTCUSDT LONG 0.01 @ 60,593 · PnL −$0.01', 'Room today $3,499 of $3,499'],
  buttons: ['Cut 50%', 'SL to breakeven', 'Close'],
  report: ['Horoi daily report · 27 Nov (UTC)', 'Equity $69,988 → $69,987', 'Room used $1 of $3,499', 'Actions: Cut ×1, Close ×1', 'Stopped by rules or stale data: 0'],
};

export const safety = {
  eyebrow: 'Safety',
  heading: 'Built for Bybit Demo Trading.',
  items: [
    {k: 'Account', v: 'Bybit Demo Trading only. Demo keys work only on Bybit’s demo API.'},
    {k: 'Keys', v: 'On the server only. The glasses app holds none and talks to one origin.'},
    {k: 'Withdrawals', v: 'Keys are made without withdrawal permission.'},
    {k: 'Stale data', v: 'Ten seconds without prices, or one missed message, locks every action.'},
    {k: 'Hardware', v: 'Tested in the official Even Hub simulator, not yet on G2 hardware.'},
    {k: 'Advice', v: 'None. Horoi applies the limits you set; alerts are best effort.'},
  ],
  more: 'Read the security notes',
};

export const closing = {
  wordmark: 'HOROI',
  line: 'Built during the hackathon on DoraHacks, 23 to 29 November 2026. Independent project, not affiliated with Bybit, Even Realities or Telegram.',
};
