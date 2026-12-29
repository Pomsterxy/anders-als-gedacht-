// Spiel-Engine: Zustandsautomat, Auswahl, Fairness, Timer. Reine Logik ohne DOM.
import { clone, createRng, randomSeed, uid } from '../core/utils.js';
import { ACTIONS, COMMON_TOPICS, PARTICIPATION, STORY_PROMPTS } from '../core/config.js';
import { ANSWER_MODULES, LIMITS, MODULES } from '../core/schemas.js';
import { cardRefs, customPool, deriveCards, groupLimits, isPreparedCardFresh, spontaneousPool } from './cards.js';

/** Erlaubte Übergänge je Zustand. Alles andere wird ignoriert. */
export const TRANSITIONS = {
  none: ['start'],
  hidden: ['hint', 'reveal', 'skip', 'back', 'pause', 'finish', 'special', 'person', 'resync', 'live'],
  hint: ['hint', 'reveal', 'skip', 'back', 'pause', 'finish', 'special', 'person', 'resync', 'live'],
  revealed: ['next', 'back', 'pause', 'finish', 'special', 'person', 'resync', 'live'],
  spontaneous: ['next', 'skip', 'back', 'pause', 'finish', 'special', 'person', 'resync', 'live'],
  history: ['back', 'forward', 'pause', 'finish'],
  choose: ['choose', 'back', 'pause', 'finish', 'resync', 'live', 'special'],
  limit: ['extend', 'finish', 'back', 'pause', 'resync', 'live'],
  exhausted: ['fill', 'finish', 'back', 'pause', 'resync', 'live', 'next', 'special'],
  paused: ['resume', 'finish', 'resync', 'live'],
  review: ['reopen'],
};
const LOCK_MS = 450;

export function stateOf(event) {
  const s = event.session;
  if (!s) return 'none';
  if (s.status === 'finished') return 'review';
  if (s.status === 'paused') return 'paused';
  if (s.view !== null) return 'history';
  if (s.notice) return s.notice;
  if (s.current?.kind === 'talk') return 'spontaneous';
  if (s.phase === 'revealed') return 'revealed';
  return s.hint ? 'hint' : 'hidden';
}

/* ---------- Zeit ---------- */
export function timerNow(session, now = Date.now()) {
  const t = session.timer;
  const run = Math.max(0, now - t.since);
  return { activeMs: t.activeMs + (t.running ? run : 0), pausedMs: t.pausedMs + (!t.running && session.status === 'paused' ? run : 0) };
}
function switchTimer(s, running, now) {
  const t = timerNow(s, now);
  s.timer = { activeMs: t.activeMs, pausedMs: t.pausedMs, running, since: now, mark: now };
}
/** Regelmäßiger Zeitstempel, damit nach einem Absturz keine Fremdzeit gezählt wird. */
export const heartbeat = (event, now = Date.now()) => ({ ...event, session: { ...event.session, timer: { ...event.session.timer, mark: now } } });
/** Nach Neustart: Zeit seit dem letzten Lebenszeichen zählt als Pause, nicht als Spielzeit. */
export function restoreTimer(event, now = Date.now()) {
  const s = event.session;
  if (!s || !s.timer.running) return event;
  const gap = now - s.timer.mark;
  if (gap < 20000) return event;
  const t = s.timer;
  return { ...event, session: { ...s, timer: { ...t, activeMs: t.activeMs + Math.max(0, t.mark - t.since), pausedMs: t.pausedMs + gap, since: now, mark: now } } };
}

/* ---------- Auswahl ---------- */
export const playedEntries = (s) => s.history.filter((h) => h.result === 'played');
function plays(s) {
  const subject = {};
  const guess = {};
  for (const h of s.history) if (h.result === 'played') {
    const c = h.card;
    for (const r of c.refs || []) subject[r.pid] = (subject[r.pid] || 0) + 1;
    for (const id of c.kind === 'talk' ? c.personIds || [] : c.guesserIds || []) guess[id] = (guess[id] || 0) + 1;
  }
  return { subject, guess };
}
const least = (rng, ids, count) => { const lo = Math.min(...ids.map((i) => count[i] || 0)); return rng.pick(ids.filter((i) => (count[i] || 0) === lo)); };
const presentIds = (event) => event.participants.filter((p) => !p.away).map((p) => p.id);

function assignGuessers(event, s, rng, card) {
  if (['compare', 'anonymous'].includes(card.module)) return { mode: 'group', guesserIds: [] };
  const others = presentIds(event).filter((id) => !card.subjectIds.includes(id));
  let mode = event.gameSettings.participation;
  if (mode === 'mixed') {
    const options = ['all', 'turn', 'group', 'duel'].filter((m) => others.length >= (m === 'duel' ? 2 : 1) && !(others.length === 1 && m !== 'turn'));
    const last = [...s.history].reverse().find((h) => h.card.mode)?.card.mode;
    mode = rng.pick(options.length > 1 ? options.filter((m) => m !== last) : options.length ? options : ['all']);
  }
  if (mode === 'duel' && others.length < 2) mode = 'turn';
  if (!others.length) return { mode: 'all', guesserIds: [] };
  const { guess } = plays(s);
  if (mode === 'turn') return { mode, guesserIds: [least(rng, others, guess)] };
  if (mode === 'duel') { const a = least(rng, others, guess); return { mode, guesserIds: [a, least(rng, others.filter((x) => x !== a), guess)] }; }
  return { mode, guesserIds: [] };
}

function categoryWeight(event, s, category) {
  const base = category === 'gruppe' ? Math.max(5, event.config.categoryWeights.gruppe || 0) : event.config.categoryWeights[category] || 1;
  return base * (s.themeBoost?.left > 0 && s.themeBoost.category === category ? 40 : 1);
}

/** Unverbrauchtes zuerst; geht es aus, kommt das, was am längsten zurückliegt. avoid: Neuestes zuletzt */
const ENOUGH = 8;
function freshFirst(list, avoid, keyOf) {
  if (!Array.isArray(avoid) || !avoid.length) return list;
  const rank = new Map(avoid.map((k, i) => [k, i])); const age = (x) => rank.get(keyOf(x)) ?? -1;
  const fresh = list.filter((x) => age(x) < 0);
  return fresh.length >= ENOUGH ? fresh : [...list].sort((a, b) => age(a) - age(b)).slice(0, ENOUGH);
}
const poolKind = (q) => (q.spontaneousKind === 'who' ? 'who' : q.answerType === 'dilemma' ? 'dilemma' : 'open');
const freshPool = (pool, avoid) => ['who', 'dilemma', 'open'].flatMap((k) => freshFirst(pool.filter((q) => poolKind(q) === k), avoid, (q) => q.semanticGroup));

/** Aktuell verfügbare, noch nicht gezeigte Karten je Rundentyp */
export function availability(event, catalog, session = null) {
  const s = session || { usedRefs: [], usedCards: [], usedGroups: [], usedCustom: [] };
  const prepared = deriveCards(event).filter((c) => isPreparedCardFresh(c, s));
  const pool = freshPool(spontaneousPool(event, catalog, s.usedGroups), s.avoid);
  const custom = customPool(event, s.usedCustom);
  const byModule = Object.fromEntries(Object.keys(MODULES).map((m) => [m, 0]));
  for (const c of prepared) byModule[c.module] += 1;
  const n = event.participants.length;
  byModule.who += n >= MODULES.who.minPlayers ? pool.filter((q) => q.spontaneousKind === 'who').length : 0;
  byModule.spontaneous = pool.filter((q) => q.eligibleModules.includes('spontaneous')).length;
  byModule.custom = custom.length;
  return { byModule, prepared, pool, custom, answers: new Set(prepared.flatMap(cardRefs)).size };
}

export function whyUnavailable(event, module) {
  const n = event.participants.length;
  if (n < MODULES[module].minPlayers) return `Braucht mindestens ${MODULES[module].minPlayers} Personen.`;
  if (module === 'anonymous') return 'Mindestens zwei Personen müssen anonyme Runden erlaubt haben.';
  if (module === 'compare') return 'Dafür müssen mehrere Personen dieselbe Frage beantwortet haben. Bei rein individuellen Fragen ist das nicht möglich.';
  if (module === 'custom') return 'Bisher hat niemand eine eigene Frage eingereicht.';
  return 'Keine passende Karte mehr vorhanden.';
}

const talk = (extra) => ({ kind: 'talk', refs: [], subjectIds: [], ...extra });
function fromQuestion(q) {
  const who = q.spontaneousKind === 'who';
  return talk({ cardId: `talk:${q.id}@${q.revision}`, module: who ? 'who' : 'spontaneous', category: q.category, intensity: q.intensity, answerType: q.answerType, group: q.semanticGroup,
    lead: who ? 'Zeigt auf drei gleichzeitig auf eine Person.' : 'Alle antworten mündlich.', prompt: q.promptSelf, options: q.answerType === 'dilemma' ? q.options.map((o) => o.label) : null });
}
const fromCustom = (c) => talk({ cardId: `custom:${c.id}`, module: 'custom', customId: c.id, category: 'eigene', intensity: c.intensity, answerType: 'none', lead: 'Diese Frage kommt aus eurer Runde.', prompt: c.text });

/* ---------- Aktionskarten ---------- */
function buildAction(id, event, s, rng, av, catalog) {
  const ids = presentIds(event);
  if (ids.length < 2) return null;
  const { guess } = plays(s);
  const open = av.pool.filter((q) => q.spontaneousKind !== 'who');
  const dilemmas = open.filter((q) => q.answerType === 'dilemma');
  const two = () => { const a = least(rng, ids, guess); return [a, least(rng, ids.filter((x) => x !== a), guess)]; };
  const take = (list) => { const q = rng.pick(list); return { cardId: `action:${id}:${q.id}`, category: q.category, intensity: q.intensity, answerType: q.answerType, group: q.semanticGroup, prompt: q.promptSelf, options: q.answerType === 'dilemma' ? q.options.map((o) => o.label) : null }; };
  const make = (extra) => talk({ module: 'action', action: id, category: 'aktion', intensity: 1, answerType: 'none', ...extra });
  switch (id) {
    case 'all_in': return open.length ? make({ ...take(open), instruction: 'Reihum antwortet jede Person in höchstens einem Satz. Passen ist erlaubt.' }) : null;
    case 'role_swap': {
      const last = [...s.history].reverse().find((h) => h.result === 'played' && h.card.subjectIds?.length);
      const a = last?.card.subjectIds[0];
      if (!a || !ids.includes(a) || !open.length) return null;
      const b = least(rng, ids.filter((x) => x !== a), guess);
      return make({ ...take(open), personIds: [a, b], instruction: 'Rollentausch: {0} antwortet so, wie {1} wohl antworten würde. {1} löst auf.' });
    }
    case 'mind_reading': return dilemmas.length ? make({ ...take(dilemmas), personIds: two(), instruction: '{0} und {1} entscheiden still für sich. Dann sagen beide auf drei, was die andere Person gewählt hat.' }) : null;
    case 'opinion_duel': return dilemmas.length ? make({ ...take(dilemmas), personIds: two(), instruction: '{0} verteidigt die erste Möglichkeit, {1} die zweite. Eine Minute, danach tauscht ihr euch frei aus.' }) : null;
    case 'perspective': return dilemmas.length ? make({ ...take(dilemmas), personIds: two(), instruction: 'Was würde {1} wählen? {0} legt sich fest und begründet. Danach verrät {1} die eigene Wahl.' }) : null;
    case 'brave_choice': return dilemmas.length ? make({ ...take(dilemmas), instruction: 'Einigt euch als Gruppe auf eine Seite. Wer überzeugt die anderen?' }) : null;
    case 'tell_more': {
      const list = freshFirst(STORY_PROMPTS.map((t, i) => [t, i]).filter(([, i]) => !s.usedStories.includes(`s${i}`)), s.avoid, ([, i]) => `s${i}`);
      if (!list.length) return null;
      const [text, i] = rng.pick(list);
      return make({ cardId: `action:tell_more:${i}`, story: `s${i}`, prompt: text, personIds: [least(rng, ids, guess)], instruction: 'Wenn du magst, {0}: Erzähl! Sonst übernimmt, wer Lust hat.' });
    }
    case 'common_ground': {
      const list = freshFirst(COMMON_TOPICS.map((t, i) => [t, i]).filter(([, i]) => !s.usedStories.includes(`c${i}`)), s.avoid, ([, i]) => `c${i}`);
      if (!list.length) return null;
      const [text, i] = rng.pick(list);
      return make({ cardId: `action:common_ground:${i}`, story: `c${i}`, prompt: text, instruction: 'Findet drei Beispiele, denen wirklich alle zustimmen.' });
    }
    case 'topic_change': {
      const last = s.history[s.history.length - 1]?.card.category;
      const cats = [...new Set([...av.prepared, ...av.pool].map((c) => c.category))].filter((c) => c !== last && c !== s.themeBoost?.category);
      if (!cats.length) return null;
      const category = rng.pick(cats);
      return make({ cardId: `action:topic_change:${s.serial}`, boost: category, prompt: `Neues Thema: {category}`, instruction: 'Die nächsten drei Karten kommen bevorzugt aus diesem Themengebiet.' });
    }
    case 'surprise': {
      const special = [...av.prepared.filter((c) => ['anonymous', 'compare', 'estimate', 'who'].includes(c.module)), ...av.pool.filter((q) => q.spontaneousKind === 'who' && event.participants.length >= 3).slice(0, 20).map(fromQuestion), ...av.custom.map(fromCustom)]
        .filter((c) => (event.gameSettings.roundWeights[c.module] || 0) > 0);
      if (!special.length) return null;
      const module = rng.pick([...new Set(special.map((c) => c.module))]);
      return { ...rng.pick(special.filter((c) => c.module === module)), surprise: true };
    }
    default: return null;
  }
}

function drawAction(event, s, rng, av, catalog, forced) {
  const last = [...s.history].reverse().find((h) => h.card.action)?.card.action;
  const enabled = forced ? [forced] : rng.shuffle(Object.keys(ACTIONS).filter((a) => event.gameSettings.actions[a]));
  const ordered = forced ? enabled : [...enabled.filter((a) => a !== last), ...enabled.filter((a) => a === last)];
  for (const id of ordered) { const card = buildAction(id, event, s, rng, av, catalog); if (card) return card; }
  return null;
}

/* ---------- Nächste Karte ---------- */
function pickCard(event, s, rng, av, options) {
  const g = event.gameSettings;
  // Gewicht 0 schaltet einen Typ in der Mischung ab. Wer ihn im Menü ausdrücklich wählt, bekommt ihn trotzdem.
  const wanted = (type) => options.onlyTalk || options.module === type || (g.roundWeights[type] || 0) > 0;
  const talkCards = [
    ...(wanted('spontaneous') ? av.pool.filter((q) => q.eligibleModules.includes('spontaneous')) : []).map(fromQuestion),
    ...(event.participants.length >= 3 && (wanted('who')) ? av.pool.filter((q) => q.spontaneousKind === 'who') : []).map(fromQuestion),
    ...av.custom.map(fromCustom),
  ];
  let cards = options.onlyTalk ? talkCards : [...av.prepared.filter((c) => !c.subjectIds.some((id) => event.participants.find((p) => p.id === id)?.away)), ...talkCards];
  if (options.module) cards = cards.filter((c) => c.module === options.module);
  else if (!options.onlyTalk) cards = cards.filter((c) => (g.roundWeights[c.module] || 0) > 0);
  if (!cards.length) return null;
  // Spontankarten sind Auflockerung: ohne verbleibende vorbereitete Karten läuft der Abend nicht heimlich weiter.
  if (!options.onlyTalk && !options.module && !cards.some((c) => c.kind === 'answer')) return null;

  if (options.subject) {
    const mine = cards.filter((c) => c.subjectIds.includes(options.subject));
    if (!mine.length) return null;
    cards = mine;
  }
  if (g.ramp && !options.module) {
    // Sanfter Anstieg: Stufe wächst alle fünf Karten, nie über freigegebene Karten hinaus.
    let cap = event.config.minIntensity + Math.floor(playedEntries(s).length / 5);
    while (!cards.some((c) => c.intensity <= cap)) cap += 1;
    cards = cards.filter((c) => c.intensity <= cap);
  }
  const order = options.subject || options.module ? 'random' : g.order;
  const answerCards = cards.filter((c) => c.subjectIds.length);
  const roster = event.participants.map((p) => p.id);
  const available = new Set(answerCards.flatMap((c) => c.subjectIds));
  const { subject: counts } = plays(s);
  const last = s.history[s.history.length - 1]?.card;
  const pointer = s.pointer;

  // Themenblock gilt für alle Karten, Personenreihenfolge nur für Karten mit einer Hauptperson
  if (order === 'theme_blocks') {
    if (!pointer.category || pointer.left <= 0 || !cards.some((c) => c.category === pointer.category)) {
      const cats = [...new Set(cards.filter((c) => c.kind === 'answer').map((c) => c.category))];
      const fresh = cats.filter((c) => c !== pointer.category);
      pointer.category = rng.weighted((fresh.length ? fresh : cats).map((c) => [c, categoryWeight(event, s, c)]));
      pointer.left = g.blockSize;
    }
    cards = cards.filter((c) => c.category === pointer.category);
  }
  const weights = {};
  for (const c of cards) weights[c.module] = options.onlyTalk || options.module ? 1 : g.roundWeights[c.module] || 0;
  if (order === 'dynamic' && last && Object.keys(weights).length > 1) delete weights[last.module];
  const module = rng.weighted(Object.entries(weights)) || cards[0].module;
  let list = cards.filter((c) => c.module === module);

  if (list[0].subjectIds.length) {
    const has = (id) => list.some((c) => c.subjectIds.includes(id));
    let subject = null;
    if (order === 'round_robin' || order === 'person_blocks') {
      const block = order === 'person_blocks' ? g.blockSize : 1;
      if (order === 'person_blocks' && pointer.subject && pointer.left > 0 && available.has(pointer.subject)) subject = pointer.subject;
      else {
        const from = roster.indexOf(pointer.subject);
        for (let i = 1; i <= roster.length; i++) { const id = roster[(from + i + roster.length) % roster.length]; if (available.has(id)) { subject = id; break; } }
        pointer.left = block;
      }
      pointer.subject = subject;
      pointer.left -= 1;
      // Hat die Person keine Karte dieses Rundentyps, zählt die Reihenfolge mehr als der Typ.
      if (!has(subject)) { const own = answerCards.filter((c) => c.subjectIds.includes(subject) && cards.includes(c)); if (own.length) list = own; }
    } else if (order === 'balanced') {
      const ids = [...available].filter(has);
      subject = least(rng, ids, counts);
    } else if (order === 'dynamic') {
      const ids = [...available].filter(has).filter((id) => !last?.subjectIds?.includes(id));
      if (ids.length) subject = least(rng, ids, counts);
    }
    if (subject && list.some((c) => c.subjectIds.includes(subject))) list = list.filter((c) => c.subjectIds.includes(subject));
  }
  if (order === 'theme_blocks') pointer.left -= 1;
  if (order === 'dynamic' && last) {
    const other = list.filter((c) => c.category !== last.category && c.answerType !== last.answerType);
    const softer = list.filter((c) => c.category !== last.category);
    list = other.length ? other : softer.length ? softer : list;
  }
  const byCat = {};
  for (const c of list) (byCat[c.category] ||= []).push(c);
  const category = rng.weighted(Object.keys(byCat).map((c) => [c, categoryWeight(event, s, c)]));
  return rng.pick(byCat[category] || list);
}

function present(event, s, rng, card, now) {
  const full = card.kind === 'answer' ? { ...card, ...assignGuessers(event, s, rng, card) } : card;
  s.serial += 1;
  Object.assign(s, { current: full, phase: 'hidden', hint: false, view: null, notice: null, lockUntil: now + LOCK_MS, rng: rng.state });
  s.usedCards.push(full.cardId);
  s.usedRefs.push(...cardRefs(full));
  if (full.group) s.usedGroups.push(full.group);
  if (full.customId) s.usedCustom.push(full.customId);
  if (full.story) s.usedStories.push(full.story);
  if (full.boost) s.themeBoost = { category: full.boost, left: 3 };
  else if (s.themeBoost?.left > 0) s.themeBoost.left -= 1;
}

/**
 * Eigene Fragen der Runde kommen verlässlich dran: spätestens nach vier anderen Karten, bei knappem Kartenlimit früher,
 * und auf jeden Fall, bevor der Abend mangels Karten endet. Gewicht 0 schaltet sie ab.
 */
const CUSTOM_EVERY = 4;
const customsOn = (event, av) => av.custom.length > 0 && event.gameSettings.roundWeights.custom > 0;
function customDue(event, s, av) {
  if (!customsOn(event, av)) return false;
  const since = s.history.length - 1 - s.history.map((h) => Boolean(h.card.customId)).lastIndexOf(true);
  const room = s.limits.cards ? Math.floor((s.limits.cards - playedEntries(s).length) / av.custom.length) - 1 : CUSTOM_EVERY;
  return since >= Math.min(CUSTOM_EVERY, room);
}
function pickCustom(event, rng, av) {
  const low = Math.min(...av.custom.map((c) => c.intensity));
  return fromCustom(rng.pick(event.gameSettings.ramp ? av.custom.filter((c) => c.intensity === low) : av.custom));
}

function draw(event, s, catalog, now, options = {}) {
  const rng = createRng(s.rng);
  const g = event.gameSettings;
  const av = availability(event, catalog, s);
  if (options.action) {
    const card = drawAction(event, s, rng, av, catalog, options.action);
    if (card) { s.sinceAction = 0; present(event, s, rng, card, now); return true; }
    return false;
  }
  if (!options.module && !options.subject && !options.onlyTalk && av.prepared.length && g.actionEvery > 0 && s.sinceAction >= g.actionEvery) {
    const card = drawAction(event, s, rng, av, catalog);
    if (card) { s.sinceAction = 0; present(event, s, rng, card, now); return true; }
  }
  if (g.order === 'manual' && !customDue(event, s, av) && !options.subject && !options.module && !options.onlyTalk && !options.auto) {
    if (av.prepared.some((c) => (g.roundWeights[c.module] || 0) > 0)) { Object.assign(s, { current: null, phase: 'hidden', hint: false, notice: 'choose' }); return true; }
  }
  const free = !options.module && !options.subject && !options.onlyTalk;
  const card = (free && customDue(event, s, av) && pickCustom(event, rng, av)) || pickCard(event, s, rng, av, options) || (free && customsOn(event, av) && pickCustom(event, rng, av));
  if (!card) return false;
  s.sinceAction += 1;
  present(event, s, rng, card, now);
  return true;
}

function archive(s, result, now) {
  if (s.current) s.history.push({ card: s.current, result, at: now });
  s.current = null;
}

const activeLimit = (event, s, now) => {
  if (s.limits.cards && playedEntries(s).length + 1 >= s.limits.cards) return 'cards';
  if (s.limits.timeMs && timerNow(s, now).activeMs >= s.limits.timeMs) return 'time';
  return null;
};

/**
 * Einziger Weg, das Spiel zu verändern. Ungültige, veraltete (serial) oder zu schnell
 * wiederholte Aktionen liefern den unveränderten Zustand zurück.
 */
export function act(event, catalog, type, payload = {}, now = Date.now()) {
  const state = stateOf(event);
  if (!TRANSITIONS[state].includes(type)) return event;
  const next = { ...event, session: clone(event.session) };
  const s = next.session;
  if (s && payload.serial !== undefined && payload.serial !== s.serial) return event;
  if (s && ['reveal', 'next', 'skip', 'choose', 'extend', 'fill'].includes(type) && now < s.lockUntil && now >= s.lockUntil - LOCK_MS) return event;
  const advance = (options) => { if (!draw(next, s, catalog, now, options)) { s.current = null; s.notice = 'exhausted'; } };

  switch (type) {
    case 'start': {
      const seed = payload.seed ?? randomSeed();
      const g = event.gameSettings;
      next.session = {
        status: 'active', seed, rng: seed, serial: 0, lockUntil: 0, current: null, phase: 'hidden', hint: false, view: null, notice: null, history: [],
        usedCards: [], usedRefs: [], usedGroups: [], usedCustom: [], usedStories: [], avoid: payload.avoid || [], pointer: { subject: null, category: null, left: 0 }, sinceAction: 0, themeBoost: null,
        timer: { activeMs: 0, pausedMs: 0, running: true, since: now, mark: now }, limits: { cards: g.cardLimit || 0, timeMs: (g.timeLimitMin || 0) * 60000 }, startedAt: now, endedAt: null, messages: [],
      };
      if (!draw(next, next.session, catalog, now)) next.session.notice = 'exhausted';
      return next;
    }
    case 'hint': s.hint = true; return next;
    case 'reveal': s.phase = 'revealed'; s.lockUntil = now + LOCK_MS; return next;
    case 'next': {
      if (state !== 'exhausted') {
        const limit = activeLimit(next, s, now);
        if (limit) { archive(s, 'played', now); s.notice = 'limit'; s.limitReason = limit; s.lockUntil = now + LOCK_MS; return next; }
        archive(s, 'played', now);
      }
      advance();
      return next;
    }
    case 'skip': archive(s, 'skipped', now); advance(); return next;
    case 'choose': {
      s.notice = null;
      if (!draw(next, s, catalog, now, payload.pid ? { subject: payload.pid } : { auto: true })) return event;
      return next;
    }
    case 'person': case 'special': {
      // Erst prüfen, ob es eine passende Karte gibt; sonst bleibt alles, wie es ist.
      const wasShown = s.current && (s.phase === 'revealed' || s.current.kind === 'talk');
      if (s.current) archive(s, wasShown ? 'played' : 'skipped', now);
      const options = type === 'person' ? { subject: payload.pid } : payload.action ? { action: payload.action } : { module: payload.module };
      return draw(next, s, catalog, now, options) ? next : event;
    }
    case 'fill': if (!draw(next, s, catalog, now, { onlyTalk: true })) return event; return next;
    case 'extend':
      if (payload.cards) s.limits.cards = playedEntries(s).length + payload.cards;
      else if (payload.minutes) s.limits.timeMs = timerNow(s, now).activeMs + payload.minutes * 60000;
      else s.limits = { cards: 0, timeMs: 0 };
      if (payload.cards && s.limits.timeMs && timerNow(s, now).activeMs >= s.limits.timeMs) s.limits.timeMs = 0;
      if (payload.minutes && s.limits.cards && playedEntries(s).length >= s.limits.cards) s.limits.cards = 0;
      s.notice = null;
      advance();
      return next;
    case 'back': {
      const from = s.view === null ? s.history.length : s.view;
      for (let i = from - 1; i >= 0; i--) if (s.history[i].result === 'played') { s.view = i; return next; }
      return event;
    }
    case 'forward': {
      for (let i = s.view + 1; i < s.history.length && !payload.toCurrent; i++) if (s.history[i].result === 'played') { s.view = i; return next; }
      s.view = null;
      return next;
    }
    case 'pause': s.status = 'paused'; switchTimer(s, false, now); return next;
    case 'resume': switchTimer(s, true, now); s.status = 'active'; if (s.notice === 'exhausted') { s.notice = null; advance(); } return next;
    case 'finish':
      if (s.current) archive(s, s.phase === 'revealed' || s.current.kind === 'talk' ? 'played' : 'open', now);
      switchTimer(s, false, now);
      Object.assign(s, { status: 'finished', endedAt: now, notice: null, view: null });
      return next;
    case 'reopen':
      s.status = 'active'; s.timer.pausedMs += Math.max(0, now - s.endedAt); s.endedAt = null; s.limits = { cards: 0, timeMs: 0 };
      s.timer = { ...s.timer, running: true, since: now, mark: now };
      advance();
      return next;
    case 'live': {
      const text = String(payload.text || '').trim();
      if (text.length < 5 || text.length > LIMITS.customQuestion) return event;
      const { cap } = groupLimits(event);
      next.liveQuestions = [...event.liveQuestions, { id: uid('cq'), text, intensity: Math.min(payload.intensity || 1, cap) }];
      return next;
    }
    case 'resync': return resync(next, s, catalog, now);
    default: return event;
  }
}

/** Nach Import, Rücknahme oder Entfernen einer Person den laufenden Zustand abgleichen. */
function resync(event, s, catalog, now) {
  const alive = (r) => event.participants.some((p) => p.id === r.pid) && event.responses[r.pid]?.answers[r.inst]?.status === 'answered';
  const exists = (id) => event.participants.some((p) => p.id === id);
  if (s.current?.kind === 'answer' && s.phase !== 'revealed') {
    const refs = s.current.refs.filter(alive);
    if (refs.length < (s.current.module === 'compare' ? 2 : 1)) {
      archive(s, 'discarded', now);
      s.messages.push('discarded');
      if (!draw(event, s, catalog, now)) s.notice = 'exhausted';
    } else { s.current.refs = refs; s.current.guesserIds = s.current.guesserIds.filter(exists); }
  } else if (s.current?.personIds && !s.current.personIds.every(exists)) { archive(s, 'discarded', now); if (!draw(event, s, catalog, now)) s.notice = 'exhausted'; }
  if (s.notice === 'exhausted' && s.status === 'active') { s.notice = null; if (!draw(event, s, catalog, now)) s.notice = 'exhausted'; }
  return event;
}

/** Neutrale Zahlen für den Rückblick: keine Punkte, keine Treffer, keine Personenreihung. */
export function summary(event, now = Date.now()) {
  const s = event.session;
  const played = playedEntries(s);
  const t = timerNow(s, now);
  const modules = {};
  for (const h of played) { const k = h.card.action ? 'action' : h.card.module; modules[k] = (modules[k] || 0) + 1; }
  const talkCount = played.filter((h) => h.card.kind === 'talk').length;
  return {
    cards: played.length, answers: new Set(played.flatMap((h) => cardRefs(h.card))).size, talk: talkCount - (modules.action || 0), actions: modules.action || 0,
    special: played.filter((h) => ['anonymous', 'compare', 'estimate', 'who', 'dilemma'].includes(h.card.module) && h.card.kind === 'answer').length,
    skipped: s.history.filter((h) => h.result === 'skipped').length, players: event.participants.length, prepared: Object.keys(event.responses).length,
    activeMs: t.activeMs, pausedMs: t.pausedMs, modules, categories: [...new Set(played.map((h) => h.card.category))],
  };
}
export { ANSWER_MODULES, PARTICIPATION };
