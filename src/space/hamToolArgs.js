// Some local models serialize JSON-schema numbers as numeric strings. Normalize
// only these documented fields; all domain/range validation still happens later.
export function normalizeHamArgs(args = {}) {
  const result = { ...args };
  for (const key of ['latitude', 'longitude', 'heightM', 'minimumElevation', 'days', 'passIndex']) {
    if (typeof result[key] === 'string' && /^-?\d+(?:\.\d+)?$/.test(result[key].trim())) result[key] = Number(result[key]);
  }
  if (result.reportedOnly === 'true') result.reportedOnly = true;
  if (result.reportedOnly === 'false') result.reportedOnly = false;
  return result;
}

// Preserve explicit pass intent when a small local model drops a satellite
// name or confuses a named address with an existing outline. This only constrains an already-selected pass tool;
// it never invents a command, station location, or radio/orbital information.
export function preserveSpokenHamSatellite(args, utterance = '') {
  const result = normalizeHamArgs(args), text = String(utterance).slice(0, 2000);
  if (!/\bpass(?:es)?\b/i.test(text) || /\b(?:not|except|exclude|excluding|instead)\b/i.test(text)) return result;
  const aliases = [
    ['SO-50', /\bs\s*o[\s-]*(?:50|fifty)\b/i], ['ISS', /\b(?:ISS|international space station)\b/i],
    ['AO-7', /\ba\s*o[\s-]*(?:0?7|seven)\b/i], ['AO-91', /\ba\s*o[\s-]*(?:91|ninety[\s-]*one)\b/i],
    ['AO-73', /\ba\s*o[\s-]*(?:73|seventy[\s-]*three)\b/i], ['AO-123', /\ba\s*o[\s-]*123\b/i],
    ['FO-29', /\bf\s*o[\s-]*(?:29|twenty[\s-]*nine)\b/i], ['RS-44', /\br\s*s[\s-]*(?:44|forty[\s-]*four)\b/i],
  ].filter(([, pattern]) => pattern.test(text));
  if (aliases.length === 1) result.satellite = aliases[0][0];
  if (/\bFM\b/i.test(text)) result.mode = 'fm';
  if (/\b(?:area|region|boundary)\b/i.test(text) && /\b(?:outlined|drew|drawn)\b/i.test(text)) {
    result.outline = 'latest'; delete result.address; delete result.latitude; delete result.longitude;
  } else {
    // Only take a literal, trailing place phrase, never synthesize coordinates.
    // More complex temporal/elevation clauses remain the model's responsibility
    // and are validated/resolved by the planner as usual.
    const prep = [...text.matchAll(/\b(?:over|above|near|from|at)\s+/gi)].at(-1);
    const place = prep ? text.slice(prep.index + prep[0].length).replace(/[.!?]+$/, '').trim() : '';
    if (place.length >= 3 && place.length <= 180 && !/\b(?:latitude|longitude|coordinates?|degrees?|elevation|minutes?|hours?|days?|tomorrow|today|tonight|starting|after|before|only|mode|satellites?|here|there|my|our)\b/i.test(place)) {
      result.address = place; delete result.outline; delete result.latitude; delete result.longitude;
    }
  }
  return result;
}
