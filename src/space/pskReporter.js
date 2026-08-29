import * as Cesium from 'cesium';
import { addressCandidates, maidenhead, maidenheadCenter } from './passObserver.js';

const views = new WeakMap();

export function getPskReporterView(viewer) {
  if (!views.has(viewer)) views.set(viewer, new PskReporterView(viewer));
  return views.get(viewer);
}

export function normalizePskSearchInput(input = {}) {
  const kind = String(input.kind || '').toLowerCase();
  const query = String(input.query || '').trim();
  if (!['callsign', 'qth'].includes(kind)) throw new Error('Choose callsign or QTH.');
  if (query.length < 2 || query.length > 180) throw new Error('Enter a callsign or QTH (2–180 characters).');
  if (kind === 'callsign' && !/^[A-Za-z0-9][A-Za-z0-9/-]{1,30}[A-Za-z0-9]$/.test(query)) throw new Error('Enter a valid amateur-radio callsign.');
  return { kind, query: kind === 'callsign' ? query.toUpperCase() : query };
}

function reportPoint(locator) {
  try { return maidenheadCenter(locator); } catch { return null; }
}

export function pskReporterPresentation(payload = {}) {
  const reports = Array.isArray(payload.reports) ? payload.reports : [];
  const endpoints = new Map();
  const paths = [];
  for (const report of reports) {
    const sender = reportPoint(report.senderLocator);
    const receiver = reportPoint(report.receiverLocator);
    if (sender) endpoints.set(`tx:${report.senderCallsign}:${sender.locator}`, { ...sender, role: 'TX', callsign: report.senderCallsign || 'UNKNOWN' });
    if (receiver) endpoints.set(`rx:${report.receiverCallsign}:${receiver.locator}`, { ...receiver, role: 'RX', callsign: report.receiverCallsign || 'UNKNOWN' });
    if (sender && receiver) paths.push({ report, sender, receiver });
  }
  return { reports, endpoints: [...endpoints.values()], paths: paths.slice(0, 300) };
}

async function resolveQuery(input, signal) {
  const normalized = normalizePskSearchInput(input);
  if (normalized.kind === 'callsign') return { apiKind: 'callsign', apiQuery: normalized.query, label: normalized.query, input: normalized };
  if (/^[A-Ra-r]{2}[0-9]{2}(?:[A-Xa-x]{2})?$/.test(normalized.query)) {
    const grid = normalized.query.toUpperCase().slice(0, 4);
    return { apiKind: 'grid', apiQuery: grid, label: `${grid} Maidenhead field`, point: maidenheadCenter(grid), input: normalized };
  }
  const response = await fetch(`/api/geography/place?name=${encodeURIComponent(normalized.query)}`, { signal });
  const data = await response.json();
  if (!response.ok) throw new Error(data.error || 'QTH lookup failed');
  const candidate = addressCandidates(data.features || [])[0];
  if (!candidate) throw new Error('No matching QTH was found. Try a city, state, country or Maidenhead grid.');
  const fullGrid = maidenhead(candidate.latitude, candidate.longitude).toUpperCase();
  return {
    apiKind: 'grid', apiQuery: fullGrid.slice(0, 4), label: candidate.label,
    point: { latitude: candidate.latitude, longitude: candidate.longitude, locator: fullGrid }, input: normalized,
  };
}

export class PskReporterView {
  constructor(viewer) {
    this.viewer = viewer;
    this.visible = false;
    this.lastResult = null;
    this.dataSource = null;
    this.generation = 0;
  }
  async ensureDataSource() {
    if (this.dataSource) return this.dataSource;
    this.dataSource = new Cesium.CustomDataSource('PSK Reporter');
    await this.viewer.dataSources.add(this.dataSource);
    this.dataSource.show = this.visible;
    return this.dataSource;
  }
  setVisible(visible) {
    this.visible = Boolean(visible);
    if (this.dataSource) this.dataSource.show = this.visible;
    this.viewer.scene.requestRender();
  }
  async search(input) {
    const generation = ++this.generation;
    const signal = AbortSignal.timeout(30_000);
    const resolved = await resolveQuery(input, signal);
    const params = new URLSearchParams({ kind: resolved.apiKind, query: resolved.apiQuery });
    const response = await fetch(`/api/ham/psk-reporter?${params}`, { signal });
    const payload = await response.json();
    if (!response.ok) throw new Error(payload.error || 'PSK Reporter lookup failed');
    if (generation !== this.generation) throw new Error('PSK Reporter lookup was superseded');
    const result = { ...payload, ...pskReporterPresentation(payload), resolved };
    await this.render(result);
    this.lastResult = result;
    return result;
  }
  async render(result) {
    const source = await this.ensureDataSource();
    source.entities.removeAll();
    for (const endpoint of result.endpoints.slice(0, 250)) {
      const tx = endpoint.role === 'TX';
      source.entities.add({
        name: `${endpoint.callsign} · ${endpoint.role}`,
        position: Cesium.Cartesian3.fromDegrees(endpoint.longitude, endpoint.latitude, 24_000),
        point: { pixelSize: tx ? 8 : 7, color: Cesium.Color.fromCssColorString(tx ? '#ff9f43' : '#35d9ff'), outlineColor: Cesium.Color.BLACK, outlineWidth: 2, disableDepthTestDistance: Number.POSITIVE_INFINITY },
        label: { text: `${endpoint.callsign}\n${endpoint.role} · ${endpoint.locator}`, font: '11px monospace', fillColor: Cesium.Color.WHITE, outlineColor: Cesium.Color.BLACK, outlineWidth: 3, style: Cesium.LabelStyle.FILL_AND_OUTLINE, pixelOffset: new Cesium.Cartesian2(0, -18), distanceDisplayCondition: new Cesium.DistanceDisplayCondition(0, 12_000_000), disableDepthTestDistance: Number.POSITIVE_INFINITY },
        description: `${endpoint.role} endpoint · ${endpoint.callsign} · Maidenhead ${endpoint.locator}`,
      });
    }
    for (const [index, path] of result.paths.entries()) {
      const { report, sender, receiver } = path;
      source.entities.add({
        id: `psk-path:${index}`,
        name: `${report.senderCallsign || 'TX'} → ${report.receiverCallsign || 'RX'}`,
        polyline: { positions: Cesium.Cartesian3.fromDegreesArrayHeights([sender.longitude, sender.latitude, 18_000, receiver.longitude, receiver.latitude, 18_000]), width: 1.5, arcType: Cesium.ArcType.GEODESIC, material: Cesium.Color.fromCssColorString('#38d9ff').withAlpha(0.34) },
        description: [
          `${report.mode || 'MODE UNKNOWN'} · ${report.frequency ? `${(report.frequency / 1e6).toFixed(6)} MHz` : 'frequency unavailable'}`,
          report.sNR == null ? '' : `SNR ${report.sNR} dB`,
          report.flowStartSeconds ? new Date(report.flowStartSeconds * 1000).toISOString() : '',
        ].filter(Boolean).join(' · '),
      });
    }
    source.show = this.visible;
    this.viewer.scene.requestRender();
    if (source.entities.values.length) {
      try { await this.viewer.flyTo(source, { duration: 1.2 }); } catch { /* optional camera flight */ }
    } else if (result.resolved.point) {
      this.viewer.camera.flyTo({ destination: Cesium.Cartesian3.fromDegrees(result.resolved.point.longitude, result.resolved.point.latitude, 2_500_000), duration: 1.2 });
    }
  }
  clear() {
    ++this.generation;
    this.dataSource?.entities.removeAll();
    this.lastResult = null;
    this.viewer.scene.requestRender();
  }
  destroy() {
    ++this.generation;
    if (this.dataSource) this.viewer.dataSources.remove(this.dataSource, true);
    this.dataSource = null;
    this.lastResult = null;
  }
}

