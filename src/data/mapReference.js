import * as Cesium from 'cesium';
import { cityLabelZoomForHeight } from './cityLabels.js';
import {
  clearOverlaySource,
  setOverlayEntries,
  setOverlaySourceVisible,
} from '../overlays/worldOverlay.js';

export const MAP_REFERENCE_LAYER_ID = 'map-reference';
export const MAP_REFERENCE_OVERLAY_SOURCE_ID = 'map-reference-labels';
export const MAP_REFERENCE_LABEL_LIMIT = 180;

const DEFAULT_OVERLAY_HOST = Object.freeze({
  clearSource: clearOverlaySource,
  setEntries: setOverlayEntries,
  setVisible: setOverlaySourceVisible,
});

let packPromise = null;
async function loadBundledMapReference() {
  if (!packPromise) {
    packPromise = (async () => {
      const isNode = typeof process !== 'undefined' && !!process.versions?.node && typeof window === 'undefined';
      if (isNode) {
        const { readFile } = await import(/* @vite-ignore */ 'node:fs/promises');
        return JSON.parse(await readFile(new URL('./local_data/natural_earth/map_reference.json', import.meta.url), 'utf8'));
      }
      const module = await import('./local_data/natural_earth/map_reference.json');
      return module.default || module;
    })().catch((error) => { packPromise = null; throw error; });
  }
  return packPromise;
}

function insideRectangle(longitude, latitude, rectangle) {
  if (!rectangle) return true;
  if (latitude < rectangle.south || latitude > rectangle.north) return false;
  return rectangle.west <= rectangle.east
    ? longitude >= rectangle.west && longitude <= rectangle.east
    : longitude >= rectangle.west || longitude <= rectangle.east;
}

function viewRectangleDegrees(viewer) {
  const rectangle = viewer?.camera?.computeViewRectangle?.(viewer?.scene?.globe?.ellipsoid);
  if (!rectangle) return null;
  return {
    west: Cesium.Math.toDegrees(rectangle.west), south: Cesium.Math.toDegrees(rectangle.south),
    east: Cesium.Math.toDegrees(rectangle.east), north: Cesium.Math.toDegrees(rectangle.north),
  };
}

export function selectMapReferenceLabels(pack, { heightM, rectangle = null, maxEntries = MAP_REFERENCE_LABEL_LIMIT } = {}) {
  const zoom = cityLabelZoomForHeight(heightM);
  const candidates = [];
  for (const row of pack?.countries || []) {
    const [name, longitude, latitude, minZoom, rank, population] = row;
    if (Number(minZoom) > zoom + 0.3 || !insideRectangle(longitude, latitude, rectangle)) continue;
    candidates.push({
      id: `country:${name}`, name, longitude, latitude, kind: 'country',
      priority: Math.round(3_000_000 + (12 - Number(minZoom)) * 20_000 + Math.log10(Number(population) + 1) * 1_000 - Number(rank) * 10),
    });
  }
  if (zoom >= 3.2) {
    for (const row of pack?.states || []) {
      const [name, country, longitude, latitude, minZoom, rank] = row;
      if (Number(minZoom) > zoom + 0.7 || !insideRectangle(longitude, latitude, rectangle)) continue;
      candidates.push({
        id: `state:${country}:${name}`, name, longitude, latitude, kind: 'state',
        priority: Math.round(2_000_000 + (12 - Number(minZoom)) * 20_000 - Number(rank) * 10),
      });
    }
  }
  return candidates.sort((a, b) => b.priority - a.priority || a.name.localeCompare(b.name)).slice(0, maxEntries);
}

function overlayEntry(label) {
  return {
    id: label.id,
    position: Cesium.Cartesian3.fromDegrees(label.longitude, label.latitude, label.kind === 'country' ? 18_000 : 12_000),
    variant: 'label', title: label.name,
    accent: label.kind === 'country' ? '#50f2ff' : '#b5e8ff',
    priority: label.priority, collisionGroup: 'ambient-label', paintLane: 'ambient-label',
    interactive: false, edgeFade: 'keyhole', horizonCull: true, terrainOcclusion: false,
    stateless: true, gapPx: 8, verticalOnly: true, placement: 'above',
  };
}

function createLineCollection(viewer, rows, { color, width, height }) {
  const collection = viewer.scene.primitives.add(new Cesium.PolylineCollection());
  const material = Cesium.Material.fromType('Color', { color });
  for (const row of rows) {
    for (const path of row[6] || []) {
      if (path.length < 2) continue;
      collection.add({
        positions: path.map(([longitude, latitude]) => Cesium.Cartesian3.fromDegrees(longitude, latitude, height)),
        width, material, arcType: Cesium.ArcType.GEODESIC,
      });
    }
  }
  return collection;
}

export function createMapReferenceLayer({
  overlayHost = DEFAULT_OVERLAY_HOST,
  loadPack = loadBundledMapReference,
  buildLines = createLineCollection,
} = {}) {
  let viewer = null;
  let enabled = false;
  let countryLines = null;
  let stateLines = null;
  let removeMoveEnd = null;
  let count = 0;
  let lastUpdate = null;
  let error = null;
  let generation = 0;

  const clearLines = () => {
    if (countryLines) viewer?.scene?.primitives?.remove?.(countryLines);
    if (stateLines) viewer?.scene?.primitives?.remove?.(stateLines);
    countryLines = null; stateLines = null;
  };

  const render = async () => {
    const myGeneration = ++generation;
    try {
      const pack = await loadPack();
      if (!enabled || myGeneration !== generation) return false;
      if (!countryLines) {
        countryLines = buildLines(viewer, pack.countries, {
          color: Cesium.Color.fromCssColorString('#2ad9f7').withAlpha(0.72), width: 1.7, height: 15_000,
        });
        stateLines = buildLines(viewer, pack.states, {
          color: Cesium.Color.fromCssColorString('#8bdfff').withAlpha(0.48), width: 1.0, height: 10_000,
        });
      }
      const zoom = cityLabelZoomForHeight(viewer?.camera?.positionCartographic?.height);
      countryLines.show = true;
      stateLines.show = zoom >= 3.2;
      const labels = selectMapReferenceLabels(pack, {
        heightM: viewer?.camera?.positionCartographic?.height,
        rectangle: viewRectangleDegrees(viewer),
      });
      overlayHost.setEntries(MAP_REFERENCE_OVERLAY_SOURCE_ID, labels.map(overlayEntry), {
        cohortLimit: MAP_REFERENCE_LABEL_LIMIT, collisionCapacity: 72, moving: false,
      });
      count = labels.length;
      lastUpdate = Date.now();
      error = null;
      viewer?.scene?.requestRender?.();
      return true;
    } catch (caught) {
      if (myGeneration !== generation) return false;
      error = caught?.message || 'Map reference data unavailable';
      clearLines();
      overlayHost.clearSource(MAP_REFERENCE_OVERLAY_SOURCE_ID);
      return false;
    }
  };

  return {
    id: MAP_REFERENCE_LAYER_ID,
    name: 'Borders & Places',
    icon: '🗺️',
    source: 'Natural Earth',
    updateInterval: -1,
    init(nextViewer) {
      viewer = nextViewer;
      overlayHost.setVisible(MAP_REFERENCE_OVERLAY_SOURCE_ID, false);
    },
    async enable() {
      enabled = true;
      overlayHost.setVisible(MAP_REFERENCE_OVERLAY_SOURCE_ID, true);
      if (!removeMoveEnd && viewer?.camera?.moveEnd?.addEventListener) {
        removeMoveEnd = viewer.camera.moveEnd.addEventListener(() => { void render(); });
      }
      return render();
    },
    disable() {
      enabled = false; generation++;
      removeMoveEnd?.(); removeMoveEnd = null;
      clearLines(); count = 0;
      overlayHost.clearSource(MAP_REFERENCE_OVERLAY_SOURCE_ID);
      overlayHost.setVisible(MAP_REFERENCE_OVERLAY_SOURCE_ID, false);
      viewer?.scene?.requestRender?.();
    },
    update: render,
    destroy() { this.disable(); viewer = null; lastUpdate = null; error = null; },
    getStats() {
      return { count, lastUpdate, status: error ? 'degraded' : 'idle', stale: false, loadingLabel: error || `${count} visible boundary labels` };
    },
  };
}

export default createMapReferenceLayer();
