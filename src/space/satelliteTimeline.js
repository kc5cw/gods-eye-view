import * as Cesium from 'cesium';
import { getSatelliteTime, parseZuluInput, zuluTime } from './satelliteTime.js';
import { subSatellitePoint, groundTrack, footprintRing, coverageRadius, EARTH_RADIUS_KM } from './satelliteCoverageMath.js';
import { splitDateline } from './geoMath.js';
import { ageText, ORBIT_WARN_MS } from './orbitalFreshness.js';

const controllers = new WeakMap();
const node = (tag, text = '', className = '') => { const e = document.createElement(tag); e.textContent = text; e.className = className; return e; };
const button = (text, fn, label = text) => { const e = node('button', text); e.type = 'button'; e.setAttribute('aria-label', label); e.onclick = fn; return e; };
export function installSatelliteTimeline(viewer) {
  if (!controllers.has(viewer)) controllers.set(viewer, new SatelliteTimeline(viewer));
  return controllers.get(viewer);
}

// Own only the selected preview's projection/footprint/ground track. Do not
// replace Ham plans, general satellite points, geographic outlines or the clock
// used by live feeds. Dynamic lifted polylines avoid per-tick terrain rebuilds.
export class SatellitePreview {
  constructor(viewer) { this.viewer = viewer; this.entities = []; this.lines = []; }
  clear() {
    for (const entity of this.entities) this.viewer.entities.remove(entity);
    this.entities = []; this.lines = []; this.projection = null; this.trackAt = null;
  }
  update(record, at, selection) {
    const p = subSatellitePoint(record, at);
    if (!p) { this.clear(); throw new Error('No valid prediction at this time. Use newer elements or a date within the loaded elements’ ±14-day range.'); }
    const key = `${selection.owner}:${record.id}`;
    if (this.key !== key) { this.clear(); this.key = key; }
    const elevation = selection.minimumElevation ?? 10;
    if (this.trackAt == null || Math.abs(at - this.trackAt) >= 60_000 || this.epoch !== record.epochMs) {
      this.trackAt = at; this.epoch = record.epochMs;
      this.past = groundTrack(record, at - 30 * 60_000, at, 30_000);
      this.future = groundTrack(record, at, at + 90 * 60_000, 30_000);
    }
    const specs = [
      ...splitDateline(footprintRing(...p, elevation, 180)).map(points => ({ points, color: Cesium.Color.CYAN, width: 2.5 })),
      ...this.past.map(points => ({ points, color: Cesium.Color.CYAN.withAlpha(.5), dashed: true })),
      ...this.future.map(points => ({ points, color: Cesium.Color.CYAN.withAlpha(.8) })),
    ];
    for (const [i, spec] of specs.entries()) {
      let line = this.lines[i];
      if (!line) {
        line = { positions: [] };
        line.entity = this.viewer.entities.add({ name: `${record.name} time-preview footprint / track`, polyline: {
          positions: new Cesium.CallbackProperty(() => line.positions, false), width: spec.width || 2,
          arcType: Cesium.ArcType.NONE, clampToGround: false,
        } });
        this.entities.push(line.entity); this.lines.push(line);
      }
      line.positions = Cesium.Cartesian3.fromDegreesArrayHeights(spec.points.flatMap(point => [point[0], point[1], 10000]));
      line.entity.polyline.width = spec.width || 2;
      line.entity.polyline.material = spec.dashed ? new Cesium.PolylineDashMaterialProperty({ color: spec.color }) : spec.color;
      line.entity.gevSatelliteSelection = selection;
    }
    for (const line of this.lines.splice(specs.length)) { this.viewer.entities.remove(line.entity); this.entities = this.entities.filter(e => e !== line.entity); }
    if (!this.projection) {
      this.projection = this.viewer.entities.add({ name: `${record.name} predicted sub-satellite point`, point: { pixelSize: 7, color: Cesium.Color.CYAN } });
      this.entities.push(this.projection);
    }
    this.projection.position = Cesium.Cartesian3.fromDegrees(p[0], p[1], 10000);
    this.projection.gevSatelliteSelection = selection;
    this.viewer.scene.requestRender();
    return { longitude: p[0], latitude: p[1], altitudeKm: p[2], radiusKm: coverageRadius(p[2], elevation) * EARTH_RADIUS_KM, elevation };
  }
}

export class SatelliteTimeline {
  constructor(viewer) {
    this.viewer = viewer; this.clock = getSatelliteTime(viewer); this.preview = new SatellitePreview(viewer);
    this.makeUi();
    this.unwatch = this.clock.subscribe(reason => this.sync(reason));
    this.unselect = viewer.selectedEntityChanged?.addEventListener(entity => {
      if (entity?.gevSatelliteSelection) this.clock.select(entity.gevSatelliteSelection);
      else if (this.clock.selection?.owner === 'ham-coverage') this.clock.clear('ham-coverage');
    });
    this.visibility = () => { if (!document.hidden) this.tick(); };
    document.addEventListener('visibilitychange', this.visibility);
    this.sync('initial');
  }
  attempt(fn) {
    try { this.error.textContent = ''; fn(); } catch (error) { this.error.textContent = error.message; }
  }
  makeUi() {
    this.panel = node('section', '', 'satellite-timeline'); this.panel.hidden = true;
    this.panel.setAttribute('aria-label', 'Satellite Zulu time controls');
    const heading = node('div', '', 'satellite-time-heading');
    this.name = node('span', '', 'satellite-time-name');
    this.clockButton = button('', () => this.clock.toggleLock(), 'Unlock satellite time controls');
    this.clockButton.className = 'satellite-zulu-clock';
    this.mode = node('span', '', 'satellite-time-mode');
    heading.append(this.name, this.mode, this.clockButton);
    this.controls = node('div', '', 'satellite-time-controls');
    const row = node('div', '', 'satellite-time-row');
    this.back = button('−', () => this.attempt(() => this.clock.step(-1)), 'Step satellite time backward');
    this.forward = button('+', () => this.attempt(() => this.clock.step(1)), 'Step satellite time forward');
    const label = node('label', 'Interval ');
    this.step = node('select'); this.step.setAttribute('aria-label', 'Satellite time interval');
    for (const [value, text] of [[1000, '1 second'], [10000, '10 seconds'], [30000, '30 seconds'], [60000, '1 minute'], [300000, '5 minutes'], [900000, '15 minutes'], [3600000, '1 hour'], [86400000, '1 day']]) {
      const option = node('option', text); option.value = String(value); this.step.append(option);
    }
    this.step.value = String(this.clock.stepMs); this.step.onchange = () => this.clock.setStep(Number(this.step.value));
    label.append(this.step);
    this.play = button('Pause', () => this.attempt(() => this.clock.mode === 'paused' ? this.clock.play() : this.clock.pause()));
    this.reset = button('Live / now', () => this.clock.reset(), 'Reset satellite time to now');
    row.append(this.back, label, this.forward, this.play, this.reset);
    const wheel = node('div', '', 'satellite-time-wheel');
    this.scrub = node('input'); this.scrub.type = 'range'; this.scrub.min = '-30'; this.scrub.max = '30'; this.scrub.step = '1'; this.scrub.value = '0';
    this.scrub.setAttribute('aria-label', 'Satellite time scroll wheel');
    this.scrubAnchor = this.clock.now();
    this.scrub.onpointerdown = () => { this.scrubAnchor = this.clock.now(); this.scrub.value = '0'; this.scrubbing = true; };
    this.scrub.oninput = () => this.attempt(() => this.clock.seek(this.scrubAnchor + Number(this.scrub.value) * this.clock.stepMs));
    this.scrub.onchange = () => { this.scrubbing = false; this.scrub.value = '0'; this.scrubAnchor = this.clock.now(); };
    this.scrub.onkeydown = event => {
      if (['ArrowLeft', 'ArrowDown', 'ArrowRight', 'ArrowUp'].includes(event.key)) {
        event.preventDefault(); this.attempt(() => this.clock.step(['ArrowLeft', 'ArrowDown'].includes(event.key) ? -1 : 1));
      }
    };
    wheel.onwheel = event => {
      event.preventDefault(); event.stopPropagation();
      if (this.clock.locked) return;
      this.wheelDelta = (this.wheelDelta || 0) + (event.deltaY || event.deltaX) * (event.deltaMode === 1 ? 16 : 1);
      if (Math.abs(this.wheelDelta) >= 35) { this.attempt(() => this.clock.step(Math.sign(this.wheelDelta))); this.wheelDelta = 0; }
    };
    this.wheelLock = button('🔒 Click clock to unlock time', () => this.clock.toggleLock(), 'Unlock satellite time scroll wheel');
    this.wheelLock.className = 'satellite-time-wheel-lock';
    wheel.append(this.scrub, this.wheelLock);
    const form = node('form', '', 'satellite-time-row');
    const dateLabel = node('label', 'Go to UTC / Zulu ');
    // Native datetime-local widgets can display a 12-hour, locale-dependent
    // clock. Keep this explicitly 24-hour UTC instead of resembling local time.
    this.date = node('input'); this.date.type = 'text'; this.date.required = true;
    this.date.placeholder = 'YYYY-MM-DD HH:MM:SS'; this.date.size = 22; this.date.maxLength = 24;
    this.date.setAttribute('aria-label', 'Satellite date and time in UTC'); dateLabel.append(this.date);
    this.go = node('button', 'Go'); this.go.type = 'submit';
    form.append(dateLabel, this.go);
    form.onsubmit = event => { event.preventDefault(); this.attempt(() => this.clock.seek(parseZuluInput(this.date.value))); };
    this.error = node('p', '', 'satellite-time-error'); this.error.setAttribute('role', 'status');
    this.readout = node('p', '', 'satellite-time-readout');
    this.controls.append(row, form);
    this.panel.append(heading, wheel, this.controls, this.error, this.readout,
      node('p', 'SGP4 prediction, not telemetry · selected satellite + Ham footprints · other feeds stay live', 'satellite-time-note'));
    // Keep wheel/arrow/space gestures out of globe navigation and voice hotkeys.
    this.panel.addEventListener('keydown', event => event.stopPropagation());
    this.panel.addEventListener('pointerdown', event => event.stopPropagation());
    document.body.append(this.panel);
  }
  sync(reason) {
    const selected = !!this.clock.selection;
    this.panel.hidden = !selected;
    document.body.classList.toggle('satellite-time-active', selected);
    document.body.classList.toggle('satellite-time-unlocked', selected && !this.clock.locked);
    if (!selected) { clearInterval(this.timer); this.timer = null; this.preview.clear(); return; }
    if (!this.timer) { this.timer = setInterval(() => this.tick(), 500); this.timer.unref?.(); }
    if (['selection', 'reset', 'seek', 'clear'].includes(reason)) this.error.textContent = '';
    this.controls.hidden = this.clock.locked; this.wheelLock.hidden = !this.clock.locked;
    this.scrub.disabled = this.clock.locked;
    this.clockButton.setAttribute('aria-label', this.clock.locked ? 'Unlock satellite time controls' : 'Lock satellite time controls');
    this.clockButton.setAttribute('aria-pressed', String(!this.clock.locked));
    this.play.textContent = this.clock.mode === 'paused' ? 'Play 1×' : 'Pause';
    this.play.setAttribute('aria-label', this.clock.mode === 'paused' ? 'Play satellite time at normal speed' : 'Pause satellite time');
    if (!this.scrubbing) { this.scrub.value = '0'; this.scrubAnchor = this.clock.now(); }
    if (reason === 'selection' || reason === 'reset' || reason === 'lock') this.date.value = new Date(this.clock.now()).toISOString().slice(0, 19).replace('T', ' ');
    this.tick();
  }
  tick() {
    if (!this.clock.selection || document.hidden) return;
    this.clock.enforceBounds();
    const at = this.clock.now(), record = this.clock.record();
    this.name.textContent = record?.name || this.clock.selection.name || `NORAD ${this.clock.selection.id}`;
    this.clockButton.textContent = `${this.clock.locked ? '🔒' : '🔓'} ${zuluTime(at)}`;
    this.mode.textContent = this.clock.mode === 'live' ? 'LIVE UTC' : this.clock.mode === 'paused' ? 'PREDICTION · PAUSED' : 'PREDICTION · PLAYING 1×';
    this.scrub.setAttribute('aria-valuetext', zuluTime(at));
    if (!record) { this.preview.clear(); this.readout.textContent = 'Selected orbital record is unavailable.'; return; }
    try {
      let p;
      if (this.clock.selection.owner === 'ham-coverage') {
        // Ham already owns this dot, footprint and ground track at this same
        // clock time. Avoid drawing a second ring on top of its live ring.
        this.preview.clear();
        const point = subSatellitePoint(record, at), elevation = this.clock.selection.minimumElevation ?? 10;
        if (!point) throw new Error('No valid prediction at this time; loaded elements support only ±14 days.');
        p = { longitude: point[0], latitude: point[1], altitudeKm: point[2], radiusKm: coverageRadius(point[2], elevation) * EARTH_RADIUS_KM, elevation };
      } else p = this.preview.update(record, at, this.clock.selection);
      const separation = Math.abs(at - record.epochMs);
      this.readout.textContent = `${p.latitude.toFixed(2)}°, ${p.longitude.toFixed(2)}° · ${Math.round(p.altitudeKm)} km high · footprint ~${Math.round(p.radiusKm)} km at ${p.elevation}° min elevation · ${separation > ORBIT_WARN_MS ? '⚠ ' : ''}epoch separation ${ageText(separation)}`;
    } catch (error) { this.readout.textContent = error.message; }
  }
  destroy() {
    clearInterval(this.timer); this.unwatch?.(); this.unselect?.(); this.preview.clear();
    document.removeEventListener('visibilitychange', this.visibility); this.panel.remove();
    document.body.classList.remove('satellite-time-active', 'satellite-time-unlocked'); controllers.delete(this.viewer);
  }
}
