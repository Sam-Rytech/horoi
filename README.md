# Horoi

> *Horoi* (ὅροι) were the boundary stones of ancient Athens. One at the edge of the Agora reads "I am the boundary of the market."

**Prop-firm rules, enforced at a glance on Even Realities G2.** Horoi shows how much loss room you have left today, and only lets you act in ways that keep you inside your rules, on data that is provably fresh.

Built during the hackathon on DoraHacks (23–29 Nov 2026); first commit 26 Nov 2026, no pre-hackathon code. Track: **Exchanges & Stocks** (Bybit), with a Telegram bot on top.

Independent project, not affiliated with Bybit, Even Realities or Telegram.

Safety: **Bybit Demo Trading only** · keys never leave the server · no withdraw permission. **Not financial advice.** Horoi applies the limits you set; alerts are best effort and can be late or missed.

Website: https://horoi.vercel.app · [Demo video](https://youtu.be/qMLI04IANU8) · Live server: https://horoi.fly.dev · Bot: [@Horoitradebot](https://t.me/Horoitradebot)

---

## The problem

Funded-trader programs ("prop firms") fail you for one bad day: lose more than ~5% of the day's starting equity, or dip below a drawdown floor, and the account is gone. The breach usually happens in the moment: a trader adds to a loser, widens a stop, or adds margin "just this once", and does the maths after.

The numbers that matter (room left today, distance to liquidation, worst case if the stop is hit) live on a screen the trader isn't looking at while they stare at the chart.

## Who it's for

Traders on prop-firm-style rules who want the limits in their eyeline and a hard stop on actions that would break them. The demo runs on Bybit's Demo Trading account.

## What it does

**On the glasses: one card, always fresh**
```
ROOM TODAY  $212 / $500                ● LIVE 1s
━━━━━━━━━━━━━━━━──────
BTCUSDT LONG 0.050 @ 96,840
Mark 96,312   PnL −$26.40
Liq 88,140 · 8.5% away
SL not set
Risk/trade 1.9% of 3% · Hold = actions
```
- **Room today** = daily loss limit − loss since the start of the UTC day (floating PnL included, like most prop firms).
- **Freshness badge**: `● LIVE` (< 3 s), `○ 5s`, `!! STALE` (> 10 s or a missed message). Stale data **locks every action**, on the glasses and on the server.
- Swipe between positions; long-press for actions.

**Actions that can only keep you inside your rules**
Long-press → *Add margin · Add size · SL to breakeven · Cut 50% · Close*. Every action goes through the same pipeline:
1. **Preview** (freshness and rules checked) shows the **size that fits**, next to what you asked for. Example: asking to double the position offers *"Suggested +0.032"* when only that much fits today's room. Swipe to compare.
2. **Confirm** within 15 s → the server re-checks freshness, **re-reads the position from Bybit**, re-checks the rules, then executes **once** (`orderLinkId` = preview id).
3. Result screen + a Telegram audit line.

**Rules** (per Telegram chat, editable with `/rules`)
| Rule | Default | Locks |
|---|---|---|
| Daily loss limit | 5% of start-of-day equity | Room ≤ 0 → risk-adding actions (Cut / SL / Close stay allowed) |
| Max drawdown floor | 10% below starting balance | Below floor → only Close |
| Per-trade risk cap | 3% of equity (to the stop; to liquidation if no stop) | Add size is sized to fit |
| Cooldown | 10 min after a losing close | Risk-adding actions |

**Telegram (glasses closed)**
- **Near-breach alert** when < 25% of the day's room is left or a position is within 3% of liquidation, and the glasses have been silent for 30 s. Buttons (*Cut 50% · SL to BE · Close*) run the **same** preview → confirm pipeline.
- **Daily report** at 00:00 UTC; `/report` for today so far.

## How it works

```
Even G2  ⇄  Even app WebView (glasses app, Vite + TS, Even Hub SDK 0.0.16)
                 │ wss://horoi.fly.dev/ws   (the only whitelisted origin)
                 ▼
Horoi server on Fly.io (Node 22 · Fastify · ws · SQLite · grammY)
  ├─ Bybit Demo: signed v5 REST + private WS (position, wallet) + public tickers (mark price)
  ├─ Rule engine (room, floor, risk, cooldown) on USDT equity
  ├─ Action pipeline (preview → confirm → re-check → execute once)
  └─ Telegram bot: /pair, /rules, /report, alerts with action buttons
```
- **No key in the glasses app.** The app talks to one origin; every exchange call is signed on the server.
- **Freshness is end to end.** The server sends a `seq` number on every message plus a 1 s heartbeat carrying exchange-feed health (price stream and account stream checked separately). A gap or silence locks actions until a full snapshot arrives.
- **Rules use the settle coin (USDT) only.** The demo account also holds BTC/ETH/USDC. Counting them would let spot price moves eat "room" without any trade.

## Built and tested

- 53 automated checks (`npm run check`): rule maths, sizing (incl. the "size that fits" and stop-past-entry warning), alerts and reports.
- Run live on Bybit Demo from the glasses: Add margin (liq 54,792 → 51,781), SL to breakeven, Add size, Cut, Close; stale feed → every action locked; losing close → cooldown lock; Telegram alert with glasses closed → Cut 50% from the alert executed.
- **Tested in the official Even Hub simulator (0.9.5); not yet on G2 hardware** (we don't have a pair). The app packs as an installable `.ehpk` (`npm run pack:ehpk`), and a packaged build was verified to pair with the live server.
- A dev-only screen gallery (`app/gallery.html`) renders every screen with fixture data in the simulator; it was used for the layout pass.

## Run it yourself

Requires **Node 22** and a **Bybit Demo Trading API key** (read + trade, **no withdraw**), plus a Telegram bot token.

```bash
npm install
cp .env.example .env        # BYBIT_KEY, BYBIT_SECRET, TELEGRAM_TOKEN
npm run gate:g1             # optional: end-to-end Bybit Demo check (opens + closes a tiny position)
npm run build && npm start  # http://localhost:8080 (glasses app) · ws://localhost:8080/ws
npm run check               # 53 checks
```
- Simulator: `node node_modules/@evenrealities/evenhub-simulator/bin/index.js http://localhost:8080`, then send `/pair <code>` to your bot.
- `FEED=mock` runs on a fake BTC position without Bybit keys.
- `DEBUG_TOKEN=<secret>` enables `/debug/feed` (cut the exchange feed to see stale-locking) and `/debug/pair`.
- `DNS_SERVERS=1.1.1.1,8.8.8.8`: only if your network can't resolve `*.bybit.com`.
- Deploy: `fly deploy` (see `fly.toml`; secrets via `fly secrets set`). Installable package: `npm run pack:ehpk`.

## What existed before 23 Nov

**Nothing.** All code in this repo, including the `app/src/g2/` toolkit (screen renderer, input normaliser, freshness, pairing, socket), was written during the hackathon (23–29 Nov 2026). The same toolkit was copied into the sibling project, [Khwan](https://github.com/Sam-Rytech/khwan). Third-party: Even Hub SDK, Fastify, ws, grammY, undici, Vite, TypeScript.

**AI-assisted coding:** built with Claude Code (Anthropic) as a pair programmer. The author set the plan, the rules and the safety limits, and tested the flows on Bybit Demo, in Telegram and in the simulator.

## More

- [`docs/SECURITY.md`](docs/SECURITY.md): what is protected, the threats and the decisions, with a checklist.
- [`docs/DEPLOY.md`](docs/DEPLOY.md): Fly.io, secrets, the glasses package, checks after deploy.
- Licence: MIT, see [`LICENSE`](LICENSE).

## Feature requests

1. **Even Hub SDK: `CLICK_EVENT` (0) arrives as `undefined`.** Zero-valued enums are dropped in serialisation, so every app needs a "missing type = tap" special case.
2. **Even Hub: the contextual menu fires foreground events and can drop page containers.** After opening the long-press menu, `textContainerUpgrade` fails with "container not found". A dedicated menu-open/close event, and keeping containers alive, would remove a class of bugs.
3. **Even Hub simulator:** keep `setLocalStorage` across launches, recover after the PC sleeps, enforce the `app.json` network whitelist (so `wss://` entries can be validated without hardware), and let the automation API pick a contextual-menu item.
4. **Even Hub: publish the G2 font's glyph coverage.** `✓ ⚠ ◐ ↻` don't render; we found out by trial.
5. **Bybit Demo:** on UTA 2.0 `position.tradeMode` is always `0`, so isolated margin can't be read per position (we read `/v5/account/info` instead); a public market-data WS on the demo domain would also help.

