import assert from 'node:assert/strict';
import test from 'node:test';
import satellitesLayer, { satelliteMatchesConstellation, satelliteVisualsVisible, _setDenseCatalogStateForTest, _clearDenseCatalogStateForTest, _catalogGroupForTest } from './satellites.js';

test('restoring Satellite presentation preferences cannot show a disabled layer', () => {
  assert.equal(satelliteVisualsVisible(false, true), false);
  assert.equal(satelliteVisualsVisible(false, false), false);
});

test('enabled Satellite layers honor their point and orbit presentation preferences', () => {
  assert.equal(satelliteVisualsVisible(true, true), true);
  assert.equal(satelliteVisualsVisible(true, false), false);
});

test('Iridium filter matches named spacecraft and excludes debris or unrelated satellites', () => {
  assert.equal(satelliteMatchesConstellation('IRIDIUM 106', 'iridium'), true);
  assert.equal(satelliteMatchesConstellation(' iridium 33 [+] ', 'iridium'), true);
  assert.equal(satelliteMatchesConstellation('STARLINK-106', 'iridium'), false);
  assert.equal(satelliteMatchesConstellation('ISS (ZARYA)', 'iridium'), false);
  assert.equal(satelliteMatchesConstellation('IRIDIUM 33 DEB', 'iridium'), false);
  assert.equal(satelliteMatchesConstellation('ISS (ZARYA)', 'all'), true);
  assert.equal(satelliteMatchesConstellation('IRIDIUM 106', 'unknown'), false);
});

test('Starlink filter matches spacecraft names and excludes debris or other SpaceX payloads', () => {
  assert.equal(satelliteMatchesConstellation('STARLINK-12345', 'starlink'), true);
  assert.equal(satelliteMatchesConstellation(' starlink 12345 ', 'starlink'), true);
  assert.equal(satelliteMatchesConstellation('STARLINK-12345 DEB', 'starlink'), false);
  assert.equal(satelliteMatchesConstellation('CUSTOMER PAYLOAD', 'starlink'), false);
  assert.equal(satelliteMatchesConstellation('IRIDIUM 106', 'starlink'), false);
});

test('unsupported constellation is rejected without changing selection', () => {
  const before = satellitesLayer.getParams();
  assert.equal(satellitesLayer.setParams({ constellation: 'unsupported' }), false);
  assert.deepEqual(satellitesLayer.getParams(), before);
});

test('SpaceX catalog loads six-digit OMM payloads and reset removes extended points', async () => {
  const savedFetch = globalThis.fetch;
  try {
    _setDenseCatalogStateForTest();
    globalThis.fetch = async url => {
      assert.equal(url, '/api/space/spacex');
      return { ok: true, json: async () => ({ provider: 'spacex', complete: true, satellites: [{
        NORAD_CAT_ID: 100123, OBJECT_NAME: 'CUSTOMER PAYLOAD', OBJECT_ID: '2026-001A', EPOCH: new Date().toISOString().replace('Z', ''),
        MEAN_MOTION: 15.1, ECCENTRICITY: 0.0002, INCLINATION: 53, RA_OF_ASC_NODE: 110, ARG_OF_PERICENTER: 45, MEAN_ANOMALY: 35,
        EPHEMERIS_TYPE: 0, CLASSIFICATION_TYPE: 'U', ELEMENT_SET_NO: 999, REV_AT_EPOCH: 100, BSTAR: 0.0001, MEAN_MOTION_DOT: 0.00001, MEAN_MOTION_DDOT: 0,
      }] }) };
    };
    assert.equal(satellitesLayer.setParams({ catalog: 'spacex', constellation: 'all' }), true);
    const result = await satellitesLayer.getLaunchProviderSummary();
    assert.equal(result.ok, true); assert.equal(result.count, 1);
    assert.equal(_catalogGroupForTest(100123), 'spacex');
    assert.equal(satellitesLayer.getRowControls().chips[0].label, 'SPACEX LAUNCHES');
    satellitesLayer.setParams({ catalog: 'core' });
    assert.equal(satellitesLayer.getStats().count, 0);
  } finally { globalThis.fetch = savedFetch; _clearDenseCatalogStateForTest(); }
});

test('failed SpaceX feed does not leave a successful empty filter', async () => {
  const savedFetch = globalThis.fetch;
  try {
    _setDenseCatalogStateForTest();
    globalThis.fetch = async () => ({ ok: false, status: 502 });
    satellitesLayer.setParams({ catalog: 'spacex' });
    const result = await satellitesLayer.getLaunchProviderSummary();
    assert.equal(result.ok, false); assert.equal(satellitesLayer.getParams().catalog, 'core');
  } finally { globalThis.fetch = savedFetch; _clearDenseCatalogStateForTest(); }
});

test('Starlink constellation loads the dense current-orbit catalog and reports its visible count', async () => {
  const savedFetch = globalThis.fetch;
  try {
    _setDenseCatalogStateForTest();
    globalThis.fetch = async url => {
      assert.equal(url, '/api/celestrak/starlink');
      return {
        ok: true,
        text: async () => [
          'STARLINK-44444',
          '1 44444U 98067A   08264.51782528 -.00002182  00000-0 -11606-4 0  2927',
          '2 44444  51.6416 247.4627 0006703 130.5360 325.0288 15.72125391563537',
        ].join('\n'),
      };
    };
    assert.equal(satellitesLayer.setParams({ catalog: 'dense', constellation: 'starlink' }), true);
    const result = await satellitesLayer.getStarlinkSummary();
    assert.equal(result.ok, true);
    assert.equal(result.count, 1);
    assert.equal(result.constellation, 'starlink');
    assert.equal(_catalogGroupForTest(44444), 'dense');
    assert.equal(satellitesLayer.getRowControls().chips[1].label, 'STARLINK');
  } finally { globalThis.fetch = savedFetch; _clearDenseCatalogStateForTest(); }
});
