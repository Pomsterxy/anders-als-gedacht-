import test from 'node:test';
import assert from 'node:assert/strict';
import { catalog, makeEvent, readyEvent, respond } from '../fixtures/make.mjs';
import { act, availability, playedEntries, restoreTimer, stateOf, summary, timerNow, TRANSITIONS } from '../../src/game/engine.js';
import { cardRefs, cardView, deriveCards, groupLimits, spontaneousPool } from '../../src/game/cards.js';
import { ACTIONS, ORDERS, PROFILES } from '../../src/core/config.js';
import { createPackages, packageFor, removeParticipant } from '../../src/state/event-store.js';
import * as D from '../../src/participant/draft.js';
import { analyzeBatch, commitImport } from '../../src/transfer/response-import.js';

const noActions = Object.fromEntries(Object.keys(ACTIONS).map((a) => [a, false]));
const only = (...m) => Object.fromEntries(['classic', 'dilemma', 'estimate', 'anonymous', 'compare', 'who', 'spontaneous', 'custom'].map((x) => [x, m.includes(x) ? 10 : 0]));
const settings = (e, s) => ({ ...e, gameSettings: { ...e.gameSettings, actions: noActions, ...s } });
let clock = 1e6;
const run = (e, type, p = {}) => act(e, catalog, type, { serial: e.session?.serial, ...p }, (clock += 1000));
const begin = (e) => act(e, catalog, 'start', { seed: 5 }, (clock += 1000));
function step(e) {
  const st = stateOf(e);
  if (st === 'choose') return run(e, 'choose', { pid: availability(e, catalog, e.session).prepared.find((c) => c.subjectIds.length && e.gameSettings.roundWeights[c.module])?.subjectIds[0] });
  if (st === 'hidden' || st === 'hint') e = run(e, 'reveal');
  return run(e, 'next');
}
function playOut(e, max = 2000) { e = begin(e); let n = 0; while (!['exhausted', 'limit'].includes(stateOf(e))) { e = step(e); assert.ok(++n < max, 'Endlosschleife'); } return e; }

test('T25/T26 Kein Antwortinhalt vor der Aufdeckung, Hilfen zeigen nur echte Optionen', () => {
  const e = readyEvent(4, { count: 40, maxIntensity: 2, sharedPct: 50, categoryWeights: { alltag: 3, humor: 3, dilemmata: 2, persoenlichkeit: 3, freundschaft: 4, gruppe: 2 } });
  const cards = deriveCards(e);
  assert.deepEqual([...new Set(cards.map((c) => c.module))].sort(), ['anonymous', 'classic', 'compare', 'dilemma', 'estimate', 'who']);
  for (const card of cards) {
    const hidden = cardView(e, card, { hint: true });
    const shown = cardView(e, card, { revealed: true });
    if (card.module === 'anonymous') { assert.equal(hidden.authorId, undefined); assert.ok(!JSON.stringify(hidden.answers).includes(card.refs[0].pid)); assert.equal(hidden.reason, undefined); assert.equal(shown.authorId, card.refs[0].pid); continue; }
    assert.equal(hidden.answers, undefined);
    assert.doesNotMatch(JSON.stringify(hidden), /GEHEIM|GRUND|"value"|"reason"/);
    const q = e.questionStore[card.key];
    if (q.options) assert.deepEqual(hidden.hint.items, q.options.map((o) => o.label));
    if (q.answerType === 'text') assert.equal(hidden.hintAvailable, false);
    for (const a of shown.answers) { const real = e.responses[a.pid].answers[card.refs.find((r) => r.pid === a.pid).inst]; assert.deepEqual(a.value, real.value); assert.equal(a.reason, real.reason); }
  }
});

test('T27/T28 Voraussetzungen der Module', () => {
  const individual = readyEvent(4, { distribution: 'individual' });
  assert.equal(availability(individual, catalog).byModule.compare, 0);
  assert.ok(availability(readyEvent(4, { distribution: 'identical' }), catalog).byModule.compare > 0);
  const two = availability(readyEvent(2, { distribution: 'identical' }), catalog).byModule;
  assert.equal(two.compare + two.anonymous + two.who, 0);
  assert.ok(two.classic > 0);
  assert.equal(availability(readyEvent(4, {}, 4, { anonymousOk: false }), catalog).byModule.anonymous, 0);
});

test('Anonyme Antwort mit eigenem Namen wird nicht verwendet', () => {
  const e = readyEvent(3, { count: 10 });
  const card = deriveCards(e).find((c) => c.module === 'anonymous' && c.answerType === 'text');
  e.responses[card.refs[0].pid].answers[card.refs[0].inst].value = 'Typisch Ada, Bruno und Cem!';
  assert.ok(!deriveCards(e).some((c) => c.cardId === card.cardId));
});

test('T29 Alle Reihenfolgen: vollständig, ohne wiederholte Antworten, angemessen beteiligt', () => {
  for (const order of Object.keys(ORDERS)) {
    const e = playOut(settings(readyEvent(5, { count: 10 }), { order, blockSize: 3, roundWeights: only('classic', 'dilemma', 'estimate', 'anonymous', 'compare', 'who') }));
    const refs = playedEntries(e.session).flatMap((h) => cardRefs(h.card));
    assert.equal(new Set(refs).size, refs.length, order);
    assert.equal(stateOf(e), 'exhausted');
    assert.ok(refs.length >= 45, `${order}: ${refs.length}`);
    const subjects = playedEntries(e.session).filter((h) => h.card.subjectIds.length).map((h) => h.card.subjectIds[0]);
    if (order === 'round_robin') for (let i = 1; i < 12; i++) assert.notEqual(subjects[i], subjects[i - 1]);
    if (order === 'dynamic') { const mods = playedEntries(e.session).slice(0, 10).map((h) => h.card.module); for (let i = 1; i < mods.length; i++) assert.notEqual(mods[i], mods[i - 1]); }
    if (order === 'balanced') { const c = {}; subjects.slice(0, 15).forEach((s) => { c[s] = (c[s] || 0) + 1; }); assert.equal(Object.keys(c).length, 5); assert.ok(Math.max(...Object.values(c)) - Math.min(...Object.values(c)) <= 3); }
  }
});

test('T29 Personen- und Themenblöcke halten die Blockgröße', () => {
  const p = playOut(settings(readyEvent(3, { count: 9 }), { order: 'person_blocks', blockSize: 3, roundWeights: only('classic', 'dilemma', 'estimate') }));
  const s = playedEntries(p.session).slice(0, 6).map((h) => h.card.subjectIds[0]);
  assert.ok(s[0] === s[1] && s[1] === s[2] && s[3] === s[4] && s[2] !== s[3], s.join());
  const t = playOut(settings(readyEvent(4, { count: 12 }), { order: 'theme_blocks', blockSize: 3, roundWeights: only('classic', 'dilemma', 'estimate') }));
  const c = playedEntries(t.session).slice(0, 3).map((h) => h.card.category);
  assert.equal(new Set(c).size, 1);
});

test('T30 Gewichte: 0 deaktiviert, Änderungen gelten ab der nächsten Karte', () => {
  let e = begin(settings(readyEvent(5, { count: 15, distribution: 'identical' }), { roundWeights: only('classic') }));
  for (let i = 0; i < 5; i++) { assert.equal(e.session.current.module, 'classic'); e = step(e); }
  e = settings(e, { roundWeights: only('compare') });
  e = step(e);
  assert.equal(e.session.current.module, 'compare');
  const none = begin(settings(readyEvent(3), { roundWeights: only() }));
  assert.equal(stateOf(none), 'exhausted');
});

test('T31 Aktionskarten: Frequenz, Auswahl und jede einzelne Aktion', () => {
  let e = begin({ ...readyEvent(5, { count: 20 }), gameSettings: { ...readyEvent(2).gameSettings, actionEvery: 3, actions: { ...noActions, tell_more: true, brave_choice: true } } });
  const seq = [];
  for (let i = 0; i < 12; i++) { seq.push(e.session.current.action || '-'); e = step(e); }
  seq.forEach((a, i) => assert.equal(a !== '-', i % 4 === 3, seq.join()));
  assert.ok(new Set(seq).size === 3);
  for (const a of Object.keys(ACTIONS)) {
    let x = begin(settings(readyEvent(5), { roundWeights: only('classic', 'dilemma', 'estimate', 'compare', 'anonymous', 'who') }));
    x = step(x); x = step(x);
    const y = run(x, 'special', { action: a });
    assert.notEqual(y, x, a);
    if (a === 'surprise') assert.ok(y.session.current.surprise); else { assert.equal(y.session.current.action, a); assert.ok(y.session.current.prompt && y.session.current.instruction); }
    assert.notEqual(run(y, stateOf(y) === 'spontaneous' ? 'skip' : 'reveal'), y);
    if (a === 'topic_change') { const z = run(y, 'next'); assert.equal(z.session.themeBoost.left, 2); }
  }
  const off = playOut(settings(readyEvent(3), { actionEvery: 1 }));
  assert.ok(playedEntries(off.session).every((h) => !h.card.action));
});

test('T32 Doppelklick und veraltete Karten ändern nichts', () => {
  const e = begin(settings(readyEvent(3), { roundWeights: only('classic') }));
  const now = (clock += 5000);
  const r = act(e, catalog, 'reveal', { serial: e.session.serial }, now);
  assert.equal(stateOf(r), 'revealed');
  assert.equal(act(r, catalog, 'next', { serial: r.session.serial }, now + 120), r);
  const n = act(r, catalog, 'next', { serial: r.session.serial }, now + 900);
  assert.notEqual(n, r);
  assert.equal(act(n, catalog, 'reveal', { serial: n.session.serial }, now + 1000), n);
  assert.equal(act(n, catalog, 'reveal', { serial: r.session.serial }, now + 5000), n);
  assert.equal(act(e, catalog, 'next', {}, now + 9000), e, 'Weiter ohne Aufdecken ist unzulässig');
});

test('T33 Zurück, Überspringen, Pause, Fortsetzen und Timer', () => {
  let e = begin(settings(readyEvent(3, { count: 10 }), { roundWeights: only('classic') }));
  const first = e.session.current.cardId;
  e = step(e); e = run(e, 'skip'); const third = e.session.current.cardId;
  e = run(e, 'back');
  assert.equal(stateOf(e), 'history'); assert.equal(e.session.history[e.session.view].card.cardId, first, 'übersprungene Karten bleiben verdeckt');
  assert.equal(run(e, 'back'), e);
  e = run(e, 'forward'); assert.equal(e.session.current.cardId, third);
  assert.equal(playedEntries(e.session).length, 1);
  const t0 = timerNow(e.session, clock).activeMs;
  e = run(e, 'pause'); const paused = clock; clock += 60000;
  e = JSON.parse(JSON.stringify(e)); e = run(e, 'resume');
  assert.equal(timerNow(e.session, clock).activeMs, t0 + 1000);
  assert.equal(timerNow(e.session, clock).pausedMs, clock - paused);
  assert.equal(e.session.current.cardId, third);
  const crashed = restoreTimer(e, clock + 3600000);
  assert.equal(timerNow(crashed.session, clock + 3600000).activeMs, t0 + 1000);
});

test('T19/T34 Rücknahme und Nachimport während der Pause', () => {
  let e = createPackages(makeEvent(3, { count: 6, distribution: 'individual' }), catalog).event;
  const imp = (ev, r) => commitImport(ev, analyzeBatch(ev, [{ name: 'x', text: JSON.stringify(r) }]));
  const [a, b] = e.participants.map((p) => p.id);
  const pkg = packageFor(e, a);
  const r1 = respond(e, a);
  e = begin(settings(imp(e, r1.response), { roundWeights: only('classic', 'dilemma', 'estimate') }));
  e = step(e); const shown = cardRefs(playedEntries(e.session)[0].card)[0];
  const current = e.session.current.refs[0].inst;
  e = run(e, 'pause');
  const r2 = D.buildResponse(pkg, D.withdrawAnswer(r1.draft, current));
  e = run(imp(e, r2.response), 'resync');
  assert.notEqual(e.session.current.refs[0].inst, current);
  assert.equal(e.session.history.filter((h) => h.result === 'discarded').length, 1);
  assert.ok(!JSON.stringify(cardView(e, e.session.history[1].card, { revealed: true })).includes('GEHEIM'));
  e = run(run(imp(e, respond(e, b).response), 'resync'), 'resume');
  const seen = [];
  while (stateOf(e) !== 'exhausted') { seen.push(...cardRefs(e.session.current)); e = step(e); }
  assert.ok(seen.some((r) => r.startsWith(b)));
  assert.ok(!seen.includes(shown));
});

test('T22/T35 Fehlende Rückgaben raten mit; erschöpfter Pool bietet Spontankarten', () => {
  let e = settings(readyEvent(4, { count: 6 }, 1), { participation: 'turn', roundWeights: only('classic', 'dilemma', 'estimate') });
  e = playOut(e);
  const guessers = new Set(playedEntries(e.session).flatMap((h) => h.card.guesserIds));
  assert.equal(guessers.size, 3);
  e = run(e, 'fill');
  assert.equal(stateOf(e), 'spontaneous');
  const used = new Set();
  for (let i = 0; i < 50 && stateOf(e) === 'spontaneous'; i++) { assert.ok(!used.has(e.session.current.cardId)); used.add(e.session.current.cardId); e = run(run(e, 'next'), 'fill'); }
  assert.ok(used.size > 10);
});

test('T36 Karten- und Zeitlimit: Hinweis, Verlängern, Beenden', () => {
  let e = playOut(settings(readyEvent(4), { cardLimit: 3 }));
  assert.equal(stateOf(e), 'limit'); assert.equal(playedEntries(e.session).length, 3);
  e = run(e, 'extend', { cards: 2 }); e = step(e); e = step(e);
  assert.equal(stateOf(e), 'limit'); assert.equal(playedEntries(e.session).length, 5);
  e = run(e, 'extend'); assert.equal(e.session.limits.cards, 0);
  assert.equal(stateOf(run(e, 'finish')), 'review');
  let t = begin(settings(readyEvent(4), { timeLimitMin: 1 })); clock += 120000;
  assert.ok(['hidden', 'spontaneous'].includes(stateOf(t)), 'kein Abbruch durch Zeitablauf');
  t = step(t); assert.equal(t.session.limitReason, 'time');
});

test('T37 Rückblick: stimmige Zählung, keine Personenwertung', () => {
  let e = begin(settings(readyEvent(4, { count: 8 }), {}));
  for (let i = 0; i < 6; i++) e = step(e);
  e = run(e, 'skip'); e = run(e, 'finish');
  const s = summary(e, clock);
  assert.equal(s.cards, playedEntries(e.session).length);
  assert.equal(Object.values(s.modules).reduce((a, b) => a + b, 0), s.cards);
  assert.equal(s.skipped, 1); assert.equal(s.players, 4);
  assert.ok(!Object.keys(s).some((k) => /score|punkt|rank|win/i.test(k)));
  assert.equal(run(e, 'next'), e);
});

test('Persönliche Grenzen gelten für gemeinsame Spontankarten', () => {
  const e = readyEvent(3, { maxIntensity: 3 });
  assert.equal(groupLimits(e).cap, 3);
  e.responses[e.participants[0].id].comfort = { maxIntensity: 1, excludedCategories: ['humor'] };
  const pool = spontaneousPool(e, catalog);
  assert.ok(pool.length && pool.every((q) => q.intensity === 1 && q.category !== 'humor'));
  assert.equal(groupLimits(makeEvent(3, { maxIntensity: 4 })).cap, 2);
});

test('Eigene Fragen, Personenwahl und entfernte Personen', () => {
  let e = begin(settings(readyEvent(4), { roundWeights: only('classic', 'custom') }));
  e = run(e, 'live', { text: 'Was war heute lustig?', intensity: 1 });
  e = run(e, 'special', { module: 'custom' });
  assert.equal(e.session.current.prompt, 'Was war heute lustig?');
  const pid = e.participants[2].id;
  e = run(e, 'person', { pid }); assert.deepEqual(e.session.current.subjectIds, [pid]);
  e = run(removeParticipant(e, pid), 'resync');
  assert.ok(!e.session.current.subjectIds.includes(pid));
  const without = playOut(e.session ? { ...e, session: null } : e);
  assert.ok(!playedEntries(without.session).some((h) => cardRefs(h.card).some((r) => r.startsWith(pid))));
});

test('Duell nur ab drei Personen, Zweiergruppe rät gegenseitig', () => {
  const two = playOut(settings(readyEvent(2, { count: 6 }), { participation: 'duel', roundWeights: only('classic', 'dilemma', 'estimate') }));
  for (const h of playedEntries(two.session)) { assert.equal(h.card.mode, 'turn'); assert.notEqual(h.card.guesserIds[0], h.card.subjectIds[0]); }
  const four = playOut(settings(readyEvent(4, { count: 6 }), { participation: 'duel', roundWeights: only('classic', 'dilemma', 'estimate') }));
  for (const h of playedEntries(four.session)) { assert.equal(new Set([...h.card.guesserIds, ...h.card.subjectIds]).size, 3); }
});

test('Sanfter Anstieg beginnt locker', () => {
  const e = begin(settings(readyEvent(4, { count: 20, maxIntensity: 3, categoryWeights: { gefuehle: 1, alltag: 1, werte: 1, persoenlichkeit: 1 } }), { ramp: true, roundWeights: only('classic', 'dilemma', 'estimate') }));
  let x = e; const levels = [];
  for (let i = 0; i < 5; i++) { levels.push(x.session.current.intensity); x = step(x); }
  assert.ok(levels.every((l) => l === 1), levels.join());
});

test('T49 Vierzig Personen mit je 30 Fragen bleiben flott', () => {
  const t0 = performance.now();
  let e = begin(readyEvent(40, { count: 30 }));
  const t1 = performance.now();
  for (let i = 0; i < 20; i++) e = step(e);
  const per = (performance.now() - t1) / 20;
  assert.ok(t1 - t0 < 15000, `Vorbereitung ${t1 - t0}`); assert.ok(per < 400, `Karte ${per}`);
});

test('Übergangstabelle deckt alle Zustände ab', () => { for (const s of ['none', 'hidden', 'hint', 'revealed', 'spontaneous', 'history', 'choose', 'limit', 'exhausted', 'paused', 'review']) assert.ok(TRANSITIONS[s]); });

test('T30 Jeder als verfügbar gezeigte Rundentyp lässt sich auch bei Gewicht 0 ausdrücklich wählen', () => {
  let e = readyEvent(4, { count: 12, distribution: 'identical' });
  for (const k of Object.keys(e.gameSettings.roundWeights)) e.gameSettings.roundWeights[k] = 0;
  Object.assign(e.gameSettings, { actionEvery: 0 }); e.gameSettings.roundWeights.classic = 10;
  e = act(e, catalog, 'start', {}, 1000);
  const open = Object.entries(availability(e, catalog).byModule).filter(([, n]) => n > 0).map(([id]) => id);
  assert.ok(open.includes('spontaneous') && open.includes('who'));
  for (const id of open) assert.equal(act(e, catalog, 'special', { module: id }, 9000).session.current.module, id);
});

test('Alle eigenen Fragen aus den Fragebögen kommen im Spiel vor, früh und in jeder Reihenfolge', () => {
  for (const profile of Object.keys(PROFILES)) for (const order of Object.keys(ORDERS)) {
    let e = readyEvent(3, { count: 8 }); e = { ...e, gameSettings: { ...structuredClone(PROFILES[profile].game), order } };
    e.participants.forEach((p, i) => { e.responses[p.id].customQuestions = [{ id: `cq_${i}`, text: `Eigene Frage ${i}?`, intensity: 1 }]; });
    const at = []; e = begin(e);
    for (let n = 0; n < 400 && e.session.notice !== 'exhausted' && at.length < 3; n += 1) { if (stateOf(e) !== 'choose' && e.session.current?.customId && at.at(-1)?.id !== e.session.current.customId) at.push({ id: e.session.current.customId, n: playedEntries(e.session).length }); e = step(e); }
    assert.equal(new Set(at.map((x) => x.id)).size, 3, `${profile}/${order}`); assert.ok(at[2].n <= 20, `${profile}/${order}: ${at[2].n}`);
  }
});

test('Eigene Fragen passen auch in ein kurzes Spiel und gehen am Ende nicht verloren', () => {
  const own = (e, n) => { e.responses[e.participants[0].id].customQuestions = Array.from({ length: n }, (_, i) => ({ id: `cq_${i}`, text: `Eigene Frage ${i}?`, intensity: 1 })); return e; };
  const seen = (e) => new Set([...e.session.history.map((h) => h.card), e.session.current].filter((c) => c?.customId).map((c) => c.customId)).size;
  let e = begin(own(settings(readyEvent(3, { count: 8 }), { cardLimit: 6 }), 2)); for (let i = 0; i < 6 && stateOf(e) !== 'limit'; i += 1) e = step(e); assert.equal(seen(e), 2);
  // Ganz ohne Antworten bleiben die eigenen Fragen spielbar; Gewicht 0 schaltet sie ab
  const few = own(settings(readyEvent(2, { count: 1 }), { roundWeights: only('classic', 'custom') }), 6); assert.equal(seen(playOut(few)), 6);
  assert.equal(seen(playOut(own(settings(readyEvent(2, { count: 3 }), { roundWeights: only('classic') }), 2))), 0);
});
