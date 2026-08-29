#!/usr/bin/env node
import { readFile, mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';

const [, , inputPath, outputArg] = process.argv;
if (!inputPath) {
  console.error('Usage: node scripts/import-usps-city-state.mjs <licensed-normalized.csv> [output.json]');
  process.exit(2);
}
const outputPath = outputArg || '.gev-data/usps-city-aliases.json';

function csv(line) {
  const fields = []; let value = ''; let quoted = false;
  for (let i = 0; i < line.length; i++) {
    if (line[i] === '"') {
      if (quoted && line[i + 1] === '"') { value += '"'; i++; } else quoted = !quoted;
    } else if (line[i] === ',' && !quoted) { fields.push(value); value = ''; }
    else value += line[i];
  }
  fields.push(value); return fields;
}
const normalize = value => String(value || '').trim().toLowerCase().replace(/[^a-z0-9]+/g, '');
const text = (await readFile(inputPath, 'utf8')).replace(/^\uFEFF/, '');
const lines = text.split(/\r?\n/).filter(Boolean);
const headings = csv(lines.shift()).map((name) => normalize(name));
const col = aliases => aliases.map((name) => headings.indexOf(normalize(name))).find((index) => index >= 0);
const cityCol = col(['city', 'city_name', 'alias']);
const stateCol = col(['state', 'state_abbreviation', 'usps_state']);
const preferredCol = col(['preferred_city', 'preferred_name', 'default_city']);
const zipCol = col(['zip', 'zipcode', 'zip_code']);
const latCol = col(['latitude', 'lat']);
const lonCol = col(['longitude', 'lon', 'lng']);
if (cityCol === undefined || stateCol === undefined) throw new Error('CSV must contain city and state columns');

const publicPack = JSON.parse(await readFile(new URL('../src/data/local_data/census/us_places.json', import.meta.url), 'utf8'));
const publicByName = new Map(publicPack.cities.map((row) => [`${normalize(row[0])}:${normalize(row[7])}`, row]));
const output = new Map(); let skipped = 0;
for (const line of lines) {
  const row = csv(line);
  const city = String(row[cityCol] || '').trim();
  const state = String(row[stateCol] || '').trim().toUpperCase();
  const preferred = preferredCol === undefined ? city : String(row[preferredCol] || city).trim();
  const publicRow = publicByName.get(`${normalize(preferred)}:${normalize(state)}`)
    || publicByName.get(`${normalize(city)}:${normalize(state)}`);
  const latitude = latCol === undefined ? Number(publicRow?.[2]) : Number(row[latCol]);
  const longitude = lonCol === undefined ? Number(publicRow?.[1]) : Number(row[lonCol]);
  if (!city || !state || !Number.isFinite(latitude) || !Number.isFinite(longitude)) { skipped++; continue; }
  const key = `${normalize(city)}:${state}:${longitude.toFixed(4)}:${latitude.toFixed(4)}`;
  output.set(key, [city, longitude, latitude, Number(publicRow?.[3]) || 0, Number(publicRow?.[4]) || 10, 8, 0, state, String(row[zipCol] || '')]);
}

await mkdir(path.dirname(outputPath), { recursive: true });
await writeFile(outputPath, `${JSON.stringify({
  meta: {
    source: 'Private USPS City State Product normalized export',
    private: true,
    generatedBy: 'scripts/import-usps-city-state.mjs',
    note: 'Licensed source data is not included in or redistributed by this repository.',
  },
  cities: [...output.values()],
})}\n`, { mode: 0o600 });
console.log(`Staged ${output.size} private place aliases at ${path.resolve(outputPath)} (${skipped} rows lacked coordinates)`);
