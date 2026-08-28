# Selected-satellite Zulu timeline

Select a general satellite on the globe, or load one satellite under
**Ham Radio → Footprints**. The fixed top-of-screen UTC/Zulu counter appears
locked to prevent accidental changes. Ham's multi-satellite coverage results
also offer a **Time controls** button for each object; clicking its globe point
selects the same timeline.

Click the clock or the lock over the scroll wheel to unlock. Drag the wheel,
use its arrow keys or mouse-wheel scrolling, or use − / + to step backward or
forward. Select intervals from one second through one day. Scrubbing/stepping
pauses time. **Play 1×** resumes normal-speed movement from that prediction
time; **Pause** freezes it. **Go to UTC / Zulu** interprets the entered calendar
date/time as UTC, not the laptop's timezone. **Live / now** resets to the current
UTC and relocks. Locking by clicking the clock only protects the controls; it
does not silently change the selected time or playback state.

Selection changes reset to live/locked. Deselecting or disabling the owning layer
removes the clock and its temporary preview geometry. Closing the Ham panel does
not stop a selected preview. Simulation time is intentionally not saved in
share links/local storage; reopening the app starts live, not at a forgotten
historical instant.

The selected general-satellite dot, follow camera, tracked readout and orbital
ring use the chosen time. Its preview adds a 10°-minimum-elevation radio footprint,
sub-satellite point, and a 30-minute past/90-minute future ground track. Ham's
existing footprints use the same clock and retain their chosen elevation and
track spans. The grey line follows the preview time. Unselected general satellites,
other live feeds, orbit downloads, age warnings and pass-planner searches keep
real time. A selected preview never makes stale elements appear fresh.

This is SGP4 propagation from loaded elements, **not observed historical telemetry**.
Date entry is limited to ±14 days around the selected elements' epoch. More
distant dates require historical/future element sets; they are not silently
extrapolated. Error grows with epoch separation and maneuvers/drag are not known
in advance. The counter is labeled LIVE UTC, PREDICTION · PAUSED, or
PREDICTION · PLAYING 1×. The readout shows epoch separation, position and footprint
radius. Footprints are approximate radio line-of-sight areas, not guaranteed
contact regions. Lines are lifted 10 km for display to avoid terrain rebuilds.

Playback uses a monotonic clock at 1×; it pauses at the loaded element window's
end. Reset/live uses the device's wall clock, which must be correct.

Validation commands:

`node --test src/space/satelliteTime.test.mjs src/space/orbitalWarningSession.test.mjs`

Tests cover >24-hour boundaries, session dismissal, UTC/DST parsing, pause/play,
lock/reset, safe date limits, selection ownership, forward/backward ground-track
updates, retained user geometry, grey-line synchronization, and a selected
general-satellite point/readout compared with SGP4 at the requested time.

Live-browser QA on 2026-08-28 verified dismissal across a same-tab reload,
the lock overlay, UTC date entry, backward stepping, 1× playback, pause,
live/reset relocking, and removal when the owning Ham layer is disabled.
An ISS preview at `2026-08-28 08:10:00 Z` showed a matching footprint/readout;
a 2030 date was rejected without changing that preview. Screenshot inspection
confirmed the clock and globe-action buttons do not overlap on the laptop view.
Unit coverage additionally exercises mouse-wheel accumulation, drag anchoring,
keyboard steps and locked controls. The focused regression set passes 472 tests;
the production bundle builds successfully. Browser QA and local Cesium tests
are used because the VM's browser-oriented Cesium installation does not include
the Node-only package entry point.

Keep deployment-specific backups and credentials outside the public repository.
