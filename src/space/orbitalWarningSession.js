import { ORBIT_WARN_MS } from './orbitalFreshness.js';

export const ORBIT_DISMISS_KEY = 'gev:orbital-age-warning-dismissed:v1';
export function createOrbitalWarningSession(storage) {
  let dismissed = false;
  try { dismissed = storage?.getItem(ORBIT_DISMISS_KEY) === '1'; } catch {}
  return {
    isDismissed: () => dismissed,
    shouldShow: states => !dismissed && states.some(s => Number.isFinite(s.ageMs) && s.ageMs > ORBIT_WARN_MS),
    dismiss() { dismissed = true; try { storage?.setItem(ORBIT_DISMISS_KEY, '1'); } catch {} },
    restore() { dismissed = false; try { storage?.removeItem(ORBIT_DISMISS_KEY); } catch {} },
  };
}
