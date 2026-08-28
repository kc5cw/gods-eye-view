# Ham radio pass planner

Left-hand DATA LAYERS → **Ham Radio** ON → **Pass planner**. Also ask:

- “Show the next ten FM ham radio satellite passes over Denver, Colorado.”
- “Predict the next ten passes for the area I outlined.”
- “What frequencies and modes do I use for pass two?”
- “Show SO-50 passes from latitude 39.7392, longitude minus 104.9903.”

Ham Radio owns the station marker, pass/radio information, satellite ground
tracks and moving footprints. Its Footprints button opens the coverage controls.
Close hides the panel only; OFF hides these overlays and pauses footprint updates,
without clearing the plan, geographic outlines or the general Satellites layer.
ON restores retained overlays and checks orbit validity before resuming.
The layer's enabled state and grey-line display preferences are saved/shared,
never station addresses or pass lists. See [grey line](ham-grey-line.md).
SPACE still contains general satellite browsing, Webb, geographic outlines and
the local voice-model selector. Internet Radio remains a separate broadcast layer.

### Ham Radio layer verification (2026-08-28)

Verified on a self-hosted app instance with a pre-deployment source backup.
Focused layer, serialization, action, voice, coverage and attribution tests pass;
production build and diff whitespace checks pass. Browser checks exercised a
real ten-pass SO-50 plan over Denver, radio detail expansion, a moving SO-50
footprint, independent pass/footprint result panes, OFF/ON retention, Close/reopen,
enabled-state restoration after reload, and the remaining SPACE controls.
Station addresses/plans are intentionally not restored after a full page reload.

The broader test run has three pre-existing frozen voice-schema inventory/hash
failures (firstRunExperience and radioMarkup). The pre-change production schema
already had 38 tools versus the old 28-tool snapshot. The WebSocket transport
test passes when run outside the sandbox so its local server can bind a port.
No model, GPU, credentials or speech-service settings were changed.

The address above is a public test location, not the user's home. Addresses are
resolved by Photon/OpenStreetMap. Ambiguous or unmatched numbered addresses
require selecting a candidate or entering coordinates. Geographic outlines and
polygon annotations supply a labeled point **inside** the area; they never imply
the same visibility across a whole park/state. Use/edit the point for an actual
station. Ground height is estimated through the existing terrain service unless
WGS84 ellipsoid height is supplied. This is not height above mean sea level.

## What is shown

The station's four- and six-character Maidenhead grid is included for contact exchanges.
Ten chronological qualifying passes across all selected amateur objects, not ten
arbitrary satellites. Modes: all, FM, linear SSB/CW, digital digipeaters. Optional
filter requires a matching-mode heard report in the past 48 hours. Default mask
10°, search up to seven days. Each pass has horizon AOS/LOS, the above-mask
window, peak time/elevation, true azimuth, range, approximate sun/eclipse state,
nominal uplink/downlink bands and modes, inversion, baud rate where supplied,
source-linked tone/operating notes, Doppler-adjusted radio reference frequencies,
a polar sky path, time-stepped antenna pointing and CSV export. Dates include
both UTC and the browser's named timezone, not an inferred station timezone.
The plan is timestamped and auto-refreshes about every five minutes while Ham Radio
is ON; press Predict for an immediate app-cache check. See
[orbital freshness](orbital-freshness.md) for offline warnings and accuracy limits.
No CAT/rotator control
or automatic transmission is performed.

SatNOGS DB catalogs radio capabilities, not live operating state. We intersect
two-way payloads with CelesTrak's amateur group, exclude beacons, unconfirmed and
crew/command-only channels, and retain explicit frequency/coordination warnings.
Some payloads may be missing when public data is incomplete. Mode availability,
activation schedules, licensed operation and link budget still require operator
verification. AMSAT report states are mode-specific volunteer observations, not
a live receiver. No observer address is sent to SatNOGS, AMSAT or CelesTrak.

## Calculation and implementation

Browser Web Worker uses satellite.js SGP4. All eligible objects are searched in
complete 24-hour slices before ranking the earliest ten. Maxima are refined from
30-second samples; horizon and mask crossings are bisected to 0.25 seconds.
Range-rate finite differencing includes Earth rotation. Approaching satellites
need higher receive/lower transmit frequency. Linear tables use passband center
as a reference, not a calling channel. The eclipse approximation is cylindrical;
AO-7/AO-91 candidate operating windows are clipped to sunlight. Other schedules
are not assumed. Elements older than 14 days are rejected; over 24 hours warn.
GEO/long-period objects show current pointing separately, without fake AOS/LOS.
Terrain obstructions, atmospheric refraction, antenna response and RF link budget
are not modeled. Predictions remain estimates even when internal root-finding
precision is subsecond.

`/api/space/ham/catalog` joins cached CelesTrak orbits (shared two-hour cache),
SatNOGS radio records (24 hours; seven-day stale fallback) and AMSAT status
(15 minutes; six-hour stale fallback). Source timestamps/staleness are visible.
Only fixed public upstream URLs are used. Remote HTML tooltip strings are parsed
as inert data; no remote script is executed, and callsigns/grid locations are not
retained. An unavailable status feed means unknown status, not active.

Voice tools: `plan_ham_passes`, `get_ham_pass_details`. Pass calculations never
depend on the LLM's knowledge of orbits/frequencies. New local voice sessions pick
up the schemas; the existing Ollama model and speech services are unchanged.
The full list stays in the UI. The local model interprets the request, but the
computed pass announcement and radio-frequency answer go **directly to local
TTS**, without a generative narration step. This prevents invented extra passes,
timezone rewrites and truncated recitations. Numbered follow-ups retrieve any of
the ten retained passes. Narrow local-voice guards preserve explicit OSCAR names,
trailing place phrases and outlined-area intent if the model drops/mixes fields.
Addresses take precedence over unsolicited model coordinates. Speech generation
is cancellable and uses the existing browser playback/microphone echo guard.

## Verification

`node --test src/space/ham*.test.mjs src/space/passObserver.test.mjs server/hamRadioData.test.mjs`

`node scripts/qa-ham-passes.mjs` uses a separate staging cache and public Denver
test station, emits `.gev-cache/ham-qa-plan.json`. The optional independent check
`python scripts/qa-ham-skyfield.py /path/to/ham-qa-plan.json` uses Skyfield and
python-sgp4 (temporary QA dependencies only, not production dependencies).
`node scripts/qa-local-voice.mjs passes` and `... passradio` exercise synthesized
speech → real local STT/model → expected tool → synthesized spoken reply. Tool
results are explicit fixtures there; actual map/data rendering is checked in the
browser separately.

Deployment verification (2026-08-28 UTC): the public-data ten-pass comparison
agreed with independent Skyfield/python-sgp4 within two seconds for AOS/LOS,
0.007 degrees azimuth, 0.005 degrees elevation, and 0.032 km range. These are
cross-implementation agreement figures, NOT promised real-world orbit accuracy.
Live browser checks covered Denver geocoding, Colorado outlined-area selection,
SO-50 radio/CTCSS details, the sky plot, and station map marker. Final local voice
tests spoke the exact calculated pass announcement and TX/RX setup; first audio
was about 17–18 seconds from the start of the synthetic speech test on the
tested model/hardware. This timing is a point-in-time measurement, not a performance guarantee.

Sources: [CelesTrak](https://celestrak.org/NORAD/elements/gp.php?GROUP=amateur&FORMAT=json),
[SatNOGS DB](https://db.satnogs.org/), [AMSAT status](https://www.amsat.org/status/),
[FM operating guide](https://www.amsat.org/live-fm-satellites/),
[linear operating guide](https://www.amsat.org/live-linear-satellites/).
