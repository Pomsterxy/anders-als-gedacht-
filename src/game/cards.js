// Kartenableitung: Welche Karten sind mit den freigegebenen Antworten tatsächlich möglich?
import { ANSWER_MODULES, describeAnswer, hasOptions, MODULES } from '../core/schemas.js';
import { checksum, normalizeText } from '../core/utils.js';
import { ACTIONS } from '../core/config.js';
import { participantOf } from '../state/event-store.js';
import { displayNames } from '../core/participants.js';

const refId = (r) => `${r.pid}/${r.inst}`;
export const cardRefs = (card) => (card.refs || []).map(refId);

/** Alle freigegebenen Antworten: [{ pid, inst, key, q }] */
export function releasedAnswers(event) {
  const out = [];
  const players = new Set(event.participants.map((p) => p.id));
  for (const [pid, r] of Object.entries(event.responses)) {
    const a = event.assignments[r.packageId];
    if (!players.has(pid) || !a || a.superseded) continue;
    const keys = new Map([...a.questions, ...a.replacements].map((x) => [x.instanceId, x.key]));
    for (const [inst, ans] of Object.entries(r.answers)) {
      if (ans.status !== 'answered') continue;
      const key = keys.get(inst);
      const q = event.questionStore[key];
      if (q.answerType === 'person' && !players.has(ans.value)) continue;
      out.push({ pid, inst, key, q });
    }
  }
  return out;
}

/** Eine anonyme Antwort darf sich nicht durch den eigenen Namen verraten. */
function revealsName(event, item) {
  const ans = event.responses[item.pid].answers[item.inst];
  if (item.q.answerType !== 'text') return false;
  const own = normalizeText(participantOf(event, item.pid).name).split(' ').filter((w) => w.length > 2);
  const words = new Set(normalizeText(ans.value).split(' '));
  return own.some((w) => words.has(w));
}

export function deriveCards(event) {
  const items = releasedAnswers(event);
  const n = event.participants.length;
  const cards = [];
  const ok = (m) => n >= MODULES[m].minPlayers;
  const consent = new Set(items.filter((x) => event.responses[x.pid].anonymousOk).map((x) => x.pid));
  for (const x of items) {
    for (const module of x.q.eligibleModules) {
      if (!ANSWER_MODULES.includes(module) || module === 'compare' || !ok(module)) continue;
      if (module === 'anonymous' && (!consent.has(x.pid) || consent.size < 2 || revealsName(event, x))) continue;
      cards.push({ cardId: `${module}:${x.pid}/${x.inst}`, kind: 'answer', module, subjectIds: [x.pid], refs: [{ pid: x.pid, inst: x.inst }], key: x.key, category: x.q.category, intensity: x.q.intensity, answerType: x.q.answerType });
    }
  }
  if (ok('compare')) {
    const groups = new Map();
    for (const x of items) if (x.q.eligibleModules.includes('compare')) { if (!groups.has(x.key)) groups.set(x.key, []); groups.get(x.key).push(x); }
    for (const [key, list] of groups) if (list.length >= 2) {
      const { q } = list[0];
      cards.push({ cardId: `compare:${key}`, kind: 'answer', module: 'compare', subjectIds: [], refs: list.map(({ pid, inst }) => ({ pid, inst })), key, category: q.category, intensity: q.intensity, answerType: q.answerType });
    }
  }
  return cards;
}

/**
 * Intensitätsgrenze für gemeinsame Spontankarten. Maßgeblich ist die niedrigste persönliche
 * Grenze; ohne Rückgabe gilt vorsichtshalber höchstens „Persönlich“. Wird nirgends angezeigt.
 */
export function groupLimits(event) {
  let cap = event.config.maxIntensity;
  const excluded = new Set();
  for (const p of event.participants) {
    const comfort = event.responses[p.id]?.comfort;
    cap = Math.min(cap, comfort ? comfort.maxIntensity : 2);
    for (const c of comfort?.excludedCategories || []) excluded.add(c);
  }
  return { cap: Math.max(1, cap), excluded };
}

/** Spontane Fragen, die weder vorbereitet noch schon gespielt wurden. */
export function spontaneousPool(event, catalog, usedGroups = []) {
  const { cap, excluded } = groupLimits(event);
  const taken = new Set(usedGroups);
  for (const a of Object.values(event.assignments)) for (const x of a.questions || []) taken.add(event.questionStore[x.key].semanticGroup);
  for (const [, r] of Object.entries(event.responses)) {
    const a = event.assignments[r.packageId];
    for (const x of a?.replacements || []) if (r.answers[x.instanceId]) taken.add(event.questionStore[x.key].semanticGroup);
  }
  return catalog.filter((q) => q.active && q.context !== 'prepared' && q.intensity <= cap && !excluded.has(q.category) && !taken.has(q.semanticGroup)
    && (q.category === 'gruppe' || (event.config.categoryWeights[q.category] || 0) > 0));
}

/** Eingereichte und am Gerät ergänzte Fragen, ohne Hinweis auf die Urheberschaft. */
export function customPool(event, used = []) {
  const { cap } = groupLimits(event);
  const taken = new Set(used);
  const own = Object.entries(event.responses).filter(([pid]) => participantOf(event, pid)).flatMap(([, r]) => r.customQuestions);
  return [...own, ...event.liveQuestions].filter((c) => c.intensity <= cap && !taken.has(c.id));
}

export const isPreparedCardFresh = (card, session) => {
  const used = new Set(session.usedRefs);
  return !session.usedCards.includes(card.cardId) && !cardRefs(card).some((r) => used.has(r));
};

const LEADS = {
  classic: ['Was hat {person} geantwortet?', '{person} wurde gefragt …', 'Was glaubt ihr: Was hat {person} dazu geschrieben?'],
  estimate: ['Wie hat sich {person} selbst eingeschätzt?'],
  who: ['Wen hat {person} gewählt?'],
};

/** Zerlegt „{person}“ in Segmente, damit Namen als Text und nie als Markup eingesetzt werden. */
export function segments(template, pid) {
  return template.split(/(\{person\})/).filter(Boolean).map((t) => (t === '{person}' ? { person: pid } : { text: t }));
}

/**
 * Darstellungsmodell einer Karte. Solange nicht aufgedeckt ist, enthält es weder Antwort
 * noch Begründung (Ausnahme: anonyme Runde, dort bleibt stattdessen die Person verborgen).
 */
export function cardView(event, card, { revealed = false, hint = false } = {}) {
  if (card.kind === 'talk') {
    return { kind: 'talk', module: card.module, action: card.action || null, title: card.action ? ACTIONS[card.action].name : MODULES[card.module].name, surprise: card.surprise,
      lead: card.lead || '', prompt: card.prompt, instruction: card.instruction || '', options: card.options || null, personIds: card.personIds || [], discussion: '', hintAvailable: false, revealed: true };
  }
  const q = event.questionStore[card.key];
  const pid = card.refs[0]?.pid;
  const view = { kind: 'answer', module: card.module, title: MODULES[card.module].name, surprise: card.surprise, category: q?.category, answerType: q?.answerType, mode: card.mode, guesserIds: card.guesserIds || [], revealed: false, hintAvailable: false };
  if (!q) return { ...view, prompt: 'Diese Karte ist nicht mehr verfügbar.', gone: true };
  if (card.module === 'compare') Object.assign(view, { lead: 'Dieselbe Frage, mehrere Antworten. Wer hat was gesagt?', prompt: q.promptSelf, personIds: card.refs.map((r) => r.pid) });
  else if (card.module === 'anonymous') Object.assign(view, { lead: 'Von wem stammt diese Antwort?', prompt: q.promptSelf, personIds: [] });
  else {
    view.personIds = [pid];
    if (q.promptGameTemplate) Object.assign(view, { lead: '', promptSegments: segments(q.promptGameTemplate, pid), prompt: '' });
    else { const leads = LEADS[card.module] || LEADS.classic; Object.assign(view, { leadSegments: segments(leads[parseInt(checksum(card.cardId), 36) % leads.length], pid), prompt: q.promptSelf }); }
  }
  // Neutrale Hilfen: nur echte Optionen, Bereiche oder mögliche Personen
  const help = hasOptions(q) ? { type: 'options', items: q.options.map((o) => o.label), ordered: false }
    : q.answerType === 'scale' ? { type: 'scale', min: q.min, max: q.max, minLabel: q.minLabel, maxLabel: q.maxLabel }
      : q.answerType === 'number' ? { type: 'range', min: q.min, max: q.max, unit: q.unit }
        : q.answerType === 'person' ? { type: 'persons', ids: event.participants.filter((p) => p.id !== pid || card.module === 'compare').map((p) => p.id) } : null;
  const persons = { type: 'persons', ids: event.participants.filter((p) => event.responses[p.id]).map((p) => p.id) };
  view.hintAvailable = card.module === 'anonymous' || Boolean(help);
  if (hint) view.hint = card.module === 'anonymous' ? persons : help;

  const answerFor = (ref) => {
    const a = event.responses[ref.pid]?.answers[ref.inst];
    if (!a || a.status !== 'answered' || event.responses[ref.pid].packageId === undefined) return { pid: ref.pid, withdrawn: true };
    const names = displayNames(event.participants);
    return { pid: ref.pid, value: a.value, text: describeAnswer(q, a.value, (id) => names[id] || ''), reason: a.reason || '' };
  };
  if (card.module === 'anonymous') {
    const { pid: author, reason, ...rest } = answerFor(card.refs[0]);
    view.answers = [rest];
    view.question = questionShape(q);
    if (revealed) { view.revealed = true; view.authorId = author; view.reason = reason; view.discussion = q.discussionPrompt; }
  } else if (revealed) {
    view.revealed = true;
    view.answers = card.refs.map(answerFor);
    view.question = questionShape(q);
    view.discussion = q.discussionPrompt;
  }
  return view;
}
const questionShape = (q) => ({ answerType: q.answerType, options: q.options, min: q.min, max: q.max, minLabel: q.minLabel, maxLabel: q.maxLabel, unit: q.unit });
