import * as Cesium from 'cesium';
import {
  clearOverlaySource,
  setOverlayEntries,
  setOverlaySourceVisible,
} from '../overlays/worldOverlay.js';

export const CITY_LABELS_LAYER_ID = 'city-labels';
export const CITY_LABELS_OVERLAY_SOURCE_ID = 'city-labels';
export const CITY_LABELS_COHORT_LIMIT = 420;
export const CITY_LABELS_COLLISION_CAPACITY = 72;

const DEFAULT_OVERLAY_HOST = Object.freeze({
  clearSource: clearOverlaySource,
  setEntries: setOverlayEntries,
  setVisible: setOverlaySourceVisible,
});

let cityPackPromise = null;

async function loadBundledCities() {
  if (!cityPackPromise) {
    cityPackPromise = (async () => {
      const isNode = typeof process !== 'undefined' && !!process.versions?.node
        && typeof window === 'undefined';
      if (isNode) {
        const { readFile } = await import(/* @vite-ignore */ 'node:fs/promises');
        const file = new URL('./local_data/natural_earth/cities.json', import.meta.url);
        return JSON.parse(await readFile(file, 'utf8')).cities || [];
      }
      const module = await import('./local_data/natural_earth/cities.json');
      return (module.default || module).cities || [];
    })().catch((error) => {
      cityPackPromise = null;
      throw error;
    });
  }
  return cityPackPromise;
}

/** Approximate a web-map label zoom from camera height above the ellipsoid. */
export function cityLabelZoomForHeight(heightM) {
  const height = Math.max(1_000, Number(heightM) || 18_000_000);
  // The +1 aligns Cesium's full-globe camera with Natural Earth's first
  // populated-place zoom tier, so major world cities remain available before
  // the user starts zooming while collision arbitration keeps the view sparse.
  return Math.max(1, Math.min(12, Math.log2(40_075_016 / (height * 1.5)) + 1));
}

function insideRectangle(longitude, latitude, rectangle) {
  if (!rectangle) return true;
  if (latitude < rectangle.south || latitude > rectangle.north) return false;
  return rectangle.west <= rectangle.east
    ? longitude >= rectangle.west && longitude <= rectangle.east
    : longitude >= rectangle.west || longitude <= rectangle.east;
}

function unpackCity(row) {
  if (!Array.isArray(row) || row.length < 7) return null;
  const [name, longitude, latitude, population, minZoom, labelRank, capitalRank] = row;
  if (!String(name || '').trim() || !Number.isFinite(longitude) || !Number.isFinite(latitude)) return null;
  return {
    name: String(name).slice(0, 80),
    longitude,
    latitude,
    population: Math.max(0, Number(population) || 0),
    minZoom: Math.max(0, Number(minZoom) || 12),
    labelRank: Math.max(0, Number(labelRank) || 10),
    capitalRank: Math.max(0, Math.min(2, Number(capitalRank) || 0)),
  };
}

/**
 * Select a bounded, viewport-relevant city cohort from the Natural Earth pack.
 * The pack's own cartographic MIN_ZOOM is authoritative; population/capital
 * status only break ties after a place becomes eligible.
 */
export function selectCityLabelRecords(rows, {
  heightM,
  rectangle = null,
  maxEntries = CITY_LABELS_COHORT_LIMIT,
} = {}) {
  const zoom = cityLabelZoomForHeight(heightM);
  const cap = Math.max(0, Math.min(CITY_LABELS_COHORT_LIMIT, Math.floor(Number(maxEntries) || 0)));
  if (!Array.isArray(rows) || cap === 0) return [];
  const candidates = [];
  for (const row of rows) {
    const city = unpackCity(row);
    if (!city || city.minZoom > zoom + 0.2 || !insideRectangle(city.longitude, city.latitude, rectangle)) continue;
    city.priority = Math.round(
      (14 - city.minZoom) * 100_000
      + city.capitalRank * 25_000
      + Math.log10(city.population + 1) * 1_000
      - city.labelRank * 10,
    );
    candidates.push(city);
  }
  return candidates.sort((a, b) => b.priority - a.priority
    || b.population - a.population
    || a.name.localeCompare(b.name)).slice(0, cap);
}

export function cityOverlayEntry(city) {
  return {
    id: `${city.name}:${city.longitude}:${city.latitude}`,
    position: Cesium.Cartesian3.fromDegrees(city.longitude, city.latitude, 40),
    variant: 'label',
    title: city.name,
    accent: city.capitalRank ? '#2ee7ff' : '#9adfff',
    priority: city.priority,
    collisionGroup: 'ambient-label',
    paintLane: 'ambient-label',
    interactive: false,
    edgeFade: 'keyhole',
    horizonCull: true,
    terrainOcclusion: false,
    stateless: true,
    gapPx: 8,
    verticalOnly: true,
    placement: 'above',
  };
}

function viewRectangleDegrees(viewer) {
  const rectangle = viewer?.camera?.computeViewRectangle?.(viewer?.scene?.globe?.ellipsoid);
  if (!rectangle) return null;
  return {
    west: Cesium.Math.toDegrees(rectangle.west),
    south: Cesium.Math.toDegrees(rectangle.south),
    east: Cesium.Math.toDegrees(rectangle.east),
    north: Cesium.Math.toDegrees(rectangle.north),
  };
}

export function createCityLabelsLayer({
  overlayHost = DEFAULT_OVERLAY_HOST,
  loadCities = loadBundledCities,
} = {}) {
  let viewer = null;
  let enabled = false;
  let count = 0;
  let lastUpdate = null;
  let error = null;
  let removeMoveEnd = null;
  let generation = 0;

  const render = async () => {
    const myGeneration = ++generation;
    try {
      const rows = await loadCities();
      if (!enabled || myGeneration !== generation) return false;
      const selected = selectCityLabelRecords(rows, {
        heightM: viewer?.camera?.positionCartographic?.height,
        rectangle: viewRectangleDegrees(viewer),
      });
      overlayHost.setEntries(
        CITY_LABELS_OVERLAY_SOURCE_ID,
        selected.map(cityOverlayEntry),
        {
          cohortLimit: CITY_LABELS_COHORT_LIMIT,
          collisionCapacity: CITY_LABELS_COLLISION_CAPACITY,
          moving: false,
        },
      );
      count = selected.length;
      lastUpdate = Date.now();
      error = null;
      return true;
    } catch (caught) {
      if (myGeneration !== generation) return false;
      count = 0;
      error = caught?.message || 'City label data unavailable';
      overlayHost.clearSource(CITY_LABELS_OVERLAY_SOURCE_ID);
      return false;
    }
  };

  return {
    id: CITY_LABELS_LAYER_ID,
    name: 'City Labels',
    icon: '🏙️',
    source: 'Natural Earth',
    updateInterval: -1,
    init(nextViewer) {
      viewer = nextViewer;
      overlayHost.setVisible(CITY_LABELS_OVERLAY_SOURCE_ID, false);
    },
    async enable() {
      enabled = true;
      overlayHost.setVisible(CITY_LABELS_OVERLAY_SOURCE_ID, true);
      if (!removeMoveEnd && viewer?.camera?.moveEnd?.addEventListener) {
        removeMoveEnd = viewer.camera.moveEnd.addEventListener(() => { void render(); });
      }
      return render();
    },
    disable() {
      enabled = false;
      generation++;
      removeMoveEnd?.();
      removeMoveEnd = null;
      count = 0;
      overlayHost.clearSource(CITY_LABELS_OVERLAY_SOURCE_ID);
      overlayHost.setVisible(CITY_LABELS_OVERLAY_SOURCE_ID, false);
    },
    update: render,
    destroy() {
      this.disable();
      viewer = null;
      lastUpdate = null;
      error = null;
    },
    getStats() {
      return {
        count,
        lastUpdate,
        status: error ? 'degraded' : 'idle',
        stale: false,
        loadingLabel: error || `${count} visible city labels`,
      };
    },
  };
}

export default createCityLabelsLayer();
