// Shared WGS84 coordinate validation and antimeridian-safe surface line segments.
export function splitDateline(points) {
  const result = []; let line = [];
  for (const p of points) {
    if (!Array.isArray(p) || !Number.isFinite(p[0]) || !Number.isFinite(p[1]) || Math.abs(p[0]) > 180 || Math.abs(p[1]) > 90) { if (line.length > 1) result.push(line); line = []; continue; }
    const last = line.at(-1);
    if (last && Math.abs(p[0] - last[0]) > 180) {
      const lon = p[0] + (p[0] > last[0] ? -360 : 360), edge = last[0] > 0 ? 180 : -180;
      const lat = last[1] + (p[1] - last[1]) * (edge - last[0]) / (lon - last[0]);
      line.push([edge, lat]); result.push(line); line = [[-edge, lat]];
    }
    line.push(p);
  }
  if (line.length > 1) result.push(line);
  return result;
}
export function geometryRings(geometry) {
  const rings = geometry?.type === 'Polygon' ? geometry.coordinates : geometry?.type === 'MultiPolygon' ? geometry.coordinates.flat() : [];
  if (!rings.length || rings.some(r => !Array.isArray(r) || r.length < 4 || r.some(p => !Array.isArray(p) || !Number.isFinite(p[0]) || !Number.isFinite(p[1]) || Math.abs(p[0]) > 180 || Math.abs(p[1]) > 90) || r[0][0] !== r.at(-1)[0] || r[0][1] !== r.at(-1)[1])) throw new Error('Source did not return a complete polygon boundary');
  if (rings.reduce((n, r) => n + r.length, 0) > 300_000) throw new Error('Boundary too detailed to display safely');
  return rings;
}
