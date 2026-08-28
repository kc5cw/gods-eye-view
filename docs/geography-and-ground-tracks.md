# Geographic outlines and satellite ground coverage

Open **SPACE** for geographic outlines and **Ham Radio → Footprints** for
satellite coverage. Controls work without a microphone; equivalent voice tools
are available when voice is configured.

Examples:

- “Draw a border around the state of Colorado.”
- “Outline Europe.” / “Outline Puerto Rico.”
- “Draw the city boundary of Denver, Colorado.”
- “Outline Yellowstone National Park.”
- “Show the ground track and radio footprint for SO-50.”
- “Show ham satellite footprints.”
- “Clear geographic outlines.” / “Clear satellite coverage.”

## Boundaries

`outline_geographic_area` accepts a name and kind: auto, continent, country,
state, territory, city, park, area. Specify a country/state for ambiguous names.
For example, Georgia without a kind is deliberately ambiguous. No fabricated
bounding box or marker is reported as a successfully drawn boundary.

Natural Earth provides generalized country/map-unit boundaries (1:50m),
state/province boundaries and physical regions/continents (1:10m). Territories
can be separate map units or named first-level territories. Oceania uses Natural
Earth's regional grouping. These are cartographic conventions, not surveys,
legal boundaries or assertions resolving disputed sovereignty.

City, park and other named-area lookup uses Photon (OpenStreetMap) through a
fixed server proxy: user-triggered, 1 request per 1.5 seconds, 7-day disk cache,
bounded response size, no autocomplete. The full polygon is then obtained by a
bounded query to the existing Overpass proxy. Exact names, requested geography,
and feature kinds must match; ambiguous/missing/incomplete areas fail explicitly.
No additional Google API or Nominatim public endpoint is required.

All polygon rings, including holes and disconnected islands, are retained.
Dateline crossings are split. Up to 12 named outlines coexist; they persist
through navigation for the current page session, not page reloads. Clear outlines
removes them; Clear annotations also removes these geographic outlines. Data
attribution is visible. Source labels are handled as text, not HTML/instructions.

Install offline datasets once: `node scripts/download-boundaries.mjs`.
Files live in `.gev-data/` and are excluded from Git. Restart Vite after replacing
datasets to refresh the in-memory data. Public endpoints are
`/api/geography/boundary?name=Colorado&kind=state` and `/api/geography/place`.

## Satellite predictions

`show_satellite_coverage` accepts `satellite` (name/NORAD ID or `ham`),
`minimumElevation` (0–60°, default 10), `pastMinutes` (0–180, default 30), and
`futureMinutes` (15–180, default 90). Clear satellite coverage stops timers and
removes points, ground paths and footprint outlines. Existing map layers remain.

Moving footprint lines have a disclosed 10 km visual lift above the ellipsoid,
using ordinary polylines to clear terrain and avoid asynchronous ground-geometry
rebuild starvation. Their latitude/longitude and reported radius still describe
the Earth surface. Ground paths remain ground-clamped.

CelesTrak's amateur catalog is preferred; individual targets can fall back to
the active catalog. The amateur overview is capped at 12 usable predictions for
browser performance. **Catalog membership is not operating/transponder status.**
The panel links AMSAT's reported status and provides a catalog picker for other
objects. ISS, SO-50, AO-7, AO-91, RS-44, FO-29 and AO-73 aliases resolve by NORAD ID.

SGP4 propagates public OMM/TLE elements at live UTC by default. A selected
satellite's Zulu timeline previews other times and synchronizes Ham footprints. Points/footprints update each second; ground paths
refresh each minute. Dashed paths are past, solid paths future. Elements over
24 hours old warn; predictions more than 14 days from their epoch are refused.
Feed caches are two hours, bounded stale fallback 48 hours. Active orbit data is
shared with SpaceX filtering, including the pre-existing TLE cache.

The footprint is spherical-Earth geometric radio line of sight, not an antenna
beam or guaranteed communications service. Radius angle is
`acos(R/(R+h) * cos(e)) - e`, R=6371 km, h=altitude, e=minimum elevation.
It excludes terrain, refraction, link budget, antennas, Doppler and radio status.
JWST must use the separate JPL tracker, not this Earth-orbit tool.

## Optional local models

SPACE's local-model selector applies an administrator-allowlisted model on the
next microphone session. It does not download models or change GPU assignment.
Unknown selections fall back to `GEV_LOCAL_VOICE_MODEL`; optional compact tools
retain names, arguments and enums. See [local voice](local-voice-fixes.md) for
backend requirements, configuration and compatibility checks.

## Validation

Pure tests cover exact/ambiguous boundaries, polygon union, dateline splitting,
polar footprints, horizon geometry, changing SGP4 positions, stale elements,
NORAD selection and model allowlisting. Existing voice/satellite regressions and
production builds also pass. Browser checks exercised Colorado, Denver (including
holes/enclaves), Yellowstone, Europe, and the moving SO-50 ground projection.
`scripts/qa-local-voice.mjs colorado` and `ham` exercise real STT/LLM/TTS using
synthesized speech; map results in that diagnostic are explicitly stubbed.

Final verification after the rollback: 270 combined regression tests plus two
coverage lifecycle tests passed, and the VM production build passed. The restored
Llama voice stack transcribed the Colorado command, called the correct boundary
tool, and returned 647,168 bytes of synthesized speech (84 seconds including cold
model/prompt startup). A warm SO-50 voice request called the correct coverage tool
and returned 477,184 bytes of synthesized speech in 17.2 seconds.
The live browser also verified a 12-object amateur overview,
and the territory/Oceania data endpoints returned their matching polygons.
