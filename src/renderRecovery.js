const RECOVERY_KEY = 'gev:webgl-recovery';
const RECOVERY_WINDOW_MS = 60_000;

export function describeRenderFailure(error) {
  if (!error) return 'Unknown rendering failure';
  if (typeof error === 'string') return error.trim() || 'Unknown rendering failure';
  if (error instanceof Error) return error.message?.trim() || error.name || 'Rendering failure';
  const direct = String(error.message || error.reason || error.statusMessage || '').trim();
  if (direct) return direct;
  if (error.type === 'webglcontextlost') return 'The browser lost its WebGL graphics context.';
  try {
    const serialized = JSON.stringify(error);
    if (serialized && serialized !== '{}') return serialized;
  } catch {
    // Fall through to the generic message.
  }
  return 'The browser lost or stopped its WebGL graphics context.';
}

function readRecoveryState(storage, now) {
  try {
    const parsed = JSON.parse(storage?.getItem(RECOVERY_KEY) || 'null');
    if (parsed && Number.isFinite(parsed.at) && now - parsed.at < RECOVERY_WINDOW_MS) {
      return { at: parsed.at, count: Number(parsed.count) || 0 };
    }
  } catch {
    // Storage is optional; private browsing modes may reject access.
  }
  return { at: now, count: 0 };
}

function writeRecoveryState(storage, state) {
  try {
    storage?.setItem(RECOVERY_KEY, JSON.stringify(state));
  } catch {
    // Recovery still works when sessionStorage is unavailable.
  }
}

/**
 * Keep a transient WebGL context loss from leaving Cesium permanently frozen.
 * Cesium stops its default render loop after renderError, so one bounded reload
 * is safer than repeatedly restarting a loop whose GPU context is already gone.
 */
export function installRenderRecovery(viewer, {
  storage = globalThis.sessionStorage,
  reload = () => globalThis.location.reload(),
  now = () => Date.now(),
  setTimer = (callback, delay) => globalThis.setTimeout(callback, delay),
  onFatal = () => {},
} = {}) {
  const canvas = viewer?.canvas;
  const scene = viewer?.scene;
  if (!canvas || !scene?.renderError?.addEventListener) return () => {};

  let reloadScheduled = false;
  const scheduleRecovery = (error) => {
    if (reloadScheduled) return;
    const timestamp = now();
    const state = readRecoveryState(storage, timestamp);
    if (state.count >= 1) {
      onFatal(describeRenderFailure(error));
      return;
    }
    reloadScheduled = true;
    writeRecoveryState(storage, { at: timestamp, count: state.count + 1 });
    setTimer(reload, 750);
  };

  const onContextLost = (event) => {
    event?.preventDefault?.();
    console.warn('[Render] WebGL context lost; reloading the map once.', event);
    scheduleRecovery(event);
  };
  const onRenderError = (_scene, error) => {
    const message = describeRenderFailure(error);
    console.error('[Render] Cesium render loop stopped:', message, error);
    const contextLost = error?.type === 'webglcontextlost'
      || error?.target === canvas
      || /context\s+(?:is\s+)?lost|webglcontextlost/i.test(message);
    if (contextLost) scheduleRecovery(error);
    else onFatal(message);
  };

  canvas.addEventListener('webglcontextlost', onContextLost, false);
  scene.renderError.addEventListener(onRenderError);

  // A full stable minute makes a future context loss eligible for recovery.
  setTimer(() => {
    try { storage?.removeItem(RECOVERY_KEY); } catch { /* optional storage */ }
  }, RECOVERY_WINDOW_MS);

  return () => {
    canvas.removeEventListener('webglcontextlost', onContextLost, false);
    scene.renderError.removeEventListener?.(onRenderError);
  };
}

