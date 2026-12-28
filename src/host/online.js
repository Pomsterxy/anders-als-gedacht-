// Online-Übergabe in der gastgebenden App: Einladung, stiller Abgleich, Aufräumen.
import { h } from '../ui/dom.js';
import { icon } from '../ui/icons.js';
import { announce, button, field, guarded, notice, openDialog } from '../ui/components.js';
import { formatDate, plural } from '../core/utils.js';
import { builtinCatalog } from '../questions/builtin-catalog.js';
import { copyText, sendText } from '../transfer/file-io.js';
import { eraseRound, fetchAnswers, newRound, publish, roundUrl, takeAnswers } from '../online/round.js';
import { importDialog } from './import-dialog.js';

const EVERY = 20000;
let ctx = null; let running = null; let stale = false; let state = { kind: 'idle', at: null };
const listOf = (names) => (names.length > 1 ? `${names.slice(0, -1).join(', ')} und ${names.at(-1)}` : names[0]);
const patch = (more) => ctx.commit({ ...ctx.event, online: { ...ctx.event.online, ...more } }, { silent: true });
const mayImport = (e) => !e.session || e.session.status === 'paused';

export function startOnline(context) {
  ctx = context;
  const wake = () => { if (document.visibilityState === 'visible') sync(); };
  document.addEventListener('visibilitychange', wake); window.addEventListener('online', wake); setInterval(wake, EVERY);
  // Neues erst zeichnen, wenn kein Dialog und keine Eingabe gestört wird
  document.addEventListener('close', () => setTimeout(repaint, 0), true); document.addEventListener('focusout', () => setTimeout(repaint, 0));
  wake();
}
const statusText = () => ({ idle: 'Antworten erscheinen hier von selbst.', busy: 'Suche nach neuen Antworten …', ok: `Zuletzt geprüft um ${state.at?.toLocaleTimeString('de-DE', { hour: '2-digit', minute: '2-digit' })} Uhr`, offline: 'Keine Verbindung. Die App versucht es weiter.', error: 'Der Online-Speicher antwortet gerade nicht. Die App versucht es weiter.' }[state.kind]);
function setState(kind) { state = { kind, at: kind === 'ok' ? new Date() : state.at }; const el = document.querySelector('.online-status'); if (el) el.textContent = statusText(); }
function repaint() {
  if (!stale || document.querySelector('dialog[open]') || document.activeElement?.matches('input, textarea, select')) return;
  if (['abend', 'start', 'spielstart', 'spiel'].includes(ctx.route()[0])) ctx.render();
  stale = false; ctx.ui.fresh = null;
}

/** Ein Durchlauf zur Zeit: aufräumen, Änderungen übertragen, Antworten abholen */
export function sync() { running ||= work().finally(() => { running = null; }); return running; }
async function work() {
  await cleanUp();
  const id = ctx.event?.id; const o = ctx.event?.online;
  if (!o?.n) return;
  if (ctx.event.session?.status === 'finished') { leaveRound(ctx.event); ctx.commit({ ...ctx.event, online: null }, { silent: true }); await cleanUp(); return; }
  if (!mayImport(ctx.event)) return;
  const same = () => ctx.event?.id === id && ctx.event.online?.id === o.id;
  setState('busy');
  try {
    const change = await publish(ctx.event, builtinCatalog().questions, ctx.categoryNames());
    if (!same()) return;
    if (!change) { ctx.commit({ ...ctx.event, online: null }, { silent: true }); stale = true; repaint(); announce('Der Einladungslink gilt nicht mehr. Bitte lade neu ein.', 'error'); return; }
    if (change.n) patch(change);
    const got = await fetchAnswers(ctx.event.online);
    if (!same() || !mayImport(ctx.event)) return;
    if (got.ids.length) {
      const { event, arrived } = takeAnswers(ctx.event, got, ctx.catalog());
      const waiting = event.online.waiting.length > ctx.event.online.waiting.length;
      ctx.undo = null; ctx.commit(event, { silent: true });
      if (arrived.length || waiting) { ctx.ui.fresh = arrived; stale = true; repaint(); }
      if (arrived.length) { const names = ctx.names(); announce(`${listOf(arrived.map((p) => names[p]))} ${arrived.length > 1 ? 'haben' : 'hat'} geantwortet`); }
    }
    setState('ok');
  } catch (e) { setState(e.kind === 'offline' ? 'offline' : 'error'); }
}

/** Runde zum Löschen vormerken; klappt es gerade nicht, folgt der nächste Versuch beim nächsten Abgleich. */
export function leaveRound(event) {
  if (!event?.online?.n) return;
  const { id, secret } = event.online;
  ctx.saveSettings({ onlineCleanup: [...(ctx.settings.onlineCleanup || []).filter((x) => x.id !== id), { id, secret }] });
}
async function cleanUp() {
  for (const o of ctx.settings.onlineCleanup || []) {
    try { await eraseRound(o); } catch { continue; }
    ctx.saveSettings({ onlineCleanup: ctx.settings.onlineCleanup.filter((x) => x.id !== o.id) });
  }
}

/* ---------- Einladen ---------- */
const missing = () => { const names = ctx.names(); return ctx.event.participants.filter((p) => p.packageId && !ctx.event.responses[p.id]).map((p) => names[p.id]); };
function message() {
  const e = ctx.event; const due = e.deadline ? ` bis ${formatDate(e.deadline)}` : ''; const open = missing();
  return e.online.sharedAt && open.length
    ? `Kleine Erinnerung an „${e.name}“: Es ${open.length > 1 ? 'fehlen' : 'fehlt'} noch ${listOf(open)}. Tippt auf den Link, wählt euren Namen und antwortet${due}.`
    : `Hallo zusammen! Für „${e.name}“ gibt es für jeden ein paar Fragen. Tippt auf den Link, wählt euren Namen und antwortet${due}. Ihr könnt jede Frage überspringen.`;
}
const invite = guarded(async () => {
  const id = ctx.event.id;
  if (running) await running;
  if (ctx.event?.id !== id) return;
  if (!ctx.event.online) ctx.commit({ ...ctx.event, online: await newRound() }, { silent: true });
  const change = await publish(ctx.event, builtinCatalog().questions, ctx.categoryNames());
  if (ctx.event?.id !== id) return;
  if (!change) { ctx.commit({ ...ctx.event, online: null }); throw new Error('Der alte Einladungslink gilt nicht mehr. Tippe noch einmal, dann entsteht ein neuer.'); }
  if (change.n) patch(change);
  shareDialog();
});
function shareDialog() {
  const again = Boolean(ctx.event.online.sharedAt && missing().length);
  const area = h('textarea', { rows: 5, value: message(), key: 'invite-text' });
  const full = () => `${area.value.trim()}\n\n${roundUrl(ctx.event.online)}`;
  const done = (text) => { patch({ sharedAt: new Date().toISOString() }); stale = true; if (text) announce(text); };
  openDialog({ title: again ? 'Alle erinnern' : 'Alle einladen', body: [
    field('Nachricht', area, { hint: 'Der Link kommt automatisch darunter. Es ist derselbe für alle.' }),
    h('div', { class: 'stack' }, button('In WhatsApp öffnen', guarded(async () => { const r = await sendText(full()); if (r !== 'cancelled') done(r === 'copied' && 'Nachricht kopiert. Füge sie im Chat ein.'); }), { kind: 'primary', size: 'lg', icon: 'chat', key: 'invite-wa' }),
      button('Nachricht kopieren', async () => { if (await copyText(full())) done('Nachricht kopiert'); else announce('Kopieren nicht möglich', 'error'); }, { icon: 'copy' })),
    h('p', { class: 'hint' }, 'Am einfachsten schickst du die Nachricht in eure Gruppe.')],
  actions: (d) => [button('Schließen', () => d.close())] });
}

export function onlinePanel() {
  const e = ctx.event; const o = e.online; const names = ctx.names(); const open = missing();
  if (!e.participants.some((p) => p.packageId)) return null;
  const invited = Boolean(o?.sharedAt);
  const main = (label) => { const b = button(label, async () => { b.disabled = true; try { await invite(); } finally { b.disabled = false; } }, { kind: open.length ? 'primary' : 'secondary', size: invited ? undefined : 'lg', icon: 'chat', key: 'invite' }); return b; };
  return h('section', { class: 'online-panel', 'aria-label': 'Einladung' },
    !invited ? [h('h2', null, 'Lade alle mit einem Link ein'), h('p', null, 'Schick ihn in eure Gruppe. Jede Person tippt ihren Namen an und antwortet. Ihre Antworten erscheinen hier von selbst.'), main('Einladung verschicken')]
      : [h('h2', null, open.length ? `Es ${open.length > 1 ? 'fehlen' : 'fehlt'} noch ${open.length > 3 ? plural(open.length, 'Person', 'Personen') : listOf(open)}` : 'Alle haben geantwortet'), h('p', { class: 'hint online-status', role: 'status' }, statusText()), h('div', { class: 'online-actions' }, main(open.length ? 'Alle erinnern' : 'Einladung noch einmal zeigen'), button('Jetzt prüfen', sync, { icon: 'swap', key: 'check-now' }))],
    o?.waiting.length > 0 && notice('warn', h('p', null, 'Für eine Person kamen zwei verschiedene Antworten an. Entscheide, welche gilt.'), button('Ansehen', () => { const text = o.waiting.map((c) => `#a=${c}`).join('\n'); patch({ waiting: [] }); stale = true; importDialog(ctx, null, text); }, { size: 'sm' })));
}
export const invitedState = (e, p) => (e.online?.sharedAt && p.packageId ? { key: 'sent', label: 'Eingeladen', hint: 'Antwort fehlt noch' } : null);
