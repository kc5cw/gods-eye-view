/** Exercise the real local STT/LLM/TTS stream without opening a microphone.
 * Run on the app VM: node scripts/qa-local-voice.mjs
 * Map rendering is stubbed explicitly; unit/UI tests cover that boundary.
 */
import https from 'node:https';
import assert from 'node:assert/strict';
import WebSocket from 'ws';
import { GevRealtimeController } from '../src/voice/gevRealtime.js';
import { normalizeHamArgs } from '../src/space/hamToolArgs.js';
import { predictHamPasses } from '../src/space/hamPassMath.js';
import { passSummary } from '../src/space/hamPassPlanner.js';

const origin = 'https://127.0.0.1:4173';
// Only this loopback diagnostic bypasses hostname verification, not the app.
function request(path, body) {
  return new Promise((resolve, reject) => {
    const req = https.request(origin + path, {
      rejectUnauthorized: false, method: body ? 'POST' : 'GET',
      headers: body ? { 'Content-Type': 'application/json' } : {},
    }, res => {
      const chunks = [];
      res.on('data', chunk => chunks.push(chunk));
      res.on('end', () => res.statusCode === 200
        ? resolve(Buffer.concat(chunks)) : reject(new Error(`HTTP ${res.statusCode}`)));
    });
    req.on('error', reject);
    req.end(body ? JSON.stringify(body) : undefined);
  });
}
const descriptor = JSON.parse(await request('/api/realtime/token' + (process.argv[3] ? `?localModel=${encodeURIComponent(process.argv[3])}` : '')));
assert.equal(descriptor.backend, 'local');
assert.equal(descriptor.session.turn_detection.create_response, false);
const scenarios = {
  passeslive: { phrase: 'Show the next ten SO-50 satellite passes over Denver, Colorado.', tool: 'plan_ham_passes', args: { satellite: 'SO-50', address: 'Denver, Colorado' }, transcript: /50|fifty/i, reply: /50|fifty|pass/i },
  passes: { phrase: 'Show the next ten FM ham radio satellite passes for the area I outlined.', tool: 'plan_ham_passes', args: { outline: 'latest', mode: 'fm' },
    result: { count: 10, observer: { kind: 'outline', label: 'Test outlined-area representative station' }, timezone: 'America/Denver', predictedNotGuaranteed: true,
      spokenSummary: 'For the outline’s representative station point, SO-50 has a predicted usable pass starting August 28 at 8 AM Mountain Daylight Time, from 240 degrees true azimuth. Maximum elevation is 42 degrees, with about 8 useful minutes. The pass list and radio setup are in Space. Verify the current operating mode before transmitting.',
      passes: [{ index: 1, satellite: 'SO-50', start: { utc: '2026-08-28T14:00:00Z', local: '8/28/2026, 8:00:00 AM', azimuthTrue: 240 }, peak: { elevation: 42 }, usefulMinutes: 8, operatingNote: '67 Hz CTCSS. Verify operation before transmitting.' }] },
    transcript: /passes/i, reply: /50|fifty|pass/i },
  passradio: { phrase: 'What uplink and downlink frequencies do I use for pass number two?', tool: 'get_ham_pass_details', args: { passIndex: 2 },
    result: { count: 1, passes: [{ index: 2, satellite: 'SO-50', radios: [{ uplinkMHz: [145.85, 145.85], downlinkMHz: [436.795, 436.795], uplinkMode: 'FM', downlinkMode: 'FM' }], operatingNote: '67 Hz CTCSS uplink.' }] }, transcript: /frequencies|frequency/i, reply: /145|one hundred|uplink|transmit/i },
  colorado: { phrase: 'Draw a border around the state of Colorado.', tool: 'outline_geographic_area', args: { name: 'Colorado', kind: 'state' }, result: { label: 'Colorado, United States of America', kind: 'state', rings: 1, source: 'Natural Earth' }, transcript: /colorado/i, reply: /colorado|boundary|border/i },
  ham: { phrase: 'Show the ground track and radio footprint for SO-50.', tool: 'show_satellite_coverage', args: { satellite: 'SO-50' }, result: { count: 1, minimumElevation: 10 }, transcript: /50|fifty/i, reply: /ground track|footprint/i },
  iridium: { phrase: 'Show me all of the Iridium satellites.', tool: 'show_satellite_constellation', args: { constellation: 'iridium' }, result: { constellation: 'iridium', count: 80, complete: true }, transcript: /iridium/i, reply: /showing.*80.*iridium/i },
  spacex: { phrase: 'Filter the satellites to ones launched by SpaceX.', tool: 'filter_satellites_by_launch_provider', args: { provider: 'spacex' }, result: { provider: 'spacex', count: 12256, complete: false }, transcript: /space\s*x/i, reply: /space\s*x/i },
  webb: { phrase: 'Track the James Webb Space Telescope.', tool: 'track_james_webb', args: {}, result: { distanceKm: 1320000, predicted: true }, transcript: /webb|web/i, reply: /tracking.*james\s+webb/i },
  image: { phrase: 'Show me the latest James Webb image and tell me about its science.', tool: 'show_latest_webb_image', args: {}, result: { title: 'Striking star clusters and irregular clumps', releaseDate: '27 August 2026', source: 'ESA/Webb', science: 'Arp 263 is an irregular galaxy about 25 million light-years away in Leo. The infrared image reveals star-forming regions.', stale: false }, transcript: /image/i, reply: /arp|clusters|galaxy/i },
};
const scenario = scenarios[process.argv[2] || 'iridium'];
assert.ok(scenario, 'Choose iridium, spacex, webb, or image');
if (process.argv[2] === 'passeslive') {
  const catalog = JSON.parse(await request('/api/space/ham/catalog'));
  const plan = predictHamPasses(catalog, { latitude: 39.7392, longitude: -104.9903, heightM: 1600, label: 'Public Denver QA station', kind: 'coordinates' }, { satellite: 'SO-50' });
  assert.equal(plan.passes.length, 10);
  scenario.result = passSummary(plan);
  console.log(JSON.stringify({ stage: 'live-pass-data', satellite: plan.passes[0].name, count: plan.passes.length, resultBytes: JSON.stringify(scenario.result).length }));
}
const phrase = scenario.phrase;
const pcm = await request('/api/local-voice/audio/speech', {
  model: descriptor.session.speech_model, voice: descriptor.session.voice,
  input: phrase, response_format: 'pcm',
});
const socket = new WebSocket(`wss://127.0.0.1:4173${descriptor.websocketPath}?model=${encodeURIComponent(descriptor.model)}`, { rejectUnauthorized: false });
const calls = [];
let audioBytes = 0;
let transcript = '';
let reply = '';
let startedAt = Date.now();
let firstAudioMs = null;
let done;
let fail;
const finished = new Promise((resolve, reject) => { done = resolve; fail = reject; });
const timeout = setTimeout(() => fail(new Error('Timed out waiting for spoken command confirmation')), Math.max(30_000, Math.min(600_000, Number(process.env.QA_VOICE_TIMEOUT_MS) || 180_000)));
const controller = new GevRealtimeController({
  ui: { detail: {}, transcript: {} },
  runner: async (name, args) => {
    if (['plan_ham_passes', 'get_ham_pass_details'].includes(name)) args = normalizeHamArgs(args);
    calls.push({ name, args });
    try {
      assert.equal(name, scenario.tool);
      for (const [key, value] of Object.entries(scenario.args)) assert.equal(args[key], value);
    } catch (error) { fail(error); throw error; }
    return { ok: true, action: name, ...scenario.result };
  },
});
controller.voiceBackend = 'local';
controller.localSpeechSettings = { model: descriptor.session.speech_model, voice: descriptor.session.voice };
const isHamSpeechTest = ['passes', 'passeslive', 'passradio'].includes(process.argv[2]);
controller.requestLocalSpeech = async text => {
  reply = text;
  return new Uint8Array(await request('/api/local-voice/audio/speech', { ...controller.localSpeechSettings, input: text, response_format: 'pcm' }));
};
controller.dc = { readyState: 'open', send: data => socket.send(data) };
controller.debugLog = () => {};
controller.setVoiceSpeaker = () => {};
controller.pauseRadioForVoice = () => {};
controller.setStatus = (status) => { controller.status = status; };
controller.recordUsage = () => {};
controller.reportError = (label, error) => fail(new Error(`${label}: ${JSON.stringify(error)}`));
controller.queueLocalPcm16Audio = (audio) => {
  audioBytes += Buffer.from(audio, 'base64').length;
  firstAudioMs ??= Date.now() - startedAt;
  if (isHamSpeechTest && calls.length) done();
};
const send = payload => socket.send(JSON.stringify(payload));
let configured = false;
socket.on('open', () => send({ type: 'session.update', session: descriptor.session }));
socket.on('error', fail);
socket.on('message', async raw => {
  try {
    const event = JSON.parse(raw);
    if (event.type === 'session.updated' && !configured) {
      assert.equal(event.session.turn_detection.create_response, false, 'server must accept guarded turns');
      console.log(JSON.stringify({ stage: 'configured', turnDetection: event.session.turn_detection }));
      configured = true;
      startedAt = Date.now();
      // Stream synthesized words, then muted frames as the browser does on
      // Space release. No microphone recording or physical device is used.
      const frames = Buffer.concat([pcm, Buffer.alloc(24000 * 2 * 4)]);
      for (let offset = 0; offset < frames.length; offset += 4096) {
        send({ type: 'input_audio_buffer.append', audio: frames.subarray(offset, offset + 4096).toString('base64') });
        await new Promise(resolve => setTimeout(resolve, 85));
      }
    }
    if (event.type === 'conversation.item.input_audio_transcription.completed') {
      transcript = event.transcript;
      console.log(JSON.stringify({ stage: 'transcribed', transcript }));
    }
    if (event.type === 'response.audio_transcript.done') reply = event.transcript || reply;
    if (event.type === 'response.function_call_arguments.done') console.log(JSON.stringify({ stage: 'tool', name: event.name, arguments: event.arguments }));
    await controller.handleRealtimeEvent({ data: raw.toString() });
    if (event.type === 'response.done') {
      console.log(JSON.stringify({ stage: 'response.done', status: event.response?.status, audioBytes }));
      if (audioBytes > 0 && calls.length > 0) done();
    }
  } catch (error) { fail(error); }
});
try {
  await finished;
  assert.match(transcript, scenario.transcript);
  assert.equal(calls.length, 1);
  assert.ok(audioBytes > 0);
  assert.ok(reply.length > 0);
  assert.match(reply, scenario.reply, 'confirmation must use the verified map result, not general knowledge');
  if (process.argv[2] === 'passeslive') assert.equal(reply, scenario.result.spokenSummary, 'read calculated speech exactly; no invented extra passes');
  console.log(JSON.stringify({ ok: true, mapOutputStub: true, transcript, calls, reply, audioBytes, firstAudioMs, totalMs: Date.now() - startedAt }));
} finally {
  clearTimeout(timeout);
  socket.close();
}
