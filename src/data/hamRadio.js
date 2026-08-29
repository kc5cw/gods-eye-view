import { getHamRadioPanel } from '../space/hamRadioPanel.js';
import { getHamPassPlanner } from '../space/hamPassPlanner.js';
import { getSatelliteCoverage } from '../space/satelliteCoverage.js';
import { registerOrbitalRefresh, orbitalStatuses } from '../space/orbitalStatus.js';
import { getGreyLine } from '../space/greyLine.js';
import { GREY_LINE_DEFAULTS, NIGHT_VISIBILITY } from '../space/greyLineMath.js';
import { getPskReporterView } from '../space/pskReporter.js';

// A real visibility owner, separate from broadcast Internet Radio and the
// general Satellites catalog. Saved layer state never includes station data.
export function createHamRadioLayer() {
  let viewer, enabled = false, notify = () => {};
  const params = { ...GREY_LINE_DEFAULTS };
  return {
    id: 'ham-radio',
    name: 'Ham Radio',
    icon: '📡',
    source: 'AMSAT · SatNOGS · CelesTrak',
    updateInterval: -1,
    refreshInterval: 60_000,
    init(v) {
      viewer = v;
      getGreyLine(viewer).configure(params);
      getGreyLine(viewer).onChange = () => getHamRadioPanel(viewer).renderGreyLine();
      getHamPassPlanner(viewer).setVisible(false);
      getSatelliteCoverage(viewer).setVisible(false);
      getPskReporterView(viewer).setVisible(false);
      getHamPassPlanner(viewer).onChange = () => notify();
      getSatelliteCoverage(viewer).onChange = () => notify();
      registerOrbitalRefresh('ham-radio', () => enabled && Promise.all([
        getHamPassPlanner(viewer).refresh(true), getSatelliteCoverage(viewer).refresh(true),
      ]));
    },
    async update() {
      if (!enabled) return;
      await Promise.all([getHamPassPlanner(viewer).refresh(), getSatelliteCoverage(viewer).refresh()]);
      notify();
    },
    setRowControlsListener(listener) { notify = listener; },
    getParams() { return { ...params }; },
    setParams(next) {
      if ('greyLine' in next && typeof next.greyLine !== 'boolean') return false;
      if ('nightVisibility' in next && !Object.hasOwn(NIGHT_VISIBILITY, next.nightVisibility)) return false;
      for (const key of Object.keys(params)) if (key in next) params[key] = next[key];
      if (viewer) getGreyLine(viewer).configure(params);
      notify();
      return true;
    },
    enable() {
      enabled = true;
      getGreyLine(viewer).setVisible(true);
      getHamPassPlanner(viewer).setVisible(true);
      getSatelliteCoverage(viewer).setVisible(true);
      getPskReporterView(viewer).setVisible(true);
      getHamRadioPanel(viewer).setEnabled(true);
    },
    disable() {
      enabled = false;
      getGreyLine(viewer).setVisible(false);
      getHamPassPlanner(viewer).setVisible(false);
      getSatelliteCoverage(viewer).setVisible(false);
      getPskReporterView(viewer).setVisible(false);
      getHamRadioPanel(viewer).setEnabled(false);
    },
    destroy() {
      if (!viewer) return;
      this.disable();
      getGreyLine(viewer).destroy();
      getHamPassPlanner(viewer).destroy();
      getSatelliteCoverage(viewer).destroy();
      getPskReporterView(viewer).destroy();
      getHamRadioPanel(viewer).panel?.remove();
      getHamRadioPanel(viewer).unwatchFreshness?.();
    },
    getRowControls() {
      return { chips: [
        { id: 'passes', label: 'Pass planner', action: 'passes', title: 'Next 10 passes, frequencies, modes and pointing' },
        { id: 'footprints', label: 'Footprints', action: 'footprints', title: 'Moving footprints and projected ground tracks' },
        { id: 'grey-line', label: 'Grey line', action: 'grey-line', title: 'Live day/night boundary and twilight · readable night side' },
        { id: 'psk-reporter', label: 'PSK Reporter', action: 'psk-reporter', title: 'Recent reported digital-mode endpoints by callsign or QTH' },
      ] };
    },
    onRowAction(action) {
      if (enabled && ['passes', 'footprints', 'grey-line', 'psk-reporter'].includes(action)) getHamRadioPanel(viewer).open(action);
    },
    getStats() {
      const warnings = orbitalStatuses('ham-').filter(s => s.warning);
      const plan = viewer && getHamPassPlanner(viewer).lastPlan;
      const tracks = viewer ? getSatelliteCoverage(viewer).records?.length || 0 : 0;
      return {
        count: enabled ? tracks : 0,
        status: warnings.length ? 'degraded' : 'idle',
        stale: !!warnings.length,
        lastUpdate: plan?.generatedAt || null,
        loadingLabel: plan || tracks
          ? `${plan?.passes.length || 0} predicted passes · ${tracks} footprints`
          : 'Pass planner · footprints · grey line',
      };
    },
  };
}

export default createHamRadioLayer();
