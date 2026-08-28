# Callsign profiles

Use **Callsign profiles** below the Eye/title, enter your callsign, and choose
**Add callsign from this setup**. Each new profile copies your current setup.
Configure its station and filters, then **Save setup now**, or let autosave run
about every two seconds. To switch, select **Saved callsign → Load profile**.
The app reloads so old voice sessions, tracked objects and predictions cannot
leak into the next callsign's workspace.

## Saved separately for each callsign

- Station address or coordinates and optional WGS84 height.
- Radio mode, satellite filter, reception-report filter, minimum elevation and search window.
- Footprint satellite, elevation and past/future track intervals; selected Ham tab.
- Layer enablement/options, grey-line state and night brightness.
- Map stack, camera pose, visual style and shader settings, HUD/detection controls, bloom/sharpen and panel collapsed/pinned states.

An already-resolved outlined-area station is saved as its representative point,
not as the entire area's coverage. If no point was calculated yet, reselect the
outline after loading. Geographic drawings, annotations, old pass lists, rendered
footprints, selected tracked objects, satellite preview time, live audio,
microphone recordings/transcripts and API keys are **not** saved. Recalculate
passes using fresh orbital data after switching.

## Privacy and persistence

Up to 20 profiles are stored in this browser's local storage for this exact app
origin (scheme, host and port). They are not GitHub accounts, cloud logins, licence
verification or a callsign directory. They are not uploaded to GitHub, and callsign
and station-form fields are not put in share links. Share links still contain the
camera location: do not share a private home view without checking it.

Submitting an address search sends that address to the configured geocoder;
terrain-height lookup can send coordinates to the terrain service. Local storage
is not encrypted against other users of the same browser profile. Use a general
public location or exact coordinates if appropriate. Clearing site data/private
browsing storage deletes these profiles; a different browser or app URL has a
different store. There is no automatic cross-device synchronization or export.

A URL with a shared view takes priority over saved display settings. Autosave is
paused to protect your profile: **Save setup now** adopts that view, while
**Load profile** returns to the saved setup. A normal fresh app URL restores the
last active profile. Storage/quota failures are reported, and unsupported/corrupt
profile data is not silently overwritten. If another tab changes the same
profile, reload before saving; unrelated profile changes are merged.

**Delete selected profile** requires a second confirmation and cannot be undone.
Deleting the active callsign returns to Guest. Guest retains its last saved setup
but is not an amateur-radio identity.
