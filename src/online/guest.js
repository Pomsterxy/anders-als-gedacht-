// Seite hinter dem Gruppenlink: Namen wählen, Fragebogen ausfüllen, Antworten verschlüsselt abschicken.
import { h, mount, focusHeading } from '../ui/dom.js';
import { icon, logoMark } from '../ui/icons.js';
import { button, confirmDialog } from '../ui/components.js';
import { isObject, isText } from '../core/schemas.js';
import { builtinCatalog, CATEGORY_NAMES } from '../questions/builtin-catalog.js';
import { decodeInvite } from '../transfer/link.js';
import { createParticipantApp } from '../participant/app.js';
import { openRound, randomCode, sealAnswer } from './crypto.js';
import { answerContext, slotOf } from './round.js';
import { listAnswers, readRound, sendAnswer, StoreError } from './store.js';

export const splitCode = (code) => (code.length === 52 ? { id: code.slice(0, 24), key: code.slice(24) } : null);

async function load({ id, key }) {
  const doc = await readRound(id);
  if (!doc || doc.closed) throw new Error('Diese Runde ist beendet. Frag die Person, die dich eingeladen hat.');
  let data; try { data = await openRound(key, id, doc.box); } catch { data = null; }
  if (!isObject(data) || data.v !== 1 || !isText(data.name, 200) || !isText(data.pub, 200) || !Array.isArray(data.people) || !data.people.length || data.people.length > 100) throw new Error('Der Link ist unvollständig. Kopiere ihn noch einmal ganz oder lass ihn dir neu schicken.');
  const people = data.people.map((p) => { const pkg = decodeInvite(p.invite, builtinCatalog().questions, CATEGORY_NAMES); return { name: pkg.participantName, pkg }; });
  return { name: data.name, pub: data.pub, people };
}

export async function openGuest(root, code, storage) {
  const page = (title, ...content) => { document.title = `${title} · ANDERS ALS GEDACHT`; mount(root, h('main', { class: 'page narrow link-page' }, logoMark(64), h('h1', null, title), ...content)); focusHeading(root); };
  const target = splitCode(code);
  if (!target) { page('Der Link ist unvollständig', h('p', null, 'Kopiere ihn noch einmal ganz oder lass ihn dir neu schicken.')); return; }
  const memo = `runde:${target.id}`;
  page('Einen Moment', h('p', { role: 'status' }, 'Deine Fragen werden geladen …'));

  // Einmal geladen, lässt sich der Fragebogen auch ohne Netz weiter ausfüllen
  let round; const saved = storage.read(memo).value;
  try { round = await load(target); if (saved) storage.write(memo, { ...saved, round }); } catch (e) {
    if (e instanceof StoreError && isObject(saved?.round)) round = saved.round;
    else { page(e instanceof StoreError ? 'Die Fragen konnten nicht geladen werden' : 'Hier geht es nicht weiter', h('p', null, e.message), button('Noch einmal versuchen', () => openGuest(root, code, storage), { kind: 'primary', size: 'lg', icon: 'swap' })); return; }
  }
  const start = (person, sent) => {
    const { pkg } = person; const packageId = pkg.packageId;
    const remember = (more) => storage.write(memo, { packageId, round, ...more });
    remember({ sent });
    document.title = `${pkg.eventName} · Fragebogen für ${person.name}`;
    createParticipantApp(root, pkg, { storage, mode: 'link', sent,
      onSwitch: () => { storage.remove(memo); location.reload(); },
      async submit(answer) {
        remember({ sent: false });
        const now = await load(target);
        if (!now.people.some((p) => p.pkg.packageId === packageId && p.pkg.assignmentRevision === pkg.assignmentRevision)) throw new Error('Für dich gibt es inzwischen neue Fragen. Lade die Seite neu und beantworte sie.');
        const slot = await slotOf(target.id, packageId);
        await sendAnswer(target.id, randomCode(24), { slot, box: await sealAnswer(now.pub, answerContext(target.id, slot), answer) });
        remember({ sent: true });
      } });
    focusHeading(root);
  };
  const known = saved && round.people.find((p) => p.pkg.packageId === saved.packageId);
  if (known) { start(known, saved.sent === true); return; }

  const taken = new Set();
  try { const slots = new Set((await listAnswers(target.id, { slotsOnly: true })).map((d) => d.slot)); for (const p of round.people) if (slots.has(await slotOf(target.id, p.pkg.packageId))) taken.add(p); } catch { /* nur ein Hinweis, kein Hindernis */ }
  page('Wer bist du?', h('p', { class: 'lead' }, `Tippe auf deinen Namen. Dann kommen deine Fragen für „${round.name}“.`),
    h('ul', { class: 'who' }, round.people.map((p, i) => h('li', null, h('button', { type: 'button', key: `who-${i}`, onClick: async () => {
      if (taken.has(p) && !(await confirmDialog({ title: `Bist du ${p.name}?`, text: `Von ${p.name} kamen schon Antworten an. Willst du deine Antworten ändern, öffne den Link am besten auf dem Gerät, mit dem du geantwortet hast.`, confirm: 'Trotzdem neu antworten' }))) return;
      start(p, false);
    } }, h('strong', null, p.name), taken.has(p) ? h('span', { class: 'hint' }, icon('check', 16), ' hat geantwortet') : icon('next', 20))))));
}
