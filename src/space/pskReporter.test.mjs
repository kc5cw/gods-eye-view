import test from 'node:test';
import assert from 'node:assert/strict';
import { normalizePskSearchInput, pskReporterPresentation } from './pskReporter.js';

test('accepts a callsign or QTH and rejects malformed station input', () => {
  assert.deepEqual(normalizePskSearchInput({ kind: 'callsign', query: ' kc5cw ' }), { kind: 'callsign', query: 'KC5CW' });
  assert.deepEqual(normalizePskSearchInput({ kind: 'qth', query: ' Denver, CO ' }), { kind: 'qth', query: 'Denver, CO' });
  assert.throws(() => normalizePskSearchInput({ kind: 'callsign', query: 'not a call' }));
});
test('builds endpoints and paths only from valid locators', () => {
  const presentation = pskReporterPresentation({ reports: [
    { senderCallsign: 'K1TX', senderLocator: 'FN42aa', receiverCallsign: 'W0RX', receiverLocator: 'DM79np' },
    { senderCallsign: 'BAD', senderLocator: '', receiverCallsign: 'W0RX', receiverLocator: 'DM79np' },
  ] });
  assert.equal(presentation.reports.length, 2);
  assert.equal(presentation.endpoints.length, 2);
  assert.equal(presentation.paths.length, 1);
  assert.deepEqual(presentation.endpoints.map(endpoint => endpoint.role).sort(), ['RX', 'TX']);
});

