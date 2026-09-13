let placePacksPromise = null;

async function loadPlacePacks() {
  if (!placePacksPromise) {
    placePacksPromise = (async () => {
      // Unit tests intentionally install a small `window` stub around browser
      // flows, so Node detection must not depend on window being absent.
      const isNode = typeof process !== 'undefined' && !!process.versions?.node;
      if (isNode) {
        const { readFile } = await import(/* @vite-ignore */ 'node:fs/promises');
        const [naturalEarthCities, censusPlaces] = await Promise.all([
          readFile(new URL('./local_data/natural_earth/cities.json', import.meta.url), 'utf8').then(JSON.parse),
          readFile(new URL('./local_data/census/us_places.json', import.meta.url), 'utf8').then(JSON.parse),
        ]);
        return { naturalEarthCities, censusPlaces };
      }
      const [naturalModule, censusModule] = await Promise.all([
        import('./local_data/natural_earth/cities.json'),
        import('./local_data/census/us_places.json'),
      ]);
      return {
        naturalEarthCities: naturalModule.default || naturalModule,
        censusPlaces: censusModule.default || censusModule,
      };
    })().catch((error) => {
      placePacksPromise = null;
      throw error;
    });
  }
  return placePacksPromise;
}

const STATE_NAMES = Object.freeze({
  alabama: 'AL', alaska: 'AK', arizona: 'AZ', arkansas: 'AR', california: 'CA', colorado: 'CO',
  connecticut: 'CT', delaware: 'DE', florida: 'FL', georgia: 'GA', hawaii: 'HI', idaho: 'ID',
  illinois: 'IL', indiana: 'IN', iowa: 'IA', kansas: 'KS', kentucky: 'KY', louisiana: 'LA',
  maine: 'ME', maryland: 'MD', massachusetts: 'MA', michigan: 'MI', minnesota: 'MN',
  mississippi: 'MS', missouri: 'MO', montana: 'MT', nebraska: 'NE', nevada: 'NV',
  'new hampshire': 'NH', 'new jersey': 'NJ', 'new mexico': 'NM', 'new york': 'NY',
  'north carolina': 'NC', 'north dakota': 'ND', ohio: 'OH', oklahoma: 'OK', oregon: 'OR',
  pennsylvania: 'PA', 'rhode island': 'RI', 'south carolina': 'SC', 'south dakota': 'SD',
  tennessee: 'TN', texas: 'TX', utah: 'UT', vermont: 'VT', virginia: 'VA', washington: 'WA',
  'west virginia': 'WV', wisconsin: 'WI', wyoming: 'WY',
  'district of columbia': 'DC', 'washington dc': 'DC', 'puerto rico': 'PR',
});

const STATE_CODES = new Set(Object.values(STATE_NAMES));
const STATE_CODE_NAMES = new Map(Object.entries(STATE_NAMES).map(([name, code]) => [code, name]));
const CONTINENTS = new Set(['africa', 'antarctica', 'asia', 'europe', 'north america', 'south america', 'oceania']);

function normalize(value) {
  return String(value || '')
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

function stateCode(value) {
  const normalized = normalize(value).replace(/\b(?:usa|united states(?: of america)?)\b/g, '').trim();
  if (STATE_NAMES[normalized]) return STATE_NAMES[normalized];
  const upper = normalized.toUpperCase();
  return STATE_CODES.has(upper) ? upper : null;
}

function titleCase(value) {
  return String(value || '').replace(/\b\w/g, (letter) => letter.toUpperCase());
}

/** Identify explicit administrative asks while keeping the default lookup broad. */
export function localBoundaryQuery(query) {
  const raw = String(query || '').trim();
  if (!raw || /\d/.test(raw)) return null;
  const withoutArticle = raw.replace(/^the\s+/i, '');
  const explicit = /^(state|country|territory|continent|province)\s+(?:of\s+)?(.+)$/i.exec(withoutArticle);
  if (explicit) {
    const requested = explicit[1].toLowerCase();
    return {
      name: explicit[2].trim(),
      kind: requested === 'province' ? 'state' : requested,
    };
  }
  const code = stateCode(withoutArticle);
  if (code) return { name: titleCase(STATE_CODE_NAMES.get(code)), kind: 'state' };
  const normalized = normalize(withoutArticle);
  if (CONTINENTS.has(normalized)) return { name: titleCase(normalized), kind: 'continent' };
  return { name: withoutArticle, kind: 'auto' };
}

/** Parse exact city asks without mistaking a street address for a city name. */
export function parseLocalCityQuery(query) {
  const cleaned = String(query || '').trim().replace(/^city of\s+/i, '');
  if (!cleaned || /\d/.test(cleaned)) return null;
  const commaParts = cleaned.split(',').map((part) => part.trim()).filter(Boolean);
  let city = commaParts[0] || '';
  let state = commaParts.length > 1 ? stateCode(commaParts[1]) : null;

  if (commaParts.length === 1) {
    const normalized = normalize(cleaned)
      .replace(/\b(?:usa|united states(?: of america)?)\b/g, '')
      .trim();
    const suffixes = [
      ...Object.entries(STATE_NAMES).map(([name, code]) => [name, code]),
      ...[...STATE_CODES].map((code) => [code.toLowerCase(), code]),
    ].sort((a, b) => b[0].length - a[0].length);
    const suffix = suffixes.find(([name]) => normalized.endsWith(` ${name}`));
    if (suffix) {
      state = suffix[1];
      city = normalized.slice(0, -(suffix[0].length + 1));
    } else {
      city = normalized;
    }
  }

  const name = normalize(city);
  return name ? { name, state } : null;
}

function wrappedLongitudeDelta(a, b) {
  const raw = Math.abs(a - b) % 360;
  return Math.min(raw, 360 - raw);
}

function distanceScore(row, latitude, longitude) {
  if (!Number.isFinite(latitude) || !Number.isFinite(longitude)) return 0;
  const lonScale = Math.max(0.1, Math.cos((latitude * Math.PI) / 180));
  return Math.hypot(Number(row[2]) - latitude, wrappedLongitudeDelta(Number(row[1]), longitude) * lonScale);
}

function localCityResult(row) {
  const [name, longitude, latitude, population, , , , state] = row;
  const pop = Math.max(0, Number(population) || 0);
  const latitudeRadius = pop >= 1_000_000 ? 0.35 : pop >= 100_000 ? 0.22 : pop >= 20_000 ? 0.13 : 0.075;
  const longitudeRadius = Math.min(0.8, latitudeRadius / Math.max(0.3, Math.cos((latitude * Math.PI) / 180)));
  return {
    formatted_address: state ? `${name}, ${state}, USA` : name,
    types: ['locality', 'political'],
    geometry: {
      location: { lat: latitude, lng: longitude },
      viewport: {
        southwest: { lat: latitude - latitudeRadius, lng: longitude - longitudeRadius },
        northeast: { lat: latitude + latitudeRadius, lng: longitude + longitudeRadius },
      },
    },
    source: state ? 'U.S. Census Bureau' : 'Natural Earth',
  };
}

/** Resolve an exact bundled city name without a network request. */
export async function resolveLocalCity(query, { latitude = null, longitude = null } = {}) {
  const parsed = parseLocalCityQuery(query);
  if (!parsed) return null;
  const { naturalEarthCities, censusPlaces } = await loadPlacePacks();
  const censusRows = Array.isArray(censusPlaces?.cities) ? censusPlaces.cities : [];
  const naturalRows = Array.isArray(naturalEarthCities?.cities) ? naturalEarthCities.cities : [];
  let matches = censusRows.filter((row) => normalize(row?.[0]) === parsed.name
    && (!parsed.state || String(row?.[7] || '').toUpperCase() === parsed.state));
  if (!matches.length && !parsed.state) {
    matches = naturalRows.filter((row) => normalize(row?.[0]) === parsed.name);
  } else if (!parsed.state) {
    matches.push(...naturalRows.filter((row) => normalize(row?.[0]) === parsed.name));
  }
  if (!matches.length) return null;
  matches.sort((a, b) => {
    const populationDifference = (Number(b?.[3]) || 0) - (Number(a?.[3]) || 0);
    if (populationDifference) return populationDifference;
    return distanceScore(a, latitude, longitude) - distanceScore(b, latitude, longitude);
  });
  return localCityResult(matches[0]);
}

function longitudeBounds(longitudes) {
  const values = [...new Set(longitudes.map((value) => ((value % 360) + 360) % 360))].sort((a, b) => a - b);
  if (!values.length) return null;
  if (values.length === 1) return { west: values[0], east: values[0], center: values[0] };
  let largestGap = -1;
  let gapIndex = 0;
  for (let i = 0; i < values.length; i++) {
    const next = i === values.length - 1 ? values[0] + 360 : values[i + 1];
    const gap = next - values[i];
    if (gap > largestGap) { largestGap = gap; gapIndex = i; }
  }
  const start = values[(gapIndex + 1) % values.length];
  let end = values[gapIndex];
  if (end < start) end += 360;
  const signed = (value) => {
    const wrapped = ((value + 180) % 360 + 360) % 360 - 180;
    return Object.is(wrapped, -0) ? 0 : wrapped;
  };
  return { west: signed(start), east: signed(end), center: signed((start + end) / 2) };
}

/** Derive a dateline-safe framing box from a bundled GeoJSON boundary. */
export function boundaryViewport(geometry) {
  const latitudes = [];
  const longitudes = [];
  const visit = (value) => {
    if (!Array.isArray(value)) return;
    if (value.length >= 2 && Number.isFinite(value[0]) && Number.isFinite(value[1])) {
      longitudes.push(Number(value[0]));
      latitudes.push(Number(value[1]));
      return;
    }
    for (const child of value) visit(child);
  };
  visit(geometry?.coordinates);
  const lon = longitudeBounds(longitudes);
  if (!lon || !latitudes.length) return null;
  const south = Math.min(...latitudes);
  const north = Math.max(...latitudes);
  if (![south, north].every(Number.isFinite) || south >= north) return null;
  return {
    center: { lat: (south + north) / 2, lng: lon.center },
    viewport: {
      southwest: { lat: south, lng: lon.west },
      northeast: { lat: north, lng: lon.east },
    },
  };
}

/** Resolve states, countries, territories and continents from the server's bundled Natural Earth pack. */
export async function resolveLocalBoundary(query, { fetchImpl = globalThis.fetch } = {}) {
  const parsed = localBoundaryQuery(query);
  if (!parsed || typeof fetchImpl !== 'function') return null;
  try {
    const params = new URLSearchParams({ name: parsed.name, kind: parsed.kind });
    const response = await fetchImpl(`/api/geography/boundary?${params}`);
    if (!response.ok) return null;
    const data = await response.json();
    if (!data?.matched || !data.geometry) return null;
    const frame = boundaryViewport(data.geometry);
    if (!frame) return null;
    const regionType = data.kind === 'country' || data.kind === 'continent'
      ? 'country'
      : 'administrative_area_level_1';
    return {
      formatted_address: data.label || parsed.name,
      types: [regionType, 'political'],
      geometry: {
        location: frame.center,
        viewport: frame.viewport,
        bounds: frame.viewport,
      },
      source: data.source || 'Natural Earth',
    };
  } catch {
    return null;
  }
}
