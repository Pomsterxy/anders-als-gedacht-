import test from 'node:test';
import assert from 'node:assert/strict';
import { catalog, makeEvent } from '../fixtures/make.mjs';
import { createPackages, packageFor, editPackage, newInstance, addParticipant, removeParticipant } from '../../src/state/event-store.js';
import { checkFeasibility, sharedCount } from '../../src/questions/generator.js';
import { largestRemainder } from '../../src/core/utils.js';
import { displayInitials, displayNames } from '../../src/core/participants.js';
import { PROFILES } from '../../src/core/config.js';

const packs = (e) => e.participants.map((p) => packageFor(e, p.id));

test('T03/T04 Teilnehmende: stabile IDs, eindeutige Farben, Namen und Initialen', () => {
  for (const n of [2, 6, 12, 20]) {
    const e = makeEvent(n);
    assert.equal(new Set(e.participants.map((p) => p.id)).size, n);
    assert.equal(new Set(e.participants.map((p) => p.color)).size, n);
    assert.equal(new Set(Object.values(displayInitials(e.participants))).size, n);
  }
  const twins = makeEvent(2, {}, ['Max', 'max']);
  assert.deepEqual(Object.values(displayNames(twins.participants)), ['Max (1)', 'max (2)']);
  const e = createPackages(twins, catalog).event;
  const [a, b] = packs(e);
  assert.notEqual(a.packageId, b.packageId);
  assert.notEqual(a.participantId, b.participantId);
});

test('T05 Identische Fragen: gleiche IDs und Versionen für alle', () => {
  const e = createPackages(makeEvent(4, { distribution: 'identical', count: 10 }), catalog).event;
  const lists = packs(e).map((p) => p.questions.map((x) => `${x.q.id}@${x.q.revision}`).sort());
  for (const l of lists) assert.deepEqual(l, lists[0]);
});

test('T06 Individuelle Fragen: überschneidungsfrei und ohne interne Dubletten', () => {
  const { event, report } = createPackages(makeEvent(6, { distribution: 'individual', count: 15 }), catalog);
  const all = packs(event).flatMap((p) => p.questions.map((x) => x.q.id));
  assert.equal(new Set(all).size, 90);
  assert.equal(report.overlaps, 0);
  for (const p of packs(event)) assert.equal(new Set([...p.questions, ...p.replacements].map((x) => x.q.semanticGroup)).size, p.questions.length + p.replacements.length);
});

test('T07 Gemischte Verteilung: Rundung des gemeinsamen Anteils', () => {
  for (const [count, sharedPct, expected] of [[10, 35, 4], [10, 34, 3], [7, 50, 4], [12, 0, 0], [12, 100, 12], [5, 10, 1]]) {
    const config = { distribution: 'mixed', count, sharedPct };
    assert.equal(sharedCount(config), expected);
    const e = createPackages(makeEvent(3, config), catalog).event;
    const lists = packs(e).map((p) => new Set(p.questions.map((x) => x.q.id)));
    assert.equal([...lists[0]].filter((id) => lists.every((l) => l.has(id))).length, expected);
    for (const l of lists) assert.equal(l.size, count);
  }
  assert.deepEqual(largestRemainder(10, { a: 1, b: 1, c: 1 }), { a: 4, b: 3, c: 3 });
});

test('T08 Enger Pool: klare Hinweise, keine Grenzverletzung, keine Endlosschleife', () => {
  const e = makeEvent(5, { distribution: 'individual', count: 60 });
  e.config.categoryWeights = Object.fromEntries(Object.keys(e.config.categoryWeights).map((c) => [c, c === 'kindheit' ? 1 : 0]));
  e.config.maxIntensity = 1;
  const check = checkFeasibility(catalog, e.config, 5);
  assert.equal(check.ok, false);
  const { event, report } = createPackages(e, catalog);
  assert.equal(report.shortages.length, 5);
  for (const p of packs(event)) for (const x of [...p.questions, ...p.replacements]) { assert.equal(x.q.intensity, 1); assert.equal(x.q.category, 'kindheit'); }
  const zero = makeEvent(2); for (const c in zero.config.categoryWeights) zero.config.categoryWeights[c] = 0;
  assert.match(checkFeasibility(catalog, zero.config, 2).issues[0].text, /auf 0/);
  const tight = { ...e.config, count: 20 };
  assert.equal(checkFeasibility(catalog, tight, 5).issues[0].level, 'warn');
});

test('Alle Profile sind erfüllbar und respektieren den Intensitätsrahmen; Zufall ist reproduzierbar', () => {
  for (const key of Object.keys(PROFILES)) {
    const e = makeEvent(12, { ...PROFILES[key].prep, seed: 7 });
    assert.ok(checkFeasibility(catalog, e.config, 12).ok, key);
    const ids = () => packs(createPackages(e, catalog).event).map((p) => p.questions.map((x) => x.q.id));
    assert.deepEqual(ids(), ids());
    for (const p of packs(createPackages(e, catalog).event)) assert.ok(p.questions.every((x) => x.q.intensity <= e.config.maxIntensity));
  }
});

test('Zwei Personen: keine Personenwahl. Personenwahl enthält nur den nötigen Kader ohne die Person selbst', () => {
  const two = createPackages(makeEvent(2, { count: 40 }), catalog).event;
  assert.ok(packs(two).every((p) => p.roster === null && p.questions.every((x) => x.q.answerType !== 'person')));
  const five = createPackages(makeEvent(5, { formats: { text: false, single_choice: false, multi_choice: false, dilemma: false, scale: false, number: false, ranking: false, person: true }, count: 5, maxIntensity: 2, categoryWeights: { freundschaft: 1, gruppe: 1, reisen: 1 } }), catalog).event;
  for (const p of packs(five)) { assert.equal(p.roster.length, 4); assert.ok(!p.roster.some((r) => r.id === p.participantId)); }
});

test('T09 Paket enthält keine Fragenlisten oder Kennungen anderer Personen', () => {
  const e = createPackages(makeEvent(3, { distribution: 'individual', formats: { person: false } }), catalog).event;
  const [a, b] = packs(e);
  const text = JSON.stringify(a);
  assert.ok(!text.includes(b.participantId) && !text.includes(b.packageId) && !text.includes('Bruno'));
  for (const x of b.questions) assert.ok(!text.includes(x.instanceId));
});

test('Nachzügler: vorhandene Pakete bleiben, gemeinsame Fragen werden übernommen', () => {
  let e = createPackages(makeEvent(3, { count: 10, sharedPct: 40 }), catalog).event;
  const before = JSON.stringify(e.participants.map((p) => p.packageId));
  e = createPackages(addParticipant(e, 'Zoe'), catalog).event;
  assert.equal(JSON.stringify(e.participants.slice(0, 3).map((p) => p.packageId)), before);
  const lists = packs(e).map((p) => new Set(p.questions.map((x) => x.q.id)));
  assert.equal([...lists[3]].filter((id) => lists[0].has(id)).length, 4);
  e = removeParticipant(e, e.participants[0].id);
  assert.equal(Object.keys(e.assignments).length, 3);
});

test('Manuelle Kontrolle: Austausch erzeugt neue Paketversion, Dubletten werden abgelehnt', () => {
  const e = createPackages(makeEvent(2), catalog).event;
  const pid = e.participants[0].id;
  const old = packageFor(e, pid);
  const spare = catalog.find((q) => q.context === 'prepared' && !old.questions.some((x) => x.q.id === q.id));
  const next = editPackage(e, pid, (l) => { l.questions[0] = newInstance(spare); return l; });
  const now = packageFor(next, pid);
  assert.equal(now.assignmentRevision, 2);
  assert.notEqual(now.packageId, old.packageId);
  assert.equal(now.questions[0].q.id, spare.id);
  assert.throws(() => editPackage(e, pid, (l) => { l.questions.push(newInstance(l.questions[0].q)); return l; }), /schon enthalten/);
});
