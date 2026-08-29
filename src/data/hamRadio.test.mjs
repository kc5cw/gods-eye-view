import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHamRadioLayer } from './hamRadio.js';
import { DataLayerManager } from './manager.js';
import { LAYER_STATE_REGISTRY, createDefaultLayerState, encodeLayerStateParams, decodeLayerStateParams } from './layerState.js';
import { getHamPassPlanner } from '../space/hamPassPlanner.js';
import { getSatelliteCoverage } from '../space/satelliteCoverage.js';
import { getHamRadioPanel } from '../space/hamRadioPanel.js';

function harness() {
  const entities = new Set();
  const viewer = { entities: {
    add(spec) { const e = { show: true, ...spec }; entities.add(e); return e; },
    remove(e) { return entities.delete(e); },
  }, scene: { requestRender() {}, postProcessStages: { add(stage) { return stage; }, remove(stage) { stage.destroy(); } } } };
  const manager = new DataLayerManager(viewer);
  const layer = createHamRadioLayer(); manager.register(layer);
  return { viewer, manager, layer, entities };
}
test('Ham Radio owns only its overlays; OFF retains plans and ON restores visibility', async () => {
  const { viewer, manager, layer, entities } = harness();
  assert.equal(await manager.setEnabled('ham-radio', true), true);
  const planner = getHamPassPlanner(viewer), coverage = getSatelliteCoverage(viewer);
  const unrelated = viewer.entities.add({ name: 'Geographic outline / general satellite' });
  planner.marker = viewer.entities.add({ name: 'Ham station' });
  planner.lastPlan = { generatedAt: Date.now(), passes: [{ index: 1 }] };
  const footprint = coverage.add({ name: 'Ham footprint' });
  const generation = planner.generation;
  assert.equal(getHamRadioPanel(viewer).enabled, true);
  assert.equal(await manager.setEnabled('ham-radio', false), true);
  assert.equal(planner.marker.show, false); assert.equal(footprint.show, false);
  assert.equal(unrelated.show, true); assert.equal(planner.lastPlan.passes.length, 1);
  assert.ok(planner.generation > generation, 'disabling invalidates pending predictions');
  assert.equal(getHamRadioPanel(viewer).enabled, false);
  assert.equal(await manager.setEnabled('ham-radio', true), true);
  assert.equal(planner.marker.show, true); assert.equal(footprint.show, true);
  assert.match(layer.getStats().loadingLabel, /1 predicted passes/);
  await manager.destroyAll();
  assert.equal(entities.size, 1); assert.ok(entities.has(unrelated));
});
test('row actions reopen only the requested Ham Radio section while enabled', async () => {
  const { viewer, manager, layer } = harness(), opened = [];
  getHamRadioPanel(viewer).open = section => opened.push(section);
  await manager.setEnabled('ham-radio', true);
  assert.deepEqual(opened, [], 'enabling the layer must not open a panel');
  layer.onRowAction('footprints'); layer.onRowAction('passes'); layer.onRowAction('grey-line');
  assert.deepEqual(opened.slice(-3), ['footprints', 'passes', 'grey-line']);
  await manager.setEnabled('ham-radio', false);
  const count = opened.length; layer.onRowAction('passes');
  assert.equal(opened.length, count);
  await manager.destroyAll();
});
test('coverage pause stops timer and resume refreshes retained tracks; expired tracks clear safely', () => {
  const { viewer } = harness(), coverage = getSatelliteCoverage(viewer);
  let updates = 0;
  coverage.records = [{ name: 'Test' }]; coverage.update = () => updates++;
  coverage.setVisible(true); assert.equal(updates, 1); assert.ok(coverage.timer);
  coverage.setVisible(false); assert.equal(coverage.timer._destroyed, true);
  coverage.setVisible(true); assert.equal(updates, 2);
  coverage.update = () => { throw new Error('expired'); };
  coverage.setVisible(true); assert.deepEqual(coverage.records, []);
  assert.equal(coverage.timer._destroyed, true);
});
test('Ham Radio serialization has display options and no station data', () => {
  const entry = LAYER_STATE_REGISTRY.find(e => e.id === 'ham-radio');
  assert.deepEqual(entry, { id: 'ham-radio', token: 'h', disposition: 'enabled+options', optionOwner: 'ham-radio' });
  const state = createDefaultLayerState();
  state.enabledLayerIds.push('ham-radio');
  const encoded = encodeLayerStateParams(new URLSearchParams({ v: '2' }), state);
  assert.ok(decodeLayerStateParams(encoded).enabledLayerIds.includes('ham-radio'));
  assert.doesNotMatch(encoded.toString(), /address|latitude|longitude|observer/);
});

test('panel switching retains independent result areas and section status', () => {
  const panel = getHamRadioPanel({});
  panel.enabled = true;
  panel.panel = { hidden: true, scrollTop: 400 };
  panel.status = { textContent: '10 predicted passes' };
  panel.contents = { passes: {}, footprints: {}, 'grey-line': {} };
  panel.sections = { passes: {}, footprints: {}, 'grey-line': {} };
  panel.tabs = { passes: { setAttribute() {} }, footprints: { setAttribute() {} }, 'grey-line': { setAttribute() {} } };
  panel.open('footprints');
  assert.equal(panel.content, panel.contents.footprints);
  assert.match(panel.status.textContent, /Choose a satellite/);
  assert.equal(panel.panel.scrollTop, 0);
  panel.status.textContent = 'Showing 1 footprint';
  panel.open('passes');
  assert.equal(panel.content, panel.contents.passes);
  assert.equal(panel.status.textContent, '10 predicted passes');
  panel.open('footprints');
  assert.equal(panel.status.textContent, 'Showing 1 footprint');
  panel.setEnabled(false); assert.equal(panel.panel.hidden, true);
});

test('startup enable and profile restore never reveal the pass planner', () => {
  const panel = getHamRadioPanel({ startup: true });
  panel.panel = { hidden: true };
  panel.setPassSettings = () => {};
  panel.setCoverageSettings = () => {};
  panel.setEnabled(true);
  panel.applyProfileSettings({ section: 'passes' });
  assert.equal(panel.enabled, true);
  assert.equal(panel.section, 'passes');
  assert.equal(panel.panel.hidden, true);
});
