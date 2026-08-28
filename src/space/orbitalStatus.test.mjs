import test from 'node:test';
import assert from 'node:assert/strict';
import { publishOrbitalStatus, activateOrbitalStatus, orbitalStatuses, checkOrbitalConnectivity, renderOrbitalStatus } from './orbitalStatus.js';
test('WAN/app failure warns even with fresh cached elements, and recovery clears only the connection warning', async t => {
  const now = Date.now();
  publishOrbitalStatus('test-orbit', 'Test satellite', { epochs: [now - 3600_000], fetchedAt: now });
  let failed = true;
  t.mock.method(globalThis, 'fetch', async () => {
    if (failed) throw new Error('offline');
    return { ok: true, json: async () => ({ reachable: true, checkedAt: Date.now() }) };
  });
  await checkOrbitalConnectivity(true);
  assert.equal(orbitalStatuses('test-')[0].label, 'REFRESH UNAVAILABLE');
  assert.equal(orbitalStatuses('test-')[0].fetchedAt, now);
  const doc = globalThis.document;
  globalThis.document = { createElement: tag => ({ tag, textContent: '' }) };
  try {
    const element = { children: [], replaceChildren() { this.children = []; }, append(child) { this.children.push(child); } };
    renderOrbitalStatus(element, 'test-', true);
    assert.equal(element.hidden, false);
    assert.match(element.children.map(n => n.textContent).join(' '), /Test satellite/);
    assert.match(element.children.map(n => n.textContent).join(' '), /cannot be reliably stated/);
    failed = false; await checkOrbitalConnectivity(true);
    renderOrbitalStatus(element, 'test-', true); assert.equal(element.hidden, true);
    publishOrbitalStatus('test-orbit', 'Test satellite', { epochs: [now - 4 * 86400_000], fetchedAt: now });
    assert.equal(orbitalStatuses('test-')[0].label, 'OLD ELEMENTS', 'online does not make old elements fresh');
  } finally {
    if (doc === undefined) delete globalThis.document; else globalThis.document = doc;
    activateOrbitalStatus('test-orbit', false);
  }
});
