import { geometryRings } from './geoMath.js';

const norm = value => String(value || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
const wrap = lon => ((lon + 540) % 360) - 180;
export function maidenhead(latitude, longitude) {
  if (![latitude, longitude].every(Number.isFinite) || Math.abs(latitude) > 90 || Math.abs(longitude) > 180) throw new Error('Invalid grid coordinates');
  const x = wrap(longitude) + 180, y = Math.min(latitude + 90, 180 - 1e-10);
  const letter = (n, lower = false) => String.fromCharCode((lower ? 97 : 65) + Math.floor(n));
  return letter(x / 20) + letter(y / 10) + Math.floor(x % 20 / 2) + Math.floor(y % 10) + letter(x % 2 * 12, true) + letter(y % 1 * 24, true);
}

/** Return the geographic centre of a 2/4/6/8/10-character Maidenhead locator. */
export function maidenheadCenter(locator) {
  const grid = String(locator || '').trim().toUpperCase();
  if (!/^[A-R]{2}(?:[0-9]{2}(?:[A-X]{2}(?:[0-9]{2}(?:[A-X]{2})?)?)?)?$/.test(grid)) throw new Error('Invalid Maidenhead locator');
  let longitude = -180 + (grid.charCodeAt(0) - 65) * 20;
  let latitude = -90 + (grid.charCodeAt(1) - 65) * 10;
  let width = 20, height = 10;
  if (grid.length >= 4) { longitude += Number(grid[2]) * 2; latitude += Number(grid[3]); width = 2; height = 1; }
  if (grid.length >= 6) { longitude += (grid.charCodeAt(4) - 65) / 12; latitude += (grid.charCodeAt(5) - 65) / 24; width = 1 / 12; height = 1 / 24; }
  if (grid.length >= 8) { longitude += Number(grid[6]) / 120; latitude += Number(grid[7]) / 240; width = 1 / 120; height = 1 / 240; }
  if (grid.length >= 10) { longitude += (grid.charCodeAt(8) - 65) / 2880; latitude += (grid.charCodeAt(9) - 65) / 5760; width = 1 / 2880; height = 1 / 5760; }
  return { latitude: latitude + height / 2, longitude: longitude + width / 2, locator: grid };
}
function unwrap(ring, reference = ring[0][0]) {
  let last = reference;
  return ring.map(([lon, lat]) => { while (lon - last > 180) lon -= 360; while (lon - last < -180) lon += 360; last = lon; return [lon, lat]; });
}
function inRing([x, y], ring) {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const a = ring[i], b = ring[j];
    if ((a[1] > y) !== (b[1] > y) && x < (b[0] - a[0]) * (y - a[1]) / (b[1] - a[1]) + a[0]) inside = !inside;
  }
  return inside;
}
export function pointInArea(point, geometry) {
  geometryRings(geometry);
  const polygons = geometry.type === 'Polygon' ? [geometry.coordinates] : geometry.coordinates;
  return polygons.some(p => {
    const outer = unwrap(p[0]), x = outer[0][0] + wrap(point[0] - outer[0][0]);
    return inRing([x, point[1]], outer) && !p.slice(1).some(r => inRing([x, point[1]], unwrap(r, outer[0][0])));
  });
}
export function representativePoint(geometry) {
  geometryRings(geometry);
  const polygons = (geometry.type === 'Polygon' ? [geometry.coordinates] : geometry.coordinates).map(p => {
    const outer = unwrap(p[0]);
    const area = Math.abs(outer.reduce((sum, a, i) => { const b = outer[(i + 1) % outer.length]; return sum + a[0] * b[1] - b[0] * a[1]; }, 0));
    return { rings: [outer, ...p.slice(1).map(r => unwrap(r, outer[0][0]))], area };
  }).sort((a, b) => b.area - a.area);
  for (const { rings } of polygons) {
    const low = rings[0].reduce((n, p) => Math.min(n, p[1]), 90), high = rings[0].reduce((n, p) => Math.max(n, p[1]), -90);
    let best = null;
    // Scanlines avoid the centroid-in-a-hole/outside-a-concave-polygon problem.
    for (let j = 1; j <= 31; j++) {
      const y = low + (high - low) * j / 32, xs = [];
      for (const ring of rings) for (let i = 1; i < ring.length; i++) {
        const a = ring[i - 1], b = ring[i];
        if ((a[1] > y) !== (b[1] > y)) xs.push(a[0] + (b[0] - a[0]) * (y - a[1]) / (b[1] - a[1]));
      }
      xs.sort((a, b) => a - b);
      for (let i = 0; i + 1 < xs.length; i++) {
        const x = (xs[i] + xs[i + 1]) / 2, width = xs[i + 1] - xs[i];
        const score = width * (1 - Math.abs(j - 16) / 64);
        if (score > (best?.score || 0) && inRing([x, y], rings[0]) && !rings.slice(1).some(r => inRing([x, y], r))) best = { point: [wrap(x), y], score };
      }
    }
    if (best && pointInArea(best.point, geometry)) return best.point;
  }
  throw new Error('Could not choose a point inside this outline. Enter station coordinates.');
}
export function addressCandidates(features) {
  return features.filter(f => f.geometry?.type === 'Point' && f.geometry.coordinates?.length >= 2).flatMap(f => {
    const [longitude, latitude] = f.geometry.coordinates, p = f.properties || {};
    if (![longitude, latitude].every(Number.isFinite) || Math.abs(longitude) > 180 || Math.abs(latitude) > 90) return [];
    const street = [p.housenumber, p.street].filter(Boolean).join(' ');
    const label = [...new Set([p.name, street, p.city, p.state, p.postcode, p.country].filter(Boolean))].join(', ');
    if (!label) return [];
    return [{ longitude, latitude, label, name: String(p.name || ''), house: String(p.housenumber || ''), source: 'Photon / © OpenStreetMap contributors' }];
  }).filter((p, i, a) => !a.slice(0, i).some(o => Math.abs(o.latitude - p.latitude) < .0001 && Math.abs(o.longitude - p.longitude) < .0001));
}
export function chooseAddress(candidates, query) {
  const q = norm(query), number = q.match(/^\d+[a-z]?\b/)?.[0];
  const words = s => norm(s).split(' ').map(w => ({ st: 'street', rd: 'road', ave: 'avenue', blvd: 'boulevard', ln: 'lane', dr: 'drive', n: 'north', s: 'south', e: 'east', w: 'west', co: 'colorado' })[w] || w);
  // A returned street/city center must not masquerade as a numbered address.
  const eligible = candidates.filter(c => (!number || norm(c.house) === number) && words(query).every(w => words(c.label).includes(w)));
  const exact = eligible.filter(c => norm(c.label) === q);
  if (exact.length === 1) return exact[0];
  const named = eligible.filter(c => norm(c.name) === norm(query.split(',')[0]));
  if (!number && named.length === 1) return named[0];
  if (eligible.length === 1) return eligible[0];
  return null;
}
