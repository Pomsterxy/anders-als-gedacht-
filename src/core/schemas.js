// Datenverträge: Konstanten, Fragenschema und typisierte Antwortprüfung.

export const SCHEMA_VERSION = 1;
export const LIMITS = {
  fileBytes: 2 * 1024 * 1024, backupBytes: 12 * 1024 * 1024, name: 40, eventName: 60, prompt: 400, option: 160, reason: 600,
  text: 2000, customQuestion: 300, customQuestions: 20, options: 12, questionsPerPackage: 200, participants: 500, libraryQuestions: 5000,
};

export const INTENSITIES = {
  1: { name: 'Locker', hint: 'Vorlieben, Alltag und harmloser Unsinn' },
  2: { name: 'Persönlich', hint: 'Eigenarten, Wünsche und Erfahrungen' },
  3: { name: 'Tiefgründig', hint: 'Werte, Gefühle und prägende Entscheidungen' },
  4: { name: 'Mutig & intim', hint: 'Anspruchsvolle Reflexion, immer freiwillig' },
};

export const ANSWER_TYPES = {
  text: 'Freitext', single_choice: 'Einfachauswahl', multi_choice: 'Mehrfachauswahl', dilemma: 'Entweder-oder',
  scale: 'Skala', number: 'Zahl', ranking: 'Rangfolge', person: 'Personenwahl',
};
export const ALL_TYPES = { ...ANSWER_TYPES, none: 'Mündliche Runde' };

export const CONTEXTS = { prepared: 'Vorbereitet', spontaneous: 'Spontan', both: 'Vorbereitet und spontan' };

/** Rundentypen. minPlayers bezieht sich auf alle Mitspielenden, nicht nur auf vorbereitete. */
export const MODULES = {
  classic: { name: 'Was hat … geantwortet?', short: 'Klassisch', icon: 'question', minPlayers: 2, hint: 'Ihr ratet, was eine Person geantwortet hat.' },
  dilemma: { name: 'Zwickmühle', short: 'Dilemma', icon: 'split', minPlayers: 2, hint: 'Welche der zwei Möglichkeiten wurde gewählt?' },
  estimate: { name: 'Selbsteinschätzung', short: 'Einschätzung', icon: 'scale', minPlayers: 2, hint: 'Ihr schätzt eine Person ein und vergleicht mit ihrer eigenen Zahl.' },
  anonymous: { name: 'Wer war das?', short: 'Anonym', icon: 'mask', minPlayers: 3, hint: 'Eine Antwort ohne Namen. Von wem stammt sie?' },
  compare: { name: 'Gruppenvergleich', short: 'Vergleich', icon: 'group', minPlayers: 3, hint: 'Mehrere haben dieselbe Frage beantwortet.' },
  who: { name: 'Wer würde eher …?', short: 'Wer eher', icon: 'point', minPlayers: 3, hint: 'Ihr entscheidet, zu wem die Situation passt.' },
  spontaneous: { name: 'Spontanrunde', short: 'Spontan', icon: 'bolt', minPlayers: 2, hint: 'Alle antworten mündlich, ganz ohne Vorbereitung.' },
  custom: { name: 'Frage aus eurer Runde', short: 'Eigene Frage', icon: 'pen', minPlayers: 2, hint: 'Eine Frage, die jemand von euch beigesteuert hat.' },
};
/** Module, die eine vorbereitete Einzelantwort auflösen */
export const ANSWER_MODULES = ['classic', 'dilemma', 'estimate', 'anonymous', 'compare', 'who'];

export function modulesFor(q) {
  if (q.context === 'spontaneous') return [q.spontaneousKind === 'who' ? 'who' : 'spontaneous'];
  const byType = {
    text: ['classic', 'anonymous'],
    single_choice: ['classic', 'anonymous', 'compare'],
    multi_choice: ['classic', 'anonymous'],
    dilemma: ['dilemma', 'anonymous', 'compare'],
    scale: ['estimate', 'classic', 'compare'],
    number: ['classic', 'compare'],
    ranking: ['classic', 'compare'],
    person: ['who', 'compare'],
  }[q.answerType] || [];
  return q.context === 'both' ? [...byType, 'spontaneous'] : byType;
}

export const isObject = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
export const isText = (v, max, min = 1) => typeof v === 'string' && v.trim().length >= min && v.length <= max;
export const isId = (v) => typeof v === 'string' && /^[A-Za-z0-9äöüß_.:-]{1,80}$/.test(v);

const HAS_OPTIONS = ['single_choice', 'multi_choice', 'dilemma', 'ranking'];
export const hasOptions = (q) => HAS_OPTIONS.includes(q.answerType);

/** Prüft einen Fragen-Datensatz. Rückgabe: Liste verständlicher Fehlertexte (leer = gültig). */
export function validateQuestion(q) {
  const e = [];
  if (!isObject(q)) return ['Der Datensatz ist kein Objekt.'];
  if (!isId(q.id)) e.push('Die Frage-ID fehlt oder ist ungültig.');
  if (!Number.isInteger(q.revision) || q.revision < 1) e.push('Die Versionsnummer ist ungültig.');
  if (!isId(q.category)) e.push('Die Kategorie fehlt.');
  if (!isId(q.subcategory)) e.push('Die Unterkategorie fehlt.');
  if (![1, 2, 3, 4].includes(q.intensity)) e.push('Die Intensität muss zwischen 1 und 4 liegen.');
  if (!isText(q.promptSelf, LIMITS.prompt, 5)) e.push('Der Fragetext braucht 5 bis 400 Zeichen.');
  if (typeof q.promptGameTemplate !== 'string' || q.promptGameTemplate.length > LIMITS.prompt * 2) e.push('Die Spielformulierung ist ungültig.');
  else if (q.promptGameTemplate && !q.promptGameTemplate.includes('{person}')) e.push('Die Spielformulierung muss {person} enthalten.');
  if (typeof q.discussionPrompt !== 'string' || q.discussionPrompt.length > LIMITS.prompt) e.push('Der Gesprächsimpuls ist zu lang.');
  if (!(q.answerType in ALL_TYPES)) { e.push('Das Antwortformat ist unbekannt.'); return e; }
  if (!(q.context in CONTEXTS)) e.push('Der Einsatzbereich ist unbekannt.');
  if (q.answerType === 'none' && q.context !== 'spontaneous') e.push('Mündliche Runden können nicht vorbereitet werden.');
  if (!Array.isArray(q.tags) || q.tags.length > 20 || q.tags.some((t) => !isText(t, 40))) e.push('Die Schlagwörter sind ungültig.');
  if (!isText(q.semanticGroup, 120)) e.push('Die Themengruppe fehlt.');
  if (typeof q.active !== 'boolean') e.push('Der Aktivstatus fehlt.');
  if (!Array.isArray(q.eligibleModules) || !q.eligibleModules.length || q.eligibleModules.some((m) => !modulesFor(q).includes(m))) e.push('Die Rundentypen passen nicht zum Antwortformat.');
  if (hasOptions(q)) {
    const o = q.options;
    const min = q.answerType === 'dilemma' ? 2 : 2;
    const max = q.answerType === 'dilemma' ? 2 : LIMITS.options;
    if (!Array.isArray(o) || o.length < min || o.length > max) e.push(q.answerType === 'dilemma' ? 'Entweder-oder braucht genau zwei Möglichkeiten.' : `Es werden 2 bis ${LIMITS.options} Antwortmöglichkeiten benötigt.`);
    else {
      if (o.some((x) => !isObject(x) || !isId(x.id) || !isText(x.label, LIMITS.option))) e.push('Mindestens eine Antwortmöglichkeit ist leer oder zu lang.');
      else {
        if (new Set(o.map((x) => x.id)).size !== o.length) e.push('Antwortmöglichkeiten haben doppelte IDs.');
        if (new Set(o.map((x) => x.label.trim().toLowerCase())).size !== o.length) e.push('Antwortmöglichkeiten sind doppelt.');
      }
    }
  }
  if (q.answerType === 'multi_choice' && Array.isArray(q.options)
    && !(Number.isInteger(q.minSelect) && Number.isInteger(q.maxSelect) && q.minSelect >= 1 && q.maxSelect >= q.minSelect && q.maxSelect <= q.options.length)) e.push('Die erlaubte Anzahl der Auswahl ist ungültig.');
  if (q.answerType === 'scale') {
    if (!(Number.isInteger(q.min) && Number.isInteger(q.max) && q.max > q.min && q.max - q.min <= 20 && q.step === 1)) e.push('Die Skala braucht ganze Zahlen und höchstens 21 Stufen.');
    if (!isText(q.minLabel, 80) || !isText(q.maxLabel, 80)) e.push('Beide Enden der Skala brauchen eine Beschriftung.');
  }
  if (q.answerType === 'number') {
    if (!isText(q.unit, 30)) e.push('Die Einheit fehlt.');
    if (!(Number.isFinite(q.min) && Number.isFinite(q.max) && q.max > q.min)) e.push('Der Zahlenbereich ist ungültig.');
  }
  if (q.answerType === 'text' && !(Number.isInteger(q.maxLength) && q.maxLength >= 10 && q.maxLength <= LIMITS.text)) e.push('Die Zeichenbegrenzung ist ungültig.');
  return e;
}

/** Prüft einen Antwortwert gegen den unveränderlichen Fragen-Snapshot. rosterIds nur bei Personenwahl. */
export function isValidAnswer(q, value, rosterIds = []) {
  const ids = (q.options || []).map((o) => o.id);
  switch (q.answerType) {
    case 'text': return isText(value, q.maxLength);
    case 'single_choice': case 'dilemma': return ids.includes(value);
    case 'multi_choice': return Array.isArray(value) && value.length >= q.minSelect && value.length <= q.maxSelect
      && new Set(value).size === value.length && value.every((v) => ids.includes(v));
    case 'scale': return Number.isInteger(value) && value >= q.min && value <= q.max;
    case 'number': return typeof value === 'number' && Number.isFinite(value) && value >= q.min && value <= q.max && (!q.integer || Number.isInteger(value));
    case 'ranking': return Array.isArray(value) && value.length === ids.length && new Set(value).size === ids.length && value.every((v) => ids.includes(v));
    case 'person': return typeof value === 'string' && rosterIds.includes(value);
    default: return false;
  }
}

/** Lesbare Fassung einer Antwort. Nur nach bewusster Aufdeckung verwenden. */
export function describeAnswer(q, value, nameOf = () => '') {
  const label = (id) => q.options.find((o) => o.id === id)?.label ?? '';
  switch (q.answerType) {
    case 'single_choice': case 'dilemma': return label(value);
    case 'multi_choice': return value.map(label).join(', ');
    case 'ranking': return value.map((id, i) => `${i + 1}. ${label(id)}`).join(', ');
    case 'scale': return `${value} von ${q.max}`;
    case 'number': return `${value.toLocaleString('de-DE')} ${unitFor(value, q.unit)}`;
    case 'person': return nameOf(value);
    default: return String(value);
  }
}

// „1 Minute“ statt „1 Minuten“. Unbekannte, selbst angelegte Einheiten bleiben, wie sie sind.
const SINGULAR = { Stunden: 'Stunde', Pflanzen: 'Pflanze', Bücher: 'Buch', Tage: 'Tag', Tabs: 'Tab', Minuten: 'Minute', Gläser: 'Glas', Jahre: 'Jahr', Abende: 'Abend', Menschen: 'Mensch', Länder: 'Land', Umzüge: 'Umzug', Wochen: 'Woche', Monate: 'Monat', Personen: 'Person', Filme: 'Film', Tassen: 'Tasse', Fotos: 'Foto', Hobbys: 'Hobby', Orte: 'Ort', Listen: 'Liste' };
export const unitFor = (value, unit) => (value === 1 && Object.hasOwn(SINGULAR, unit) ? SINGULAR[unit] : unit);
