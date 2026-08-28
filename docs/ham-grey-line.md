# Ham Radio grey line

DATA LAYERS → Ham Radio ON → Grey line. A third Ham panel tab sits alongside
Pass planner and Footprints. The overlay is **on by default whenever Ham Radio
is on**. Close hides the panel, not the overlay. Ham Radio OFF pauses and hides
all Ham overlays, including grey line. An explicit grey-line OFF is remembered.

Night-side visibility has three saved choices: Balanced (default 68%), Brighter
(80%) and More contrast (50%) of the original imagery's RGB brightness. This is
intentional cartographic illumination, not a photograph or radiometric model.
Night never becomes an opaque black mask; terrain texture remains visible.
Other visual presets can independently change the imagery's brightness.

View dawn globe / View dusk globe frame the corresponding equatorial terminator
from orbit. Opening the tab, updating the Sun, and toggling the overlay do not
move the camera. Map-source switching does not change the overlay preference.

## Geometry and rendering

The Sun's apparent declination and equation of time use Meeus/NOAA equations,
including seasonal tilt and orbital eccentricity. Earth-fixed subsolar longitude
is derived from actual UTC by default. While a selected satellite is in time
preview, the grey line follows the displayed Zulu time as well; it returns to
live UTC when the preview is reset or the satellite is deselected.
Calculation runs locally every 15 seconds and immediately when the tab becomes
visible again; it needs no Internet or TLE feed. The device clock must be correct.

A separate depth-aware Cesium post-process stage reconstructs the surface
position and WGS84 geodetic normal for Google photorealistic 3D tiles. For regular
imagery/terrain it intersects the view ray with WGS84, because Cesium clears the
terrain depth when terrain depth-testing is off. This is sea-level illumination,
not mountain shadows. The sky is unshaded; Google-mode objects above approximately
64 km are also excluded. Native on-globe overlays can receive shading. Existing style
stages, globe lighting settings, map layers and geographic outlines are retained.
Only the stage's solar vector changes on refresh; no geometry is rebuilt.

Smooth shading spans geometric solar altitudes 0° to −18°, using civil, nautical
and astronomical twilight intervals at −6°, −12°, and −18°. Brightness is lifted
and is not a model of scattering, cloud cover or local obstructions. Conventional
observed sunrise/sunset is approximately −0.833° (solar disk and refraction),
not the geometric 0° terminator. Ground relief and atmospheric conditions affect
observed sunrise. Grey-line HF propagation depends on more than illumination;
this is not a link-budget forecast or a replacement for satellite pass prediction.

Sources:

- [NOAA solar calculation details](https://gml.noaa.gov/grad/solcalc/calcdetails.html)
- [NWS twilight definitions](https://www.weather.gov/lmk/twilight-types)
- [Cesium post-process stage API](https://cesium.com/learn/cesiumjs/ref-doc/PostProcessStage.html)

## Checks

`node --test src/space/greyLine.test.mjs src/data/hamRadio.test.mjs src/data/layerState.test.mjs`

Covers equinox/solstice/polar geometry, UTC and equation of time, dawn/dusk sign,
dateline continuity, brightness limits and transitions, saved options, lifecycle,
stage cleanup, independent panel results and preservation of other render stages.

Verified on 2026-08-28: 461 focused local tests pass, production build and whitespace
checks pass. Live browser QA verified Google 3D and OSM twilight rendering, the
ON/OFF visual difference, dawn/dusk views, brightness choices, saved OFF/brightness
after reload, and Ham layer OFF/ON. The browser check caught and fixed Cesium's
terrain-depth clearing behavior. A globe-depth texture was deliberately avoided
because it is unavailable on Google-only startup frames.

The VM's Node-only test invocation cannot resolve its existing Cesium Node entry
point (`cesium/index.js`); browser/Vite loading works. No production dependencies
were changed for that test-runner limitation. The deployed source was hash-checked
against the locally tested files. Keep deployment-specific backups outside the public repository.
