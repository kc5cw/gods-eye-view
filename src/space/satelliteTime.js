import { elementEpoch, ORBIT_MAX_MS } from './orbitalFreshness.js';

const clocks = new WeakMap();
export function getSatelliteTime(viewer) {
  if (!clocks.has(viewer)) clocks.set(viewer, new SatelliteTime());
  return clocks.get(viewer);
}
export const zuluTime = at => new Date(at).toISOString().slice(0, 19).replace('T', ' ') + ' Z';
export function parseZuluInput(text) {
  // Accept the displayed 24-hour Zulu format as well as ISO's T separator.
  text = String(text).trim().replace(/[zZ]$/, '').trim().replace(' ', 'T');
  if (!/^\d{4}-\d\d-\d\dT\d\d:\d\d(?::\d\d)?$/.test(text)) throw new Error('Enter a complete UTC date and time.');
  const normalized = text.length === 16 ? text + ':00' : text;
  const at = Date.parse(normalized + 'Z');
  if (!Number.isFinite(at) || new Date(at).toISOString().slice(0, 19) !== normalized) throw new Error('Invalid UTC date or time.');
  return at;
}

// Only orbital previews use this clock. Network refreshes, feeds, pass searches,
// and real UTC age checks must NEVER use simulated time.
export class SatelliteTime {
  constructor({ wallNow = () => Date.now(), monotonicNow = () => performance.now() } = {}) {
    this.wallNow = wallNow; this.monotonicNow = monotonicNow;
    this.listeners = new Set(); this.selection = null; this.mode = 'live';
    this.locked = true; this.stepMs = 60_000; this.revision = 0;
  }
  now() { return this.mode === 'live' ? this.wallNow() : this.anchor + (this.mode === 'playing' ? this.monotonicNow() - this.startedAt : 0); }
  record() { try { return this.selection?.getRecord?.() || null; } catch { return null; } }
  bounds() {
    const epoch = elementEpoch(this.record());
    return Number.isFinite(epoch) ? { min: epoch - ORBIT_MAX_MS, max: epoch + ORBIT_MAX_MS, epoch } : null;
  }
  validate(at) {
    const bounds = this.bounds();
    if (!bounds) throw new Error('No valid orbital epoch is available for this satellite.');
    if (!Number.isFinite(at) || at < bounds.min || at > bounds.max) throw new Error(`Outside the loaded elements’ ±14-day prediction range: ${zuluTime(bounds.min)} to ${zuluTime(bounds.max)}. Historical dates require historical elements.`);
    return at;
  }
  subscribe(fn) { this.listeners.add(fn); return () => this.listeners.delete(fn); }
  emit(reason) { this.revision++; for (const fn of this.listeners) fn(reason); }
  select(selection) {
    if (this.selection?.owner === selection.owner && this.selection?.id === String(selection.id)) {
      this.selection = { ...selection, id: String(selection.id) }; this.emit('record'); return;
    }
    const previous = this.selection;
    this.selection = null;
    previous?.onRelease?.();
    this.selection = { ...selection, id: String(selection.id) };
    this.mode = 'live'; this.locked = true; this.emit('selection');
  }
  clear(owner, id) {
    if (!this.selection || (owner && this.selection.owner !== owner) || (id != null && this.selection.id !== String(id))) return;
    this.selection = null; this.mode = 'live'; this.locked = true; this.emit('clear');
  }
  toggleLock() { this.locked = !this.locked; this.emit('lock'); }
  seek(at) {
    if (this.locked || !this.selection) return false;
    this.validate(at); this.anchor = at; this.mode = 'paused'; this.emit('seek'); return true;
  }
  step(direction) { return this.seek(this.now() + Math.sign(direction) * this.stepMs); }
  setStep(ms) {
    if (![1000, 10_000, 30_000, 60_000, 300_000, 900_000, 3600_000, 86400_000].includes(ms)) throw new Error('Invalid time interval');
    this.stepMs = ms; this.emit('step');
  }
  pause() { if (this.locked || !this.selection) return; this.anchor = this.now(); this.mode = 'paused'; this.emit('pause'); }
  play() {
    if (this.locked || !this.selection || this.mode === 'live') return;
    this.validate(this.now()); this.anchor = this.now(); this.startedAt = this.monotonicNow(); this.mode = 'playing'; this.emit('play');
  }
  reset() { this.mode = 'live'; this.locked = true; this.emit('reset'); }
  // Stop exactly at the prediction limit instead of silently keeping an old dot.
  enforceBounds() {
    const bounds = this.bounds();
    if (this.mode !== 'playing' || !bounds) return;
    if (this.now() >= bounds.max) { this.anchor = bounds.max; this.mode = 'paused'; this.emit('limit'); }
  }
}
