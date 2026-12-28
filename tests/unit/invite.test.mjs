// Gruppenlink und verschlüsselte Antworten
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { catalog, makeEvent, respond } from '../fixtures/make.mjs';
import { createPackages, packageFor, validateEvent } from '../../src/state/event-store.js';
import { CATEGORY_NAMES, builtinCatalog } from '../../src/questions/builtin-catalog.js';
import { analyzeBatch, pastedEntries } from '../../src/transfer/response-import.js';
import { decode, encode, encodeAnswers, fromSafe, toSafe } from '../../src/transfer/link.js';
import { decodeGroup, encodeGroup, findEvent, inviteMark, newInvite, sealedCodes, sealedUrl, unlockText } from '../../src/invite/group.js';
globalThis.location = { protocol: 'https:', origin: 'https://spiel.test', pathname: '/' };
const builtin = builtinCatalog().questions; const NAMES = ['Annemarie-Test', 'Bartholomaeus-Test', 'Cornelius-Test'];
const make = async (n = 3, count = 8, list = catalog) => ({ ...createPackages(makeEvent(n, { count }, n > 3 ? undefined : NAMES), list).event, invite: await newInvite() });
const read = (code) => decodeGroup(code, builtin, CATEGORY_NAMES);
/** Wie ein Gast: eigenen Fragebogen aus dem Link beantworten */
async function reply(e, i, options) {
  const { pub, people } = read(encodeGroup(e, builtin, CATEGORY_NAMES)); const a = e.assignments[people[i].packageId]; const { response } = respond(e, e.participants[i].id, options);
  const at = new Map([...a.questions, ...a.replacements].map((x, n) => [x.instanceId, `i${n}`]));
  return sealedUrl(pub, encodeAnswers({ ...response, answers: response.answers.map((x) => ({ ...x, instanceId: at.get(x.instanceId), ...((a.roster || []).includes(x.value) ? { value: `r${a.roster.indexOf(x.value)}` } : {}) })) }));
}

test('Gruppenlink enthält für jede Person genau ihren Fragebogen und bleibt kurz genug', async () => {
  const e = await make(); const code = encodeGroup(e, builtin, CATEGORY_NAMES); assert.match(code, /^[A-Za-z0-9]+$/);
  const { people, name } = read(code); assert.equal(name, e.name); assert.deepEqual(people.map((p) => p.participantName), NAMES);
  people.forEach((p, i) => { const own = packageFor(e, e.participants[i].id); assert.deepEqual([p.packageId, p.roster && p.roster.map((x) => x.name), p.questions.map((x) => x.q), p.replacements.map((x) => x.q)], [own.packageId, own.roster && own.roster.map((x) => x.name), own.questions.map((x) => x.q), own.replacements.map((x) => x.q)]); });
  assert.ok(encodeGroup(await make(8, 15), builtin, CATEGORY_NAMES).length < 1800);
});

test('Eigene Fragen reisen im Wortlaut mit', async () => {
  const mine = catalog.slice(0, 400).map((q) => ({ ...q, promptSelf: `${q.promptSelf} Wirklich?` })); const e = await make(3, 5, mine);
  assert.ok(read(encodeGroup(e, builtin, CATEGORY_NAMES)).people.every((p) => p.questions.every((x) => x.q.promptSelf.endsWith('Wirklich?'))));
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
  const code = encodeGroup(await make(), builtin, CATEGORY_NAMES); const bytes = fromSafe(code); const text = new TextDecoder();
  const alter = (f) => { const n = new DataView(bytes.buffer).getUint16(0); const data = f(JSON.parse(text.decode(bytes.slice(2, 2 + n)))) ; const head = new TextEncoder().encode(JSON.stringify(data)); const out = new Uint8Array(head.length + bytes.length - n); new DataView(out.buffer).setUint16(0, head.length); out.set(head, 2); out.set(bytes.slice(2 + n), 2 + head.length); return toSafe(out); };
  assert.ok(read(alter((d) => d)));
  for (const bad of ['', 'abc', code.slice(0, -7), code.slice(5), encode([1])]) assert.throws(() => read(bad));
  for (const f of [(d) => null, (d) => { d[0] = 9; return d; }, (d) => { d[3] = '<img>'; return d; }, (d) => { d[4] = []; return d; }, (d) => { d[4][0][5] += 1; return d; }, (d) => { d[4][0][1] = 'x'; return d; }, (d) => { d[4][0][0] = 5; return d; }, (d) => { d[4][0][2] = 41; return d; }]) assert.throws(() => read(alter(f)));
  const swapped = bytes.slice(); swapped[swapped.length - 1] ^= 1; assert.throws(() => read(toSafe(swapped)), 'eine verwechselte Frage fällt auf');
});

test('Neue Fragen verlangen einen neuen Link; ungültige Schlüssel in Sicherungen fallen auf', async () => {
  const e = await make(); assert.ok(validateEvent(e)); assert.notEqual(inviteMark(e), inviteMark(createPackages(e, catalog, [e.participants[0].id]).event)); assert.equal(inviteMark(e), inviteMark({ ...e, name: 'Anders' }));
  for (const bad of [{ pub: '<' }, { priv: null }, { mark: 3 }, { priv: { ...e.invite.priv, d: '"' } }]) assert.equal(validateEvent({ ...e, invite: { ...e.invite, ...bad } }), false);
});
