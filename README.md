# Horoi

> *Horoi* (ὅροι) were the boundary stones of ancient Athens. One reads "I am the boundary of the market."

Prop-firm rules, enforced at a glance on **Even Realities G2** glasses. Horoi shows how much loss room you have left today, and only lets you act in ways that keep you inside your rules, on data that is provably fresh.

**Status:** work in progress for the hackathon (core loop working on Bybit Demo Trading). Full write-up, demo video and setup guide to follow.

## What works today
- Pair the glasses with a 6-digit code sent to the Telegram bot.
- Live card: room today, position, mark, PnL, liquidation distance, risk per trade, freshness badge (`● LIVE` / `!! STALE`).
- Rule engine: daily loss limit, max drawdown floor, per-trade risk cap, cooldown after a losing close. `/rules` in Telegram shows and edits them.
- Actions from the glasses' long-press menu: Add margin, Add size, SL to breakeven, Cut 50%, Close. Each one is previewed with the size that fits the rules, re-checked against the exchange at confirm, and executed once.
- Stale data or a broken rule locks actions, on the glasses and on the server.

## Safety
Bybit **Demo Trading only**. API keys live only on the server (never in the glasses app). Keys have no withdraw permission. No investment advice.

## Layout
- `app/`: glasses app (Vite + TypeScript, Even Hub SDK 0.0.16). `app/src/g2/` is a small toolkit for G2 screens, input and freshness.
- `server/`: Fastify + WebSocket + SQLite + grammY bot, deployed on Fly.io.
- `shared/`: protocol types. `scripts/`: Gate G1 check, rule and sizing checks, demo helpers.

## Run locally
```bash
npm install
cp .env.example .env   # fill in Bybit demo keys + Telegram token
npm run build && npm start
npm run check          # rule + sizing checks
```

## Built during the hackathon
All code in this repo, including the `app/src/g2/` toolkit, was written during the hackathon (from 23 Nov 2026). The same toolkit is copied into the sibling project, Khwan. Built with AI-assisted coding (Claude Code).
