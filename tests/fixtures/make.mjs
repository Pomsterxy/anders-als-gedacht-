// Synthetische Testpersonen und -rückgaben. Keine echten Daten.
import { createEvent, addParticipant, createPackages, packageFor } from '../../src/state/event-store.js';
import { emptyLibrary, effectiveCatalog } from '../../src/state/library-store.js';
import { buildResponse, createDraft, setAnswer } from '../../src/participant/draft.js';
import { analyzeBatch, commitImport } from '../../src/transfer/response-import.js';

export const catalog = effectiveCatalog(emptyLibrary());
export const NAMES = ['Ada', 'Bruno', 'Cem', 'Dana', 'Emil', 'Fatma', 'Gero', 'Hanna', 'Ivo', 'Jule', 'Kian', 'Lene', 'Milo', 'Nora', 'Okan', 'Pia', 'Quirin', 'Rosa', 'Sami', 'Tilda'];

export function makeEvent(n, config = {}, names = NAMES) {
  let e = createEvent({ name: 'Testabend', profile: 'cozy' });
  Object.assign(e.config, { seed: 42 }, config);
  for (let i = 0; i < n; i++) e = addParticipant(e, names[i] || `Person ${i + 1}`);
  return e;
}
export function sampleValue(q, pkg, i = 0) {
  switch (q.answerType) {
    case 'text': return `GEHEIM-${pkg.participantId.slice(-4)}-${i}`;
    case 'single_choice': case 'dilemma': return q.options[i % q.options.length].id;
    case 'multi_choice': return q.options.slice(0, q.minSelect).map((o) => o.id);
    case 'scale': return q.min + (i % (q.max - q.min + 1));
    case 'number': return q.min;
    case 'ranking': return q.options.map((o) => o.id).reverse();
    case 'person': return pkg.roster[i % pkg.roster.length].id;
  }
}
export function fillDraft(pkg, { reason = true, anonymousOk = true } = {}) {
  let d = createDraft(pkg);
  pkg.questions.forEach(({ instanceId, q }, i) => { d = setAnswer(d, instanceId, { status: 'answered', value: sampleValue(q, pkg, i), reason: reason ? `GRUND-${i}` : '' }); });
  d.anonymousOk = anonymousOk;
  return d;
}
export const respond = (event, pid, options) => { const pkg = packageFor(event, pid); return buildResponse(pkg, fillDraft(pkg, options)); };
export function importAll(event, responses) {
  const files = responses.map((r, i) => ({ name: `datei${i}.json`, text: JSON.stringify(r) }));
  return commitImport(event, analyzeBatch(event, files));
}
export function readyEvent(n, config, who = n, options) {
  let e = createPackages(makeEvent(n, config), catalog).event;
  return importAll(e, e.participants.slice(0, who).map((p) => respond(e, p.id, options).response));
}
