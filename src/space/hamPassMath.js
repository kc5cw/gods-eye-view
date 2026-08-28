import { propagate, gstime, eciToEcf, ecfToLookAngles, sunPos, jday } from 'satellite.js';
import { orbitRecord } from './satelliteCoverageMath.js';
import { normalizeHamName } from './hamCatalog.js';
import { orbitDisagreement, ORBIT_WARN_MS } from './orbitalFreshness.js';

const RAD = Math.PI / 180, DAY = 86400_000, C = 299792.458;
export const PASS_NOTICE = 'SGP4 radio line-of-sight prediction, not optical visibility or guaranteed contacts. Azimuths are degrees clockwise from true north. No terrain/building obstruction, refraction, antenna pattern or link-budget model. Confirm the operator schedule and listen before transmitting.';
export function validateObserver(observer) {
  if (!observer || ![observer.latitude, observer.longitude, observer.heightM].every(Number.isFinite)
    || Math.abs(observer.latitude) > 90 || Math.abs(observer.longitude) > 180 || observer.heightM < -500 || observer.heightM > 9000) throw new Error('Station needs valid latitude, longitude and WGS84 ellipsoid height (-500 to 9000 m).');
  return { latitude: observer.latitude * RAD, longitude: observer.longitude * RAD, height: observer.heightM / 1000 };
}
function stateAt(record, at, observer) {
  if (Math.abs(at - record.epochMs) > 14 * DAY) return null;
  const date = new Date(at), state = propagate(record.satrec, date);
  if (!state?.position || record.satrec.error) return null;
  const look = ecfToLookAngles(observer, eciToEcf(state.position, gstime(date)));
  if (![look.azimuth, look.elevation, look.rangeSat].every(Number.isFinite)) return null;
  return { at: Math.round(at), azimuth: look.azimuth / RAD, elevation: look.elevation / RAD, rangeKm: look.rangeSat, position: state.position };
}
export function isSunlit(position, at) {
  // Cylindrical Earth-shadow approximation. This is not a power-system model.
  const sun = sunPos(jday(new Date(at))).rsun, length = Math.hypot(...sun);
  const dot = (position.x * sun[0] + position.y * sun[1] + position.z * sun[2]) / length;
  return dot >= 0 || Math.hypot(position.x, position.y, position.z) ** 2 - dot ** 2 > 6378.137 ** 2;
}
export function lookAt(record, at, station, detail = true) {
  const observer = validateObserver(station), p = stateAt(record, at, observer);
  if (!p) return null;
  const { position, ...result } = p;
  if (detail) {
    const before = stateAt(record, at - 500, observer), after = stateAt(record, at + 500, observer);
    if (!before || !after) return null;
    result.rangeRateKmS = after.rangeKm - before.rangeKm;
    result.sunlit = isSunlit(position, at);
  }
  return result;
}
export function dopplerRadio(radio, rangeRateKmS) {
  if (!Number.isFinite(rangeRateKmS) || Math.abs(rangeRateKmS) > 20) throw new Error('Invalid range rate');
  const factor = 1 - rangeRateKmS / C;
  const tx = f => Math.round(f / factor), rx = f => Math.round(f * factor);
  return { txLowHz: tx(radio.uplinkLow), txHighHz: tx(radio.uplinkHigh), rxLowHz: rx(radio.downlinkLow), rxHighHz: rx(radio.downlinkHigh),
    txCenterHz: tx((radio.uplinkLow + radio.uplinkHigh) / 2), rxCenterHz: rx((radio.downlinkLow + radio.downlinkHigh) / 2),
    txShiftHz: tx(radio.uplinkLow) - radio.uplinkLow, rxShiftHz: rx(radio.downlinkLow) - radio.downlinkLow };
}
function peakTime(elevation, lo, hi) {
  // A 60-second local bracket around a sampled maximum, not a whole orbit.
  for (let i = 0; i < 24 && hi - lo > 250; i++) {
    const a = lo + (hi - lo) / 3, b = hi - (hi - lo) / 3;
    if (elevation(a) < elevation(b)) lo = a; else hi = b;
  }
  return (lo + hi) / 2;
}
function crossing(elevation, outside, inside, mask) {
  for (let i = 0; i < 32 && Math.abs(outside - inside) > 250; i++) {
    const mid = (outside + inside) / 2;
    if (elevation(mid) >= mask) inside = mid; else outside = mid;
  }
  return (outside + inside) / 2;
}
function horizon(elevation, peak, direction, period) {
  for (let dt = 60_000; dt <= period; dt += 60_000) {
    const at = peak + dt * direction;
    if (elevation(at) < 0) return crossing(elevation, at, at - 60_000 * direction, 0);
  }
  return null;
}
function sunlightWindows(record, station, from, to) {
  const light = at => lookAt(record, at, station)?.sunlit === true;
  const windows = []; let start = light(from) ? from : null, last = from, previous = light(from);
  for (let at = Math.min(from + 10_000, to); last < to; at = Math.min(at + 10_000, to)) {
    const next = light(at);
    if (next !== previous) {
      let lo = last, hi = at;
      while (hi - lo > 250) { const mid = (lo + hi) / 2; if (light(mid) === previous) lo = mid; else hi = mid; }
      const edge = (lo + hi) / 2;
      if (next) start = edge; else { windows.push({ start, end: edge }); start = null; }
    }
    previous = next; last = at;
  }
  if (start !== null) windows.push({ start, end: to });
  return windows;
}
export function predictHamPasses(catalog, station, options = {}) {
  validateObserver(station);
  const now = options.startAt ?? Date.now(), days = options.days ?? 7, mask = options.minimumElevation ?? 10;
  const count = options.count ?? 10, mode = options.mode || 'all', query = normalizeHamName(options.satellite || 'all');
  if (!Number.isFinite(now) || !Number.isInteger(days) || days < 1 || days > 7 || !Number.isFinite(mask) || mask < 0 || mask > 60
    || !Number.isInteger(count) || count < 1 || count > 10 || !['all', 'fm', 'linear', 'digital'].includes(mode)) throw new Error('Use 1–7 days, 1–10 passes, and 0–60° minimum elevation.');
  if (!Array.isArray(catalog.satellites) || catalog.satellites.length > 200) throw new Error('Invalid or oversized amateur catalog');
  let candidates = catalog.satellites.map(s => ({ ...s, radios: s.radios.filter(r => mode === 'all' || r.category === mode) })).filter(s => s.radios.length);
  if (!['ALL', 'HAM', 'AMATEUR', ''].includes(query)) {
    candidates = candidates.filter(s => [s.noradId, s.name, ...s.aliases].some(n => normalizeHamName(n) === query));
    if (!candidates.length) throw new Error('No verified two-way radio payload matches that satellite/mode. Use its NORAD ID or try all modes.');
    if (candidates.length > 1) throw new Error('Satellite name is ambiguous; use its NORAD ID.');
  }
  if (options.reportedOnly === true) candidates = candidates.filter(s => s.reports.some(r => r.heard > 0 && (r.lastHeardAt || (r.latest.state === 'heard' ? r.latest.at : 0)) >= now - 48 * 3600_000
    && (mode === 'all' || (mode === 'fm' ? /\[FM\]/i.test(r.label) : mode === 'digital' ? /digi|APRS/i.test(r.label) : /\[[UV]\/|\[[UV]\/v/i.test(r.label)))));
  const warnings = [...(catalog.warnings || [])], skipped = [], records = [], continuous = [];
  for (const sat of candidates) {
    try {
      const record = orbitRecord(sat.orbit), period = 2 * Math.PI / record.satrec.no * 60_000;
      if (Math.abs(now - record.epochMs) > 14 * DAY) throw new Error('elements older than 14 days (or implausibly future-dated)');
      if (record.epochMs > now + DAY) throw new Error('future-dated elements');
      if (now - record.epochMs > ORBIT_WARN_MS) warnings.push(`${sat.name}: elements over 24 hours old; timing accuracy may be degraded.`);
      if (!Number.isFinite(period) || period < 60 * 60_000) throw new Error('invalid orbital period');
      // GEO/long-period objects are not repeated short passes. Never fabricate AOS/LOS.
      if (period > 4 * 3600_000) { continuous.push({ name: sat.name, noradId: sat.noradId, pointing: lookAt(record, now, station), notice: 'Long-period/GEO object: current pointing only; not included in next-pass ranking.' }); continue; }
      records.push({ sat, record, period });
    } catch (error) { skipped.push(`${sat.name}: ${error.message}`); }
  }
  const passes = [], seen = new Set(), limit = now + days * DAY;
  let searchedThrough = now;
  // Search complete day slices across EVERY eligible object before taking the
  // earliest ten. A busy low-priority satellite cannot hide an earlier pass.
  for (let day = 0; day < days; day++) {
    const chunkStart = now + day * DAY, chunkEnd = Math.min(limit, chunkStart + DAY);
    for (const { sat, record, period } of records) {
      const observer = validateObserver(station);
      const elevation = at => stateAt(record, at, observer)?.elevation ?? -90;
      const end = Math.min(chunkEnd + period, record.epochMs + 14 * DAY - 1000);
      let ta = chunkStart - period, tb = ta + 30_000, a = elevation(ta), b = elevation(tb);
      for (let tc = tb + 30_000; tc <= end; tc += 30_000) {
        const c = elevation(tc);
        if (b > a && b >= c) {
          const peak = peakTime(elevation, ta, tc), maxElevation = elevation(peak);
          if (maxElevation >= mask) {
            const aos = horizon(elevation, peak, -1, period), los = horizon(elevation, peak, 1, period);
            if (aos !== null && los !== null && los > now && aos < chunkEnd) {
              const start = mask === 0 ? aos : crossing(elevation, aos - 1000, peak, mask);
              const stop = mask === 0 ? los : crossing(elevation, los + 1000, peak, mask);
              const key = `${sat.noradId}:${Math.round(peak / 10_000)}`;
              if (stop > now && start < limit && !seen.has(key)) {
                seen.add(key);
                const windows = (sat.operating?.sunlightOnly ? sunlightWindows(record, station, start, stop) : [{ start, end: stop }]).filter(w => w.end > now && w.end - w.start >= 1000);
                if (windows.length) passes.push({ sat, record, aos, los, peak, start, stop, windows, maxElevation });
              }
            }
          }
        }
        ta = tb; tb = tc; a = b; b = c;
      }
    }
    searchedThrough = chunkEnd;
    const within = passes.filter(p => p.windows[0].start < chunkEnd);
    if (within.length >= count) break;
  }
  const ranked = passes.filter(p => p.windows[0].start < searchedThrough).sort((a, b) => Math.max(now, a.windows[0].start) - Math.max(now, b.windows[0].start) || a.peak - b.peak).slice(0, count);
  const result = ranked.map((p, index) => {
    const at = time => lookAt(p.record, time, station);
    const aos = at(p.aos), peak = at(p.peak), los = at(p.los);
    const samples = [];
    const step = Math.max(30_000, (p.los - p.aos) / 120);
    for (let t = p.aos; t < p.los; t += step) { const point = at(t); if (point) samples.push(point); } samples.push(los);
    return { index: index + 1, name: p.sat.name, noradId: p.sat.noradId, epoch: new Date(p.record.epochMs).toISOString(),
      epochAgeAtPassMs: p.peak - p.record.epochMs,
      orbitDisagreementKm: orbitDisagreement(p.record.satrec, p.record.previousSatrec, p.peak),
      aos, peak, los, durationSeconds: Math.round((p.los - p.aos) / 1000),
      usefulStart: at(p.start), usefulEnd: at(p.stop), usefulSeconds: Math.round((p.stop - p.start) / 1000),
      operatingWindows: p.windows.map(w => ({ start: at(w.start), end: at(w.end), seconds: Math.round((w.end - w.start) / 1000) })),
      ongoing: p.windows.some(w => w.start <= now && w.end > now), samples,
      pointingAtCalculation: p.aos <= now && p.los > now ? at(now) : null,
      remainingUsefulSeconds: p.windows.reduce((sum, w) => sum + Math.max(0, (w.end - Math.max(now, w.start)) / 1000), 0),
      radios: p.sat.radios.map(r => ({ ...r, doppler: { aos: dopplerRadio(r, aos.rangeRateKmS), peak: dopplerRadio(r, peak.rangeRateKmS), los: dopplerRadio(r, los.rangeRateKmS) } })),
      reports: p.sat.reports, operating: p.sat.operating };
  });
  return { observer: station, generatedAt: now, searchedThrough, minimumElevation: mask, mode, reportedOnly: options.reportedOnly === true, satellite: options.satellite || 'all', passes: result, candidates: records.length,
    orbitFreshness: { ...catalog.orbitFreshness, epochs: candidates.map(s => { try { return orbitRecord(s.orbit).epochMs; } catch { return NaN; } }) },
    continuous, skipped, sources: catalog.sources, warnings: [...new Set(warnings)], notice: PASS_NOTICE,
    scope: catalog.notice, incomplete: result.length < count };
}
