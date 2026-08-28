// Read-only public-source smoke test. Uses the same persistent cache as the app.
import { spaceDataPlugin } from '../server/spaceData.js';
const plugin = spaceDataPlugin({ cacheDir: process.env.GEV_QA_CACHE_DIR || '.gev-cache' });
let handler;
plugin.configureServer({ middlewares: { use: (_path, fn) => { handler = fn; } } });
for (const url of ['/spacex', '/webb/ephemeris', '/webb/latest-image']) {
  let status = 200;
  await handler({ url, method: 'GET' }, { setHeader() {}, writeHead(code) { status = code; }, end(body) {
    const data = JSON.parse(body);
    const { satellites, samples, science, ...summary } = data;
    console.log(JSON.stringify({ url, status, ...summary, sampleCount: samples?.length,
      customerExamples: satellites?.filter(s => !/STARLINK/.test(s.OBJECT_NAME)).slice(0, 5).map(s => ({ name: s.OBJECT_NAME, launch: s.launch })),
      sciencePreview: science?.slice(0, 180) }));
    if (status !== 200) process.exitCode = 1;
  } });
}
