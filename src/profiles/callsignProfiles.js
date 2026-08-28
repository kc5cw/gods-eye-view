import { ProfileStore, normalizeSnapshot } from './profileStore.js';
import { LAYER_STATE_STORAGE_KEY, serializeStoredLayerState } from '../data/layerState.js';
import { getHamRadioPanel } from '../space/hamRadioPanel.js';

const node = (tag, text = '') => { const e = document.createElement(tag); e.textContent = text; return e; };
// Runs before layer restoration. An explicit shared URL takes precedence over
// the saved display, and cannot silently overwrite a callsign's saved setup.
export function prepareProfileBoot() {
  try {
    const store = new ProfileStore(window.localStorage), shared = !!window.location.hash;
    const settings = store.settings();
    if (!shared && settings.layers) window.localStorage.setItem(LAYER_STATE_STORAGE_KEY, serializeStoredLayerState(settings.layers));
    return { store, shared, settings };
  } catch (error) { return { error }; }
}
export async function installCallsignProfiles({ viewer, styleManager, boot }) {
  const { store } = boot, ham = getHamRadioPanel(viewer);
  await styleManager.initialRestorePromise;
  if (!boot.error && boot.settings.ham) ham.applyProfileSettings(boot.settings.ham);
  if (!boot.error && !boot.shared && boot.settings.visual) await styleManager.applyProfileSetup(boot.settings);
  let departing = false, paused = boot.shared || !!boot.error, lastSaved = '';
  const trigger = document.getElementById('callsign-profiles-button');
  const panel = node('section'); panel.className = 'callsign-profiles'; panel.hidden = true; panel.setAttribute('aria-label', 'Callsign profiles');
  const header = node('header'); header.append(node('h2', 'Callsign profiles'));
  const close = node('button', 'Close profiles'); close.type = 'button'; close.onclick = () => { panel.hidden = true; trigger.focus(); }; header.append(close);
  const status = node('p'); status.setAttribute('role', 'status');
  const selectLabel = node('label', 'Saved callsign '), select = node('select'); select.setAttribute('aria-label', 'Saved callsign'); selectLabel.append(select);
  const load = node('button', 'Load profile'); load.type = 'button';
  const save = node('button', 'Save setup now'); save.type = 'button';
  const remove = node('button', 'Delete selected profile'); remove.type = 'button';
  const row = node('div'); row.className = 'profile-actions'; row.append(load, save, remove);
  const form = node('form'), label = node('label', 'New callsign '), call = node('input'); call.maxLength = 32; call.required = true; call.autocomplete = 'off'; call.spellcheck = false; call.placeholder = 'YOURCALL'; call.setAttribute('aria-label', 'New callsign'); label.append(call);
  const create = node('button', 'Add callsign from this setup'); create.type = 'submit'; form.append(label, create);
  const confirmation = node('div'); confirmation.hidden = true;
  const confirmText = node('p'), confirmDelete = node('button', 'Confirm delete'), cancel = node('button', 'Keep profile'); confirmation.append(confirmText, confirmDelete, cancel);
  panel.append(header, node('p', 'Each callsign remembers station fields, pass/footprint filters, layers, grey line, camera and display settings. New profiles copy this setup; edit the station afterward.'), selectLabel, row, form, confirmation, status,
    node('p', 'Saved only in this browser on this app address. Not a login, licence check or cloud account. Station addresses stay here unless you submit a lookup. Callsigns and station fields are not added to share links. Clearing site data deletes profiles.'),
    node('p', 'Loading a profile reloads the app and stops voice/playback. Recalculate passes and redraw footprints/outlines; old results, drawings, microphone state and API keys are not saved.'));
  document.body.append(panel);
  const capture = () => normalizeSnapshot({ ...styleManager.getProfileSetup(), ham: ham.getProfileSettings() });
  const render = () => {
    trigger.textContent = `Callsign profiles · ${store?.active || 'Guest'}`;
    select.replaceChildren();
    for (const [value, text] of [['', 'Guest (no callsign)'], ...(store?.data.profiles || []).map(p => [p.callsign, p.callsign])]) { const option = node('option', text); option.value = value; select.append(option); }
    select.value = store?.active || '';
  };
  const fail = error => { paused = true; status.textContent = `Not saved: ${error.message}`; trigger.title = status.textContent; };
  const persist = (explicit = false) => {
    if (departing || !store || (!explicit && (paused || !store.active))) return;
    const snapshot = capture(), encoded = JSON.stringify(snapshot);
    if (encoded !== lastSaved || explicit) { store.save(snapshot); lastSaved = encoded; }
    if (explicit) paused = false;
    status.textContent = `${store.active || 'Guest'} setup saved in this browser. Autosave ${store.active ? 'on' : 'starts when you add a callsign'}.`;
    trigger.title = status.textContent;
  };
  const reload = () => { departing = true; window.location.replace(window.location.pathname + window.location.search); };
  trigger.onclick = () => { panel.hidden = !panel.hidden; if (!panel.hidden) select.focus(); };
  panel.addEventListener('keydown', event => { event.stopPropagation(); if (event.key === 'Escape') close.click(); });
  panel.addEventListener('pointerdown', event => event.stopPropagation());
  form.onsubmit = event => {
    event.preventDefault();
    try {
      if (!store) throw boot.error || new Error('Storage unavailable');
      if (!paused) persist(true);
      store.add(call.value, capture()); paused = false; lastSaved = ''; call.value = ''; render(); persist(true);
    } catch (error) { fail(error); }
  };
  save.onclick = () => { try { persist(true); } catch (error) { fail(error); } };
  load.onclick = () => {
    try { if (!store) throw boot.error; if (!paused) persist(true); store.activate(select.value || null); reload(); } catch (error) { fail(error); }
  };
  let deleting = null;
  remove.onclick = () => { deleting = select.value; if (!deleting) { status.textContent = 'Select a callsign to delete; Guest cannot be deleted.'; return; } confirmText.textContent = `Delete the saved setup for ${deleting}? This cannot be undone.`; confirmation.hidden = false; };
  cancel.onclick = () => { deleting = null; confirmation.hidden = true; };
  confirmDelete.onclick = () => {
    try {
      if (!deleting) return;
      const wasActive = store.active === deleting; store.remove(deleting);
      if (wasActive) reload(); else { render(); confirmation.hidden = true; status.textContent = 'Selected profile deleted from this browser.'; }
    } catch (error) { fail(error); }
  };
  render();
  if (boot.error) { fail(boot.error); for (const control of [load, save, remove, create]) control.disabled = true; }
  else status.textContent = paused ? 'A shared view is open. Autosave paused to protect your saved profile. Save setup now adopts this view, or Load profile restores your saved setup.' : store.active ? `${store.active} restored. Autosave on; recalculate passes when ready.` : 'Add your callsign to begin saving separate setups.';
  const timer = setInterval(() => { if (!document.hidden) try { persist(); } catch (error) { fail(error); } }, 2000);
  const pagehide = () => { try { persist(); } catch { /* visible saves already report errors */ } };
  window.addEventListener('pagehide', pagehide);
  return { destroy() { clearInterval(timer); window.removeEventListener('pagehide', pagehide); trigger.onclick = null; panel.remove(); } };
}
