// Anwendungszustand der Hauptanwendung: ein aktiver Spieleabend, Bibliothek, Einstellungen, Navigation.
import { createStorage } from '../state/storage.js';
import { createPackages, validateEvent } from '../state/event-store.js';
import { startRotation } from '../questions/rotation.js';
import { effectiveCatalog, effectiveCategories, emptyLibrary, validateLibrary } from '../state/library-store.js';
import { initialSettings } from '../core/config.js';
import { displayInitials, displayNames } from '../core/participants.js';
import { restoreTimer } from '../game/engine.js';
import { announce } from '../ui/components.js';
import { setSound } from '../ui/audio.js';

export function createContext(render) {
  const storage = createStorage();
  const problems = [];
  const load = (key, valid, fallback) => {
    const r = storage.read(key);
    if (r.value !== undefined && valid(r.value)) return r.value;
    if (r.corrupt || r.value !== undefined) {
      // Beschädigtes nicht stillschweigend überschreiben, sondern beiseitelegen
      problems.push(key);
      storage.write(`defekt:${key}`, r.value ?? 'nicht lesbar');
    }
    return fallback;
  };
  const memory = {};
  const ctx = {
    storage, problems, event: null, undo: null, ui: {},
    settings: { ...initialSettings(), ...load('settings', (s) => s && typeof s === 'object', {}) },
    library: load('library', validateLibrary, emptyLibrary()),
    render,
    route: () => (location.hash.replace(/^#\/?/, '') || 'start').split('/'),
    go(path) { if (location.hash === `#/${path}`) render(true); else location.hash = `#/${path}`; },
    events() {
      const keys = storage.available ? storage.keys('event:') : Object.keys(memory);
      const read = (k) => (storage.available ? storage.read(k).value : memory[k]);
      return keys.map(read).filter((e) => e && validateEvent(e)).sort((a, b) => b.createdAt.localeCompare(a.createdAt));
    },
    open(id) {
      const e = ctx.events().find((x) => x.id === id);
      if (!e) return false;
      ctx.event = restoreTimer(e);
      ctx.undo = null; ctx.ui = {};
      ctx.saveSettings({ activeEvent: id });
      return true;
    },
    /** Einziger Schreibweg für Veranstaltungsdaten */
    commit(event, { silent } = {}) {
      const card = event.session?.current; if (card && card.cardId !== ctx.event?.session?.current?.cardId) ctx.remember([card.group, card.story].filter(Boolean));
      ctx.event = event;
      if (storage.available) storage.write(`event:${event.id}`, event); else memory[`event:${event.id}`] = event;
      if (!silent) render();
    },
    /** Was an früheren Abenden dran war, das Neueste zuletzt. Bleibt auf diesem Gerät. */
    seen: () => (Array.isArray(ctx.settings.seen) ? ctx.settings.seen.filter((x) => typeof x === 'string') : []),
    remember(keys) { if (keys.length) { const now = new Set(keys); ctx.saveSettings({ seen: [...ctx.seen().filter((x) => !now.has(x)), ...now].slice(-1500) }); } },
    /** Neue Fragebögen; macht in jedem Thema dort weiter, wo der letzte Abend aufgehört hat */
    createPackages(event, ids) {
      const known = new Set(ctx.settings.rotation ? [] : ctx.events().flatMap((e) => Object.values(e.questionStore).map((q) => q.id)));
      const start = startRotation(ctx.settings.rotation, event.config.categoryWeights, ctx.catalog(), known);
      const result = createPackages(event, ctx.catalog(), ids, start);
      ctx.saveSettings({ rotation: { ...ctx.settings.rotation, ...result.rotation } }); ctx.remember(result.used.map((q) => q.semanticGroup));
      return result;
    },
    deleteEvent(id) {
      storage.remove(`event:${id}`);
      storage.remove(`defekt:event:${id}`);
      delete memory[`event:${id}`];
      if (ctx.event?.id === id) ctx.event = null;
      ctx.undo = null; ctx.ui = {};
      if (ctx.settings.activeEvent === id) ctx.saveSettings({ activeEvent: null });
    },
    commitLibrary(library, { silent } = {}) { ctx.library = library; cache = null; storage.write('library', library); if (!silent) render(); },
    saveSettings(patch) { Object.assign(ctx.settings, patch); storage.write('settings', ctx.settings); applySettings(); },
    catalog: () => fill().catalog,
    categories: () => fill().categories,
    categoryName: (id) => fill().names[id] || { eigene: 'Eigene Fragen', aktion: 'Aktion' }[id] || 'Weiteres Thema',
    categoryNames: () => fill().names,
    names: () => displayNames(ctx.event.participants),
    initials: () => displayInitials(ctx.event.participants),
  };
  let cache = null;
  const fill = () => {
    if (!cache) { const categories = effectiveCategories(ctx.library); cache = { catalog: effectiveCatalog(ctx.library), categories, names: Object.fromEntries(categories.map((c) => [c.id, c.name])) }; }
    return cache;
  };
  function applySettings() {
    setSound(ctx.settings.sound);
    document.documentElement.dataset.motion = ctx.settings.motion;
    document.documentElement.style.setProperty('--game-scale', ctx.settings.textScale);
  }
  applySettings();
  if (ctx.settings.activeEvent) ctx.open(ctx.settings.activeEvent);

  // Derselbe Spieleabend in zwei Fenstern: neueren Stand übernehmen statt gegenseitig überschreiben
  window.addEventListener('storage', (e) => {
    if (!ctx.event || e.key !== storage.fullKey(`event:${ctx.event.id}`)) return;
    if (e.newValue === null) { ctx.event = null; ctx.go('start'); announce('Der Spieleabend wurde in einem anderen Fenster gelöscht.'); return; }
    if (ctx.open(ctx.event.id)) { render(); announce('Stand aus einem anderen Fenster übernommen.'); }
  });
  window.addEventListener('beforeunload', (e) => { if (ctx.event && storage.status !== 'saved' && !ctx.ui.backedUp) { e.preventDefault(); e.returnValue = ''; } });
  return ctx;
}
