const UPSTREAM = 'https://retrieve.pskreporter.info/query';
const CACHE_MS = 5 * 60_000;
const STALE_MS = 30 * 60_000;
const MAX_BODY_BYTES = 4 * 1024 * 1024;
const MAX_REPORTS = 500;

const cache = new Map();
const inFlight = new Map();

const decodeXml = value => String(value || '')
  .replace(/&quot;/g, '"')
  .replace(/&apos;/g, "'")
  .replace(/&lt;/g, '<')
  .replace(/&gt;/g, '>')
  .replace(/&amp;/g, '&');
const safeCallsign = value => decodeXml(value).toUpperCase().replace(/[^A-Z0-9/-]/g, '').slice(0, 32);
const safeLocator = value => decodeXml(value).toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 10);
const safeMode = value => decodeXml(value).toUpperCase().replace(/[^A-Z0-9 +._/-]/g, '').slice(0, 32);

export function normalizePskReporterQuery(kind, value) {
  const normalizedKind = String(kind || '').toLowerCase();
  const query = String(value || '').trim().toUpperCase();
  if (normalizedKind === 'callsign') {
    if (!/^[A-Z0-9][A-Z0-9/-]{1,30}[A-Z0-9]$/.test(query)) {
      throw new Error('Enter a valid amateur-radio callsign.');
    }
    return { kind: 'callsign', query };
  }
  if (normalizedKind === 'grid') {
    if (!/^[A-R]{2}[0-9]{2}(?:[A-X]{2})?$/.test(query)) {
      throw new Error('Enter a 4- or 6-character Maidenhead grid.');
    }
    // Area retrieval is intentionally the 4-character field. It is broad
    // enough to be useful while avoiding a false implication of street-level
    // station accuracy from self-reported locators.
    return { kind: 'grid', query: query.slice(0, 4) };
  }
  throw new Error('Choose a callsign or QTH/grid query.');
}

export function parsePskReporterXml(xml) {
  const reports = [];
  const tagPattern = /<receptionReport\b([^>]*)\/?\s*>/gi;
  let tag;
  while ((tag = tagPattern.exec(String(xml || ''))) && reports.length < MAX_REPORTS) {
    const attributes = {};
    const attributePattern = /([A-Za-z][\w:-]*)\s*=\s*(?:"([^"]*)"|'([^']*)')/g;
    let attribute;
    while ((attribute = attributePattern.exec(tag[1]))) {
      attributes[attribute[1]] = decodeXml(attribute[2] ?? attribute[3]);
    }
    const frequency = Number(attributes.frequency);
    const flowStartSeconds = Number(attributes.flowStartSeconds);
    const report = {
      receiverCallsign: safeCallsign(attributes.receiverCallsign),
      receiverLocator: safeLocator(attributes.receiverLocator),
      senderCallsign: safeCallsign(attributes.senderCallsign),
      senderLocator: safeLocator(attributes.senderLocator),
      frequency: Number.isFinite(frequency) ? frequency : null,
      mode: safeMode(attributes.mode),
      sNR: Number.isFinite(Number(attributes.sNR)) ? Number(attributes.sNR) : null,
      flowStartSeconds: Number.isFinite(flowStartSeconds) ? flowStartSeconds : null,
    };
    if (!report.receiverCallsign && !report.senderCallsign) continue;
    reports.push(report);
  }
  return reports;
}

async function retrievePskReporter(normalized, fetchImpl = fetch) {
  const url = new URL(UPSTREAM);
  url.searchParams.set('callsign', normalized.query);
  if (normalized.kind === 'grid') url.searchParams.set('modify', 'grid');
  url.searchParams.set('flowStartSeconds', '-21600');
  url.searchParams.set('rptlimit', String(MAX_REPORTS));
  url.searchParams.set('rronly', '1');
  url.searchParams.set('noactive', '1');
  url.searchParams.set('nolocator', '0');
  const response = await fetchImpl(url, {
    signal: AbortSignal.timeout(20_000),
    headers: {
      Accept: 'application/xml,text/xml;q=0.9',
      'Accept-Encoding': 'gzip, br',
      'User-Agent': 'gods-eye-view-ham/0.3 (+https://github.com/kc5cw/gods-eye-view)',
    },
  });
  if (!response.ok) throw new Error(`PSK Reporter returned ${response.status}`);
  const contentLength = Number(response.headers.get('content-length'));
  if (Number.isFinite(contentLength) && contentLength > MAX_BODY_BYTES) throw new Error('PSK Reporter response is too large');
  const xml = await response.text();
  if (Buffer.byteLength(xml) > MAX_BODY_BYTES) throw new Error('PSK Reporter response is too large');
  return {
    query: normalized,
    retrievedAt: new Date().toISOString(),
    windowHours: 6,
    reports: parsePskReporterXml(xml),
    source: 'PSK Reporter',
    sourceUrl: 'https://pskreporter.info/',
    apiDocumentation: 'https://pskreporter.info/pskdev.html',
    notice: 'Reception reports are contributed observations. Callsigns and Maidenhead locators may be missing, delayed, coarse or self-reported; a spot is not proof of identity or a completed contact.',
  };
}

export function pskReporterDataPlugin({ fetchImpl = fetch } = {}) {
  const configure = (server) => {
    server.middlewares.use('/api/ham/psk-reporter', async (req, res) => {
      res.setHeader('Content-Type', 'application/json');
      res.setHeader('Cache-Control', 'private, max-age=300');
      if (req.method !== 'GET') {
        res.writeHead(405);
        res.end(JSON.stringify({ error: 'GET only' }));
        return;
      }
      let normalized;
      try {
        const params = new URL(req.url || '', 'http://localhost').searchParams;
        normalized = normalizePskReporterQuery(params.get('kind'), params.get('query'));
      } catch (error) {
        res.writeHead(400);
        res.end(JSON.stringify({ error: error.message }));
        return;
      }
      const key = `${normalized.kind}:${normalized.query}`;
      const cached = cache.get(key);
      const age = cached ? Date.now() - cached.cachedAt : Infinity;
      if (age <= CACHE_MS) {
        res.setHeader('X-PSK-Reporter-Cache', 'HIT');
        res.end(JSON.stringify({ ...cached.payload, cacheStatus: 'fresh' }));
        return;
      }
      if (!inFlight.has(key)) {
        inFlight.set(key, retrievePskReporter(normalized, fetchImpl)
          .then((payload) => {
            cache.set(key, { cachedAt: Date.now(), payload });
            while (cache.size > 48) cache.delete(cache.keys().next().value);
            return payload;
          })
          .finally(() => inFlight.delete(key)));
      }
      try {
        const payload = await inFlight.get(key);
        res.setHeader('X-PSK-Reporter-Cache', 'MISS');
        res.end(JSON.stringify({ ...payload, cacheStatus: 'fresh' }));
      } catch (error) {
        if (cached && age <= STALE_MS) {
          res.setHeader('X-PSK-Reporter-Cache', 'STALE');
          res.end(JSON.stringify({ ...cached.payload, cacheStatus: 'stale', warning: `Live refresh failed: ${error.message}` }));
          return;
        }
        res.writeHead(503);
        res.end(JSON.stringify({ error: `PSK Reporter is temporarily unavailable. ${error.message}` }));
      }
    });
  };
  return { name: 'psk-reporter-data', configureServer: configure, configurePreviewServer: configure };
}
