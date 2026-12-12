# Profit Pulse collector (24/7 analysis server)

Runs all day without anyone opening the website: streams every Deriv synthetic market, runs the same signal engine as the site,
paper-tracks every signal to build a real win-rate scorecard, and serves everything to the site. Optional Telegram alerts.
Needs Node.js 22 or newer. No npm packages.

## Free deploy (no card): Render + UptimeRobot
1. Put this folder in a GitHub repository.
2. Render.com > New > Web Service > pick the repo. Runtime Node, plan Free, start command `node server.js`, environment variable `NODE_VERSION=22` (the included render.yaml does this).
3. Copy the service URL, e.g. https://profitpulse-collector.onrender.com
4. Free Render services sleep after 15 minutes without requests. Create a free UptimeRobot monitor (HTTP, every 5 minutes) on `<your URL>/health` so it stays awake. 750 free hours a month covers one service all month.
5. In the website folder edit `assets/config.js`: `window.PP_SERVER="https://profitpulse-collector.onrender.com";` and upload it to InfinityFree.
Render may restart free services at any time. The collector reconnects by itself; the scorecard is saved to a temp file and may reset after a restart.

## Always-on alternative
Oracle Cloud Always Free VM (needs a card for verification, not charged): `node server.js` under pm2 or systemd.

## Telegram alerts (optional, works even with the phone browser closed)
Create a bot with @BotFather, send it a message, get your chat id, then set environment variables
`TG_TOKEN`, `TG_CHAT`, optional `ALERT_MIN` (default 70) and `ALERT_TYPES` (default all: rf,eo,ou,dm,hl,tn,ac,mu).

## Endpoints
`/health` · `/api/status` · `/api/signals?type=rf&hz=s&win=200&minc=55&dur=5&bar=4&bo=0.8&ab=0.05&mx=100` · `/api/digits` · `/api/scores`
Set `ALLOW_ORIGIN=https://profitpulse.site.je` to accept requests from your site only.
