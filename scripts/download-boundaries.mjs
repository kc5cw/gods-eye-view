/** Public, non-secret deployment data. Run once; not on every place lookup. */
import { mkdir, writeFile, rename } from 'node:fs/promises';
import { createHash } from 'node:crypto';
const base = 'https://raw.githubusercontent.com/nvkelso/natural-earth-vector/master/geojson/';
await mkdir('.gev-data', { recursive: true });
for (const [name, file] of Object.entries({ 'map-units': 'ne_50m_admin_0_map_units.geojson', states: 'ne_10m_admin_1_states_provinces.geojson', regions: 'ne_10m_geography_regions_polys.geojson' })) {
  const response = await fetch(base + file, { signal: AbortSignal.timeout(90_000) });
  if (!response.ok) throw new Error(`Natural Earth HTTP ${response.status}`);
  const text = await response.text();
  if (text.length > 60_000_000) throw new Error('Boundary file exceeds size limit');
  const data = JSON.parse(text);
  if (data.type !== 'FeatureCollection' || !data.features?.length) throw new Error('Invalid boundary dataset');
  await writeFile(`.gev-data/${name}.geojson.tmp`, text);
  await rename(`.gev-data/${name}.geojson.tmp`, `.gev-data/${name}.geojson`);
  console.log(name, data.features.length, 'features', createHash('sha256').update(text).digest('hex'));
}
