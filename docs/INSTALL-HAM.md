# Host God's Eye View — Ham Radio edition

The [beginner guide](https://kc5cw.github.io/gods-eye-view/) explains using an
existing app. This page is for the person installing and maintaining a copy.

## 1. Prepare

Use Git, npm and a supported Node.js engine: **24.14+ within 24.x, or 26.x**.
Use a modern WebGL-capable browser with hardware acceleration. The laptop/browser
renders the globe; the app server provides files and data/API proxies. A local
voice stack has separate, model-specific RAM/VRAM requirements and is optional.

```bash
git clone --branch ham-radio https://github.com/kc5cw/gods-eye-view.git
cd gods-eye-view
npm ci
```

Copy `.env.example` to `.env` in your editor, or use `cp .env.example .env` on
Linux/macOS (`Copy-Item .env.example .env` in PowerShell). Edit `.env` locally.
Never commit it. The application currently requires `GOOGLE_MAPS_API_KEY` at
startup; enable the Google Map Tiles API and restrict the key to that API and
your intended browser referrers. Map Tiles can incur charges: configure provider
quotas and billing alerts. A browser map key is client-visible by design.

Use `OPENSKY_AUTH_MODE=anon` for a keyless first look at flights, or configure
your own OpenSky credentials for higher limits. Other optional services are
listed in `.env.example` and [DATA_SOURCES.md](../DATA_SOURCES.md). No OpenAI key
is needed for mouse/keyboard controls or the Ham pass planner.

## 2. Install the geographic datasets

```bash
node scripts/download-boundaries.mjs
```

This downloads public Natural Earth polygons into ignored `.gev-data/`. It is
required for continent/country/state/territory outlines. City and park lookup
uses online OpenStreetMap services. Run once, not on every startup. Restart the
app after replacing a boundary dataset.

## 3. Start locally

```bash
npm run dev -- --host localhost --port 4173
```

Open `http://localhost:4173`. Choose **Overhead Satellite Pass** to open the Ham
pass form directly, or use **PSK Reporter** for the callsign/QTH flow. Use a public city for your first test, or enter your
station coordinates. Check the full [Ham-first guide](https://kc5cw.github.io/gods-eye-view/#ham-start).

`npm run build` verifies/builds the frontend. **A static `dist` upload is not the
complete app**: the data, catalog and voice routes are implemented in the Vite
server configuration. GitHub Pages hosts only this guide, not the dynamic app.

## 4. Remote browser / private LAN

Use your own trusted HTTPS certificate for the exact hostname used by clients.
The Vite config accepts:

```dotenv
HOST=0.0.0.0
PORT=4173
GEV_HTTPS_CERT_FILE=/absolute/path/to/fullchain.pem
GEV_HTTPS_KEY_FILE=/absolute/path/to/private.key
```

Start with `npm run dev` so the configured host/port are used. You may instead
use an authenticated HTTPS reverse proxy and keep the app bound to localhost.
The proxy must support WebSocket upgrades for voice. Do not disable certificate
verification or browser security to make a microphone work. Trust only a CA or
certificate you control; installing a CA affects your device's trust decisions.

**Do not expose the development server or model endpoints directly to the public
internet.** Anyone who can reach the key-brokering routes can use your quotas.
Firewall access to trusted devices or use a private VPN; public multi-user hosting
needs authentication, abuse limits and deployment hardening beyond this sample.
Enable the optional `GEV_RATELIMIT_*` guards and provider-side quotas, but do not
treat a per-IP limiter as a billing cap. See [SECURITY.md](../SECURITY.md).

## 5. Optional voice

For local processing use [Local voice setup](local-voice-fixes.md): a compatible
speech server, recognition/synthesis models and an Ollama/tool-capable LLM are
separate components. For the original cloud Realtime path, configure your own
OpenAI key server-side. A profile never contains either provider's API key.
Changing a local model uses the admin allowlist; the app does not install models.

## Operate and update

Use a non-root service account, keep `.env`/private keys readable only by that
account, and retain private configuration/source backups. Preserve `.gev-cache/`
when updating so orbital fetch backoff and last-good records survive restarts.
Do not clear rejected-source markers to hammer a feed. System time must be correct.

Follow [the upstream workflow](UPSTREAM.md), run the tests/build, stage the update,
then restart your app service if server configuration changed. A source-only
frontend change still needs clients to refresh. Check two profiles and a real
pass/footprint after deployment. Never check a credential-bearing built bundle
into the public repository.
