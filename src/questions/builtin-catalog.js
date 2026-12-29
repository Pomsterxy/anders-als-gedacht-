// Baut aus dem redaktionellen Kurzformat vollständige, validierbare Fragen-Datensätze.
import alltag from './catalog/alltag.js';
import humor from './catalog/humor.js';
import dilemmata from './catalog/dilemmata.js';
import hypothetisch from './catalog/hypothetisch.js';
import persoenlichkeit from './catalog/persoenlichkeit.js';
import freundschaft from './catalog/freundschaft.js';
import kindheit from './catalog/kindheit.js';
import reisen from './catalog/reisen.js';
import werte from './catalog/werte.js';
import zukunft from './catalog/zukunft.js';
import gefuehle from './catalog/gefuehle.js';
import gruppe from './catalog/gruppe.js';
import sinnlich from './catalog/sinnlich.js';
import bibliothek from './catalog/bibliothek.js';
import { modulesFor } from '../core/schemas.js';

const SOURCES = { alltag, humor, dilemmata, hypothetisch, persoenlichkeit, freundschaft, kindheit, reisen, werte, zukunft, gefuehle, gruppe, sinnlich };

export const CATEGORY_NAMES = {
  alltag: 'Alltag & Vorlieben',
  humor: 'Humor & Marotten',
  dilemmata: 'Würdest du lieber …?',
  hypothetisch: 'Hypothetische Szenarien',
  persoenlichkeit: 'Persönlichkeit & Selbsteinschätzung',
  freundschaft: 'Freundschaft & Beziehungen',
  kindheit: 'Kindheit & Erinnerungen',
  reisen: 'Reisen & Abenteuer',
  werte: 'Werte, Entscheidungen & Meinungen',
  zukunft: 'Zukunft, Träume & Ziele',
  gefuehle: 'Gefühle & tiefgründige Fragen',
  gruppe: 'Gruppendynamik & Diskussionen',
  sinnlich: 'Sinnlich & spicy',
};
/** Themen nur für Erwachsene: Sie kommen nur vor, wenn man sie bewusst wählt. */
export const ADULT = ['sinnlich'];

const LINE = /^([TCMSNRPDXWE])([1-4])(!?)(?::(\d))?\s+(.+)$/;
const OPTION_IDS = 'abcdefghijklmnop';
const upperFirst = (s) => s.charAt(0).toUpperCase() + s.slice(1);

const inner = (s) => upperFirst(s).replace(/„/g, '‚').replace(/“/g, '‘');

/** Schneidet den Teil nach einem Trennzeichen ab: ["Hauptteil", "Anhang" | ""] */
function cut(text, separator) {
  const at = text.lastIndexOf(separator);
  return at < 0 ? [text, ''] : [text.slice(0, at).trim(), text.slice(at + separator.length).trim()];
}

export function parseCatalog(category, source) {
  const questions = [];
  const subcategories = [];
  let sub = null;
  let n = 0;
  for (const raw of source.split('\n')) {
    const line = raw.trim();
    if (!line) continue;
    if (line.startsWith('## ')) {
      const [id, name, tags] = line.slice(3).split(' | ');
      sub = { id, name, tags: tags.split(', ') };
      subcategories.push({ id, name });
      continue;
    }
    const match = LINE.exec(line);
    if (!match || !sub) throw new Error(`Katalogzeile nicht lesbar (${category}): ${line}`);
    const [, code, level, noAnon, max, body] = match;
    n += 1;
    let [rest, group] = cut(body, ' ~');
    let discussion;
    let game;
    let list;
    [rest, discussion] = cut(rest, ' // ');
    [rest, game] = cut(rest, ' >> ');
    [rest, list] = code === 'D' ? ['', rest] : cut(rest, ' = ');
    const items = list ? list.split(' | ').map((s) => s.trim()) : [];
    const id = `q_${category}_${String(n).padStart(4, '0')}`;
    const q = {
      id, revision: 1, category, subcategory: sub.id, intensity: Number(level), tags: [...sub.tags],
      promptSelf: rest, promptGameTemplate: game, answerType: 'text', context: 'prepared',
      allowReason: true, discussionPrompt: discussion,
      semanticGroup: group || id, active: true, origin: 'built_in',
    };
    const options = () => items.map((label, i) => ({ id: OPTION_IDS[i], label: upperFirst(label) }));
    switch (code) {
      case 'T': q.maxLength = q.intensity >= 3 ? 800 : 300; q.multiline = q.intensity >= 2; break;
      case 'C': q.answerType = 'single_choice'; q.options = options(); break;
      case 'M': q.answerType = 'multi_choice'; q.options = options(); q.minSelect = 1; q.maxSelect = Number(max || items.length); break;
      case 'D':
        q.answerType = 'dilemma'; q.options = options(); q.context = 'both';
        q.promptSelf = `Würdest du lieber ${items[0]} oder ${items[1]}?`;
        q.promptGameTemplate = `{person} musste sich entscheiden: „${inner(items[0])}“ oder „${inner(items[1])}“?`;
        break;
      case 'S': q.answerType = 'scale'; q.min = 1; q.max = 10; q.step = 1; [q.minLabel, q.maxLabel] = items; break;
      case 'N': q.answerType = 'number'; q.unit = items[0]; q.min = Number(items[1]); q.max = Number(items[2]); q.integer = true; break;
      case 'R': q.answerType = 'ranking'; q.options = options(); break;
      case 'P': q.answerType = 'person'; break;
      case 'W': q.context = 'spontaneous'; q.answerType = 'none'; q.spontaneousKind = 'who'; q.allowReason = false; break;
      case 'X': q.context = 'spontaneous'; q.answerType = 'none'; q.spontaneousKind = 'open'; q.allowReason = false; break;
      case 'E': q.context = 'spontaneous'; q.answerType = 'dilemma'; q.options = options(); q.allowReason = false; break;
    }
    q.eligibleModules = modulesFor(q).filter((m) => !(noAnon && m === 'anonymous'));
    questions.push(q);
  }
  return { questions, subcategories };
}

const sameName = (a, b) => a.replace('&', 'und').toLowerCase() === b.replace('&', 'und').toLowerCase();

/** Übernimmt die Fragenbibliothek aus der Tabelle. Gleichnamige Unterthemen werden zusammengelegt. */
export function addLibrary(rows, categories) {
  const byId = new Map(categories.map((c) => [c.id, c]));
  return rows.map((r) => {
    const subs = byId.get(r.category).subcategories;
    let sub = subs.find((s) => sameName(s.name, r.sub));
    if (!sub) { sub = { id: r.subId, name: r.sub }; subs.push(sub); }
    const q = {
      id: r.id, revision: 1, category: r.category, subcategory: sub.id, intensity: r.intensity, tags: r.tags,
      promptSelf: r.prompt, promptGameTemplate: r.game || '', answerType: r.type, context: r.spontaneous ? 'spontaneous' : 'prepared',
      allowReason: !r.spontaneous, discussionPrompt: r.talk || '', semanticGroup: r.id, active: r.active !== false, origin: 'built_in',
    };
    if (r.spontaneous) q.spontaneousKind = r.spontaneous;
    if (r.options) q.options = r.options.map((label, i) => ({ id: OPTION_IDS[i], label }));
    if (r.type === 'text') { q.maxLength = q.intensity >= 3 ? 800 : 300; q.multiline = q.intensity >= 2; }
    if (r.type === 'multi_choice') { q.minSelect = 1; q.maxSelect = q.options.length; }
    if (r.type === 'scale') { q.min = 1; q.max = 10; q.step = 1; [q.minLabel, q.maxLabel] = r.labels; }
    if (r.type === 'number') { [q.min, q.max] = r.range; q.unit = r.unit; q.integer = true; }
    q.eligibleModules = modulesFor(q).filter((m) => m !== 'anonymous' || r.anonymous);
    return q;
  });
}

let cache;
/** Liefert { questions, categories } des unveränderlichen Originalbestands. */
export function builtinCatalog() {
  if (!cache) {
    const questions = [];
    const categories = [];
    for (const [id, source] of Object.entries(SOURCES)) {
      const parsed = parseCatalog(id, source);
      questions.push(...parsed.questions);
      categories.push({ id, name: CATEGORY_NAMES[id], subcategories: parsed.subcategories, origin: 'built_in' });
    }
    questions.push(...addLibrary(bibliothek, categories));
    cache = { questions, categories };
  }
  return cache;
}

/* ---------- Frühere Stände ---------- */
// Der kurze Gruppenlink lost aus dem Fragenbestand seines Tages. Kommen Fragen dazu, muss der alte Bestand herstellbar bleiben,
// sonst öffnen sich schon verschickte Links nicht mehr. Je Stand: Thema und die Nummern der später eingefügten Fragen, neuester Stand zuerst.
// tests/fixtures/old-links.json enthält echte Links aller Stände.
const EARLIER = [
  { category: 'sinnlich', added: [[15, 20], [35, 40], [53, 58], [73, 78], [95, 101], [117, 123], [140, 146], [177, 188], [200, 205], [214, 218], [240, 251]] },
];
export function* earlierStocks(questions) {
  let list = questions;
  for (const { category, added } of EARLIER) {
    const prefix = `q_${category}_`; let n = 0;
    list = list.flatMap((q) => {
      if (!q.id.startsWith(prefix)) return [q];
      const at = Number(q.id.slice(prefix.length)); if (added.some(([a, b]) => at >= a && at <= b)) return [];
      n += 1; const id = `${prefix}${String(n).padStart(4, '0')}`;
      return [{ ...q, id, semanticGroup: q.semanticGroup === q.id ? id : q.semanticGroup }];
    });
    yield list;
  }
}
