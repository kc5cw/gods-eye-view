const normal = s => String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
export function choosePlace(features, name, kind) {
  const query = new Set(normal(name).split(' '));
  const candidates = features.filter(f => {
    const p = f.properties || {}, words = normal(p.name).split(' ');
    if (!p.name || !words.every(word => query.has(word))) return false;
    const context = new Set(normal([p.name, p.city, p.county, p.state, p.country, p.countrycode].filter(Boolean).join(' ')).split(' '));
    if (![...query].every(word => context.has(word))) return false;
    if (kind === 'city' && !['city', 'town', 'village', 'municipality'].includes(p.osm_value) && !['city', 'town', 'village'].includes(p.type)) return false;
    if (kind === 'park' && !/park|protected_area|nature_reserve/.test(p.osm_value || '')) return false;
    return f.geometry?.type === 'Point' && f.geometry.coordinates?.length >= 2;
  });
  const unique = candidates.filter((f, i, all) => i === all.findIndex(g => g.properties.osm_id === f.properties.osm_id && g.properties.osm_type === f.properties.osm_type));
  if (!unique.length) throw new Error('No exact place match. Use its full name and state/country; no guessed boundary was drawn.');
  if (unique.length > 1) throw new Error(`Ambiguous place. Specify state/country: ${unique.slice(0, 4).map(f => [f.properties.name, f.properties.state, f.properties.country].filter(Boolean).join(', ')).join('; ')}`);
  return unique[0];
}
