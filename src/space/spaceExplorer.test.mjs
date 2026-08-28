import test from 'node:test';
import assert from 'node:assert/strict';
import * as Cesium from 'cesium';
import { buildWebbPosition } from './spaceExplorer.js';

test('Webb position uses inertial meters and does not extrapolate outside predictions', () => {
  const data = { frame: 'ICRF', center: 'Earth', units: 'km', timeScale: 'UTC', samples: [{ at: 0, positionKm: [1000000, 0, 0] }, { at: 3600000, positionKm: [1000002, 0, 0] }] };
  const position = buildWebbPosition(data);
  assert.equal(position.referenceFrame, Cesium.ReferenceFrame.INERTIAL);
  assert.equal(position.getValueInReferenceFrame(Cesium.JulianDate.fromDate(new Date(1800000)), Cesium.ReferenceFrame.INERTIAL).x, 1000001000);
  assert.equal(position.getValueInReferenceFrame(Cesium.JulianDate.fromDate(new Date(-1)), Cesium.ReferenceFrame.INERTIAL), undefined);
  assert.equal(position.getValueInReferenceFrame(Cesium.JulianDate.fromDate(new Date(3600001)), Cesium.ReferenceFrame.INERTIAL), undefined);
  assert.throws(() => buildWebbPosition({ ...data, center: 'Sun' }), /frame/);
});
