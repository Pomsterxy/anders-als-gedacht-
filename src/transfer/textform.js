// Textfragebogen als Ausweichweg: eindeutige Marken, Escaping per Backslash, strenger Parser.
import { ALL_TYPES, hasOptions, INTENSITIES, LIMITS } from '../core/schemas.js';
import { formatDate, digest } from '../core/utils.js';

const HEAD = '[[AAG-TEXTFRAGEBOGEN 1]]';
export const isTextForm = (t) => /\[\[\s*AAG-TEXTFRAGEBOGEN\s+\d+\s*\]\]/.test(t);
export const escapeLine = (s) => s.split('\n').map((l) => (/^\s*(\\|\[\[|Antwort:|Begründung:)/.test(l) ? `\\${l}` : l)).join('\n');
const unescapeLine = (s) => s.split('\n').map((l) => l.replace(/^(\s*)\\/, '$1')).join('\n');

function choices(q, roster) {
  if (q.answerType === 'person') return roster.map((r) => ({ id: r.id, label: r.name }));
  return hasOptions(q) ? q.options : [];
}
function instruction(q) {
  return {
    text: `Freitext, höchstens ${q.maxLength} Zeichen`, single_choice: 'Eine Nummer eintragen', dilemma: '1 oder 2 eintragen',
    multi_choice: `${q.minSelect} bis ${q.maxSelect} Nummern eintragen, mit Komma getrennt`, scale: `Zahl von ${q.min} (${q.minLabel}) bis ${q.max} (${q.maxLabel})`,
    number: `Zahl von ${q.min} bis ${q.max}, Einheit: ${q.unit}`, ranking: 'Alle Nummern in deiner Reihenfolge, mit Komma getrennt', person: 'Eine Nummer eintragen',
  }[q.answerType];
}

/** values: optional { [instanceId]: { status, text, reason } } mit bereits formatierten Eingaben */
export function renderTextForm(pkg, values = {}, extra = {}) {
  const out = [
    'ANDERS ALS GEDACHT – Wie gut kennst du deine Freunde wirklich?',
    `Textfragebogen für ${pkg.participantName} · ${pkg.eventName}`, '',
    'So geht es:', '• Schreibe deine Antwort hinter „Antwort:“. Eine Begründung ist freiwillig.',
    '• Überspringen: Feld leer lassen oder nur - eintragen. Frühere Antwort zurücknehmen: ZURÜCKGEZOGEN eintragen.',
    '• Zeilen mit doppelten eckigen Klammern bitte nicht verändern.',
    '• Beginnt eine eigene Zeile mit [[, „Antwort:“, „Begründung:“ oder \\, setze einen \\ davor.',
    '• Schickst du später eine geänderte Fassung, erhöhe die Zahl bei FASSUNG um 1.',
    '• Ersatzfragen und persönliche Themensperren gibt es nur in der HTML-Datei. Hier lässt du Fragen einfach aus.',
    '• Der Text ist nicht verschlüsselt. Behandle ihn vertraulich.', '',
    ...(pkg.deadline ? [`Bitte zurück bis ${formatDate(pkg.deadline)}.`, ''] : []),
    HEAD, `[[PAKET: ${pkg.packageId}]]`, `[[PERSON: ${pkg.participantId}]]`, `[[ABEND: ${pkg.eventId}]]`, `[[PAKETVERSION: ${pkg.assignmentRevision}]]`, `[[FASSUNG: ${extra.revision || 1}]]`, '',
  ];
  pkg.questions.forEach(({ instanceId, q }, i) => {
    const v = values[instanceId] || {};
    out.push(`[[FRAGE ${i + 1}: ${instanceId}]]`, q.promptSelf, `(${ALL_TYPES[q.answerType]}: ${instruction(q)} · ${INTENSITIES[q.intensity].name})`);
    choices(q, pkg.roster || []).forEach((o, n) => out.push(`  ${n + 1}) ${o.label}`));
    out.push(`Antwort: ${v.text ? escapeLine(v.text) : ''}`);
    if (q.allowReason) out.push(`Begründung: ${v.reason ? escapeLine(v.reason) : ''}`);
    out.push('');
  });
  out.push('[[ANONYM]]', 'Dürfen deine Antworten auch in Runden vorkommen, in denen die anderen raten, von wem sie stammen? (ja oder nein)', `Antwort: ${extra.anonymous || ''}`, '');
  out.push('[[EIGENE FRAGE]]', 'Freiwillig: eine Diskussionsfrage für den Spieleabend. Mit dem Eintragen gibst du sie für das Spiel frei.', `Antwort: ${extra.custom ? escapeLine(extra.custom) : ''}`, '', '[[ENDE]]');
  return out.join('\n');
}

const numberList = (text) => {
  const parts = text.split(/[,;\s]+/).filter(Boolean).map((p) => p.replace(/[).]$/, ''));
  return parts.every((p) => /^\d+$/.test(p)) ? parts.map(Number) : null;
};

/** Liest einen ausgefüllten Textfragebogen. Fehler nennen nur das Feld, nie den Inhalt. */
export function parseTextForm(event, input) {
  const errors = [];
  let text = input.replace(/\r\n?/g, '\n').replace(/[\u00a0\u202f]/g, ' ').replace(/[\u200b\u200e\u200f\ufeff]/g, '');
  const lines0 = text.split('\n');
  // Zitatzeichen aus E-Mail-Antworten entfernen, wenn der gesamte Formularteil zitiert ist
  if (lines0.filter((l) => /^\s*>+\s*\[\[/.test(l)).length > 3) text = lines0.map((l) => l.replace(/^\s*(>\s?)+/, '')).join('\n');
  const meta = (name) => new RegExp(`^\\s*\\[\\[\\s*${name}:\\s*([^\\]]+?)\\s*\\]\\]`, 'm').exec(text)?.[1];
  const packageId = meta('PAKET');
  const participantId = meta('PERSON');
  const result = { participantId: null, errors };
  if (!/\[\[\s*AAG-TEXTFRAGEBOGEN\s+1\s*\]\]/.test(text)) { errors.push('Kopfzeile: Diese Version des Textfragebogens wird nicht unterstützt.'); return result; }
  const a = event.assignments[packageId];
  if (meta('ABEND') !== event.id) errors.push('Kopfzeile: Der Text gehört zu einem anderen Spieleabend.');
  else if (!a || a.participantId !== participantId) errors.push('Kopfzeile: Das Fragenpaket ist unbekannt oder die Kopfzeilen wurden verändert.');
  else if (a.superseded) errors.push('Kopfzeile: Für diese Person gibt es inzwischen neue Fragen.');
  if (errors.length) return result;
  result.participantId = participantId;
  const revision = Number(meta('FASSUNG'));
  const assignmentRevision = Number(meta('PAKETVERSION'));
  if (!Number.isInteger(revision) || revision < 1) errors.push('Kopfzeile: Die FASSUNG muss eine ganze Zahl ab 1 sein.');
  if (!/^\s*\[\[\s*ENDE\s*\]\]/m.test(text)) errors.push('Ende: Die Schlusszeile fehlt. Der Text wurde vermutlich abgeschnitten.');

  // Abschnitte anhand der Marken trennen
  const sections = [];
  for (const line of text.split('\n')) {
    const m = /^\s*\[\[\s*(FRAGE\s+\d+|ANONYM|EIGENE FRAGE|ENDE)\s*(?::\s*([^\]]+?))?\s*\]\]\s*$/.exec(line);
    if (m) sections.push({ kind: m[1].replace(/\s+/g, ' '), id: m[2], lines: [] });
    else if (sections.length) sections[sections.length - 1].lines.push(line);
  }
  const fields = (section) => {
    const f = {};
    let current = null;
    for (const line of section.lines) {
      const m = /^\s*(Antwort|Begründung|Begruendung):\s?(.*)$/i.exec(line);
      if (m) {
        current = /^a/i.test(m[1]) ? 'answer' : 'reason';
        if (f[current] !== undefined) { f.double = true; }
        f[current] = [m[2]];
      } else if (current) f[current].push(line);
    }
    const val = (x) => (x ? unescapeLine(x.join('\n')).trim() : x);
    return { answer: val(f.answer), reason: val(f.reason), double: f.double };
  };

  const known = new Map([...a.questions, ...a.replacements].map((x) => [x.instanceId, event.questionStore[x.key]]));
  const roster = (a.roster || []).map((id) => ({ id }));
  const answers = [];
  const seen = new Set();
  for (const s of sections.filter((x) => x.kind.startsWith('FRAGE'))) {
    const label = s.kind.replace('FRAGE', 'Frage');
    const q = known.get(s.id);
    if (!q) { errors.push(`${label}: Die Kennung passt zu keiner Frage dieses Pakets.`); continue; }
    if (seen.has(s.id)) { errors.push(`${label}: Diese Frage kommt doppelt vor.`); continue; }
    seen.add(s.id);
    const f = fields(s);
    const base = { instanceId: s.id, questionId: q.id, questionRevision: q.revision };
    if (f.answer === undefined || f.double) { errors.push(`${label}: Das Feld „Antwort:“ fehlt oder kommt mehrfach vor.`); continue; }
    if (f.answer === '') { answers.push({ ...base, status: 'unanswered' }); continue; }
    if (/^[-–—]$/.test(f.answer)) { answers.push({ ...base, status: 'skipped' }); continue; }
    if (/^zurückgezogen$/i.test(f.answer)) { answers.push({ ...base, status: 'withdrawn' }); continue; }
    const opts = choices(q, roster);
    let value;
    let problem;
    if (q.answerType === 'text') { value = f.answer; if (value.length > q.maxLength) problem = `Die Antwort ist länger als ${q.maxLength} Zeichen.`; } else if (['scale', 'number'].includes(q.answerType)) {
      const t = f.answer.replace(',', '.');
      value = Number(t);
      if (!/^-?\d+(\.\d+)?$/.test(t) || value < q.min || value > q.max || ((q.integer || q.answerType === 'scale') && !Number.isInteger(value))) problem = `Hier wird eine ${q.integer || q.answerType === 'scale' ? 'ganze ' : ''}Zahl von ${q.min} bis ${q.max} gebraucht.`;
    } else {
      const nums = numberList(f.answer);
      const ids = nums?.map((n) => opts[n - 1]?.id);
      if (!ids || ids.some((x) => !x) || new Set(ids).size !== ids.length) problem = 'Bitte nur die Nummern der angebotenen Möglichkeiten eintragen, jede höchstens einmal.';
      else if (q.answerType === 'ranking') { value = ids; if (ids.length !== opts.length) problem = `Bitte alle ${opts.length} Nummern in eine Reihenfolge bringen.`; } else if (q.answerType === 'multi_choice') { value = ids; if (ids.length < q.minSelect || ids.length > q.maxSelect) problem = `Bitte ${q.minSelect} bis ${q.maxSelect} Nummern eintragen.`; } else { value = ids[0]; if (ids.length !== 1) problem = 'Bitte genau eine Nummer eintragen.'; }
    }
    if ((f.reason || '').length > LIMITS.reason) problem = `Die Begründung ist länger als ${LIMITS.reason} Zeichen.`;
    if (problem) { errors.push(`${label}: ${problem}`); continue; }
    answers.push({ ...base, status: 'answered', value, releasedForPlay: true, ...(f.reason ? { reason: f.reason, reasonReleased: true } : {}) });
  }
  const missing = a.questions.filter((x) => !seen.has(x.instanceId)).length;
  if (missing) errors.push(`Es ${missing === 1 ? 'fehlt eine Frage' : `fehlen ${missing} Fragen`}. Bitte den vollständigen Text zurückschicken.`);
  const anon = sections.find((s) => s.kind === 'ANONYM');
  const anonValue = (anon && fields(anon).answer) || '';
  if (anonValue && !/^(ja|nein|j|n)\.?$/i.test(anonValue)) errors.push('Anonyme Runden: Bitte nur ja oder nein eintragen.');
  const own = sections.find((s) => s.kind === 'EIGENE FRAGE');
  const ownText = (own && fields(own).answer) || '';
  if (ownText.length > LIMITS.customQuestion) errors.push(`Eigene Frage: Bitte höchstens ${LIMITS.customQuestion} Zeichen.`);
  const customDiscussionQuestions = ownText.length >= 5 ? [{ id: `cq_${digest(ownText)}`, text: ownText, intensity: event.config.minIntensity, releasedForPlay: true }] : [];
  if (!errors.length) {
    result.response = { type: 'aag.response', schemaVersion: 1, eventId: event.id, participantId, packageId, assignmentRevision, responseRevision: revision, exportedAt: null, answers, anonymousOk: /^j/i.test(anonValue), customDiscussionQuestions };
  }
  return result;
}
