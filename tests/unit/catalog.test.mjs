import test from 'node:test';
import assert from 'node:assert/strict';
import { builtinCatalog } from '../../src/questions/builtin-catalog.js';
import { validateQuestion } from '../../src/core/schemas.js';
import { normalizeText } from '../../src/core/utils.js';
import { PROFILES } from '../../src/core/config.js';
import { checkFeasibility } from '../../src/questions/generator.js';
import { spontaneousPool } from '../../src/game/cards.js';
import { applyProfile, createPackages } from '../../src/state/event-store.js';
import { makeEvent } from '../fixtures/make.mjs';
import * as L from '../../src/state/library-store.js';

const { questions, categories } = builtinCatalog();

test('T40 Katalog: Mindestzahl, eindeutige IDs, gültige Datensätze, Vielfalt', () => {
  assert.ok(questions.length >= 1200, `nur ${questions.length}`);
  assert.equal(new Set(questions.map((q) => q.id)).size, questions.length);
  for (const q of questions) assert.deepEqual(validateQuestion(q), [], `${q.id}: ${q.promptSelf}`);
  assert.equal(categories.length, 13);
  for (const c of categories) assert.ok(questions.filter((q) => q.category === c.id).length >= 75, c.id);
  for (const t of ['text', 'single_choice', 'multi_choice', 'dilemma', 'scale', 'number', 'ranking', 'person', 'none']) assert.ok(questions.filter((q) => q.answerType === t).length >= 15, t);
  for (const i of [1, 2, 3, 4]) assert.ok(questions.filter((q) => q.intensity === i).length >= 40, `Stufe ${i}`);
});

test('T40 Katalog: keine wortgleichen Fragen, keine Platzhalter, keine sehr ähnlichen Paare', () => {
  const seen = new Map();
  for (const q of questions) {
    const k = normalizeText(q.promptSelf + (q.options || []).map((o) => o.label).join(' '));
    assert.ok(!seen.has(k), `${q.promptSelf} doppelt`);
    seen.set(k, q.id);
    assert.doesNotMatch(q.promptSelf, /lorem|todo|xxx|platzhalter|beispielfrage/i);
    assert.doesNotMatch(q.promptSelf + q.discussionPrompt + q.promptGameTemplate, / (\/\/|>>|=) |\|/, q.id);
  }
  const close = L.findDuplicates(questions, 0.75);
  assert.deepEqual(close.map((p) => `${p.a.promptSelf} <> ${p.b.promptSelf}`), []);
});

test('T40 Fragenbibliothek aus der Tabelle: vollständig, richtig zugeordnet, ohne mechanische Spieltexte', () => {
  const lib = questions.filter((q) => q.id.startsWith('q_bib_'));
  assert.equal(lib.length, 1192); assert.equal(questions.length, 2644);
  const subs = new Map(categories.map((c) => [c.id, c.subcategories.map((s) => s.id)]));
  for (const c of categories) { assert.equal(new Set(subs.get(c.id)).size, c.subcategories.length, c.id); assert.equal(new Set(c.subcategories.map((s) => s.name.replace('&', 'und').toLowerCase())).size, c.subcategories.length, c.id); }
  for (const q of lib) { assert.ok(subs.get(q.category).includes(q.subcategory), q.id); assert.doesNotMatch(q.promptGameTemplate, /^Was hat \{person\} geantwortet/); }
  const by = (t) => lib.filter((q) => q.answerType === t).length;
  assert.deepEqual(['text', 'dilemma', 'scale', 'single_choice', 'ranking', 'person', 'number', 'multi_choice', 'none'].map(by), [729, 157, 57, 39, 18, 13, 12, 7, 160]);
  const tea = lib.find((q) => q.id === 'q_bib_alltag_0008');
  assert.deepEqual(tea.options.map((o) => o.label), ['Kaffee', 'Tee', 'Wasser', 'Saft', 'Etwas anderes']);
});

test('T41 Suche, Filter, Editor, Version, Favorit, Duplikat, Massenbearbeitung, Wiederherstellung', () => {
  let lib = L.emptyLibrary();
  assert.equal(L.filterQuestions(questions, { text: 'warm duschen spülmaschine' }).length, 1);
  assert.ok(L.filterQuestions(questions, { category: 'reisen', intensity: '1', answerType: 'ranking' }).every((q) => q.category === 'reisen' && q.answerType === 'ranking'));
  const cat = L.addCategory(lib, 'Testthema'); lib = cat.library;
  assert.throws(() => L.addCategory(lib, 'testthema'));
  const base = { category: cat.id, subcategory: 'allgemein', intensity: 1, tags: ['neu'], promptSelf: 'Welche Testfrage gefällt dir?', answerType: 'text', maxLength: 200, context: 'prepared', allowReason: true };
  const saved = L.saveQuestion(lib, base); lib = saved.library;
  assert.throws(() => L.saveQuestion(lib, { ...base, promptSelf: '' }));
  const edited = L.saveQuestion(lib, { ...saved.question, promptSelf: 'Welche Testfrage gefällt dir wirklich?' }); lib = edited.library;
  assert.equal(edited.question.revision, 2);
  assert.equal(edited.question.versions[0].promptSelf, 'Welche Testfrage gefällt dir?');
  const { id, ...copy } = edited.question;
  lib = L.saveQuestion(lib, { ...copy, semanticGroup: undefined }).library;
  assert.equal(lib.custom.length, 2);
  assert.ok(L.findDuplicates(L.effectiveCatalog(lib), 0.6).some((p) => p.a.category === cat.id));
  lib = L.toggleFavorite(lib, id);
  assert.equal(L.filterQuestions(L.effectiveCatalog(lib), { favorite: true }, lib.favorites).length, 1);
  const two = questions.slice(0, 2).map((q) => q.id);
  lib = L.patchQuestions(lib, two, { active: false });
  assert.equal(L.effectiveCatalog(lib).filter((q) => !q.active).length, 2);
  lib = L.restoreBuiltin(lib);
  assert.equal(L.effectiveCatalog(lib).filter((q) => !q.active).length, 0);
  assert.equal(lib.custom.length, 2, 'eigene Fragen bleiben');
  assert.throws(() => L.deleteCategory(lib, cat.id));
  assert.ok(L.validateLibrary(lib));
});

test('T42 Fragenpaket: verlustfreier Roundtrip, ungültige Pakete werden abgewiesen', () => {
  let lib = L.addCategory(L.emptyLibrary(), 'Mein Thema');
  lib = L.saveQuestion(lib.library, { category: lib.id, subcategory: 'allgemein', intensity: 2, tags: ['a'], promptSelf: 'Roundtrip mit „Umlauten“ äöü?', answerType: 'ranking', options: [{ id: 'a', label: 'X' }, { id: 'b', label: 'Y' }], context: 'prepared', allowReason: true });
  const pack = JSON.parse(JSON.stringify(L.exportPack(lib.library, [lib.question, questions[0]], 'Test')));
  const { library, result } = L.importPack(L.emptyLibrary(), pack, false);
  assert.deepEqual(result, { added: 1, updated: 0, skipped: 1 });
  assert.deepEqual(library.custom[0], lib.question);
  assert.throws(() => L.readPack({ ...pack, questions: [{ ...lib.question, options: [] }] }), /Frage 1/);
  assert.throws(() => L.readPack({ type: 'x' }));
  assert.throws(() => L.readPack({ ...pack, schemaVersion: 9 }));
  assert.throws(() => L.readPack({ ...pack, questions: [lib.question, lib.question] }), /doppelt/);
});

test('Sinnliche Fragen: nur im eigenen Stil, dort für zwei bis acht Personen genug', () => {
  for (const profile of Object.keys(PROFILES)) for (const n of [2, 4, 8]) {
    const e = createPackages(applyProfile(makeEvent(n), profile), questions).event; const used = Object.values(e.questionStore).map((q) => q.category);
    const all = [...used, ...spontaneousPool(e, questions).map((q) => q.category)];
    if (profile !== 'sensual') { assert.ok(!all.includes('sinnlich'), profile); continue; }
    assert.ok(used.every((c) => c === 'sinnlich')); assert.ok(checkFeasibility(questions, e.config, n).ok);
    for (const p of e.participants) assert.equal(e.assignments[p.packageId].questions.length, 12);
  }
});
