# Orbital freshness and offline behavior

The globe propagates orbital elements with SGP4; it is not live satellite
telemetry. Element epoch, last download, last attempted source refresh and
position calculation time are separate timestamps. A new download can still
contain old elements. No exact error bar can be inferred from element age.

## Refresh behavior

- CelesTrak TLE/OMM downloads: two-hour server cache per group. Clients check the
  app about every five minutes while their satellite/ham layers are enabled.
- Ham ground tracks replace their orbital models in place. Their existing
  one-second position/footprint updates and one-minute path redraws continue.
- Ham pass lists recalculate about every five minutes from the same resolved
  station, without repeating address lookups or moving the camera/opening panels.
  Pass numbers can change; calculation time is displayed.
- Browser reconnect and returning to a visible tab prompt an app-cache check.
- A shared, five-minute HEAD check of the CelesTrak public origin detects
  app-server reachability failures without downloading orbital catalogs.
  It does not establish that the upstream orbital data is current.
- Warnings recalculate their ages every minute, including during an outage.

Detailed Ham/source status warns if the browser reports offline, cannot reach the
app, or the app cannot reach the orbital source. The top banner appears only when
an active view has an element epoch **more than 24 hours old**. A fresh-data
connection failure alone no longer opens that banner. It distinguishes those failures from an expired cache.
Cached data keeps its original download timestamp. Downloads back off for two
hours on failure; CelesTrak 403/404 rejection pauses automatic dataset retries
pending operator review. This pause is persisted across app restarts.

## Accuracy and limits

Elements older than 24 hours receive an age warning; this is an application
caution threshold, not a universal physical accuracy limit. Ham pass/footprint
calculations reject elements outside their 14-day propagation limit and
implausibly future-dated epochs. The general satellite catalog warns about its
oldest elements, including objects whose public elements are no longer updated.
Fallback server downloads older than 14 days are not served.

The top banner has **Dismiss for this session**. This uses `sessionStorage`:
dismissal survives reloads and feed refreshes in that tab, but not a new tab
session. If storage is blocked, dismissal lasts until page reload. It does not
change source health, suppress detailed data-age information, or make an invalid
prediction valid. Ham orbital details offer **Show orbital-age banner again**.
All ages are measured against real UTC, never the satellite preview clock.

OMM catalog refreshes retain one previous distinct element set per satellite.
Ham pass details and footprint readouts show the two models' position difference
in km at the same prediction time when a suitable predecessor exists. This is
an observed model-consistency difference, NOT actual error, a confidence interval
or an upper bound. Without a predecessor the numerical error is explicitly
unknown. Drag, maneuvers and space weather can make actual error much larger.
Spoken ham answers include warnings for stale/offline or long-range predictions.

Sources:

- [CelesTrak GP formats and two-hour retrieval guidance](https://celestrak.org/NORAD/documentation/gp-data-formats.php)
- [CelesTrak accuracy and successive-element consistency explanation](https://celestrak.org/columns/v04n05/)

## Validation and operations

Tested fresh/old element epochs, UTC parsing, cache-hit timestamps, offline
fallback, stale-cache expiry, retry backoff/persisted rejection, successful
recovery, lightweight reachability checks, in-place footprint refresh, station
reuse, OFF behavior, warning rendering and deterministic speech warnings.
Browser QA used a public Denver SO-50 pass request and general satellite catalog.

Keep a private source/configuration backup before updating a deployed app.

If CelesTrak rejects requests, investigate the HTTP status and usage policy
before clearing the relevant cache-directory rejection marker:
space-orbits-GROUP-retry.json (OMM) or celestrak-GROUP-attempt.json (TLE).
Do not blindly clear markers or loop retries. An app restart alone will not clear
a persisted rejection.
