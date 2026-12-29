// Veranstaltung: reine Funktionen, die immer einen neuen Zustand liefern (Validierung vor Mutation).
import { clone, randomSeed, uid } from '../core/utils.js';
import { isObject, isText, LIMITS, validateQuestion, isValidAnswer } from '../core/schemas.js';
import { PROFILES } from '../core/config.js';
import { createParticipant, displayNames } from '../core/participants.js';
import { advance } from '../questions/rotation.js';
import { generateAssignments, questionKey, snapshot } from '../questions/generator.js';

export function createEvent({ name, deadline = '', profile = 'cozy' }) {
  const p = PROFILES[profile];
  return {
    schemaVersion: 1, id: uid('evt'), name: String(name || '').trim().slice(0, LIMITS.eventName) || p.name,
    createdAt: new Date().toISOString(), deadline, profile,
    config: { ...clone(p.prep), excludedSubs: [], seed: randomSeed() }, gameSettings: clone(p.game),
    participants: [], questionStore: {}, assignments: {}, responses: {}, captureDrafts: {}, liveQuestions: [], importLog: [], session: null,
  };
}

export function applyProfile(event, profile) {
  const next = clone(event);
  next.profile = profile;
  next.config = { ...clone(PROFILES[profile].prep), excludedSubs: [], seed: next.config.seed };
  next.gameSettings = clone(PROFILES[profile].game);
  return next;
}

export function addParticipant(event, name) {
  if (event.participants.length >= LIMITS.participants) throw new Error('Mehr Personen kann diese Veranstaltung technisch nicht verwalten.');
  const next = clone(event);
  next.participants.push(createParticipant(next, name));
  return next;
}
export function renameParticipant(event, id, name) {
  const clean = String(name).replace(/\s+/g, ' ').trim().slice(0, LIMITS.name);
  if (!clean) throw new Error('Bitte gib einen Namen ein.');
  const next = clone(event);
  next.participants.find((p) => p.id === id).name = clean;
  return next;
}
export function removeParticipant(event, id) {
  const next = clone(event);
  next.participants = next.participants.filter((p) => p.id !== id);
  for (const [pid, a] of Object.entries(next.assignments)) if (a.participantId === id) delete next.assignments[pid];
  delete next.responses[id];
  delete next.captureDrafts[id];
  next.importLog = next.importLog.filter((l) => l.participantId !== id);
  return collectGarbage(next);
}

function collectGarbage(event) {
  const used = new Set();
  for (const a of Object.values(event.assignments)) for (const x of [...(a.questions || []), ...(a.replacements || [])]) used.add(x.key);
  for (const key of Object.keys(event.questionStore)) if (!used.has(key)) delete event.questionStore[key];
  return event;
}

export const participantOf = (event, id) => event.participants.find((p) => p.id === id);
export const assignmentOf = (event, pid) => { const p = participantOf(event, pid); return p?.packageId ? event.assignments[p.packageId] : null; };

function storeAssignment(event, a) {
  const put = (x) => { const key = questionKey(x.q); event.questionStore[key] = x.q; return { instanceId: x.instanceId, shared: x.shared, key }; };
  const p = participantOf(event, a.participantId);
  if (p.packageId && event.assignments[p.packageId]) event.assignments[p.packageId] = { packageId: p.packageId, participantId: p.id, superseded: true };
  delete event.responses[p.id];
  delete event.captureDrafts[p.id];
  Object.assign(p, { packageId: a.packageId, fileCreatedAt: null, sentAt: null, problem: null });
  const questions = a.questions.map(put);
  const replacements = a.replacements.map(put);
  const needsRoster = [...a.questions, ...a.replacements].some((x) => x.q.answerType === 'person');
  event.assignments[a.packageId] = {
    packageId: a.packageId, participantId: p.id, revision: a.revision, createdAt: new Date().toISOString(),
    intensity: { min: event.config.minIntensity, max: event.config.maxIntensity },
    roster: needsRoster ? event.participants.filter((x) => x.id !== p.id).map((x) => x.id) : null, questions, replacements,
  };
}

/** Erzeugt Fragenpakete für die genannten Personen (Standard: alle ohne Paket). */
export function createPackages(event, catalog, targetIds, rotation = null) {
  const next = clone(event);
  const targets = next.participants.filter((p) => (targetIds ? targetIds.includes(p.id) : !p.packageId));
  const existing = next.participants.filter((p) => p.packageId && !targets.includes(p))
    .map((p) => ({ items: next.assignments[p.packageId].questions.map((x) => ({ id: next.questionStore[x.key].id, shared: x.shared, snapshot: next.questionStore[x.key] })) }));
  next.config.seed = (next.config.seed + 1) >>> 0;
  const { assignments, report } = generateAssignments({ questions: catalog, participants: next.participants, targets, config: next.config, seed: next.config.seed, existing, rotation });
  for (const a of assignments) storeAssignment(next, a);
  // Daraus lassen sich dieselben Fragen noch einmal zusammenstellen; das hält den Gruppenlink kurz
  if (targets.length === next.participants.length) next.recipe = { config: clone(next.config), ids: targets.map((p) => p.id), ...(rotation && { rotation }) };
  const used = assignments.flatMap((a) => a.questions.map((x) => x.q));
  return { event: collectGarbage(next), report, used, rotation: rotation && advance(rotation, used) };
}

/** Manuelle Kontrolle: neue Fragenliste für eine Person; das Paket erhält eine neue Identität. */
export function editPackage(event, pid, change) {
  const next = clone(event);
  const old = assignmentOf(next, pid);
  const load = (x) => ({ instanceId: x.instanceId, shared: x.shared, q: next.questionStore[x.key] });
  const lists = { questions: old.questions.map(load), replacements: old.replacements.map(load) };
  const changed = change(lists);
  const groups = changed.questions.map((x) => x.q.semanticGroup);
  if (new Set(groups).size !== groups.length) throw new Error('Diese Frage oder eine sehr ähnliche ist schon enthalten.');
  if (!changed.questions.length) throw new Error('Mindestens eine Frage muss übrig bleiben.');
  const inUse = new Set(groups);
  changed.replacements = changed.replacements.filter((x) => !inUse.has(x.q.semanticGroup));
  storeAssignment(next, { participantId: pid, packageId: uid('pkg'), revision: old.revision + 1, ...changed });
  return collectGarbage(next);
}
export const newInstance = (q) => ({ instanceId: uid('inst'), shared: false, q: snapshot(q) });

/** Vollständiges, eigenständiges Paket für genau eine Person */
export function packageFor(event, pid, categoryNames = {}) {
  const a = assignmentOf(event, pid);
  if (!a) return null;
  const load = (x) => ({ instanceId: x.instanceId, q: event.questionStore[x.key] });
  const questions = a.questions.map(load);
  const replacements = a.replacements.map(load);
  const names = displayNames(event.participants);
  const cats = {};
  for (const { q } of [...questions, ...replacements]) cats[q.category] = categoryNames[q.category] || q.category;
  return {
    type: 'aag.package', schemaVersion: 1, eventId: event.id, eventName: event.name, participantId: pid, participantName: names[pid],
    packageId: a.packageId, assignmentRevision: a.revision, createdAt: a.createdAt, deadline: event.deadline || '',
    intensity: a.intensity, categories: cats, roster: a.roster ? a.roster.filter((id) => names[id]).map((id) => ({ id, name: names[id] })) : null, questions, replacements,
  };
}

export const answeredCount = (response) => (response ? Object.values(response.answers).filter((a) => a.status === 'answered').length : 0);

/** Nur lokal bekannte Zustände; entfernte Geräte sind grundsätzlich nicht einsehbar. */
export function statusOf(event, p) {
  const r = event.responses[p.id];
  if (r) return answeredCount(r) ? { key: 'ready', label: 'Bereit', hint: 'Rückgabe importiert' } : { key: 'returned', label: 'Rückgabe ohne Antworten', hint: 'Mitraten geht trotzdem' };
  if (p.problem) return { key: 'problem', label: 'Rückfrage nötig', hint: p.problem };
  if (p.sentAt) return { key: 'sent', label: 'Verschickt', hint: 'Von dir bestätigt. Rückgabe fehlt noch.' };
  if (p.fileCreatedAt) return { key: 'created', label: 'Vorbereitet', hint: 'Noch nicht als verschickt markiert' };
  if (p.packageId) return { key: 'missing', label: 'Fragen bereit', hint: 'Noch nicht verschickt' };
  return { key: 'none', label: 'Noch keine Fragen', hint: 'Stelle zuerst Fragen zusammen' };
}

const base64 = (v, max) => typeof v === 'string' && v.length <= max && /^[A-Za-z0-9+/_=-]+$/.test(v);
/** Schlüssel der Einladung; können aus einer Sicherung stammen */
const validInvite = (o) => o === undefined || o === null || (isObject(o) && base64(o.pub, 100) && isObject(o.priv) && o.priv.kty === 'EC' && o.priv.crv === 'P-256' && ['x', 'y', 'd'].every((k) => base64(o.priv[k], 60))
  && (o.sentAt === null || isText(o.sentAt, 40)) && typeof o.mark === 'string');

/** Strukturprüfung für Wiederherstellung und beschädigten Speicher */
export function validateEvent(e) {
  try {
    if (!isObject(e) || e.schemaVersion !== 1 || !/^evt_/.test(e.id) || !isText(e.name, LIMITS.eventName)) return false;
    if (!Array.isArray(e.participants) || e.participants.length > LIMITS.participants || !isObject(e.config) || !isObject(e.gameSettings) || !validInvite(e.invite)) return false;
    if (e.recipe !== undefined && !(isObject(e.recipe) && isObject(e.recipe.config) && Array.isArray(e.recipe.ids) && e.recipe.ids.length <= LIMITS.participants)) return false;
    if (!e.participants.every((p) => /^pt_/.test(p.id) && isText(p.name, LIMITS.name) && /^(#[0-9A-Fa-f]{6}|hsl\([\d.]+ [\d.]+% [\d.]+%\))$/.test(p.color))) return false;
    if (new Set(e.participants.map((p) => p.id)).size !== e.participants.length) return false;
    const c = e.config;
    if (!Number.isInteger(c.count) || c.count < 1 || c.count > LIMITS.questionsPerPackage || !isObject(c.categoryWeights) || !isObject(c.formats) || !Array.isArray(c.excludedSubs)
      || ![1, 2, 3, 4].includes(c.minIntensity) || ![1, 2, 3, 4].includes(c.maxIntensity) || !Number.isFinite(c.sharedPct) || !(['identical', 'individual', 'mixed'].includes(c.distribution))) return false;
    const g = e.gameSettings;
    if (!isObject(g.roundWeights) || !isObject(g.actions) || !Object.values(g.roundWeights).every((w) => Number.isFinite(w) && w >= 0) || !Number.isInteger(g.actionEvery) || !Number.isInteger(g.blockSize)) return false;
    if (!isObject(e.questionStore) || !Object.values(e.questionStore).every((q) => !validateQuestion(q).length)) return false;
    if (!isObject(e.assignments) || !isObject(e.responses) || !isObject(e.captureDrafts) || !Array.isArray(e.liveQuestions) || !Array.isArray(e.importLog)) return false;
    for (const [id, a] of Object.entries(e.assignments)) {
      if (a.packageId !== id || !e.participants.some((p) => p.id === a.participantId)) return false;
      if (!a.superseded && ![...a.questions, ...a.replacements].every((x) => typeof x.instanceId === 'string' && e.questionStore[x.key])) return false;
    }
    for (const p of e.participants) if (p.packageId && (!e.assignments[p.packageId] || e.assignments[p.packageId].superseded)) return false;
    for (const [pid, r] of Object.entries(e.responses)) {
      const a = e.assignments[r.packageId];
      if (!a || a.superseded || a.participantId !== pid || !Array.isArray(r.customQuestions) || !Number.isInteger(r.revision)) return false;
      const keys = new Map([...a.questions, ...a.replacements].map((x) => [x.instanceId, x.key]));
      for (const [inst, ans] of Object.entries(r.answers)) {
        if (!keys.has(inst)) return false;
        if (ans.status === 'answered' && !isValidAnswer(e.questionStore[keys.get(inst)], ans.value, a.roster || [])) return false;
      }
      if (!r.customQuestions.every((x) => isText(x.text, LIMITS.customQuestion) && [1, 2, 3, 4].includes(x.intensity))) return false;
    }
    if (!e.liveQuestions.every((x) => isText(x.text, LIMITS.customQuestion))) return false;
    if (e.session !== null && !(isObject(e.session) && Array.isArray(e.session.history) && isObject(e.session.timer) && ['active', 'paused', 'finished'].includes(e.session.status))) return false;
    return true;
  } catch { return false; }
}
