// Ein Link für alle: enthält die Fragebögen aller Personen und den öffentlichen Schlüssel für die Antworten.
// Antworten kommen als verschlüsselter Link zurück und dürfen deshalb auch in der Gruppe stehen.
import { digest } from '../core/utils.js';
import { isText, LIMITS } from '../core/schemas.js';
import { assignmentOf, packageFor } from '../state/event-store.js';
import { contentIndex, decode, decodeInvite, encode, encodeInvite, fromSafe, toSafe, webBase } from '../transfer/link.js';
import { createKeys, openAnswer, openOldAnswer, sealAnswer } from './crypto.js';
import { decodeShort, encodeShort } from './short.js';

const VERSION = 1; const KEY = 6; const NONE = '-'.repeat(KEY); const OWN = 0xffffff; const CONTEXT = 'aag-antwort-1'; const PACKAGE = /^pkg_[0-9a-f]{24}$/;
const broken = () => new Error('Der Link ist nicht vollständig. Lass ihn dir noch einmal schicken.');
/** Frage als 3 Byte. Mehrdeutige stehen auf null und reisen im Wortlaut; eine Prüfsumme über die vollen Kennungen schließt Verwechslungen aus. */
const short = (key) => parseInt(key, 36) % OWN;
const tables = new WeakMap();
function tableOf(builtin) {
  if (!tables.has(builtin)) { const t = new Map(); for (const key of contentIndex(builtin).keys()) { const n = short(key); t.set(n, t.has(n) ? null : key); } tables.set(builtin, t); }
  return tables.get(builtin);
}
const checksum = (keys) => parseInt(digest(keys), 36) % 0xffffffff;

export async function newInvite() { const { priv, pub } = await createKeys(); return { priv, pub, sentAt: null, mark: '' }; }
/** Ändert sich, sobald jemand neue Fragen bekommt oder dazukommt: Dann muss der Link neu verschickt werden. */
export const inviteMark = (event) => digest(event.participants.filter((p) => p.packageId).map((p) => p.packageId).sort());

/** Aufbau: 2 Byte Länge, JSON mit Namen und Rahmen, 4 Byte Prüfsumme, dann je Person 12 Byte Paketkennung und 3 Byte pro Frage */
function encodeLong(event, builtin, categoryNames) {
  const table = tableOf(builtin); const index = contentIndex(builtin); const tail = []; let all = '';
  const members = event.participants.filter((p) => p.packageId).map((p) => { const pkg = packageFor(event, p.id, categoryNames); return { pkg, data: decode(encodeInvite(pkg, assignmentOf(event, p.id), builtin)) }; });
  const names = members.map((m) => m.pkg.participantName);
  const people = members.map(({ pkg, data: [, packageId, revision, , name, , range, roster, count, keys, own, ownNames] }) => {
    if (!PACKAGE.test(packageId)) throw new Error('Für diesen Spieleabend lässt sich kein gemeinsamer Link erstellen. Schick die Links einzeln.');
    for (const x of packageId.slice(4).match(/../g)) tail.push(parseInt(x, 16));
    const texts = []; const topics = []; let taken = 0;
    const list = keys.match(/.{6}/g).map((key) => {
      if (key === NONE) { texts.push(own[taken]); topics.push(ownNames[taken]); taken += 1; return key; }
      if (table.get(short(key)) === key) return key;
      const q = index.get(key); texts.push(q); topics.push(categoryNames[q.category] || q.category); return NONE;
    });
    for (const key of list) { const n = key === NONE ? OWN : short(key); tail.push(n >> 16, (n >> 8) & 255, n & 255); }
    all += list.join('');
    const others = names.filter((x) => x !== name);
    const plain = roster && roster.length === others.length && roster.every(([i, x], n) => i === n && x === others[n]);
    return [name, revision, range[0] * 10 + range[1], plain ? 1 : roster, count, list.length, ...(texts.length ? [texts, topics] : [])];
  });
  const head = new TextEncoder().encode(JSON.stringify([VERSION, event.name, event.deadline || '', event.invite.pub, people]));
  const bytes = new Uint8Array(6 + head.length + tail.length); const view = new DataView(bytes.buffer);
  if (head.length > 0xffff) throw new Error('Mit so vielen eigenen Fragen wird der gemeinsame Link zu lang. Schick die Links einzeln.');
  view.setUint16(0, head.length); bytes.set(head, 2); view.setUint32(2 + head.length, checksum(all)); bytes.set(tail, 6 + head.length);
  return toSafe(bytes);
}

function decodeLong(code, builtin, categoryNames) {
  let data; let tail; let sum;
  try {
    const bytes = fromSafe(code); const view = new DataView(bytes.buffer); const end = 2 + view.getUint16(0);
    data = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(bytes.slice(2, end))); sum = view.getUint32(end); tail = bytes.slice(end + 4);
  } catch { throw broken(); }
  if (!Array.isArray(data)) throw broken();
  if (data[0] !== VERSION) throw new Error('Dieser Link passt nicht zu dieser Version der App. Lade die Seite neu oder lass dir einen neuen Link schicken.');
  const [, name, deadline, pub, people] = data;
  if (!isText(name, 200) || typeof deadline !== 'string' || typeof pub !== 'string' || !/^[A-Za-z0-9+/=]{80,100}$/.test(pub) || !Array.isArray(people) || !people.length || people.length > LIMITS.participants
    || people.some((p) => !Array.isArray(p) || !isText(p[0], 200) || !Number.isInteger(p[2]) || !Number.isInteger(p[5]) || p[5] < 1)) throw broken();
  if (people.reduce((n, p) => n + 12 + p[5] * 3, 0) !== tail.length) throw broken();
  const table = tableOf(builtin); const names = people.map((p) => p[0]); let at = 0; let all = '';
  const parts = people.map(([person, revision, range, roster, count, total, own = [], topics = []]) => {
    const packageId = `pkg_${[...tail.slice(at, at += 12)].map((x) => x.toString(16).padStart(2, '0')).join('')}`; let keys = '';
    for (let i = 0; i < total; i += 1, at += 3) { const n = tail[at] * 65536 + tail[at + 1] * 256 + tail[at + 2]; keys += n === OWN ? NONE : table.get(n) || '??????'; }
    all += keys;
    return [1, packageId, revision, name, person, deadline, [Math.floor(range / 10), range % 10], roster === 1 ? names.filter((x) => x !== person).map((x, i) => [i, x]) : roster, count, keys, own, topics];
  });
  if (all.includes('?') || checksum(all) !== sum) throw new Error('Einige Fragen fehlen in dieser Version der App. Lade die Seite neu oder lass dir einen neuen Link schicken.');
  // Der gemeinsame Weg prüft jede Angabe, bevor sie verwendet wird
  return { name, pub, people: parts.map((p) => decodeInvite(encode(p), builtin, categoryNames)) };
}
/** Kurzer Link, wo es geht; mit vielen eigenen Fragen ist der ausführliche der kürzere. */
export function groupLink(event, builtin, categoryNames) {
  const short = encodeShort(event, builtin, categoryNames); let long = null;
  if (!short || short.length > 600) { try { long = encodeLong(event, builtin, categoryNames); } catch (e) { if (!short) throw e; } }
  return `${webBase()}#${short && (!long || short.length <= long.length) ? `e=${short}` : `g=${long}`}`;
}
export const readGroup = ({ kind, code }, builtin, categoryNames) => (kind === 'short' ? decodeShort(code, builtin, categoryNames, broken) : decodeLong(code, builtin, categoryNames));

/* ---------- Antworten ---------- */
/** Kürzel des Fragebogens statt der ganzen Kennung; Antworten in der Reihenfolge der Fragen ohne Platznummer */
export async function sealedUrl(pub, answerCode) {
  const [, id, , revision, at, limit, topics, anonymous, own, answers] = decode(answerCode); let last = -1;
  const list = answers.map(([i, value, extra]) => { const bare = i === last + 1 && extra === undefined && ['string', 'number'].includes(typeof value); last = i; return bare ? value : extra === undefined ? [i, value] : [i, value, extra]; });
  return `${webBase()}#y=${toSafe(await sealAnswer(pub, CONTEXT, [id.slice(4).split('-')[0], revision, Math.floor(Date.parse(at) / 1000), limit, topics, anonymous, own, list]))}`;
}
function expand(event, [tag, revision, at, limit, topics, anonymous, own, list]) {
  const id = Object.keys(event.assignments).find((x) => tag.length >= 4 && x.slice(4).startsWith(tag)) || 'pkg_unbekannt'; let last = -1;
  return [1, id, event.assignments[id]?.revision, revision, new Date(at * 1000).toISOString(), limit, topics, anonymous, own, list.map((x) => { const full = Array.isArray(x) ? x : [last + 1, x]; [last] = full; return full; })];
}
const SEALED = /#[xy]=([A-Za-z0-9]+)/g;
export const sealedCodes = (text) => [...new Set([...String(text).slice(0, LIMITS.backupBytes).matchAll(SEALED)].map((m) => m[1]))];
async function unlock(event, code) {
  try { return encode(expand(event, await openAnswer(event.invite.priv, CONTEXT, fromSafe(code)))); } catch { /* vielleicht noch die alte Form */ }
  try { return encode(await openOldAnswer(event.invite.priv, CONTEXT, fromSafe(code))); } catch { return null; }
}

/** Ersetzt verschlüsselte Antwort-Links durch lesbare; foreign zählt solche, die nicht zu diesem Spieleabend gehören. */
export async function unlockText(event, text) {
  const codes = sealedCodes(text); let out = String(text); let foreign = 0;
  for (const code of codes) { const plain = event.invite && await unlock(event, code); if (plain) out = out.replace(SEALED, (all, c) => (c === code ? `#a=${plain}` : all)); else foreign += 1; }
  return { text: out, sealed: codes.length, foreign };
}
/** Findet den Spieleabend, dessen Schlüssel passt */
export async function findEvent(events, code) { for (const e of events) if (e.invite && await unlock(e, code)) return e; return null; }
