// Start, Hilfe und Sicherung
import { leaveRound, sync } from './online.js';
import { h } from '../ui/dom.js';
import { icon, logoMark } from '../ui/icons.js';
import { announce, button, confirmDialog, guarded, notice, openDialog, radioCards, toggle } from '../ui/components.js';
import { fileSlug, formatDate, plural } from '../core/utils.js';
import { createBackup, readBackup } from '../transfer/backup.js';
import { copyText, saveFile, pickFiles, readFiles } from '../transfer/file-io.js';
import { LIMITS } from '../core/schemas.js';
import { answeredCount } from '../state/event-store.js';
import { webBase } from '../transfer/link.js';
import { installHint } from './web.js';

export function resumeRoute(e) {
  if (e.session) return e.session.status === 'finished' ? 'rueckblick' : 'spiel';
  return e.participants.some((p) => p.packageId) ? 'abend' : 'einrichten/1';
}
const phase = (e) => (e.session ? { active: 'Spiel läuft', paused: 'Spiel pausiert', finished: 'Spiel beendet' }[e.session.status] : e.participants.some((p) => p.packageId) ? `${Object.values(e.responses).filter(answeredCount).length} von ${e.participants.length} Rückgaben` : 'In Einrichtung');

export function homeView(ctx) {
  const events = ctx.events();
  const open = (e) => { ctx.open(e.id); ctx.go(resumeRoute(e)); };
  const [latest, ...older] = events;
  return h('div', { class: 'home' },
    h('section', { class: 'hero' },
      h('div', { class: 'hero-text' }, h('h1', null, h('span', null, 'Anders'), h('span', null, 'als'), h('span', null, 'gedacht')), h('p', { class: 'claim' }, 'Wie gut kennst du deine Freunde wirklich?'),
        h('div', { class: 'hero-actions' }, latest && button('Spieleabend fortsetzen', () => open(latest), { kind: 'yellow', size: 'lg', icon: 'play' }), button('Neuer Spieleabend', () => ctx.go('neu'), { kind: latest ? 'outline' : 'yellow', size: 'lg', icon: 'plus' })),
        latest && h('p', { class: 'latest' }, `${latest.name} · ${phase(latest)}`)),
      h('div', { class: 'hero-cards', 'aria-hidden': 'true' }, h('div', { class: 'hc hc-q' }, h('span', null, '?'), h('p', null, 'Was hat Lisa geantwortet?')), h('div', { class: 'hc hc-a' }, h('span', null, '!'), h('p', null, 'Ein Alpaka. Natürlich.')))),
    webBase() && installHint(ctx),
    h('nav', { class: 'home-links', 'aria-label': 'Weitere Bereiche' },
      [['help', 'So funktioniert’s', 'Vier Schritte bis zum Spieleabend', () => ctx.go('hilfe')], ['book', 'Fragenbibliothek', `${ctx.catalog().filter((q) => q.active).length.toLocaleString('de-DE')} Fragen ansehen und ergänzen`, () => ctx.go('bibliothek')], ['upload', 'Sicherung importieren', 'Einen gesicherten Stand wiederherstellen', () => restoreFlow(ctx)]]
        .map(([ic, t, s, fn]) => h('button', { type: 'button', class: 'home-link', key: t, onClick: fn }, icon(ic, 26), h('span', null, h('strong', null, t), h('span', null, s))))),
    events.length > 0 && h('section', { class: 'narrow' }, h('h2', null, older.length ? 'Deine Spieleabende' : 'Dein Spieleabend'), h('ul', { class: 'event-list' }, events.map((e) => h('li', null, h('button', { type: 'button', class: 'event-open', key: `ev-${e.id}`, onClick: () => open(e) }, h('strong', null, e.name), h('span', null, `${phase(e)} · ${plural(e.participants.length, 'Person', 'Personen')} · erstellt am ${formatDate(e.createdAt)}`)), button(`${e.name} löschen`, () => deleteFlow(ctx, e), { icon: 'trash', kind: 'ghost', iconOnly: true, key: `del-${e.id}` }))))));
}

export async function deleteFlow(ctx, e) {
  const ok = await confirmDialog({ title: `„${e.name}“ löschen?`, danger: true, confirm: 'Endgültig löschen', text: [
    'Die App entfernt alle Teilnehmenden, Fragenpakete, Antworten, Importe und den Spielstand dieses Abends aus diesem Browser. Fragenbibliothek und Einstellungen bleiben.', __ONLINE__ && e.online?.n ? 'Der Einladungslink gilt danach nicht mehr. Alles, was dazu online liegt, wird gelöscht.' : '',
    notice('warn', 'Nicht löschen kann die App: verschickte und heruntergeladene Dateien, Nachrichten in Messengern, Sicherungen und Fragebögen auf anderen Geräten. Die müsst ihr selbst entfernen.')].filter(Boolean) });
  if (!ok) return false;
  if (__ONLINE__) leaveRound(ctx.events().find((x) => x.id === e.id));
  ctx.deleteEvent(e.id);
  if (__ONLINE__) sync();
  announce('Spieleabend gelöscht');
  ctx.go('start');
  return true;
}

export function backupDialog(ctx) {
  const scope = { event: Boolean(ctx.event), library: false };
  openDialog({ title: 'Sicherung speichern', body: (d) => [
    ctx.event && toggle(`Spieleabend „${ctx.event.name}“`, scope.event, (v) => { scope.event = v; d.refresh(); }, { key: 'b-event', hint: 'Mit Teilnehmenden, importierten Antworten und Spielstand' }),
    toggle('Fragenbibliothek', scope.library, (v) => { scope.library = v; d.refresh(); }, { key: 'b-lib', hint: 'Eigene und geänderte Fragen, Themen und Favoriten' }),
    scope.event && notice('warn', 'Die Sicherung ist nicht verschlüsselt und enthält persönliche Antworten. Öffne sie nicht in einem Texteditor, wenn du dich überraschen lassen willst.')],
  actions: (d) => [button('Abbrechen', () => d.close()), button('Speichern', async () => {
    const text = JSON.stringify(createBackup({ event: scope.event ? ctx.event : null, library: scope.library ? ctx.library : null }));
    const name = `AAG_${fileSlug(scope.event ? ctx.event.name : 'Bibliothek')}_Sicherung_${new Date().toISOString().slice(0, 10)}.json`;
    const saved = await saveFile(name, text);
    if (saved === 'cancelled') return;
    if (saved !== 'failed') { if (scope.event) ctx.ui.backedUp = true; announce(saved === 'shared' ? 'Sicherung übergeben' : 'Download der Sicherung gestartet'); d.close(); } else copyText(text).then((ok) => announce(ok ? 'Speichern nicht möglich. Die Sicherung liegt in der Zwischenablage.' : 'Sichern ist in diesem Browser nicht möglich.', ok ? 'ok' : 'error'));
  }, { kind: 'primary', icon: 'save', disabled: !scope.event && !scope.library })] });
}

export const restoreFlow = (ctx) => guarded(async () => {
  const [file] = await readFiles((await pickFiles()).slice(0, 1), LIMITS.backupBytes);
  if (!file) return;
  if (file.error) throw new Error(file.error);
  const data = readBackup(file.text);
  const existing = data.event && ctx.events().find((e) => e.id === data.event.id);
  let eventMode = 'replace'; let libraryMode = data.library ? 'replace' : 'skip';
  const hasLibrary = ctx.library.custom.length || Object.keys(ctx.library.overrides).length || ctx.library.categories.length;
  openDialog({ title: 'Sicherung wiederherstellen', body: (d) => [
    h('p', null, `Gesichert am ${formatDate(data.exportedAt, true)}.`),
    data.event && h('p', null, h('strong', null, data.event.name), ` mit ${plural(data.event.participants.length, 'Person', 'Personen')} und ${plural(Object.keys(data.event.responses).length, 'Rückgabe', 'Rückgaben')}`),
    existing && [notice('warn', `Diesen Spieleabend gibt es hier schon, mit ${plural(Object.keys(existing.responses).length, 'Rückgabe', 'Rückgaben')} (${phase(existing)}).`), radioCards('ev-mode', eventMode, [{ id: 'replace', name: 'Durch die Sicherung ersetzen', hint: 'Der jetzige Stand geht verloren.' }, { id: 'skip', name: 'Jetzigen Stand behalten' }], (v) => { eventMode = v; d.refresh(); }, { legend: 'Spieleabend' })],
    data.library && radioCards('lib-mode', libraryMode, [{ id: 'replace', name: 'Bibliothek aus der Sicherung übernehmen', hint: hasLibrary ? 'Deine jetzigen eigenen Fragen und Änderungen werden ersetzt.' : '' }, { id: 'skip', name: 'Jetzige Bibliothek behalten' }], (v) => { libraryMode = v; d.refresh(); }, { legend: 'Fragenbibliothek' })],
  actions: (d) => [button('Abbrechen', () => d.close()), button('Wiederherstellen', () => {
    if (data.library && libraryMode === 'replace') ctx.commitLibrary(data.library, { silent: true });
    const useEvent = data.event && !(existing && eventMode === 'skip');
    if (useEvent) { ctx.commit(data.event, { silent: true }); ctx.open(data.event.id); ctx.event ||= data.event; }
    d.close(); announce('Sicherung wiederhergestellt');
    if (useEvent) ctx.go(resumeRoute(data.event)); else ctx.render();
  }, { kind: 'primary' })] });
})();

export function helpView(ctx) {
  const web = Boolean(webBase()); const online = Boolean(__ONLINE__ && web);
  const step = (n, t, ...c) => h('li', null, h('h2', { class: 'h3' }, t), ...c.map((x) => h('p', null, x)));
  return h('div', { class: 'page narrow prose' }, h('h1', null, 'So funktioniert’s'),
    h('ol', { class: 'big-steps' },
      step(1, 'Abend einrichten', 'Wähle ein Profil, trage Namen ein und lass die Fragen automatisch zusammenstellen. Du siehst nur Zahlen, nicht die Fragen der anderen.'),
      online ? step(2, 'Alle einladen', 'Tippe auf „Einladung verschicken“ und schick den Link in eure WhatsApp-Gruppe. Es ist ein Link für alle. Jede Person tippt ihren Namen an und beantwortet ihre Fragen.') : web ? step(2, 'Links verschicken', 'Jede Person bekommt ihren eigenen Link. Mit „Per WhatsApp“ öffnet sich die fertige Nachricht, du wählst nur noch den Chat.') : step(2, 'Dateien verschicken', 'Jede Person bekommt ihre eigene HTML-Datei. Mit „Per WhatsApp“ gibst du sie direkt an den Chat weiter. Andere Wege wie E-Mail gehen auch. Abgeschickt wird erst, wenn du es im Chat tust.'),
      online ? step(3, 'Antworten kommen von selbst', 'Die Antworten erscheinen in deinem Spieleabend, sobald du die App offen hast. Du musst nichts kopieren. Sie bleiben auch für dich verborgen.') : web ? step(3, 'Antworten einfügen', 'Alle schicken dir ihre Antworten als Nachricht zurück. Du kopierst die Nachricht und tippst in der App auf „Antworten einfügen“. Die Antworten bleiben auch für dich verborgen.') : step(3, 'Rückgaben importieren', 'Alle schicken dir ihre Antwortdatei zurück. Du importierst sie gesammelt. Die Antworten bleiben auch für dich verborgen.'),
      step(4, 'Zusammen spielen', 'Dein Handy genügt. Leg es in die Mitte oder gebt es reihum. Eine Karte zeigt, um wen es geht. Ihr ratet laut und deckt dann auf. Es gibt keine Punkte und keine Gewinner.')),
    h('h2', null, web ? 'Wenn der Link bei jemandem nicht klappt' : 'Wenn sich die Datei auf dem Handy nicht bedienen lässt'),
    !web && h('p', null, 'Vorschauen in Messengern, Mail- und Datei-Apps führen HTML oft nicht aus. Das betrifft besonders iPhones. Diese Wege helfen:'),
    h('ul', null, !web && h('li', null, h('strong', null, 'Im Browser öffnen: '), 'Datei auf dem Gerät speichern und mit einem Browser öffnen, am einfachsten an einem Computer.'), h('li', null, h('strong', null, 'Textfragebogen: '), 'In der Vorbereitung bei der Person „Textfragebogen“ wählen. Sie füllt den Text aus und schickt ihn zurück. Du importierst ihn wie eine Datei oder fügst ihn ein.'), h('li', null, h('strong', null, 'Hier antworten: '), 'Die Person antwortet ungestört an deinem Gerät. Danach verschwindet die Eingabe.')),
    h('h2', null, 'Was mit euren Daten passiert'),
    h('ul', null, online && h('li', null, 'Damit Fragen und Antworten von selbst ankommen, liegen sie verschlüsselt in einem Online-Speicher von Google (Firebase). Google sieht, wann und von welcher Internetadresse etwas ankommt, aber nicht den Inhalt.'), online && h('li', null, 'Die Antworten kann nur dein Gerät öffnen. Die Fragen kann jede Person öffnen, die den Einladungslink hat. Schick ihn nur in eure Runde.'), online && h('li', null, 'Beendest du das Spiel oder löschst du den Spieleabend, löscht die App alles, was online liegt.'), !online && h('li', null, web ? 'Fragen und Antworten liegen nur auf euren Geräten und in euren WhatsApp-Nachrichten. Der Webserver liefert nur die App aus und bekommt davon nichts mit.' : 'Alles bleibt auf euren Geräten. Die App stellt selbst keine Internetverbindung her. Nur wenn du auf einen WhatsApp-Knopf tippst, gehen der gezeigte Text oder die Datei an WhatsApp.'), h('li', null, web ? `${online ? 'Links aus „Eigenen Link schicken“' : 'Die Links'} enthalten Fragen und Antworten und sind nicht verschlüsselt. Gib sie nicht weiter.` : 'Antwortdateien, Textfragebögen und Sicherungen sind nicht verschlüsselt. Wer die Datei öffnet, kann sie lesen.'), h('li', null, 'Die App verbirgt Antworten bis zur Aufdeckung. Das schützt vor Versehen, nicht vor gezieltem Nachsehen mit Entwicklerwerkzeugen.'), h('li', null, 'Beim Löschen verschwinden nur die Daten in dieser App. Verschickte und gespeicherte Dateien müsst ihr selbst löschen.')),
    h('h2', null, 'Speichern und Umziehen'),
    h('p', null, (web ? 'Der Stand liegt nur auf diesem Gerät. Auf dem iPhone haben Safari und die App auf dem Home-Bildschirm getrennte Speicher. Mit einer Sicherung ziehst du um.' : 'Der Stand liegt im Speicher dieses Browsers. Verschiebst oder benennst du die HTML-Datei um, wechselst den Browser oder nutzt den Privatmodus, kann er fehlen. Eine Sicherung hilft in all diesen Fällen.')),
    h('div', { class: 'stack' }, button('Sicherung speichern', () => backupDialog(ctx), { icon: 'save' }), button('Sicherung importieren', () => restoreFlow(ctx), { icon: 'upload' })),
    h('h2', null, 'Darstellung und Ton'),
    toggle('Dezente Geräusche', ctx.settings.sound, (v) => ctx.saveSettings({ sound: v }), { key: 'set-sound' }),
    toggle('Animationen reduzieren', ctx.settings.motion === 'off', (v) => ctx.saveSettings({ motion: v ? 'off' : 'auto' }), { key: 'set-motion', hint: 'Die Systemeinstellung deines Geräts wird immer beachtet.' }),
    h('p', { class: 'hint' }, logoMark(20), ' ANDERS ALS GEDACHT, Version 1.0'));
}
