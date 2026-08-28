import { dopplerRadio } from './hamPassMath.js';
import { orbitalFreshness, ageText, disagreementText } from './orbitalFreshness.js';

const node = (tag, text = '') => { const e = document.createElement(tag); e.textContent = text; return e; };
const time = at => new Date(at).toLocaleString(undefined, { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit', second: '2-digit' });
const utc = at => new Date(at).toISOString().slice(0, 19).replace('T', ' ') + ' UTC';
const mhz = hz => (hz / 1e6).toFixed(6);
const band = (low, high) => low === high ? `${mhz(low)} MHz` : `${mhz(low)}–${mhz(high)} MHz`;
const duration = seconds => `${Math.floor(seconds / 60)}m ${seconds % 60}s`;
function link(label, url) { const e = node('a', label); e.href = url; e.target = '_blank'; e.rel = 'noopener noreferrer'; return e; }
function field(form, label, input) { const l = node('label', label); l.append(input); form.append(l); input.setAttribute('aria-label', label); return input; }
function select(options) { const s = node('select'); for (const [value, label] of options) { const o = node('option', label); o.value = value; s.append(o); } return s; }
function number(min, max, placeholder) { const i = node('input'); i.type = 'number'; i.min = min; i.max = max; i.step = 'any'; i.placeholder = placeholder; return i; }
export function makeHamPassForm(explorer) {
  const form = node('form'); form.className = 'space-explorer-form ham-pass-form'; form.append(node('h3', 'Ham radio · next 10 passes'));
  const source = field(form, 'Station location source', select([['address', 'Address or place'], ['outline', 'Existing outlined area'], ['coordinates', 'Exact coordinates']]));
  const address = field(form, 'Station address or place', node('input')); address.placeholder = 'Street address, city, state, country'; address.maxLength = 180;
  const areas = field(form, 'Outlined area for station', select([['', 'Choose an existing outline']]));
  const refresh = node('button', 'Refresh outlined areas'); refresh.type = 'button';
  refresh.onclick = async () => {
    const prior = areas.value, data = await explorer.runner('get_ham_observers', {});
    areas.replaceChildren(); const empty = node('option', 'Choose an existing outline'); empty.value = ''; areas.append(empty);
    for (const a of data.areas || []) { const o = node('option', a.label); o.value = a.id; areas.append(o); } if ([...areas.options].some(o => o.value === prior)) areas.value = prior;
    if (!data.areas?.length) explorer.status.textContent = 'Draw a geographic boundary or area annotation first, then refresh outlined areas.';
  };
  form.append(refresh);
  const lat = field(form, 'Station latitude', number('-90', '90', '39.7392'));
  const lon = field(form, 'Station longitude', number('-180', '180', '-104.9903'));
  const height = field(form, 'Station WGS84 height (m, optional)', number('-500', '9000', 'Blank = estimate ground height'));
  const note = node('p', 'An outlined area uses one labeled interior station point—not coverage across the entire area. Address lookup uses Photon/OpenStreetMap; coordinates are sent to the terrain service when height is blank.'); note.className = 'space-explorer-credit'; form.append(note);
  const mode = field(form, 'Radio capability', select([['all', 'All two-way modes'], ['fm', 'FM voice'], ['linear', 'Linear SSB / CW'], ['digital', 'Digital / other two-way']]));
  const availability = field(form, 'Reception-report filter', select([['all', 'Catalog-active (operating state may be unknown)'], ['heard', 'Reported heard in last 48 hours (not a guarantee)']]));
  const satellite = field(form, 'Pass satellite filter', node('input')); satellite.value = 'all'; satellite.maxLength = 100; satellite.placeholder = 'all, SO-50, ISS, AO-123, NORAD ID';
  const elevation = field(form, 'Pass minimum elevation', select([0, 5, 10, 20, 30, 45, 60].map(n => [String(n), `${n}° above horizon`]))); elevation.value = '10';
  const days = field(form, 'Pass search window', select([1, 2, 3, 7].map(n => [String(n), `${n} day${n === 1 ? '' : 's'}`]))); days.value = '7';
  const button = node('button', 'Predict next 10 passes'); button.type = 'submit'; form.append(button);
  const choices = node('div'); choices.className = 'ham-address-choices'; form.append(choices);
  const update = () => {
    address.parentElement.hidden = source.value !== 'address'; areas.parentElement.hidden = source.value !== 'outline'; refresh.hidden = source.value !== 'outline';
    lat.parentElement.hidden = lon.parentElement.hidden = source.value !== 'coordinates';
    address.required = source.value === 'address'; areas.required = source.value === 'outline'; lat.required = lon.required = source.value === 'coordinates';
    if (source.value === 'outline') refresh.click();
  };
  source.onchange = update; update();
  explorer.useHamStation = observer => { source.value = 'coordinates'; lat.value = observer.latitude.toFixed(6); lon.value = observer.longitude.toFixed(6); height.value = observer.heightM.toFixed(1); update(); };
  const settingsFields = { source, address, latitude: lat, longitude: lon, height, mode, availability, satellite, elevation, days };
  explorer.getPassSettings = () => Object.fromEntries(Object.entries(settingsFields).map(([key, input]) => [key, input.value]));
  explorer.setPassSettings = settings => {
    for (const [key, input] of Object.entries(settingsFields)) if (settings[key] != null) input.value = settings[key];
    choices.replaceChildren(); update();
  };
  form.onsubmit = async event => {
    event.preventDefault(); button.disabled = true; choices.replaceChildren(); explorer.status.textContent = 'Loading radio/status catalogs and calculating station passes…';
    const args = { satellite: satellite.value, mode: mode.value, reportedOnly: availability.value === 'heard', minimumElevation: Number(elevation.value), days: Number(days.value) };
    if (height.value !== '') args.heightM = Number(height.value);
    if (source.value === 'address') args.address = address.value;
    else if (source.value === 'outline') args.outline = areas.value;
    else { args.latitude = Number(lat.value); args.longitude = Number(lon.value); }
    try {
      const result = await explorer.runner('plan_ham_passes', args);
      if (!result.ok) {
        for (const c of result.choices || []) {
          const choose = node('button', `${c.label} (${c.latitude.toFixed(5)}, ${c.longitude.toFixed(5)})`); choose.type = 'button';
          choose.onclick = () => { source.value = 'coordinates'; lat.value = c.latitude; lon.value = c.longitude; height.value = ''; update(); choices.replaceChildren(); explorer.status.textContent = 'Station point selected. Verify coordinates and press Predict next 10 passes.'; };
          choices.append(choose);
        }
        throw new Error(result.error);
      }
    } catch (error) { explorer.status.textContent = error.message; }
    finally { button.disabled = false; }
  };
  return form;
}
function table(headers, rows) {
  const wrap = node('div'); wrap.className = 'ham-table-scroll'; const table = node('table'); const head = node('thead'), tr = node('tr');
  for (const h of headers) { const th = node('th', h); th.scope = 'col'; tr.append(th); } head.append(tr); table.append(head);
  const body = node('tbody'); for (const values of rows) { const row = node('tr'); for (const v of values) row.append(node('td', String(v))); body.append(row); } table.append(body); wrap.append(table); return wrap;
}
function skyPlot(pass) {
  const ns = 'http://www.w3.org/2000/svg', el = (name, attrs) => { const e = document.createElementNS(ns, name); for (const [key, value] of Object.entries(attrs)) e.setAttribute(key, value); return e; };
  const svg = el('svg', { viewBox: '0 0 240 240', role: 'img', 'aria-label': `${pass.name} sky path, north up, east right, zenith at center` }); svg.classList.add('ham-skyplot');
  for (const r of [100, 66.67, 33.33]) svg.append(el('circle', { cx: 120, cy: 120, r, fill: 'none', stroke: '#426474' }));
  svg.append(el('path', { d: 'M120 20V220 M20 120H220', stroke: '#426474', fill: 'none' }));
  for (const [text, x, y] of [['N', 116, 14], ['E', 226, 124], ['S', 116, 238], ['W', 3, 124], ['90°', 124, 116]]) { const e = el('text', { x, y, fill: '#d6eef4', 'font-size': 11 }); e.textContent = text; svg.append(e); }
  const xy = p => { const r = (90 - Math.max(0, p.elevation)) / 90 * 100, a = p.azimuth * Math.PI / 180; return [120 + r * Math.sin(a), 120 - r * Math.cos(a)]; };
  svg.append(el('polyline', { points: pass.samples.map(p => xy(p).join(',')).join(' '), fill: 'none', stroke: '#7fe8ec', 'stroke-width': 2 }));
  for (const [point, color, title] of [[pass.aos, '#9cf298', 'AOS'], [pass.peak, '#ffdc82', 'Peak'], [pass.los, '#ffaaa1', 'LOS']]) { const [cx, cy] = xy(point), circle = el('circle', { cx, cy, r: 4, fill: color }); const t = el('title', {}); t.textContent = `${title}: ${point.azimuth.toFixed(1)}° azimuth, ${point.elevation.toFixed(1)}° elevation`; circle.append(t); svg.append(circle); }
  return svg;
}
function download(text, name, type) {
  const url = URL.createObjectURL(new Blob([text], { type })), a = node('a'); a.href = url; a.download = name; a.click(); setTimeout(() => URL.revokeObjectURL(url), 1000);
}
function csv(pass) {
  const header = 'utc,azimuth_true_deg,elevation_deg,range_km,range_rate_km_s,sunlit,radio,tx_center_hz,rx_center_hz';
  const rows = pass.samples.flatMap(p => pass.radios.map((r, i) => { const d = dopplerRadio(r, p.rangeRateKmS); return [new Date(p.at).toISOString(), p.azimuth.toFixed(3), p.elevation.toFixed(3), p.rangeKm.toFixed(3), p.rangeRateKmS.toFixed(5), p.sunlit, i + 1, d.txCenterHz, d.rxCenterHz].join(','); }));
  return [header, ...rows].join('\r\n');
}
export function showHamPassResult(explorer, plan, selectedIndex, { reveal = true } = {}) {
  if (reveal) explorer.open();
  explorer.status.textContent = `${plan.passes.length} predicted contact opportunities · ${plan.candidates} eligible satellites · ${plan.minimumElevation}° minimum elevation`;
  const root = explorer.content; root.replaceChildren(node('h3', 'HAM RADIO PASS PLAN'));
  const observer = plan.observer, zone = Intl.DateTimeFormat().resolvedOptions().timeZone;
  root.append(node('p', `${observer.label} · ${observer.latitude.toFixed(5)}, ${observer.longitude.toFixed(5)} · ${observer.heightM.toFixed(0)} m WGS84`));
  if (observer.grid) root.append(node('p', `Station grid: ${observer.grid.slice(0, 4)} · ${observer.grid} (Maidenhead)`));
  if (observer.kind === 'outline') root.append(node('p', observer.notice));
  const edit = node('button', 'Use/edit this station point'); edit.type = 'button'; edit.onclick = () => { explorer.useHamStation(observer); explorer.panel.querySelector('.ham-pass-form').scrollIntoView({ block: 'start', behavior: 'smooth' }); }; root.append(edit);
  const locate = node('button', 'Show station on map'); locate.type = 'button'; locate.onclick = async () => { const result = await explorer.runner('fly_to_location', { latitude: observer.latitude, longitude: observer.longitude, rangeM: 10000 }); if (!result.ok) explorer.status.textContent = result.error; }; root.append(locate);
  root.append(node('p', `Times: ${zone} (browser) + UTC. Calculated ${time(plan.generatedAt)}; automatically recalculated about every 5 minutes while Ham Radio is ON. Pass numbers can change after refresh.`));
  const freshness = orbitalFreshness(plan.orbitFreshness);
  const age = node('p', `${freshness.label}. ${freshness.details} ${freshness.accuracy}`);
  age.className = freshness.warning ? 'space-explorer-warning' : 'space-explorer-credit'; root.append(age);
  const notice = node('p', 'Predicted radio visibility, not guaranteed operation. True-north azimuths. Check the active mode/schedule before transmitting.'); notice.className = 'space-explorer-warning'; root.append(notice);
  if (observer.heightSource?.startsWith('Height unavailable')) root.append(node('p', observer.heightSource));
  const metadata = node('details'); metadata.append(node('summary', 'Sources, data freshness & prediction limits'), node('p', observer.heightSource), node('p', observer.notice || 'Predictions apply only at this station point.'), node('p', `Searched through ${time(plan.searchedThrough)}. ${plan.reportedOnly ? 'Only satellites with recent matching-mode heard reports.' : 'Includes payloads without recent reception reports.'}`), node('p', plan.notice), node('p', plan.scope), node('p', 'Sky plot: green AOS = horizon acquisition, yellow = maximum elevation, red LOS = horizon loss. Zenith at center; true north up.'));
  if (plan.incomplete) root.append(node('p', 'Fewer than ten passes met these filters within the search window. No additional passes were invented.'));
  for (const warning of plan.warnings) metadata.append(node('p', warning));
  for (const source of plan.sources || []) { metadata.append(node('p', `${source.label}: ${source.fetchedAt ? utc(source.fetchedAt) : 'unavailable'}${source.stale ? ' · STALE / refresh unavailable' : ''}`), link('Open source ↗', source.url)); if (source.stale) root.append(node('p', `${source.label}: stale/unavailable; expand Sources for details.`)); }
  root.append(metadata);
  for (const pass of plan.passes) {
    const card = node('details'); card.className = 'ham-pass-card'; card.open = pass.index === selectedIndex;
    const first = pass.operatingWindows[0].start;
    card.append(node('summary', `${pass.index}. ${pass.name} · ${time(first.at)} · max ${pass.peak.elevation.toFixed(0)}° · ${duration(pass.usefulSeconds)}${pass.ongoing ? ' · in progress at calculation' : ''}`));
    card.append(node('p', `NORAD ${pass.noradId} · elements ${pass.epoch} · full horizon pass ${duration(pass.durationSeconds)} · above ${plan.minimumElevation}° ${duration(pass.usefulSeconds)}`));
    card.append(node('p', `Element age at this pass: ${ageText(pass.epochAgeAtPassMs)}. ${disagreementText(pass.orbitDisagreementKm)}`));
    card.append(node('p', `Elevation window: ${time(pass.usefulStart.at)} to ${time(pass.usefulEnd.at)}.`));
    if (pass.pointingAtCalculation) card.append(node('p', `At calculation: true azimuth ${pass.pointingAtCalculation.azimuth.toFixed(1)}°, elevation ${pass.pointingAtCalculation.elevation.toFixed(1)}°. Remaining useful time ${duration(Math.round(pass.remainingUsefulSeconds))}.`));
    if (pass.operating?.sunlightOnly) card.append(node('p', `Sunlight-limited operating window(s): ${pass.operatingWindows.map(w => `${time(w.start.at)} – ${time(w.end.at)} (${duration(w.seconds)})`).join('; ')}. Eclipse prediction is approximate.`));
    card.append(skyPlot(pass));
    card.append(table(['Event', `Time (${zone}) / UTC`, 'True azimuth', 'Elevation', 'Range', 'Sunlight'], [['AOS', pass.aos], ['Peak', pass.peak], ['LOS', pass.los]].map(([name, p]) => [name, `${time(p.at)}\n${utc(p.at)}`, `${p.azimuth.toFixed(1)}°`, `${p.elevation.toFixed(1)}°`, `${p.rangeKm.toFixed(0)} km`, p.sunlit ? 'Sunlit' : 'Eclipsed'])));
    card.append(node('h4', 'Radio setup · nominal satellite frequencies'));
    card.append(node('p', 'Uplink = your transmitter; downlink = your receiver. Listed records are possible modes, not necessarily simultaneous or currently enabled. Listen first; use only authorized bands/power and the operator’s current instructions.'));
    for (const [i, r] of pass.radios.entries()) {
      card.append(node('h4', `${i + 1}. ${r.description || r.type}`), node('p', `TX uplink: ${band(r.uplinkLow, r.uplinkHigh)} (${r.uplinkMode}); RX downlink: ${band(r.downlinkLow, r.downlinkHigh)} (${r.downlinkMode}). ${r.invert ? 'Inverting transponder.' : 'No inversion listed.'}${r.baud ? ` ${r.baud} baud.` : ''}`));
      if (r.category === 'linear') card.append(node('p', 'Doppler table uses the passband CENTER as a reference, not a designated calling channel. For other frequencies use the matching transponder offset (reversed if inverting); avoid band edges and occupied signals.'));
      card.append(table(['Doppler reference', 'Your TX', 'Your RX', 'TX / RX shift'], [['AOS', r.doppler.aos], ['Peak', r.doppler.peak], ['LOS', r.doppler.los]].map(([name, d]) => [name, `${mhz(d.txCenterHz)} MHz`, `${mhz(d.rxCenterHz)} MHz`, `${d.txShiftHz >= 0 ? '+' : ''}${d.txShiftHz} / ${d.rxShiftHz >= 0 ? '+' : ''}${d.rxShiftHz} Hz`])));
      card.append(node('p', `Radio record updated: ${r.updated || 'not supplied'}. Missing tone/protocol details must be checked with the operator.`));
      if (r.frequencyWarning) { const warning = node('p', r.frequencyWarning); warning.className = 'space-explorer-warning'; card.append(warning); }
    }
    if (pass.operating) card.append(node('p', pass.operating.text), link('AMSAT operating instructions ↗', pass.operating.sourceUrl));
    card.append(node('h4', 'Reported availability · not a guarantee'));
    if (!pass.reports.length) card.append(node('p', 'No matching recent AMSAT reception report. Current operating state unknown.'));
    for (const r of pass.reports) card.append(node('p', `${r.label}: latest ${r.latest.state} at ${utc(r.latest.at)}. Reports in source’s 48-hour window: ${r.heard} heard, ${r.notHeard} not heard, ${r.telemetry} telemetry-only. Reports may describe a different mode from your selected radio.`));
    card.append(link('Check current AMSAT reports ↗', 'https://www.amsat.org/status/'));
    const samples = node('details'); samples.append(node('summary', 'Time-stepped antenna pointing (about every 30 seconds)'));
    samples.append(table(['UTC', 'True azimuth', 'Elevation', 'Range', 'Range rate'], pass.samples.map(p => [utc(p.at), `${p.azimuth.toFixed(1)}°`, `${p.elevation.toFixed(1)}°`, `${p.rangeKm.toFixed(0)} km`, `${p.rangeRateKmS.toFixed(3)} km/s`]))); card.append(samples);
    const exportButton = node('button', 'Download pointing + Doppler CSV'); exportButton.type = 'button'; exportButton.onclick = () => download(csv(pass), `ham-${pass.noradId}-${new Date(pass.aos.at).toISOString().slice(0, 10)}.csv`, 'text/csv'); card.append(exportButton);
    root.append(card);
  }
  for (const c of plan.continuous) root.append(node('p', `${c.name}: ${c.notice} ${c.pointing ? `Azimuth ${c.pointing.azimuth.toFixed(1)}°, elevation ${c.pointing.elevation.toFixed(1)}°.` : ''}`));
  if (plan.skipped.length) { const details = node('details'); details.append(node('summary', `${plan.skipped.length} objects skipped`), node('p', plan.skipped.join('\n'))); root.append(details); }
  if (reveal) root.scrollIntoView({ block: 'start', behavior: 'smooth' });
}
