// Fragenbibliothek: Suche, Filter, Editor, Vorschau, Massenbearbeitung, Pakete, Dubletten
import { h } from '../ui/dom.js';
import { icon } from '../ui/icons.js';
import { answerInput } from '../ui/answer-input.js';
import { announce, button, confirmDialog, field, guarded, notice, openDialog, radioCards, toggle } from '../ui/components.js';
import { ALL_TYPES, CONTEXTS, hasOptions, INTENSITIES, LIMITS, MODULES, modulesFor } from '../core/schemas.js';
import { clone, fileSlug, plural } from '../core/utils.js';
import * as L from '../state/library-store.js';
import { segments } from '../game/cards.js';
import { copyText, download, pickFiles, readFiles, saveFile } from '../transfer/file-io.js';

const PAGE = 40;
const options = (map, first) => [first !== undefined && h('option', { value: '' }, first), ...Object.entries(map).map(([v, l]) => h('option', { value: v }, l))].filter(Boolean);
const BLANK = { text: '', category: '', subcategory: '', intensity: '', answerType: '', module: '', origin: '', active: '', tag: '', favorite: false };

export function libraryView(ctx) {
  const ui = (ctx.ui.lib ||= { filter: { ...BLANK }, page: 0, selected: new Set(), dup: null });
  const f = ui.filter;
  const cats = ctx.categories();
  const catalog = ctx.catalog();
  const found = L.filterQuestions(catalog, f, ctx.library.favorites);
  const pages = Math.max(1, Math.ceil(found.length / PAGE));
  ui.page = Math.min(ui.page, pages - 1);
  const shown = found.slice(ui.page * PAGE, (ui.page + 1) * PAGE);
  const fav = new Set(ctx.library.favorites);
  const setF = (patch) => { Object.assign(f, patch); ui.page = 0; ctx.render(); };
  const sel = (key, map, first, label) => field(label, h('select', { key: `f-${key}`, value: f[key], onChange: (e) => setF({ [key]: e.target.value, ...(key === 'category' ? { subcategory: '' } : {}) }) }, options(map, first)));
  let timer;
  const active = Object.entries(f).filter(([k, v]) => v && k !== 'text').length;
  const subMap = f.category ? Object.fromEntries((cats.find((c) => c.id === f.category)?.subcategories || []).map((s) => [s.id, s.name])) : {};
  const chosen = () => catalog.filter((q) => ui.selected.has(q.id));

  return h('div', { class: 'page' },
    h('div', { class: 'dash-head' }, h('div', null, h('h1', null, 'Fragenbibliothek'), h('p', { class: 'lead' }, `${catalog.length.toLocaleString('de-DE')} Fragen, ${catalog.filter((q) => q.active).length.toLocaleString('de-DE')} davon aktiv, ${ctx.library.custom.length} eigene`)), h('div', { class: 'dash-actions' }, button('Neue Frage', () => editor(ctx, null), { kind: 'primary', size: 'lg', icon: 'plus' }))),
    h('div', { class: 'search-row' }, h('div', { class: 'search' }, icon('search', 20), h('input', { type: 'search', 'aria-label': 'Fragen durchsuchen', placeholder: 'Fragen, Antworten oder Schlagwörter', value: f.text, key: 'lib-search', onInput: (e) => { clearTimeout(timer); const v = e.target.value; timer = setTimeout(() => setF({ text: v }), 220); } })), button('Nur Favoriten', () => setF({ favorite: !f.favorite }), { icon: 'star', pressed: f.favorite }), button('Weitere Werkzeuge', () => toolsDialog(ctx, ui), { icon: 'dots' })),
    h('details', { class: 'group', open: Boolean(ui.filterOpen), onToggle: (e) => { ui.filterOpen = e.target.open; } }, h('summary', null, active ? `Filter (${active} aktiv)` : 'Filter'), h('div', { class: 'filters' },
      sel('category', Object.fromEntries(cats.map((c) => [c.id, c.name])), 'Alle', 'Thema'), f.category && sel('subcategory', subMap, 'Alle', 'Unterthema'), sel('intensity', Object.fromEntries([1, 2, 3, 4].map((i) => [i, INTENSITIES[i].name])), 'Alle', 'Intensität'), sel('answerType', ALL_TYPES, 'Alle', 'Antwortformat'),
      sel('module', Object.fromEntries(Object.entries(MODULES).filter(([k]) => k !== 'custom').map(([k, m]) => [k, m.short])), 'Alle', 'Rundentyp'), sel('origin', { built_in: 'Originalbestand', changed: 'Geänderte Originale', custom: 'Eigene' }, 'Alle', 'Herkunft'), sel('active', { yes: 'Aktiv', no: 'Ausgeschaltet' }, 'Alle', 'Status'),
      field('Schlagwort', h('input', { type: 'text', value: f.tag, key: 'f-tag', onChange: (e) => setF({ tag: e.target.value }) }))), button('Filter zurücksetzen', () => setF({ ...BLANK }), { kind: 'ghost', icon: 'x' })),
    h('div', { class: 'list-head' }, h('p', { role: 'status' }, plural(found.length, 'Treffer', 'Treffer')), h('div', null, button(ui.selected.size ? `${ui.selected.size} ausgewählt: bearbeiten` : 'Auswahl bearbeiten', () => bulkDialog(ctx, ui, chosen()), { size: 'sm', disabled: !ui.selected.size, icon: 'pen', key: 'bulk' }), button(found.length && found.every((q) => ui.selected.has(q.id)) ? 'Auswahl aufheben' : 'Alle Treffer auswählen', () => { const all = found.every((q) => ui.selected.has(q.id)); for (const q of found) if (all) ui.selected.delete(q.id); else ui.selected.add(q.id); ctx.render(); }, { size: 'sm', key: 'select-all', disabled: !found.length }))),
    shown.length ? h('ul', { class: 'lib' }, shown.map((q) => h('li', { class: q.active ? '' : 'is-off' }, h('label', { class: 'lib-check' }, h('input', { type: 'checkbox', checked: ui.selected.has(q.id), key: `c-${q.id}`, 'aria-label': `Auswählen: ${q.promptSelf}`, onChange: (e) => { if (e.target.checked) ui.selected.add(q.id); else ui.selected.delete(q.id); ctx.render(); } })),
      h('button', { type: 'button', class: 'lib-main', key: `q-${q.id}`, onClick: () => previewDialog(ctx, q.id) }, h('span', { class: 'lib-text' }, q.promptSelf), h('span', { class: 'hint' }, `${ctx.categoryName(q.category)} · ${INTENSITIES[q.intensity].name} · ${ALL_TYPES[q.answerType]}${q.origin === 'custom' ? ' · eigene' : q.versions ? ' · geändert' : ''}${q.active ? '' : ' · ausgeschaltet'}`)),
      button(fav.has(q.id) ? 'Aus Favoriten entfernen' : 'Zu Favoriten', () => ctx.commitLibrary(L.toggleFavorite(ctx.library, q.id)), { icon: 'star', iconOnly: true, kind: 'ghost', pressed: fav.has(q.id), key: `fav-${q.id}` })))) : h('div', { class: 'empty' }, icon('search', 36), h('p', null, 'Keine Frage passt zu dieser Suche.'), button('Filter zurücksetzen', () => setF({ ...BLANK }))),
    pages > 1 && h('nav', { class: 'pager', 'aria-label': 'Seiten' }, button('Zurück', () => { ui.page -= 1; ctx.render(); window.scrollTo(0, 0); }, { icon: 'back', disabled: ui.page === 0, key: 'page-prev' }), h('span', null, `Seite ${ui.page + 1} von ${pages}`), button('Weiter', () => { ui.page += 1; ctx.render(); window.scrollTo(0, 0); }, { icon: 'next', after: true, disabled: ui.page >= pages - 1, key: 'page-next' })));
}

const gameText = (q) => (q.promptGameTemplate ? segments(q.promptGameTemplate, 'x').map((s) => (s.person ? 'Alex' : s.text)).join('') : q.context === 'spontaneous' ? q.promptSelf : `Was hat Alex geantwortet? „${q.promptSelf}“`);

function previewDialog(ctx, id) {
  const get = () => ctx.catalog().find((q) => q.id === id);
  openDialog({ title: 'Frage', wide: true, body: () => { const q = get(); return [
    h('h3', null, q.context === 'spontaneous' ? 'So steht sie im Spiel' : 'So sieht sie die Person'), h('div', { class: 'q-card preview' }, h('p', { class: 'preview-q', id: 'pv' }, q.promptSelf), q.answerType !== 'none' && q.context !== 'spontaneous' ? answerInput(q, null, () => {}, { roster: [{ id: 'a', name: 'Alex' }, { id: 'b', name: 'Bente' }, { id: 'c', name: 'Chris' }], labelledby: 'pv' }) : hasOptions(q) && h('ul', null, q.options.map((o) => h('li', null, o.label)))),
    q.context !== 'spontaneous' && [h('h3', null, 'So klingt sie im Spiel'), h('div', { class: 'game-preview' }, gameText(q))], q.discussionPrompt && h('p', null, h('strong', null, 'Gesprächsimpuls: '), q.discussionPrompt),
    h('dl', { class: 'summary' }, [['Thema', `${ctx.categoryName(q.category)} / ${ctx.categories().find((c) => c.id === q.category)?.subcategories.find((s) => s.id === q.subcategory)?.name || q.subcategory}`], ['Intensität', INTENSITIES[q.intensity].name], ['Einsatz', CONTEXTS[q.context]], ['Rundentypen', q.eligibleModules.map((m) => MODULES[m].short).join(', ')], ['Schlagwörter', q.tags.join(', ') || 'keine'], ['Version', String(q.revision)]].map(([k, v]) => h('div', null, h('dt', null, k), h('dd', null, v)))),
    q.versions?.length > 0 && h('details', { class: 'group' }, h('summary', null, `Frühere Versionen (${q.versions.length})`), h('ul', { class: 'versions' }, q.versions.map((v) => h('li', null, h('span', null, `Version ${v.revision}: ${v.promptSelf}`), button('Wiederherstellen', guarded(() => { const { revision, ...old } = v; ctx.commitLibrary(L.saveQuestion(ctx.library, { ...old, id }).library); announce(`Version ${revision} als neue Version übernommen`); d.refresh(); }), { size: 'sm', key: `v-${v.revision}` })))))]; },
  actions: () => { const q = get(); return [
    q.origin === 'custom' ? button('Löschen', async () => { if (await confirmDialog({ title: 'Frage löschen?', text: 'Die Frage verschwindet aus der Bibliothek. Schon verteilte Fragebögen behalten sie.', confirm: 'Löschen', danger: true })) { d.close(); ctx.ui.lib.selected.delete(id); ctx.commitLibrary(L.removeQuestion(ctx.library, id)); announce('Frage gelöscht'); } }, { kind: 'ghost', icon: 'trash' }) : ctx.library.overrides[id] && button('Original wiederherstellen', () => { ctx.commitLibrary(L.restoreBuiltin(ctx.library, id)); d.refresh(); announce('Original wiederhergestellt'); }, { kind: 'ghost', icon: 'undo' }),
    button(q.active ? 'Ausschalten' : 'Einschalten', () => { ctx.commitLibrary(L.patchQuestions(ctx.library, [id], { active: !q.active })); d.refresh(); }, { icon: q.active ? 'x' : 'check', key: 'pv-active' }), button('Duplizieren', () => { d.close(); const { versions, id: _, semanticGroup, ...copy } = clone(q); editor(ctx, { ...copy, origin: 'custom', revision: 1 }); }, { icon: 'copy' }), button('Bearbeiten', () => { d.close(); editor(ctx, clone(q)); }, { kind: 'primary', icon: 'pen' })].filter(Boolean); } });
  const d = { close: () => document.querySelector('dialog[open]')?.close(), refresh: () => { d.close(); previewDialog(ctx, id); } };
}

const DEFAULTS = {
  text: { maxLength: 300, multiline: false }, single_choice: { options: [{ id: 'a', label: '' }, { id: 'b', label: '' }, { id: 'c', label: '' }] }, multi_choice: { options: [{ id: 'a', label: '' }, { id: 'b', label: '' }, { id: 'c', label: '' }], minSelect: 1, maxSelect: 2 },
  dilemma: { options: [{ id: 'a', label: '' }, { id: 'b', label: '' }] }, scale: { min: 1, max: 10, step: 1, minLabel: 'gar nicht', maxLabel: 'voll und ganz' }, number: { min: 0, max: 100, unit: 'Stück', integer: true }, ranking: { options: [{ id: 'a', label: '' }, { id: 'b', label: '' }, { id: 'c', label: '' }] }, person: {}, none: { spontaneousKind: 'open' },
};
function editor(ctx, initial) {
  const cats = ctx.categories();
  const q = initial || { category: cats[0].id, subcategory: cats[0].subcategories[0].id, intensity: 1, tags: [], promptSelf: '', promptGameTemplate: '', discussionPrompt: '', answerType: 'text', context: 'prepared', allowReason: true, active: true, origin: 'custom', ...DEFAULTS.text };
  const before = clone(q);
  let errors = [];
  const reset = () => { q.eligibleModules = modulesFor(q); };
  const dialog = openDialog({ title: initial?.id ? 'Frage bearbeiten' : 'Neue Frage', wide: true, body: (d) => {
    const set = (k, v, refresh) => { q[k] = v; if (refresh) d.refresh(); };
    const text = (label, k, o = {}) => field(label, h(o.rows ? 'textarea' : 'input', { type: o.rows ? undefined : 'text', rows: o.rows, value: q[k] ?? '', maxlength: o.max || LIMITS.prompt, key: `ed-${k}`, onInput: (e) => set(k, e.target.value) }), o);
    const num = (label, k) => field(label, h('input', { type: 'number', value: q[k], key: `ed-${k}`, onInput: (e) => set(k, Number(e.target.value)) }));
    const spont = q.context === 'spontaneous';
    return [errors.length > 0 && notice('error', h('ul', null, errors.map((e) => h('li', null, e)))),
      initial?.id && initial.origin === 'built_in' && notice('info', 'Du änderst eine Originalfrage. Das Original lässt sich jederzeit wiederherstellen. Schon verteilte Fragebögen bleiben unverändert.'),
      h('div', { class: 'row' }, field('Einsatz', h('select', { key: 'ed-context', value: q.context, onChange: (e) => { q.context = e.target.value; if (q.context !== 'spontaneous' && q.answerType === 'none') Object.assign(q, { answerType: 'text' }, DEFAULTS.text); reset(); d.refresh(); } }, options(CONTEXTS))),
        field('Antwortformat', h('select', { key: 'ed-type', value: q.answerType, onChange: (e) => { for (const k of ['options', 'min', 'max', 'step', 'minLabel', 'maxLabel', 'unit', 'integer', 'minSelect', 'maxSelect', 'maxLength', 'multiline', 'spontaneousKind']) delete q[k]; Object.assign(q, { answerType: e.target.value }, clone(DEFAULTS[e.target.value])); reset(); d.refresh(); } }, options(spont ? { none: ALL_TYPES.none, dilemma: ALL_TYPES.dilemma } : Object.fromEntries(Object.entries(ALL_TYPES).filter(([k]) => k !== 'none')))), { hint: 'Beim Wechsel wird die passende Vorlage geladen.' })),
      text('Frage', 'promptSelf', { rows: 2, hint: spont ? 'Richtet sich an die ganze Runde.' : 'Richtet sich direkt an die Person: „Welches Lied magst du?“' }),
      !spont && text('Formulierung im Spiel', 'promptGameTemplate', { rows: 2, optional: true, hint: 'Mit {person} als Platzhalter für den Namen. Leer lassen für die Standardform. Änderst du nur die Frage, gilt automatisch die Standardform.' }),
      hasOptions(q) && h('fieldset', { class: 'plain' }, h('legend', null, 'Antwortmöglichkeiten'), q.options.map((o, i) => h('div', { class: 'opt-row' }, h('input', { type: 'text', value: o.label, maxlength: LIMITS.option, 'aria-label': `Möglichkeit ${i + 1}`, key: `opt-${o.id}`, onInput: (e) => { o.label = e.target.value; } }), q.answerType !== 'dilemma' && button(`Möglichkeit ${i + 1} entfernen`, () => { q.options.splice(i, 1); if (q.maxSelect) q.maxSelect = Math.min(q.maxSelect, q.options.length); d.refresh(); }, { icon: 'x', iconOnly: true, kind: 'ghost', disabled: q.options.length <= 2 }))),
        q.answerType !== 'dilemma' && button('Möglichkeit hinzufügen', () => { const id = 'abcdefghijklmnopqrstuvwxyz'.split('').find((c) => !q.options.some((o) => o.id === c)); q.options.push({ id, label: '' }); d.refresh(); d.element.querySelector(`[data-key="opt-${id}"]`)?.focus(); }, { size: 'sm', icon: 'plus', disabled: q.options.length >= LIMITS.options })),
      q.answerType === 'multi_choice' && h('div', { class: 'row' }, num('Mindestens', 'minSelect'), num('Höchstens', 'maxSelect')), q.answerType === 'scale' && [h('div', { class: 'row' }, num('Von', 'min'), num('Bis', 'max')), h('div', { class: 'row' }, text('Bedeutung links', 'minLabel', { max: 80 }), text('Bedeutung rechts', 'maxLabel', { max: 80 }))],
      q.answerType === 'number' && h('div', { class: 'row' }, text('Einheit', 'unit', { max: 30 }), num('Kleinster Wert', 'min'), num('Größter Wert', 'max')), q.answerType === 'text' && num('Höchstens Zeichen', 'maxLength'),
      q.answerType === 'none' && field('Art der Runde', h('select', { key: 'ed-kind', value: q.spontaneousKind, onChange: (e) => { q.spontaneousKind = e.target.value; reset(); } }, options({ open: 'Offene Gesprächsrunde', who: 'Wer würde eher …?' }))),
      h('div', { class: 'row' }, field('Thema', h('select', { key: 'ed-cat', value: q.category, onChange: (e) => { q.category = e.target.value; q.subcategory = cats.find((c) => c.id === q.category).subcategories[0].id; d.refresh(); } }, options(Object.fromEntries(cats.map((c) => [c.id, c.name]))))), field('Unterthema', h('select', { key: 'ed-sub', value: q.subcategory, onChange: (e) => set('subcategory', e.target.value) }, options(Object.fromEntries(cats.find((c) => c.id === q.category).subcategories.map((s) => [s.id, s.name]))))),
        field('Intensität', h('select', { key: 'ed-int', value: String(q.intensity), onChange: (e) => set('intensity', Number(e.target.value)) }, options(Object.fromEntries([1, 2, 3, 4].map((i) => [i, INTENSITIES[i].name])))))),
      field('Schlagwörter', h('input', { type: 'text', value: q.tags.join(', '), key: 'ed-tags', onInput: (e) => { q.tags = e.target.value.split(',').map((t) => t.trim()).filter(Boolean); } }), { optional: true, hint: 'Mit Komma trennen' }), text('Gesprächsimpuls nach der Auflösung', 'discussionPrompt', { rows: 2, optional: true }),
      !spont && [toggle('Freiwillige Begründung anbieten', q.allowReason, (v) => set('allowReason', v), { key: 'ed-reason' }), h('fieldset', { class: 'plain' }, h('legend', null, 'Erlaubte Rundentypen'), h('div', { class: 'checks' }, modulesFor(q).map((m) => toggle(MODULES[m].name, (q.eligibleModules || modulesFor(q)).includes(m), (on) => { const cur = q.eligibleModules || modulesFor(q); q.eligibleModules = on ? [...cur, m] : cur.filter((x) => x !== m); }, { key: `ed-m-${m}` }))))]]; },
  actions: (d) => [button('Abbrechen', () => d.close()), button('Speichern', () => {
    try {
      if (q.eligibleModules && !q.eligibleModules.length) throw Object.assign(new Error(), { errors: ['Wähle mindestens einen Rundentyp.'] });
      // Eine veraltete Spielformulierung würde die geänderte Frage falsch wiedergeben
      const meaning = (x) => JSON.stringify([x?.promptSelf, x?.options]);
      if (initial && q.promptGameTemplate === before.promptGameTemplate && meaning(q) !== meaning(before)) q.promptGameTemplate = '';
      if (q.answerType === 'dilemma' && !q.promptSelf.trim() && q.options.every((o) => o.label.trim())) q.promptSelf = `${q.options[0].label} oder ${q.options[1].label}?`;
      const { library, question } = L.saveQuestion(ctx.library, q);
      const similar = L.findDuplicates(L.effectiveCatalog(library)).filter((p) => [p.a.id, p.b.id].includes(question.id));
      ctx.commitLibrary(library); d.close();
      announce(similar.length ? `Gespeichert. Klingt ähnlich wie: „${(similar[0].a.id === question.id ? similar[0].b : similar[0].a).promptSelf}“` : 'Frage gespeichert');
    } catch (e) { errors = e.errors || [e.message]; d.refresh(); d.element.querySelector('.dialog-body').scrollTop = 0; }
  }, { kind: 'primary' })] });
  return dialog;
}

function bulkDialog(ctx, ui, chosen) {
  const plan = { active: '', intensity: '', category: '', subcategory: '', addTag: '', removeTag: '' };
  const cats = ctx.categories();
  const lines = () => [plan.active && (plan.active === 'yes' ? 'einschalten' : 'ausschalten'), plan.intensity && `Intensität auf „${INTENSITIES[plan.intensity].name}“ setzen`, plan.category && `in „${ctx.categoryName(plan.category)}“ verschieben`, plan.addTag.trim() && `Schlagwort „${plan.addTag.trim()}“ ergänzen`, plan.removeTag.trim() && `Schlagwort „${plan.removeTag.trim()}“ entfernen`].filter(Boolean);
  openDialog({ title: `${plural(chosen.length, 'Frage', 'Fragen')} bearbeiten`, wide: true, body: (d) => {
    const sel = (label, k, map) => field(label, h('select', { key: `b-${k}`, value: plan[k], onChange: (e) => { plan[k] = e.target.value; if (k === 'category') plan.subcategory = cats.find((c) => c.id === plan.category)?.subcategories[0].id || ''; d.refresh(); } }, options(map, 'Nicht ändern')));
    const txt = (label, k) => field(label, h('input', { type: 'text', maxlength: 40, value: plan[k], key: `b-${k}`, onChange: (e) => { plan[k] = e.target.value; d.refresh(); } }));
    return [h('div', { class: 'row' }, sel('Status', 'active', { yes: 'Einschalten', no: 'Ausschalten' }), sel('Intensität', 'intensity', Object.fromEntries([1, 2, 3, 4].map((i) => [i, INTENSITIES[i].name])))), h('div', { class: 'row' }, sel('Thema', 'category', Object.fromEntries(cats.map((c) => [c.id, c.name]))), plan.category && sel('Unterthema', 'subcategory', Object.fromEntries(cats.find((c) => c.id === plan.category).subcategories.map((s) => [s.id, s.name])))), h('div', { class: 'row' }, txt('Schlagwort ergänzen', 'addTag'), txt('Schlagwort entfernen', 'removeTag')),
      h('h3', null, 'Vorschau'), lines().length ? h('ul', null, lines().map((l) => h('li', null, l))) : h('p', { class: 'hint' }, 'Noch keine Änderung gewählt.'), h('details', { class: 'group' }, h('summary', null, 'Betroffene Fragen'), h('ul', null, chosen.slice(0, 100).map((q) => h('li', null, q.promptSelf)), chosen.length > 100 && h('li', null, `und ${chosen.length - 100} weitere`)))]; },
  actions: (d) => [button('Abbrechen', () => d.close()), button(`Auf ${plural(chosen.length, 'Frage', 'Fragen')} anwenden`, () => {
    const add = plan.addTag.trim(); const rm = plan.removeTag.trim().toLowerCase();
    ctx.commitLibrary(L.patchQuestions(ctx.library, chosen.map((q) => q.id), (q) => ({ ...(plan.active ? { active: plan.active === 'yes' } : {}), ...(plan.intensity ? { intensity: Number(plan.intensity) } : {}), ...(plan.category ? { category: plan.category, subcategory: plan.subcategory } : {}), tags: [...q.tags.filter((t) => t.toLowerCase() !== rm && t.toLowerCase() !== add.toLowerCase()), ...(add ? [add] : [])] })), { silent: true });
    ui.selected.clear(); d.close(); ctx.render(); announce('Änderungen angewendet');
  }, { kind: 'primary', disabled: !lines().length })] });
}

function toolsDialog(ctx, ui) {
  const item = (label, hint, ic, fn) => h('button', { type: 'button', class: 'home-link', key: label, onClick: () => { d.close(); fn(); } }, icon(ic, 24), h('span', null, h('strong', null, label), h('span', null, hint)));
  const d = openDialog({ title: 'Werkzeuge', body: [h('div', { class: 'menu-list' }, item('Fragenpaket exportieren', 'Auswahl, eigene oder alle Fragen als JSON', 'download', () => exportDialog(ctx, ui)), item('Fragenpaket importieren', 'Eine JSON-Datei prüfen und hinzufügen', 'upload', importPackFlow(ctx)), item('Themen verwalten', 'Eigene Themen und Unterthemen', 'list', () => categoryDialog(ctx)), item('Ähnliche Fragen finden', 'Automatische Vorschläge, keine Gewissheit', 'copy', () => duplicatesDialog(ctx)), item('Originalbestand wiederherstellen', 'Eigene Fragen bleiben erhalten', 'undo', async () => {
    const n = Object.keys(ctx.library.overrides).length;
    if (!n) { announce('Der Originalbestand ist unverändert.'); return; }
    const saveFirst = { on: true };
    if (await confirmDialog({ title: 'Originale wiederherstellen?', confirm: 'Wiederherstellen', danger: true, text: `Änderungen an ${plural(n, 'Originalfrage', 'Originalfragen')} werden verworfen, auch ausgeschaltete werden wieder aktiv.`, extra: toggle('Geänderte Fragen vorher als Paket speichern', true, (v) => { saveFirst.on = v; }, { key: 'save-first' }) })) {
      if (saveFirst.on && !download('AAG_Fragenpaket_Vor-Wiederherstellung.json', JSON.stringify(L.exportPack(ctx.library, Object.values(ctx.library.overrides), 'Vor Wiederherstellung'), null, 1))) { announce('Die Sicherung ließ sich nicht speichern. Es wurde nichts verändert.', 'error'); return; }
      ctx.commitLibrary(L.restoreBuiltin(ctx.library)); announce('Originalbestand wiederhergestellt'); }
  }))] });
}

function exportDialog(ctx, ui) {
  const all = ctx.catalog();
  const sets = { selected: ['Ausgewählte Fragen', all.filter((q) => ui.selected.has(q.id))], custom: ['Eigene Fragen', ctx.library.custom], favorites: ['Favoriten', all.filter((q) => ctx.library.favorites.includes(q.id))], all: ['Gesamte Bibliothek', all] };
  let set = Object.keys(sets).find((k) => sets[k][1].length); let name = '';
  openDialog({ title: 'Fragenpaket exportieren', body: (d) => [radioCards('exp', set, Object.entries(sets).map(([id, [n, l]]) => ({ id, name: n, hint: plural(l.length, 'Frage', 'Fragen'), disabled: !l.length })), (v) => { set = v; d.refresh(); }, { legend: 'Umfang' }), field('Name des Pakets', h('input', { type: 'text', maxlength: 40, value: name, key: 'pack-name', onInput: (e) => { name = e.target.value; } }), { optional: true }), h('p', { class: 'hint' }, 'Das Paket enthält nur Fragen, niemals Antworten.')],
    actions: (d) => [button('Abbrechen', () => d.close()), button('Speichern', async () => { const label = name.trim() || sets[set][0]; const text = JSON.stringify(L.exportPack(ctx.library, sets[set][1], label), null, 1); const saved = await saveFile(`AAG_Fragenpaket_${fileSlug(label)}.json`, text); if (saved === 'cancelled') return; if (saved !== 'failed') announce(saved === 'shared' ? 'Fragenpaket übergeben' : 'Download gestartet'); else announce((await copyText(text)) ? 'Speichern nicht möglich, Paket kopiert' : 'Speichern nicht möglich', 'error'); d.close(); }, { kind: 'primary', icon: 'download' })] });
}
const importPackFlow = (ctx) => guarded(async () => {
  const [file] = await readFiles((await pickFiles()).slice(0, 1), LIMITS.backupBytes);
  if (!file) return;
  let data; try { data = JSON.parse(file.text); } catch { throw new Error('Die Datei ist kein lesbares Fragenpaket.'); }
  L.readPack(data);
  const known = new Set(ctx.catalog().map((q) => q.id)); const same = data.questions.filter((q) => known.has(q.id)).length;
  let mode = 'skip';
  openDialog({ title: 'Fragenpaket importieren', body: (d) => [h('p', null, h('strong', null, String(data.name || 'Paket').slice(0, 60)), `: ${plural(data.questions.length, 'gültige Frage', 'gültige Fragen')}, davon ${data.questions.length - same} neu.`), same > 0 && radioCards('pack-mode', mode, [{ id: 'skip', name: 'Vorhandene Fragen behalten' }, { id: 'over', name: 'Abweichende als neue Version übernehmen', hint: 'Die bisherige Version bleibt im Verlauf.' }], (v) => { mode = v; d.refresh(); }, { legend: `${same} Fragen gibt es schon` })],
    actions: (d) => [button('Abbrechen', () => d.close()), button('Importieren', () => { const { library, result } = L.importPack(ctx.library, data, mode === 'over'); ctx.commitLibrary(library); d.close(); announce(`${result.added} neu, ${result.updated} aktualisiert, ${result.skipped} unverändert`); }, { kind: 'primary' })] });
});

function categoryDialog(ctx) {
  const inputs = {};
  openDialog({ title: 'Themen verwalten', wide: true, body: (d) => {
    const adder = (label, key, parent) => { const input = h('input', { type: 'text', maxlength: 40, key, 'aria-label': label, placeholder: label }); inputs[key] = input; return h('div', { class: 'add-row' }, input, button('Hinzufügen', guarded(() => { ctx.commitLibrary(L.addCategory(ctx.library, input.value, parent).library); d.refresh(); announce('Hinzugefügt'); }), { icon: 'plus', size: 'sm', key: `${key}-b` })); };
    const own = (c, parent) => h('span', { class: 'tools' }, button(`${c.name} umbenennen`, () => { const input = h('input', { type: 'text', value: c.name, maxlength: 40, key: 'ren' }); openDialog({ title: 'Umbenennen', body: [field('Name', input)], actions: (x) => [button('Abbrechen', () => x.close()), button('Speichern', guarded(() => { ctx.commitLibrary(L.renameCategory(ctx.library, c.id, input.value, parent)); x.close(); d.refresh(); }), { kind: 'primary' })] }); }, { icon: 'pen', iconOnly: true, kind: 'ghost', key: `ren-${c.id}` }), button(`${c.name} löschen`, guarded(() => { ctx.commitLibrary(L.deleteCategory(ctx.library, c.id, parent)); d.refresh(); }), { icon: 'trash', iconOnly: true, kind: 'ghost', key: `rmc-${c.id}` }));
    return [h('h3', null, 'Neues Thema'), adder('Name des Themas', 'new-cat'), ctx.categories().map((c) => { const extra = new Set((ctx.library.subcategories[c.id] || []).map((s) => s.id)); return h('details', { class: 'group', open: ui0.open === c.id, onToggle: (e) => { if (e.target.open) ui0.open = c.id; } }, h('summary', null, c.name, c.origin === 'custom' && h('span', { class: 'tag' }, 'eigenes')), c.origin === 'custom' && own(c), h('ul', null, c.subcategories.map((s) => h('li', null, s.name, extra.has(s.id) && own(s, c.id)))), adder(`Unterthema in ${c.name}`, `sub-${c.id}`, c.id)); })]; },
  actions: (d) => [button('Fertig', () => d.close(), { kind: 'primary' })] });
}
const ui0 = { open: null };

function duplicatesDialog(ctx) {
  const pairs = L.findDuplicates(ctx.catalog().filter((q) => q.active), 0.5).slice(0, 60);
  openDialog({ title: 'Ähnliche Fragen', wide: true, body: [h('p', { class: 'hint' }, 'Verglichen werden Wörter und Antwortmöglichkeiten. Ähnlich heißt nicht automatisch doppelt.'), pairs.length ? h('ul', { class: 'pairs' }, pairs.map((p) => h('li', null, h('span', { class: 'tag' }, `${Math.round(p.score * 100)} % ähnlich`), [p.a, p.b].map((q) => h('div', null, h('p', null, q.promptSelf), button('Ansehen', () => previewDialog(ctx, q.id), { size: 'sm', key: `pa-${p.a.id}-${q.id}` })))))) : h('p', null, 'Keine auffällig ähnlichen Fragen gefunden.')] });
}
