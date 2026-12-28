// Vorbereitung: Status, Dateien, Erinnerungen, private Erfassung, manuelle Kontrolle
import { h } from '../ui/dom.js';
import { icon } from '../ui/icons.js';
import { announce, avatar, button, confirmDialog, field, guarded, notice, openDialog } from '../ui/components.js';
import { fileSlug, formatDate, plural } from '../core/utils.js';
import { ALL_TYPES, INTENSITIES, LIMITS } from '../core/schemas.js';
import * as E from '../state/event-store.js';
import { participantHtml } from '../participant/template.js';
import { renderTextForm } from '../transfer/textform.js';
import { createZip } from '../transfer/zip.js';
import { copyText, download, openWhatsapp, shareable, sendText, shareFile } from '../transfer/file-io.js';
import { encodeInvite, inviteUrl, webBase } from '../transfer/link.js';
import { builtinCatalog } from '../questions/builtin-catalog.js';
import { filterPool } from '../questions/generator.js';
import { filterQuestions } from '../state/library-store.js';
import { importDialog } from './import-dialog.js';
import { backupDialog, deleteFlow } from './home.js';
import { removeFlow } from './setup.js';
import { invitedState, leaveRound, onlinePanel } from './online.js';

let templateText = null;
const template = () => (templateText ??= JSON.parse(document.getElementById('aag-participant-template').textContent));
const packageOf = (ctx, pid) => E.packageFor(ctx.event, pid, ctx.categoryNames());
export const fileNameFor = (ctx, pid, suffix = 'Fragen.html') => {
  const names = ctx.names();
  const slug = fileSlug(names[pid], 'Person');
  // Verschiedene Namen können dieselbe Dateischreibweise ergeben (Jörg/Joerg)
  const same = ctx.event.participants.filter((p) => fileSlug(names[p.id], 'Person') === slug);
  const extra = same.length > 1 ? `-${same.findIndex((p) => p.id === pid) + 1}` : '';
  return `AAG_${fileSlug(ctx.event.name, 'Abend')}_${slug}${extra}_${suffix}`;
};
const buildFile = (ctx, pid) => participantHtml(template(), packageOf(ctx, pid));

function markCreated(ctx, ids) {
  const at = new Date().toISOString();
  ctx.commit({ ...ctx.event, participants: ctx.event.participants.map((p) => (ids.includes(p.id) ? { ...p, fileCreatedAt: at, problem: null } : p)) });
}
function saveOne(ctx, pid) {
  if (!download(fileNameFor(ctx, pid), buildFile(ctx, pid), 'text/html')) throw new Error('Der Browser erlaubt hier keinen Download. Nutze den Textfragebogen oder „Hier antworten“.');
  markCreated(ctx, [pid]);
  announce(`Download für ${ctx.names()[pid]} gestartet`);
}
function saveAll(ctx) {
  const ids = ctx.event.participants.filter((p) => p.packageId).map((p) => p.id);
  const zip = createZip(ids.map((id) => ({ name: fileNameFor(ctx, id), text: buildFile(ctx, id) })));
  if (!download(`AAG_${fileSlug(ctx.event.name, 'Abend')}_Alle-Fragen.zip`, zip, 'application/zip')) throw new Error('Der Browser erlaubt hier keinen Download.');
  markCreated(ctx, ids);
  announce(`ZIP mit ${plural(ids.length, 'Datei', 'Dateien')} erstellt. Vor dem Verschicken bitte entpacken.`);
}

function messageText(ctx, pid) {
  const e = ctx.event; const p = E.participantOf(e, pid);
  const file = fileNameFor(ctx, pid);
  const due = e.deadline ? ` bis ${formatDate(e.deadline)}` : '';
  if (webBase()) return p.sentAt
    ? `Hallo ${p.name}, kleine Erinnerung an „${e.name}“: Schickst du mir${due} deine Antworten? Tippe dafür einfach auf den Link. Fragen überspringen ist völlig okay.`
    : `Hallo ${p.name}, für „${e.name}“ habe ich dir ein paar Fragen vorbereitet. Tippe auf den Link, beantworte sie und schick mir${due} am Ende deine Antworten zurück. Du kannst jede Frage überspringen.`;
  return p.sentAt
    ? `Hallo ${p.name}, kleine Erinnerung an „${e.name}“: Schickst du mir${due} deine Antworten? Deine Fragen stecken in der Datei ${file}. Falls du schon geantwortet hast, brauche ich noch die Antwortdatei, die am Ende erstellt wird. Fragen überspringen ist völlig okay.`
    : `Hallo ${p.name}, für „${e.name}“ habe ich dir ein paar Fragen vorbereitet. Speichere die Datei ${file} auf deinem Gerät und öffne sie im Browser. Am Ende bekommst du eine Antwortdatei, die du mir${due} zurückschickst. Du kannst jede Frage überspringen.`;
}

const inviteLink = (ctx, pid) => inviteUrl(encodeInvite(packageOf(ctx, pid), E.assignmentOf(ctx.event, pid), builtinCatalog().questions));
const markSent = (ctx, pid) => { const at = new Date().toISOString(); ctx.commit({ ...ctx.event, participants: ctx.event.participants.map((p) => (p.id === pid ? { ...p, fileCreatedAt: p.fileCreatedAt || at, sentAt: at, problem: null } : p)) }); announce(`${ctx.names()[pid]}: als verschickt markiert`); };

/** Web-App: eine Nachricht mit persönlichem Link */
function linkDialog(ctx, pid) {
  const p = E.participantOf(ctx.event, pid); const name = ctx.names()[pid]; const link = inviteLink(ctx, pid);
  const area = h('textarea', { rows: 6, value: messageText(ctx, pid), key: 'wa-msg' });
  const full = () => `${area.value.trim()}\n\n${link}`;
  const done = (text) => { markCreated(ctx, [pid]); if (text) announce(text); };
  openDialog({ title: p.sentAt ? `Erinnerung für ${name}` : `Per WhatsApp an ${name}`, body: [
    field('Nachricht', area, { hint: `Der persönliche Link für ${name} kommt automatisch darunter.` }),
    h('div', { class: 'stack' }, button('In WhatsApp öffnen', guarded(async () => { const r = await sendText(full()); if (r !== 'cancelled') done(r === 'copied' && 'Die Nachricht ist lang und wurde kopiert. Füge sie im Chat ein.'); }), { kind: 'primary', size: 'lg', icon: 'chat', key: 'wa-text' }),
      button('Nachricht mit Link kopieren', async () => { if (await copyText(full())) done('Nachricht mit Link kopiert'); else announce('Kopieren nicht möglich', 'error'); }, { icon: 'copy' })),
    h('p', { class: 'hint' }, `Wähle in WhatsApp den Chat mit ${name}. Jede Person hat ihren eigenen Link.`)],
  actions: (d) => [button('Schließen', () => d.close()), !p.sentAt && button('Als verschickt markieren', () => { d.close(); markSent(ctx, pid); }, { icon: 'check' })].filter(Boolean) });
}
const sendDialog = (ctx, pid) => (webBase() ? linkDialog(ctx, pid) : whatsappDialog(ctx, pid));

/** WhatsApp in zwei Schritten: Datei übergeben, dann Nachricht. Zusammen verlieren manche Handys die Datei. */
function whatsappDialog(ctx, pid) {
  const name = ctx.names()[pid];
  const file = shareable(fileNameFor(ctx, pid), buildFile(ctx, pid), 'text/html');
  const area = h('textarea', { rows: 6, value: messageText(ctx, pid), key: 'wa-msg' });
  const give = guarded(async () => { if (await shareFile(file)) { markCreated(ctx, [pid]); announce('Datei übergeben'); } });
  openDialog({ title: `Per WhatsApp an ${name}`, body: [
    h('ol', { class: 'wa-steps' },
      h('li', null, h('h3', null, 'Fragebogen'), file
        ? [h('p', null, `Tippe auf den Knopf, wähle WhatsApp und dann den Chat mit ${name}.`), button('Datei teilen', give, { kind: 'primary', icon: 'share', key: 'wa-file' })]
        : [h('p', null, 'Dieser Browser kann Dateien nicht direkt an WhatsApp geben. Speichere die Datei und hänge sie im Chat als Dokument an.'), button('Datei speichern', guarded(() => saveOne(ctx, pid)), { kind: 'primary', icon: 'download', key: 'wa-file' })]),
      h('li', null, h('h3', null, 'Nachricht dazu'), field('Text', area), button('In WhatsApp öffnen', () => { if (!openWhatsapp(area.value)) announce('Der Text ist zu lang. Bitte kürze ihn.', 'error'); }, { icon: 'chat', key: 'wa-text' }))),
    h('p', { class: 'hint' }, 'Erst du schickst im Chat ab. Nachricht und Datei gehen dann über WhatsApp.')],
  actions: (d) => [button('Schließen', () => d.close()), button('Als verschickt markieren', () => { d.close(); markSent(ctx, pid); }, { icon: 'check' })] });
}

function messageDialog(ctx, pid) {
  const p = E.participantOf(ctx.event, pid); const name = ctx.names()[pid];
  const area = h('textarea', { rows: 7, value: messageText(ctx, pid), key: 'msg' });
  openDialog({ title: p.sentAt ? `Erinnerung für ${name}` : `Nachricht für ${name}`, body: [field('Text', area, { hint: 'Die App verschickt nichts von allein. Die Datei hängst du im Chat selbst an.' })], actions: (d) => [button('Schließen', () => d.close()), button('Kopieren', async () => { const ok = await copyText(area.value); announce(ok ? 'Text kopiert' : 'Kopieren nicht möglich. Bitte markiere den Text.', ok ? 'ok' : 'error'); if (ok) d.close(); }, { icon: 'copy' }), button('In WhatsApp öffnen', () => { if (openWhatsapp(area.value)) d.close(); else announce('Der Text ist zu lang. Bitte kürze ihn.', 'error'); }, { kind: 'primary', icon: 'chat' })] });
}

function textFormDialog(ctx, pid) {
  const text = renderTextForm(packageOf(ctx, pid));
  openDialog({ title: `Textfragebogen für ${ctx.names()[pid]}`, body: [
    h('p', null, webBase() ? 'Für alle, bei denen der Link nicht funktioniert. Die Person trägt ihre Antworten in den Text ein und schickt ihn vollständig zurück.' : 'Für Geräte, auf denen die HTML-Datei nicht funktioniert. Die Person trägt ihre Antworten in den Text ein und schickt ihn vollständig zurück. Du importierst ihn wie jede andere Rückgabe.'),
    notice('info', 'Der Text enthält die Fragen dieser Person. Lies ihn nicht, wenn du dich überraschen lassen willst. Ersatzfragen und Themensperren sind hier nicht möglich, Auslassen schon.')],
  actions: (d) => [button('Per WhatsApp', guarded(async () => {
    if (!openWhatsapp(text)) {
      if (!(await copyText(text))) throw new Error('Kopieren nicht möglich. Speichere den Text als Datei.');
      openWhatsapp('');
      announce('Der Text ist zu lang für einen Link und wurde kopiert. Füge ihn im Chat ein.');
    }
    markCreated(ctx, [pid]);
  }), { icon: 'chat' }), button('Kopieren', async () => { const ok = await copyText(text); announce(ok ? 'Textfragebogen kopiert' : 'Kopieren nicht möglich. Speichere ihn als Datei.', ok ? 'ok' : 'error'); }, { icon: 'copy' }), button('Als Textdatei speichern', () => { if (download(fileNameFor(ctx, pid, 'Textfragebogen.txt'), text, 'text/plain')) { d.close(); markCreated(ctx, [pid]); announce('Download gestartet'); } else announce('Speichern nicht möglich', 'error'); }, { kind: 'primary', icon: 'download' })] });
}

async function regenerate(ctx, pid) {
  const p = E.participantOf(ctx.event, pid); const name = ctx.names()[pid];
  if (p.packageId && !(await confirmDialog({ title: `Neue Fragen für ${name}?`, confirm: 'Neue Fragen erstellen', danger: Boolean(ctx.event.responses[pid]), text: ['Es entsteht ein neues Fragenpaket nach den aktuellen Einstellungen.', p.fileCreatedAt ? 'Der bisherige Fragebogen wird ungültig. Antworten darauf lassen sich nicht mehr importieren.' : '', ctx.event.responses[pid] ? 'Bereits importierte Antworten dieser Person werden gelöscht.' : ''].filter(Boolean) }))) return;
  const { event, report } = E.createPackages(ctx.event, ctx.catalog(), [pid]);
  ctx.commit(event);
  announce(report.shortages.length ? 'Weniger Fragen als gewünscht, weil passende fehlen.' : `Neue Fragen für ${name} erstellt`, report.shortages.length ? 'error' : 'ok');
}

/* ---------- Manuelle Kontrolle ---------- */
async function manualControl(ctx, pid) {
  const name = ctx.names()[pid];
  if (!(await confirmDialog({ title: 'Fragen wirklich ansehen?', confirm: 'Fragen anzeigen', text: [notice('warn', `Du siehst jetzt alle Fragen von ${name}. Das nimmt dir einen Teil der Überraschung. Antworten bleiben verborgen.`), 'Änderungen erzeugen ein neues Paket. Ein schon verschickter Fragebogen wird dadurch ungültig, importierte Antworten dieser Person werden gelöscht.'] }))) return;
  const pack = packageOf(ctx, pid);
  let list = pack.questions.map((x) => ({ ...x, pinned: false })); let spare = pack.replacements; let dirty = false; let search = null;
  const pool = () => { const groups = new Set(list.map((x) => x.q.semanticGroup)); return filterPool(ctx.catalog(), ctx.event.config, ctx.event.participants.length).filter((q) => !groups.has(q.semanticGroup) && (q.answerType !== 'person')); };
  const replaceAt = (i, d) => { const old = list[i].q; const options = pool().filter((q) => q.id !== old.id); const near = options.filter((q) => q.category === old.category); const from = near.length ? near : options; if (!from.length) { announce('Keine passende andere Frage im erlaubten Rahmen.', 'error'); return; } list[i] = { ...E.newInstance(from[Math.floor(Math.random() * from.length)]), pinned: false }; dirty = true; d?.refresh(); };
  openDialog({ title: `Fragen von ${name}`, wide: true, body: (d) => [
    h('p', { class: 'hint' }, `${plural(list.length, 'Frage', 'Fragen')}. Angeheftete Fragen bleiben beim Neumischen erhalten.`),
    h('ol', { class: 'manual' }, list.map((x, i) => h('li', null, h('div', null, h('p', null, x.q.promptSelf), h('span', { class: 'hint' }, `${ctx.categoryName(x.q.category)} · ${INTENSITIES[x.q.intensity].name} · ${ALL_TYPES[x.q.answerType]}${pack.questions.length && ctx.event.assignments[pack.packageId].questions.find((y) => y.instanceId === x.instanceId)?.shared ? ' · gemeinsam' : ''}`)),
      h('div', { class: 'tools' }, button('Anheften', () => { x.pinned = !x.pinned; d.refresh(); }, { icon: 'pin', iconOnly: true, kind: 'ghost', pressed: x.pinned, key: `pin-${i}` }), button('Austauschen', () => replaceAt(i, d), { icon: 'swap', iconOnly: true, kind: 'ghost', key: `swap-${i}` }), button('Entfernen', () => { list.splice(i, 1); dirty = true; d.refresh(); }, { icon: 'trash', iconOnly: true, kind: 'ghost', disabled: list.length < 2, key: `del-${i}` }))))),
    h('div', { class: 'stack' }, button('Nicht angeheftete neu mischen', () => { list.forEach((x, i) => { if (!x.pinned) replaceAt(i); }); d.refresh(); }, { icon: 'swap' }), button(search === null ? 'Frage hinzufügen' : 'Suche schließen', () => { search = search === null ? '' : null; d.refresh(); }, { icon: 'plus' })),
    search !== null && [field('Im erlaubten Fragenpool suchen', h('input', { type: 'search', value: search, key: 'manual-search', onInput: (e) => { search = e.target.value; d.refresh(); const el = d.element.querySelector('[data-key="manual-search"]'); el.focus(); el.setSelectionRange(search.length, search.length); } })),
      h('ul', { class: 'pick' }, filterQuestions(pool(), { text: search }).slice(0, 25).map((q) => h('li', null, h('button', { type: 'button', key: `add-${q.id}`, onClick: () => { list.push({ ...E.newInstance(q), pinned: true }); dirty = true; d.refresh(); } }, icon('plus', 18), h('span', null, q.promptSelf)))))]],
  actions: (d) => [button('Verwerfen', () => d.close()), button('Änderungen übernehmen', guarded(() => {
    if (!dirty) { d.close(); return; }
    const old = ctx.event.assignments[pack.packageId];
    ctx.commit(E.editPackage(ctx.event, pid, () => ({ questions: list.map(({ instanceId, q }) => ({ instanceId, q, shared: old.questions.find((y) => y.instanceId === instanceId)?.shared || false })), replacements: spare.map((x) => ({ ...x, shared: false })) })));
    d.close(); announce(`Neues Paket für ${name} erstellt. Bitte schick den Fragebogen neu.`);
  }), { kind: 'primary' })] });
}

/* ---------- Ansicht ---------- */
export function dashboardView(ctx) {
  const web = Boolean(webBase()); const online = Boolean(__ONLINE__ && web);
  const e = ctx.event; const names = ctx.names(); const initials = ctx.initials();
  const ready = e.participants.filter((p) => E.answeredCount(e.responses[p.id]));
  const returned = e.participants.filter((p) => e.responses[p.id]).length;
  const withoutPack = e.participants.filter((p) => !p.packageId);
  const canPlay = e.participants.length >= 2 && ready.length > 0;
  const set = (pid, patch) => ctx.commit({ ...ctx.event, participants: ctx.event.participants.map((p) => (p.id === pid ? { ...p, ...patch } : p)) });

  const card = (p) => {
    const st = (__ONLINE__ && !e.responses[p.id] && !p.problem && invitedState(e, p)) || E.statusOf(e, p); const r = e.responses[p.id]; const a = E.assignmentOf(e, p.id);
    const primary = !p.packageId ? button('Fragen erstellen', guarded(() => regenerate(ctx, p.id)), { kind: 'primary', size: 'sm', icon: 'plus', key: `gen-${p.id}` })
      : online ? (r ? null : button('Hier antworten', () => captureFlow(ctx, p.id), { size: 'sm', icon: 'lock', key: `here-${p.id}` })) : r || (web && !p.fileCreatedAt) ? null : !p.fileCreatedAt ? button('Datei speichern', guarded(() => saveOne(ctx, p.id)), { size: 'sm', icon: 'download', key: `save-${p.id}` })
        : !p.sentAt ? button('Als verschickt markieren', () => set(p.id, { sentAt: new Date().toISOString() }), { size: 'sm', icon: 'check', key: `sent-${p.id}` })
          : button('Erinnerung senden', () => (web ? linkDialog : messageDialog)(ctx, p.id), { kind: 'primary', size: 'sm', icon: 'chat', key: `rem-${p.id}` });
    return h('li', { class: `person is-${st.key} ${ctx.ui.fresh?.includes(p.id) ? 'is-fresh' : ''}`, style: { '--person': p.color } },
      h('div', { class: 'person-head' }, avatar(p, initials[p.id]), h('div', null, h('h3', null, names[p.id]), h('p', { class: 'person-state' }, icon({ ready: 'check', returned: 'check', problem: 'warn', sent: 'share', created: 'download', missing: 'list', none: 'clock' }[st.key], 16), ` ${st.label}`)),
        button(`Optionen für ${names[p.id]}`, () => personMenu(p), { icon: 'dots', iconOnly: true, kind: 'ghost', key: `menu-${p.id}` })),
      h('p', { class: 'hint' }, r ? `${plural(E.answeredCount(r), 'Antwort', 'Antworten')} · Fassung ${r.revision} · importiert ${formatDate(r.importedAt, true)}` : st.hint + (a ? ` · ${plural(a.questions.length, 'Frage', 'Fragen')}` : '')),
      !r && h('div', { class: 'person-foot' }, !online && p.packageId && !p.sentAt && button('Per WhatsApp', guarded(() => sendDialog(ctx, p.id)), { kind: 'primary', size: 'sm', icon: 'chat', key: `wa-${p.id}` }), primary));
  };
  const personMenu = (p) => {
    const has = Boolean(p.packageId);
    const item = (label, ic, fn, extra) => button(label, () => { d.close(); fn(); }, { kind: 'menu', icon: ic, ...extra });
    const d = openDialog({ title: names[p.id], cls: 'dialog-menu', body: [h('div', { class: 'menu-list' },
      has && item(online ? 'Eigenen Link schicken' : 'Per WhatsApp senden', 'chat', guarded(() => sendDialog(ctx, p.id))), has && !web && item('HTML-Datei speichern', 'download', guarded(() => saveOne(ctx, p.id))), has && !web && item('Nachricht oder Erinnerung', 'copy', () => messageDialog(ctx, p.id)),
      has && !online && item(p.sentAt ? '„Verschickt“ zurücknehmen' : 'Als verschickt markieren', 'share', () => set(p.id, { sentAt: p.sentAt ? null : new Date().toISOString() })),
      has && item('Hier am Gerät antworten', 'lock', () => captureFlow(ctx, p.id)), has && item('Textfragebogen', 'chat', () => textFormDialog(ctx, p.id)),
      item(has ? 'Fragen neu erstellen' : 'Fragen erstellen', 'swap', guarded(() => regenerate(ctx, p.id))), has && item('Fragen ansehen und bearbeiten', 'eye', () => manualControl(ctx, p.id)),
      item('Umbenennen', 'pen', () => renameDialog(ctx, p.id)), item('Entfernen', 'trash', () => removeFlow(ctx, p.id), { cls: 'is-danger' }))] });
  };

  return h('div', { class: 'page' },
    h('div', { class: 'dash-head' }, h('div', null, h('h1', null, e.name), h('p', { class: 'lead' }, online ? `${returned} von ${e.participants.length} haben geantwortet` : `${returned} von ${e.participants.length} Rückgaben importiert`, e.deadline && ` · Rückgabe bis ${formatDate(e.deadline)}`), h('div', { class: 'progress', role: 'progressbar', 'aria-valuemin': 0, 'aria-valuemax': e.participants.length, 'aria-valuenow': returned, 'aria-label': 'Importierte Rückgaben' }, h('span', { style: { width: `${e.participants.length ? (returned / e.participants.length) * 100 : 0}%` } }))),
      !(online && !canPlay && !e.session && e.participants.some((p) => p.packageId)) && h('div', { class: 'dash-actions' }, button(e.session ? 'Zum Spiel' : 'Spiel vorbereiten', () => ctx.go(e.session ? (e.session.status === 'finished' ? 'rueckblick' : 'spiel') : 'spielstart'), { kind: canPlay ? 'primary' : 'secondary', size: 'lg', icon: 'play', disabled: !canPlay && !e.session }), !canPlay && !e.session && h('p', { class: 'hint' }, 'Sobald mindestens eine Rückgabe mit Antworten da ist, kann es losgehen. Wer nichts abgibt, rät trotzdem mit.'))),
    ctx.undo && notice('ok', h('p', null, ctx.undo.label), button('Rückgängig machen', () => { const before = ctx.undo.event; ctx.undo = null; ctx.commit(before); announce('Import rückgängig gemacht'); }, { size: 'sm', icon: 'undo' })),
    withoutPack.length > 0 && notice('info', h('p', null, `${plural(withoutPack.length, 'Person hat', 'Personen haben')} noch keine Fragen.`), button('Jetzt erstellen', guarded(() => { const { event, report } = E.createPackages(ctx.event, ctx.catalog(), withoutPack.map((p) => p.id)); ctx.commit(event); announce(report.shortages.length ? 'Weniger Fragen als gewünscht, weil passende fehlen.' : 'Fragen erstellt', report.shortages.length ? 'error' : 'ok'); }), { size: 'sm', icon: 'plus' })),
    __ONLINE__ && online && onlinePanel(),
    h('div', { class: 'toolbar' }, !online && button(web ? 'Antworten einfügen' : 'Rückgaben importieren', () => importDialog(ctx), { kind: 'primary', icon: web ? 'copy' : 'upload' }), !web && button('Alle Dateien als ZIP', guarded(() => saveAll(ctx)), { icon: 'download', disabled: !e.participants.some((p) => p.packageId) }), button('Person hinzufügen', () => addDialog(ctx), { icon: 'plus' }), button('Einstellungen', () => ctx.go('einrichten/3'), { icon: 'sliders' }), button('Sicherung', () => backupDialog(ctx), { icon: 'save' }), online && button('Antworten einfügen', () => importDialog(ctx), { icon: 'copy' })),
    h('ul', { class: 'persons' }, e.participants.map(card)),
    !online && h('p', { class: 'hint' }, 'Die App weiß nur, was hier passiert. Ob jemand schon mit dem Ausfüllen begonnen hat, erfährst du erst durch die Rückgabe.'),
    e.importLog.length > 0 && h('details', { class: 'group' }, h('summary', null, 'Importverlauf'), h('ul', { class: 'log' }, e.importLog.slice(0, 40).map((l) => h('li', null, `${formatDate(l.at, true)} · ${l.participantId && names[l.participantId] ? names[l.participantId] : l.name}${l.revision ? ` · Fassung ${l.revision}` : ''} · ${l.result}`)))),
    h('div', { class: 'danger-zone' }, button('Spieleabend löschen', () => deleteFlow(ctx, e), { kind: 'ghost', icon: 'trash' })));
}

function addDialog(ctx) {
  const input = h('input', { type: 'text', maxlength: LIMITS.name, key: 'late-name', autocomplete: 'off' });
  const save = guarded(() => { ctx.commit(E.createPackages(E.addParticipant(ctx.event, input.value), ctx.catalog()).event); d.close(); announce('Person hinzugefügt und Fragen erstellt'); });
  const d = openDialog({ title: 'Person hinzufügen', body: [field('Name', input), h('p', { class: 'hint' }, 'Bestehende Pakete bleiben gültig. In schon erstellten Fragebögen steht die neue Person bei Personenwahl-Fragen nicht zur Auswahl.')], actions: (x) => [button('Abbrechen', () => x.close()), button('Hinzufügen', save, { kind: 'primary' })] });
  input.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); save(); } });
  input.focus();
}
function renameDialog(ctx, pid) {
  const input = h('input', { type: 'text', maxlength: LIMITS.name, value: E.participantOf(ctx.event, pid).name, key: 'rename' });
  openDialog({ title: 'Umbenennen', body: [field('Name', input, { hint: 'Schon erstellte Dateien zeigen weiter den alten Namen, bleiben aber gültig.' })], actions: (d) => [button('Abbrechen', () => d.close()), button('Speichern', guarded(() => { ctx.commit(E.renameParticipant(ctx.event, pid, input.value)); d.close(); }), { kind: 'primary' })] });
}
export async function captureFlow(ctx, pid) {
  const name = ctx.names()[pid];
  if (await confirmDialog({ title: `Gerät an ${name} geben`, confirm: `Ich bin ${name}`, text: ['Jetzt öffnet sich der private Fragebogen. Alle anderen schauen bitte weg.', ctx.event.responses[pid] ? 'Es gibt schon Antworten. Sie werden zum Bearbeiten geöffnet und sind dann auf dem Bildschirm zu sehen.' : 'Am Ende verschwindet die Eingabe und du landest wieder in der Übersicht.'] })) ctx.go(`erfassen/${pid}`);
}
