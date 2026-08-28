import test from 'node:test';
import assert from 'node:assert/strict';
import { localModelOptions, resolveLocalModel, compactLocalTools } from './localModels.js';
test('additional models are opt in and arbitrary IDs cannot reach the backend', () => {
  const env = { GEV_LOCAL_VOICE_MODELS_JSON: JSON.stringify([{ id: 'example:8b', label: 'Test model', compactTools: true }]) };
  assert.equal(localModelOptions().length, 1); assert.equal(localModelOptions(env).length, 2);
  assert.equal(resolveLocalModel('example:8b', env), 'example:8b');
  assert.equal(localModelOptions(env)[1].compactTools, true);
  assert.equal(resolveLocalModel('unknown:999b', env), 'llama3.1:8b');
  assert.equal(localModelOptions({ GEV_LOCAL_VOICE_MODELS_JSON: 'broken' }).length, 1);
  assert.equal(localModelOptions({ GEV_LOCAL_VOICE_MODELS_JSON: '[{"id":"<script>"}]' }).length, 1);
});
test('compact schema preserves all tool contracts without mutating original', () => {
  const source = [{ name: 'test', description: 'a'.repeat(500), parameters: { required: ['kind'], properties: { kind: { enum: ['state', 'park'] } } } }];
  const compact = compactLocalTools(source); assert.equal(compact[0].description.length, 200);
  assert.deepEqual(compact[0].parameters, source[0].parameters); assert.equal(source[0].description.length, 500);
});
