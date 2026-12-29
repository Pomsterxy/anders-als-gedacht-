// Zentrale Voreinstellungen. Alle Profile sind Vorschläge und im Expertenmodus änderbar.
import { ANSWER_TYPES } from './schemas.js';

const formats = (over = {}) => Object.fromEntries(Object.keys(ANSWER_TYPES).map((t) => [t, over[t] ?? true]));
const weights = (o) => ({ alltag: 0, humor: 0, dilemmata: 0, hypothetisch: 0, persoenlichkeit: 0, freundschaft: 0, kindheit: 0, reisen: 0, werte: 0, zukunft: 0, gefuehle: 0, gruppe: 0, ...o });

export const ACTIONS = {
  all_in: { name: 'Alle sind dran', hint: 'Jede Person beantwortet dieselbe spontane Frage.', min: 2 },
  role_swap: { name: 'Rollentausch', hint: 'Wer gerade im Mittelpunkt stand, schätzt jetzt jemand anderen ein.', min: 2 },
  mind_reading: { name: 'Gedankenlesen', hint: 'Zwei Personen vermuten gegenseitig die Wahl der anderen.', min: 2 },
  opinion_duel: { name: 'Duell der Meinungen', hint: 'Zwei Personen vertreten verschiedene Seiten, ohne Bewertung.', min: 2 },
  tell_more: { name: 'Erzähl mal!', hint: 'Eine freiwillige Geschichte aus dem eigenen Leben.', min: 2 },
  surprise: { name: 'Überraschung', hint: 'Zufällig eine der gerade möglichen Spezialrunden.', min: 2 },
  brave_choice: { name: 'Mut zur Entscheidung', hint: 'Die Gruppe muss sich gemeinsam für eine Seite entscheiden.', min: 2 },
  perspective: { name: 'Perspektivwechsel', hint: 'Was würde die andere Person wählen?', min: 2 },
  common_ground: { name: 'Gemeinsamer Nenner', hint: 'Entdeckt Gemeinsamkeiten zu einem Thema.', min: 2 },
  topic_change: { name: 'Zeit für einen Themenwechsel', hint: 'Die nächsten drei Karten kommen bevorzugt aus einem anderen Themengebiet.', min: 2 },
};

export const PARTICIPATION = {
  mixed: { name: 'Gemischt', hint: 'Die anderen Varianten wechseln sich ab.' },
  all: { name: 'Alle raten', hint: 'Alle außer der betreffenden Person geben einen Tipp ab.' },
  turn: { name: 'Reihum', hint: 'Eine einzelne Person rät.' },
  group: { name: 'Gruppenberatung', hint: 'Ihr einigt euch auf eine gemeinsame Vermutung.' },
  duel: { name: 'Duell', hint: 'Zwei Personen tauschen ihre Vermutungen aus. Es gibt keinen Sieger.', min: 3 },
};

export const ORDERS = {
  balanced: { name: 'Ausgewogen', hint: 'Zufällig, aber alle kommen ungefähr gleich oft vor.' },
  dynamic: { name: 'Dynamische Mischung', hint: 'Vermeidet gleiche Personen, Themen und Rundentypen direkt hintereinander.' },
  random: { name: 'Reiner Zufall', hint: 'Fragen und Personen werden frei gelost.' },
  round_robin: { name: 'Reihum', hint: 'Die Personen kommen der Reihe nach dran.' },
  person_blocks: { name: 'Personenblöcke', hint: 'Mehrere Karten zu einer Person, dann die nächste.' },
  theme_blocks: { name: 'Themenblöcke', hint: 'Mehrere Karten zu einem Thema, dann das nächste.' },
  manual: { name: 'Freie Wahl', hint: 'Ihr bestimmt vor jeder Karte, um wen es geht.' },
};

const roundWeights = (o = {}) => ({ classic: 40, dilemma: 20, estimate: 12, anonymous: 12, compare: 12, who: 8, spontaneous: 8, custom: 8, ...o });
const actionSet = (on) => Object.fromEntries(Object.keys(ACTIONS).map((a) => [a, on === true || on.includes(a)]));

const game = (o = {}) => ({
  participation: 'mixed', order: 'balanced', blockSize: 3, roundWeights: roundWeights(o.rounds),
  actions: actionSet(o.actions ?? true), actionEvery: o.actionEvery ?? 6, ramp: o.ramp ?? false,
  timeLimitMin: 0, cardLimit: 0,
});

export const PROFILES = {
  party: {
    name: 'Partyabend', claim: 'Laut, albern, schnell', icon: 'spark',
    description: 'Viel Humor, viele Zwickmühlen und regelmäßige Spontanrunden.',
    prep: { count: 12, distribution: 'mixed', sharedPct: 40, minIntensity: 1, maxIntensity: 2, formats: formats(), categoryWeights: weights({ humor: 30, dilemmata: 30, hypothetisch: 15, alltag: 10, kindheit: 5, reisen: 5, gruppe: 5 }) },
    game: game({ rounds: { classic: 30, dilemma: 28, who: 14, spontaneous: 16 }, actionEvery: 4 }),
  },
  friends: {
    name: 'Beste Freunde', claim: 'Vertraut und ehrlich', icon: 'group',
    description: 'Erinnerungen, Freundschaft und ein paar Fragen, die ihr euch noch nie gestellt habt.',
    prep: { count: 15, distribution: 'mixed', sharedPct: 35, minIntensity: 1, maxIntensity: 3, formats: formats(), categoryWeights: weights({ freundschaft: 25, kindheit: 15, persoenlichkeit: 15, humor: 12, dilemmata: 10, zukunft: 8, reisen: 7, gefuehle: 5, gruppe: 3 }) },
    game: game({ actionEvery: 7 }),
  },
  cozy: {
    name: 'Gemütliche Runde', claim: 'Entspannt und unverfänglich', icon: 'cup',
    description: 'Vorlieben, Alltag und Erinnerungen. Gut geeignet, wenn sich noch nicht alle kennen.',
    prep: { count: 12, distribution: 'mixed', sharedPct: 40, minIntensity: 1, maxIntensity: 2, formats: formats(), categoryWeights: weights({ alltag: 28, reisen: 16, kindheit: 15, humor: 12, dilemmata: 12, hypothetisch: 10, zukunft: 7 }) },
    game: game({ rounds: { classic: 46, spontaneous: 6 }, actionEvery: 9 }),
  },
  deep: {
    name: 'Deep Talk', claim: 'Ruhig und persönlich', icon: 'moon',
    description: 'Werte, Wünsche und Gefühle. Sehr persönliche Fragen (Stufe 4) bleiben ausgeschaltet, bis du sie bewusst freigibst.',
    prep: { count: 12, distribution: 'mixed', sharedPct: 30, minIntensity: 1, maxIntensity: 3, formats: formats(), categoryWeights: weights({ gefuehle: 25, werte: 22, persoenlichkeit: 15, zukunft: 14, freundschaft: 14, kindheit: 10 }) },
    game: game({ rounds: { classic: 55, dilemma: 10, who: 3, spontaneous: 4 }, actions: ['tell_more', 'common_ground'], actionEvery: 12, ramp: true }),
  },
  sensual: {
    name: 'Sinnlicher Abend', claim: 'Heiß und prickelnd, ab 18', icon: 'flame',
    description: 'Vom Flirt bis zu heißen Fantasien, für zwei oder eine vertraute Runde. Es wird langsam intimer, und jede Person setzt ihre eigene Grenze.',
    prep: { count: 12, distribution: 'mixed', sharedPct: 40, minIntensity: 1, maxIntensity: 4, formats: formats(), categoryWeights: { sinnlich: 100 } },
    game: game({ rounds: { classic: 45, dilemma: 22 }, actions: ['all_in', 'mind_reading', 'surprise', 'perspective'], actionEvery: 7, ramp: true }),
  },
  custom: {
    name: 'Eigene Mischung', claim: 'Du stellst alles selbst ein', icon: 'sliders',
    description: 'Startet mit allen Themen zu gleichen Teilen und öffnet direkt die Experteneinstellungen.',
    prep: { count: 12, distribution: 'mixed', sharedPct: 35, minIntensity: 1, maxIntensity: 2, formats: formats(), categoryWeights: weights({ alltag: 10, humor: 10, dilemmata: 10, hypothetisch: 10, persoenlichkeit: 10, freundschaft: 10, kindheit: 10, reisen: 10, werte: 10, zukunft: 10, gefuehle: 10, gruppe: 5 }) },
    game: game(),
  },
};

/** Erzählanlässe für „Erzähl mal!“ und Themen für „Gemeinsamer Nenner“ */
export const STORY_PROMPTS = [
  'Erzähl von einem Tag, der völlig anders endete, als er begann.', 'Erzähl von einem Fundstück und wie du dazu gekommen bist.',
  'Erzähl von einer Begegnung mit einer fremden Person, an die du noch manchmal denkst.', 'Erzähl von einem Fehlkauf mit Folgen.',
  'Erzähl, wie du jemanden aus dieser Runde kennengelernt hast.', 'Erzähl von einem Moment, in dem alles gleichzeitig schiefging.',
  'Erzähl von etwas, das du nur einmal gemacht hast und nie wieder tun wirst.', 'Erzähl von einem Essen, das du nie vergessen wirst, egal ob gut oder schlecht.',
  'Erzähl von einem Ort, den es so nicht mehr gibt.', 'Erzähl von einem Zufall, der dir fast keiner glaubt.',
  'Erzähl von einem Geschenk, das genau richtig war.', 'Erzähl von einer Sache, die du als Kind ganz sicher wusstest.',
  'Erzähl von einer Reise, bei der nichts nach Plan lief.', 'Erzähl von deinem ersten eigenen Geld und wofür es draufging.', 'Erzähl von einem Missverständnis, über das du heute lachst.',
  'Erzähl von einem Abend, der eigentlich nur kurz werden sollte.', 'Erzähl von einer Wette, die du bereut oder gefeiert hast.', 'Erzähl von einem Tier, das dir in Erinnerung geblieben ist.',
  'Erzähl von einem Umzug und dem, was dabei verloren ging.', 'Erzähl von einem Lehrer oder einer Lehrerin, an die du noch denkst.', 'Erzähl von einem Gespräch mitten in der Nacht.',
  'Erzähl von einer Frisur oder einem Kleidungsstück mit Geschichte.', 'Erzähl von einem Moment, in dem du unerwartet Hilfe bekommen hast.', 'Erzähl von einem Nachbarn, den du nie vergisst.',
  'Erzähl von etwas, das du selbst repariert oder endgültig kaputt gemacht hast.', 'Erzähl von einem Konzert, Fest oder Spiel, bei dem du dabei warst.', 'Erzähl von deinem größten Glück im Unglück.',
  'Erzähl von einem Ort, an dem du dich einmal richtig verlaufen hast.', 'Erzähl von einem ersten Tag, der gründlich danebenging.', 'Erzähl von einer Entscheidung, die du aus dem Bauch getroffen hast.',
];
export const COMMON_TOPICS = [
  'Essen, das ihr alle mögt', 'Orte, an denen ihr alle schon einmal wart', 'Dinge, die ihr alle verlegt', 'Serien oder Filme, die alle kennen',
  'Ängste, über die man lachen kann', 'Dinge, die ihr alle als Kind getan habt', 'Geräusche, die euch alle nerven', 'Pläne, die ihr alle vor euch herschiebt',
  'Lieder, bei denen alle mitsingen können', 'Gewohnheiten am Morgen', 'Dinge, für die ihr alle dankbar seid', 'Fähigkeiten, die euch allen fehlen',
  'Dinge, die ihr alle zu spät erledigt', 'Snacks, bei denen niemand Nein sagt', 'Sätze, die eure Eltern immer gesagt haben', 'Dinge, die ihr nie wegwerfen könnt', 'Reiseziele, die euch alle reizen',
  'Gerüche, die ihr alle liebt', 'Dinge, die ihr alle heimlich googelt', 'Aufgaben im Haushalt, die alle hassen', 'Wetter, bei dem ihr alle gute Laune habt', 'Berufe, die für euch alle nichts wären',
  'Spiele, die ihr alle kennt', 'Dinge, die früher besser waren', 'Dinge, die heute besser sind', 'Momente, in denen ihr alle das Handy weglegt', 'Ausreden, die ihr alle schon benutzt habt',
  'Kleine Dinge, die euch den Tag retten', 'Superkräfte, die ihr alle nehmen würdet', 'Tiere, die ihr alle mögt',
];

export const PALETTE = ['#FFC857', '#7FD1C7', '#F08FB3', '#9DB8FF', '#C3E07A', '#FFA37A', '#C7A6FF', '#7ED0F2', '#F2A6D8', '#E3D26F', '#8FE0A3', '#FF9C9C'];
export const initialSettings = () => ({ sound: true, motion: 'auto', textScale: 1 });
