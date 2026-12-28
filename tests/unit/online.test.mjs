// Online-Übergabe: Verschlüsselung, Zugriffsregeln, Import und Löschen
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createStore } from '../fixtures/firestore.mjs';
import { catalog, makeEvent, respond } from '../fixtures/make.mjs';
import { createPackages, participantOf, validateEvent } from '../../src/state/event-store.js';
import { CATEGORY_NAMES, builtinCatalog } from '../../src/questions/builtin-catalog.js';
globalThis.__ONLINE__ = 'demo-aag'; globalThis.location = { protocol: 'https:', origin: 'https://spiel.test', pathname: '/' };
const store = createStore(); globalThis.fetch = store.fetch;
const C = await import('../../src/online/crypto.js'); const R = await import('../../src/online/round.js'); const S = await import('../../src/online/store.js');
const L = await import('../../src/transfer/link.js');
const builtin = builtinCatalog().questions;
// Lang genug, dass sie nicht zufällig im verschlüsselten Text stehen
const NAMES = ['Annemarie-Test', 'Bartholomaeus-Test', 'Cornelius-Test'];
const denied = (p) => assert.rejects(p, (e) => e.kind === 'denied');

async function setup() {
  let e = createPackages(makeEvent(3, { count: 6 }, NAMES), catalog).event;
  e = { ...e, online: await R.newRound() }; e = { ...e, online: { ...e.online, ...(await R.publish(e, builtin, CATEGORY_NAMES)) } };
  assert.ok(validateEvent(e)); return e;
}
/** Wie ein Gast: Einladung aus dem Netz öffnen und deren Fragebogen beantworten */
async function reply(e, i, options) {
  const o = e.online; const data = await C.openRound(o.key, o.id, (await S.readRound(o.id)).box);
  const pid = e.participants[i].id; const slot = await R.slotOf(o.id, participantOf(e, pid).packageId);
  const { response } = respond(e, pid, options);
  const index = new Map([...e.assignments[response.packageId].questions, ...e.assignments[response.packageId].replacements].map((x, n) => [x.instanceId, `i${n}`]));
  const roster = e.assignments[response.packageId].roster || [];
  const code = L.encodeAnswers({ ...response, answers: response.answers.map((a) => ({ ...a, instanceId: index.get(a.instanceId), ...(roster.includes(a.value) ? { value: `r${roster.indexOf(a.value)}` } : {}) })) });
  await S.sendAnswer(o.id, C.randomCode(24), { slot, box: await C.sealAnswer(data.pub, R.answerContext(o.id, slot), code) });
  return data;
}

test('Runde: Gäste lesen Einladungen, nur das Gastgebergerät liest Antworten', async () => {
  let e = await setup(); const data = await reply(e, 0); await reply(e, 1);
  assert.deepEqual(data.people.map((p) => p.name), e.participants.map((p) => p.name));
  assert.ok(R.roundUrl(e.online).length < 90, 'kurzer Link');
  const got = await R.fetchAnswers(e.online); assert.equal(got.codes.length, 2);
  const r = R.takeAnswers(e, got, catalog); assert.equal(r.arrived.length, 2); e = r.event; assert.ok(validateEvent(e));
  assert.deepEqual(await R.fetchAnswers(e.online), { ids: [], codes: [] }, 'nichts kommt doppelt');
  const [doc] = await S.listAnswers(e.online.id); const foreign = await C.createKeys();
  await assert.rejects(C.openAnswer(foreign.priv, R.answerContext(e.online.id, doc.slot), doc.box));
  await assert.rejects(C.openRound(C.randomCode(28), e.online.id, (await S.readRound(e.online.id)).box));
  const traffic = store.seen.map((x) => x.url + x.text).join('\n');
  for (const secret of [...e.participants.map((p) => p.name), e.name, e.online.key, e.online.priv.d, 'GEHEIM']) assert.ok(!traffic.includes(secret), `lesbar im Speicher: ${secret.slice(0, 12)}`);
});

test('Zwei verschiedene Abgaben derselben Fassung warten auf eine Entscheidung', async () => {
  const e = await setup(); await reply(e, 0); await reply(e, 0, { reason: false });
  const r = R.takeAnswers(e, await R.fetchAnswers(e.online), catalog); assert.equal(r.arrived.length, 1);
  assert.equal(r.event.online.waiting.length, 1);
});

test('Änderungen werden übertragen, auch wenn der letzte Stand nicht gespeichert wurde', async () => {
  let e = await setup(); const before = e.online;
  assert.deepEqual(await R.publish(e, builtin, CATEGORY_NAMES), {}, 'ohne Änderung kein Zugriff');
  e = { ...e, name: 'Neuer Name' }; const a = await R.publish(e, builtin, CATEGORY_NAMES); assert.equal(a.n, 2);
  e = { ...e, name: 'Noch neuer', online: before }; assert.equal((await R.publish(e, builtin, CATEGORY_NAMES)).n, 3);
  assert.equal((await C.openRound(before.key, before.id, (await S.readRound(before.id)).box)).name, 'Noch neuer');
});

test('Regeln: Fremde können nichts ändern, löschen oder auflisten', async () => {
  const e = await setup(); await reply(e, 0); const { id } = e.online; const doc = await S.readRound(id); const [answer] = await S.listAnswers(id);
  await denied(S.updateRound(id, { ...doc, n: 2, closed: true })); await denied(S.updateRound(id, { ...doc, n: 2, proof: 'x' })); await denied(S.createRound(id, doc));
  await denied(S.deleteRound(id)); await denied(S.deleteAnswer(id, answer.id)); await denied(S.readRound(''));
  await denied(S.sendAnswer(id, answer.id, { slot: answer.slot, box: 'x' })); await denied(S.sendAnswer(id, C.randomCode(24), { slot: 'kurz', box: 'x' }));
  await denied(S.sendAnswer(id, C.randomCode(24), { slot: answer.slot, box: 'x', mehr: 'x' }));
  await denied(S.sendAnswer(C.randomCode(24), C.randomCode(24), { slot: answer.slot, box: 'x' }));
});

test('Müll im Speicher blockiert nichts; Löschen räumt alles weg', async () => {
  const e = await setup(); const { id } = e.online;
  await S.sendAnswer(id, C.randomCode(24), { slot: 'a'.repeat(16), box: 'kein base64!' }); await reply(e, 2);
  const got = await R.fetchAnswers(e.online); assert.equal(got.ids.length, 2); assert.equal(got.codes.length, 1);
  await R.eraseRound({ id, secret: e.online.secret }); assert.equal(await S.readRound(id), null); assert.equal((await S.listAnswers(id)).length, 0);
  await R.eraseRound({ id, secret: e.online.secret });
  assert.equal(await R.publish({ ...e, name: 'x' }, builtin, CATEGORY_NAMES), null, 'gelöschte Runde wird erkannt');
});

test('Manipulierte Sicherung: ungültige Online-Angaben werden abgelehnt', async () => {
  const e = await setup();
  for (const bad of [{ id: '../../x' }, { key: '' }, { n: -1 }, { priv: null }, { waiting: ['#'] }, { seen: 3 }]) assert.equal(validateEvent({ ...e, online: { ...e.online, ...bad } }), false);
});
