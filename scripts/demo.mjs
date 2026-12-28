// Erzeugt synthetische Demo-Dateien. Alle Personen und Antworten sind erfunden.
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { addParticipant, createEvent, createPackages, editPackage, newInstance, packageFor } from '../src/state/event-store.js';
import { effectiveCatalog, effectiveCategories, emptyLibrary, exportPack } from '../src/state/library-store.js';
import { addCustomQuestion, buildResponse, createDraft, setAnswer } from '../src/participant/draft.js';
import { analyzeBatch, commitImport } from '../src/transfer/response-import.js';
import { participantHtml } from '../src/participant/template.js';
import { createBackup } from '../src/transfer/backup.js';
import { renderTextForm } from '../src/transfer/textform.js';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const out = join(root, 'demo');
mkdirSync(out, { recursive: true });
const catalog = effectiveCatalog(emptyLibrary());
const names = Object.fromEntries(effectiveCategories(emptyLibrary()).map((c) => [c.id, c.name]));
writeFileSync(join(root, 'dist/AAG_Fragenpaket_Original.json'), JSON.stringify({ ...exportPack(emptyLibrary(), catalog, 'Originalbestand'), exportedAt: '2026-01-01T00:00:00.000Z' }, null, 1));

const PEOPLE = ['Mira', 'Tobi', 'Leyla', 'Jonas'];
// Je Frage: vier Antworten in der Reihenfolge der Personen. Zahl bei Auswahlfragen = Position der Option.
const ANSWERS = {
  q_alltag_0001: ['Käsespätzle mit sehr vielen Röstzwiebeln', 'Alles, was jemand anderes gekocht hat', 'Die Linsensuppe meiner Oma', 'Kalte Pizza am Morgen danach'],
  q_humor_0013: [['Mit dem Drucker. Freundlich, sonst merkt er es.', 'Er hört auf nette Worte.'], 'Mit meinem Fahrrad, vor allem bergauf', 'Mit jeder einzelnen Zimmerpflanze', 'Mit dem Navi, meistens beleidigt'],
  q_humor_0047: ['Vor dem ersten Kaffee nicht ansprechen', 'Kann Spuren von Besserwisserei enthalten', 'Neigt zu spontanen Umwegen', 'Bitte trocken und kühl lagern'],
  q_humor_0063: ['Den Backofen von innen putzen', ['Alles in einen Schrank stopfen', 'Der Schrank darf dann nicht geöffnet werden.'], 'Die guten Gläser abstauben', 'Staubsaugen'],
  q_hypothetisch_0011: ['Einen Regenschirm', 'Eine Rolle Klebeband', 'Ein Foto', 'Einen Laubbläser, ohne Erklärung'],
  q_alltag_0052: [9, 3, 6, 5], q_alltag_0043: [12, 1, 34, 0], q_alltag_0015: [4, 3, 1, 3], q_alltag_0072: [3, 2, 1, 2],
  q_dilemmata_0004: [1, 2, 1, 1], q_alltag_0105: [[3, 1, 2, 4], [2, 1, 4, 3], [1, 3, 2, 4], [2, 4, 1, 3]], q_gruppe_0091: [2, 0, 3, 0],
};
const questions = Object.keys(ANSWERS).map((id) => catalog.find((q) => q.id === id));

let event = createEvent({ name: 'Demo-Abend', profile: 'friends' });
event.config.count = questions.length;
for (const p of PEOPLE) event = addParticipant(event, p);
event = createPackages(event, catalog).event;
for (const p of event.participants) event = editPackage(event, p.id, (l) => ({ questions: questions.map((q) => ({ ...newInstance(q), shared: true })), replacements: l.replacements }));

const respond = (i) => {
  const pkg = packageFor(event, event.participants[i].id, names);
  let d = createDraft(pkg);
  for (const { instanceId, q } of pkg.questions) {
    const raw = ANSWERS[q.id][i]; const opt = (n) => q.options[n - 1].id;
    let value = raw; let reason = '';
    if (q.answerType === 'text' && Array.isArray(raw)) [value, reason] = raw;
    if (['single_choice', 'dilemma'].includes(q.answerType)) value = opt(raw);
    if (q.answerType === 'ranking') value = raw.map(opt);
    if (q.answerType === 'person') value = event.participants[raw].id;
    d = setAnswer(d, instanceId, { status: 'answered', value, reason });
  }
  d.anonymousOk = i !== 3;
  if (i === 1) d = addCustomQuestion(d, 'Welche Geschichte aus unserer Runde wird bei jedem Erzählen größer?', 1, true);
  return JSON.stringify(buildResponse(pkg, d).response, null, 2);
};
const last = PEOPLE.length - 1;
event = { ...event, participants: event.participants.map((p) => ({ ...p, fileCreatedAt: new Date().toISOString(), sentAt: new Date().toISOString() })) };
event = commitImport(event, analyzeBatch(event, PEOPLE.slice(0, last).map((n, i) => ({ name: `AAG_Demo-Abend_${n}_Antworten_r1.json`, text: respond(i) }))));
const pkg = packageFor(event, event.participants[last].id, names);
const template = readFileSync(join(root, 'tests/output/participant-template.html'), 'utf8');
writeFileSync(join(out, '1_Demo-Abend_Sicherung.json'), JSON.stringify(createBackup({ event })));
writeFileSync(join(out, '2_Demo-Einladung_Jonas.html'), participantHtml(template, pkg));
writeFileSync(join(out, '3_Demo-Antwort_Jonas.json'), respond(last));
writeFileSync(join(out, '4_Demo-Textfragebogen_Jonas.txt'), renderTextForm(pkg));
if (Object.keys(event.responses).length !== last) throw new Error('Demo-Import unvollständig');
console.log(`Demo: ${questions.length} Fragen, ${last} Rückgaben im Abend, 1 zum Selbstimportieren`);
