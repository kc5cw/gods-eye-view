import { propagate } from 'satellite.js';

export const ORBIT_REFRESH_MS = 2 * 3600_000;
export const ORBIT_CHECK_MS = 5 * 60_000;
export const ORBIT_WARN_MS = 86400_000;
export const ORBIT_MAX_MS = 14 * 86400_000;
export const ORBIT_ACCURACY_NOTICE = 'TLE/OMM elements do not supply an error bound. Actual position, pass-time and pointing error cannot be reliably stated as ± km/seconds from age alone; drag, maneuvers and space weather can make it much larger. Not live telemetry.';
export const ORBIT_ACCURACY_URL = 'https://celestrak.org/columns/v04n05/';

export function elementEpoch(value) {
  if (Number.isFinite(value?.epochMs)) return value.epochMs;
  if (Number.isFinite(value?.satrec?.jdsatepoch)) return (value.satrec.jdsatepoch - 2440587.5) * 86400_000;
  const raw = value?.EPOCH || value?.epoch;
  if (typeof raw === 'string') return Date.parse(/[zZ]|[+-]\d\d:\d\d$/.test(raw) ? raw : raw + 'Z');
  const line = value?.line1;
  if (typeof line === 'string') {
    const year = Number(line.slice(18, 20)), day = Number(line.slice(20, 32));
    if (Number.isInteger(year) && day >= 1 && day < 367) return Date.UTC(year < 57 ? 2000 + year : 1900 + year, 0, 1) + (day - 1) * 86400_000;
  }
  return NaN;
}
export function ageText(ms) {
  if (!Number.isFinite(ms)) return 'unknown';
  if (ms < 0) return `${ageText(-ms)} in the future`;
  if (ms < 60_000) return 'less than 1 min';
  if (ms < 3600_000) return `${Math.floor(ms / 60_000)} min`;
  if (ms < 86400_000) return `${Math.floor(ms / 3600_000)} h ${Math.floor(ms % 3600_000 / 60_000)} min`;
  return `${Math.floor(ms / 86400_000)} d ${Math.floor(ms % 86400_000 / 3600_000)} h`;
}
export function orbitalFreshness(input = {}, now = Date.now(), offline = false) {
  const epochs = (input.epochs || []).filter(Number.isFinite);
  const oldest = epochs.length ? Math.min(...epochs) : null;
  const ageMs = oldest == null ? null : now - oldest;
  const unknown = !epochs.length || epochs.length < (input.epochs || []).length || input.unknownEpochs > 0;
  const expired = epochs.some(e => now - e > ORBIT_MAX_MS || e > now + 86400_000);
  const sourceAge = Number.isFinite(input.fetchedAt) ? now - input.fetchedAt : null;
  const overdue = sourceAge == null || sourceAge > ORBIT_REFRESH_MS + ORBIT_CHECK_MS;
  const warning = offline || !!input.error || !!input.stale || overdue || unknown || ageMs > ORBIT_WARN_MS || expired;
  const label = expired ? 'EXPIRED ELEMENTS' : offline ? 'BROWSER OFFLINE' : input.error || input.stale ? 'REFRESH UNAVAILABLE' : unknown ? 'AGE UNKNOWN' : ageMs > ORBIT_WARN_MS ? 'OLD ELEMENTS' : overdue ? 'REFRESH DUE' : 'CACHED ORBIT PREDICTIONS';
  const details = [
    `Element epoch age: ${ageMs == null ? 'unknown' : ageText(ageMs)}${epochs.length > 1 ? ' (oldest in this view)' : ''}.`,
    `Last orbital download: ${sourceAge == null ? 'unknown' : ageText(sourceAge) + ' ago'}.`,
    input.lastAttemptAt ? `Last upstream attempt: ${ageText(now - input.lastAttemptAt)} ago.` : '',
    offline ? 'Browser reports no network. Cached predictions only.' : 'A cached response does not confirm current Internet access.',
    input.error ? `Refresh problem: ${input.error}.` : '',
    expired ? 'Elements outside the 14-day limit or implausibly future-dated are not valid for current predictions.' : '',
    input.nextRefreshAt > now ? `Next upstream check permitted in ${ageText(input.nextRefreshAt - now)}.` : '',
  ].filter(Boolean).join(' ');
  return { warning, label, ageMs, expired, details, accuracy: ORBIT_ACCURACY_NOTICE };
}

// Consistency is NOT truth or a confidence interval. Compare two successive
// models at the SAME requested time in the SAME TEME frame; never extrapolate
// this difference into a guaranteed future error bound.
export function orbitDisagreement(current, previous, at) {
  if (!previous || !Number.isFinite(at)) return null;
  const epochs = [elementEpoch({ satrec: current }), elementEpoch({ satrec: previous })];
  if (!epochs.every(e => Number.isFinite(e) && Math.abs(at - e) <= ORBIT_MAX_MS) || epochs[0] === epochs[1]) return null;
  const a = propagate(current, new Date(at)), b = propagate(previous, new Date(at));
  if (!a?.position || !b?.position || current.error || previous.error) return null;
  const km = Math.hypot(a.position.x - b.position.x, a.position.y - b.position.y, a.position.z - b.position.z);
  return Number.isFinite(km) ? km : null;
}
export function disagreementText(km) {
  return Number.isFinite(km)
    ? `Successive-element position disagreement: ${km.toFixed(2)} km at the prediction time. Consistency check only, NOT actual error or an upper bound; both predictions can be wrong together.`
    : 'Numerical position error: unknown. No suitable previous element set is available for a consistency comparison.';
}
