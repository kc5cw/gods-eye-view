#!/usr/bin/env node
import { readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';

const [, , gazetteerPath, populationPath, outputArg] = process.argv;
if (!gazetteerPath || !populationPath) {
  console.error('Usage: node scripts/build-census-place-pack.mjs <2025_Gaz_place_national.txt> <sub-est2025.csv> [output.json]');
  process.exit(2);
}

const outputPath = outputArg || 'src/data/local_data/census/us_places.json';
const STATE_CAPITALS = new Map(Object.entries({
  AL:'Montgomery', AK:'Juneau', AZ:'Phoenix', AR:'Little Rock', CA:'Sacramento', CO:'Denver', CT:'Hartford', DE:'Dover', FL:'Tallahassee', GA:'Atlanta',
  HI:'Honolulu', ID:'Boise', IL:'Springfield', IN:'Indianapolis', IA:'Des Moines', KS:'Topeka', KY:'Frankfort', LA:'Baton Rouge', ME:'Augusta', MD:'Annapolis',
  MA:'Boston', MI:'Lansing', MN:'Saint Paul', MS:'Jackson', MO:'Jefferson City', MT:'Helena', NE:'Lincoln', NV:'Carson City', NH:'Concord', NJ:'Trenton',
  NM:'Santa Fe', NY:'Albany', NC:'Raleigh', ND:'Bismarck', OH:'Columbus', OK:'Oklahoma City', OR:'Salem', PA:'Harrisburg', RI:'Providence', SC:'Columbia',
  SD:'Pierre', TN:'Nashville', TX:'Austin', UT:'Salt Lake City', VT:'Montpelier', VA:'Richmond', WA:'Olympia', WV:'Charleston', WI:'Madison', WY:'Cheyenne', DC:'Washington',
}));

function parseCsvLine(line) {
  const fields = [];
  let value = '';
  let quoted = false;
  for (let i = 0; i < line.length; i++) {
    const char = line[i];
    if (char === '"') {
      if (quoted && line[i + 1] === '"') { value += '"'; i++; }
      else quoted = !quoted;
    } else if (char === ',' && !quoted) {
      fields.push(value); value = '';
    } else value += char;
  }
  fields.push(value);
  return fields;
}

function legalName(name) {
  return String(name || '')
    .replace(/\s+(city and borough|consolidated government \(balance\)|metropolitan government \(balance\)|unified government \(balance\)|municipality|borough|village|town|city|CDP)$/i, '')
    .trim();
}

function minZoom(population) {
  if (population >= 5_000_000) return 2.5;
  if (population >= 2_000_000) return 3;
  if (population >= 1_000_000) return 3.5;
  if (population >= 500_000) return 4;
  if (population >= 250_000) return 4.5;
  if (population >= 100_000) return 5.5;
  if (population >= 50_000) return 6.5;
  if (population >= 25_000) return 7;
  if (population >= 10_000) return 8;
  if (population >= 5_000) return 9;
  if (population >= 1_000) return 10;
  return 11;
}

const popText = await readFile(populationPath, 'utf8');
const popLines = popText.replace(/^\uFEFF/, '').split(/\r?\n/).filter(Boolean);
const popHeader = parseCsvLine(popLines.shift());
const popIndex = Object.fromEntries(popHeader.map((name, index) => [name, index]));
const populations = new Map();
for (const line of popLines) {
  const row = parseCsvLine(line);
  if (row[popIndex.SUMLEV] !== '162') continue;
  const key = `${row[popIndex.STATE]}${row[popIndex.PLACE]}`;
  populations.set(key, Math.max(0, Number(row[popIndex.POPESTIMATE2025]) || 0));
}

const gazText = await readFile(gazetteerPath, 'utf8');
const gazLines = gazText.replace(/^\uFEFF/, '').split(/\r?\n/).filter(Boolean);
const gazDelimiter = gazLines[0].includes('|') ? '|' : '\t';
const gazHeader = gazLines.shift().split(gazDelimiter).map((name) => name.trim());
const gazIndex = Object.fromEntries(gazHeader.map((name, index) => [name, index]));
const cities = [];
for (const line of gazLines) {
  const row = line.split(gazDelimiter);
  const geoid = String(row[gazIndex.GEOID] || '').trim();
  const state = String(row[gazIndex.USPS] || '').trim();
  const name = legalName(row[gazIndex.NAME]);
  const latitude = Number(row[gazIndex.INTPTLAT]);
  const longitude = Number(row[gazIndex.INTPTLONG]);
  if (!/^\d{7}$/.test(geoid) || !state || !name || !Number.isFinite(latitude) || !Number.isFinite(longitude)) continue;
  const population = populations.get(geoid) || 0;
  const capitalRank = STATE_CAPITALS.get(state)?.toLowerCase() === name.toLowerCase() ? (state === 'DC' ? 2 : 1) : 0;
  cities.push([name, longitude, latitude, population, Math.min(minZoom(population), capitalRank ? 5 : 12), capitalRank ? 2 : 7, capitalRank, state, geoid]);
}
cities.sort((a, b) => a[8].localeCompare(b[8]));

const pack = {
  meta: {
    source: 'U.S. Census Bureau 2025 Gazetteer Files and Vintage 2025 Population Estimates',
    gazetteer: '2025_Gaz_place_national.txt',
    population: 'sub-est2025.csv',
    geography: '2025 places for the 50 states, District of Columbia, and Puerto Rico',
    license: 'United States government public data',
    generatedBy: 'scripts/build-census-place-pack.mjs',
  },
  cities,
};
await writeFile(outputPath, `${JSON.stringify(pack)}\n`);
console.log(`Wrote ${cities.length} Census places to ${path.resolve(outputPath)}`);
