// Einstieg der Hauptanwendung: Navigation und Rahmen
import { h, mount, focusHeading } from '../ui/dom.js';
import { icon, logoMark } from '../ui/icons.js';
import { announce, button, notice, saveStatus } from '../ui/components.js';
import { createContext } from './context.js';
import { backupDialog, helpView, homeView, resumeRoute } from './home.js';
import { newEventView, setupView } from './setup.js';
import { dashboardView } from './dashboard.js';
import { importDialog } from './import-dialog.js';
import { libraryView } from './library.js';
import { gameSetupView, gameView, reviewView, stopClock } from './game.js';
import { packageFor } from '../state/event-store.js';
import { createParticipantApp } from '../participant/app.js';
import { draftFromResponse, validateDraft } from '../participant/draft.js';
import { analyzeBatch, commitImport } from '../transfer/response-import.js';
import { act } from '../game/engine.js';

const root = document.getElementById('app');
let ctx = null;

const NEEDS_EVENT = ['abend', 'einrichten', 'spielstart', 'spiel', 'rueckblick', 'erfassen'];

function header(route) {
  const link = (path, label, ic) => h('a', { href: `#/${path}`, key: `nav-${path}`, 'aria-current': route === path ? 'page' : undefined }, icon(ic, 20), h('span', null, label));
  const status = h('span', null, saveStatus(ctx.storage.status));
  return h('header', { class: 'top' }, h('a', { class: 'brand', href: '#/start', key: 'brand', 'aria-label': 'ANDERS ALS GEDACHT, Startseite' }, logoMark(36), h('span', null, 'Anders als gedacht')),
    h('nav', { 'aria-label': 'Hauptnavigation' }, ctx.event && link('abend', 'Spieleabend', 'group'), link('bibliothek', 'Fragen', 'book'), link('hilfe', 'Hilfe', 'help')), ctx.event && status);
}

let capture = null; // hält die laufende private Erfassung über Neuzeichnungen hinweg
function captureScreen(pid) {
  const pkg = packageFor(ctx.event, pid, ctx.categoryNames());
  if (!pkg) { ctx.go('abend'); return; }
  if (capture === pid) return;
  capture = pid;
  const leave = () => { capture = null; const s = ctx.event.session; root.replaceChildren(); ctx.go(s && s.status !== 'finished' ? 'spiel' : 'abend'); };
  const stored = ctx.event.captureDrafts[pid];
  const draft = stored && validateDraft(pkg, stored) ? stored : draftFromResponse(pkg, ctx.event.responses[pid]);
  draft.stage = 'welcome';
  root.replaceChildren();
  createParticipantApp(root, pkg, { storage: ctx.storage, mode: 'host', initialDraft: draft,
    onDraft: (d) => ctx.commit({ ...ctx.event, captureDrafts: { ...ctx.event.captureDrafts, [pid]: d } }, { silent: true }), onExit: leave,
    onSubmit: (response) => {
      const [entry] = analyzeBatch(ctx.event, [{ name: 'Private Eingabe', text: JSON.stringify(response) }]);
      if (entry.state === 'error') { announce(entry.text, 'error'); leave(); return; }
      let next = ctx.event;
      if (entry.state !== 'duplicate') next = commitImport(next, [{ ...entry, selected: true }]);
      const { [pid]: _, ...rest } = next.captureDrafts;
      next = { ...next, captureDrafts: rest };
      if (next.session) next = act(next, ctx.catalog(), 'resync');
      ctx.undo = null;
      ctx.commit(next, { silent: true });
      leave();
      announce('Danke! Die Antworten sind gespeichert und verborgen.');
    } });
  focusHeading(root);
}

function render(navigated = false) {
  const [route, arg] = ctx.route();
  const e = ctx.event;
  if (NEEDS_EVENT.includes(route) && !e) { ctx.go('start'); return; }
  if (route === 'spiel' && (!e.session || e.session.status === 'finished')) { ctx.go(e.session ? 'rueckblick' : 'spielstart'); return; }
  if (route === 'spielstart' && e.session) { ctx.go(resumeRoute(e)); return; }
  if (route === 'rueckblick' && e.session?.status !== 'finished') { ctx.go(e.session ? 'spiel' : 'abend'); return; }
  document.body.dataset.route = route;
  if (route !== 'spiel') { stopClock(); if (document.fullscreenElement) document.exitFullscreen().catch(() => {}); }
  if (route === 'erfassen') { captureScreen(arg); return; }
  capture = null;
  if (route === 'spiel') { mount(root, gameView(ctx)); document.title = `${e.name} · ANDERS ALS GEDACHT`; if (navigated) root.querySelector('[data-focus]')?.focus({ preventScroll: true }); return; }

  const views = { start: homeView, neu: newEventView, einrichten: (c) => setupView(c, Math.min(4, Math.max(1, Number(arg) || 1))), abend: dashboardView, spielstart: gameSetupView, rueckblick: reviewView, bibliothek: libraryView, hilfe: helpView };
  const view = views[route] || homeView;
  // Aufgeklappte Bereiche beim Neuzeichnen derselben Ansicht erhalten
  const open = navigated ? [] : [...root.querySelectorAll('main details[open] > summary')].map((s) => s.textContent);
  const offline = !ctx.storage.available || ctx.storage.status === 'full';
  mount(root, h('a', { class: 'skip-link', href: '#main', onClick: (x) => { x.preventDefault(); document.getElementById('main').focus(); } }, 'Zum Inhalt springen'), header(route),
    h('main', { id: 'main', tabindex: '-1' }, offline && h('div', { class: 'page-notice' }, notice('warn', h('p', null, ctx.storage.available ? 'Der Browserspeicher ist voll. Neue Änderungen sind nicht gesichert.' : 'Dieser Browser speichert hier nichts. Alles funktioniert, geht aber beim Schließen verloren. Sichere deinen Stand als Datei.'), button('Sicherung speichern', () => backupDialog(ctx), { size: 'sm', icon: 'save' }))),
      ctx.problems.length > 0 && h('div', { class: 'page-notice' }, notice('warn', h('p', null, 'Gespeicherte Daten waren beschädigt und wurden nicht geladen. Eine Sicherung hilft beim Wiederherstellen.'), button('Verstanden', () => { ctx.problems.length = 0; ctx.render(); }, { size: 'sm' }))), view(ctx)));
  if (!navigated) root.querySelectorAll('main details').forEach((d) => { if (open.includes(d.querySelector('summary').textContent)) d.open = true; });
  document.title = `${root.querySelector('h1')?.textContent.replace(/([a-z])(als|gedacht)/g, '$1 $2') || 'Start'} · ANDERS ALS GEDACHT`;
  if (route === 'start') document.title = 'ANDERS ALS GEDACHT';
  if (navigated) focusHeading(root.querySelector('main'));
}

/** Darstellungsfehler (z. B. durch beschädigte Spielstände) nicht als leere Seite enden lassen */
function safeRender(navigated) {
  try { render(navigated); } catch (error) {
    capture = null;
    mount(root, h('main', { class: 'page narrow' }, h('h1', null, 'Diese Ansicht ließ sich nicht öffnen'), h('p', null, 'Deine Daten sind noch da. Geh zurück zum Start oder speichere vorsichtshalber eine Sicherung.'), h('div', { class: 'stack' }, button('Zur Startseite', () => { ctx.event = null; location.hash = '#/start'; safeRender(true); }, { kind: 'primary' }), ctx.event && button('Sicherung speichern', () => backupDialog(ctx)))));
    // Nur der technische Fehlertyp, niemals Inhalte
    console.error('AAG-Darstellungsfehler:', error?.name, error?.stack?.split('\n')[1]?.trim());
  }
}

ctx = createContext(safeRender);
window.addEventListener('hashchange', () => { document.querySelectorAll('dialog[open]').forEach((d) => d.close()); safeRender(true); });
ctx.storage.onStatus(() => { const el = root.querySelector('.save-status'); if (el) el.replaceWith(saveStatus(ctx.storage.status)); });
// Dateien, die neben der Ablagefläche landen, sollen die App nicht verlassen
window.addEventListener('dragover', (e) => e.preventDefault());
window.addEventListener('drop', (e) => { e.preventDefault(); if (ctx.route()[0] === 'abend' && !document.querySelector('dialog[open]') && e.dataTransfer.files.length) importDialog(ctx, [...e.dataTransfer.files]); });
safeRender(false);
