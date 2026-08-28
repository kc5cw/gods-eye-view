import * as Cesium from 'cesium';
import { fetchSpaceData } from './spaceExplorer.js';
import { splitDateline } from './geoMath.js';
import { ORBIT_CHECK_MS, ORBIT_WARN_MS, orbitDisagreement, disagreementText } from './orbitalFreshness.js';
import { getSatelliteTime } from './satelliteTime.js';
import { publishOrbitalStatus, activateOrbitalStatus } from './orbitalStatus.js';
import { COVERAGE_NOTICE, EARTH_RADIUS_KM, coverageRadius, footprintRing, orbitRecord, subSatellitePoint, groundTrack, selectSatellites } from './satelliteCoverageMath.js';
const controllers = new WeakMap();
export function getSatelliteCoverage(viewer) { if (!controllers.has(viewer)) controllers.set(viewer, new SatelliteCoverage(viewer)); return controllers.get(viewer); }
class SatelliteCoverage {
  constructor(viewer) {
    this.viewer = viewer; this.entities = []; this.generation = 0; this.visible = true; this.movingLines = new WeakMap();
    this.clock = getSatelliteTime(viewer);
    this.unwatchTime = this.clock.subscribe(() => {
      if (this.visible && this.records?.length) { this.trackAt = null; this.update(); }
    });
  }
  selectionFor(id) {
    return { owner: 'ham-coverage', id: String(id), name: this.records?.find(r => r.id === String(id))?.name,
      getRecord: () => this.records?.find(r => r.id === String(id)), minimumElevation: this.elevation };
  }
  select(id) {
    if (!this.visible || !this.records?.some(r => r.id === String(id))) return false;
    this.clock.select(this.selectionFor(id)); return true;
  }
  setVisible(visible) {
    this.visible = visible;
    if (!visible) this.clock.clear('ham-coverage');
    activateOrbitalStatus('ham-coverage', visible && !!this.records?.length);
    clearInterval(this.timer);
    if (!visible) ++this.generation;
    for (const entity of this.entities) entity.show = visible;
    if (visible && this.records?.length) {
      try { this.update(); this.startTimer(); }
      catch (error) { this.clear(); this.onStatus?.(`Coverage stopped: ${error.message}`); }
    }
    this.viewer.scene.requestRender();
  }
  startTimer() {
    clearInterval(this.timer);
    if (this.visible) this.timer = setInterval(() => {
      try { this.update(); } catch (error) { this.clear(); this.onStatus?.(`Coverage stopped: ${error.message}`); }
    }, 1000);
  }
  publishFreshness() {
    if (this.records?.length) publishOrbitalStatus('ham-coverage', 'Ham footprints', {
      ...this.freshness, active: this.visible, epochs: this.records.map(r => r.epochMs),
    });
  }
  async refresh(force = false) {
    if (!this.visible || !this.records?.length || this.refreshing || (!force && Date.now() - (this.checkedAt || 0) < ORBIT_CHECK_MS)) return;
    const generation = this.generation;
    this.refreshing = true; this.checkedAt = Date.now();
    try {
      const data = await fetchSpaceData('satellites/' + (this.group || 'amateur'));
      if (generation !== this.generation || !this.visible) return;
      const incoming = new Map(data.satellites.map(e => [String(e.NORAD_CAT_ID), e]));
      const replacements = this.records.map(old => {
        const entry = incoming.get(old.id); if (!entry) throw new Error(`${old.name} is missing from the latest catalog; retained prediction needs review`);
        const fresh = orbitRecord(entry);
        if (!subSatellitePoint(fresh)) throw new Error(`${old.name} elements expired or invalid`);
        return { ...old, ...fresh, previousSatrec: fresh.previousSatrec || (fresh.epochMs !== old.epochMs ? old.satrec : old.previousSatrec) };
      });
      this.records = replacements;
      this.freshness = { fetchedAt: data.orbitFetchedAt || data.fetchedAt, stale: data.stale, lastAttemptAt: data.upstreamAttemptAt, nextRefreshAt: data.nextRefreshAt, error: data.warning || null };
      this.trackAt = null; this.update();
    } catch (error) {
      if (generation !== this.generation) return;
      this.freshness = { ...this.freshness, stale: true, error: `App/source refresh failed: ${error.message}` };
    } finally {
      this.refreshing = false;
      if (generation === this.generation) { this.publishFreshness(); this.onChange?.(); }
    }
  }
  async show(args, options = {}) {
    const query = String(args.satellite || 'ham').trim();
    const elevation = Number(args.minimumElevation ?? 10), pastMinutes = Number(args.pastMinutes ?? 30), futureMinutes = Number(args.futureMinutes ?? 90);
    if (!query || query.length > 100 || !Number.isFinite(elevation) || elevation < 0 || elevation > 60 || !Number.isFinite(pastMinutes) || pastMinutes < 0 || pastMinutes > 180 || !Number.isFinite(futureMinutes) || futureMinutes < 15 || futureMinutes > 180) throw new Error('Use elevation 0–60°, past 0–180 minutes, future 15–180 minutes.');
    if (/webb|jwst/i.test(query)) throw new Error('Webb is not an Earth-orbit ham satellite. Use Track Webb instead.');
    const generation = ++this.generation;
    const ham = /^(?:all\s*)?(?:ham(?:\s+radio)?|amateur)(?:\s+satellites)?$|^all$/i.test(query);
    let data = await fetchSpaceData('satellites/amateur', options.signal);
    let entries;
    if (ham) entries = selectSatellites(data.satellites.filter(e => { try { return subSatellitePoint(orbitRecord(e)); } catch { return false; } }), 'ham');
    else {
      try { entries = selectSatellites(data.satellites, query); }
      catch (error) { if (error.message.startsWith('Multiple')) throw error; data = await fetchSpaceData('satellites/active', options.signal); entries = selectSatellites(data.satellites, query); }
    }
    if (generation !== this.generation || options.signal?.aborted || options.isCurrent?.() === false) return { ok: false, action: 'show_satellite_coverage', cancelled: true };
    const records = entries.map(orbitRecord).filter(r => subSatellitePoint(r));
    if (!records.length) throw new Error('No usable orbit predictions: elements may be invalid, decayed, or over 14 days old.');
    this.clear(false);
    this.group = data.group || 'amateur'; this.checkedAt = Date.now();
    this.freshness = { fetchedAt: data.orbitFetchedAt || data.fetchedAt, stale: data.stale, lastAttemptAt: data.upstreamAttemptAt, nextRefreshAt: data.nextRefreshAt, error: data.warning || null };
    this.records = records; this.elevation = elevation; this.pastMinutes = pastMinutes; this.futureMinutes = futureMinutes;
    this.footprints = []; this.tracks = [];
    records.forEach((record, index) => {
      record.color = Cesium.Color.fromHsl(index / records.length, .8, .6);
      const point = subSatellitePoint(record);
      record.point = this.add({ name: record.name, position: Cesium.Cartesian3.fromDegrees(...point.slice(0, 2), point[2] * 1000), point: { pixelSize: 9, color: record.color, outlineColor: Cesium.Color.BLACK, outlineWidth: 1 }, label: { text: `${record.name}\nNORAD ${record.id}`, font: '12px monospace', fillColor: record.color, showBackground: true, pixelOffset: new Cesium.Cartesian2(0, -25) } });
      record.point.gevSatelliteSelection = this.selectionFor(record.id);
      record.projection = this.add({ position: Cesium.Cartesian3.fromDegrees(point[0], point[1], 100), point: { pixelSize: 6, color: record.color } });
      record.projection.gevSatelliteSelection = this.selectionFor(record.id);
    });
    this.update();
    this.startTimer();
    const stale = records.some(r => Date.now() - r.epochMs > ORBIT_WARN_MS);
    this.result = { ok: true, action: 'show_satellite_coverage', count: records.length, satellites: records.map(r => ({ name: r.name, noradId: r.id, epoch: new Date(r.epochMs).toISOString() })), minimumElevation: elevation, pastMinutes, futureMinutes, source: data.source, sourceUrl: data.sourceUrl, notice: COVERAGE_NOTICE, catalogCount: data.satellites.length, warning: [ham ? `Displaying up to 12 amateur-catalog satellites; use a name/NORAD ID for another. Catalog membership is not on-air status.` : '', stale ? 'Some orbital elements are older than 24 hours; prediction accuracy is reduced.' : '', data.stale ? 'Catalog refresh failed; cached orbital data is being used.' : ''].filter(Boolean).join(' ') };
    if (records.length === 1) this.result.center = subSatellitePoint(records[0]).slice(0, 2);
    this.onChange?.();
    this.publishFreshness();
    if (records.length === 1) this.select(records[0].id);
    return this.result;
  }
  add(spec) { const entity = this.viewer.entities.add({ ...spec, show: this.visible }); this.entities.push(entity); return entity; }
  remove(entities) { for (const entity of entities) this.viewer.entities.remove(entity); this.entities = this.entities.filter(e => !entities.includes(e)); }
  line(points, color, width = 2, dashed = false, liftM = 0) {
    const geometry = { positions: liftM ? Cesium.Cartesian3.fromDegreesArrayHeights(points.flatMap(p => [p[0], p[1], liftM])) : Cesium.Cartesian3.fromDegreesArray(points.flatMap(p => p.slice(0, 2))) };
    const entity = this.add({ polyline: { positions: liftM ? new Cesium.CallbackProperty(() => geometry.positions, false) : geometry.positions, width, clampToGround: !liftM, ...(liftM ? { arcType: Cesium.ArcType.NONE } : {}), material: dashed ? new Cesium.PolylineDashMaterialProperty({ color }) : color } });
    if (liftM) this.movingLines.set(entity, geometry);
    return entity;
  }
  update() {
    const now = this.clock.selection ? this.clock.now() : Date.now();
    // Reuse ordinary polylines: rebuilding ground-clamped rings each second
    // starves Cesium's asynchronous ground geometry. The disclosed display lift
    // clears terrain; latitude/longitude and reported radius stay surface-based.
    let footprintIndex = 0;
    const positions = this.records.map(record => subSatellitePoint(record, now));
    const refreshTracks = !this.trackAt || Math.abs(now - this.trackAt) >= 60_000 || positions.some(p => !p);
    if (refreshTracks) { this.remove(this.tracks); this.tracks = []; this.trackAt = now; }
    const readouts = [];
    for (const [index, record] of this.records.entries()) {
      const p = positions[index];
      record.point.show = record.projection.show = this.visible && !!p;
      if (!p) { readouts.push(`${record.name}: no valid prediction at this time (outside loaded element range).`); continue; }
      record.point.position = Cesium.Cartesian3.fromDegrees(p[0], p[1], p[2] * 1000);
      record.projection.position = Cesium.Cartesian3.fromDegrees(p[0], p[1], 100);
      for (const line of splitDateline(footprintRing(...p, this.elevation, 180))) {
        let entity = this.footprints[footprintIndex];
        if (!entity) { entity = this.line(line, record.color.withAlpha(.9), 2, false, 10000); this.footprints.push(entity); }
        else { this.movingLines.get(entity).positions = Cesium.Cartesian3.fromDegreesArrayHeights(line.flatMap(p => [p[0], p[1], 10000])); entity.polyline.material = record.color.withAlpha(.9); }
        footprintIndex++;
      }
      if (refreshTracks) {
        if (this.pastMinutes > 0) for (const line of groundTrack(record, now - this.pastMinutes * 60_000, now)) this.tracks.push(this.line(line, record.color.withAlpha(.5), 2, true));
        for (const line of groundTrack(record, now, now + this.futureMinutes * 60_000)) this.tracks.push(this.line(line, record.color, 2));
      }
      readouts.push(`${record.name}: ${p[1].toFixed(2)}°, ${p[0].toFixed(2)}° · ${Math.round(p[2])} km high · footprint radius ~${Math.round(coverageRadius(p[2], this.elevation) * EARTH_RADIUS_KM)} km`);
      readouts.push(disagreementText(orbitDisagreement(record.satrec, record.previousSatrec, now)));
    }
    if (footprintIndex < this.footprints.length) this.remove(this.footprints.splice(footprintIndex));
    this.onStatus?.(`${new Date(now).toISOString().slice(0, 19)} Z · ${this.clock.mode === 'live' ? 'LIVE' : 'PREDICTION ' + this.clock.mode.toUpperCase()}\n${readouts.join('\n')}`);
    this.viewer.scene.requestRender();
  }
  clear(cancel = true) { if (cancel) ++this.generation; clearInterval(this.timer); this.remove(this.entities); this.entities = []; this.records = []; this.clock.clear('ham-coverage'); this.result = null; this.trackAt = null; activateOrbitalStatus('ham-coverage', false); this.viewer.scene.requestRender(); this.onChange?.(); return { ok: true, action: 'clear_satellite_coverage' }; }
  destroy() { this.clear(); this.unwatchTime?.(); controllers.delete(this.viewer); }
}
