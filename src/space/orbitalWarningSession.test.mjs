import test from 'node:test';
import assert from 'node:assert/strict';
import { createOrbitalWarningSession } from './orbitalWarningSession.js';
import { orbitalFreshness, ORBIT_WARN_MS } from './orbitalFreshness.js';

test('top banner appears strictly after 24 hours, not for fresh-data connectivity warnings', () => {
  assert.equal(ORBIT_WARN_MS, 86400_000);
  const session = createOrbitalWarningSession(), now = Date.now();
  for (const age of [0, 3600000, ORBIT_WARN_MS]) {
    const fresh = orbitalFreshness({ epochs: [now - age], fetchedAt: now, error: 'offline' }, now, true);
    assert.equal(fresh.warning, true, 'detail warnings remain available');
    assert.equal(session.shouldShow([fresh]), false);
  }
  assert.equal(session.shouldShow([{ ageMs: ORBIT_WARN_MS + 1 }]), true);
  assert.equal(session.shouldShow([{ ageMs: null }, { ageMs: -ORBIT_WARN_MS }]), false);
  assert.equal(orbitalFreshness({ epochs: [now - ORBIT_WARN_MS - 1], fetchedAt: now }, now).label, 'OLD ELEMENTS');
});
test('dismissal survives reload and fresh publications for one tab session, but not a new session', () => {
  const map = new Map(), storage = { getItem: key => map.get(key), setItem: (key, value) => map.set(key, value), removeItem: key => map.delete(key) };
  const states = [{ ageMs: 3 * ORBIT_WARN_MS }];
  const first = createOrbitalWarningSession(storage); assert.equal(first.shouldShow(states), true);
  first.dismiss(); assert.equal(first.shouldShow(states), false);
  const reloaded = createOrbitalWarningSession(storage); assert.equal(reloaded.shouldShow(states), false);
  assert.equal(reloaded.shouldShow([{ ageMs: 30 * ORBIT_WARN_MS }]), false);
  assert.equal(createOrbitalWarningSession().shouldShow(states), true);
  reloaded.restore(); assert.equal(createOrbitalWarningSession(storage).shouldShow(states), true);
});
test('blocked sessionStorage still supports dismissal for the current page', () => {
  const blocked = () => { throw new Error('blocked'); }, session = createOrbitalWarningSession({ getItem: blocked, setItem: blocked, removeItem: blocked });
  session.dismiss(); assert.equal(session.isDismissed(), true); session.restore(); assert.equal(session.isDismissed(), false);
});
