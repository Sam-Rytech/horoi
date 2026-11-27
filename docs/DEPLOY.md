# Deploying Horoi

The server runs on Fly.io: one always-on machine with a persistent volume for SQLite. It also
serves the glasses app at `/`, so the glasses talk to a single origin.

Hosts that sleep or wipe their disk do not work: a sleeping server stops the live card and the
Telegram alerts, and a wiped disk loses pairings, rule settings and the action log.

## Before you start

- Node 22 and `flyctl` (`fly auth login`).
- A **Bybit Demo Trading** API key: log in to Bybit, switch to Demo Trading, then create the key
  there with read + trade and **no withdraw** permission. Keys made outside Demo Trading do not work
  against the demo endpoints.
- A Telegram bot token from @BotFather.

## 1. Server on Fly.io

Run from the repo root; `fly.toml` builds the `Dockerfile`, sets `PORT` and `DB_PATH=/data/horoi.db`,
keeps one machine running and checks `/health`.

1. `fly apps create <name>` (and set `app = "<name>"` in `fly.toml`).
2. `fly volumes create <name>_data --region fra --size 1`, and match `source` under `[mounts]` in
   `fly.toml`. One volume, one machine: SQLite has one writer. Frankfurt is used because Bybit does
   not serve some regions (for example the UK).
3. Secrets:

   | Secret | Value |
   |---|---|
   | `BYBIT_KEY`, `BYBIT_SECRET` | the Demo Trading key |
   | `TELEGRAM_TOKEN` | from @BotFather |
   | `DEBUG_TOKEN` | optional: a long random string, to use `/debug/feed` in a demo |

   `fly secrets set BYBIT_KEY=... BYBIT_SECRET=... TELEGRAM_TOKEN=... --stage`
4. `fly deploy --ha=false`. Fly builds the image remotely; no local Docker is needed.
5. Open `https://<name>.fly.dev/health`: `"ok": true` once the Bybit streams are connected.

## 2. The glasses app

- **Whitelist:** `app/app.json` lists the server's origin under `permissions.network.whitelist`
  (`https://<name>.fly.dev` and `wss://<name>.fly.dev`). Change both when you change the app name;
  entries are full origins, no wildcards.
- **Simulator:** `node node_modules/@evenrealities/evenhub-simulator/bin/index.js https://<name>.fly.dev`,
  then send `/pair <code>` to the bot.
- **Installable package:** set the server address in `app/.env.ehpk` (`VITE_WS_URL=wss://<name>.fly.dev/ws`),
  then `npm run pack:ehpk` → `horoi.ehpk`. An installed package has no web host, so the address is
  built in.

## 3. Telegram

- One running server per bot token: Telegram delivers updates to only one poller, so leave
  `TELEGRAM_TOKEN` empty on your own machine while the deployed server uses it.
- The bot sets its own command list (`/pair`, `/rules`, `/report`, `/unpair`) on start.

## 4. Checks after deploy

- `/health` shows `"feed": "bybit-demo"` and `"ok": true`.
- Pair from the simulator; the card shows `ROOM TODAY` and a `LIVE` badge.
- Open a small Demo position: it appears on the card within a second.
- With `DEBUG_TOKEN` set: `curl -X POST https://<name>.fly.dev/debug/feed -H "x-debug-token: ..." -H "content-type: application/json" -d '{"on":false}'`
  → the badge shows `STALE` and actions lock within about 10 s; `{"on":true}` restores it.
- `npm run check` passes locally (53 checks).
- The checklist in `docs/SECURITY.md`.

## Optional settings

- `FEED=mock`: run without Bybit keys on a fake BTC position.
- `DNS_SERVERS=1.1.1.1,8.8.8.8`: only if the host's network cannot resolve `*.bybit.com`.
