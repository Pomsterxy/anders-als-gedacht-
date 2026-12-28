// Bibliothek: eingebauter Bestand + getrennt gespeicherte Übersteuerungen und eigene Fragen.
import { builtinCatalog } from '../questions/builtin-catalog.js';
import { clone, normalizeText, uid } from '../core/utils.js';
import { isId, isObject, isText, LIMITS, modulesFor, validateQuestion } from '../core/schemas.js';

export const emptyLibrary = () => ({ schemaVersion: 1, overrides: {}, custom: [], categories: [], subcategories: {}, favorites: [] });

export function effectiveCatalog(lib) {
  const { questions } = builtinCatalog();
  return [...questions.map((q) => (lib.overrides[q.id] ? { ...q, ...lib.overrides[q.id] } : q)), ...lib.custom];
}
export function effectiveCategories(lib) {
  const { categories } = builtinCatalog();
  return [...categories, ...lib.categories].map((c) => ({ ...c, subcategories: [...(c.subcategories || []), ...(lib.subcategories[c.id] || [])] }));
}

/** Fehlende abgeleitete Felder ergänzen und Module auf zulässige begrenzen */
export function completeQuestion(draft) {
  const q = { ...draft };
  q.promptSelf = String(q.promptSelf || '').trim();
  q.promptGameTemplate = String(q.promptGameTemplate || '').trim();
  q.discussionPrompt = String(q.discussionPrompt || '').trim();
  q.semanticGroup = q.semanticGroup || q.id;
  const possible = modulesFor(q);
  const chosen = (q.eligibleModules || []).filter((m) => possible.includes(m));
  q.eligibleModules = chosen.length ? chosen : possible;
  return q;
}

const VERSION_LIMIT = 8;
const strip = ({ versions, ...q }) => q;

/** Speichert eine bearbeitete Frage als neue Version. Wirft bei ungültigen Daten. */
export function saveQuestion(lib, draft) {
  const next = clone(lib);
  const q = completeQuestion(draft);
  const isNew = !q.id;
  if (isNew) { q.id = uid('q_eigen'); q.semanticGroup = q.id; q.revision = 1; q.origin = 'custom'; q.active = q.active ?? true; }
  const current = isNew ? null : effectiveCatalog(lib).find((x) => x.id === q.id);
  if (current) {
    q.revision = current.revision + 1;
    q.versions = [strip(current), ...(current.versions || [])].slice(0, VERSION_LIMIT);
  }
  const errors = validateQuestion(q);
  if (errors.length) throw Object.assign(new Error(errors.join(' ')), { errors });
  if (q.origin === 'built_in') next.overrides[q.id] = q;
  else {
    const i = next.custom.findIndex((x) => x.id === q.id);
    if (i < 0) next.custom.push(q); else next.custom[i] = q;
  }
  return { library: next, question: q };
}

/** Aktivstatus und Organisationsfelder ändern keine Frageversion. */
export function patchQuestions(lib, ids, patch) {
  const next = clone(lib);
  const wanted = new Set(ids);
  for (const q of effectiveCatalog(lib)) {
    if (!wanted.has(q.id)) continue;
    const changed = { ...q, ...(typeof patch === 'function' ? patch(q) : patch) };
    if (validateQuestion(changed).length) continue;
    if (q.origin === 'built_in') next.overrides[q.id] = changed;
    else next.custom[next.custom.findIndex((x) => x.id === q.id)] = changed;
  }
  return next;
}

export function removeQuestion(lib, id) {
  const next = clone(lib);
  next.custom = next.custom.filter((q) => q.id !== id);
  next.favorites = next.favorites.filter((f) => f !== id);
  return next;
}

export function restoreBuiltin(lib, id) {
  const next = clone(lib);
  if (id) delete next.overrides[id]; else next.overrides = {};
  return next;
}

export function toggleFavorite(lib, id) {
  const next = clone(lib);
  next.favorites = next.favorites.includes(id) ? next.favorites.filter((f) => f !== id) : [...next.favorites, id];
  return next;
}

export function addCategory(lib, name, parentId = null) {
  const clean = String(name).trim();
  if (!isText(clean, 40, 2)) throw new Error('Der Name braucht 2 bis 40 Zeichen.');
  const all = effectiveCategories(lib);
  const siblings = parentId ? all.find((c) => c.id === parentId)?.subcategories || [] : all;
  if (siblings.some((c) => c.name.toLowerCase() === clean.toLowerCase())) throw new Error('Diesen Namen gibt es schon.');
  const next = clone(lib);
  if (parentId) {
    const id = uid('sub');
    (next.subcategories[parentId] ||= []).push({ id, name: clean });
    return { library: next, id };
  }
  const id = uid('cat');
  next.categories.push({ id, name: clean, origin: 'custom', subcategories: [{ id: 'allgemein', name: 'Allgemein' }] });
  return { library: next, id };
}

export function renameCategory(lib, id, name, parentId = null) {
  const clean = String(name).trim();
  if (!isText(clean, 40, 2)) throw new Error('Der Name braucht 2 bis 40 Zeichen.');
  const next = clone(lib);
  const item = (parentId ? next.subcategories[parentId] || [] : next.categories).find((c) => c.id === id);
  if (item) item.name = clean;
  return next;
}

export function deleteCategory(lib, id, parentId = null) {
  const used = effectiveCatalog(lib).some((q) => (parentId ? q.category === parentId && q.subcategory === id : q.category === id));
  if (used) throw new Error('Es gibt noch Fragen in diesem Thema. Verschiebe oder lösche sie zuerst.');
  const next = clone(lib);
  if (parentId) next.subcategories[parentId] = (next.subcategories[parentId] || []).filter((c) => c.id !== id);
  else { next.categories = next.categories.filter((c) => c.id !== id); delete next.subcategories[id]; }
  return next;
}

export function filterQuestions(questions, f, favorites = []) {
  const terms = normalizeText(f.text || '').split(' ').filter(Boolean);
  const fav = new Set(favorites);
  return questions.filter((q) => {
    if (f.category && q.category !== f.category) return false;
    if (f.subcategory && q.subcategory !== f.subcategory) return false;
    if (f.intensity && q.intensity !== Number(f.intensity)) return false;
    if (f.answerType && q.answerType !== f.answerType) return false;
    if (f.module && !q.eligibleModules.includes(f.module)) return false;
    if (f.origin === 'changed' ? !(q.origin === 'built_in' && q.versions) : f.origin && q.origin !== f.origin) return false;
    if (f.active === 'yes' && !q.active) return false;
    if (f.active === 'no' && q.active) return false;
    if (f.favorite && !fav.has(q.id)) return false;
    if (f.tag && !q.tags.some((t) => normalizeText(t) === normalizeText(f.tag))) return false;
    if (terms.length) {
      const hay = normalizeText([q.promptSelf, q.promptGameTemplate, q.discussionPrompt, q.tags.join(' '), (q.options || []).map((o) => o.label).join(' ')].join(' '));
      if (!terms.every((t) => hay.includes(t))) return false;
    }
    return true;
  });
}

const STOP = new Set('der die das ein eine einen einem einer und oder du dir dich dein deine deinen deinem deiner ist in im am an auf zu mit fur von was wer wie welche welcher welches welchen wurdest wurde lieber wer wer am ehesten aus dieser runde hast hat bist war als es den dem des'.split(' '));
const wordsOf = (q) => new Set(normalizeText([q.promptSelf, ...(q.options || []).map((o) => o.label)].join(' ')).split(' ').filter((w) => w.length > 2 && !STOP.has(w)));

/** Heuristische Dublettensuche. Treffer sind Vorschläge, keine Gewissheit. */
export function findDuplicates(questions, threshold = 0.6) {
  const sets = questions.map(wordsOf);
  const index = new Map();
  const pairs = [];
  sets.forEach((set, i) => {
    const hits = new Map();
    for (const w of set) {
      for (const j of index.get(w) || []) hits.set(j, (hits.get(j) || 0) + 1);
      if (!index.has(w)) index.set(w, []);
    }
    for (const [j, common] of hits) {
      const score = common / (set.size + sets[j].size - common);
      if (score >= threshold && common >= 2) pairs.push({ a: questions[j], b: questions[i], score });
      else if (normalizeText(questions[i].promptSelf) === normalizeText(questions[j].promptSelf) && !(questions[i].options)) pairs.push({ a: questions[j], b: questions[i], score: 1 });
    }
    for (const w of set) index.get(w).push(i);
  });
  return pairs.sort((x, y) => y.score - x.score);
}

/** Fragenpaket (ohne persönliche Antworten) */
export function exportPack(lib, questions, name) {
  const cats = new Set(questions.map((q) => q.category));
  const custom = effectiveCategories(lib).filter((c) => cats.has(c.id));
  return { type: 'aag.questions', schemaVersion: 1, name, exportedAt: new Date().toISOString(),
    categories: custom.map((c) => ({ id: c.id, name: c.name, origin: c.origin, subcategories: c.subcategories })), questions: questions.map(strip) };
}

export function readPack(data) {
  if (!isObject(data) || data.type !== 'aag.questions') throw new Error('Das ist kein Fragenpaket.');
  if (data.schemaVersion !== 1) throw new Error('Dieses Fragenpaket stammt aus einer anderen Programmversion.');
  if (!Array.isArray(data.questions) || !data.questions.length) throw new Error('Das Fragenpaket ist leer.');
  if (data.questions.length > LIMITS.libraryQuestions) throw new Error('Das Fragenpaket ist zu groß.');
  if (!Array.isArray(data.categories) || data.categories.length > 200
    || data.categories.some((c) => !isObject(c) || !isId(c.id) || !isText(c.name, 60) || !Array.isArray(c.subcategories) || c.subcategories.some((s) => !isObject(s) || !isId(s.id) || !isText(s.name, 60)))) throw new Error('Die Themenliste im Fragenpaket ist beschädigt.');
  const ids = new Set();
  const cats = new Map(data.categories.map((c) => [c.id, new Set(c.subcategories.map((s) => s.id))]));
  data.questions.forEach((q, i) => {
    const errors = validateQuestion(q);
    if (!errors.length && ids.has(q.id)) errors.push('Die ID kommt doppelt vor.');
    if (!errors.length && !cats.get(q.category)?.has(q.subcategory)) errors.push('Das Thema ist im Paket nicht beschrieben.');
    if (errors.length) throw new Error(`Frage ${i + 1} ist ungültig: ${errors[0]}`);
    ids.add(q.id);
  });
  return data;
}

/** Fügt ein geprüftes Paket hinzu. Gleiche IDs: überspringen oder als neue Version übernehmen. */
export function importPack(lib, data, overwrite) {
  readPack(data);
  const next = clone(lib);
  const builtin = new Map(builtinCatalog().questions.map((q) => [q.id, q]));
  const known = new Map(effectiveCatalog(lib).map((q) => [q.id, q]));
  const have = new Map(effectiveCategories(lib).map((c) => [c.id, c]));
  for (const c of data.categories) {
    const mine = have.get(c.id);
    if (!mine) next.categories.push({ id: c.id, name: c.name, origin: 'custom', subcategories: clone(c.subcategories) });
    else for (const s of c.subcategories) if (!mine.subcategories.some((x) => x.id === s.id)) (next.subcategories[c.id] ||= []).push({ id: s.id, name: s.name });
  }
  const result = { added: 0, updated: 0, skipped: 0 };
  const same = (a, b) => JSON.stringify(strip(a)) === JSON.stringify(strip(b));
  for (const raw of data.questions) {
    const old = known.get(raw.id);
    const q = { ...clone(raw), origin: builtin.has(raw.id) ? 'built_in' : 'custom' };
    if (!old) { next.custom.push(q); result.added += 1; } else if (same(old, q) || !overwrite) result.skipped += 1;
    else {
      q.revision = Math.max(q.revision, old.revision + 1);
      q.versions = [strip(old), ...(old.versions || [])].slice(0, VERSION_LIMIT);
      if (q.origin === 'built_in') next.overrides[q.id] = q; else next.custom[next.custom.findIndex((x) => x.id === q.id)] = q;
      result.updated += 1;
    }
  }
  return { library: next, result };
}

export function validateLibrary(lib) {
  if (!isObject(lib) || lib.schemaVersion !== 1 || !isObject(lib.overrides) || !Array.isArray(lib.custom) || !Array.isArray(lib.categories)
    || !isObject(lib.subcategories) || !Array.isArray(lib.favorites)) return false;
  const cat = (c) => isObject(c) && isId(c.id) && isText(c.name, 60);
  return lib.custom.length <= LIMITS.libraryQuestions && lib.categories.every((c) => cat(c) && Array.isArray(c.subcategories) && c.subcategories.every(cat))
    && Object.values(lib.subcategories).every((l) => Array.isArray(l) && l.every(cat))
    && lib.custom.every((q) => !validateQuestion(q).length) && Object.entries(lib.overrides).every(([id, q]) => q?.id === id && !validateQuestion(q).length)
    && lib.favorites.every(isId);
}
