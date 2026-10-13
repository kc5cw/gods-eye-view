import * as Cesium from 'cesium';
import { applyTrackedCameraFrame } from '../data/trackedCamera.js';
import { LOCAL_MODEL_STORAGE_KEY, preferredLocalModel } from '../voice/localModels.js';

const explorers = new WeakMap();
export function getSpaceExplorer(viewer) {
  if (!explorers.has(viewer)) explorers.set(viewer, new SpaceExplorer(viewer));
  return explorers.get(viewer);
}
export function stopWebbTracking(viewer) { explorers.get(viewer)?.stopTracking(); }

export async function fetchSpaceData(endpoint, signal) {
  const response = await fetch(`/api/space/${endpoint}`, { signal: signal ? AbortSignal.any([signal, AbortSignal.timeout(60_000)]) : AbortSignal.timeout(60_000) });
  const data = await response.json();
  if (!response.ok) throw new Error(data.error || `Space data HTTP ${response.status}`);
  return data;
}

export function buildWebbPosition(data) {
  if (data.frame !== 'ICRF' || data.center !== 'Earth' || data.timeScale !== 'UTC' || data.units !== 'km' || data.samples?.length < 2) throw new Error('Unsupported Webb reference frame');
  const position = new Cesium.SampledPositionProperty(Cesium.ReferenceFrame.INERTIAL);
  for (const sample of data.samples) {
    if (!Number.isFinite(sample.at) || sample.positionKm?.length !== 3 || !sample.positionKm.every(Number.isFinite)) throw new Error('Invalid Webb position');
    position.addSample(Cesium.JulianDate.fromDate(new Date(sample.at)), new Cesium.Cartesian3(...sample.positionKm.map(km => km * 1000)));
  }
  // No extrapolation outside the published prediction interval.
  position.forwardExtrapolationType = Cesium.ExtrapolationType.NONE;
  position.backwardExtrapolationType = Cesium.ExtrapolationType.NONE;
  return position;
}

function node(tag, text, className) {
  const result = document.createElement(tag);
  if (text) result.textContent = text;
  if (className) result.className = className;
  return result;
}
function link(text, url) {
  const result = node('a', text);
  result.href = url; result.target = '_blank'; result.rel = 'noopener noreferrer';
  return result;
}

class SpaceExplorer {
  constructor(viewer) { this.viewer = viewer; this.generation = 0; }
  install(runner) {
    if (this.panel) { this.runner = runner; return; }
    this.runner = runner;
    const toggle = node('button', 'SPACE', 'space-explorer-toggle');
    toggle.type = 'button'; toggle.setAttribute('aria-controls', 'space-explorer'); toggle.setAttribute('aria-expanded', 'false');
    const panel = node('section', '', 'space-explorer'); panel.id = 'space-explorer'; panel.hidden = true;
    panel.setAttribute('aria-label', 'Space explorer');
    const header = node('header'); header.append(node('h2', 'SPACE EXPLORER'));
    const close = node('button', 'Close'); close.type = 'button'; close.onclick = () => { panel.hidden = true; toggle.setAttribute('aria-expanded', 'false'); };
    header.append(close); panel.append(header);
    const controls = node('nav', '', 'space-explorer-controls'); controls.setAttribute('aria-label', 'Space commands');
    const commands = [
      ['Starlink', 'show_satellite_constellation', { constellation: 'starlink' }],
      ['SpaceX launches', 'filter_satellites_by_launch_provider', { provider: 'spacex' }],
      ['All satellites', 'filter_satellites_by_launch_provider', { provider: 'all' }],
      ['Iridium', 'show_satellite_constellation', { constellation: 'iridium' }],
      ['Track Webb', 'track_james_webb', {}],
      ['Latest Webb image', 'show_latest_webb_image', {}],
      ['Stop tracking', 'stop_tracking', {}],
      ['Clear outlines', 'clear_geographic_outlines', {}],
    ];
    for (const [label, name, args] of commands) {
      const button = node('button', label); button.type = 'button';
      button.onclick = async () => {
        for (const child of controls.children) child.disabled = true;
        this.status.textContent = `${label} — loading…`;
        try {
          const result = await this.runner(name, args);
          if (!result.ok) throw new Error(result.error || 'Command did not complete');
          if (['show_satellite_constellation', 'filter_satellites_by_launch_provider'].includes(name)) this.showSatelliteResult(result);
          if (name === 'stop_tracking') this.status.textContent = 'Tracking stopped.';
          if (name.startsWith('clear_')) this.status.textContent = 'Requested overlays cleared.';
        } catch (error) { this.status.textContent = `Unable to complete: ${error.message}`; }
        finally { for (const child of controls.children) child.disabled = false; }
      };
      controls.append(button);
    }
    this.status = node('p', 'Choose a space command or ask by voice.', 'space-explorer-status'); this.status.setAttribute('role', 'status');
    this.content = node('div', '', 'space-explorer-content');
    panel.append(controls, this.makeOutlineForm(), this.makeModelPicker(), this.status, this.content);
    toggle.onclick = () => { panel.hidden = !panel.hidden; toggle.setAttribute('aria-expanded', String(!panel.hidden)); };
    document.body.append(toggle, panel);
    this.panel = panel; this.toggle = toggle;
  }
  makeOutlineForm() {
    const form = node('form', '', 'space-explorer-form'); form.append(node('h3', 'Geographic outlines'));
    const name = node('input'); name.placeholder = 'Colorado, France, Denver, Yellowstone…'; name.maxLength = 180; name.required = true; name.setAttribute('aria-label', 'Boundary place name');
    const kind = node('select'); kind.setAttribute('aria-label', 'Boundary kind');
    for (const [value, label] of [['auto', 'Auto'], ['continent', 'Continent'], ['country', 'Country'], ['state', 'State / province'], ['territory', 'Territory'], ['city', 'City'], ['park', 'Park'], ['area', 'Area of interest']]) { const option = node('option', label); option.value = value; kind.append(option); }
    const button = node('button', 'Draw boundary'); button.type = 'submit';
    form.append(name, kind, button);
    form.onsubmit = async event => { event.preventDefault(); button.disabled = true; this.status.textContent = 'Resolving the published boundary…';
      try { const result = await this.runner('outline_geographic_area', { name: name.value, kind: kind.value }); if (!result.ok) throw new Error(result.error); }
      catch (error) { this.status.textContent = error.message; } finally { button.disabled = false; }
    };
    return form;
  }
  makeModelPicker() {
    const section = node('section', '', 'space-explorer-form'); section.hidden = true; section.append(node('h3', 'Local voice model'));
    const select = node('select'); select.setAttribute('aria-label', 'Local voice model');
    const note = node('p', '', 'space-explorer-credit'); section.append(select, note);
    fetch('/api/realtime/models', { cache: 'no-store' }).then(r => { if (!r.ok) throw new Error('Model list unavailable'); return r.json(); }).then(data => {
      if (data.backend !== 'local' || !data.models?.length) return;
      section.hidden = false;
      for (const model of data.models) { const option = node('option', model.label); option.value = model.id; select.append(option); }
      select.value = data.models.some(m => m.id === preferredLocalModel()) ? preferredLocalModel() : data.models[0].id;
      const update = () => { note.textContent = data.models.find(m => m.id === select.value).note + ' Applies to the next mic session.'; };
      update();
      select.onchange = () => { try { localStorage.setItem(LOCAL_MODEL_STORAGE_KEY, select.value); this.onModelChange?.(); update(); this.status.textContent = 'Model selected. Start the mic again to use it.'; } catch { note.textContent = 'Browser storage blocked; model selection could not be saved.'; } };
    }).catch(() => { /* Existing voice still works if configuration lookup fails. */ });
    return section;
  }
  showGeographyResult(result) {
    if (!result.ok) return;
    this.open();
    this.status.textContent = `Boundary drawn: ${result.label}`;
    this.content.replaceChildren(node('h3', result.label), node('p', `${result.rings} boundary rings, including islands and holes where mapped.`), node('p', result.notice), link(result.source, result.sourceUrl));
  }
  open() { if (this.panel) { this.panel.hidden = false; this.toggle.setAttribute('aria-expanded', 'true'); } }
  showSatelliteResult(result) {
    this.open();
    if (!this.status) return;
    const label = result.provider === 'spacex'
      ? 'SpaceX-launched satellites'
      : (result.constellation === 'iridium' ? 'Iridium satellites' : (result.constellation === 'starlink' ? 'Starlink satellites' : 'satellites'));
    this.status.textContent = `Showing ${result.count.toLocaleString()} ${label}.`;
    this.content.replaceChildren(node('p', result.scope || 'Available orbital catalog.'), node('p', result.source || 'CelesTrak'));
    if (result.warning) this.content.append(node('p', result.warning, 'space-explorer-warning'));
    if (result.orbitFetchedAt) this.content.append(node('p', `Orbit catalog fetched: ${new Date(result.orbitFetchedAt).toLocaleString()}`));
  }
  async latestImage(options = {}) {
    this.open();
    if (this.status) this.status.textContent = 'Checking the official Webb image archive…';
    const data = await fetchSpaceData('webb/latest-image', options.signal);
    if (options.signal?.aborted || options.isCurrent?.() === false) return { ok: false, cancelled: true };
    if (!/^https:\/\/cdn\.esawebb\.org\//.test(data.imageUrl) || !/^https:\/\/esawebb\.org\/images\//.test(data.sourceUrl)) throw new Error('Untrusted image source');
    if (this.content) {
      this.status.textContent = data.stale ? 'Cached Webb release — latest refresh unavailable.' : 'Latest public observation image in the ESA/Webb archive';
      const image = node('img'); image.src = data.imageUrl; image.alt = data.title; image.loading = 'lazy';
      image.onerror = () => { this.status.textContent = 'Image download failed. The science caption and original source are still available below.'; };
      const details = node('dl');
      for (const [label, value] of Object.entries(data.details || {})) details.append(node('dt', label), node('dd', value));
      const science = node('div', '', 'space-explorer-science');
      for (const paragraph of data.science.split('\n\n')) science.append(node('p', paragraph));
      this.content.replaceChildren(node('h3', data.title), node('p', `Published: ${data.releaseDate} UTC`), image,
        node('p', `Credit: ${data.credit}`, 'space-explorer-credit'), details, node('h3', 'Science caption'), science,
        link('Original release and full-resolution image ↗', data.sourceUrl), node('p', `Archive checked: ${new Date(data.checkedAt).toLocaleString()}. ${data.scope}`));
    }
    return { ok: true, action: 'show_latest_webb_image', title: data.title, releaseDate: data.releaseDate, source: data.source, sourceUrl: data.sourceUrl, stale: data.stale,
      // A short sourced excerpt, not the entire page, is sent to the local LLM.
      science: data.science.split('\n\n')[0], details: data.details };
  }
  async track(options = {}) {
    this.open();
    if (this.status) this.status.textContent = 'Loading JPL’s Webb ephemeris…';
    const generation = ++this.generation;
    const data = await fetchSpaceData('webb/ephemeris', options.signal);
    const start = Cesium.JulianDate.fromDate(new Date(data.validFrom)), stop = Cesium.JulianDate.fromDate(new Date(data.validThrough));
    await Cesium.Transforms.preloadIcrfFixed(new Cesium.TimeInterval({ start, stop }));
    if (generation !== this.generation || options.signal?.aborted || options.isCurrent?.() === false) return { ok: false, cancelled: true };
    const now = Date.now();
    if (now < data.validFrom || now > data.validThrough) throw new Error('Webb prediction interval has expired');
    const position = buildWebbPosition(data);
    this.stopTracking();
    const viewer = this.viewer;
    const cameraController = viewer.scene.screenSpaceCameraController;
    this.savedMaximumZoom = cameraController.maximumZoomDistance;
    cameraController.maximumZoomDistance = Math.max(this.savedMaximumZoom, 5e9);
    // The app deliberately leaves Cesium's simulation clock paused. Match the
    // other live trackers: evaluate one real UTC epoch, not the paused clock.
    const livePosition = new Cesium.CallbackPositionProperty((_time, result) => position.getValue(Cesium.JulianDate.now(), result), false);
    this.entity = viewer.entities.add({ id: 'gev-jwst', name: 'James Webb Space Telescope · JPL prediction', position: livePosition,
      point: { pixelSize: 12, color: Cesium.Color.GOLD, outlineColor: Cesium.Color.BLACK, outlineWidth: 2, disableDepthTestDistance: Number.POSITIVE_INFINITY },
      label: { text: 'JAMES WEBB · L2\nJPL COMPUTED POSITION', font: '15px monospace', fillColor: Cesium.Color.GOLD, showBackground: true, pixelOffset: new Cesium.Cartesian2(0, -38), disableDepthTestDistance: Number.POSITIVE_INFINITY },
      viewFrom: new Cesium.Cartesian3(0, -1.7e9, 1.0e9),
    });
    this.line = viewer.entities.add({ id: 'gev-jwst-earth-link', polyline: { positions: new Cesium.CallbackProperty(time => {
      const p = livePosition.getValue(time); return p ? [Cesium.Cartesian3.ZERO, p] : [];
    }, false), arcType: Cesium.ArcType.NONE, width: 1, material: Cesium.Color.GOLD.withAlpha(0.5) } });
    this.earth = viewer.entities.add({ id: 'gev-jwst-earth', position: Cesium.Cartesian3.ZERO,
      point: { pixelSize: 7, color: Cesium.Color.CYAN },
      label: { text: 'EARTH', font: '14px monospace', fillColor: Cesium.Color.CYAN, pixelOffset: new Cesium.Cartesian2(0, -20) } });
    viewer.trackedEntity = this.entity;
    viewer.camera.cancelFlight();
    const initialPosition = livePosition.getValue(Cesium.JulianDate.now());
    viewer.camera.lookAtTransform(Cesium.Transforms.eastNorthUpToFixedFrame(initialPosition), this.entity.viewFrom.getValue(Cesium.JulianDate.now()));
    this.removeCameraFrame = applyTrackedCameraFrame(viewer, this.entity, this.entity.viewFrom);
    this.removeTrackingListener = viewer.trackedEntityChanged.addEventListener(() => { if (viewer.trackedEntity !== this.entity) this.stopTracking(); });
    this.content?.replaceChildren(node('h3', 'James Webb Space Telescope'), node('p', data.notice),
      node('p', `Prediction valid through ${new Date(data.validThrough).toLocaleString()}`), link('NASA/JPL source ephemeris ↗', data.sourceUrl));
    const readout = () => {
      const p = livePosition.getValue(Cesium.JulianDate.now());
      if (!p) { this.stopTracking(); if (this.status) this.status.textContent = 'Webb prediction expired. Select Track Webb to refresh.'; return; }
      this.distanceKm = Cesium.Cartesian3.magnitude(p) / 1000;
      if (this.status && !this.panel.hidden && this.content?.textContent.includes('Prediction valid through')) this.status.textContent = `Tracking Webb · ${Math.round(this.distanceKm).toLocaleString()} km from Earth · ${new Date().toISOString().slice(11, 19)} UTC${data.stale ? ' · cached ephemeris' : ''}`;
      viewer.scene.requestRender();
    };
    readout(); this.readoutTimer = setInterval(readout, 1000);
    // Reacquire predictions while tracking; never silently extrapolate past their range.
    this.refreshTimer = setTimeout(() => this.track().catch(error => { if (this.status) this.status.textContent = `Webb refresh failed: ${error.message}. Current prediction remains valid until ${new Date(data.validThrough).toLocaleString()}.`; }), 60 * 60_000);
    viewer.scene.requestRender();
    return { ok: true, action: 'track_james_webb', distanceKm: Math.round(this.distanceKm), source: data.source, predicted: true, stale: data.stale, validThrough: data.validThrough };
  }
  stopTracking() {
    ++this.generation;
    clearInterval(this.readoutTimer); clearTimeout(this.refreshTimer);
    this.removeTrackingListener?.(); this.removeTrackingListener = null;
    this.removeCameraFrame?.(); this.removeCameraFrame = null;
    const viewer = this.viewer;
    if (this.entity) {
      if (viewer.trackedEntity === this.entity) viewer.trackedEntity = undefined;
      viewer.entities.remove(this.entity); viewer.entities.remove(this.line); viewer.entities.remove(this.earth);
      viewer.scene.screenSpaceCameraController.maximumZoomDistance = this.savedMaximumZoom;
      this.entity = null; this.line = null;
      viewer.scene.requestRender();
    }
  }
}
