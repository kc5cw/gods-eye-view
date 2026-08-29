import { fetchSpaceData } from './spaceExplorer.js';
import { getSatelliteCoverage } from './satelliteCoverage.js';
import { makeHamPassForm, showHamPassResult } from './hamPassPanel.js';
import { getHamPassPlanner } from './hamPassPlanner.js';
import { renderOrbitalStatus, watchOrbitalStatus } from './orbitalStatus.js';
import { getGreyLine } from './greyLine.js';
import { NIGHT_VISIBILITY } from './greyLineMath.js';
import { normalizeHamSettings } from '../profiles/profileStore.js';
import { getPskReporterView } from './pskReporter.js';

const SECTIONS = ['passes', 'footprints', 'grey-line', 'psk-reporter'];

const panels = new WeakMap();
export function getHamRadioPanel(viewer) {
  if (!panels.has(viewer)) panels.set(viewer, new HamRadioPanel(viewer));
  return panels.get(viewer);
}
function node(tag, text = '', className = '') {
  const e = document.createElement(tag); e.textContent = text; e.className = className; return e;
}
function link(text, url) {
  const e = node('a', text); e.href = url; e.target = '_blank'; e.rel = 'noopener noreferrer'; return e;
}

class HamRadioPanel {
  constructor(viewer) {
    this.viewer = viewer; this.enabled = false; this.section = 'passes';
    this.messages = { passes: 'Choose a station to predict the next 10 passes.', footprints: 'Choose a satellite to show its ground track and moving footprint.', 'grey-line': 'Live solar twilight · readable night-side terrain.', 'psk-reporter': 'Find recent contributed reception-report endpoints by callsign or QTH.' };
  }
  install(runner, { setHamOptions } = {}) {
    this.runner = runner;
    this.setHamOptions = setHamOptions;
    if (this.panel) return;
    const panel = node('section', '', 'space-explorer ham-radio-panel');
    panel.id = 'ham-radio-panel'; panel.hidden = true;
    panel.setAttribute('aria-label', 'Ham Radio');
    const header = node('header'); header.append(node('h2', 'HAM RADIO'));
    const close = node('button', 'Close'); close.type = 'button'; close.onclick = () => this.close(true);
    header.append(close); panel.append(header);
    panel.append(node('p', 'Pass predictions, radio setup, ground tracks, solar grey line and PSK Reporter endpoints.', 'space-explorer-credit'));
    const freshness = node('details', '', 'orbit-freshness');
    freshness.setAttribute('aria-label', 'Ham orbital data freshness');
    panel.append(freshness);
    this.unwatchFreshness = watchOrbitalStatus(() => renderOrbitalStatus(freshness, 'ham-'));
    renderOrbitalStatus(freshness, 'ham-');
    getHamPassPlanner(this.viewer).onRefresh = plan => {
      const target = Object.create(this);
      target.content = this.contents.passes;
      target.status = this.section === 'passes' ? this.status : { textContent: this.messages.passes };
      showHamPassResult(target, plan, undefined, { reveal: false });
      this.messages.passes = target.status.textContent;
    };
    const nav = node('nav', '', 'space-explorer-controls'); nav.setAttribute('aria-label', 'Ham Radio sections');
    this.tabs = {};
    for (const [id, label] of [['passes', 'Pass planner & radio'], ['footprints', 'Ground tracks & footprints'], ['grey-line', 'Grey line & twilight'], ['psk-reporter', 'PSK Reporter']]) {
      const button = node('button', label); button.type = 'button';
      button.setAttribute('aria-controls', 'ham-radio-' + id);
      button.onclick = () => this.open(id);
      this.tabs[id] = button; nav.append(button);
    }
    this.status = node('p', 'Choose a station to predict the next 10 passes.', 'space-explorer-status');
    this.status.setAttribute('role', 'status');
    this.sections = {}; this.contents = {};
    panel.append(nav, this.status);
    for (const id of SECTIONS) {
      const section = node('div'); section.id = 'ham-radio-' + id;
      section.append(id === 'passes' ? makeHamPassForm(this) : id === 'footprints' ? this.makeCoverageForm() : id === 'grey-line' ? this.makeGreyLineControls() : this.makePskReporterForm());
      const content = node('div', '', 'space-explorer-content');
      this.sections[id] = section; this.contents[id] = content;
      if (id === 'footprints') {
        const controls = node('div', '', 'space-explorer-controls');
        for (const [label, name, args] of [
          ['Ham satellite overview', 'show_satellite_coverage', { satellite: 'ham' }],
          ['Clear ground tracks', 'clear_satellite_coverage', {}],
        ]) {
          const button = node('button', label); button.type = 'button';
          button.onclick = async () => {
            button.disabled = true;
            try {
              const result = await this.runner(name, args);
              if (!result.ok) throw new Error(result.error || 'Command did not complete');
              if (name === 'clear_satellite_coverage') { content.replaceChildren(); this.status.textContent = 'Ground tracks and footprints cleared.'; }
            } catch (error) { this.status.textContent = error.message; }
            finally { button.disabled = false; }
          };
          controls.append(button);
        }
        section.append(controls);
      }
      section.append(content); panel.append(section);
    }
    document.body.append(panel); this.panel = panel; this.content = this.contents.passes;
    panel.addEventListener('keydown', event => { if (event.key === 'Escape') { event.stopPropagation(); this.close(true); } });
  }
  setEnabled(enabled) {
    this.enabled = enabled;
    // Layer visibility and panel visibility are deliberately independent.
    // Ham Radio is enabled on a normal first run so the grey line can be live,
    // but that must never put the pass planner over the first-view chooser.
    // The planner opens only through an explicit section action.
    if (!enabled) this.close();
  }
  open(section = 'passes') {
    const previous = this.section;
    this.section = SECTIONS.includes(section) ? section : 'passes';
    if (!this.panel || !this.enabled) return;
    if (previous !== this.section) {
      this.messages[previous] = this.status.textContent;
      this.status.textContent = this.messages[this.section];
    }
    this.panel.hidden = false;
    this.panel.scrollTop = 0;
    this.content = this.contents[this.section];
    for (const id of SECTIONS) {
      if (this.sections[id]) this.sections[id].hidden = id !== this.section;
      this.tabs[id]?.setAttribute?.('aria-pressed', String(id === this.section));
    }
    if (this.section === 'grey-line') { getGreyLine(this.viewer).update(); this.renderGreyLine(); }
  }
  close(restoreFocus = false) {
    if (this.panel) this.panel.hidden = true;
    if (restoreFocus) document.querySelector('[data-layer-id="ham-radio"] .data-toggle-chip')?.focus();
  }
  showHamPassResult(plan, index) {
    if (!this.panel || !this.enabled) return;
    showHamPassResult(this, plan, index);
  }
  getProfileSettings() {
    const passes = this.getPassSettings?.() || {};
    // Persist the resolved representative station, not a transient outline ID.
    const observer = getHamPassPlanner(this.viewer).lastPlan?.observer;
    if (passes.source === 'outline' && observer?.kind === 'outline') Object.assign(passes, { source: 'coordinates', latitude: String(observer.latitude), longitude: String(observer.longitude), height: String(observer.heightM) });
    return normalizeHamSettings({ section: this.section, passes, footprints: this.getCoverageSettings?.() });
  }
  applyProfileSettings(settings) {
    const safe = normalizeHamSettings(settings);
    this.setPassSettings?.(safe.passes); this.setCoverageSettings?.(safe.footprints);
    // Profiles remember which tab to use next, not whether a modal was open.
    // Restoring a profile happens during startup and must remain chrome-silent.
    this.section = safe.section;
  }
  makeGreyLineControls() {
    const controls = node('div', '', 'ham-grey-line-controls');
    controls.append(node('h3', 'Grey line & twilight'));
    const toggle = node('button'); toggle.type = 'button';
    toggle.setAttribute('aria-label', 'Show grey line');
    toggle.onclick = () => {
      this.setHamOptions?.({ greyLine: !getGreyLine(this.viewer).options.greyLine });
      this.renderGreyLine();
    };
    const label = node('label', 'Night-side visibility ');
    const brightness = node('select'); brightness.setAttribute('aria-label', 'Night-side visibility');
    for (const [value, text] of [['balanced', 'Balanced · 68% brightness'], ['bright', 'Brighter · 80% brightness'], ['contrast', 'More contrast · 50% brightness']]) {
      const option = node('option', text); option.value = value; brightness.append(option);
    }
    brightness.onchange = () => { this.setHamOptions?.({ nightVisibility: brightness.value }); this.renderGreyLine(); };
    label.append(brightness);
    const views = node('div', '', 'space-explorer-controls');
    for (const side of ['dawn', 'dusk']) {
      const button = node('button', `View ${side} globe`); button.type = 'button';
      button.onclick = () => getGreyLine(this.viewer).view(side);
      views.append(button);
    }
    const legend = node('div', '', 'ham-grey-line-legend');
    legend.setAttribute('aria-label', 'Day to night twilight gradient');
    legend.append(node('span', 'DAY'), node('span', 'TWILIGHT'), node('span', 'NIGHT'));
    const readout = node('p', '', 'space-coverage-readout');
    controls.append(toggle, label, views, legend,
      node('p', 'Civil twilight: 0° to −6° · nautical: −6° to −12° · astronomical: −12° to −18° solar altitude.', 'space-explorer-credit'),
      readout,
      node('p', 'The boundary follows the Sun and Earth’s seasonal tilt. It uses real UTC by default and follows the satellite Zulu clock during a time preview, including offline. No camera movement unless you choose a view.', 'space-explorer-credit'),
      node('p', 'Night brightness is lifted to preserve map detail, not to simulate a photograph. The geometric boundary is 0° solar altitude; observed sunrise/sunset is roughly −0.83° due to refraction and the Sun’s disk. Terrain, clouds and atmospheric conditions can change what you see.', 'space-explorer-credit'),
      node('p', 'Grey-line propagation is primarily an HF planning aid, not a signal-strength or contact guarantee. Satellite availability still comes from the pass planner.', 'space-explorer-credit'),
      link('Twilight definitions · NOAA / National Weather Service ↗', 'https://www.weather.gov/lmk/twilight-types'));
    this.greyLineControls = { toggle, brightness, readout };
    this.renderGreyLine();
    return controls;
  }
  renderGreyLine() {
    if (!this.greyLineControls) return;
    const overlay = getGreyLine(this.viewer), { toggle, brightness, readout } = this.greyLineControls;
    toggle.textContent = overlay.options.greyLine ? 'Grey line ON' : 'Grey line OFF';
    toggle.setAttribute('aria-pressed', String(overlay.options.greyLine));
    brightness.value = overlay.options.nightVisibility;
    const sun = overlay.sun;
    readout.textContent = `${overlay.options.greyLine ? (overlay.clock.mode === 'live' ? 'LIVE' : 'TIME PREVIEW') : 'OVERLAY OFF'} · ${new Date(sun.at).toISOString().replace('T', ' ').slice(0, 19)} UTC\nSubsolar point: ${Math.abs(sun.latitude).toFixed(2)}°${sun.latitude >= 0 ? 'N' : 'S'}, ${Math.abs(sun.longitude).toFixed(2)}°${sun.longitude >= 0 ? 'E' : 'W'}\nNight-side brightness: ${Math.round(NIGHT_VISIBILITY[overlay.options.nightVisibility] * 100)}% of original imagery`;
  }
  makePskReporterForm() {
    const form = node('form', '', 'space-explorer-form psk-reporter-form');
    form.append(node('h3', 'PSK Reporter · recent endpoints'));
    const kindLabel = node('label', 'Look up by ');
    const kind = node('select'); kind.setAttribute('aria-label', 'PSK Reporter lookup type');
    for (const [value, text] of [['callsign', 'Callsign'], ['qth', 'QTH or Maidenhead grid']]) { const option = node('option', text); option.value = value; kind.append(option); }
    kindLabel.append(kind);
    const queryLabel = node('label', 'Callsign ');
    const query = node('input'); query.required = true; query.maxLength = 180; query.placeholder = 'KC5CW'; query.setAttribute('aria-label', 'PSK Reporter callsign or QTH');
    queryLabel.append(query);
    kind.onchange = () => { const qth = kind.value === 'qth'; queryLabel.firstChild.textContent = qth ? 'QTH or grid ' : 'Callsign '; query.placeholder = qth ? 'Denver, CO or DM79' : 'KC5CW'; };
    const actions = node('div', '', 'space-explorer-controls');
    const search = node('button', 'Show reported endpoints'); search.type = 'submit';
    const clear = node('button', 'Clear PSK reports'); clear.type = 'button';
    clear.onclick = () => { getPskReporterView(this.viewer).clear(); this.content.replaceChildren(); this.status.textContent = 'PSK Reporter endpoints cleared.'; };
    actions.append(search, clear);
    form.append(kindLabel, queryLabel, actions,
      node('p', 'QTH lookup uses Photon/OpenStreetMap to choose a representative point, then requests the surrounding 4-character Maidenhead field. Callsign and grid are sent to PSK Reporter only when you submit.', 'space-explorer-credit'));
    form.onsubmit = async (event) => {
      event.preventDefault();
      search.disabled = true;
      this.status.textContent = 'Loading recent PSK Reporter reception reports…';
      try {
        const result = await this.searchPskReporter({ kind: kind.value, query: query.value });
        this.showPskReporterResult(result);
      } catch (error) { this.status.textContent = error.message; }
      finally { search.disabled = false; }
    };
    return form;
  }
  async searchPskReporter(input) {
    return getPskReporterView(this.viewer).search(input);
  }
  showPskReporterResult(result) {
    this.open('psk-reporter');
    const newest = result.reports.reduce((value, report) => Math.max(value, Number(report.flowStartSeconds) || 0), 0);
    this.status.textContent = `${result.reports.length} recent reports · ${result.endpoints.length} mapped endpoints · ${result.resolved.label} (${result.resolved.apiQuery})`;
    const summary = node('div', '', 'psk-reporter-summary');
    summary.append(
      node('h3', `PSK Reporter · ${result.resolved.label}`),
      node('p', `${result.paths.length} mapped signal paths from ${result.reports.length} contributed reports in the last ${result.windowHours} hours.`),
      node('p', newest ? `Newest returned spot: ${new Date(newest * 1000).toISOString().replace('T', ' ').slice(0, 19)} UTC` : 'No locatable spots were returned for this query.', 'space-explorer-credit'),
      node('p', result.notice, 'space-explorer-warning'),
      link('PSK Reporter source ↗', result.sourceUrl),
      link('Retrieval API notes ↗', result.apiDocumentation),
    );
    const latest = [...result.reports].sort((a, b) => (b.flowStartSeconds || 0) - (a.flowStartSeconds || 0)).slice(0, 20);
    if (latest.length) {
      const list = node('ol', '', 'psk-reporter-report-list');
      for (const report of latest) {
        const when = report.flowStartSeconds ? new Date(report.flowStartSeconds * 1000).toISOString().slice(11, 19) + 'Z' : 'time unknown';
        list.append(node('li', `${report.senderCallsign || '?'} ${report.senderLocator || '—'} → ${report.receiverCallsign || '?'} ${report.receiverLocator || '—'} · ${report.mode || 'mode ?'} · ${report.frequency ? (report.frequency / 1e6).toFixed(6) + ' MHz' : 'freq ?'} · ${when}`));
      }
      summary.append(list);
    }
    this.content.replaceChildren(summary);
  }
  makeCoverageForm() {
    const form = node('form', '', 'space-explorer-form'); form.append(node('h3', 'Satellite ground tracks & footprints'));
    const name = node('input'); name.value = 'ISS'; name.maxLength = 100; name.required = true; name.setAttribute('aria-label', 'Satellite name or NORAD ID'); name.setAttribute('list', 'gev-amateur-satellites');
    const choices = node('datalist'); choices.id = 'gev-amateur-satellites';
    for (const value of ['ham', 'ISS', 'SO-50', 'RS-44', 'AO-91', 'AO-7', 'FO-29']) { const option = node('option'); option.value = value; choices.append(option); }
    const catalog = node('button', 'Load amateur catalog'); catalog.type = 'button';
    catalog.onclick = async () => { catalog.disabled = true; try { const data = await fetchSpaceData('satellites/amateur'); choices.replaceChildren(); for (const sat of data.satellites) { const option = node('option', sat.OBJECT_NAME); option.value = String(sat.NORAD_CAT_ID); choices.append(option); } this.status.textContent = `${data.satellites.length} amateur-catalog objects available in the satellite input. This is not on-air status.`; } catch (error) { this.status.textContent = error.message; } finally { catalog.disabled = false; } };
    const elevation = node('select'); elevation.setAttribute('aria-label', 'Minimum elevation');
    for (const value of [0, 5, 10, 20, 30, 45, 60]) { const option = node('option', `${value}° minimum elevation`); option.value = String(value); elevation.append(option); } elevation.value = '10';
    const past = node('input'); past.type = 'number'; past.min = '0'; past.max = '180'; past.value = '30'; past.setAttribute('aria-label', 'Past track minutes');
    const future = node('input'); future.type = 'number'; future.min = '15'; future.max = '180'; future.value = '90'; future.setAttribute('aria-label', 'Future track minutes');
    const intervals = node('div', '', 'space-track-intervals'); const pastLabel = node('label', 'Past minutes '), futureLabel = node('label', 'Future minutes '); pastLabel.append(past); futureLabel.append(future); intervals.append(pastLabel, futureLabel);
    const button = node('button', 'Show ground track'); button.type = 'submit';
    form.append(name, choices, catalog, elevation, intervals, button);
    const settingsFields = { satellite: name, elevation, past, future };
    this.getCoverageSettings = () => Object.fromEntries(Object.entries(settingsFields).map(([key, input]) => [key, input.value]));
    this.setCoverageSettings = settings => { for (const [key, input] of Object.entries(settingsFields)) if (settings[key] != null) input.value = settings[key]; };
    form.onsubmit = async event => { event.preventDefault(); button.disabled = true; this.status.textContent = 'Loading orbital predictions…';
      try { const result = await this.runner('show_satellite_coverage', { satellite: name.value, minimumElevation: Number(elevation.value), pastMinutes: Number(past.value), futureMinutes: Number(future.value) }); if (!result.ok) throw new Error(result.error); }
      catch (error) { this.status.textContent = error.message; } finally { button.disabled = false; }
    };
    return form;
  }
  showCoverageResult(result) {
    this.open('footprints');
    if (!this.panel || !this.enabled) return;
    this.status.textContent = `Showing ${result.count} satellite ground tracks and moving footprints.`;
    const readout = node('pre', 'Updating live positions…', 'space-coverage-readout');
    this.content.replaceChildren(node('h3', 'Earth-projected satellite coverage'), node('p', `${result.minimumElevation}° minimum elevation · past ${result.pastMinutes} min (dashed) · future ${result.futureMinutes} min (solid). Footprint outlines move every second; paths refresh every minute.`), node('p', result.notice), readout, node('p', result.warning, 'space-explorer-warning'), link('Orbital source: CelesTrak', result.sourceUrl), link('Check reported amateur satellite operating status ↗', 'https://www.amsat.org/status/'));
    this.content.append(node('p', 'Display note: moving footprint lines are lifted 10 km above the ellipsoid to clear terrain and avoid slow ground-geometry rebuilds. Their latitude/longitude and reported radius describe the Earth surface.', 'space-explorer-credit'));
    for (const sat of result.satellites) {
      this.content.append(node('p', `${sat.name} · NORAD ${sat.noradId} · elements ${sat.epoch}`, 'space-explorer-credit'));
      const inspect = node('button', `Time controls · ${sat.name}`); inspect.type = 'button';
      inspect.onclick = () => getSatelliteCoverage(this.viewer).select(sat.noradId);
      this.content.append(inspect);
    }
    getSatelliteCoverage(this.viewer).onStatus = text => { if (readout.isConnected) readout.textContent = text; };
  }
}
