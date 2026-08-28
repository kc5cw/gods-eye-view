import test from 'node:test';
import assert from 'node:assert/strict';
import { hamSpeechText } from '../space/hamSpeech.js';
import { GevRealtimeController } from './gevRealtime.js';

const result = { ok: true, action: 'plan_ham_passes', count: 10, spokenSummary: 'The next predicted pass is SO-50 at 8 AM Mountain Daylight Time. Verify operation.' };
function controller() {
  const c = new GevRealtimeController({ ui: { detail: {}, transcript: {} }, runner: async () => ({ ok: true }) });
  c.voiceBackend = 'local'; c.dc = { readyState: 'open', send: () => assert.fail('No generated response may be requested') };
  c.setStatus = () => {}; c.setVoiceSpeaker = () => {}; c.reportError = (_label, error) => { throw error; };
  return c;
}
test('ham speech reads exactly calculated text, never generatively fills missing passes', async () => {
  assert.equal(hamSpeechText(result), result.spokenSummary);
  const c = controller(); let requested, played;
  c.requestLocalSpeech = async text => { requested = text; assert.equal(c.localVoiceBusy(), true); return new Uint8Array([0, 0, 1, 0]); };
  c.queueLocalPcm16Audio = text => { played = text; };
  await c.speakHamResult(result);
  assert.equal(requested, result.spokenSummary); assert.ok(played); assert.equal(c.localHamSpeechAbort, null);
});
test('stopping/superseding a pending ham announcement prevents stale playback', async () => {
  const c = controller(); let complete;
  c.requestLocalSpeech = () => new Promise(resolve => { complete = resolve; });
  c.queueLocalPcm16Audio = () => assert.fail('Cancelled audio must not play');
  const work = c.speakHamResult(result); c.cancelHamSpeech(); complete(new Uint8Array([0, 0])); await work;
});
test('radio speech uses returned TX/RX numbers and tones, with no model-generated frequencies', () => {
  const text = hamSpeechText({ ok: true, action: 'get_ham_pass_details', count: 1, passes: [{ index: 2, satellite: 'SO-50', radios: [{ uplinkMHz: [145.85, 145.85], downlinkMHz: [436.795, 436.795], uplinkMode: 'FM', downlinkMode: 'FM' }], operatingNote: '67 Hz CTCSS uplink.' }] });
  assert.match(text, /transmitter on 145.85/); assert.match(text, /receiver on 436.795/); assert.match(text, /67 Hz/);
  assert.match(hamSpeechText({ ok: false, error: 'Choose a station.' }), /Choose a station/);
  assert.match(hamSpeechText({ ok: true, count: 0 }), /No qualifying passes/);
});
