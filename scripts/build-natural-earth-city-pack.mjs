import { readFile, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';

const SOURCE_COMMIT = 'ca96624a56bd078437bca8184e78163e5039ad19';
const inputPath = process.argv[2];
const outputPath = process.argv[3]
  || resolve('src/data/local_data/natural_earth/cities.json');

if (!inputPath) {
  throw new Error('Usage: node scripts/build-natural-earth-city-pack.mjs <Natural Earth GeoJSON> [output]');
}

const source = JSON.parse(await readFile(resolve(inputPath), 'utf8'));
const cities = [];

for (const feature of source.features || []) {
  const properties = feature?.properties || {};
  const coordinates = feature?.geometry?.type === 'Point' ? feature.geometry.coordinates : null;
  const longitude = Number(coordinates?.[0]);
  const latitude = Number(coordinates?.[1]);
  const name = String(properties.NAME_EN || properties.NAMEASCII || properties.NAME || '')
    .normalize('NFKC')
    .replace(/\s+/g, ' ')
    .trim();
  if (!name || !Number.isFinite(longitude) || !Number.isFinite(latitude)) continue;

  const featureClass = String(properties.FEATURECLA || '').toLowerCase();
  const capitalRank = Number(properties.ADM0CAP) > 0
    ? 2
    : featureClass.includes('capital') ? 1 : 0;
  cities.push([
    name,
    Number(longitude.toFixed(5)),
    Number(latitude.toFixed(5)),
    Math.max(0, Math.round(Number(properties.POP_MAX) || 0)),
    Number.isFinite(Number(properties.MIN_ZOOM)) ? Number(properties.MIN_ZOOM) : 12,
    Number.isFinite(Number(properties.LABELRANK)) ? Number(properties.LABELRANK) : 10,
    capitalRank,
  ]);
}

const pack = {
  meta: {
    source: 'Natural Earth 10m populated places',
    repository: 'https://github.com/nvkelso/natural-earth-vector',
    commit: SOURCE_COMMIT,
    license: 'public domain',
    schema: '[name,longitude,latitude,population,minZoom,labelRank,capitalRank]',
    curation: 'valid named points; coordinates rounded to 5 decimals; English display name with ASCII fallback; all populated-place records retained',
  },
  cities,
};

await writeFile(resolve(outputPath), JSON.stringify(pack));
console.log(`Wrote ${cities.length} cities to ${resolve(outputPath)}`);
