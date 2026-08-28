import test from 'node:test';
import assert from 'node:assert/strict';
import { contactRadios, parseAmsatStatus, joinHamCatalog } from './hamRadioData.js';
const radio = { uuid: 'test', norad_cat_id: 27607, alive: true, status: 'active', type: 'Transceiver', service: 'Unknown', uplink_low: 145850000, downlink_low: 436795000, mode: 'FM', uplink_mode: 'FM' };
test('radio catalog excludes beacons, dead, unconfirmed, malformed and crew/command records', () => {
  const rows = [radio, { ...radio }, ...[{ type: 'Transmitter' }, { alive: false }, { status: 'inactive' }, { unconfirmed: true }, { description: 'FM (crew R1)' }, { description: 'Command uplink' }, { uplink_low: null }, { downlink_high: 1 }, { uplink_low: '145850000' }].map(p => ({ ...radio, ...p }))];
  const result = contactRadios(rows); assert.equal(result.length, 1); assert.equal(result[0].category, 'fm'); assert.equal(result[0].uplinkLow, 145850000);
  const linear = contactRadios([{ ...radio, type: 'Transponder', uplink_high: 145870000, downlink_high: 436815000, mode: 'USB', uplink_mode: 'LSB', invert: true }]);
  assert.equal(linear[0].category, 'linear'); assert.equal(linear[0].invert, true);
  assert.match(contactRadios([{ ...radio, frequency_violation: true }])[0].frequencyWarning, /coordination/);
  assert.equal(contactRadios([{ ...radio, mode: 'BPSK', description: 'BPSK transceiver' }]).length, 0);
});
test('status parser reads inert report strings without callsigns, code execution, or future reports', () => {
  const html = `<script>tips.a1 = new Array(5,5,120,'Heard<br>PRIVATECALL<br>AA00aa<br>2026-08-27<br>5:00-:15 UTC<br><br>Not Heard<br>OTHER<br>BB00bb<br>2026-08-27<br>4:31-:45 UTC');</script><tr><td align="right"><a href="/">SO-50_[FM]</a></td><td><a onMouseOver="docTips.show('a1')">_</a></td></tr>`;
  const parsed = parseAmsatStatus(html, Date.parse('2026-08-27T06:00Z'));
  assert.equal(parsed.rows.length, 1); assert.equal(parsed.rows[0].heard, 1); assert.equal(parsed.rows[0].notHeard, 1);
  assert.equal(parsed.rows[0].latest.state, 'heard'); assert.ok(!JSON.stringify(parsed).includes('PRIVATECALL'));
  assert.equal(parseAmsatStatus(html, Date.parse('2026-08-26T06:00Z')).rows.length, 0);
  assert.equal(parseAmsatStatus('Changed upstream HTML').rows.length, 0);
});
test('join intersects amateur orbits with two-way radios and exact AMSAT aliases', () => {
  const radios = contactRadios([radio, { ...radio, uuid: 'other', norad_cat_id: 99 }]);
  const result = joinHamCatalog([{ NORAD_CAT_ID: 27607, OBJECT_NAME: 'SAUDISAT 1C (SO-50)' }, { NORAD_CAT_ID: 100, OBJECT_NAME: 'BEACON' }], radios, { rows: [{ satellite: 'SO50', label: 'SO-50_[FM]' }] });
  assert.equal(result.length, 1); assert.equal(result[0].name, 'SO-50'); assert.equal(result[0].reports.length, 1);
  assert.match(result[0].operating.text, /74.4/);
});
