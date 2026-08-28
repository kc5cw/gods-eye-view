// Read-only-source integration check. No audio recording, transmission or LLM change.
import assert from 'node:assert/strict';
import http from 'node:http';
import { writeFile } from 'node:fs/promises';
import { spaceDataPlugin } from '../server/spaceData.js';
import { predictHamPasses } from '../src/space/hamPassMath.js';

let handle;
spaceDataPlugin().configureServer({ middlewares: { use: (_path, callback) => { handle = callback; } } });
const server = http.createServer((req, res) => { req.url = req.url.replace(/^\/api\/space/, ''); handle(req, res); });
await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
try {
  const response = await fetch(`http://127.0.0.1:${server.address().port}/api/space/ham/catalog`);
  const catalog = await response.json(); assert.equal(response.status, 200, JSON.stringify(catalog));
  assert.ok(catalog.satellites.length > 0);
  const so50 = catalog.satellites.find(s => s.noradId === '27607');
  assert.equal(so50?.name, 'SO-50');
  assert.ok(so50.radios.some(r => r.uplinkLow === 145850000 && r.downlinkLow === 436795000));
  const station = { latitude: 39.7392, longitude: -104.9903, heightM: 1600, label: 'Public Denver test station (not the user’s address)' };
  const start = performance.now(), plan = predictHamPasses(catalog, station, { mode: 'fm', days: 7 });
  assert.equal(plan.passes.length, 10);
  assert.ok(plan.passes.every(p => p.radios.every(r => r.category === 'fm')));
  const ms = performance.now() - start;
  await writeFile('.gev-cache/ham-qa-plan.json', JSON.stringify({ catalog, plan }));
  console.log(JSON.stringify({ ok: true, candidates: catalog.satellites.map(s => ({ name: s.name, id: s.noradId, radios: s.radios.length, reports: s.reports.length })), elapsedMs: Math.round(ms),
    sources: catalog.sources, warnings: catalog.warnings, firstPass: plan.passes[0], nextTen: plan.passes.map(p => ({ satellite: p.name, aos: new Date(p.aos.at).toISOString(), maxEl: p.peak.elevation, duration: p.durationSeconds })) }, null, 2));
} finally { server.close(); }
