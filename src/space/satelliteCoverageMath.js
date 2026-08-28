import { twoline2satrec, json2satrec, propagate, gstime, eciToGeodetic, degreesLong, degreesLat } from 'satellite.js';
import { splitDateline } from './geoMath.js';
import { ORBIT_MAX_MS } from './orbitalFreshness.js';
const RAD = Math.PI / 180;
export const EARTH_RADIUS_KM = 6371;
export const COVERAGE_NOTICE = 'SGP4 prediction at the displayed Zulu time (live by default; the satellite clock can preview other times). Footprint is an approximate spherical-Earth radio line-of-sight region at the selected minimum elevation; excludes terrain, antenna patterns, link budget, Doppler and transponder status. Not guaranteed communications coverage.';
export function coverageRadius(altitudeKm, elevation = 0) {
  if (!Number.isFinite(altitudeKm) || altitudeKm <= 0 || !Number.isFinite(elevation) || elevation < 0 || elevation > 90) throw new Error('Invalid satellite altitude or minimum elevation');
  return Math.max(0, Math.acos(Math.min(1, EARTH_RADIUS_KM / (EARTH_RADIUS_KM + altitudeKm) * Math.cos(elevation * RAD))) - elevation * RAD);
}
export function footprintRing(longitude, latitude, altitudeKm, elevation = 0, samples = 120) {
  const radius = coverageRadius(altitudeKm, elevation), lat = latitude * RAD, lon = longitude * RAD;
  if (![longitude, latitude].every(Number.isFinite) || Math.abs(longitude) > 180 || Math.abs(latitude) > 90) throw new Error('Invalid subsatellite point');
  const ring = [];
  for (let i = 0; i < samples; i++) {
    const bearing = 2 * Math.PI * i / samples;
    const phi = Math.asin(Math.max(-1, Math.min(1, Math.sin(lat) * Math.cos(radius) + Math.cos(lat) * Math.sin(radius) * Math.cos(bearing))));
    const lambda = lon + Math.atan2(Math.sin(bearing) * Math.sin(radius) * Math.cos(lat), Math.cos(radius) - Math.sin(lat) * Math.sin(phi));
    ring.push([((lambda / RAD + 540) % 360) - 180, phi / RAD]);
  }
  ring.push([...ring[0]]); return ring;
}
export function orbitRecord(entry) {
  const satrec = entry.line1 ? twoline2satrec(entry.line1, entry.line2) : json2satrec(entry);
  const epochMs = (satrec.jdsatepoch - 2440587.5) * 86400_000;
  if (!Number.isFinite(epochMs) || satrec.error) throw new Error('Invalid orbital elements');
  let previousSatrec = null;
  try { if (entry.previousOrbit) previousSatrec = entry.previousOrbit.line1 ? twoline2satrec(entry.previousOrbit.line1, entry.previousOrbit.line2) : json2satrec(entry.previousOrbit); } catch {}
  return { satrec, previousSatrec, epochMs, id: String(entry.NORAD_CAT_ID), name: entry.OBJECT_NAME || `NORAD ${entry.NORAD_CAT_ID}` };
}
export function subSatellitePoint(record, at = Date.now()) {
  if (!Number.isFinite(at) || Math.abs(at - record.epochMs) > ORBIT_MAX_MS || record.epochMs > Date.now() + 86400_000) return null;
  const date = new Date(at), state = propagate(record.satrec, date);
  if (!state?.position || record.satrec.error) return null;
  const geo = eciToGeodetic(state.position, gstime(date));
  const result = [degreesLong(geo.longitude), degreesLat(geo.latitude), geo.height];
  return result.every(Number.isFinite) && geo.height > 0 ? result : null;
}
export function groundTrack(record, from, to, stepMs = 60_000) {
  if (![from, to, stepMs].every(Number.isFinite) || to <= from || to - from > 6 * 3600_000 || stepMs < 10_000) throw new Error('Invalid ground-track interval');
  const points = [];
  for (let at = from; at <= to; at += stepMs) points.push(subSatellitePoint(record, at)?.slice(0, 2) || null);
  return splitDateline(points);
}
const normalize = value => String(value || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
export function selectSatellites(entries, query, limit = 12) {
  const q = normalize(query);
  const isHam = ['HAM', 'AMATEUR', 'ALLHAM', 'HAMRADIO', 'AMATEURSATELLITES', 'ALL'].includes(q);
  const priorities = ['25544', '27607', '40967', '7530', '43017', '44909', '39444', '24278'];
  if (isHam) return [...entries].sort((a, b) => {
    const rank = e => { const index = priorities.indexOf(String(e.NORAD_CAT_ID)); return index < 0 ? 100 : index; };
    return rank(a) - rank(b) || String(a.OBJECT_NAME).localeCompare(String(b.OBJECT_NAME));
  }).slice(0, limit);
  const aliases = { ISS: '25544', SO50: '27607', AO7: '7530', AO91: '43017', RS44: '44909', FO29: '24278', AO73: '39444' };
  const exact = entries.filter(e => String(e.NORAD_CAT_ID) === (aliases[q] || q) || normalize(e.OBJECT_NAME) === q);
  if (exact.length === 1) return exact;
  const found = entries.filter(e => normalize(e.OBJECT_NAME).includes(q));
  if (!q || found.length !== 1) throw new Error(found.length ? `Multiple satellites match; specify NORAD ID. Candidates: ${found.slice(0, 6).map(e => `${e.OBJECT_NAME} (${e.NORAD_CAT_ID})`).join(', ')}` : 'No satellite matched in the public catalog. Try its NORAD ID.');
  return found;
}
