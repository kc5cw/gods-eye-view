<div align="center">

<img src="public/logo.svg" width="130" alt="God's Eye View eye and globe logo">

# God's Eye View
### HAM RADIO v<!-- HAM_VERSION -->0.5.8<!-- /HAM_VERSION -->

**Your callsign. Your station. Your next satellite pass.**

An independent amateur-radio-focused edition of [Bilawal Sidhu's God's Eye View](https://github.com/bilawalsidhu/gods-eye-view), maintained by [kc5cw](https://github.com/kc5cw). Original MIT licence and attribution retained.

**[Start here: beginner guide](https://kc5cw.github.io/gods-eye-view/) · [Install](docs/INSTALL-HAM.md) · [Ham changelog](docs/HAM-CHANGELOG.md) · [Download](https://github.com/kc5cw/gods-eye-view/archive/refs/heads/ham-radio.zip)**

</div>

## Ham Radio first

1. Open your running app and choose **OVERHEAD SATELLITE PASS** from the three Ham-first choices at the top. It opens the same Ham Radio panel available under **DATA LAYERS**.
2. Choose **HAM RADIO** for the default grey-line view, or **PSK REPORTER** to map recent contributed endpoints by callsign or QTH.
3. Enter a station address/place or exact coordinates. Choose the mode, minimum elevation and search window.
4. Click **Predict next 10 passes**, then expand a pass for pointing, sky path, TX/RX frequencies, modes, Doppler references and source notes.
5. Use **Footprints** to see the projected path. Select a satellite, unlock the top **Zulu clock**, then scroll/step, pause/play, enter UTC or reset live.
6. Save your workspace with **Callsign profiles**, below the Eye/title. Each callsign has its own station, filters, layers and display setup.

**No microphone or LLM is required for these controls.** The grey line is on by default with Ham Radio, with a readable night side. The [Ham-first guide](https://kc5cw.github.io/gods-eye-view/#ham-start) explains the whole workflow.

> Predictions are not guaranteed contacts. Catalog membership does not prove a transponder is on. Verify current operator instructions, frequencies/modes and your privileges before transmitting. Azimuths are true north; orbital data is propagated, not live satellite telemetry.

## What this edition adds

| Area | Capability |
|---|---|
| Ham pass planning | Next ten qualifying passes, AOS/peak/LOS, useful windows, sky plot, true azimuth/elevation, range, radio modes, Doppler and CSV export |
| PSK Reporter | First-launch callsign/QTH prompt, recent reported TX/RX endpoints and geodesic paths; five-minute source-respecting cache |
| Reference map | Country/state boundaries and labels are on by default; Natural Earth world cities plus all Census 2025 U.S. places progressively appear by importance and zoom |
| Callsign workspaces | Up to 20 browser-local profiles; autosave; separate station, layer, map and display settings |
| Satellite time | Locked Zulu counter; wheel/interval steps, pause/play at 1×, UTC entry, live reset; predicted position/footprint synchronization |
| Orbital freshness | Automatic refresh/cache health, epoch-based age, >24-hour banner and per-tab-session dismissal |
| Grey line | Solar day/night and twilight boundary; default on with Ham; adjustable night visibility; synchronized time previews |
| Space exploration | Iridium selection, launch-provider SpaceX filter, JPL-based Webb tracking, official public Webb image/science panel |
| Geographic outlines | Continents, countries, states, territories, cities, parks and named areas from published boundaries |
| Optional local voice | Compatible local speech recognition, tool-capable LLM and speech synthesis; administrator model allowlist |

The original globe's flight/cockpit, ships, earthquakes, fires, traffic, public-camera, radio and infrastructure layers remain available. Source coverage and update rates vary. Sensor looks and reconstructed/simulated views are labelled visualizations, not measurements. [Data sources](DATA_SOURCES.md) · [Original project's overview](https://github.com/bilawalsidhu/gods-eye-view#readme).

## Run your own copy

Requires Git and Node **24.14+ within 24.x, or 26.x**, plus a WebGL-capable browser.

```bash
git clone --branch ham-radio https://github.com/kc5cw/gods-eye-view.git
cd gods-eye-view
npm ci
```

Copy `.env.example` to `.env` and configure your own `GOOGLE_MAPS_API_KEY` with Map Tiles API enabled. Restrict the key, set quotas/billing alerts, and never commit it. For a keyless aircraft first look, set `OPENSKY_AUTH_MODE=anon`; voice and other optional services have separate configuration.

```bash
node scripts/download-boundaries.mjs
npm run dev -- --host localhost --port 4173
```

Open **http://localhost:4173**. The boundary download runs once and is needed for the broad geographic-outline datasets.

**The GitHub Pages site is the guide, not a hosted live app.** The app needs a Node server for API/catalog/voice proxies; uploading only `dist` will not provide those routes. Keep the development server private. For LAN access and remote microphones, use trusted HTTPS and appropriate firewall/authentication controls. Do not expose model endpoints or key-brokering routes directly to the internet.

[Complete installation, HTTPS and operating guide](docs/INSTALL-HAM.md) · [Security](SECURITY.md)

## Profiles and privacy

Profiles are local to the browser and exact app origin, not cloud accounts or callsign verification. They do not save API keys, audio, transcripts, old predictions or drawn geometry. Shared links pause autosave until you choose to adopt the shared view. Callsign/station fields are not added to share links, but the camera location is still in a shared URL. Address/terrain lookups contact their data providers.

[Profile details and limitations](docs/callsign-profiles.md)

## Voice is optional

Use buttons first. For speech, configure either the original cloud Realtime path or a **compatible local speech server + STT + tool-capable LLM + TTS**. Ollama alone is not a complete speech pipeline. The app does not download models or change GPU placement.

[Local voice setup and compatibility notes](docs/local-voice-fixes.md)

## Documentation

- [Beginner website: Ham Radio first](https://kc5cw.github.io/gods-eye-view/)
- [Pass calculation and radio data](docs/ham-pass-planner.md)
- [PSK Reporter view](docs/psk-reporter.md)
- [Zulu clock and preview limits](docs/satellite-zulu-time.md)
- [Grey line](docs/ham-grey-line.md) · [Orbital freshness](docs/orbital-freshness.md)
- [Webb and SpaceX data](docs/space-explorer.md) · [Geography and footprints](docs/geography-and-ground-tracks.md)
- [Installation](docs/INSTALL-HAM.md) · [Profiles](docs/callsign-profiles.md)
- [Map labels, Census places and private USPS staging](docs/map-reference.md) · [USPS importer](docs/usps-city-import.md)
- [Upstream merge/cherry-pick workflow](docs/UPSTREAM.md)
- [Contributing](CONTRIBUTING.md) · [Testing](TESTING.md) · [Ham release notes](docs/HAM-CHANGELOG.md)

## Keep upstream updates optional

**`ham-radio` is the edition/default branch; `main` is the clean upstream branch.**

```bash
git remote add upstream https://github.com/bilawalsidhu/gods-eye-view.git
git fetch upstream
git log --oneline ham-radio..upstream/main
```

If the remote already exists, inspect `git remote -v`. Merge upstream or cherry-pick selected fixes on a review branch, test them, then merge into `ham-radio`. Fetching alone does not modify your edition. See [the maintenance guide](docs/UPSTREAM.md); never reset the Ham branch to upstream to “sync” it.

## Validate a change

```bash
npm test
npm run test:ham
npm run build
npm run check:publication
```

The original allocation microbenchmarks require Node 24; Node 26 skips those two calibrated probes with a warning. Server tests are included in `test:ham`. Keep live source/browser/voice checks separate from deterministic unit tests.

Version branding comes from `package.json`. After a version bump, run `npm run docs:version` to update the static guide/README labels. Publish only after testing and scanning for private data.

## Licence and acknowledgements

The app source is [MIT licensed](LICENSE). Original God's Eye View copyright and authorship are preserved; this fork is not an official release or endorsement by the original author, AMSAT, NASA, ESA, CSA, Google or the data providers. Satellite/launch/boundary/image data and imagery retain their own licences and required attribution. Do not remove visible credits.

Contributions and reproducible issues are welcome. Avoid uploading secrets, private station locations or personal profile data with bug reports.
