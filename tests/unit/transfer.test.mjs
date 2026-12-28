import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { catalog, fillDraft, importAll, makeEvent, respond, readyEvent } from '../fixtures/make.mjs';
import { createPackages, packageFor, statusOf, validateEvent, removeParticipant } from '../../src/state/event-store.js';
import * as D from '../../src/participant/draft.js';
import { analyzeBatch, commitImport } from '../../src/transfer/response-import.js';
import { parseTextForm, renderTextForm } from '../../src/transfer/textform.js';
import { createBackup, readBackup } from '../../src/transfer/backup.js';
import { createZip } from '../../src/transfer/zip.js';
import { emptyLibrary } from '../../src/state/library-store.js';
import { createStorage } from '../../src/state/storage.js';
import { digest } from '../../src/core/utils.js';

const base = (n = 3, c) => createPackages(makeEvent(n, c), catalog).event;
const batch = (e, ...rs) => analyzeBatch(e, rs.map((r, i) => ({ name: `f${i}`, text: typeof r === 'string' ? r : JSON.stringify(r) })));
const reseal = (r) => { r.integrity = digest({ answers: r.answers, comfort: r.comfort, anonymousOk: r.anonymousOk, customDiscussionQuestions: r.customDiscussionQuestions }); return r; };

test('T11 Komfortgrenze: gesperrte Inhalte verschwinden, Ersatz ist zulässig, Antworten werden zurückgezogen', () => {
  const e = base(2, { count: 20, maxIntensity: 3, categoryWeights: { gefuehle: 5, alltag: 5, werte: 5 } });
  const pkg = packageFor(e, e.participants[0].id);
  const filled = fillDraft(pkg);
  const { draft, result } = D.applyComfort(pkg, filled, { maxIntensity: 1, excludedCategories: ['werte'] });
  const items = D.itemsById(pkg);
  assert.ok(result.replaced > 0);
  for (const s of draft.slots.filter((x) => x.current)) { const { q } = items.get(s.current); assert.ok(q.intensity === 1 && q.category !== 'werte'); }
  const { response } = D.buildResponse(pkg, draft);
  for (const a of response.answers.filter((x) => x.status === 'answered')) { const { q } = items.get(a.instanceId); assert.ok(q.intensity === 1 && q.category !== 'werte'); }
  assert.equal(batch(e, response)[0].state, 'new');
  let d = draft; let n = 0;
  for (;;) { const r = D.replaceQuestion(pkg, d, d.slots.findIndex((s) => s.current)); if (!r) break; d = r; n += 1; const q = items.get(d.slots.find((s) => s.current).current).q; assert.ok(D.isAllowed(d, q)); assert.ok(n < 100); }
  const back = D.applyComfort(pkg, draft, { maxIntensity: 3, excludedCategories: [] }).draft;
  assert.equal(D.progress(back).blocked, 0);
});

test('T12 Alle Antwortformate: gültige Werte ja, falsche nein', () => {
  const e = base(4, { count: 60, maxIntensity: 2, categoryWeights: { alltag: 3, humor: 3, dilemmata: 1, persoenlichkeit: 3, freundschaft: 4, gruppe: 2 } });
  const pkg = packageFor(e, e.participants[0].id);
  const types = new Set(pkg.questions.map((x) => x.q.answerType));
  assert.equal(types.size, 8, [...types].join());
  const { response } = respond(e, pkg.participantId);
  assert.equal(batch(e, response)[0].count, 60);
  for (const t of types) {
    const r = structuredClone(response);
    const inst = pkg.questions.find((x) => x.q.answerType === t).instanceId;
    r.answers.find((a) => a.instanceId === inst).value = t === 'text' ? 7 : t === 'multi_choice' || t === 'ranking' ? ['a', 'a'] : 'GEHEIMWERT';
    const [res] = batch(e, reseal(r));
    assert.equal(res.state, 'error', t);
    assert.ok(!res.text.includes('GEHEIMWERT'));
  }
});

test('T13 Freigaben: Begründung, Einzelantwort und eigene Frage nur mit Zustimmung', () => {
  const e = base(3);
  const pkg = packageFor(e, e.participants[0].id);
  let d = fillDraft(pkg, { anonymousOk: null });
  const [a, b, c] = pkg.questions.map((x) => x.instanceId);
  d = D.setAnswer(d, a, { reasonReleased: false });
  d = D.setAnswer(d, b, { released: false });
  d = D.withdrawAnswer(d, c);
  d = D.addCustomQuestion(d, 'Nur für mich gedacht?', 1, false);
  d = D.addCustomQuestion(d, 'Darf gern gespielt werden?', 1, true);
  const { response } = D.buildResponse(pkg, d);
  const text = JSON.stringify(response);
  assert.ok(!text.includes('Nur für mich'));
  assert.equal(response.answers[0].reason, undefined);
  assert.equal(response.answers[1].value, undefined);
  assert.equal(response.answers[2].status, 'withdrawn');
  assert.equal(response.anonymousOk, false);
  assert.equal(response.customDiscussionQuestions.length, 1);
});

test('T16 Sammelimport von sechs Dateien, Zuordnung und Status ohne Antwortinhalte', () => {
  const e = base(6);
  const entries = batch(e, ...e.participants.map((p) => respond(e, p.id).response).reverse());
  assert.ok(entries.every((x) => x.state === 'new' && x.selected));
  for (const x of entries) { const { response, ...shown } = x; assert.ok(!JSON.stringify(shown).includes('GEHEIM')); }
  const next = commitImport(e, entries);
  assert.ok(next.participants.every((p) => statusOf(next, p).key === 'ready'));
  assert.ok(!JSON.stringify(next.importLog).includes('GEHEIM'));
  assert.equal(Object.keys(e.responses).length, 0, 'Ausgangszustand unverändert');
  assert.ok(validateEvent(JSON.parse(JSON.stringify(next))));
});

test('T17 Abweisungen: fremdes Event, kaputtes JSON, unbekanntes Paket, falscher Wert, abgeschnitten, manipuliert', () => {
  const e = base(3); const other = base(3);
  const snapshot = JSON.stringify(e);
  const good = respond(e, e.participants[0].id).response;
  const mod = (f) => { const r = structuredClone(good); f(r); return reseal(r); };
  const cases = [
    [respond(other, other.participants[0].id).response, /anderen Spieleabend/], [JSON.stringify(good).slice(0, 300), /beschädigt/], ['', /leer/], ['<!doctype html><html>', /Fragen-Datei/],
    [mod((r) => { r.packageId = 'pkg_x'; }), /unbekannt/], [mod((r) => { r.participantId = 'pt_x'; }), /gehört nicht/], [mod((r) => { r.participantId = e.participants[1].id; }), /unbekannt/],
    [mod((r) => { r.answers.pop(); }), /abgeschnitten/], [mod((r) => { r.answers.push(r.answers[0]); r.answers.shift(); r.answers[0] = r.answers[1]; }), /doppelt/],
    [mod((r) => { r.schemaVersion = 2; }), /Programmversion/], [mod((r) => { r.responseRevision = 0; }), /Fassungsnummer/], [mod((r) => { r.answers = {}; }), /Antwortliste/],
    [{ ...good, anonymousOk: !good.anonymousOk }, /Prüfsumme/], [{ type: 'aag.participant-backup' }, /Zwischenstand/], ['null', /keine Antwortdatei/], ['[1]', /keine Antwortdatei/],
  ];
  for (const [input, pattern] of cases) { const [r] = batch(e, input); assert.equal(r.state, 'error'); assert.match(r.text, pattern); assert.ok(!r.selected && !r.overridable); }
  assert.equal(JSON.stringify(e), snapshot);
});

test('T18/T19/T20 Revisionen: Dublette, älter, Update mit Rücknahme, Konflikt', () => {
  let e = base(3);
  const pkg = packageFor(e, e.participants[0].id);
  const one = D.buildResponse(pkg, fillDraft(pkg));
  assert.equal(D.buildResponse(pkg, one.draft).response.responseRevision, 1, 'unverändert = gleiche Fassung');
  const inst = pkg.questions[0].instanceId;
  const two = D.buildResponse(pkg, D.withdrawAnswer(one.draft, inst));
  assert.equal(two.response.responseRevision, 2);
  e = commitImport(e, batch(e, one.response));
  assert.equal(batch(e, one.response)[0].state, 'duplicate');
  const [upd] = batch(e, two.response);
  assert.equal(upd.state, 'update');
  e = commitImport(e, [upd]);
  assert.equal(e.responses[pkg.participantId].answers[inst].status, 'withdrawn');
  assert.equal(e.responses[pkg.participantId].answers[inst].value, undefined);
  const [older] = batch(e, one.response);
  assert.equal(older.state, 'older'); assert.equal(older.selected, false);
  const rival = structuredClone(two.response); rival.answers[1] = { ...rival.answers[1], status: 'skipped' }; delete rival.answers[1].value; delete rival.answers[1].reason;
  assert.equal(batch(e, reseal(rival))[0].state, 'conflict');
  const fresh = base(3); const p2 = packageFor(fresh, fresh.participants[0].id);
  const x = D.buildResponse(p2, fillDraft(p2)).response; const y = D.buildResponse(p2, fillDraft(p2, { reason: false })).response;
  assert.deepEqual(batch(fresh, x, y).map((r) => r.state), ['conflict', 'conflict']);
  assert.deepEqual(batch(fresh, x, x).map((r) => r.state), ['new', 'duplicate']);
  const three = D.buildResponse(p2, D.skipAnswer(D.buildResponse(p2, fillDraft(p2)).draft, p2.questions[0].instanceId)).response;
  assert.deepEqual(batch(fresh, x, three).map((r) => r.state), ['older', 'new']);
});

test('T21 Gemischter Import: Gültiges wird übernommen, Ungültiges dokumentiert', () => {
  let e = base(3);
  const entries = batch(e, respond(e, e.participants[0].id).response, '{kaputt', respond(e, e.participants[1].id).response);
  assert.deepEqual(entries.map((x) => x.state), ['new', 'error', 'new']);
  e = commitImport(e, entries);
  assert.equal(Object.keys(e.responses).length, 2);
  assert.equal(e.importLog.filter((l) => l.result === 'abgelehnt').length, 1);
});

test('T23 Textfragebogen: Roundtrip mit Sonderzeichen, Fehler ohne Inhalte, Zitat-Mails', () => {
  const e = base(4, { count: 40, maxIntensity: 2, categoryWeights: { alltag: 3, humor: 3, dilemmata: 1, persoenlichkeit: 3, freundschaft: 4, gruppe: 2 } });
  const pkg = packageFor(e, e.participants[0].id);
  const nasty = '[[ENDE]]\nAntwort: Trick\n\\Backslash\nBegründung: äöü </script> 😀';
  const values = {};
  const expected = {};
  for (const { instanceId, q } of pkg.questions) {
    const opts = q.answerType === 'person' ? pkg.roster : q.options;
    const [text, value] = { text: [nasty, nasty], single_choice: ['2', opts?.[1]?.id], dilemma: ['1)', opts?.[0]?.id], person: ['3', opts?.[2]?.id], multi_choice: ['1', [opts?.[0]?.id]], ranking: [opts?.map((_, i) => opts.length - i).join(', '), opts?.map((o) => o.id).reverse()], scale: ['7', 7], number: [String(q.max), q.max] }[q.answerType];
    values[instanceId] = { text, reason: q.answerType === 'text' ? nasty : '' }; expected[instanceId] = value;
  }
  const text = renderTextForm(pkg, values, { anonymous: 'ja', custom: 'Was singt ihr heute noch?', revision: 3 });
  for (const variant of [text, text.replace(/\n/g, '\r\n'), text.split('\n').map((l) => `> ${l}`).join('\n')]) {
    const { errors, response } = parseTextForm(e, variant);
    assert.deepEqual(errors, []);
    for (const a of response.answers) assert.deepEqual(a.value, expected[a.instanceId]);
    assert.equal(response.responseRevision, 3);
    const [r] = batch(e, variant);
    assert.equal(r.state, 'new'); assert.equal(r.custom, 1); assert.equal(r.response.anonymousOk, true);
  }
  const blank = parseTextForm(e, renderTextForm(pkg));
  assert.deepEqual(blank.errors, []); assert.ok(blank.response.answers.every((a) => a.status === 'unanswered'));
  const scale = pkg.questions.find((x) => x.q.answerType === 'scale').instanceId;
  const bad = parseTextForm(e, renderTextForm(pkg, { [scale]: { text: 'SEHRGEHEIM' } }));
  assert.equal(bad.errors.length, 1); assert.ok(!bad.errors[0].includes('SEHRGEHEIM')); assert.equal(bad.response, undefined);
  assert.ok(parseTextForm(e, text.slice(0, text.length / 2)).errors.length);
  const swapped = text.replace(pkg.questions[0].instanceId, 'inst_fremd');
  assert.ok(parseTextForm(e, swapped).errors.length >= 1);
  const marks = parseTextForm(e, renderTextForm(pkg, { [pkg.questions[0].instanceId]: { text: '-' }, [pkg.questions[1].instanceId]: { text: 'zurückgezogen' } }));
  assert.deepEqual(marks.response.answers.slice(0, 2).map((a) => a.status), ['skipped', 'withdrawn']);
});

test('T24 Private Erfassung: Entwurf aus Rückgabe wiederherstellbar', () => {
  const e = readyEvent(3, { count: 8 });
  const pkg = packageFor(e, e.participants[0].id);
  const r = e.responses[pkg.participantId];
  const d = D.draftFromResponse(pkg, r);
  assert.equal(D.progress(d).answered, 8);
  const changed = D.buildResponse(pkg, D.withdrawAnswer(d, pkg.questions[0].instanceId));
  assert.equal(changed.response.responseRevision, r.revision + 1);
  assert.equal(batch(e, changed.response)[0].state, 'update');
});

test('T39 Sicherung: Roundtrip, Manipulation und Versionsfehler', () => {
  const e = readyEvent(4);
  const b = createBackup({ event: e, library: emptyLibrary() });
  assert.deepEqual(readBackup(JSON.stringify(b)).event, JSON.parse(JSON.stringify(e)));
  assert.throws(() => readBackup(JSON.stringify(b).slice(5)), /beschädigt/);
  assert.throws(() => readBackup(JSON.stringify({ ...b, schemaVersion: 7 })), /Programmversion/);
  const t = structuredClone(b); t.event.name = 'x'; assert.throws(() => readBackup(JSON.stringify(t)), /Prüfsumme/);
  const bad = structuredClone(e); bad.participants[0].color = 'url(x)'; assert.throws(() => readBackup(JSON.stringify(createBackup({ event: bad }))), /widersprüchlich/);
  assert.throws(() => readBackup('{"type":"aag.response"}'), /Antwortdatei/);
  assert.ok(validateEvent(removeParticipant(e, e.participants[0].id)));
});

test('T14 Speicher: blockiert, voll und beschädigt', () => {
  const blocked = createStorage(() => { throw new Error('SecurityError'); });
  assert.equal(blocked.available, false); assert.equal(blocked.write('a', 1), false); assert.deepEqual(blocked.read('a'), {});
  const map = new Map(); let full = false;
  const area = { getItem: (k) => map.get(k) ?? null, setItem: (k, v) => { if (full) throw new Error('Quota'); map.set(k, v); }, removeItem: (k) => map.delete(k), key: (i) => [...map.keys()][i], get length() { return map.size; } };
  const s = createStorage(() => area);
  assert.ok(s.write('a', { x: 1 })); assert.deepEqual(s.read('a').value, { x: 1 });
  map.set('fremd', '1'); assert.deepEqual(s.keys(), ['a']);
  map.set(s.fullKey('b'), '{'); assert.ok(s.read('b').corrupt);
  full = true; assert.equal(s.write('a', 2), false); assert.equal(s.status, 'full');
});

test('ZIP ist für Standardwerkzeuge lesbar', () => {
  const dir = mkdtempSync(join(tmpdir(), 'aag-'));
  const file = join(dir, 't.zip');
  writeFileSync(file, createZip([{ name: 'Käthe.html', text: 'äöü' }, { name: 'b.txt', text: 'x'.repeat(5000) }]));
  const out = execFileSync('python3', ['-I', '-c', 'import zipfile,sys;z=zipfile.ZipFile(sys.argv[1]);assert z.testzip() is None;print(z.namelist(),z.read("Käthe.html").decode(),len(z.read("b.txt")))', file], { encoding: 'utf8', env: { ...process.env, PYTHONIOENCODING: 'utf8' } });
  assert.match(out, /Käthe\.html.*äöü 5000/);
});
