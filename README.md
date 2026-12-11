### Setup

Requires Node.js 18 or newer.

```bash
npm install
npm start
```

Edit `config.yml` before starting, or provide settings through environment variables. Every variable is optional and overrides the matching value in `config.yml`.

**Environment Variables** Toggle names follow the path of the setting in `config.yml`, in uppercase, with dots and dashes turned into underscores. Invalid values are ignored.

### Dashboard

Open the app URL in a browser (`http://localhost:5000` locally) to get the dashboard.

* **Details** tab: server address, bot status (Online, Connecting, Offline), **Start** / **Stop** button, bot information and details (uptime, reconnect attempts, server check, last disconnect and kick), player stats (position, health, food, latency, dimension), the bot configuration, and the full `config.yml` settings grouped by section. Passwords and the Discord webhook are masked
* **Logs** tab: last 100 log lines with Refresh, Clear, Auto-scroll and Share

**Start** runs the `join` action and **Stop** runs `disconnect` (see below). The page updates live over a WebSocket, so nothing is polled. Uptime and connected time are counted in the browser from the start and connect timestamps. While at least one dashboard is open, player stats are pushed at most every `dashboardRefreshInterval` ms (and only when they changed). With no dashboard open, no live updates are processed.

```bash
curl -X POST https://your-app-domain.com/api \
  -H "Content-Type: application/json" \
  -d '{"action": "join"}'
```

**Actions**:

* `join`: Starts the bot
* `disconnect`: Stops the bot and keeps it offline until `join` or `reconnect` is called
* `reconnect`: Restarts the connection immediately

**Commands** (the value must be URL-encoded):

| Input | What it does |
|---|---|
| `status` | Returns the status and says it in game chat |
| `join`, `disconnect`, `reconnect` | Same as the actions above |
| `say <text>` | Makes the bot send `<text>` in game chat |
| `cmd <command>` | Makes the bot run `/<command>` |

```bash
curl "https://your-app-domain.com/api/cmd?input=say%20Hello"
```

`say` and `cmd` need the bot to be in the server, otherwise the reply is `409` with `Bot not connected`.

### Notes

After a disconnect, the bot pings the server and rejoins once it reports online. While the server is offline it checks every 5 minutes and stops after 30 failed checks, then stays stopped until `join` or `reconnect` is called (see `utils.server-watch` in `config.yml`).

On Aternos, enable cracked mode and install ViaVersion, ViaBackwards, and ViaRewind if the server version differs from the bot.

---

**Not affiliated with Aternos, Mojang, or Microsoft. Automated clients may violate hosting terms. This bot does not bypass queue limits.**
