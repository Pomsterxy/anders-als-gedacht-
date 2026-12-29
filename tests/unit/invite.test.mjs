// Gruppenlink und verschlüsselte Antworten
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { catalog, makeEvent, respond } from '../fixtures/make.mjs';
import { readFileSync } from 'node:fs';
import { PROFILES } from '../../src/core/config.js';
import { addParticipant, applyProfile, createPackages, packageFor, removeParticipant, renameParticipant, validateEvent } from '../../src/state/event-store.js';
import { CATEGORY_NAMES, builtinCatalog } from '../../src/questions/builtin-catalog.js';
import { startRotation } from '../../src/questions/rotation.js';
import { analyzeBatch, pastedEntries } from '../../src/transfer/response-import.js';
import { decode, encode, encodeAnswers, fromSafe, toSafe } from '../../src/transfer/link.js';
import { groupLink, readGroup, findEvent, inviteMark, newInvite, sealedCodes, sealedUrl, unlockText } from '../../src/invite/group.js';
globalThis.location = { protocol: 'https:', origin: 'https://spiel.test', pathname: '/' };
const builtin = builtinCatalog().questions; const NAMES = ['Annemarie-Test', 'Bartholomaeus-Test', 'Cornelius-Test'];
const make = async (n = 3, count = 8, list = catalog) => ({ ...createPackages(makeEvent(n, { count }, n > 3 ? undefined : NAMES), list).event, invite: await newInvite() });
const linkOf = (e) => { const [, k, code] = /#(.)=(.+)$/.exec(groupLink(e, builtin, CATEGORY_NAMES)); return { kind: { e: 'short', g: 'group' }[k], code }; };
const read = (link) => readGroup(link, builtin, CATEGORY_NAMES);
const texts = (p) => [p.roster && p.roster.map((x) => x.name), p.questions.map((x) => x.q), p.replacements.map((x) => x.q)];
const matches = (e, people) => people.forEach((p, i) => assert.deepEqual(texts(p), texts(packageFor(e, e.participants[i].id))));
/** Wie ein Gast: eigenen Fragebogen aus dem Link beantworten */
async function reply(e, i, options) {
  const { pub, people } = read(linkOf(e)); const a = e.assignments[e.participants[i].packageId]; const { response } = respond(e, e.participants[i].id, options);
  const at = new Map([...a.questions, ...a.replacements].map((x, n) => [x.instanceId, `i${n}`]));
  return sealedUrl(pub, encodeAnswers({ ...response, answers: response.answers.map((x) => ({ ...x, instanceId: at.get(x.instanceId), ...((a.roster || []).includes(x.value) ? { value: `r${a.roster.indexOf(x.value)}` } : {}) })) }));
}

test('Kurzer Link: jede Person bekommt genau ihren Fragebogen, in allen Profilen', async () => {
  for (const [n, count] of [[2, 6], [4, 12], [8, 15], [12, 15]]) for (const profile of Object.keys(PROFILES)) {
    const start = applyProfile(makeEvent(n, {}), profile); start.config.count = count; const rotation = n === 8 ? null : startRotation({}, start.config.categoryWeights, builtin); const e = { ...createPackages(start, builtin, undefined, rotation).event, invite: await newInvite() };
    const link = linkOf(e); assert.equal(link.kind, 'short'); assert.ok(link.code.length < 138 + n * 14, `${n} Personen: ${link.code.length}`); matches(e, read(link).people);
  }
});

test('Nachzügler, neue Fragen, entfernte und umbenannte Personen bleiben im kurzen Link richtig', async () => {
  let e = await make(5, 8, builtin); const check = () => { const l = linkOf(e); assert.equal(l.kind, 'short'); matches(e, read(l).people); return l.code.length; };
  const first = check(); e = createPackages(addParticipant(e, 'Zoe'), builtin).event; check(); e = createPackages(e, builtin, [e.participants[1].id]).event; assert.ok(check() < 1000);
  e = removeParticipant(e, e.participants[0].id); check(); e = renameParticipant(e, e.participants[2].id, 'Ganz "neu" 🎲'); check();
  const old = await make(4, 8, builtin); delete old.recipe; assert.equal(linkOf(old).kind, 'short'); matches(old, read(linkOf(old)).people); assert.ok(first < 250);
});

test('Links und Antworten aus der ersten Fassung gelten weiter', async () => {
  const { event: e, link, reply: r } = JSON.parse(readFileSync(new URL('../fixtures/old-group.json', import.meta.url)));
  matches(e, read({ kind: 'group', code: link }).people); assert.deepEqual(analyzeBatch(e, pastedEntries((await unlockText(e, r)).text)).map((x) => x.state), ['new']);
});

test('Eigene Fragen reisen im Wortlaut mit', async () => {
  const mine = catalog.slice(0, 400).map((q) => ({ ...q, promptSelf: `${q.promptSelf} Wirklich?` })); const e = await make(3, 5, mine);
  assert.ok(read(linkOf(e)).people.every((p) => p.questions.every((x) => x.q.promptSelf.endsWith('Wirklich?'))));
});

test('Antworten: in der Gruppe unlesbar, mehrere Nachrichten auf einmal, fremde übergangen', async () => {
  const e = await make(); const other = await make(); const urls = [await reply(e, 0), await reply(e, 1), await reply(other, 0)];
  for (const u of urls) { const raw = Buffer.from(fromSafe(sealedCodes(u)[0])).toString('latin1'); assert.ok(!raw.includes('GEHEIM') && !raw.includes(e.participants[0].packageId)); assert.throws(() => decode(sealedCodes(u)[0])); }
  const chat = urls.map((u, i) => `[28.12.26, 20:1${i}] Jemand: Hier sind meine Antworten.\n\n${u}`).join('\n'); const r = await unlockText(e, chat);
  assert.deepEqual([r.sealed, r.foreign], [3, 1]); const entries = analyzeBatch(e, pastedEntries(r.text)); assert.deepEqual(entries.map((x) => x.state), ['new', 'new']);
  assert.equal(await findEvent([other, e], sealedCodes(urls[0])[0]), e); assert.equal(await findEvent([other], sealedCodes(urls[0])[0]), null);
  assert.deepEqual({ ...(await unlockText({ ...e, invite: null }, urls[0])), text: '' }, { text: '', sealed: 1, foreign: 1 });
  assert.equal((await unlockText(e, urls[0].slice(0, -9))).foreign, 1, 'abgeschnitten');
});

test('Beschädigte und manipulierte Gruppenlinks werden abgelehnt', async () => {
  const e = await make(3, 8, builtin); const { code } = linkOf(e); const bytes = fromSafe(code); const cut = 33 + 8 + 6;
  const alter = (f) => { const head = JSON.parse(new TextDecoder().decode(bytes.slice(cut))); return { kind: 'short', code: toSafe(new Uint8Array([...bytes.slice(0, cut), ...new TextEncoder().encode(JSON.stringify(f(head)))])) }; };
  assert.ok(read(alter((d) => d)));
  for (const bad of ['', 'abc', code.slice(0, -7), code.slice(5), encode([1])]) for (const kind of ['short', 'group']) assert.throws(() => read({ kind, code: bad }));
  for (const f of [() => null, () => [], (d) => { d[0] = 5; return d; }, (d) => { d[1] = 'Ada'; return d; }, (d) => { d[1][0] = 5; return d; }, (d) => { d[3] = '__proto__'; return d; }, (d) => { d[4] = { count: 1e9 }; return d; }, (d) => { d[4] = { categoryWeights: null }; return d; }, (d) => { d[4] = { count: 7 }; return d; }, (d) => { d[4] = {}; d[5] = [1e9, [0, 1, 2]]; return d; }, (d) => { d[4] = {}; d[5] = [3, [0, 1, 9]]; return d; }, (d) => { d[4] = {}; d[5] = [3, [0, 1, [1]]]; return d; }]) assert.throws(() => read(alter(f)));
  for (const at of [3, 35, 39]) { const b = bytes.slice(); b[at] ^= 1; try { const r = read({ kind: 'short', code: toSafe(b) }); assert.equal(at, 3); assert.notEqual(r.pub, e.invite.pub); } catch (x) { assert.ok(x.message.length > 10); } }
});

test('Neue Fragen verlangen einen neuen Link; ungültige Schlüssel in Sicherungen fallen auf', async () => {
  const e = await make(); assert.ok(validateEvent(e)); assert.notEqual(inviteMark(e), inviteMark(createPackages(e, catalog, [e.participants[0].id]).event)); assert.equal(inviteMark(e), inviteMark({ ...e, name: 'Anders' }));
  for (const bad of [{ pub: '<' }, { priv: null }, { mark: 3 }, { priv: { ...e.invite.priv, d: '"' } }]) assert.equal(validateEvent({ ...e, invite: { ...e.invite, ...bad } }), false);
});

test('Schon verschickte kurze Links aller veröffentlichten Stände öffnen sich weiterhin', () => {
  const old = JSON.parse(readFileSync(new URL('../fixtures/old-links.json', import.meta.url))); assert.ok(old.length > 40);
  for (const { from, profile, people, code } of old) { const r = read({ kind: 'short', code }); assert.equal(r.people.length, people, `${from} ${profile}`); }
  // Ein Link aus einem unbekannten Stand wird abgelehnt statt falsch geöffnet
  const bytes = fromSafe(old[0].code); bytes[38] ^= 5; assert.throws(() => read({ kind: 'short', code: toSafe(bytes) }), /verschiedene Fassungen/);
});
