import { readFile, writeFile, mkdir, rename } from 'node:fs/promises';
import path from 'node:path';
import { createHash } from 'node:crypto';
import polygonClipping from 'polygon-clipping';

export const normalizePlace = text => String(text || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
const aliases = { usa: 'united states of america', us: 'united states of america', 'united states': 'united states of america', uk: 'united kingdom', britain: 'united kingdom', 'south korea': 'south korea', 'czech republic': 'czechia' };
const normalized = text => aliases[normalizePlace(text)] || normalizePlace(text);
const names = (p, state) => (state ? [p.name, p.name_en, p.gn_name, p.iso_3166_2, ...(p.name_alt || '').split('|')] : [p.NAME, p.NAME_EN, p.NAME_LONG, p.GEOUNIT, p.FORMAL_EN, p.ISO_A3, p.ISO_A2]).filter(Boolean).map(normalized);
const polygonCoordinates = f => f.geometry.type === 'Polygon' ? [f.geometry.coordinates] : f.geometry.coordinates;
export function mergeFeatures(features) {
  if (!features.length) throw new Error('No polygon boundary available');
  const coordinates = features.length === 1 ? polygonCoordinates(features[0]) : polygonClipping.union(...features.map(polygonCoordinates));
  return { type: 'MultiPolygon', coordinates };
}

export function lookupBoundary(query, kind, countries, states, regions = []) {
  const wanted = normalized(String(query).replace(/^(?:the\s+)?(?:state|country|territory|continent|province)\s+of\s+/i, ''));
  const pieces = wanted.split(' ').length;
  const matches = [];
  if (['auto', 'continent'].includes(kind) && wanted === 'oceania') matches.push({ label: 'Oceania', kind: 'continent', features: countries.filter(f => f.properties.CONTINENT === 'Oceania') });
  if (['auto', 'continent', 'area'].includes(kind)) {
    const found = regions.filter(f => names(f.properties, false).includes(wanted) && (kind !== 'continent' || /continent/i.test(f.properties.FEATURECLA || '')));
    if (found.length) matches.push({ label: found[0].properties.NAME, kind: /continent/i.test(found[0].properties.FEATURECLA || found[0].properties.featurecla || '') ? 'continent' : 'area', features: found });
  }
  if (['auto', 'country', 'territory'].includes(kind)) {
    // Admin groups retain overseas map units; territory queries use their own name.
    const groups = new Map();
    for (const f of countries) {
      const p = f.properties;
      if (normalized(p.ADMIN) === wanted && kind !== 'territory') {
        const key = p.ADMIN;
        if (!groups.has(key)) groups.set(key, []);
        groups.get(key).push(f);
      }
    }
    if (groups.size) for (const [label, features] of groups) matches.push({ label, kind: 'country', features });
    else for (const f of countries) if (names(f.properties, false).includes(wanted)) matches.push({ label: f.properties.NAME_LONG || f.properties.NAME, kind: kind === 'country' ? 'country' : 'territory', features: [f] });
  }
  if (['auto', 'state', 'territory'].includes(kind)) {
    for (const f of states) {
      const p = f.properties;
      if (kind === 'territory' && !/territor/i.test(p.type_en || p.type || '')) continue;
      const variants = names(p, true);
      const qualified = variants.some(n => [normalized(`${n} ${p.admin}`), normalized(`${n} ${p.iso_a2}`), normalized(`${n} ${p.adm0_a3}`)].includes(wanted));
      if (variants.includes(wanted) || (pieces > 1 && qualified)) matches.push({ label: `${p.name}, ${p.admin}`, kind: kind === 'territory' ? 'territory' : 'state', features: [f] });
    }
  }
  // Australia is both country and continent. An explicit kind resolves this.
  if (matches.length > 1) return { matched: false, ambiguous: true, choices: matches.map(m => `${m.label} (${m.kind})`), error: 'More than one boundary matches. Specify the kind and country/state.' };
  if (!matches.length) return { matched: false };
  const match = matches[0];
  return { matched: true, label: match.label, kind: match.kind, geometry: mergeFeatures(match.features), source: 'Natural Earth', sourceUrl: 'https://www.naturalearthdata.com/about/terms-of-use/', notice: 'Generalized cartographic boundary, not a survey or legal boundary. Disputed borders and geographic conventions follow Natural Earth.' };
}

export function geographyDataPlugin({ directory = path.join(process.cwd(), '.gev-data') } = {}) {
  let loaded;
  const lookups = new Map(); let nextLookup = 0;
  const datasets = () => loaded ||= Promise.all(['map-units', 'states', 'regions'].map(async name => JSON.parse(await readFile(path.join(directory, `${name}.geojson`), 'utf8')).features)).catch(error => { loaded = null; throw error; });
  function configure(server) {
    server.middlewares.use('/api/geography/place', async (req, res) => {
      res.setHeader('Content-Type', 'application/json');
      if (req.method !== 'GET') { res.writeHead(405); res.end('{}'); return; }
      const name = new URL(req.url, 'http://localhost').searchParams.get('name')?.trim();
      if (!name || name.length > 180) { res.writeHead(400); res.end(JSON.stringify({ error: 'Invalid place name' })); return; }
      const key = normalizePlace(name), digest = createHash('sha256').update(key).digest('hex');
      const file = path.join(directory, 'place-cache', `${digest}.json`);
      try {
        let cached;
        try { cached = JSON.parse(await readFile(file, 'utf8')); } catch { /* first lookup */ }
        if (cached?.at && Date.now() - cached.at < 7 * 86400_000) { res.end(JSON.stringify(cached.data)); return; }
        if (!lookups.has(key)) {
          if (Date.now() < nextLookup || lookups.size >= 2) { res.writeHead(429); res.end(JSON.stringify({ error: 'Place lookup busy; try again in a few seconds.' })); return; }
          nextLookup = Date.now() + 1500;
          lookups.set(key, (async () => {
            // Fixed public provider; user-triggered only, bounded, cached, no autocomplete.
            const url = new URL('https://photon.komoot.io/api/');
            url.search = new URLSearchParams({ q: name, limit: '8', lang: 'en' });
            const upstream = await fetch(url, { signal: AbortSignal.timeout(20_000), headers: { 'User-Agent': 'gods-eye-view/boundary-lookup (+https://github.com/bilawalsidhu/gods-eye-view)' } });
            if (!upstream.ok) throw new Error('OpenStreetMap place lookup is unavailable');
            const text = await upstream.text(); if (text.length > 2_000_000) throw new Error('Place result too large');
            const data = JSON.parse(text); if (!Array.isArray(data.features)) throw new Error('Invalid place lookup response');
            await mkdir(path.dirname(file), { recursive: true });
            await writeFile(file + '.tmp', JSON.stringify({ at: Date.now(), data })); await rename(file + '.tmp', file);
            return data;
          })().finally(() => lookups.delete(key)));
        }
        res.end(JSON.stringify(await lookups.get(key)));
      } catch (error) { res.writeHead(503); res.end(JSON.stringify({ error: error.message })); }
    });
    server.middlewares.use('/api/geography/boundary', async (req, res) => {
      res.setHeader('Content-Type', 'application/json');
      if (req.method !== 'GET') { res.writeHead(405); res.end(JSON.stringify({ error: 'GET only' })); return; }
      try {
        const params = new URL(req.url, 'http://localhost').searchParams;
        const query = (params.get('name') || '').trim(), kind = params.get('kind') || 'auto';
        if (!query || query.length > 180 || !['auto', 'continent', 'country', 'state', 'territory', 'city', 'park', 'area'].includes(kind)) { res.writeHead(400); res.end(JSON.stringify({ error: 'Invalid boundary name or kind' })); return; }
        res.end(JSON.stringify(lookupBoundary(query, kind, ...await datasets())));
      } catch (error) { res.writeHead(503); res.end(JSON.stringify({ error: 'Boundary dataset unavailable. ' + error.message })); }
    });
  }
  return { name: 'geography-boundaries', configureServer: configure, configurePreviewServer: configure };
}
