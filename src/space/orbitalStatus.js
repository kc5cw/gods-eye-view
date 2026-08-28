import { orbitalFreshness, ORBIT_ACCURACY_URL, ORBIT_WARN_MS } from './orbitalFreshness.js';
import { createOrbitalWarningSession } from './orbitalWarningSession.js';

const sources = new Map(), listeners = new Set(), refreshers = new Map();
let installed = false;
let warningSession;
let connectivity = null, healthCheckAt = 0, healthPending = false;
export async function checkOrbitalConnectivity(force = false) {
  if (healthPending || ![...sources.values()].some(s => s.active) || (!force && Date.now() - healthCheckAt < 5 * 60_000)) return;
  healthPending = true; healthCheckAt = Date.now();
  try {
    const response = await fetch('/api/space/orbit-health', { cache: 'no-store', signal: AbortSignal.timeout(8000) });
    if (!response.ok) throw new Error('App health endpoint unavailable');
    connectivity = await response.json();
  } catch { connectivity = { reachable: false, checkedAt: Date.now(), error: 'Browser cannot check the app server or orbital source; using retained predictions.' }; }
  finally {
    healthPending = false;
    for (const listener of listeners) listener();
  }
}
export function publishOrbitalStatus(key, label, input) {
  sources.set(key, { ...sources.get(key), label, active: true, ...input });
  for (const listener of listeners) listener();
}
export function activateOrbitalStatus(key, active) {
  if (sources.has(key)) sources.get(key).active = active;
  for (const listener of listeners) listener();
}
export function registerOrbitalRefresh(key, refresh) { refreshers.set(key, refresh); }
export function orbitalConnectionWarning() {
  if (!connectivity) return '';
  return connectivity.reachable !== true || Date.now() - connectivity.checkedAt > 10 * 60_000
    ? connectivity.error || 'Reachability check is overdue' : '';
}
export function orbitalStatuses(prefix = '') {
  return [...sources.entries()].filter(([key, s]) => key.startsWith(prefix) && s.active)
    .map(([key, s]) => {
      return { key, ...s, sourceLabel: s.label, ...orbitalFreshness({
        ...s, error: [s.error, orbitalConnectionWarning()].filter(Boolean).join(' '),
      }, Date.now(), typeof navigator !== 'undefined' && navigator.onLine === false) };
    });
}
export function watchOrbitalStatus(listener) { listeners.add(listener); return () => listeners.delete(listener); }
export function renderOrbitalStatus(container, prefix = '', warningsOnly = false, ageOnly = false) {
  const states = orbitalStatuses(prefix).filter(s => (!warningsOnly || s.warning) && (!ageOnly || s.ageMs > ORBIT_WARN_MS));
  container.hidden = !states.length;
  container.replaceChildren();
  if (!states.length) return;
  const heading = document.createElement('summary');
  heading.textContent = states.some(s => s.warning) ? '⚠ Orbital data: ' + states.filter(s => s.warning).map(s => s.label).join(' · ') : 'Orbital data · automatic refresh';
  container.append(heading);
  for (const state of states) {
    const text = document.createElement('p');
    text.textContent = `${state.sourceLabel} — ${state.label}: ${state.details}`;
    container.append(text);
  }
  const notice = document.createElement('p'); notice.textContent = states[0].accuracy; container.append(notice);
  const source = document.createElement('a'); source.textContent = 'CelesTrak accuracy guidance';
  source.href = ORBIT_ACCURACY_URL; source.target = '_blank'; source.rel = 'noopener noreferrer'; container.append(source);
  if (!warningsOnly && warningSession?.isDismissed()) {
    const restore = document.createElement('button'); restore.type = 'button';
    restore.textContent = 'Show orbital-age banner again';
    restore.onclick = () => { warningSession.restore(); for (const listener of listeners) listener(); };
    container.append(restore);
  }
}
export function installOrbitalStatus() {
  if (installed || typeof window === 'undefined') return;
  installed = true;
  let storage; try { storage = window.sessionStorage; } catch {}
  warningSession = createOrbitalWarningSession(storage);
  const banner = document.createElement('section');
  banner.id = 'orbit-freshness-banner'; banner.className = 'orbit-freshness'; banner.hidden = true;
  banner.setAttribute('aria-label', 'Orbital data warning');
  const details = document.createElement('details');
  const dismiss = document.createElement('button'); dismiss.type = 'button';
  dismiss.textContent = 'Dismiss for this session';
  dismiss.onclick = () => { warningSession.dismiss(); for (const listener of listeners) listener(); };
  banner.append(details, dismiss);
  document.body.append(banner);
  const render = () => {
    renderOrbitalStatus(details, '', true, true);
    banner.hidden = !warningSession.shouldShow(orbitalStatuses());
    void checkOrbitalConnectivity();
  };
  watchOrbitalStatus(render);
  render();
  const refresh = () => {
    void checkOrbitalConnectivity(true);
    for (const fn of refreshers.values()) Promise.resolve().then(fn).catch(() => {});
    for (const listener of listeners) listener();
  };
  window.addEventListener('offline', () => { for (const listener of listeners) listener(); });
  window.addEventListener('online', refresh);
  document.addEventListener('visibilitychange', () => { if (!document.hidden) refresh(); });
  // Recalculate ages even when no HTTP request succeeds. No network in this tick.
  setInterval(() => { for (const listener of listeners) listener(); }, 60_000);
}
