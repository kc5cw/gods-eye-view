import { test } from 'node:test';
import assert from 'node:assert/strict';
import { GreyLine, GREY_LINE_SHADER, getGreyLine } from './greyLine.js';
import { solarPosition, solarAltitude, greyLineBrightness, NIGHT_VISIBILITY, GREY_LINE_DEFAULTS, wrapLongitude } from './greyLineMath.js';
import { createHamRadioLayer } from '../data/hamRadio.js';
import { DataLayerManager } from '../data/manager.js';
import { getHamRadioPanel } from './hamRadioPanel.js';
import { createDefaultLayerState, normalizeLayerState, encodeLayerStateParams, decodeLayerStateParams, serializeStoredLayerState, parseStoredLayerState } from '../data/layerState.js';

function harness() {
  const stages = new Set(), flights = [];
  const viewer = { scene: { requestRender() {}, postProcessStages: {
    add(stage) { stages.add(stage); return stage; },
    remove(stage) { stages.delete(stage); stage.destroy(); },
  } }, camera: { flyTo(spec) { flights.push(spec); } }, entities: { add(e) { return e; }, remove() {} } };
  return { viewer, stages, flights };
}
function close(a, b, tolerance = 1e-7) { assert.ok(Math.abs(a - b) < tolerance, `${a} versus ${b}`); }

test('solar geometry follows equinoxes and both solstices, including polar day/night', () => {
  const march = solarPosition('2026-03-20T14:46:00Z');
  close(march.latitude, 0, 0.02);
  const june = solarPosition('2026-06-21T12:00:00Z');
  const december = solarPosition('2026-12-21T12:00:00Z');
  close(june.latitude, 23.44, 0.02); close(december.latitude, -23.44, 0.02);
  close(solarAltitude(90, 123, june), 23.44, 0.02);
  close(solarAltitude(90, -123, december), -23.44, 0.02);
  for (const sun of [march, june, december]) {
    close(Math.hypot(...sun.direction), 1);
    close(solarAltitude(sun.latitude, sun.longitude, sun), 90, 1e-5);
    close(solarAltitude(-sun.latitude, sun.longitude + 180, sun), -90, 1e-5);
    for (const side of [-90, 90]) close(solarAltitude(0, sun.longitude + side, sun), 0);
  }
});
test('solar longitude includes equation of time, uses UTC, and travels west', () => {
  const noon = solarPosition('2026-11-03T12:00:00Z');
  assert.ok(noon.equationMinutes > 16 && noon.equationMinutes < 17);
  close(noon.longitude, -noon.equationMinutes / 4);
  const later = solarPosition('2026-11-03T13:00:00Z');
  close(wrapLongitude(later.longitude - noon.longitude), -15, 0.01);
  assert.deepEqual(solarPosition('2026-11-03T05:00:00-07:00'), noon);
  assert.throws(() => solarPosition('invalid'), /Invalid solar date/);
});
test('equatorial dawn is rising, dusk is setting; dateline is continuous', () => {
  const now = Date.parse('2026-08-28T07:00:00Z'), sun = solarPosition(now);
  const later = solarPosition(now + 60_000);
  assert.ok(solarAltitude(0, sun.longitude - 90, later) > 0);
  assert.ok(solarAltitude(0, sun.longitude + 90, later) < 0);
  close(solarAltitude(40, 180, sun), solarAltitude(40, -180, sun));
  close(wrapLongitude(solarPosition('2026-08-28T00:00:01Z').longitude - solarPosition('2026-08-27T23:59:59Z').longitude), -2 / 240, 0.00001);
});
test('twilight brightness is continuous, monotonic, bounded and never black', () => {
  for (const floor of Object.values(NIGHT_VISIBILITY)) {
    close(greyLineBrightness(-90, floor), floor);
    close(greyLineBrightness(0, floor), 1);
    close(greyLineBrightness(90, floor), 1);
    let previous = floor;
    for (let altitude = -90; altitude <= 90; altitude += 0.25) {
      const value = greyLineBrightness(altitude, floor);
      assert.ok(value >= floor && value <= 1 && value >= previous);
      previous = value;
    }
    for (const boundary of [-18, -12, -6, 0]) close(greyLineBrightness(boundary - 1e-6, floor), greyLineBrightness(boundary + 1e-6, floor));
  }
  assert.match(GREY_LINE_SHADER, /0\.15 \* smoothstep\(-18\.0, -12\.0/);
  assert.match(GREY_LINE_SHADER, /0\.25 \* smoothstep\(-12\.0, -6\.0/);
  assert.match(GREY_LINE_SHADER, /0\.60 \* smoothstep\(-6\.0, 0\.0/);
  assert.match(GREY_LINE_SHADER, /czm_windowToEyeCoordinates\(gl_FragCoord.xy, depth\)/);
  assert.match(GREY_LINE_SHADER, /length\(scaled\) > 1.01/);
  assert.match(GREY_LINE_SHADER, /world = origin \+ distanceToSurface \* ray/);
  assert.doesNotMatch(GREY_LINE_SHADER, /texture\(czm_globeDepthTexture/);
});
test('overlay default is ON within Ham, stops when hidden, reuses one stage and preserves other styles', () => {
  const { viewer, stages, flights } = harness();
  const unrelated = { enabled: true }; stages.add(unrelated);
  const overlay = new GreyLine(viewer);
  assert.deepEqual(overlay.options, GREY_LINE_DEFAULTS); assert.equal(stages.size, 1);
  overlay.setVisible(true);
  assert.equal(stages.size, 2); assert.equal(overlay.stage.enabled, true); assert.ok(overlay.timer);
  assert.equal(flights.length, 0, 'enabling never moves the camera');
  assert.equal(overlay.stage.uniforms.terrainGlobe(), false);
  viewer.scene.globe = { show: true };
  assert.equal(overlay.stage.uniforms.terrainGlobe(), true);
  viewer.scene.globe.show = false;
  assert.equal(overlay.stage.uniforms.terrainGlobe(), false);
  overlay.update(Date.parse('2026-06-21T12:00:00Z'));
  close(overlay.sun.latitude, 23.44, 0.02);
  close(overlay.stage.uniforms.nightFloor(), 0.68);
  overlay.configure({ nightVisibility: 'bright', greyLine: false });
  assert.equal(overlay.stage.enabled, false); assert.equal(overlay.timer, null);
  overlay.setVisible(false); overlay.setVisible(true);
  assert.equal(overlay.stage.enabled, false, 'explicit OFF survives layer toggle');
  overlay.configure({ greyLine: true });
  assert.equal(stages.size, 2); close(overlay.stage.uniforms.nightFloor(), 0.8);
  overlay.view('dawn'); overlay.view('dusk'); assert.equal(flights.length, 2);
  overlay.destroy(); assert.deepEqual([...stages], [unrelated]); assert.equal(overlay.timer, null);
});
test('manager routes Ham display changes, including before init, without losing saved OFF', async () => {
  const { viewer } = harness();
  const manager = new DataLayerManager(viewer), layer = createHamRadioLayer();
  manager.register(layer);
  assert.equal(manager.setLayerParams('ham-radio', { greyLine: false, nightVisibility: 'bright' }), true);
  assert.equal(await manager.setEnabled('ham-radio', true), true);
  assert.equal(getGreyLine(viewer).stage, undefined);
  assert.equal(manager.setLayerParams('ham-radio', { greyLine: true }, { origin: 'user' }), true);
  assert.equal(getGreyLine(viewer).stage.enabled, true);
  assert.equal(layer.setParams({ greyLine: false, nightVisibility: 'invalid' }), false);
  assert.equal(layer.getParams().greyLine, true, 'invalid patch does not partially apply');
  await manager.setEnabled('ham-radio', false);
  assert.equal(getGreyLine(viewer).stage.enabled, false);
  assert.equal(getGreyLine(viewer).timer, null);
  await manager.destroyAll();
});
test('Ham display preferences roundtrip in links and storage without private station data', () => {
  const state = createDefaultLayerState(); state.enabledLayerIds = ['ham-radio'];
  assert.deepEqual(state.options['ham-radio'], GREY_LINE_DEFAULTS);
  assert.deepEqual(decodeLayerStateParams(new URLSearchParams('v=2&l=h')).options['ham-radio'], GREY_LINE_DEFAULTS);
  state.options['ham-radio'] = { greyLine: false, nightVisibility: 'bright', address: 'private', latitude: 39 };
  const expected = { greyLine: false, nightVisibility: 'bright' };
  const encoded = encodeLayerStateParams(new URLSearchParams('v=2'), state);
  assert.deepEqual(decodeLayerStateParams(encoded).options['ham-radio'], expected);
  const stored = serializeStoredLayerState(state);
  assert.deepEqual(parseStoredLayerState(stored).options['ham-radio'], expected);
  assert.doesNotMatch(encoded.toString() + stored, /private|address|latitude/);
  assert.deepEqual(normalizeLayerState({ options: { 'ham-radio': { greyLine: 'bad', nightVisibility: 'black' } } }).options['ham-radio'], GREY_LINE_DEFAULTS);
});
test('panel grey-line section does not replace pass results and close does not hide overlay', () => {
  const { viewer } = harness(), panel = getHamRadioPanel(viewer);
  panel.enabled = true; panel.panel = { hidden: false }; panel.status = { textContent: '10 passes' };
  panel.contents = {}; panel.sections = {}; panel.tabs = {};
  for (const id of ['passes', 'footprints', 'grey-line']) { panel.contents[id] = {}; panel.sections[id] = {}; panel.tabs[id] = { setAttribute() {} }; }
  getGreyLine(viewer).setVisible(true);
  panel.open('grey-line'); assert.equal(panel.content, panel.contents['grey-line']);
  panel.close(); assert.equal(getGreyLine(viewer).stage.enabled, true);
  panel.open('passes'); assert.equal(panel.status.textContent, '10 passes');
  getGreyLine(viewer).destroy();
});
