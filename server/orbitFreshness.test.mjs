import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, writeFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { spaceDataPlugin } from './spaceData.js';
import { celestrakProxy } from './tleProxy.js';
import { createOrbitHealth } from './orbitHealth.js';

const NOW = Date.parse('2026-08-28T00:00:00Z'), HOUR = 3600_000;
const orbit = epoch => ({ OBJECT_NAME: 'ISS', NORAD_CAT_ID: 25544, EPOCH: new Date(epoch).toISOString(), MEAN_MOTION: 15.49, ECCENTRICITY: .0004, INCLINATION: 51.63, RA_OF_ASC_NODE: 140, ARG_OF_PERICENTER: 100, MEAN_ANOMALY: 230, BSTAR: .0001 });
const tle = 'ISS\n1 25544U 98067A   26240.00000000  .00000000  00000-0  00000-0 0  9999\n2 25544  51.6300 140.0000 0004000 100.0000 230.0000 15.49000000500000';
function request(plugin) {
  let handler;
  plugin.configureServer({ middlewares: { use(_path, fn) { handler = fn; } } });
  return async url => {
    const headers = {}; let status = 200, body;
    await handler({ method: 'GET', url }, {
      setHeader(k, v) { headers[k] = v; },
      writeHead(code, h = {}) { status = code; Object.assign(headers, h); },
      end(text) { body = text; },
    });
    return { status, headers, body, json: () => JSON.parse(body) };
  };
}
async function temporary(t) {
  const dir = await mkdtemp(path.join(tmpdir(), 'gev-orbit-test-'));
  t.after(() => rm(dir, { recursive: true, force: true }));
  return dir;
}
test('OMM uses a two-hour cache, retains previous elements and preserves original age during an outage', async t => {
  const dir = await temporary(t); let now = NOW, calls = 0, fail = false;
  t.mock.method(Date, 'now', () => now);
  t.mock.method(globalThis, 'fetch', async () => { calls++; if (fail) throw new Error('offline'); return { ok: true, text: async () => JSON.stringify([orbit(now - HOUR)]) }; });
  const get = request(spaceDataPlugin({ cacheDir: dir }));
  const first = (await get('/satellites/amateur')).json();
  now += HOUR; const cached = (await get('/satellites/amateur')).json();
  assert.equal(calls, 1); assert.equal(cached.orbitFetchedAt, first.orbitFetchedAt);
  now += HOUR + 1; const fresh = (await get('/satellites/amateur')).json();
  assert.equal(calls, 2); assert.equal(fresh.satellites[0].previousOrbit.EPOCH, first.satellites[0].EPOCH);
  fail = true; now += 3 * HOUR;
  const stale = (await get('/satellites/amateur')).json();
  assert.equal(stale.stale, true); assert.equal(stale.orbitFetchedAt, fresh.orbitFetchedAt);
  await get('/satellites/amateur'); assert.equal(calls, 3, 'failed downloads are backed off');
  now += 15 * 24 * HOUR;
  assert.equal((await get('/satellites/amateur')).status, 502);
});
test('reused TLE cache keeps its download timestamp, not the JSON wrapping time', async t => {
  const dir = await temporary(t); t.mock.method(Date, 'now', () => NOW);
  await writeFile(path.join(dir, 'celestrak-amateur.json'), JSON.stringify({ at: NOW - HOUR, body: tle }));
  t.mock.method(globalThis, 'fetch', async () => { throw new Error('should not download twice'); });
  const data = (await request(spaceDataPlugin({ cacheDir: dir }))('/satellites/amateur')).json();
  assert.equal(data.fetchedAt, NOW - HOUR); assert.equal(data.orbitFetchedAt, NOW - HOUR);
});
test('TLE fallback exports true age and backs off persistent 403s across server instances', async t => {
  const dir = await temporary(t); t.mock.method(Date, 'now', () => NOW);
  await writeFile(path.join(dir, 'celestrak-stations.json'), JSON.stringify({ at: NOW - 3 * HOUR, body: tle }));
  let calls = 0;
  t.mock.method(globalThis, 'fetch', async () => { calls++; return { ok: false, status: 403 }; });
  const get = request(celestrakProxy({ cacheDir: dir }));
  const stale = await get('/stations');
  assert.equal(stale.status, 200); assert.equal(stale.headers['x-tle-cache'], 'STALE-ERROR');
  assert.equal(Number(stale.headers['x-orbit-fetched-at']), NOW - 3 * HOUR);
  assert.equal(stale.headers['x-orbit-refresh-blocked'], 'true');
  await get('/stations'); await request(celestrakProxy({ cacheDir: dir }))('/stations');
  assert.equal(calls, 1);
});
test('connectivity HEAD is coalesced and cached; WAN failure differs from data download age', async () => {
  let now = NOW, calls = 0;
  const health = createOrbitHealth({ now: () => now, fetcher: async (url, args) => {
    calls++; assert.equal(url, 'https://celestrak.org/'); assert.equal(args.method, 'HEAD');
    if (calls > 1) throw new Error('offline'); return { ok: true };
  } });
  assert.equal((await health()).reachable, true); await health(); assert.equal(calls, 1);
  now += 5 * 60_000; assert.equal((await health()).reachable, false);
  await health(); assert.equal(calls, 2);
});
