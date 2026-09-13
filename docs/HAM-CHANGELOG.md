# Ham Radio edition changelog

## 0.5.3 — 2026-09-12

- Extends private bundled-data Location search to U.S. states, countries, territories and continents.
- Frames administrative results from their real Natural Earth boundaries without requiring Google Geocoding API access.
- Recognizes state names, postal abbreviations and explicit phrases such as “state of Arkansas” or “country of Georgia.”

## 0.5.2 — 2026-09-12

- Resolves exact U.S. city searches locally from the bundled Census place pack, including city/state disambiguation such as Castle Rock, CO.
- Resolves globally important exact city names from the bundled Natural Earth pack before using an optional network geocoder.
- Keeps typed and voice-driven city navigation working when the map key has Map Tiles enabled but not the separate Google Geocoding API.

## 0.5.0 — 2026-08-28

- Enables country/state boundaries and labels by default from a compact, pinned Natural Earth 1:50m pack.
- Adds all 32,350 Census 2025 U.S. places, ranked by Vintage 2025 population so cities become progressively denser with zoom; Castle Rock, Colorado is included.
- Adds reproducible data builders, in-app attribution, voice aliases, documentation, and a Git-ignored staging importer for licensed USPS City State aliases.

## 0.4.0 — 2026-08-28

- Adds a token-free City Labels data layer over every map stack, backed by a compact public-domain Natural Earth populated-places pack.
- Routes “add/show city names,” “city labels,” “place labels,” and “map labels” voice requests to that real overlay instead of the unavailable Bing Labels stack.
- Recalculates the bounded label cohort after camera movement using the current viewport and Natural Earth's cartographic zoom ranks.

## 0.3.1 — 2026-08-28

- Keeps the Ham Radio layer and default grey line active without automatically opening panel chrome during startup.
- Opens the pass planner only after an explicit Overhead Satellite Pass or Pass planner selection.
- Restores callsign-profile Ham settings without placing a saved panel over the first-view chooser.

## 0.3.0 — 2026-08-28

- Puts Ham Radio, Overhead Satellite Pass and PSK Reporter at the top of the
  first-view chooser, using the existing card format before the standard list.
- Adds a second accessible PSK Reporter popup for callsign or QTH/grid input.
- Maps recent contributed TX/RX endpoints and geodesic report paths, with an
  in-panel report summary and a reusable Ham Radio panel section.
- Uses the official PSK Reporter retrieval API through a bounded, coalesced,
  five-minute cache and labels stale/fallible reception-report data honestly.
- Adds Maidenhead locator-centre conversion, first-run/query regressions and a
  PSK Reporter operating/privacy guide.

## 0.2.0 — 2026-08-28

First public Ham Radio edition, based on God's Eye View and integrating upstream
through `314a0e1`. Original authorship and MIT licence retained.

- Dedicated Ham Radio layer with next-ten-pass planning, true-north pointing,
  sky plots, uplink/downlink/modes, Doppler references and CSV export.
- CelesTrak orbital refresh/cache health, element-epoch age checks, >24-hour
  banner and per-tab-session dismissal.
- Selected-satellite Zulu clock: lock, scroll/step, pause/play, UTC date entry,
  live reset and synchronized Earth-projected footprints/grey line.
- Default-on grey line with readable night-side terrain and twilight definitions.
- Multi-callsign local profiles, autosave, explicit shared-view adoption and
  version branding derived from package metadata.
- Geographic outlines, Iridium selection, SpaceX launch-provider filtering,
  JPL-based Webb tracking and official public Webb image/science view.
- Optional local STT/LLM/TTS path, model allowlist, turn-handling fixes and
  deterministic spoken Ham results.
- Ham-first beginner website, installation/privacy/upstream documentation,
  publication guard and additional regression tests.

App predictions are not telemetry or guaranteed contact availability. Optional
data providers have independent coverage, quotas, licensing and availability.

Release validation: 2,678 general unit tests plus 14 calibrated allocation tests
passed on Node 24; all 325 tests in `test:ham` passed, including server-side cases.
The production build and publication checks passed. Live-browser QA verified
separate callsign station/mode/HUD restoration, deletion confirmation and Guest
restoration, plus the documentation layout and chapter navigation. Live data and
voice checks from the feature documents remain point-in-time checks, not provider
availability guarantees.
