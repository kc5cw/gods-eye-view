// Source-linked operating constraints, not an assertion that a payload is on now.
export const HAM_SOURCES = Object.freeze({
  radios: 'https://db.satnogs.org/api/transmitters/?format=json',
  status: 'https://www.amsat.org/status/',
  fm: 'https://www.amsat.org/live-fm-satellites/',
  linear: 'https://www.amsat.org/live-linear-satellites/',
});
export const HAM_ALIASES = Object.freeze({
  25544: ['ISS', 'ZARYA'], 27607: ['SO-50', 'SAUDISAT 1C'], 7530: ['AO-7', 'AO-07'],
  43017: ['AO-91', 'RADFXSAT'], 44909: ['RS-44', 'DOSAAF-85'], 39444: ['AO-73', 'FUNCUBE-1'],
  24278: ['FO-29', 'JAS-2'], 40967: ['AO-85', 'FOX-1A'],
  40908: ['LILACSAT-2', 'CAS-3H'], 43678: ['PO-101', 'DIWATA-2B'],
  43803: ['JO-97', 'JY1SAT'], 61781: ['AO-123', 'ASRTU-1'],
});
export const normalizeHamName = value => String(value || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
export function operatingNotes(id) {
  const notes = {
    27607: ['FM', '67.0 Hz CTCSS uplink. If inactive, a 2-second 74.4 Hz tone starts its 10-minute timer.'],
    43017: ['FM', 'Sunlight only: avoid eclipse operation to protect its battery. Check current AMSAT status.', true],
    25544: ['FM', 'Voice repeater: 67.0 Hz CTCSS. ISS voice, packet and other operations share equipment; verify the current ARISS mode.'],
    40908: ['FM', 'FM is activated on an irregular schedule; a predicted pass may carry telemetry only.'],
    61781: ['FM', '67.0 Hz CTCSS uplink; check current operating status.'],
    43678: ['FM', 'Scheduled/degraded operation; FM uses 141.3 Hz CTCSS. Verify availability.'],
    7530: ['linear', 'Sunlight only. Mode A/B availability varies; verify the active mode before transmitting.', true],
    39444: ['linear', 'Transponder often operates in eclipse; verify the current mission schedule.'],
    24278: ['linear', 'Battery/activation restrictions: check the operator schedule before transmitting.'],
    44909: ['linear', 'Inverting linear transponder; use low power and monitor your own downlink.'],
  };
  const note = notes[id];
  return note ? { text: note[1], sunlightOnly: Boolean(note[2]), sourceUrl: note[0] === 'FM' ? HAM_SOURCES.fm : HAM_SOURCES.linear } : null;
}
