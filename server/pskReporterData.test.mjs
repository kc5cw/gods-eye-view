import test from 'node:test';
import assert from 'node:assert/strict';
import { normalizePskReporterQuery, parsePskReporterXml } from './pskReporterData.js';

test('normalizes callsign and Maidenhead area queries', () => {
  assert.deepEqual(normalizePskReporterQuery('callsign', ' kc5cw '), { kind: 'callsign', query: 'KC5CW' });
  assert.deepEqual(normalizePskReporterQuery('grid', 'dm79mr'), { kind: 'grid', query: 'DM79' });
  assert.throws(() => normalizePskReporterQuery('callsign', 'bad call'));
  assert.throws(() => normalizePskReporterQuery('grid', 'ZZ99'));
});

test('parses bounded reception reports and preserves useful radio fields', () => {
  const reports = parsePskReporterXml(`<?xml version="1.0"?>
    <receptionReports>
      <receptionReport receiverCallsign="W0ABC" receiverLocator="DM79np" senderCallsign="K1XYZ" senderLocator="FN42aa" frequency="14074000" mode="FT8" sNR="-12" flowStartSeconds="1780000000" />
      <receptionReport receiverCallsign="W1&amp;RX" receiverLocator="FN31" senderCallsign="N0CALL" frequency="7074000" flowStartSeconds="1780000001" />
    </receptionReports>`);
  assert.equal(reports.length, 2);
  assert.deepEqual(reports[0], {
    receiverCallsign: 'W0ABC', receiverLocator: 'DM79NP', senderCallsign: 'K1XYZ', senderLocator: 'FN42AA',
    frequency: 14074000, mode: 'FT8', sNR: -12, flowStartSeconds: 1780000000,
  });
  assert.equal(reports[1].receiverCallsign, 'W1RX');
  assert.equal(reports[1].senderLocator, '');
});

test('external XML text is reduced to inert radio-field vocabularies', () => {
  const [report] = parsePskReporterXml('<receptionReport receiverCallsign="W0&lt;script&gt;" receiverLocator="DM79!!" senderCallsign="K1/ABC" mode="FT8&lt;img&gt;" />');
  assert.equal(report.receiverCallsign, 'W0SCRIPT');
  assert.equal(report.receiverLocator, 'DM79');
  assert.equal(report.senderCallsign, 'K1/ABC');
  assert.equal(report.mode, 'FT8IMG');
});
