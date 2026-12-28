// Importdialog: Auswahl, Prüfung, neutrale Zusammenfassung, kontrollierte Übernahme
import { h } from '../ui/dom.js';
import { icon } from '../ui/icons.js';
import { announce, button, confirmDialog, guarded, notice, openDialog } from '../ui/components.js';
import { LIMITS } from '../core/schemas.js';
import { plural } from '../core/utils.js';
import { analyzeBatch, commitImport } from '../transfer/response-import.js';
import { copyText, pickFiles, readFiles } from '../transfer/file-io.js';
import { act } from '../game/engine.js';

const STATE = { new: ['check', 'Neu'], update: ['swap', 'Aktualisierung'], duplicate: ['copy', 'Schon vorhanden'], older: ['clock', 'Älter'], conflict: ['warn', 'Konflikt'], error: ['x', 'Abgelehnt'] };

export function importDialog(ctx, initialFiles = null) {
  let entries = null; let paste = '';
  const names = ctx.names();
  const check = async (files, d) => { entries = [...analyzeBatch(ctx.event, await readFiles(files, LIMITS.fileBytes))]; d.refresh(); };
  const choose = async (d) => { const files = await pickFiles({ multiple: true }); if (files.length) await check(files, d); };
  const start = (d) => [
    h('p', null, 'Wähle eine oder mehrere Antwortdateien. Du siehst danach nur Personen und Zahlen, keine Antworten.'),
    h('div', { class: 'dropzone', onDragover: (e) => { e.preventDefault(); e.currentTarget.classList.add('is-over'); }, onDragleave: (e) => e.currentTarget.classList.remove('is-over'), onDrop: (e) => { e.preventDefault(); check([...e.dataTransfer.files], d); } }, icon('upload', 34), button('Dateien auswählen', () => choose(d), { kind: 'primary', key: 'choose-files' }), h('p', { class: 'hint' }, 'Am Computer kannst du sie auch hierher ziehen.')),
    h('details', { class: 'group' }, h('summary', null, 'Text statt Datei einfügen'), h('p', { class: 'hint' }, 'Für kopierte Antworten oder ausgefüllte Textfragebögen.'), h('textarea', { rows: 5, key: 'paste', 'aria-label': 'Eingefügte Rückgabe', class: 'is-masked', spellcheck: 'false', onInput: (e) => { paste = e.target.value; } }), button('Text prüfen', () => { entries = analyzeBatch(ctx.event, [{ name: 'Eingefügter Text', text: paste }]); paste = ''; d.refresh(); }, { icon: 'check' }))];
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
    ctx.commit(next);
    d.close();
    announce(n ? `${plural(n, 'Rückgabe', 'Rückgaben')} übernommen` : 'Nichts übernommen');
  });
  const dialog = openDialog({ title: 'Rückgaben importieren', wide: true,
    body: (d) => (entries ? [h('ul', { class: 'imports' }, entries.map((e) => row(e, d))), entries.some((e) => e.state === 'error') && notice('info', 'Abgelehnte Dateien verändern nichts. Alle anderen kannst du trotzdem übernehmen.')] : start(d)),
    actions: (d) => (entries ? [button('Andere Dateien', () => { entries = null; d.refresh(); }), button(entries.some((e) => e.selected) ? `${plural(entries.filter((e) => e.selected).length, 'Rückgabe', 'Rückgaben')} übernehmen` : 'Schließen', () => commit(d), { kind: 'primary', key: 'commit-import' })] : [button('Abbrechen', () => d.close())]) });
  if (initialFiles) check(initialFiles, dialog);
}
