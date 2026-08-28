import assert from 'node:assert/strict';
import test from 'node:test';
import { describeRenderFailure, installRenderRecovery } from './renderRecovery.js';

function makeHarness() {
  let contextLost;
  let renderError;
  const storageValues = new Map();
  const canvas = {
    addEventListener(type, listener) { if (type === 'webglcontextlost') contextLost = listener; },
    removeEventListener() {},
  };
  const viewer = {
    canvas,
    scene: {
      renderError: {
        addEventListener(listener) { renderError = listener; },
        removeEventListener() {},
      },
    },
  };
  const storage = {
    getItem(key) { return storageValues.get(key) ?? null; },
    setItem(key, value) { storageValues.set(key, value); },
    removeItem(key) { storageValues.delete(key); },
  };
  return { viewer, storage, fireContextLost: (event) => contextLost(event), fireRenderError: (error) => renderError(viewer.scene, error) };
}

test('plain WebGL events get a useful message', () => {
  assert.equal(
    describeRenderFailure({ type: 'webglcontextlost' }),
    'The browser lost its WebGL graphics context.',
  );
});

test('context loss prevents default and schedules one reload', () => {
  const harness = makeHarness();
  let prevented = false;
  let reloads = 0;
  const timers = [];
  installRenderRecovery(harness.viewer, {
    storage: harness.storage,
    reload: () => { reloads += 1; },
    now: () => 10_000,
    setTimer: (callback, delay) => timers.push({ callback, delay }),
  });
  harness.fireContextLost({ type: 'webglcontextlost', preventDefault: () => { prevented = true; } });
  harness.fireRenderError({ type: 'webglcontextlost' });
  assert.equal(prevented, true);
  assert.equal(timers.filter(({ delay }) => delay === 750).length, 1);
  timers.find(({ delay }) => delay === 750).callback();
  assert.equal(reloads, 1);
});

test('a second context loss in the recovery window becomes a visible fatal error', () => {
  const harness = makeHarness();
  harness.storage.setItem('gev:webgl-recovery', JSON.stringify({ at: 9_500, count: 1 }));
  const failures = [];
  installRenderRecovery(harness.viewer, {
    storage: harness.storage,
    now: () => 10_000,
    setTimer: () => {},
    onFatal: (message) => failures.push(message),
  });
  harness.fireRenderError({ type: 'webglcontextlost' });
  assert.deepEqual(failures, ['The browser lost its WebGL graphics context.']);
});

