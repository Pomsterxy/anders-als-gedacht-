// Importdialog: Auswahl, Prüfung, neutrale Zusammenfassung, kontrollierte Übernahme
import { h } from '../ui/dom.js';
import { icon } from '../ui/icons.js';
import { announce, button, confirmDialog, guarded, notice, openDialog } from '../ui/components.js';
import { LIMITS } from '../core/schemas.js';
import { plural } from '../core/utils.js';
import { analyzeBatch, commitImport, pastedEntries } from '../transfer/response-import.js';
import { copyText, pickFiles, readFiles } from '../transfer/file-io.js';
import { act } from '../game/engine.js';
import { unlockText } from '../invite/group.js';
import { webBase } from '../transfer/link.js';

const STATE = { new: ['check', 'Neu'], update: ['swap', 'Aktualisierung'], duplicate: ['copy', 'Schon vorhanden'], older: ['clock', 'Älter'], conflict: ['warn', 'Konflikt'], error: ['x', 'Abgelehnt'] };

export function importDialog(ctx, initialFiles = null, initialText = null) {
  let entries = initialText ? analyzeBatch(ctx.event, pastedEntries(initialText)) : null; let paste = '';
  const web = Boolean(webBase());
  const names = ctx.names();
  const check = async (files, d) => { entries = [...analyzeBatch(ctx.event, await readFiles(files, LIMITS.fileBytes))]; d.refresh(); };
  const choose = async (d) => { const files = await pickFiles({ multiple: true }); if (files.length) await check(files, d); };
  const checkText = guarded(async (d, raw) => { const { text, sealed, foreign } = await unlockText(ctx.event, raw); if (sealed && sealed === foreign && !/#a=/.test(text)) throw new Error('Diese Antworten gehören nicht zu diesem Spieleabend oder wurden nicht vollständig kopiert.'); entries = analyzeBatch(ctx.event, pastedEntries(text)); paste = ''; d.refresh(); });
  const fromClipboard = async (d) => {
    let text = '';
    try { text = await navigator.clipboard.readText(); } catch { announce('Bitte füge die Nachricht selbst in das Feld ein.', 'error'); d.element.querySelector('[data-key="paste"]')?.focus(); return; }
    if (text.trim()) checkText(d, text); else announce('Die Zwischenablage ist leer. Kopiere zuerst die Nachricht in WhatsApp.', 'error');
  };
  const field = () => h('textarea', { rows: 4, key: 'paste', 'aria-label': 'Eingefügte Rückgabe', class: 'is-masked', spellcheck: 'false', onInput: (e) => { paste = e.target.value; } });
  const start = (d) => (web ? [
    h('ol', { class: 'steps' }, h('li', null, 'Halte in WhatsApp die Nachricht mit den Antworten gedrückt und tippe auf „Kopieren“.'), h('li', null, 'Komm hierher zurück und tippe auf „Einfügen“.')),
    button('Einfügen', () => fromClipboard(d), { kind: 'primary', size: 'lg', icon: 'copy', key: 'paste-now' }),
    h('p', { class: 'hint' }, 'Du kannst auch mehrere Nachrichten auf einmal kopieren. Die Antworten bleiben verborgen.'),
    h('details', { class: 'group' }, h('summary', null, 'Selbst einfügen'), field(), button('Text prüfen', () => checkText(d, paste), { icon: 'check' })),
    h('details', { class: 'group' }, h('summary', null, 'Datei auswählen'), button('Dateien auswählen', () => choose(d), { icon: 'upload', key: 'choose-files' }))] : [
    h('p', null, 'Wähle eine oder mehrere Antwortdateien. Du siehst danach nur Personen und Zahlen, keine Antworten.'),
    h('div', { class: 'dropzone', onDragover: (e) => { e.preventDefault(); e.currentTarget.classList.add('is-over'); }, onDragleave: (e) => e.currentTarget.classList.remove('is-over'), onDrop: (e) => { e.preventDefault(); check([...e.dataTransfer.files], d); } }, icon('upload', 34), button('Dateien auswählen', () => choose(d), { kind: 'primary', key: 'choose-files' }), h('p', { class: 'hint' }, 'Am Computer kannst du sie auch hierher ziehen.')),
    h('details', { class: 'group' }, h('summary', null, 'Text statt Datei einfügen'), h('p', { class: 'hint' }, 'Für kopierte Antworten oder ausgefüllte Textfragebögen.'), field(), button('Text prüfen', () => checkText(d, paste), { icon: 'check' }))]);
  const row = (e, d) => {
    const who = e.participantId ? names[e.participantId] : 'Nicht zugeordnet';
    return h('li', { class: `import is-${e.state}` },
      h('span', { class: 'import-icon' }, icon(STATE[e.state][0], 20)),
      h('div', null, h('p', null, h('strong', null, who), h('span', { class: 'tag' }, STATE[e.state][1])), h('p', { class: 'hint' }, e.file), h('p', null, e.text), e.response && h('p', { class: 'hint' }, `Fassung ${e.revision} · ${plural(e.count, 'Antwort', 'Antworten')}${e.custom ? ` · ${plural(e.custom, 'eigene Frage', 'eigene Fragen')}` : ''}`),
        e.details.length > 0 && [h('ul', { class: 'details' }, e.details.map((t) => h('li', null, t))), button('Hinweise zum Zurückschicken kopieren', async () => { const ok = await copyText(`Bitte prüfe diese Stellen in deinem Textfragebogen und schicke ihn noch einmal vollständig zurück:\n${e.details.map((t) => `• ${t}`).join('\n')}`); announce(ok ? 'Hinweise kopiert' : 'Kopieren nicht möglich', ok ? 'ok' : 'error'); }, { size: 'sm', icon: 'copy', key: `copy-${e.key}` })],
        (['new', 'update'].includes(e.state) || e.override) && h('label', { class: 'check' }, h('input', { type: 'checkbox', checked: e.selected, key: `sel-${e.key}`, onChange: (x) => { e.selected = x.target.checked; if (e.selected) for (const o of entries) if (o !== e && o.participantId === e.participantId) o.selected = false; d.refresh(); } }), ' Übernehmen'),
        e.overridable && !e.override && button('Trotzdem diese Fassung verwenden', async () => { if (await confirmDialog({ title: `Diese Fassung von ${who} verwenden?`, danger: true, confirm: 'Diese verwenden', text: [e.text, 'Kläre am besten vorher mit der Person, welche Rückgabe gilt. Eine andere vorhandene Fassung wird ersetzt.'] })) { for (const o of entries) if (o.participantId === e.participantId) o.selected = false; e.override = true; e.selected = true; d.refresh(); } }, { size: 'sm', key: `ovr-${e.key}` })));
  };
  const commit = guarded((d) => {
    const before = ctx.event;
    let next = commitImport(ctx.event, entries);
    const n = entries.filter((e) => e.selected).length;
    if (next.session) next = act(next, ctx.catalog(), 'resync');
    if (n) ctx.undo = { event: before, label: `${plural(n, 'Rückgabe', 'Rückgaben')} importiert.` };
    if (n && next.session?.messages.length) { next.session.messages = []; announce('Eine verdeckte Karte wurde verworfen, weil die Antwort zurückgezogen wurde.'); }
    ctx.ui.fresh = entries.filter((e) => e.selected).map((e) => e.participantId);
    ctx.commit(next);
    ctx.ui.fresh = null;
    d.close();
    announce(n ? `${plural(n, 'Rückgabe', 'Rückgaben')} übernommen` : 'Nichts übernommen');
  });
  const dialog = openDialog({ title: web ? 'Antworten einfügen' : 'Rückgaben importieren', wide: true,
    body: (d) => (entries ? [h('ul', { class: 'imports' }, entries.map((e) => row(e, d))), entries.some((e) => e.state === 'error') && notice('info', 'Abgelehnte Dateien verändern nichts. Alle anderen kannst du trotzdem übernehmen.')] : start(d)),
    actions: (d) => (entries ? [button(web ? 'Zurück' : 'Andere Dateien', () => { entries = null; d.refresh(); }), button(entries.some((e) => e.selected) ? `${plural(entries.filter((e) => e.selected).length, 'Rückgabe', 'Rückgaben')} übernehmen` : 'Schließen', () => commit(d), { kind: 'primary', key: 'commit-import' })] : [button('Abbrechen', () => d.close())]) });
  if (initialFiles) check(initialFiles, dialog);
}
