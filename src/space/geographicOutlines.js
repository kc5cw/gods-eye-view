import * as Cesium from 'cesium';
import osmtogeojson from 'osmtogeojson';
import { geometryRings, splitDateline } from './geoMath.js';
import { choosePlace } from './placeCandidates.js';

const controllers = new WeakMap();
export function getGeographicOutlines(viewer) {
  if (!controllers.has(viewer)) controllers.set(viewer, new GeographicOutlines(viewer));
  return controllers.get(viewer);
}
const normal = s => String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
const quote = s => JSON.stringify(s);
async function overpass(query, signal) {
  const response = await fetch('/api/overpass', { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body: `data=${encodeURIComponent(query)}`, signal });
  const data = await response.json();
  if (!response.ok || data.remark || !Array.isArray(data.elements)) throw new Error('OpenStreetMap boundary source is busy or unavailable. Try again later.');
  return data;
}
export async function resolveOsmBoundary(name, kind, signal) {
  const response = await fetch(`/api/geography/place?name=${encodeURIComponent(name)}`, { signal });
  const data = await response.json();
  if (!response.ok) throw new Error(data.error || 'Place lookup unavailable');
  const place = choosePlace(data.features || [], name, kind), p = place.properties;
  const [longitude, latitude] = place.geometry.coordinates;
  if (![longitude, latitude].every(Number.isFinite) || Math.abs(longitude) > 180 || Math.abs(latitude) > 90) throw new Error('Invalid place coordinates');
  const location = { lng: longitude, lat: latitude }, primary = p.name;
  // Bound every query; exact IDs do not need an unbounded/global proxy exemption.
  const extent = p.extent;
  const sw = { lng: extent?.[0] ?? longitude - .3, lat: extent?.[3] ?? latitude - .3 };
  const ne = { lng: extent?.[2] ?? longitude + .3, lat: extent?.[1] ?? latitude + .3 };
  if (![sw.lat, sw.lng, ne.lat, ne.lng].every(Number.isFinite) || Math.abs(ne.lat - sw.lat) > 11 || Math.abs(ne.lng - sw.lng) > 11) throw new Error('Area is too broad for local lookup. Select country/state/continent.');
  const bbox = `${Math.max(-90, sw.lat - .05)},${Math.max(-180, sw.lng - .05)},${Math.min(90, ne.lat + .05)},${Math.min(180, ne.lng + .05)}`;
  const exactNames = [...new Set([primary, name.split(',')[0].trim()])];
  const selectors = exactNames.flatMap(n => ['name', 'name:en', 'official_name', 'short_name'].flatMap(tag => ['way', 'rel'].map(type => `${type}(${bbox})[${quote(tag)}=${quote(n)}];`))).join('');
  const sourceType = p.osm_type === 'R' ? 'relation' : p.osm_type === 'W' ? 'way' : null;
  const directId = sourceType && Number.isSafeInteger(p.osm_id) && p.osm_id > 0;
  const candidates = directId ? { elements: [{ type: sourceType, id: p.osm_id, tags: { name: primary } }] } : await overpass(`[out:json][timeout:25];(${selectors});out tags;`, signal);
  const valid = candidates.elements.filter(e => {
    if (directId) return true;
    const t = e.tags || {};
    if (kind === 'city') return t.boundary === 'administrative' || /^(city|town|village|municipality)$/.test(t.place || '');
    if (kind === 'park') return /park|nature_reserve/.test(t.leisure || '') || /national_park|protected_area/.test(t.boundary || '');
    return t.type === 'multipolygon' || t.boundary || t.leisure || t.landuse || t.natural || t.building;
  });
  const unique = valid.filter((e, i, all) => !all.some((other, j) => j !== i && e.type === 'way' && other.type === 'relation' && normal(other.tags?.name) === normal(e.tags?.name)));
  if (!unique.length) throw new Error(`No mapped polygon found for ${primary}. No guessed bounding box was drawn.`);
  if (unique.length > 1) throw new Error(`Multiple mapped areas match ${primary}. Use a more specific name. No boundary was guessed.`);
  const chosen = unique[0];
  if (!Number.isSafeInteger(chosen.id) || !['way', 'relation'].includes(chosen.type)) throw new Error('Invalid source feature');
  const raw = await overpass(`[out:json][timeout:25];${chosen.type}(${chosen.id})(${bbox});out body geom;`, signal);
  const geojson = osmtogeojson(raw);
  const feature = geojson.features.find(f => f.id === `${chosen.type}/${chosen.id}` && ['Polygon', 'MultiPolygon'].includes(f.geometry?.type));
  if (!feature || feature.properties?.tainted) throw new Error('Source boundary is incomplete; no approximate border was drawn');
  geometryRings(feature.geometry);
  return { matched: true, label: [primary, p.state, p.country].filter(Boolean).join(', '), kind, geometry: feature.geometry, source: '© OpenStreetMap contributors (ODbL)', sourceUrl: `https://www.openstreetmap.org/${chosen.type}/${chosen.id}`, notice: 'Community-mapped boundary via Photon/Overpass; not a survey or legal boundary.', anchor: [location.lng, location.lat] };
}

class GeographicOutlines {
  constructor(viewer) { this.viewer = viewer; this.groups = new Map(); this.generation = 0; }
  async draw(args, options = {}) {
    const name = String(args.name || '').trim(), kind = args.kind || 'auto';
    if (!name || name.length > 180) throw new Error('Provide a place name up to 180 characters');
    if (this.groups.size >= 12 && !this.groups.has(`${kind}:${normal(name)}`)) throw new Error('Twelve outlines are already displayed. Clear outlines before adding more.');
    const generation = this.generation;
    const signal = options.signal ? AbortSignal.any([options.signal, AbortSignal.timeout(90_000)]) : AbortSignal.timeout(90_000);
    const response = await fetch(`/api/geography/boundary?name=${encodeURIComponent(name)}&kind=${encodeURIComponent(kind)}`, { signal });
    let data = await response.json();
    if (!response.ok || data.ambiguous) throw new Error([data.error, ...(data.choices || [])].filter(Boolean).join(' '));
    if (!data.matched) {
      if (['country', 'state', 'territory', 'continent'].includes(kind)) throw new Error('No boundary matched. Check the full place name and kind.');
      data = await resolveOsmBoundary(name, kind, signal);
    }
    if (signal.aborted || generation !== this.generation || options.isCurrent?.() === false) return { ok: false, action: 'outline_geographic_area', cancelled: true };
    const rings = geometryRings(data.geometry), lines = rings.flatMap(splitDateline);
    const color = Cesium.Color.fromCssColorString(args.color || '#00ffff') || Cesium.Color.CYAN;
    const entities = [];
    try {
      for (const line of lines) entities.push(this.viewer.entities.add({ name: data.label, polyline: { positions: Cesium.Cartesian3.fromDegreesArray(line.flatMap(p => p.slice(0, 2))), width: 3, clampToGround: true, material: color } }));
      const anchor = data.anchor || rings[0][Math.floor(rings[0].length / 2)];
      entities.push(this.viewer.entities.add({ name: data.label, position: Cesium.Cartesian3.fromDegrees(anchor[0], anchor[1], 100), label: { text: data.label.split(' · ')[0], font: '16px monospace', fillColor: color, showBackground: true, pixelOffset: new Cesium.Cartesian2(0, -15) } }));
    } catch (error) { for (const entity of entities) this.viewer.entities.remove(entity); throw error; }
    const id = `${kind}:${normal(name)}`;
    for (const entity of this.groups.get(id)?.entities || []) this.viewer.entities.remove(entity);
    const credit = new Cesium.Credit(`<a href="${data.source.startsWith('Natural') ? 'https://www.naturalearthdata.com/' : 'https://www.openstreetmap.org/copyright'}" target="_blank">${data.source}</a>`, true);
    const old = this.groups.get(id); if (old) this.viewer.creditDisplay.removeStaticCredit(old.credit);
    this.viewer.creditDisplay.addStaticCredit(credit);
    this.groups.set(id, { entities, credit, id, label: data.label, name, kind: data.kind, geometry: data.geometry, createdAt: performance.now() });
    if (args.flyTo !== false) {
      this.viewer.trackedEntity = undefined;
      this.viewer.camera.lookAtTransform(Cesium.Matrix4.IDENTITY);
      const points = rings.flatMap(r => r.map(p => Cesium.Cartesian3.fromDegrees(p[0], p[1])));
      const sphere = Cesium.BoundingSphere.fromPoints(points);
      this.viewer.camera.flyToBoundingSphere(sphere, { duration: 1.5, offset: new Cesium.HeadingPitchRange(0, -Math.PI / 2, Math.max(1000, sphere.radius * 3.3)) });
    }
    this.viewer.scene.requestRender();
    return { ok: true, action: 'outline_geographic_area', label: data.label, kind: data.kind, rings: rings.length, source: data.source, sourceUrl: data.sourceUrl, notice: data.notice };
  }
  list() { return [...this.groups.values()].map(({ id, label, name, kind, geometry, createdAt }) => ({ id, label, name, kind, geometry, createdAt })); }
  clear() {
    ++this.generation;
    for (const group of this.groups.values()) { for (const entity of group.entities) this.viewer.entities.remove(entity); this.viewer.creditDisplay.removeStaticCredit(group.credit); }
    this.groups.clear(); this.viewer.scene.requestRender();
    return { ok: true, action: 'clear_geographic_outlines' };
  }
}
