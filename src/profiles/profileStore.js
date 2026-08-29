import { normalizeLayerState } from '../data/layerState.js';

export const PROFILE_KEY = 'gev:ham-callsign-profiles:v1';
export const MAX_PROFILES = 20;
const clone = value => JSON.parse(JSON.stringify(value));
export function normalizeCallsign(value) {
  const call = String(value ?? '').trim().toUpperCase();
  if (!/^[A-Z0-9][A-Z0-9/-]{1,31}$/.test(call)) throw new Error('Use 2–32 letters, numbers, / or - for the callsign.');
  return call;
}
const text = (value, fallback = '', max = 180) => typeof value === 'string' ? value.slice(0, max) : fallback;
const choice = (value, values, fallback) => values.includes(value) ? value : fallback;
const numericText = (value, min, max) => value !== '' && value != null && Number.isFinite(Number(value)) && Number(value) >= min && Number(value) <= max ? String(Number(value)) : '';
export function normalizeHamSettings(input = {}) {
  const p = input.passes || {}, f = input.footprints || {};
  return {
    section: choice(input.section, ['passes', 'footprints', 'grey-line', 'psk-reporter'], 'passes'),
    passes: {
      source: choice(p.source, ['address', 'coordinates', 'outline'], 'address'),
      address: text(p.address), latitude: numericText(p.latitude, -90, 90), longitude: numericText(p.longitude, -180, 180), height: numericText(p.height, -500, 9000),
      mode: choice(p.mode, ['all', 'fm', 'linear', 'digital'], 'all'), availability: choice(p.availability, ['all', 'heard'], 'all'),
      satellite: text(p.satellite, 'all', 100), elevation: choice(String(p.elevation), ['0', '5', '10', '20', '30', '45', '60'], '10'), days: choice(String(p.days), ['1', '2', '3', '7'], '7'),
    },
    footprints: { satellite: text(f.satellite, 'ISS', 100), elevation: choice(String(f.elevation), ['0', '5', '10', '20', '30', '45', '60'], '10'), past: numericText(f.past, 0, 180) || '30', future: numericText(f.future, 15, 180) || '90' },
  };
}
// Whitelist settings, never clone localStorage wholesale: no credentials,
// transcript, microphone state, prediction result, or arbitrary app object.
export function normalizeSnapshot(input = {}) {
  const out = { ham: normalizeHamSettings(input.ham) };
  if (input.layers) {
    out.layers = normalizeLayerState(input.layers);
    // A profile restores a workspace, not a stale tracked target or paused time.
    for (const options of Object.values(out.layers.options)) for (const key of Object.keys(options)) if (/TrackingId$/.test(key)) options[key] = null;
  }
  const v = input.visual || {};
  out.visual = { style: choice(v.style, ['normal', 'retro', 'surveillance', 'thermal', 'anime', 'noir', 'snow'], 'normal') };
  for (const [group, specs] of Object.entries({
    bloom: { enabled: 'boolean', intensity: 'number', version: 'number' }, sharpen: { enabled: 'boolean', intensity: 'number' },
    hud: { visible: 'boolean', variant: ['tactical', 'operator', 'minimal'] },
    detection: { mode: ['OFF', 'SPARSE', 'DENSE', 'off', 'sparse', 'dense'], density: 'number', allocation: ['ELASTIC', 'WEIGHTED'], fadePct: 'number', outsideOpacityPct: 'number' },
    scope: { enabled: 'boolean', featherPct: 'number' },
  })) {
    out.visual[group] = {};
    for (const [key, type] of Object.entries(specs)) {
      const value = v[group]?.[key];
      if (Array.isArray(type) ? type.includes(value) : typeof value === type && (type !== 'number' || Number.isFinite(value))) out.visual[group][key] = value;
    }
  }
  if (typeof v.mapStack === 'string' && /^[a-z-]{1,40}$/.test(v.mapStack)) out.visual.mapStack = v.mapStack;
  out.visual.styleParams = {};
  for (const style of ['retro', 'surveillance', 'thermal', 'anime', 'noir', 'snow']) {
    const uniforms = {};
    for (const [key, value] of Object.entries(v.styleParams?.[style] || {}).slice(0, 50)) if (/^u_[A-Za-z0-9_]{1,60}$/.test(key) && Number.isFinite(value)) uniforms[key] = value;
    out.visual.styleParams[style] = uniforms;
  }
  const c = input.camera;
  if (c && ['lon', 'lat', 'alt', 'heading', 'pitch', 'roll'].every(key => Number.isFinite(c[key])) && Math.abs(c.lon) <= 180 && Math.abs(c.lat) <= 90 && c.alt >= -1000 && c.alt <= 1e9) {
    out.camera = Object.fromEntries(Object.entries(c).filter(([k]) => ['lon', 'lat', 'alt', 'heading', 'pitch', 'roll'].includes(k)).map(([k, n]) => [k, Number(n.toFixed(k === 'alt' ? 0 : 5))]));
  }
  out.panels = { specs: (input.panels?.specs || []).slice(0, 30).filter(p => typeof p.id === 'string' && /^[a-z-]{1,60}$/.test(p.id) && typeof p.collapsed === 'boolean').map(p => ({ id: p.id, collapsed: p.collapsed, ...(typeof p.pinned === 'boolean' ? { pinned: p.pinned } : {}) })) };
  return out;
}
function empty() { return { version: 1, active: null, guest: null, profiles: [] }; }
export function decodeProfiles(raw) {
  if (!raw) return empty();
  if (raw.length > 2_000_000) throw new Error('Profile storage is too large. Saved data has not been changed.');
  const value = JSON.parse(raw);
  if (value.version !== 1 || !Array.isArray(value.profiles) || value.profiles.length > MAX_PROFILES) throw new Error('Unsupported profile data. Saved data has not been changed.');
  const profiles = value.profiles.map(p => ({ callsign: normalizeCallsign(p.callsign), revision: Number.isSafeInteger(p.revision) ? p.revision : 0, settings: normalizeSnapshot(p.settings), updatedAt: Number.isFinite(p.updatedAt) ? p.updatedAt : 0 }));
  if (new Set(profiles.map(p => p.callsign)).size !== profiles.length) throw new Error('Duplicate saved callsigns. Saved data has not been changed.');
  return { version: 1, active: profiles.some(p => p.callsign === value.active) ? value.active : null, guest: value.guest ? normalizeSnapshot(value.guest) : null, profiles };
}
export class ProfileStore {
  constructor(storage) {
    this.storage = storage;
    this.data = this.read(); this.active = this.data.active;
    this.revisions = new Map(this.data.profiles.map(p => [p.callsign, p.revision]));
  }
  read() { return decodeProfiles(this.storage?.getItem(PROFILE_KEY)); }
  write(data) {
    if (!this.storage) throw new Error('Browser storage is unavailable; profiles cannot be saved.');
    this.storage.setItem(PROFILE_KEY, JSON.stringify(data)); this.data = data;
  }
  settings() { const p = this.data.profiles.find(p => p.callsign === this.active); return clone(p?.settings || this.data.guest || {}); }
  save(settings) {
    const fresh = this.read(), normalized = normalizeSnapshot(settings);
    if (!this.active) { fresh.guest = normalized; this.write(fresh); return; }
    const profile = fresh.profiles.find(p => p.callsign === this.active);
    if (!profile || profile.revision !== this.revisions.get(this.active)) throw new Error('This profile changed in another tab. Reload before saving to avoid overwriting it.');
    if (JSON.stringify(normalized) === JSON.stringify(profile.settings)) return;
    profile.settings = normalized; profile.revision++; profile.updatedAt = Date.now();
    this.write(fresh); this.revisions.set(profile.callsign, profile.revision);
  }
  add(callsign, settings) {
    callsign = normalizeCallsign(callsign);
    const fresh = this.read();
    if (fresh.profiles.some(p => p.callsign === callsign)) throw new Error('That callsign already has a profile. Select it and choose Load profile.');
    if (fresh.profiles.length >= MAX_PROFILES) throw new Error(`Up to ${MAX_PROFILES} callsigns can be stored in this browser.`);
    fresh.profiles.push({ callsign, settings: normalizeSnapshot(settings), revision: 1, updatedAt: Date.now() });
    fresh.active = callsign; this.write(fresh); this.active = callsign; this.revisions.set(callsign, 1);
  }
  activate(callsign) {
    const fresh = this.read();
    if (callsign !== null && !fresh.profiles.some(p => p.callsign === callsign)) throw new Error('Saved profile not found.');
    fresh.active = callsign; this.write(fresh); this.active = callsign;
  }
  remove(callsign) {
    const fresh = this.read();
    if (!fresh.profiles.some(p => p.callsign === callsign)) throw new Error('Saved profile not found.');
    fresh.profiles = fresh.profiles.filter(p => p.callsign !== callsign);
    if (fresh.active === callsign) fresh.active = null;
    this.write(fresh); if (this.active === callsign) this.active = null;
  }
}
