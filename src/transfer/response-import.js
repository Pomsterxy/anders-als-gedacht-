// Importassistent: prüft Rückgaben vollständig, bevor irgendetwas übernommen wird.
// Fehlermeldungen enthalten bewusst niemals Antwortinhalte.
import { clone, digest } from '../core/utils.js';
import { isObject, isText, isValidAnswer, LIMITS } from '../core/schemas.js';
import { participantOf } from '../state/event-store.js';
import { displayNames } from '../core/participants.js';
import { isTextForm, parseTextForm } from './textform.js';
import { answerCodes, decodeAnswers } from './link.js';

const STATUSES = ['answered', 'skipped', 'withdrawn', 'unanswered'];
const fail = (text, participantId = null, details = []) => ({ state: 'error', text, participantId, details });

export function parseResponseText(event, text) {
  if (typeof text !== 'string' || !text.trim()) return { error: fail('Die Datei ist leer.') };
  if (text.length > LIMITS.fileBytes) return { error: fail('Die Datei ist zu groß für eine Antwortdatei.') };
  const [code] = answerCodes(text);
  if (code) { try { return { data: decodeAnswers(code, event), source: 'link' }; } catch (e) { return { error: fail(e.message) }; } }
  if (isTextForm(text)) {
    const r = parseTextForm(event, text);
    return r.errors.length ? { error: fail('Der Textfragebogen enthält Angaben, die nicht eindeutig sind.', r.participantId, r.errors) } : { data: r.response, source: 'text' };
  }
  let data;
  try { data = JSON.parse(text.replace(/^\uFEFF/, '').trim()); } catch {
    return { error: fail(/<html|<!doctype/i.test(text.slice(0, 500)) ? 'Das ist die Fragen-Datei, nicht die Rückgabe. Gebraucht wird die Antwortdatei, die am Ende des Fragebogens entsteht.' : 'Die Datei ist beschädigt oder unvollständig und lässt sich nicht lesen.') };
  }
  return { data, source: 'file' };
}

/** Ordnet und prüft eine Rückgabe gegen Veranstaltung, Person, Paket und Snapshot. */
export function analyzeResponse(event, data, source = 'file') {
  if (!isObject(data) || typeof data.type !== 'string') return fail('Das ist keine Antwortdatei von ANDERS ALS GEDACHT.');
  if (data.type === 'aag.backup') return fail('Das ist eine Sicherung. Importiere sie über „Sicherung importieren“ auf der Startseite.');
  if (data.type === 'aag.participant-backup') return fail('Das ist ein Zwischenstand, noch keine Antwortdatei. Die Person muss den Fragebogen damit fortsetzen und am Ende abgeben.');
  if (data.type !== 'aag.response') return fail('Diese Datei gehört nicht zu den Antwortdateien.');
  if (data.schemaVersion !== 1) return fail('Die Antwortdatei stammt aus einer anderen Programmversion.');
  if (data.eventId !== event.id) return fail('Diese Rückgabe gehört zu einem anderen Spieleabend.');
  const person = participantOf(event, data.participantId);
  if (!person) return fail('Die Person gehört nicht (mehr) zu diesem Spieleabend.');
  const pid = person.id;
  const a = event.assignments[data.packageId];
  if (!a || a.participantId !== pid) return fail('Das Fragenpaket ist unbekannt und lässt sich nicht zuordnen.', pid);
  if (a.superseded) return fail('Die Antworten gehören zu einem älteren Fragenpaket. Seitdem wurden für diese Person neue Fragen erstellt.', pid);
  if (data.assignmentRevision !== a.revision) return fail('Die Version des Fragenpakets stimmt nicht überein.', pid);
  if (!Number.isInteger(data.responseRevision) || data.responseRevision < 1) return fail('Die Fassungsnummer der Rückgabe fehlt.', pid);
  if (!Array.isArray(data.answers) || data.answers.length > a.questions.length + a.replacements.length) return fail('Die Antwortliste ist beschädigt.', pid);

  const known = new Map([...a.questions, ...a.replacements].map((x) => [x.instanceId, event.questionStore[x.key]]));
  let comfort = null;
  if (data.comfort !== undefined && data.comfort !== null) {
    const c = data.comfort;
    if (!isObject(c) || ![1, 2, 3, 4].includes(c.maxIntensity) || !Array.isArray(c.excludedCategories) || c.excludedCategories.length > 200 || c.excludedCategories.some((x) => !isText(x, 80))) return fail('Die persönlichen Einstellungen der Rückgabe sind beschädigt.', pid);
    comfort = { maxIntensity: c.maxIntensity, excludedCategories: [...c.excludedCategories] };
  }
  const answers = {};
  for (const x of data.answers) {
    if (!isObject(x) || !known.has(x.instanceId)) return fail('Mindestens eine Antwort gehört zu keiner Frage dieses Pakets.', pid);
    if (answers[x.instanceId]) return fail('Eine Frage kommt in der Rückgabe doppelt vor.', pid);
    const q = known.get(x.instanceId);
    if (x.questionId !== q.id || x.questionRevision !== q.revision) return fail('Frage und Antwort passen nicht zusammen.', pid);
    if (!STATUSES.includes(x.status)) return fail('Mindestens eine Antwort hat einen unbekannten Status.', pid);
    if (x.status !== 'answered') { answers[x.instanceId] = { status: x.status }; continue; }
    if (!isValidAnswer(q, x.value, a.roster || [])) return fail('Mindestens eine Antwort passt nicht zum Format ihrer Frage.', pid);
    if (comfort && (q.intensity > comfort.maxIntensity || comfort.excludedCategories.includes(q.category))) return fail('Die Rückgabe enthält eine Antwort außerhalb der persönlichen Grenze.', pid);
    if (x.reason !== undefined && (typeof x.reason !== 'string' || x.reason.length > LIMITS.reason)) return fail('Eine Begründung ist ungültig.', pid);
    if (x.releasedForPlay !== true) { answers[x.instanceId] = { status: 'withdrawn' }; continue; }
    answers[x.instanceId] = { status: 'answered', value: clone(x.value), ...(x.reasonReleased === true && x.reason?.trim() ? { reason: x.reason.trim() } : {}) };
  }
  // Jede Hauptfrage muss vorkommen. Fehlt eine, ist die Datei abgeschnitten; eine Rücknahme steht dagegen ausdrücklich als Status darin.
  if (a.questions.some((x) => !answers[x.instanceId])) return fail('Die Rückgabe ist unvollständig. Vermutlich wurde die Datei abgeschnitten.', pid);

  const raw = data.customDiscussionQuestions ?? [];
  if (!Array.isArray(raw) || raw.length > LIMITS.customQuestions || raw.some((c) => !isObject(c) || !isText(c.id, 80) || !isText(c.text, LIMITS.customQuestion) || ![1, 2, 3, 4].includes(c.intensity))) return fail('Die eigenen Fragen in der Rückgabe sind beschädigt.', pid);
  const customQuestions = raw.filter((c) => c.releasedForPlay === true && c.intensity <= event.config.maxIntensity).map((c) => ({ id: c.id, text: c.text.trim(), intensity: c.intensity }));

  const contentDigest = digest({ answers: data.answers, comfort: data.comfort, anonymousOk: data.anonymousOk === true, customDiscussionQuestions: raw });
  if (data.integrity !== undefined && data.integrity !== contentDigest) return fail('Die Prüfsumme stimmt nicht. Die Datei wurde verändert oder beschädigt.', pid);

  const response = {
    packageId: a.packageId, revision: data.responseRevision, digest: contentDigest, exportedAt: isText(data.exportedAt, 40) ? data.exportedAt : null, source,
    answers, comfort, anonymousOk: data.anonymousOk === true, customQuestions,
  };
  const count = Object.values(answers).filter((x) => x.status === 'answered').length;
  const base = { participantId: pid, revision: response.revision, count, custom: customQuestions.length, response, details: [] };
  const old = event.responses[pid];
  if (!old) return { ...base, state: 'new', text: 'Kann übernommen werden.' };
  if (old.digest === contentDigest) return { ...base, state: 'duplicate', text: 'Dieser Stand ist bereits importiert.' };
  if (response.revision > old.revision) return { ...base, state: 'update', text: `Ersetzt Fassung ${old.revision} durch Fassung ${response.revision}.` };
  if (response.revision === old.revision) return { ...base, state: 'conflict', text: `Zwei verschiedene Rückgaben tragen dieselbe Fassung ${old.revision}. Bitte frag nach, welche gilt.` };
  return { ...base, state: 'older', text: `Älter als die vorhandene Fassung ${old.revision}. Wird nicht automatisch übernommen.` };
}

/** Zerlegt eingefügten Text: mehrere kopierte Nachrichten ergeben mehrere Rückgaben. */
export function pastedEntries(text) {
  const codes = answerCodes(text);
  return codes.length ? codes.map((c, i) => ({ name: codes.length > 1 ? `Nachricht ${i + 1}` : 'Eingefügte Nachricht', text: `#a=${c}` })) : [{ name: 'Eingefügter Text', text }];
}

/** Prüft mehrere Dateien gemeinsam. files: [{ name, text } | { name, error }] */
export function analyzeBatch(event, files) {
  const entries = files.map((f) => {
    if (f.error) return { file: f.name, ...fail(f.error) };
    const parsed = parseResponseText(event, f.text);
    return { file: f.name, ...(parsed.error || analyzeResponse(event, parsed.data, parsed.source)) };
  });
  const groups = new Map();
  for (const e of entries) if (e.response && e.state !== 'duplicate') { if (!groups.has(e.participantId)) groups.set(e.participantId, []); groups.get(e.participantId).push(e); }
  for (const list of groups.values()) {
    if (list.length < 2) continue;
    const top = Math.max(...list.map((e) => e.revision));
    const best = list.filter((e) => e.revision === top);
    const same = best.every((e) => e.response.digest === best[0].response.digest);
    for (const e of list) {
      if (e.revision < top) Object.assign(e, { state: 'older', text: `In dieser Auswahl liegt eine neuere Fassung ${top} derselben Person.` });
      else if (!same) Object.assign(e, { state: 'conflict', text: `In dieser Auswahl liegen verschiedene Rückgaben mit derselben Fassung ${top}. Bitte frag nach, welche gilt.` });
      else if (e !== best[0]) Object.assign(e, { state: 'duplicate', text: 'Dieselbe Rückgabe ist mehrfach ausgewählt.' });
    }
  }
  return entries.map((e, i) => ({ ...e, key: i, selected: ['new', 'update'].includes(e.state), overridable: ['conflict', 'older'].includes(e.state) }));
}

/** Übernimmt die ausgewählten, bereits geprüften Einträge in einem Schritt. */
export function commitImport(event, entries, now = new Date()) {
  const next = clone(event);
  const at = now.toISOString();
  const chosen = entries.filter((e) => e.selected && e.response);
  const persons = chosen.map((e) => e.participantId);
  if (new Set(persons).size !== persons.length) throw new Error('Pro Person kann nur eine Rückgabe übernommen werden.');
  const names = displayNames(next.participants);
  for (const e of chosen) {
    const p = participantOf(next, e.participantId);
    if (!p || next.assignments[e.response.packageId]?.participantId !== p.id) throw new Error('Der Spieleabend hat sich seit der Prüfung verändert. Bitte prüfe die Dateien erneut.');
    next.responses[p.id] = { ...clone(e.response), importedAt: at };
    delete next.captureDrafts[p.id];
    p.problem = null;
  }
  for (const e of entries) {
    const p = e.participantId && participantOf(next, e.participantId);
    if (p && e.state === 'error' && !next.responses[p.id]) p.problem = 'Die letzte Datei konnte nicht importiert werden.';
    next.importLog.unshift({ at, participantId: e.participantId || null, name: e.participantId ? names[e.participantId] : 'Nicht zugeordnet', revision: e.revision ?? null, result: chosen.includes(e) ? 'übernommen' : { error: 'abgelehnt', duplicate: 'bereits vorhanden' }[e.state] || 'nicht übernommen' });
  }
  next.importLog = next.importLog.slice(0, 200);
  return next;
}
