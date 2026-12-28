import test from 'node:test';
import assert from 'node:assert/strict';
import { catalog, makeEvent } from '../fixtures/make.mjs';
import { builtinCatalog, CATEGORY_NAMES } from '../../src/questions/builtin-catalog.js';
import { createPackages, packageFor, assignmentOf } from '../../src/state/event-store.js';
import { answerCodes, contentIndex, decode, decodeAnswers, decodeInvite, encode, encodeAnswers, encodeInvite } from '../../src/transfer/link.js';
import * as D from '../../src/participant/draft.js';
import { analyzeBatch, commitImport, pastedEntries } from '../../src/transfer/response-import.js';

const questions = builtinCatalog().questions;
const value = (q, pkg) => ({ text: 'Ä„ö“ 🎲 Zürich', single_choice: q.options?.[1]?.id, dilemma: q.options?.[1]?.id, multi_choice: q.options?.slice(0, q.minSelect || 1).map((o) => o.id), scale: q.min, number: q.min, ranking: q.options?.map((o) => o.id).reverse(), person: pkg.roster?.[1]?.id })[q.answerType];
function fill(pkg) {
  let d = D.createDraft(pkg);
  pkg.questions.forEach(({ instanceId, q }, i) => { d.answers[instanceId] = { status: i === 1 ? 'skipped' : 'answered', value: i === 1 ? null : value(q, pkg), reason: i === 0 ? 'Weil Zufall' : '', reasonReleased: true, released: i !== 2 }; });
  return D.addCustomQuestion(d, 'Was ist dein Lieblingswort?', 1, true) || d;
}
const invite = (event, pid, names = CATEGORY_NAMES) => encodeInvite(packageFor(event, pid, names), assignmentOf(event, pid), questions);

test('Kennungen aller mitgelieferten Fragen sind eindeutig', () => {
  const index = contentIndex(questions);
  assert.equal(index.size, questions.length); assert.ok([...index.values()].every(Boolean));
});

test('Code besteht nur aus Buchstaben und Ziffern und übersteht den Rückweg', () => {
  for (let i = 0; i < 300; i += 1) { const v = ['Zz+/', 'ÿþ🎲'.repeat(i % 7), i, null, { a: 'Z'.repeat(i % 5) }]; const c = encode(v); assert.match(c, /^[A-Za-z0-9]+$/); assert.deepEqual(decode(c), v); }
});

test('Einladung und Antworten bleiben über Links gleich, für alle Formate', () => {
  const event = createPackages(makeEvent(5, { count: 40 }), questions).event;
  for (const p of event.participants) {
    const real = packageFor(event, p.id, CATEGORY_NAMES);
    const code = invite(event, p.id);
    const pkg = decodeInvite(code, questions, CATEGORY_NAMES);
    assert.deepEqual([...pkg.questions, ...pkg.replacements].map((x) => x.q), [...real.questions, ...real.replacements].map((x) => x.q));
    assert.deepEqual(pkg.categories, real.categories); assert.deepEqual(pkg.roster?.map((r) => r.name), real.roster?.map((r) => r.name));
    const { response } = D.buildResponse(pkg, fill(pkg));
    const [entry] = analyzeBatch(event, pastedEntries(`[28.12., 20:15] Ada: Hier!\n\nhttps://x.y/z/#a=${encodeAnswers(response)}\n`));
    assert.equal(entry.state, 'new', entry.text); assert.equal(entry.participantId, p.id); assert.equal(entry.custom, 1);
    const stored = entry.response.answers;
    pkg.questions.forEach(({ q }, i) => {
      const got = stored[real.questions[i].instanceId];
      if (i === 1) assert.equal(got.status, 'skipped'); else if (i === 2) assert.deepEqual(got, { status: 'withdrawn' });
      else assert.deepEqual(got.value, q.answerType === 'person' ? real.roster[1].id : value(q, pkg));
    });
    assert.equal(stored[real.questions[0].instanceId].reason, 'Weil Zufall');
    const after = commitImport(event, [entry]);
    assert.equal(analyzeBatch(after, pastedEntries(`#a=${encodeAnswers(response)}`))[0].state, 'duplicate');
  }
});

test('Übliche Einladung bleibt kurz', () => {
  const event = createPackages(makeEvent(8, { count: 15 }), questions).event;
  assert.ok(invite(event, event.participants[0].id).length < 700);
});

test('Eigene und geänderte Fragen reisen im Wortlaut mit', () => {
  const event = createPackages(makeEvent(3, { count: 4 }), questions).event; const pid = event.participants[0].id;
  const pkg = packageFor(event, pid, { ...CATEGORY_NAMES });
  pkg.questions[0].q = { ...pkg.questions[0].q, promptSelf: 'Ganz neu formuliert, nur hier?' };
  const back = decodeInvite(encodeInvite(pkg, assignmentOf(event, pid), questions), questions, CATEGORY_NAMES);
  assert.equal(back.questions[0].q.promptSelf, 'Ganz neu formuliert, nur hier?');
});

test('Beschädigte und manipulierte Links werden verständlich abgelehnt', () => {
  const event = createPackages(makeEvent(3, { count: 4 }), questions).event; const pid = event.participants[0].id;
  const good = invite(event, pid);
  assert.throws(() => decodeInvite(good.slice(0, -9), questions, {}), /unvollständig|gültig/);
  const change = (fn) => { const v = decode(good); fn(v); return encode(v); };
  for (const fn of [(v) => { v[0] = 9; }, (v) => { v[1] = '../x'; }, (v) => { v[3] = { toString: 1 }; }, (v) => { v[6] = [3, 1]; }, (v) => { v[8] = 9999; }, (v) => { v[9] = 'abc'; }, (v) => { v[9] = '-'.repeat(6) + v[9].slice(6); v[10] = [{ promptSelf: '<img>' }]; v[11] = ['x']; }, (v) => { v[9] = `!!!!!!${v[9].slice(6)}`; }]) assert.throws(() => decodeInvite(change(fn), questions, {}), Error);
  for (const v of [null, 5, {}, []]) assert.throws(() => decodeInvite(encode(v), questions, {}), Error);

  const pkg = decodeInvite(good, questions, CATEGORY_NAMES);
  const answers = decode(encodeAnswers(D.buildResponse(pkg, fill(pkg)).response));
  const broken = (fn) => { const v = structuredClone(answers); fn(v); return analyzeBatch(event, pastedEntries(`#a=${encode(v)}`))[0].state; };
  assert.equal(broken(() => {}), 'new');
  for (const fn of [(v) => { v[1] = '__proto__'; }, (v) => { v[1] = 'pkg_fremd'; }, (v) => { v[2] = 7; }, (v) => { v[3] = 0; }, (v) => { v[5] = 9; }, (v) => { v[6] = 'x'; }, (v) => { v[8] = 3; }, (v) => { v[8] = [['a', 'b', 77]]; }, (v) => { v[9] = 'x'; }, (v) => { v[9][0][0] = 500; }, (v) => { v[9][0][1] = { a: 1 }; }, (v) => { v[9].pop(); }, (v) => { v[9][1] = [1, null, 8]; }]) assert.equal(broken(fn), 'error', String(fn));
  assert.equal(analyzeBatch(createPackages(makeEvent(3, { count: 4 }), questions).event, pastedEntries(`#a=${encode(answers)}`))[0].state, 'error');
});

test('Mehrere Nachrichten auf einmal', () => {
  assert.deepEqual(answerCodes('a https://x/#a=AAA\nb https://x/#a=BBB. nochmal https://x/#a=AAA'), ['AAA', 'BBB']);
  assert.equal(pastedEntries('nur Text')[0].text, 'nur Text');
});
