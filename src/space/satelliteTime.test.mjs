import test from 'node:test';
import assert from 'node:assert/strict';
import * as Cesium from 'cesium';
import { SatelliteTime, getSatelliteTime, parseZuluInput, zuluTime } from './satelliteTime.js';
import { SatellitePreview, SatelliteTimeline } from './satelliteTimeline.js';
import { getSatelliteCoverage } from './satelliteCoverage.js';
import { orbitRecord, subSatellitePoint } from './satelliteCoverageMath.js';
import { ORBIT_MAX_MS, orbitalFreshness } from './orbitalFreshness.js';
import { GreyLine } from './greyLine.js';
import satellitesLayer, { _setSatelliteLabelLifecycleStateForTest, _clearSatelliteLabelLifecycleForTest, _trackIssForTest } from '../data/satellites.js';

const epoch = Date.now() - 3600_000;
const omm = { OBJECT_NAME: 'ISS (ZARYA)', NORAD_CAT_ID: 25544, EPOCH: new Date(epoch).toISOString(), MEAN_MOTION: 15.49, ECCENTRICITY: .0004, INCLINATION: 51.63, RA_OF_ASC_NODE: 140, ARG_OF_PERICENTER: 100, MEAN_ANOMALY: 230, BSTAR: .0001, MEAN_MOTION_DOT: .0001, MEAN_MOTION_DDOT: 0 };
function viewer() { return { entities: new Cesium.EntityCollection(), scene: { requestRender() {}, frameState: { frameNumber: 1 }, primitives: { remove() {} }, postProcessStages: { add(s) { return s; }, remove(s) { s.destroy(); } } } }; }
function makeClock() {
  let wall = epoch, mono = 1000;
  const clock = new SatelliteTime({ wallNow: () => wall, monotonicNow: () => mono });
  clock.select({ owner: 'test', id: '25544', getRecord: () => orbitRecord(omm) });
  return { clock, advance(ms) { wall += ms; mono += ms; }, changeWall(ms) { wall += ms; } };
}
test('clock starts live and locked, scrub pauses, playback is 1× monotonic, reset relocks live', () => {
  const h = makeClock(), c = h.clock;
  assert.equal(c.mode, 'live'); assert.equal(c.locked, true);
  assert.equal(c.seek(epoch + 10_000), false); h.advance(1000); assert.equal(c.now(), epoch + 1000);
  c.toggleLock(); c.setStep(60_000); c.step(1);
  assert.equal(c.mode, 'paused'); assert.equal(c.now(), epoch + 61_000);
  h.advance(5000); assert.equal(c.now(), epoch + 61_000);
  c.step(-1); assert.equal(c.now(), epoch + 1000);
  c.play(); h.advance(1500); assert.equal(c.now(), epoch + 2500);
  h.changeWall(300_000); assert.equal(c.now(), epoch + 2500, 'playback does not jump with system clock changes');
  c.pause(); h.advance(5000); assert.equal(c.now(), epoch + 2500);
  c.toggleLock(); assert.equal(c.locked, true); assert.equal(c.mode, 'paused', 'locking protects controls, not a silent time reset');
  c.reset(); assert.equal(c.mode, 'live'); assert.equal(c.locked, true); assert.equal(c.now(), epoch + 312500);
});
test('new selection resets time; same selection preserves preview; release cannot clear new owner', () => {
  const { clock: c } = makeClock(); c.toggleLock(); c.seek(epoch + 60000);
  c.select({ owner: 'test', id: 25544, getRecord: () => orbitRecord(omm) });
  assert.equal(c.mode, 'paused'); assert.equal(c.locked, false);
  c.selection.onRelease = () => c.clear('test', '25544');
  c.select({ owner: 'ham-coverage', id: '27607', getRecord: () => orbitRecord({ ...omm, NORAD_CAT_ID: 27607 }) });
  assert.equal(c.selection.id, '27607'); assert.equal(c.mode, 'live'); assert.equal(c.locked, true);
  c.clear('test', '25544'); assert.equal(c.selection.id, '27607');
  c.clear('ham-coverage'); assert.equal(c.selection, null); assert.equal(c.mode, 'live');
});
test('Zulu input is UTC, rejects impossible dates, and has no local/DST interpretation', () => {
  assert.equal(parseZuluInput('2026-11-01T01:30'), Date.parse('2026-11-01T01:30:00Z'));
  assert.equal(zuluTime(parseZuluInput('2026-08-28T07:21:59')), '2026-08-28 07:21:59 Z');
  assert.equal(parseZuluInput('2026-08-28 07:21:59 Z'), Date.parse('2026-08-28T07:21:59Z'));
  for (const text of ['', '2026-02-30T12:00', '2026-08-28', '2026-08-28T24:00', '2026-08-28T12:00+02:00']) assert.throws(() => parseZuluInput(text));
});
test('dates outside the element window are rejected atomically; playback pauses at the boundary', () => {
  const h = makeClock(), c = h.clock; c.toggleLock();
  c.seek(epoch + 60_000); const old = c.now();
  assert.throws(() => c.seek(epoch + ORBIT_MAX_MS + 1000), /Historical dates require/);
  assert.equal(c.now(), old); assert.throws(() => c.setStep(7), /Invalid time interval/);
  const max = c.bounds().max; c.seek(max - 1000); c.play(); h.advance(5000); c.enforceBounds();
  assert.equal(c.mode, 'paused'); assert.equal(c.now(), max);
});
test('selected preview moves footprint/projection in both directions and never deletes unrelated objects', () => {
  const v = viewer(), preview = new SatellitePreview(v), record = orbitRecord(omm), selection = { owner: 'test', id: record.id, minimumElevation: 10 };
  const unrelated = v.entities.add({ name: 'User geographic outline' });
  const initial = preview.update(record, epoch, selection), ring = preview.lines[0].entity;
  const later = preview.update(record, epoch + 20 * 60_000, selection);
  assert.ok(Math.abs(later.longitude - initial.longitude) > 1); assert.ok(later.radiusKm > 0);
  assert.equal(preview.lines[0].entity, ring);
  const past = preview.update(record, epoch - 10 * 60_000, selection);
  assert.equal(preview.trackAt, epoch - 10 * 60_000, 'backward scrubbing rebuilds the ground track');
  assert.ok(Math.abs(past.longitude - later.longitude) > 1);
  assert.throws(() => preview.update(record, epoch + ORBIT_MAX_MS + 10000, selection), /No valid prediction/);
  assert.deepEqual(v.entities.values, [unrelated]);
  preview.update(record, epoch, selection); preview.clear(); assert.deepEqual(v.entities.values, [unrelated]);
});
test('Ham footprint, satellite point, grey line and time readout use the same preview epoch', async t => {
  t.mock.method(globalThis, 'fetch', async () => ({ ok: true, json: async () => ({ satellites: [omm], orbitFetchedAt: Date.now(), group: 'amateur' }) }));
  const v = viewer(), coverage = getSatelliteCoverage(v), c = getSatelliteTime(v), grey = new GreyLine(v);
  try {
    grey.setVisible(true); await coverage.show({ satellite: 'ISS' });
    assert.equal(c.selection.owner, 'ham-coverage');
    c.toggleLock(); const at = epoch + 10 * 60_000; c.seek(at);
    const expected = subSatellitePoint(coverage.records[0], at);
    const shown = Cesium.Cartographic.fromCartesian(coverage.records[0].point.position.getValue());
    assert.ok(Math.abs(Cesium.Math.toDegrees(shown.longitude) - expected[0]) < 1e-7);
    assert.equal(coverage.trackAt, at); assert.equal(grey.sun.at, at);
    c.seek(epoch - 60000); assert.equal(coverage.trackAt, epoch - 60000);
    const fresh = orbitalFreshness({ epochs: [Date.now() - 3600000], fetchedAt: Date.now() });
    assert.ok(fresh.ageMs < 2 * 3600000, 'source age still uses real time');
    coverage.setVisible(false); assert.equal(c.selection, null); assert.equal(c.mode, 'live');
  } finally { coverage.destroy(); grey.destroy(); }
});
test('general satellite tracked entity and readout agree with SGP4 at the chosen time', () => {
  const v = viewer(), record = orbitRecord(omm), p = subSatellitePoint(record, epoch);
  const point = { position: Cesium.Cartesian3.fromDegrees(p[0], p[1], p[2] * 1000), show: true };
  _setSatelliteLabelLifecycleStateForTest({ viewer: v, satrec: record.satrec, point, overlayHost: { setEntries() {}, setVisible() {}, clearSource() {} } });
  try {
    const entity = _trackIssForTest(), c = getSatelliteTime(v);
    assert.equal(c.selection.id, '25544'); c.toggleLock(); c.seek(epoch + 20 * 60_000);
    const expected = subSatellitePoint(record, c.now()), info = satellitesLayer.getTrackedInfo();
    assert.ok(Math.abs(info.longitude - expected[0]) < 1e-7);
    const shown = Cesium.Cartographic.fromCartesian(entity.position.getValue());
    assert.ok(Math.abs(Cesium.Math.toDegrees(shown.longitude) - expected[0]) < 1e-7);
    c.seek(epoch - 10 * 60_000);
    assert.notEqual(satellitesLayer.getTrackedInfo().longitude, info.longitude, 'cache invalidates even within the same rendered frame');
    satellitesLayer.stopTracking(); assert.equal(c.selection, null);
  } finally { _clearSatelliteLabelLifecycleForTest(); }
});

test('timeline wheel, drag and keyboard handlers honor lock, interval and pause semantics', () => {
  const previousDocument = globalThis.document;
  const element = tag => ({ tag, children: [], attributes: {}, value: '', textContent: '',
    classList: { toggle() {}, remove() {} },
    setAttribute(name, value) { this.attributes[name] = value; },
    append(...children) { this.children.push(...children); for (const child of children) child.parentElement = this; },
    addEventListener() {}, remove() {},
  });
  globalThis.document = { hidden: false, body: element('body'), createElement: element, addEventListener() {}, removeEventListener() {} };
  const v = viewer(), clock = getSatelliteTime(v);
  clock.wallNow = () => epoch;
  const timeline = new SatelliteTimeline(v);
  const gesture = extra => ({ prevented: false, stopped: false,
    preventDefault() { this.prevented = true; }, stopPropagation() { this.stopped = true; }, ...extra });
  try {
    clock.select({ owner: 'test', id: '25544', getRecord: () => orbitRecord(omm) });
    const wheel = timeline.scrub.parentElement;
    const locked = gesture({ deltaY: 40, deltaMode: 0 }); wheel.onwheel(locked);
    assert.equal(clock.mode, 'live'); assert.equal(clock.now(), epoch);
    assert.equal(locked.prevented, true); assert.equal(locked.stopped, true);
    timeline.wheelLock.onclick();
    timeline.step.value = '300000'; timeline.step.onchange();
    wheel.onwheel(gesture({ deltaY: 20, deltaMode: 0 })); assert.equal(clock.mode, 'live');
    wheel.onwheel(gesture({ deltaY: 20, deltaMode: 0 }));
    assert.equal(clock.now(), epoch + 300000); assert.equal(clock.mode, 'paused');
    wheel.onwheel(gesture({ deltaY: -40, deltaMode: 0 })); assert.equal(clock.now(), epoch);
    timeline.scrub.onpointerdown(); timeline.scrub.value = '3'; timeline.scrub.oninput();
    assert.equal(clock.now(), epoch + 900000);
    timeline.scrub.value = '-2'; timeline.scrub.oninput();
    assert.equal(clock.now(), epoch - 600000, 'drag remains relative to pointer-down anchor');
    timeline.scrub.onchange(); assert.equal(timeline.scrub.value, '0');
    const key = gesture({ key: 'ArrowRight' }); timeline.scrub.onkeydown(key);
    assert.equal(key.prevented, true); assert.equal(clock.now(), epoch - 300000);
    timeline.clockButton.onclick(); assert.equal(clock.locked, true);
    wheel.onwheel(gesture({ deltaY: 100, deltaMode: 0 })); assert.equal(clock.now(), epoch - 300000);
    clock.reset(); assert.equal(clock.now(), epoch); assert.equal(timeline.scrub.disabled, true);
  } finally {
    timeline.destroy();
    if (previousDocument === undefined) delete globalThis.document; else globalThis.document = previousDocument;
  }
});
