import path from 'node:path';
import * as fsp from 'node:fs/promises';
import { ORBIT_REFRESH_MS, ORBIT_MAX_MS } from '../src/space/orbitalFreshness.js';
// Memory/disk TLE cache, adapted from skylight's TleStore (MIT).
// Two-hour refresh budget, true download timestamps, bounded stale fallback.
export function celestrakProxy({ cacheDir = path.join(process.cwd(), '.gev-cache') } = {}) {
  const TLE_TTL_MS = ORBIT_REFRESH_MS;
  const CACHE_DIR = cacheDir;
  const mem = new Map(); // group -> { at: epochMs, body: string }
  const inflight = new Map(); // group -> Promise<{at, body}|null>
  const attempts = new Map();
  const attemptPath = group => path.join(CACHE_DIR, `celestrak-${group}-attempt.json`);

  const diskPath = (group) => path.join(CACHE_DIR, `celestrak-${group}.json`);

  async function readDisk(group) {
    try {
      const parsed = JSON.parse(await fsp.readFile(diskPath(group), 'utf8'));
      if (typeof parsed?.body === 'string' && Number.isFinite(parsed?.at)) return parsed;
    } catch { /* no disk cache yet */ }
    return null;
  }

  async function writeDisk(group, entry) {
    try {
      await fsp.mkdir(CACHE_DIR, { recursive: true });
      await fsp.writeFile(diskPath(group), JSON.stringify(entry), 'utf8');
    } catch (err) {
      console.warn(`[celestrak-proxy] cache write failed for ${group}:`, err?.message || err);
    }
  }

  async function fetchUpstream(group) {
    const url = new URL('https://celestrak.org/NORAD/elements/gp.php');
    url.searchParams.set('GROUP', group);
    url.searchParams.set('FORMAT', 'tle');
    const res = await fetch(url.toString(), {
      signal: AbortSignal.timeout(20000),
      // CelesTrak 403s bulk groups (e.g. `active`) unless the request carries a
      // descriptive User-Agent with a contact point.
      headers: { 'User-Agent': 'gods-eye-view-celestrak-proxy/1.0 (+https://github.com/bilawalsidhu/gods-eye-view)' },
    });
    if (!res.ok) throw Object.assign(new Error(`HTTP ${res.status}`), { status: res.status });
    const body = await res.text();
    // An upstream error page parses to zero TLEs — treat as failure, keep cache.
    if (!/^1 /m.test(body)) throw new Error('no TLE lines in response');
    return { at: Date.now(), body };
  }

  return {
    name: 'celestrak-proxy',
    configureServer(server) {
      server.middlewares.use('/api/celestrak', async (req, res) => {
        const group = String(req.url || '').replace(/^\//, '').split('?')[0];
        if (!/^[a-z0-9-]+$/i.test(group)) {
          res.writeHead(400, { 'Content-Type': 'text/plain' });
          res.end('invalid group');
          return;
        }
        let downloadedAt = null;
        const send = (status, body, cacheStatus) => {
          // Guard against a double-send (e.g. a throw AFTER a response already
          // went out routing into the catch's send): writeHead after headersSent
          // throws "Cannot set headers after they are sent".
          if (res.headersSent) return;
          const attempt = attempts.get(group);
          res.writeHead(status, { 'Content-Type': 'text/plain', 'Cache-Control': 'no-store',
            'x-tle-cache': cacheStatus, 'x-orbit-fetched-at': String(downloadedAt || ''),
            'x-orbit-attempt-at': String(attempt?.at || downloadedAt || ''),
            'x-orbit-next-refresh-at': String(attempt?.blocked ? '' : attempt?.retryAt || (downloadedAt ? downloadedAt + TLE_TTL_MS : '')),
            'x-orbit-refresh-blocked': String(!!attempt?.blocked) });
          res.end(body);
        };
        try {
          const now = Date.now();
          let entry = mem.get(group);
          if (!entry) {
            entry = await readDisk(group);
            if (entry) mem.set(group, entry);
          }
          downloadedAt = entry?.at;
          if (!attempts.has(group)) {
            try { attempts.set(group, JSON.parse(await fsp.readFile(attemptPath(group), 'utf8'))); } catch {}
          }
          if (entry && now - entry.at < TLE_TTL_MS) {
            send(200, entry.body, 'HIT');
            return;
          }
          const attempt = attempts.get(group);
          if (attempt?.blocked || now < attempt?.retryAt) {
            const usable = entry && now - entry.at <= ORBIT_MAX_MS;
            send(usable ? 200 : 503, usable ? entry.body : 'No recent cached elements; upstream retry paused', usable ? 'STALE-ERROR' : 'NONE');
            return;
          }
          // Stale or missing → refresh, single-flight per group.
          if (!inflight.has(group)) {
            inflight.set(group, fetchUpstream(group)
              .then(async (fresh) => {
                attempts.set(group, { at: fresh.at, retryAt: fresh.at + TLE_TTL_MS, blocked: false });
                await fsp.mkdir(CACHE_DIR, { recursive: true });
                await fsp.writeFile(attemptPath(group), JSON.stringify(attempts.get(group)));
                mem.set(group, fresh);
                await writeDisk(group, fresh);
                return fresh;
              })
              .catch(async (err) => {
                attempts.set(group, { at: Date.now(), retryAt: Date.now() + TLE_TTL_MS, blocked: [403, 404].includes(err.status) });
                await fsp.mkdir(CACHE_DIR, { recursive: true });
                await fsp.writeFile(attemptPath(group), JSON.stringify(attempts.get(group)));
                console.warn(`[celestrak-proxy] ${group} refresh failed (${err?.message || err}) — serving cache if any`);
                return null;
              })
              .finally(() => inflight.delete(group)));
          }
          const fresh = await inflight.get(group);
          if (fresh) {
            downloadedAt = fresh.at;
            send(200, fresh.body, 'MISS');
          } else if (entry && now - entry.at <= ORBIT_MAX_MS) {
            send(200, entry.body, 'STALE-ERROR'); // upstream down — stale beats empty
          } else {
            send(502, 'celestrak fetch failed and no cache available', 'NONE');
          }
        } catch (err) {
          send(500, `celestrak proxy error: ${err?.message || err}`, 'ERROR');
        }
      });
    },
  };
}
