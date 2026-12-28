// Zustand eines Fragebogens: Antworten, Ersatzfragen, Komfortgrenze, Export. Ohne DOM.
import { clone, digest, uid } from '../core/utils.js';
import { isValidAnswer, LIMITS } from '../core/schemas.js';

const EMPTY = { status: 'unanswered', value: null, reason: '', reasonReleased: true, released: true };

export function createDraft(pkg) {
  return {
    schemaVersion: 1, packageId: pkg.packageId, eventId: pkg.eventId, participantId: pkg.participantId,
    comfort: { maxIntensity: pkg.intensity.max, excludedCategories: [] }, anonymousOk: null,
    slots: pkg.questions.map((q) => ({ primary: q.instanceId, current: q.instanceId })),
    shown: pkg.questions.map((q) => q.instanceId), answers: {}, customQuestions: [],
    stage: 'welcome', index: 0, revision: 0, exportedDigest: null,
  };
}

export const itemsById = (pkg) => new Map([...pkg.questions, ...pkg.replacements].map((x) => [x.instanceId, x]));
export const isAllowed = (draft, q) => q.intensity <= draft.comfort.maxIntensity && !draft.comfort.excludedCategories.includes(q.category);
export const answerOf = (draft, id) => draft.answers[id] || EMPTY;

function findReplacement(pkg, draft, intensity, category) {
  const items = itemsById(pkg);
  const shown = new Set(draft.shown);
  const groups = new Set(draft.shown.map((id) => items.get(id).q.semanticGroup));
  return pkg.replacements
    .filter((x) => !shown.has(x.instanceId) && isAllowed(draft, x.q) && !groups.has(x.q.semanticGroup))
    .sort((a, b) => (Math.abs(a.q.intensity - intensity) - Math.abs(b.q.intensity - intensity)) || ((b.q.category === category) - (a.q.category === category)))[0];
}

/** „Andere Frage“: liefert neuen Entwurf oder null, wenn kein zulässiger Ersatz mehr da ist. */
export function replaceQuestion(pkg, draft, slotIndex) {
  const next = clone(draft);
  const slot = next.slots[slotIndex];
  const old = itemsById(pkg).get(slot.current || slot.primary);
  const found = findReplacement(pkg, next, old.q.intensity, old.q.category);
  if (!found) return null;
  const before = next.answers[old.instanceId];
  next.answers[old.instanceId] = { ...EMPTY, status: before?.status === 'answered' || before?.status === 'withdrawn' ? 'withdrawn' : 'skipped' };
  slot.current = found.instanceId;
  next.shown.push(found.instanceId);
  return next;
}

/** Wendet Komfortgrenze an: gesperrte Fragen verschwinden, Antworten darauf werden zurückgezogen. */
export function applyComfort(pkg, draft, comfort) {
  const next = clone(draft);
  next.comfort = clone(comfort);
  const items = itemsById(pkg);
  const result = { replaced: 0, blocked: 0 };
  for (const slot of next.slots) {
    const item = slot.current && items.get(slot.current);
    if (item && isAllowed(next, item.q)) continue;
    if (item) {
      const before = next.answers[item.instanceId];
      if (before) next.answers[item.instanceId] = { ...EMPTY, status: ['answered', 'withdrawn'].includes(before.status) ? 'withdrawn' : 'skipped' };
    }
    const primary = items.get(slot.primary);
    const taken = next.slots.some((s) => s !== slot && s.current === primary.instanceId);
    if (!taken && isAllowed(next, primary.q)) { slot.current = primary.instanceId; continue; }
    const found = findReplacement(pkg, next, next.comfort.maxIntensity, primary.q.category);
    slot.current = found ? found.instanceId : null;
    if (found) { next.shown.push(found.instanceId); result.replaced += 1; } else result.blocked += 1;
  }
  next.customQuestions = next.customQuestions.map((c) => (c.intensity > next.comfort.maxIntensity ? { ...c, consent: false } : c));
  if (next.slots[next.index]?.current === null) next.index = Math.max(0, next.slots.findIndex((s) => s.current));
  return { draft: next, result };
}

export function setAnswer(draft, instanceId, patch) {
  const next = clone(draft);
  next.answers[instanceId] = { ...answerOf(next, instanceId), ...patch };
  return next;
}
export const skipAnswer = (draft, id) => setAnswer(draft, id, { ...EMPTY, status: ['answered', 'withdrawn'].includes(answerOf(draft, id).status) ? 'withdrawn' : 'skipped' });
export const withdrawAnswer = (draft, id) => setAnswer(draft, id, { ...EMPTY, status: 'withdrawn' });

export function progress(draft) {
  const active = draft.slots.filter((s) => s.current);
  const of = (s) => answerOf(draft, s.current).status;
  const answered = active.filter((s) => of(s) === 'answered').length;
  const skipped = active.filter((s) => ['skipped', 'withdrawn'].includes(of(s))).length;
  return { total: active.length, answered, skipped, open: active.length - answered - skipped, blocked: draft.slots.length - active.length };
}

export function addCustomQuestion(draft, text, intensity, consent) {
  const clean = String(text).trim();
  if (clean.length < 5 || clean.length > LIMITS.customQuestion) throw new Error(`Eine Frage braucht 5 bis ${LIMITS.customQuestion} Zeichen.`);
  if (draft.customQuestions.length >= LIMITS.customQuestions) throw new Error(`Mehr als ${LIMITS.customQuestions} eigene Fragen sind nicht möglich.`);
  const next = clone(draft);
  next.customQuestions.push({ id: uid('cq'), text: clean, intensity, consent: Boolean(consent) });
  return next;
}

/** Inhalt der Antwortdatei. Immer ein vollständiger Stand aller Hauptfragen. */
export function responseContent(pkg, draft) {
  const items = itemsById(pkg);
  const primary = new Set(pkg.questions.map((q) => q.instanceId));
  const current = new Set(draft.slots.map((s) => s.current).filter(Boolean));
  const ids = [...pkg.questions.map((q) => q.instanceId), ...draft.shown.filter((id) => !primary.has(id))];
  const answers = ids.map((instanceId) => {
    const { q } = items.get(instanceId);
    const a = answerOf(draft, instanceId);
    const base = { instanceId, questionId: q.id, questionRevision: q.revision };
    const ok = a.status === 'answered' && current.has(instanceId) && isAllowed(draft, q) && isValidAnswer(q, a.value, rosterIds(pkg));
    if (!ok) return { ...base, status: a.status === 'answered' ? 'withdrawn' : current.has(instanceId) ? a.status : a.status === 'withdrawn' ? 'withdrawn' : 'skipped' };
    // Nicht freigegebene Begründungen verlassen das Gerät gar nicht erst.
    const reason = a.reason.trim() && a.reasonReleased ? { reason: a.reason.trim(), reasonReleased: true } : {};
    // Nicht für das Spiel freigegebene Antworten ebenfalls nicht.
    return a.released ? { ...base, status: 'answered', value: a.value, releasedForPlay: true, ...reason } : { ...base, status: 'withdrawn' };
  });
  return {
    answers,
    comfort: clone(draft.comfort),
    anonymousOk: draft.anonymousOk === true,
    customDiscussionQuestions: draft.customQuestions.filter((c) => c.consent && c.intensity <= draft.comfort.maxIntensity).map(({ id, text, intensity }) => ({ id, text, intensity, releasedForPlay: true })),
  };
}
export const rosterIds = (pkg) => (pkg.roster || []).map((r) => r.id);

/** Erzeugt die Antwortdatei; die Revision steigt nur, wenn sich der Inhalt geändert hat. */
export function buildResponse(pkg, draft, now = new Date()) {
  const content = responseContent(pkg, draft);
  const contentDigest = digest(content);
  const next = clone(draft);
  if (next.exportedDigest !== contentDigest) { next.revision += 1; next.exportedDigest = contentDigest; }
  return {
    draft: next,
    response: {
      type: 'aag.response', schemaVersion: 1, eventId: pkg.eventId, participantId: pkg.participantId, packageId: pkg.packageId,
      assignmentRevision: pkg.assignmentRevision, responseRevision: next.revision, exportedAt: now.toISOString(),
      ...content, integrity: contentDigest,
    },
  };
}

/** Baut aus einer importierten Rückgabe wieder einen bearbeitbaren Entwurf (private Erfassung am Gastgebergerät). */
export function draftFromResponse(pkg, response) {
  let draft = createDraft(pkg);
  if (!response) return draft;
  const items = itemsById(pkg);
  const primary = new Set(pkg.questions.map((q) => q.instanceId));
  const spare = [];
  for (const [id, a] of Object.entries(response.answers)) {
    if (!items.has(id)) continue;
    draft.answers[id] = { ...EMPTY, status: a.status, value: a.value ?? null, reason: a.reason || '' };
    if (!primary.has(id)) { draft.shown.push(id); if (a.status !== 'withdrawn' && a.status !== 'skipped') spare.push(id); }
  }
  for (const id of spare) {
    const slot = draft.slots.find((s) => s.current === s.primary && ['skipped', 'withdrawn'].includes(answerOf(draft, s.primary).status))
      || draft.slots.find((s) => s.current === s.primary && answerOf(draft, s.primary).status === 'unanswered');
    if (slot) slot.current = id;
  }
  draft.anonymousOk = response.anonymousOk;
  draft.customQuestions = response.customQuestions.map((c) => ({ id: c.id, text: c.text, intensity: c.intensity, consent: true }));
  if (response.comfort) draft = applyComfort(pkg, draft, response.comfort).draft;
  draft.revision = response.revision;
  draft.exportedDigest = response.digest;
  return draft;
}

export function validateDraft(pkg, d) {
  try {
    if (!d || d.schemaVersion !== 1 || d.packageId !== pkg.packageId || !Array.isArray(d.slots) || d.slots.length !== pkg.questions.length) return false;
    const items = itemsById(pkg);
    if (!d.slots.every((s, i) => s.primary === pkg.questions[i].instanceId && (s.current === null || items.has(s.current)))) return false;
    if (!Array.isArray(d.shown) || !d.shown.every((id) => items.has(id)) || !Array.isArray(d.customQuestions) || !d.customQuestions.every((c) => typeof c.text === 'string' && typeof c.id === 'string' && [1, 2, 3, 4].includes(c.intensity))) return false;
    if (![1, 2, 3, 4].includes(d.comfort?.maxIntensity) || !Array.isArray(d.comfort.excludedCategories) || !Number.isInteger(d.revision)) return false;
    return Object.entries(d.answers).every(([id, a]) => items.has(id) && ['answered', 'skipped', 'withdrawn', 'unanswered'].includes(a.status) && typeof a.reason === 'string');
  } catch { return false; }
}
