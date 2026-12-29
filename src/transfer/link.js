// Fragebogen und Antworten als Link. Alles steht hinter dem „#“, das Browser nie an einen Server senden.
// Links sind untrusted: Jede Angabe wird vor der Verwendung geprüft.
import { earlierStocks } from '../questions/builtin-catalog.js';
import { digest } from '../core/utils.js';
import { isObject, isText, LIMITS, validateQuestion } from '../core/schemas.js';
import { snapshot } from '../questions/generator.js';

/* Nur Buchstaben und Ziffern, damit Messenger den Link nicht an einem Sonderzeichen abschneiden */
const ESCAPE = { Z: 'Z2', '+': 'Z0', '/': 'Z1', '=': '' };
const BACK = { Z0: '+', Z1: '/', Z2: 'Z' };
export function toSafe(bytes) {
  let raw = '';
  for (const x of bytes) raw += String.fromCharCode(x);
  return btoa(raw).replace(/[Z+/=]/g, (c) => ESCAPE[c]);
}
export const fromSafe = (code) => Uint8Array.from(atob(code.replace(/Z[012]/g, (c) => BACK[c])), (c) => c.charCodeAt(0));
export const encode = (value) => toSafe(new TextEncoder().encode(JSON.stringify(value)));
export function decode(code) {
  try {
    return JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(fromSafe(code)));
  } catch { throw new Error('Der Link ist unvollständig. Kopiere ihn noch einmal ganz oder lass ihn dir neu schicken.'); }
}

const VERSION = 1;
const KEY = 6;
/** Kennung aus dem Inhalt: Ändert sich eine Frage, passt sie nicht mehr und wird nie verwechselt. */
const contentKey = (q) => digest(q).padStart(KEY, '0').slice(-KEY);
const indexes = new WeakMap();
export function contentIndex(catalog) {
  if (indexes.has(catalog)) return indexes.get(catalog);
  const index = new Map();
  indexes.set(catalog, index);
  for (const q of catalog) { const s = snapshot(q); const k = contentKey(s); index.set(k, index.has(k) ? null : s); }
  return index;
}

/** Kurzer Code für genau eine Person. Bekannte Fragen als Kennung, eigene und geänderte im Wortlaut. */
export function encodeInvite(pkg, assignment, builtin) {
  const index = contentIndex(builtin);
  const own = [];
  const keys = [...pkg.questions, ...pkg.replacements].map(({ q }) => {
    const k = contentKey(q);
    const known = index.get(k);
    if (known && digest(known) === digest(q)) return k;
    own.push(q);
    return '-'.repeat(KEY);
  }).join('');
  return encode([VERSION, pkg.packageId, pkg.assignmentRevision, pkg.eventName, pkg.participantName, pkg.deadline, [pkg.intensity.min, pkg.intensity.max],
    pkg.roster ? pkg.roster.map((r) => [assignment.roster.indexOf(r.id), r.name]) : 0, pkg.questions.length, keys, own, own.map((q) => pkg.categories[q.category])]);
}

/** Fragen aus Links, die vor einer Erweiterung des Fragenbestands verschickt wurden */
function fromEarlier(builtin, key) { for (const stock of earlierStocks(builtin)) { const q = contentIndex(stock).get(key); if (q) return q; } return null; }
const level = (n) => [1, 2, 3, 4].includes(n);
const idText = (v) => typeof v === 'string' && /^[\w-]{1,80}$/.test(v);
export function decodeInvite(code, builtin, categoryNames) {
  const data = decode(code);
  const bad = () => { throw new Error('Dieser Link enthält keinen gültigen Fragebogen. Lass ihn dir neu schicken.'); };
  if (!Array.isArray(data)) bad();
  const [version, packageId, revision, eventName, participantName, deadline, range, roster, count, keys, own, ownNames] = data;
  if (version !== VERSION) throw new Error('Dieser Link passt nicht zu dieser Version der App. Lade die Seite neu oder lass dir einen neuen Link schicken.');
  if (!idText(packageId) || !Number.isInteger(revision) || !isText(eventName, 200) || !isText(participantName, 200) || typeof deadline !== 'string' || deadline.length > 40
    || !Array.isArray(range) || !level(range[0]) || !level(range[1]) || range[0] > range[1] || typeof keys !== 'string' || keys.length % KEY || keys.length > KEY * 500
    || !Number.isInteger(count) || count < 1 || count > keys.length / KEY || !Array.isArray(own) || !Array.isArray(ownNames)) bad();
  if (roster !== 0 && (!Array.isArray(roster) || roster.length > 100 || roster.some((r) => !Array.isArray(r) || !Number.isInteger(r[0]) || r[0] < 0 || !isText(r[1], 200)))) bad();
  const index = contentIndex(builtin);
  const categories = {};
  let n = 0;
  const all = keys.match(/.{6}/g).map((k, i) => {
    let q; let name;
    if (k === '-'.repeat(KEY)) {
      q = own[n]; name = ownNames[n]; n += 1;
      if (!isObject(q) || !isText(name, 200) || validateQuestion(q).length) bad();
    } else {
      q = index.get(k) || fromEarlier(builtin, k);
      if (!q) throw new Error('Einige Fragen fehlen in dieser Version der App. Lade die Seite neu oder lass dir einen neuen Link schicken.');
      name = categoryNames[q.category] || q.category;
    }
    categories[q.category] = name;
    return { instanceId: `i${i}`, q };
  });
  return {
    type: 'aag.package', schemaVersion: 1, eventId: 'link', eventName, participantId: 'link', participantName, packageId, assignmentRevision: revision,
    createdAt: '', deadline, intensity: { min: range[0], max: range[1] }, categories, roster: roster ? roster.map(([i, name]) => ({ id: `r${i}`, name })) : null,
    questions: all.slice(0, count), replacements: all.slice(count),
  };
}

const STATUS = { withdrawn: 0, skipped: 1, unanswered: 2 };
/** Antworten nach Position; die gastgebende App ordnet sie anhand ihres eigenen Pakets zu. */
export function encodeAnswers(response) {
  return encode([VERSION, response.packageId, response.assignmentRevision, response.responseRevision, response.exportedAt, response.comfort.maxIntensity, response.comfort.excludedCategories, response.anonymousOk ? 1 : 0,
    response.customDiscussionQuestions.map((c) => [c.id, c.text, c.intensity]),
    response.answers.map((a) => [Number(a.instanceId.slice(1)), ...(a.status === 'answered' ? [a.value, ...(a.reason ? [a.reason] : [])] : []), ...(a.status === 'answered' ? [] : [null, STATUS[a.status]])])]);
}

/** Baut eine gewöhnliche Rückgabe; die inhaltliche Prüfung übernimmt danach der normale Import. */
export function decodeAnswers(code, event) {
  const data = decode(code);
  if (!Array.isArray(data) || data[0] !== VERSION) throw new Error('Diese Antworten stammen aus einer anderen Programmversion.');
  const [, packageId, assignmentRevision, responseRevision, exportedAt, maxIntensity, excludedCategories, anonymous, custom, answers] = data;
  const a = typeof packageId === 'string' && Object.hasOwn(event.assignments, packageId) ? event.assignments[packageId] : null;
  if (!a) throw new Error('Diese Antworten gehören zu einem anderen Spieleabend oder zu einem alten Fragebogen.');
  if (a.superseded) throw new Error('Die Antworten gehören zu einem älteren Fragenpaket. Seitdem wurden für diese Person neue Fragen erstellt.');
  if (!Array.isArray(answers) || !Array.isArray(custom) || answers.some((x) => !Array.isArray(x)) || custom.some((x) => !Array.isArray(x))) throw new Error('Die Antworten sind beschädigt.');
  const items = [...a.questions, ...a.replacements];
  const content = {
    answers: answers.map(([i, value, third]) => {
      const item = items[i]; const q = item && event.questionStore[item.key];
      if (!q) throw new Error('Mindestens eine Antwort gehört zu keiner Frage dieses Pakets.');
      const base = { instanceId: item.instanceId, questionId: q.id, questionRevision: q.revision };
      if (value === null) return { ...base, status: Object.keys(STATUS).find((k) => STATUS[k] === third) };
      return { ...base, status: 'answered', value: q.answerType === 'person' && /^r\d+$/.test(value) ? (a.roster || [])[Number(value.slice(1))] : value, releasedForPlay: true, ...(third ? { reason: third, reasonReleased: true } : {}) };
    }),
    comfort: { maxIntensity, excludedCategories }, anonymousOk: anonymous === 1,
    customDiscussionQuestions: custom.map(([id, text, intensity]) => ({ id, text, intensity, releasedForPlay: true })),
  };
  return { type: 'aag.response', schemaVersion: 1, eventId: event.id, participantId: a.participantId, packageId, assignmentRevision, responseRevision, exportedAt, ...content };
}

/** Findet alle Antwort-Links in einem Text, auch in mehreren kopierten Nachrichten. */
export const answerCodes = (text) => [...new Set([...String(text).slice(0, LIMITS.fileBytes).matchAll(/#a=([A-Za-z0-9]+)/g)].map((m) => m[1]))];

/** Adresse der veröffentlichten App; null, wenn sie als Datei geöffnet ist. */
export const webBase = () => (/^https?:$/.test(globalThis.location?.protocol ?? '') ? location.origin + location.pathname : null);
export const inviteUrl = (code) => `${webBase()}#f=${code}`;
export const answerUrl = (code) => `${webBase()}#a=${code}`;
export const linkInHash = () => { const m = /^#([fagexy])=([A-Za-z0-9]+)/.exec(location.hash); return m && { kind: { f: 'invite', a: 'answer', g: 'group', e: 'short', x: 'sealed', y: 'sealed' }[m[1]], code: m[2] }; };
