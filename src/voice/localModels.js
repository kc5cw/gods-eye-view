export const LOCAL_MODEL_STORAGE_KEY = 'godsEyeView.localVoice.model';
export function localModelOptions(env = {}) {
  const defaultId = env.GEV_LOCAL_VOICE_MODEL || 'llama3.1:8b';
  const models = [{ id: defaultId, label: defaultId === 'llama3.1:8b' ? 'Llama 3.1 8B · default' : `${defaultId} · default`, note: 'Default local voice model.', compactTools: false }];
  let configured = [];
  try { configured = JSON.parse(env.GEV_LOCAL_VOICE_MODELS_JSON || '[]'); } catch { /* malformed optional config never breaks default voice */ }
  if (Array.isArray(configured)) for (const model of configured.slice(0, 12)) {
    if (!model || typeof model.id !== 'string' || model.id.length > 128 || !/^[a-zA-Z0-9][a-zA-Z0-9_.:/-]*$/.test(model.id) || models.some(m => m.id === model.id)) continue;
    models.push({ id: model.id, label: String(model.label || model.id).slice(0, 120), note: String(model.note || 'Installed local model. Switching models may reload the GPU.').slice(0, 400), compactTools: model.compactTools === true });
  }
  return models;
}
export function resolveLocalModel(requested, env = {}) {
  const models = localModelOptions(env);
  return models.find(m => m.id === requested)?.id || models[0].id;
}
export function preferredLocalModel() { try { return globalThis.localStorage?.getItem(LOCAL_MODEL_STORAGE_KEY) || ''; } catch { return ''; } }
// Keep every argument/enum/required field, but avoid spending the small GPU's
// context and prefill time on long prose descriptions in the general toolset.
export function compactLocalTools(tools) {
  function compact(value, depth = 0) {
    if (Array.isArray(value)) return value.map(item => compact(item, depth));
    if (!value || typeof value !== 'object') return value;
    return Object.fromEntries(Object.entries(value).filter(([key]) => key !== 'description' || depth === 0).map(([key, item]) => [key, key === 'description' && typeof item === 'string' ? item.slice(0, 200) : compact(item, depth + 1)]));
  }
  return compact(tools);
}
