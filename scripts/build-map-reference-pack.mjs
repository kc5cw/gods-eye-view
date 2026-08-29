#!/usr/bin/env node
import { readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';

const [, , countriesPath, statesPath, outputArg] = process.argv;
if (!countriesPath || !statesPath) {
  console.error('Usage: node scripts/build-map-reference-pack.mjs <countries.geojson> <states.geojson> [output.json]');
  process.exit(2);
}
const outputPath = outputArg || 'src/data/local_data/natural_earth/map_reference.json';
const COMMIT = 'ca96624a56bd078437bca8184e78163e5039ad19';

const sq = value => value * value;
function pointSegmentDistanceSq(point, start, end) {
  const dx = end[0] - start[0];
  const dy = end[1] - start[1];
  if (!dx && !dy) return sq(point[0] - start[0]) + sq(point[1] - start[1]);
  const t = Math.max(0, Math.min(1, ((point[0] - start[0]) * dx + (point[1] - start[1]) * dy) / (dx * dx + dy * dy)));
  return sq(point[0] - (start[0] + t * dx)) + sq(point[1] - (start[1] + t * dy));
}

function simplifyOpen(points, toleranceSq) {
  if (points.length <= 2) return points;
  const keep = new Uint8Array(points.length); keep[0] = 1; keep[points.length - 1] = 1;
  const stack = [[0, points.length - 1]];
  while (stack.length) {
    const [start, end] = stack.pop();
    let furthest = -1; let max = toleranceSq;
    for (let i = start + 1; i < end; i++) {
      const distance = pointSegmentDistanceSq(points[i], points[start], points[end]);
      if (distance > max) { max = distance; furthest = i; }
    }
    if (furthest >= 0) { keep[furthest] = 1; stack.push([start, furthest], [furthest, end]); }
  }
  return points.filter((_point, index) => keep[index]);
}

function compactRing(input, tolerance = 0.02) {
  if (!Array.isArray(input) || input.length < 4) return null;
  const raw = input.slice(0, -1);
  const unwrapped = [];
  for (const point of raw) {
    let lon = Number(point[0]); const lat = Number(point[1]);
    if (!Number.isFinite(lon) || !Number.isFinite(lat)) continue;
    if (unwrapped.length) {
      while (lon - unwrapped.at(-1)[0] > 180) lon -= 360;
      while (lon - unwrapped.at(-1)[0] < -180) lon += 360;
    }
    unwrapped.push([lon, lat]);
  }
  if (unwrapped.length < 3) return null;
  let split = 1; let farthest = -1;
  for (let i = 1; i < unwrapped.length; i++) {
    const distance = sq(unwrapped[i][0] - unwrapped[0][0]) + sq(unwrapped[i][1] - unwrapped[0][1]);
    if (distance > farthest) { farthest = distance; split = i; }
  }
  const first = simplifyOpen(unwrapped.slice(0, split + 1), tolerance * tolerance);
  const second = simplifyOpen([...unwrapped.slice(split), unwrapped[0]], tolerance * tolerance);
  const joined = [...first, ...second.slice(1, -1)].map(([lon, lat]) => [
    Math.round((((lon + 180) % 360 + 360) % 360 - 180) * 1000) / 1000,
    Math.round(lat * 1000) / 1000,
  ]);
  if (joined.length < 3) return null;
  joined.push([...joined[0]]);
  return joined;
}

function geometryPaths(geometry) {
  const polygons = geometry?.type === 'Polygon' ? [geometry.coordinates]
    : geometry?.type === 'MultiPolygon' ? geometry.coordinates : [];
  return polygons.flatMap((polygon) => polygon.map((ring) => compactRing(ring)).filter(Boolean));
}

const countriesGeo = JSON.parse(await readFile(countriesPath, 'utf8'));
const statesGeo = JSON.parse(await readFile(statesPath, 'utf8'));
const countries = countriesGeo.features.map(({ properties: p, geometry }) => [
  p.NAME_EN || p.NAME || p.ADMIN,
  Number(p.LABEL_X), Number(p.LABEL_Y), Number(p.MIN_LABEL ?? p.MIN_ZOOM ?? 1.7),
  Number(p.LABELRANK ?? 6), Number(p.POP_EST ?? 0), geometryPaths(geometry),
]).filter((row) => row[0] && Number.isFinite(row[1]) && Number.isFinite(row[2]) && row[6].length);
const states = statesGeo.features.map(({ properties: p, geometry }) => [
  p.name_en || p.name, p.admin || '', Number(p.longitude), Number(p.latitude),
  Number(p.min_zoom ?? p.min_label ?? 4), Number(p.labelrank ?? 8), geometryPaths(geometry),
]).filter((row) => row[0] && Number.isFinite(row[2]) && Number.isFinite(row[3]) && row[6].length);

const pack = {
  meta: {
    source: 'Natural Earth 1:50m Cultural Vectors',
    commit: COMMIT,
    countries: 'ne_50m_admin_0_countries.geojson',
    states: 'ne_50m_admin_1_states_provinces.geojson',
    license: 'public domain',
    simplificationToleranceDegrees: 0.02,
    coordinatePrecisionDegrees: 0.001,
    generatedBy: 'scripts/build-map-reference-pack.mjs',
  },
  countries,
  states,
};
await writeFile(outputPath, `${JSON.stringify(pack)}\n`);
console.log(`Wrote ${countries.length} countries and ${states.length} states/provinces to ${path.resolve(outputPath)}`);
