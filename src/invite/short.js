// Kurzer Gruppenlink: Statt der Fragen reisen nur Namen, Einstellungen und die Startzahl der Auslosung.
// Das Gerät des Gastes stellt daraus dieselben Fragen zusammen; eine Prüfsumme deckt jede Abweichung auf.
import { canonical, clone, digest } from '../core/utils.js';
import { isObject, isText, LIMITS } from '../core/schemas.js';
import { PROFILES } from '../core/config.js';
import { earlierStocks } from '../questions/builtin-catalog.js';
import { generateAssignments } from '../questions/generator.js';
import { packRotation, unpackRotation } from '../questions/rotation.js';
import { assignmentOf, packageFor } from '../state/event-store.js';
import { decode, decodeInvite, encode, encodeInvite, fromSafe, toSafe } from '../transfer/link.js';
import { longKey, SHORT_KEY, shortKey } from './crypto.js';

const NONE = '------'; const TAG = 4;
const base = (profile) => ({ ...clone(PROFILES[profile].prep), excludedSubs: [] });
const print = (list) => list.map((q) => digest(q)).join();
const checksum = (text) => parseInt(digest(text), 36) % 0x100000000;

function replay(config, size, questions, rotation) {
  const participants = Array.from({ length: size }, (_, i) => ({ id: i }));
  return generateAssignments({ questions, participants, targets: participants, config, seed: config.seed, rotation }).assignments.map((a) => ({ count: a.questions.length, list: [...a.questions, ...a.replacements].map((x) => x.q) }));
}

/** Liefert null, wenn sich dieser Abend nicht kurz fassen lässt. */
export function encodeShort(event, builtin, categoryNames) {
  const people = event.participants.filter((p) => p.packageId); const tags = people.map((p) => p.packageId.slice(4, 4 + TAG));
  // Kürzel müssen auch gegenüber früheren Fragebögen eindeutig sein
  const known = Object.keys(event.assignments).map((id) => id.slice(4, 4 + TAG)); if (new Set(known).size !== known.length || !tags.every((t) => /^[0-9a-f]{4}$/.test(t))) return null;
  const { config, ids, rotation = null } = event.recipe || { config: event.config, ids: event.participants.map((p) => p.id) }; const { seed, ...rest } = config;
  if (!PROFILES[event.profile] || !Number.isInteger(seed)) return null;
  const drawn = replay(config, ids.length, builtin, rotation); let prints = '';
  const rows = people.map((p) => {
    const a = assignmentOf(event, p.id); const at = ids.indexOf(p.id); const list = [...a.questions, ...a.replacements].map((x) => event.questionStore[x.key]); const own = print(list); prints += own;
    const same = at >= 0 && drawn[at].count === a.questions.length && print(drawn[at].list) === own && a.intensity.min === config.minIntensity && a.intensity.max === config.maxIntensity && (!a.roster || canonical(a.roster) === canonical(ids.filter((id) => id !== p.id)));
    // Nachträglich geänderte Fragebögen stehen einzeln im Link
    return same ? at : [at, ...decode(encodeInvite(packageFor(event, p.id, categoryNames), a, builtin)).slice(6)];
  });
  const usual = base(event.profile); const changed = Object.fromEntries(Object.entries(rest).filter(([k, v]) => canonical(v) !== canonical(usual[k])));
  if (rotation) changed.r = packRotation(rotation, config.categoryWeights);
  const names = people.map((p) => packageFor(event, p.id).participantName); const plain = people.length === ids.length && rows.every((r, i) => r === i);
  const head = [event.name, names, event.deadline || 0, event.profile, changed, plain ? 0 : [ids.length, rows]];
  while (head.at(-1) === 0 || (isObject(head.at(-1)) && !Object.keys(head.at(-1)).length)) head.pop();
  const text = new TextEncoder().encode(JSON.stringify(head)); const bytes = new Uint8Array(SHORT_KEY + 8 + tags.length * 2 + text.length); const view = new DataView(bytes.buffer);
  bytes.set(shortKey(event.invite.pub)); view.setUint32(SHORT_KEY, seed); view.setUint32(SHORT_KEY + 4, checksum(prints)); tags.forEach((t, i) => view.setUint16(SHORT_KEY + 8 + i * 2, parseInt(t, 16)));
  bytes.set(text, SHORT_KEY + 8 + tags.length * 2);
  return toSafe(bytes);
}

const level = (n) => [1, 2, 3, 4].includes(n);
const usable = (c) => Number.isInteger(c.count) && c.count > 0 && c.count <= LIMITS.questionsPerPackage && level(c.minIntensity) && level(c.maxIntensity) && isObject(c.categoryWeights) && Object.values(c.categoryWeights).every((w) => Number.isFinite(w) && w >= 0) && isObject(c.formats) && Array.isArray(c.excludedSubs) && Number.isFinite(c.sharedPct) && ['identical', 'individual', 'mixed'].includes(c.distribution);

const outdated = () => new Error('Der Link und diese Seite haben verschiedene Fassungen. Lade die Seite neu. Hilft das nicht, lass dir den Link noch einmal schicken.');
/** Erst mit dem heutigen Fragenbestand, dann mit den früheren */
export function decodeShort(code, builtin, categoryNames, broken) {
  const now = readShort(code, builtin, categoryNames, broken); if (now) return now;
  for (const stock of earlierStocks(builtin)) { const then = readShort(code, stock, categoryNames, broken); if (then) return then; }
  throw outdated();
}
function readShort(code, builtin, categoryNames, broken) {
  let pub; let head; let seed; let sum; let tags;
  try {
    const bytes = fromSafe(code); const view = new DataView(bytes.buffer); pub = longKey(bytes.slice(0, SHORT_KEY)); seed = view.getUint32(SHORT_KEY); sum = view.getUint32(SHORT_KEY + 4);
    // Der Text beginnt mit „["“; die Kürzel davor sind so viele wie Namen
    for (let n = 1; !head && n <= LIMITS.participants && SHORT_KEY + 8 + n * 2 < bytes.length; n += 1) {
      const at = SHORT_KEY + 8 + n * 2; if (bytes[at] !== 91 || bytes[at + 1] !== 34) continue;
      try { const h = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(bytes.slice(at))); if (h[1]?.length === n) { head = h; tags = Array.from({ length: n }, (_, i) => view.getUint16(SHORT_KEY + 8 + i * 2).toString(16).padStart(TAG, '0')); } } catch { /* Zufallstreffer in den Kürzeln */ }
    }
  } catch { throw broken(); }
  if (!head) throw broken();
  const [name, names, deadline = 0, profile, changed = {}, special = 0] = head;
  if (!isText(name, 200) || !Array.isArray(names) || !names.every((n) => isText(n, 200)) || !Object.hasOwn(PROFILES, profile) || !isObject(changed)) throw broken();
  const usual = base(profile); const config = { ...usual, ...Object.fromEntries(Object.entries(changed).filter(([k]) => Object.hasOwn(usual, k))), seed };
  const [size, rows] = special === 0 ? [names.length, names.map((_, i) => i)] : Array.isArray(special) ? special : [];
  if (!usable(config) || !Number.isInteger(size) || size < 1 || size > LIMITS.participants || !Array.isArray(rows) || rows.length !== names.length || !rows.every((r) => (Array.isArray(r) ? Number.isInteger(r[0]) : Number.isInteger(r) && r >= 0 && r < size))) throw broken();
  const rotation = changed.r === undefined ? null : unpackRotation(changed.r, config.categoryWeights); if (changed.r !== undefined && !rotation) throw broken();
  let drawn; try { drawn = replay(config, size, builtin, rotation); } catch { throw broken(); }
  const suffix = digest(pub); const places = rows.map((r) => (Array.isArray(r) ? r[0] : r));
  const people = rows.map((row, i) => {
    let parts = Array.isArray(row) ? row.slice(1) : null;
    if (!parts) {
      const { list, count } = drawn[row]; const others = Array.from({ length: size }, (_, n) => n).filter((n) => n !== row).map((n, at) => [at, names[places.indexOf(n)]]).filter(([, x]) => x);
      parts = [[config.minIntensity, config.maxIntensity], list.some((q) => q.answerType === 'person') ? others : 0, count, NONE.repeat(list.length), list, list.map((q) => categoryNames[q.category] || q.category)];
    }
    // Der gemeinsame Weg prüft jede Angabe, bevor sie verwendet wird
    return decodeInvite(encode([1, `pkg_${tags[i]}-${suffix}`, 1, name, names[i], deadline || '', ...parts]), builtin, categoryNames);
  });
  if (checksum(people.map((p) => print([...p.questions, ...p.replacements].map((x) => x.q))).join('')) !== sum) return null;
  return { name, pub, people };
}
