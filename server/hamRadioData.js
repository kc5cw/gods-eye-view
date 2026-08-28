import { HAM_SOURCES, HAM_ALIASES, normalizeHamName, operatingNotes } from '../src/space/hamCatalog.js';

const validFrequency = f => Number.isFinite(f) && f >= 100_000 && f <= 10_500_000_000;
export function contactRadios(rows) {
  if (!Array.isArray(rows) || rows.length > 30_000) throw new Error('Invalid SatNOGS radio catalog');
  const seen = new Set();
  return rows.flatMap(r => {
    // Service can be "Unknown" even for SO-50. Amateur-orbit membership is
    // checked separately; neither a beacon nor a one-way downlink is a contact.
    if (!r.alive || r.status !== 'active' || r.unconfirmed
      || !['Transceiver', 'Transponder'].includes(r.type) || !Number.isSafeInteger(r.norad_cat_id)
      || !validFrequency(r.uplink_low) || !validFrequency(r.downlink_low)) return [];
    if ([['uplink_low', 'uplink_high'], ['downlink_low', 'downlink_high']].some(([low, high]) => r[high] != null && (!validFrequency(r[high]) || r[high] < r[low]))) return [];
    const key = [r.norad_cat_id, r.uplink_low, r.uplink_high, r.downlink_low, r.downlink_high, r.mode, r.uplink_mode, r.invert].join(':');
    if (seen.has(key)) return []; seen.add(key);
    const category = r.type === 'Transponder' && (r.uplink_high > r.uplink_low || r.downlink_high > r.downlink_low) ? 'linear' : /^(FM|NFM|WFM)$/i.test(r.mode) ? 'fm' : 'digital';
    if (/\b(?:crew|command|telecommand|emergency)\b/i.test(r.description || '')) return [];
    if (category === 'digital' && !/digipeat|APRS|transpond|repeater/i.test(r.description || '')) return [];
    return [{ id: String(r.uuid).slice(0, 80), noradId: String(r.norad_cat_id), description: String(r.description || '').slice(0, 300),
      type: r.type, category, uplinkLow: r.uplink_low, uplinkHigh: r.uplink_high || r.uplink_low,
      downlinkLow: r.downlink_low, downlinkHigh: r.downlink_high || r.downlink_low,
      uplinkMode: String(r.uplink_mode || 'not listed').slice(0, 50), downlinkMode: String(r.mode || 'not listed').slice(0, 50),
      invert: r.invert === true, baud: Number.isFinite(r.baud) && r.baud > 0 ? r.baud : null,
      frequencyWarning: r.frequency_violation === true ? 'SatNOGS flags frequency/coordination concerns. Verify the operator instructions and your local authorization before transmitting.' : null,
      updated: r.updated, sourceUrl: HAM_SOURCES.radios }];
  });
}

// Parse the public chart's inert tooltip strings; never execute remote JS.
// Callsigns and grid locations are intentionally not retained.
export function parseAmsatStatus(html, now = Date.now()) {
  const tips = new Map();
  for (const [, id, raw] of html.matchAll(/tips\.(a\d+)\s*=\s*new Array\([^;]*?,\s*'([^']*)'\s*\);/g)) {
    const reports = [];
    for (const block of raw.split(/<br\s*\/?>(?:\s*<br\s*\/?>)+/i)) {
      const fields = block.split(/<br\s*\/?>/i).map(s => s.trim());
      const dateIndex = fields.findIndex(s => /^\d{4}-\d{2}-\d{2}$/.test(s));
      const time = fields[dateIndex + 1]?.match(/^(\d{1,2}):(\d{2})/);
      const at = time && Date.parse(`${fields[dateIndex]}T${time[1].padStart(2, '0')}:${time[2]}:00Z`);
      if (!Number.isFinite(at) || at > now + 900_000 || now - at > 48 * 3600_000) continue;
      const state = fields[0] === 'Heard' ? 'heard' : fields[0] === 'Not Heard' ? 'not-heard' : /telemetry|tlm|beacon/i.test(fields[0]) ? 'telemetry-only' : 'unknown';
      reports.push({ at, state });
    }
    tips.set(id, reports);
  }
  const rows = [];
  for (const [, row] of html.matchAll(/<tr\b[^>]*>([\s\S]*?)<\/tr>/gi)) {
    const label = row.match(/<td\s+align="right"[^>]*>\s*<a[^>]*>([^<]+)<\/a>/i)?.[1];
    if (!label) continue;
    const reports = [...row.matchAll(/docTips\.show\('(a\d+)'\)/g)].flatMap(m => tips.get(m[1]) || []).sort((a, b) => b.at - a.at);
    if (reports.length) rows.push({ label: label.slice(0, 100), satellite: normalizeHamName(label.split('_[')[0]), latest: reports[0],
      lastHeardAt: reports.find(r => r.state === 'heard')?.at || null,
      heard: reports.filter(r => r.state === 'heard').length, notHeard: reports.filter(r => r.state === 'not-heard').length, telemetry: reports.filter(r => r.state === 'telemetry-only').length });
  }
  return { rows, notice: rows.length ? 'Volunteer reception reports from the last 48 hours; not a real-time availability guarantee.' : 'No recent status could be parsed; operating state unknown.' };
}

export function joinHamCatalog(orbits, radios, status) {
  const grouped = new Map();
  for (const radio of radios) { if (!grouped.has(radio.noradId)) grouped.set(radio.noradId, []); grouped.get(radio.noradId).push(radio); }
  return orbits.flatMap(orbit => {
    const id = String(orbit.NORAD_CAT_ID), channels = grouped.get(id);
    if (!channels?.length) return [];
    const aliases = [...(HAM_ALIASES[id] || []), orbit.OBJECT_NAME || ''];
    // Parenthesized OSCAR designations in CelesTrak names are useful aliases.
    for (const part of String(orbit.OBJECT_NAME).matchAll(/\(([^)]+)\)/g)) aliases.push(part[1]);
    const names = new Set(aliases.map(normalizeHamName));
    const reports = (status.rows || []).filter(row => names.has(row.satellite));
    return [{ orbit, noradId: id, name: HAM_ALIASES[id]?.[0] || orbit.OBJECT_NAME || `NORAD ${id}`, aliases, radios: channels, reports, operating: operatingNotes(id) }];
  });
}
