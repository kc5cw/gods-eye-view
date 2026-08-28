import { readFile, writeFile, mkdir, rename } from 'node:fs/promises';
import path from 'node:path';
import { contactRadios, parseAmsatStatus, joinHamCatalog } from './hamRadioData.js';
import { HAM_SOURCES } from '../src/space/hamCatalog.js';
import { elementEpoch, ORBIT_MAX_MS, ORBIT_REFRESH_MS } from '../src/space/orbitalFreshness.js';
import { createOrbitHealth } from './orbitHealth.js';

export const SPACE_SOURCES = Object.freeze({
  launches: 'https://planet4589.org/space/gcat/tsv/derived/launchlog.tsv',
  orbits: 'https://celestrak.org/NORAD/elements/gp.php?GROUP=active&FORMAT=json',
  webb: 'https://ssd.jpl.nasa.gov/api/horizons.api',
  images: 'https://esawebb.org/images/',
});
const HOUR = 3600_000;

// Exact COSPAR payload join: launch provider is not satellite owner or name.
export function spaceXLaunches(tsv) {
  const rows = tsv.trim().split(/\r?\n/);
  const keys = rows.shift().replace(/^#/, '').split('\t').map(s => s.trim());
  if (!['Piece', 'Type', 'Agency', 'LV_Type'].every(k => keys.includes(k))) throw new Error('GCAT columns changed');
  const result = new Map();
  for (const row of rows) {
    if (row.startsWith('#')) continue;
    const cells = row.split('\t').map(s => s.trim());
    const get = key => cells[keys.indexOf(key)];
    if (get('Agency') !== 'SPX' || !/^P(?:\s|$)/.test(get('Type') || '') || !/^\d{4}-\d{3}[A-Z]+$/.test(get('Piece') || '')) continue;
    result.set(get('Piece'), { provider: 'SpaceX', vehicle: get('LV_Type'), launch: get('Launch_Tag'), owner: get('SatOwner') });
  }
  if (!result.size) throw new Error('No SpaceX payload launch records available');
  return result;
}

export function legacyTleEntries(text) {
  const lines = text.trim().split(/\r?\n/);
  const entries = [];
  for (let i = 0; i < lines.length - 1; i++) {
    if (!lines[i].startsWith('1 ') || !lines[i + 1].startsWith('2 ')) continue;
    const line1 = lines[i], line2 = lines[++i];
    const launch = line1.slice(9, 17).trim();
    if (!/^\d{5}[A-Z]+$/.test(launch)) continue;
    const yy = Number(launch.slice(0, 2));
    entries.push({ OBJECT_NAME: lines[i - 2]?.replace(/^0 /, '').trim(), NORAD_CAT_ID: Number(line1.slice(2, 7)),
      OBJECT_ID: `${yy < 57 ? 2000 + yy : 1900 + yy}-${launch.slice(2)}`, line1, line2 });
  }
  return entries;
}

export function joinSpaceX(orbits, launches) {
  const seen = new Set();
  return orbits.flatMap(orbit => {
    const launch = launches.get(orbit.OBJECT_ID);
    const id = Number(orbit.NORAD_CAT_ID);
    if (!launch || !Number.isSafeInteger(id) || id <= 0 || seen.has(id)) return [];
    seen.add(id);
    return [{ ...orbit, launch }];
  });
}

export function parseWebbVectors(result) {
  if (!/Target body name:\s*(?:James Webb|JWST)/i.test(result) || !/Center body name:\s*Earth/i.test(result)
      || !/Reference frame\s*:\s*ICRF/i.test(result)) throw new Error('Unexpected Horizons target or reference frame');
  const section = result.split('$$SOE')[1]?.split('$$EOE')[0];
  if (!section) throw new Error('Horizons returned no ephemeris');
  const samples = section.trim().split('\n').map(line => {
    const fields = line.split(',').map(s => s.trim());
    const at = Math.round((Number(fields[0]) - 2440587.5) * 86400_000);
    const positionKm = fields.slice(2, 5).map(Number);
    if (!Number.isFinite(at) || positionKm.length !== 3 || !positionKm.every(Number.isFinite)) throw new Error('Invalid Horizons vector');
    return { at, positionKm };
  });
  if (samples.length < 2 || samples.some((s, i) => i && s.at <= samples[i - 1].at)) throw new Error('Invalid ephemeris time range');
  return samples;
}

export function plainText(html = '') {
  const entities = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', deg: '°', micro: 'μ', ndash: '–', mdash: '—', rsquo: '’', lsquo: '‘', ldquo: '“', rdquo: '”' };
  return html.replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi, '').replace(/<[^>]*>/g, ' ')
    .replace(/&deg(?=\s)/g, '°').replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (all, key) => {
      if (key[0] !== '#') return entities[key] ?? all;
      const n = key[1].toLowerCase() === 'x' ? parseInt(key.slice(2), 16) : Number(key.slice(1));
      return n > 0 && n <= 0x10ffff ? String.fromCodePoint(n) : '';
    }).replace(/\s+/g, ' ').trim();
}

export function parseWebbImage(html, id) {
  if (!/^[a-z0-9]+$/.test(id)) throw new Error('Invalid image id');
  const title = plainText(html.match(/<h1\b[^>]*>([\s\S]*?)<\/h1>/i)?.[1]);
  const fields = {};
  for (const [, row] of html.matchAll(/<tr\b[^>]*>([\s\S]*?)<\/tr>/gi)) {
    const cells = [...row.matchAll(/<(?:th|td)\b[^>]*>([\s\S]*?)<\/(?:th|td)>/gi)].map(m => plainText(m[1]));
    if (cells.length === 2) fields[cells[0].replace(/:$/, '').trim()] = cells[1];
  }
  // Never confuse an upload, artist's concept, or video with an observation release.
  if (fields.Type !== 'Observation') return null;
  const releasedAt = Date.parse(fields['Release date'] + ' UTC');
  const imageUrl = html.match(/property="og:image:secure_url"\s+content="([^"]+)"/i)?.[1];
  const credit = plainText(html.match(/<div class="credit">([\s\S]*?)<\/div>/i)?.[1]);
  const body = html.split(/<h1\b[^>]*>/i)[1]?.split(/<div class="credit">/i)[0] || '';
  const paragraphs = [...body.matchAll(/<p\b[^>]*>([\s\S]*?)<\/p>/gi)].map(m => plainText(m[1])).filter(p => p && !/^\[\s*Image Description:/.test(p));
  if (!title || !Number.isFinite(releasedAt) || !credit || !/^https:\/\/cdn\.esawebb\.org\/archives\/images\/screen\/[a-z0-9_-]+\.jpg$/.test(imageUrl || '') || !paragraphs.length) throw new Error('Webb release metadata is incomplete');
  return { id, title, releasedAt: new Date(releasedAt).toISOString(), releaseDate: fields['Release date'], imageUrl,
    sourceUrl: `https://esawebb.org/images/${id}/`, credit, science: paragraphs.join('\n\n'),
    details: Object.fromEntries(Object.entries(fields).filter(([key]) => ['Distance', 'Constellation', 'Category', 'Position (RA)', 'Position (Dec)', 'Field of view'].includes(key))),
    source: 'ESA/Webb public observation-image archive', scope: 'Latest dated observation release in the official ESA/Webb archive (not raw science exposures or artist illustrations)' };
}

export function newestWebbImage(images, now = Date.now()) {
  return images.filter(i => i && Date.parse(i.releasedAt) <= now).sort((a, b) => Date.parse(b.releasedAt) - Date.parse(a.releasedAt))[0] || null;
}

export function spaceDataPlugin({ cacheDir = path.join(process.cwd(), '.gev-cache') } = {}) {
  const orbitHealth = createOrbitHealth();
  const flights = new Map(), memory = new Map(), retries = new Map();
  const disk = key => path.join(cacheDir, `space-${key}.json`);
  const read = async file => { try { return JSON.parse(await readFile(file, 'utf8')); } catch { return null; } };
  async function cached(key, ttl, maxAge, loader) {
    let entry = memory.get(key) || await read(disk(key));
    const orbital = key.startsWith('orbits-');
    const response = (item, stale, retry) => ({
      ...item.value, fetchedAt: item.at, stale,
      ...(orbital ? { upstreamAttemptAt: retry?.at || item.at, nextRefreshAt: retry?.blocked ? null : retry?.retryAt || item.at + ttl, refreshBlocked: !!retry?.blocked } : {}),
      ...(stale ? { warning: retry?.blocked ? 'CelesTrak rejected the request; automatic retries paused pending operator review.' : 'Source refresh unavailable; cached data shown' } : {}),
    });
    const retry = retries.get(key) || (orbital ? await read(disk(key + '-retry')) : null);
    if (entry?.at && Date.now() - entry.at < ttl) return response(entry, false);
    if (retry?.blocked || Date.now() < (retry?.retryAt || 0)) {
      if (entry?.at && Date.now() - entry.at < maxAge) return response(entry, true, retry);
      throw new Error('Source temporarily unavailable; retry later');
    }
    if (!flights.has(key)) flights.set(key, (async () => {
      try {
        const value = await loader(entry?.value);
        // Reusing a recent TLE download must NOT make its age start over.
        const fresh = { at: orbital ? value.orbitFetchedAt : Date.now(), value };
        memory.set(key, fresh);
        retries.delete(key);
        await mkdir(cacheDir, { recursive: true });
        await writeFile(disk(key) + '.tmp', JSON.stringify(fresh));
        await rename(disk(key) + '.tmp', disk(key));
        if (orbital) await writeFile(disk(key + '-retry'), JSON.stringify({ at: fresh.at, retryAt: 0, blocked: false }));
        return response(fresh, false);
      } catch (error) {
        const retry = { at: Date.now(), retryAt: Date.now() + (key === 'spacex' || orbital ? 2 * HOUR : 5 * 60_000), blocked: orbital && [403, 404].includes(error.status) };
        retries.set(key, retry);
        if (orbital) {
          await mkdir(cacheDir, { recursive: true });
          await writeFile(disk(key + '-retry'), JSON.stringify(retry));
        }
        if (entry?.at && Date.now() - entry.at < maxAge) return response(entry, true, retry);
        throw error;
      } finally { flights.delete(key); }
    })());
    return flights.get(key);
  }
  async function fetchText(url) {
    const res = await fetch(url, { signal: AbortSignal.timeout(30_000), headers: { 'User-Agent': 'gods-eye-view/space-explorer (+https://github.com/bilawalsidhu/gods-eye-view)' } });
    if (!res.ok) throw Object.assign(new Error(`Public source HTTP ${res.status}`), { status: res.status });
    const text = await res.text();
    if (text.length > 25_000_000) throw new Error('Public response too large');
    return text;
  }
  async function orbitalCatalog(group) {
    return cached(`orbits-${group}`, ORBIT_REFRESH_MS, ORBIT_MAX_MS, async previous => {
    const legacy = await read(path.join(cacheDir, `celestrak-${group}.json`));
    let satellites, format = 'OMM JSON', orbitFetchedAt = Date.now();
    // Respect CelesTrak's one-download-per-update policy even across the old TLE proxy.
    if (legacy?.body && Date.now() - legacy.at < 2 * HOUR) {
      satellites = legacyTleEntries(legacy.body); format = 'legacy TLE'; orbitFetchedAt = legacy.at;
    } else {
      satellites = JSON.parse(await fetchText(`https://celestrak.org/NORAD/elements/gp.php?GROUP=${group}&FORMAT=json`));
    }
    if (!Array.isArray(satellites) || !satellites.length) throw new Error('No orbital catalog available');
    const prior = new Map((previous?.satellites || []).map(e => [String(e.NORAD_CAT_ID), e]));
    satellites = satellites.filter(e => Number.isFinite(elementEpoch(e))).map(e => {
      const old = prior.get(String(e.NORAD_CAT_ID));
      // Retain exactly one older, distinct set, never a recursively growing history.
      const predecessor = old && elementEpoch(old) < elementEpoch(e) ? old : old?.previousOrbit;
      const { previousOrbit: ignored, ...clean } = predecessor || {};
      return { ...e, ...(predecessor ? { previousOrbit: clean } : {}) };
    });
    if (!satellites.length) throw new Error('Orbital catalog has no valid epochs');
    return { satellites, format, orbitFetchedAt, group, source: 'CelesTrak', sourceUrl: `https://celestrak.org/NORAD/elements/gp.php?GROUP=${group}&FORMAT=json`, notice: 'Predictions from public orbital elements, not live telemetry. Amateur catalog membership does not indicate an operating radio payload.' };
    });
  }
  async function spacex() {
    const launches = await cached('launches', 24 * HOUR, 7 * 24 * HOUR, async () => ({ tsv: await fetchText(SPACE_SOURCES.launches) }));
    const orbitData = await orbitalCatalog('active');
    const { satellites: orbits, format, orbitFetchedAt } = orbitData;
    const satellites = joinSpaceX(orbits, spaceXLaunches(launches.tsv));
    if (!satellites.length) throw new Error('No confirmed SpaceX-launched satellites with public orbits');
    return { satellites, count: satellites.length, provider: 'spacex', format, orbitFetchedAt, stale: orbitData.stale, upstreamAttemptAt: orbitData.upstreamAttemptAt, nextRefreshAt: orbitData.nextRefreshAt,
      launchFetchedAt: launches.fetchedAt, complete: format === 'OMM JSON' && !launches.stale && !orbitData.stale,
      warning: [orbitData.warning, launches.warning, format === 'legacy TLE' ? 'Using the existing TLE cache until the next allowed refresh; six-digit catalog IDs are temporarily unavailable.' : ''].filter(Boolean).join(' '),
      source: 'CelesTrak + Jonathan McDowell / GCAT', sources: [SPACE_SOURCES.orbits, SPACE_SOURCES.launches],
      scope: 'Active catalogued payloads with public orbital elements and an exact GCAT SpaceX launch match; includes customer satellites, excludes debris and unknown launches.' };
  }
  async function hamCatalog() {
    const [orbits, radios, status] = await Promise.all([
      orbitalCatalog('amateur'),
      cached('ham-radios-v2', 24 * HOUR, 7 * 24 * HOUR, async () => {
        const radios = contactRadios(JSON.parse(await fetchText(HAM_SOURCES.radios)));
        if (!radios.length) throw new Error('No verified two-way radio records available');
        return { radios };
      }),
      cached('ham-status', 15 * 60_000, 6 * HOUR, async () => parseAmsatStatus(await fetchText(HAM_SOURCES.status)))
        .catch(() => ({ rows: [], fetchedAt: null, stale: true, notice: 'AMSAT status unavailable; operational state unknown.' })),
    ]);
    const satellites = joinHamCatalog(orbits.satellites, radios.radios, status);
    if (!satellites.length) throw new Error('No amateur-catalog satellites have verified two-way radio records');
    return { satellites, orbitFreshness: { fetchedAt: orbits.orbitFetchedAt, stale: orbits.stale, lastAttemptAt: orbits.upstreamAttemptAt, nextRefreshAt: orbits.nextRefreshAt, error: orbits.warning || null }, sources: [
      { label: 'CelesTrak orbital elements', url: orbits.sourceUrl, fetchedAt: orbits.orbitFetchedAt, stale: orbits.stale },
      { label: 'SatNOGS DB radio catalog · CC BY-SA', url: HAM_SOURCES.radios, fetchedAt: radios.fetchedAt, stale: radios.stale },
      { label: 'AMSAT reception reports', url: HAM_SOURCES.status, fetchedAt: status.fetchedAt, stale: status.stale },
    ], warnings: [orbits.warning, radios.warning, status.warning, status.notice].filter(Boolean),
    notice: 'Catalog-active FM/linear repeaters and identified digital digipeaters only; excludes beacons, unconfirmed frequencies and crew/command-only channels. Frequency/coordination flags remain visible. Catalog membership and reception reports do not establish present operating mode or guarantee a contact.' };
  }
  async function ephemeris() {
    const now = Math.floor(Date.now() / HOUR) * HOUR;
    const time = ms => new Date(ms).toISOString().slice(0, 16).replace('T', ' ');
    const url = new URL(SPACE_SOURCES.webb);
    const params = { COMMAND: '-170', CENTER: '500@399', MAKE_EPHEM: 'YES', EPHEM_TYPE: 'VECTORS', START_TIME: time(now - 24 * HOUR), STOP_TIME: time(now + 48 * HOUR), STEP_SIZE: '1 h', REF_PLANE: 'FRAME', REF_SYSTEM: 'ICRF', OUT_UNITS: 'KM-S', VEC_TABLE: '2', VEC_CORR: 'NONE', CSV_FORMAT: 'YES', TIME_TYPE: 'UT' };
    url.searchParams.set('format', 'json');
    for (const [key, value] of Object.entries(params)) url.searchParams.set(key, `'${value}'`);
    const data = JSON.parse(await fetchText(url));
    const samples = parseWebbVectors(data.result || '');
    return { target: 'James Webb Space Telescope', targetId: -170, center: 'Earth', frame: 'ICRF', timeScale: 'UTC', units: 'km', samples,
      validFrom: samples[0].at, validThrough: samples.at(-1).at, source: 'NASA/JPL Horizons', sourceUrl: url.href,
      notice: 'Computed geocentric ephemeris near Sun–Earth L2, interpolated between hourly predictions. Not live spacecraft telemetry.' };
  }
  async function latestImage() {
    const html = await fetchText(SPACE_SOURCES.images);
    const ids = [...new Set([...html.matchAll(/(?:url:\s*'|href=")\/images\/([a-z0-9]+)\//g)].map(m => m[1]))].filter(id => /\d/.test(id)).slice(0, 48);
    if (!ids.length) throw new Error('Webb image archive format changed');
    const images = [];
    // Bounded concurrency and candidate set; compare release dates, not featured ordering.
    for (let i = 0; i < ids.length; i += 4) images.push(...await Promise.all(ids.slice(i, i + 4).map(async id => parseWebbImage(await fetchText(`${SPACE_SOURCES.images}${id}/`), id))));
    const image = newestWebbImage(images);
    if (!image) throw new Error('No dated Webb observation images found');
    return { ...image, checkedAt: Date.now(), candidatesChecked: ids.length };
  }
  const routes = {
    '/orbit-health': orbitHealth,
    '/ham/catalog': hamCatalog,
    '/satellites/amateur': () => orbitalCatalog('amateur'),
    '/satellites/active': () => orbitalCatalog('active'),
    '/spacex': spacex,
    '/webb/ephemeris': () => cached('webb-ephemeris', HOUR, 24 * HOUR, ephemeris),
    '/webb/latest-image': () => cached('webb-image', 15 * 60_000, 7 * 24 * HOUR, latestImage),
  };
  function configure(server) {
    server.middlewares.use('/api/space', async (req, res) => {
      const route = routes[(req.url || '').split('?')[0]];
      res.setHeader('Content-Type', 'application/json');
      res.setHeader('Cache-Control', 'no-store');
      if (req.method !== 'GET') { res.writeHead(405); res.end(JSON.stringify({ error: 'GET only' })); return; }
      if (!route) { res.writeHead(404); res.end(JSON.stringify({ error: 'Unknown space data endpoint' })); return; }
      try { res.end(JSON.stringify(await route())); }
      catch (error) { res.writeHead(502); res.end(JSON.stringify({ error: error.message })); }
    });
  }
  return { name: 'space-data', configureServer: configure, configurePreviewServer: configure };
}
