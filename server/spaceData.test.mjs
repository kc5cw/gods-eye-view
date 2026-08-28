import test from 'node:test';
import assert from 'node:assert/strict';
import { spaceXLaunches, joinSpaceX, legacyTleEntries, parseWebbVectors, parseWebbImage, newestWebbImage, plainText } from './spaceData.js';

test('launch filtering joins exact payload designators, not ownership or Starlink names', () => {
  const tsv = '#Launch_Tag\tPiece\tType\tAgency\tLV_Type\tSatOwner\n2026-001\t2026-001A\tP D\tSPX\tFalcon 9\tCUSTOMER\n2026-002\t2026-002A\tP\tOTHER\tSoyuz\tSPX\n2026-001\t2026-001B\tR\tSPX\tFalcon 9\tSPX\n';
  const result = joinSpaceX([
    { OBJECT_ID: '2026-001A', NORAD_CAT_ID: 100123, OBJECT_NAME: 'CUSTOMER SAT' },
    { OBJECT_ID: '2026-002A', NORAD_CAT_ID: 100124, OBJECT_NAME: 'STARLINK-FAKE' },
    { OBJECT_ID: '2026-001B', NORAD_CAT_ID: 100125, OBJECT_NAME: 'ROCKET BODY' },
    { OBJECT_ID: '2026-001C', NORAD_CAT_ID: 100126, OBJECT_NAME: 'UNKNOWN' },
  ], spaceXLaunches(tsv));
  assert.equal(result.length, 1); assert.equal(result[0].NORAD_CAT_ID, 100123);
  assert.equal(result[0].launch.owner, 'CUSTOMER');
  assert.throws(() => spaceXLaunches('<html>error</html>'), /columns/);
});
test('legacy fallback converts COSPAR year without claiming six-digit support', () => {
  const data = legacyTleEntries('TEST\n1 12345U 26001AA  26239.12345678  .00000000  00000-0  00000-0 0  9999\n2 12345  53.0000 100.0000 0001000   1.0000   2.0000 15.00000000 12345');
  assert.equal(data[0].OBJECT_ID, '2026-001AA'); assert.equal(data[0].OBJECT_NAME, 'TEST');
});
test('Webb vectors preserve UTC, geocentric ICRF and kilometer units', () => {
  const data = 'Target body name: JWST\nCenter body name: Earth\nReference frame : ICRF\n$$SOE\n2440587.5, A.D. 1970-Jan-01, 1000000, -200000, 300000, 0, 0, 0,\n2440587.541666667, A.D. 1970-Jan-01, 1000001, -200001, 300001, 0, 0, 0,\n$$EOE';
  const samples = parseWebbVectors(data);
  assert.equal(samples[0].at, 0); assert.ok(Math.abs(samples[1].at - 3600_000) < 1);
  assert.deepEqual(samples[0].positionKm, [1000000, -200000, 300000]);
  assert.throws(() => parseWebbVectors(data.replace('Earth', 'Sun')), /reference frame/);
  assert.throws(() => parseWebbVectors('error'), /target/);
});
const fixture = type => `<meta property="og:image:secure_url" content="https://cdn.esawebb.org/archives/images/screen/test.jpg"/><h1>Test &amp; observation</h1><p>Scientific caption of a test target.</p><div class="credit"><p>NASA &amp; ESA</p></div><table><tr><th>Type:</th><td>${type}</td></tr><tr><th>Release date:</th><td>27 August 2026, 10:00</td></tr><tr><th>Distance:</th><td>25 million light years</td></tr></table>`;
test('latest Webb release excludes illustrations and sorts by release time, not display order', () => {
  const image = parseWebbImage(fixture('Observation'), 'test');
  assert.equal(image.title, 'Test & observation'); assert.equal(image.credit, 'NASA & ESA');
  assert.equal(image.details.Distance, '25 million light years');
  assert.equal(parseWebbImage(fixture('Artist’s impression'), 'test'), null);
  assert.equal(newestWebbImage([{ ...image, id: 'old', releasedAt: '2022-01-01' }, image], Date.parse('2026-08-28')).id, 'test');
  assert.equal(newestWebbImage([image], Date.parse('2026-08-26')), null);
  assert.throws(() => parseWebbImage(fixture('Observation').replace('cdn.esawebb.org', 'attacker.example'), 'test'), /metadata/);
  assert.equal(plainText('<script>bad()</script><b>safe</b> &amp; &#176;'), 'safe & °');
});
