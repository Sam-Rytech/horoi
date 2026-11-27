# Horoi security

Scope: what the server, the glasses app and the Telegram bot do to keep an exchange account, its
API keys and its users safe. Horoi is built for **Bybit Demo Trading**; nothing here makes it
ready for real money. Not legal or financial advice.

## What we protect

| Asset | Why it matters |
|---|---|
| Bybit API key and secret | Whoever holds them can trade the account |
| The trading account itself | A wrong, repeated or stale-data action can lose money (demo money here, real money if misused) |
| Device tokens (paired glasses) | A paired device can request trading actions |
| Telegram chat ids and first names | Personal data; the chat is also where actions can be confirmed |
| Rule settings and the action log | They decide what is allowed and record what was done |

There is no custody, no withdrawal path and no user money on the server.

## Keys never leave the server

1. **No secret in the glasses app.** The Even app WebView can be inspected and anything shipped in
   the app can be extracted, so the app holds no key. It talks to exactly one origin
   (`app.json` network whitelist) over a WebSocket; every exchange call is made and signed on the
   server (HMAC-SHA256, Bybit v5).
2. **Least privilege.** The key must be created in Bybit Demo Trading with read + trade only and
   **no withdraw permission**. The REST base defaults to `api-demo.bybit.com`; demo keys do not work
   on the live domain. The scripts that open test positions (`gate-g1.ts`, `demo-position.ts`) refuse to run against anything but the demo host.
3. **Secrets only in the host's secret store** (`fly secrets`). `.env` is git-ignored;
   `.env.example` lists every variable the code reads and nothing else.
4. **Logs never contain** signed request headers, API keys, device tokens or Telegram tokens.
   Bybit errors are logged as code and message only.

## Pairing a pair of glasses

The glasses show a 6-digit code; the user sends `/pair <code>` to the bot.

- A code is random, single use, valid for 10 minutes, and only while that glasses connection is open.
- **Brute force:** at most 5 wrong codes per Telegram chat per 10 minutes (`server/src/limits.ts`).
- On success the server issues a random 192-bit device token, stored by the glasses app in the Even
  app's local storage. An unknown token is rejected and the glasses show a new code.
- `/unpair` removes every device paired to that chat.
- **Known limit (single account):** one server trades one Bybit account. Every paired chat sees and
  can act on that account; pairing requires seeing the code on the glasses. A multi-user version needs
  one key per user, encrypted at rest.

## Actions cannot run on stale data, twice, or against the rules

Every action (glasses menu or Telegram alert button) uses one pipeline (`server/src/actions.ts`):

| Step | Check | Decision |
|---|---|---|
| Preview | Exchange feed fresh? Rules allow this action? Position exists? | Refused with the reason, counted in the daily report |
| Preview | Size | The suggested size is computed to fit today's room (90% of it) and the per-trade risk cap; a requested size that does not fit cannot be confirmed |
| Confirm | Preview younger than 15 s and from the same chat? | Otherwise refused |
| Confirm | Feed still fresh, rules still allow it | Re-checked, not reused from the preview |
| Confirm | Position unchanged on the exchange | Re-read from Bybit's REST API (size, side, entry); any change refuses the action |
| Execute | Runs once | The action is written to `action_log` (primary key = preview id) **before** the exchange call; orders carry `orderLinkId` = preview id, so a repeated tap or retry cannot double-execute |

**Freshness is end to end.**
- The server tracks the price stream and the account stream separately (5 s and 12 s of silence),
  and sends a heartbeat every second carrying that health.
- Every server message has a sequence number. The glasses lock actions when nothing arrived for
  10 s, when a number is skipped, or while resyncing after the app returns to the foreground.
- The server applies the same freshness gate itself, so a modified client cannot bypass it.

**Rules decide what is allowed** (`server/src/rules.ts`): no room left → risk-adding actions locked;
below the drawdown floor → only Close; cooldown after a losing close → risk-adding locked. Rules are
computed on the settle coin (USDT) equity only, so price moves of other coins in the account cannot
change them.

## Telegram

- Alert buttons only start a **preview**; nothing executes without the explicit Confirm button, which
  runs the full pipeline above.
- A Confirm is accepted only from the chat the preview was made for.
- Alerts are never sent from stale data, and are held back while the glasses are open.
- The bot token is a host secret and is never logged.

## Abuse and availability

- Request bodies are capped at 16 KB.
- The only public HTTP routes are the glasses app and `/health`. `/debug/*` routes exist only when
  `DEBUG_TOKEN` is set and require it in the `x-debug-token` header.
- The server runs on an always-on host with a persistent volume (one machine, SQLite has one writer).
- Errors return a short message, never a stack trace.

## Supply chain

- Lockfile committed; deployments use `npm ci`.
- Dependencies are limited to the Even Hub SDK, Fastify, ws, grammY and undici on the server side.

## Data and retention

Stored in SQLite on the server: paired devices (token, Telegram chat id, first name), each chat's
rule settings, the start-of-day equity per UTC day, the action log, and per-day counters for the
report. No email, no phone number, no password. `/unpair` removes a chat's devices.

## Checklist with evidence

- [x] No key or secret in the glasses bundle (built `dist/app` searched for every `.env` value: none found).
- [x] Stale feed locks every action, on the glasses and on the server (live test 26 Nov: feed cut →
      `LOCKED · prices silent 16s`; server marked the feed stale after about 8 s).
- [x] Position re-read before execution (`actions.ts`; "Position changed since preview" path).
- [x] Each action runs once (`action_log` primary key; `orderLinkId` = preview id).
- [x] Rule maths: 16 checks; sizing incl. "size that fits": 24 checks; alerts and reports: 13 checks
      (`npm run check`, 53 total).
- [x] Cooldown after a losing close (live test: `LOCKED · cooldown 9m after a loss`).
- [x] Telegram alert buttons go through preview and Confirm (live test: Cut 50% from an alert executed
      on Bybit Demo and appeared in the action log).
- [x] `/pair` brute force limited; request bodies capped.
- [ ] Multi-user accounts with per-user keys (out of scope for the demo).
- [ ] Tested on G2 hardware (simulator only so far).
