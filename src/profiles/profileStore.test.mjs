import test from 'node:test';
import assert from 'node:assert/strict';
import { ProfileStore, PROFILE_KEY, MAX_PROFILES, normalizeCallsign, normalizeSnapshot, normalizeHamSettings } from './profileStore.js';
import { createDefaultLayerState } from '../data/layerState.js';
const memory = () => { const data = new Map(); return { getItem: key => data.get(key) ?? null, setItem: (key, value) => data.set(key, value) }; };
const setup = address => ({ layers: createDefaultLayerState(), ham: { passes: { address, mode: 'fm' }, footprints: { satellite: 'ISS', past: '0' } }, visual: { style: 'thermal', detection: { mode: 'DENSE', density: 63 } }, camera: { lat: 39, lon: -105, alt: 20000, heading: 0, pitch: 0, roll: 0 } });
test('callsigns normalize without HTML or duplicate identities', () => {
  assert.equal(normalizeCallsign(' kc5cw/p '), 'KC5CW/P');
  for (const bad of ['', '<script>', 'call sign', 'a'.repeat(33), '__proto__']) assert.throws(() => normalizeCallsign(bad));
  const s = new ProfileStore(memory()); s.add('n0call', setup('first'));
  assert.throws(() => s.add(' N0CALL ', setup('second')), /already/);
});
test('profiles independently retain station, display, footprint and layer settings across reload', () => {
  const storage = memory(), s = new ProfileStore(storage);
  s.save(setup('Guest station')); s.add('N0CALL', setup('Denver')); s.save({ ...setup('Boulder'), visual: { style: 'normal' } });
  s.add('N0CALL/P', setup('Portable site'));
  const reloaded = new ProfileStore(storage); assert.equal(reloaded.active, 'N0CALL/P');
  reloaded.activate('N0CALL'); assert.equal(reloaded.settings().ham.passes.address, 'Boulder');
  assert.equal(reloaded.settings().visual.style, 'normal');
  reloaded.activate(null); assert.equal(reloaded.settings().ham.passes.address, 'Guest station');
});
test('normalization excludes secrets, transcripts, selections and unsafe values', () => {
  const data = setup('station'); data.apiKey = 'private'; data.transcript = 'private'; data.ham.password = 'private';
  data.layers.options.satellites.selectedSatTrackingId = 25544;
  data.visual.secret = 'private'; data.camera.extra = 'private';
  const clean = normalizeSnapshot(data);
  assert.ok(!JSON.stringify(clean).includes('private'));
  assert.equal(clean.layers.options.satellites.selectedSatTrackingId, null);
  assert.equal(clean.camera.pitch, 0); assert.equal(clean.ham.footprints.past, '0');
  assert.equal(clean.visual.detection.mode, 'DENSE');
  assert.equal(normalizeHamSettings({ section: 'psk-reporter' }).section, 'psk-reporter');
  assert.equal(normalizeHamSettings({ passes: { latitude: '99', longitude: 'x', source: 'bad' } }).passes.latitude, '');
});
test('other-tab saves merge unrelated profiles but reject stale writes to the same profile', () => {
  const storage = memory(), first = new ProfileStore(storage); first.add('N0CALL', setup('A'));
  const second = new ProfileStore(storage); second.add('N0CALL/P', setup('B'));
  first.save(setup('A revised')); assert.equal(first.read().profiles.length, 2);
  second.activate('N0CALL'); assert.throws(() => second.save(setup('stale')), /another tab/);
  assert.equal(first.read().profiles.find(p => p.callsign === 'N0CALL').settings.ham.passes.address, 'A revised');
});
test('storage failures and unknown schemas do not silently overwrite saved profiles', () => {
  const storage = memory(); storage.setItem(PROFILE_KEY, '{broken'); assert.throws(() => new ProfileStore(storage));
  assert.equal(storage.getItem(PROFILE_KEY), '{broken');
  storage.setItem(PROFILE_KEY, JSON.stringify({ version: 99, profiles: [] })); assert.throws(() => new ProfileStore(storage), /Unsupported/);
  const s = new ProfileStore({ getItem: () => null, setItem() { throw new Error('Quota exceeded'); } });
  assert.throws(() => s.add('N0CALL', setup('A')), /Quota/); assert.equal(s.active, null);
  assert.throws(() => new ProfileStore(null).add('N0CALL', {}), /unavailable/);
});
test('delete and profile cap are scoped and retain unrelated profiles', () => {
  const s = new ProfileStore(memory());
  for (let i = 0; i < MAX_PROFILES; i++) s.add(`N0TEST${i}`, setup(String(i)));
  assert.throws(() => s.add('N0EXTRA', {}), /Up to/);
  s.remove('N0TEST0'); assert.equal(s.data.profiles.length, MAX_PROFILES - 1); assert.equal(s.active, `N0TEST${MAX_PROFILES - 1}`);
  s.remove(s.active); assert.equal(s.active, null);
});
