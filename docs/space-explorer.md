# Space Explorer

Open **SPACE** or use local voice:

- “Filter satellites to ones launched by SpaceX.”
- “Show all satellites.” / “Show Iridium satellites.”
- “Track the James Webb Space Telescope.” / “Stop tracking.”
- “Show the latest Webb image and explain its science.”

## Sources and meaning

SpaceX filtering is a launch-provider selection, not a Starlink-name or owner
selection. The server joins active CelesTrak orbital elements to Jonathan
McDowell’s GCAT launch log by the exact COSPAR payload designator. Only payload
records launched by agency SPX are included. Unmatched/classified/decayed objects
and payloads without public orbital elements are outside coverage. Other enabled
map layers are unchanged.

The OMM JSON path supports six-digit NORAD identifiers. If the old app has just
downloaded the active TLE feed, its cache is temporarily reused to respect
CelesTrak’s one-download-per-update policy. This fallback explicitly reports
partial coverage (new six-digit objects cannot be represented by TLE). The next
eligible source refresh uses OMM JSON. Orbit results cache for two hours; launch
metadata for one day. Failed refreshes show a warning and bounded-age cached data.

Webb is NOT a low-Earth satellite. Tracking uses JPL Horizons target -170,
Earth center 500@399, geometric ICRF vectors in km, UTC epochs, one-hour samples.
Cesium converts the inertial positions to its Earth-fixed frame. The live tracker
uses current UTC independently of the app’s paused simulation clock, with no
extrapolation outside the published interval. The straight Earth–Webb connection
must use `ArcType.NONE`, never a surface geodesic. Tracking refreshes hourly and
restores the camera zoom limit/cleans up entities when stopped or superseded.
Markers are enlarged for visibility; position and distance are physically scaled.

Images come from the official ESA/Webb public observation-image archive, shared
by the ESA/NASA/CSA mission. The bounded current archive page is checked for
release dates, excluding illustrations/non-observations and future releases.
This is the latest public image release in that archive, not raw observing data,
a live camera, or a claim to search every worldwide publication. The panel shows
the original science caption, publication date, available target/instrument
metadata, mandatory credit, and link to the full-resolution release. Refresh is
cached 15 minutes and failures are explicit. Upstream HTML changes fail closed.

Public endpoints: `/api/space/spacex`, `/api/space/webb/ephemeris`,
`/api/space/webb/latest-image`. No new API keys or paid services are required.
Voice can optionally use local Speaches + Ollama + Kokoro. The web/data sources
still require internet access.

## Verification

Run `node --test server/spaceData.test.mjs src/space/spaceExplorer.test.mjs`
and the satellite, layer-state, tracked-camera, and voice regression suites.
`npm run build` verifies the browser bundle.

On the VM, `node scripts/qa-local-voice.mjs spacex` (also `webb`, `image`,
`iridium`) runs synthesized audio through real STT, Ollama tool routing, and TTS;
its map action results are explicitly stubbed. Browser UI checks separately verify
the real catalog, deep-space render, image load, and stop/reset transitions.
`sudo -u gods-eye node scripts/qa-space-data.mjs` checks live source parsing using
the persistent cache. It does not record a microphone.

Deployment verification on 2026-08-28 UTC: 373 focused tests passed; production
build passed; all three new synthetic voice scenarios returned the correct tool
and spoken response; browser checks confirmed 12,256 catalog matches, the
rendered Webb marker with updating distance, and the image/science panel. The
first voice request after a cold prompt cache took about 61 seconds; following
Webb/image requests took about 16/27 seconds. The broader suite was attempted
but stopped on an unrelated `trafficTiming` test failure/stall; it was not a
clean full-suite pass. macOS archive metadata files were removed from the live
deployment; future archives should set `COPYFILE_DISABLE=1`.
