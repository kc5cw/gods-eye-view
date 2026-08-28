import * as Cesium from 'cesium';
import { getGeographicOutlines } from './geographicOutlines.js';
import { annotationToFeature } from '../annotations/annotationGeoJson.js';
import { representativePoint, addressCandidates, chooseAddress, maidenhead } from './passObserver.js';
import { validateObserver } from './hamPassMath.js';
import { ORBIT_CHECK_MS, ORBIT_WARN_MS, orbitalFreshness, ageText, elementEpoch } from './orbitalFreshness.js';
import { publishOrbitalStatus, activateOrbitalStatus, orbitalConnectionWarning } from './orbitalStatus.js';

const planners = new WeakMap();
export function getHamPassPlanner(viewer) {
  if (!planners.has(viewer)) planners.set(viewer, new HamPassPlanner(viewer));
  return planners.get(viewer);
}
function runPrediction(catalog, observer, options, signal) {
  return new Promise((resolve, reject) => {
    const worker = new Worker(new URL('./hamPassWorker.js', import.meta.url), { type: 'module' });
    const finish = (error, result) => { clearTimeout(timer); worker.terminate(); signal?.removeEventListener('abort', abort); error ? reject(error) : resolve(result); };
    const abort = () => finish(new Error('Pass planning cancelled'));
    const timer = setTimeout(() => finish(new Error('Prediction timed out. Try one satellite or a shorter search window.')), 60_000);
    signal?.addEventListener('abort', abort, { once: true });
    worker.onmessage = event => finish(event.data.error ? new Error(event.data.error) : null, event.data.result);
    worker.onerror = () => finish(new Error('Pass prediction worker failed'));
    if (signal?.aborted) { abort(); return; }
    worker.postMessage({ catalog, observer, options });
  });
}
export function passSummary(plan, index) {
  // The full ten-pass plan is already rendered. Send only the nearest pass to
  // the voice model: repeating ten radio/status records makes small models read
  // the whole list aloud and can truncate the answer. Numbered follow-ups fetch
  // their requested pass from the retained complete plan.
  const passes = index == null ? plan.passes.slice(0, 1) : plan.passes.filter(p => p.index === index);
  if (!passes.length && index != null) throw new Error('No such pass in the current plan. Ask for the next ten passes first.');
  const point = p => ({ utc: new Date(p.at).toISOString(), local: new Date(p.at).toLocaleString(), azimuthTrue: Math.round(p.azimuth), elevation: Math.round(p.elevation), sunlit: p.sunlit });
  const first = passes[0];
  const freshness = orbitalFreshness({
    ...(plan.orbitFreshness || { epochs: passes.map(elementEpoch) }),
    error: [plan.orbitFreshness?.error, orbitalConnectionWarning()].filter(Boolean).join(' '),
  }, Date.now(), typeof navigator !== 'undefined' && navigator.onLine === false);
  const futureAge = Math.max(0, ...passes.map(p => p.epochAgeAtPassMs || 0));
  const freshnessWarning = freshness.warning || futureAge > ORBIT_WARN_MS ? `Warning: ${freshness.warning ? freshness.label.toLowerCase() : 'long-range prediction'}. Oldest orbital elements are ${ageText(freshness.ageMs)} old now${futureAge > ORBIT_WARN_MS ? ', and ' + ageText(futureAge) + ' old at the requested pass' : ''}. Position and pass-time error cannot be bounded from these data. Check Ham Radio before relying on this prediction.` : '';
  const localTime = first ? new Date(first.operatingWindows[0].start.at).toLocaleString(undefined, { month: 'long', day: 'numeric', hour: 'numeric', minute: '2-digit', timeZoneName: 'long' }) : '';
  const spokenSummary = first ? `${plan.observer.kind === 'outline' ? 'For the outline’s representative station point, ' : ''}${first.name} ${first.ongoing ? `is in a predicted usable pass now, with about ${Math.round(first.remainingUsefulSeconds / 60)} minutes remaining` : `has a predicted usable pass starting ${localTime}, from ${Math.round(first.operatingWindows[0].start.azimuth)} degrees true azimuth`}. Maximum elevation is ${Math.round(first.peak.elevation)} degrees${first.ongoing ? '' : `, with about ${Math.round(first.operatingWindows.reduce((sum, w) => sum + w.seconds, 0) / 60)} useful minutes`}. The pass list and radio setup are in Ham Radio. Verify the current operating mode before transmitting.` : '';
  return { ok: true, action: index == null ? 'plan_ham_passes' : 'get_ham_pass_details', observer: plan.observer,
    spokenSummary: [freshnessWarning, spokenSummary].filter(Boolean).join(' '),
    freshnessWarning,
    timezone: Intl.DateTimeFormat().resolvedOptions().timeZone, predictedNotGuaranteed: true, minimumElevation: plan.minimumElevation,
    generatedAt: new Date(plan.generatedAt).toISOString(), searchedThrough: new Date(plan.searchedThrough).toISOString(), count: index == null ? plan.passes.length : passes.length,
    fullListShownInHamRadio: true, includedVoiceSummaryCount: passes.length,
    passes: passes.map(p => ({ index: p.index, satellite: p.name, noradId: p.noradId, start: point(p.operatingWindows[0].start), peak: point(p.peak), end: point(p.operatingWindows.at(-1).end),
      usefulMinutes: Math.round(p.operatingWindows.reduce((sum, w) => sum + w.seconds, 0) / 6) / 10, ongoing: p.ongoing,
      radios: (index == null ? p.radios.slice(0, 1) : p.radios).map(r => ({ uplinkMHz: [r.uplinkLow / 1e6, r.uplinkHigh / 1e6], downlinkMHz: [r.downlinkLow / 1e6, r.downlinkHigh / 1e6], uplinkMode: r.uplinkMode, downlinkMode: r.downlinkMode, invert: r.invert, description: r.description, frequencyWarning: r.frequencyWarning, ...(index == null ? {} : { doppler: r.doppler }) })),
      operatingNote: p.operating?.text || 'Verify operator schedule/current mode.', reports: p.reports })),
    notice: plan.notice, warning: plan.incomplete ? 'Fewer than ten qualifying passes within the search window.' : undefined };
}
class HamPassPlanner {
  constructor(viewer) { this.viewer = viewer; this.generation = 0; this.lastPlan = null; this.visible = true; }
  setVisible(visible) {
    this.visible = visible;
    activateOrbitalStatus('ham-passes', visible && !!this.lastPlan);
    if (!visible) ++this.generation;
    if (this.marker) this.marker.show = visible;
    this.viewer.scene.requestRender();
  }
  destroy() {
    ++this.generation;
    if (this.marker) this.viewer.entities.remove(this.marker);
    this.marker = null; this.lastPlan = null;
    activateOrbitalStatus('ham-passes', false);
    this.viewer.scene.requestRender();
  }
  areas(annotations = []) {
    const drawn = annotations.filter(a => !a.expiring).flatMap(a => { const f = annotationToFeature(a); return f?.geometry.type === 'Polygon' ? [{ id: `annotation:${a.id}`, label: a.label || a.id, name: a.label || a.id, geometry: f.geometry, createdAt: a.createdAt || 0 }] : []; });
    return [...getGeographicOutlines(this.viewer).list(), ...drawn].sort((a, b) => (a.createdAt || 0) - (b.createdAt || 0));
  }
  async refresh(force = false) {
    if (!this.visible || !this.lastPlan || !this.lastArgs || this.refreshing || (!force && Date.now() - (this.checkedAt || 0) < ORBIT_CHECK_MS)) return;
    this.refreshing = true; this.checkedAt = Date.now();
    const generation = this.generation;
    try {
      const plan = await this.plan(this.lastArgs, [], { automatic: true, observer: this.lastPlan.observer });
      if (this.generation === generation + 1 && this.visible) this.onRefresh?.(plan);
    } catch (error) {
      if (this.generation === generation + 1 && this.visible && this.lastPlan) {
        this.lastPlan.orbitFreshness = { ...this.lastPlan.orbitFreshness, stale: true, error: `Automatic pass refresh failed: ${error.message}` };
        this.publishFreshness();
      }
    } finally { this.refreshing = false; }
  }
  publishFreshness() {
    if (this.lastPlan) publishOrbitalStatus('ham-passes', 'Ham pass plan', { ...this.lastPlan.orbitFreshness, active: this.visible });
  }
  async resolveObserver(args, annotations, signal) {
    if (!args.address && !args.outline && (args.latitude != null || args.longitude != null)) {
      if (args.latitude == null || args.longitude == null) throw new Error('Provide both latitude and longitude.');
      return { latitude: args.latitude, longitude: args.longitude, label: args.observerLabel || 'Selected station coordinates', kind: 'coordinates' };
    }
    if (args.address) {
      if (typeof args.address !== 'string' || args.address.trim().length < 3 || args.address.length > 180) throw new Error('Enter a specific address/place (3–180 characters).');
      const response = await fetch(`/api/geography/place?name=${encodeURIComponent(args.address)}`, { signal });
      const data = await response.json(); if (!response.ok) throw new Error(data.error || 'Address lookup failed');
      const candidates = addressCandidates(data.features || []), chosen = chooseAddress(candidates, args.address);
      if (!chosen) {
        const error = new Error(candidates.length ? 'Address lookup is ambiguous or not an exact house match. Select a returned station point, refine the address, or enter coordinates.' : 'No address found. Enter a more complete address or coordinates.');
        error.choices = candidates; throw error;
      }
      return { ...chosen, kind: 'geocoded', notice: 'Geocoded station point; verify its location on the map. A place/street result is not a surveyed address.' };
    }
    if (args.outline) {
      const areas = this.areas(annotations), q = String(args.outline).toLowerCase().trim();
      const matches = q === 'latest' ? areas.slice(-1) : areas.filter(a => [a.id, a.label, a.name].some(n => n?.toLowerCase() === q));
      if (matches.length !== 1) throw new Error('Choose one existing outline by name or ID, or draw an area first.');
      const area = matches[0], [longitude, latitude] = representativePoint(area.geometry);
      return { latitude, longitude, label: `Representative station inside ${area.label}`, kind: 'outline', outlineId: area.id,
        notice: 'One interior point, NOT visibility everywhere in this area. Edit station coordinates for your actual operating location.' };
    }
    if (this.lastPlan) return { ...this.lastPlan.observer };
    throw new Error('Where will you operate? Provide an address, station latitude/longitude, or the name of an existing outline.');
  }
  async plan(args, annotations = [], options = {}) {
    const generation = ++this.generation;
    const signal = options.signal ? AbortSignal.any([options.signal, AbortSignal.timeout(120_000)]) : AbortSignal.timeout(120_000);
    let observer = options.automatic ? { ...options.observer } : await this.resolveObserver(args, annotations, signal);
    if (args.heightM != null) { observer.heightM = args.heightM; observer.heightSource = 'User-entered WGS84 ellipsoid height'; }
    // Validate horizontal coordinates BEFORE using them in another request.
    validateObserver({ ...observer, heightM: observer.heightM ?? 0 });
    if (observer.heightM == null) {
      try {
        const response = await fetch(`/api/terrain/heights?points=${encodeURIComponent(`${observer.longitude},${observer.latitude}`)}`, { signal: AbortSignal.any([signal, AbortSignal.timeout(15_000)]) });
        const data = await response.json(), h = data.results?.[0]?.ellipsoid;
        if (!response.ok || !Number.isFinite(h)) throw new Error('No height');
        observer.heightM = h; observer.heightSource = 'Terrain service WGS84 ellipsoid ground-height estimate (antenna height not included)';
      } catch { observer.heightM = 0; observer.heightSource = 'Height unavailable: assumed 0 m WGS84 ellipsoid. Enter your station height for better accuracy.'; }
    }
    validateObserver(observer);
    observer.grid = maidenhead(observer.latitude, observer.longitude);
    let catalog;
    try {
      const response = await fetch('/api/space/ham/catalog', { signal });
      catalog = await response.json(); if (!response.ok) throw new Error(catalog.error || 'Radio/orbit catalog unavailable');
      this.lastCatalog = catalog;
    } catch (error) {
      if (signal.aborted || generation !== this.generation || !this.lastCatalog) throw error;
      catalog = { ...this.lastCatalog,
        orbitFreshness: { ...this.lastCatalog.orbitFreshness, stale: true, error: `App/source unavailable: ${error.message}` },
        sources: this.lastCatalog.sources?.map(s => ({ ...s, stale: true })),
        warnings: [...(this.lastCatalog.warnings || []), 'Offline/unavailable source: reusing previously downloaded radio/orbit data. Current operating state unknown.'] };
    }
    const plan = await runPrediction(catalog, observer, { startAt: Date.now(), days: args.days ?? 7, minimumElevation: args.minimumElevation ?? 10, mode: args.mode || 'all', satellite: args.satellite || 'all', reportedOnly: args.reportedOnly === true, count: 10 }, signal);
    if (signal.aborted || generation !== this.generation || options.isCurrent?.() === false) throw new Error('Pass planning cancelled');
    this.lastPlan = plan;
    this.lastArgs = { ...args }; this.checkedAt = Date.now();
    this.publishFreshness();
    if (this.marker) this.viewer.entities.remove(this.marker);
    this.marker = this.viewer.entities.add({ show: this.visible, name: observer.label, position: Cesium.Cartesian3.fromDegrees(observer.longitude, observer.latitude, observer.heightM + 10),
      point: { pixelSize: 10, color: Cesium.Color.YELLOW, outlineColor: Cesium.Color.BLACK, outlineWidth: 2, disableDepthTestDistance: Infinity },
      label: { text: 'HAM STATION', font: '14px monospace', fillColor: Cesium.Color.YELLOW, showBackground: true, pixelOffset: new Cesium.Cartesian2(0, -22), disableDepthTestDistance: Infinity } });
    this.viewer.scene.requestRender(); this.onChange?.(); return plan;
  }
  details(index = 1) {
    if (!this.lastPlan) throw new Error('No current pass plan. Ask for the next ten passes at an address or outlined area first.');
    if (!Number.isInteger(index) || index < 1 || index > 10) throw new Error('Pass number must be 1–10.');
    if (this.lastPlan.passes[index - 1]?.los.at < Date.now()) throw new Error('That pass has ended. Refresh the prediction list.');
    return passSummary(this.lastPlan, index);
  }
}
