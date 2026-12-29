// Einladen mit einem Link für alle und Antworten mit einem Tipp übernehmen (Web-App)
import { h } from '../ui/dom.js';
import { announce, button, field, guarded, openDialog } from '../ui/components.js';
import { formatDate, plural } from '../core/utils.js';
import { assignmentOf } from '../state/event-store.js';
import { ADULT, builtinCatalog } from '../questions/builtin-catalog.js';
import { copyText, sendText } from '../transfer/file-io.js';
import { groupLink, inviteMark, newInvite, unlockText } from '../invite/group.js';
import { analyzeBatch, commitImport, pastedEntries } from '../transfer/response-import.js';
import { act } from '../game/engine.js';
import { importDialog } from './import-dialog.js';

const listOf = (names) => (names.length > 1 ? `${names.slice(0, -1).join(', ')} und ${names.at(-1)}` : names[0]);
const missing = (ctx) => { const names = ctx.names(); return ctx.event.participants.filter((p) => p.packageId && !ctx.event.responses[p.id]).map((p) => names[p.id]); };
const outdated = (e) => Boolean(e.invite?.sentAt && e.invite.mark !== inviteMark(e));

const event18 = (e) => e.participants.some((p) => { const a = assignmentOf(e, p.id); return a && [...a.questions, ...a.replacements].some((x) => ADULT.includes(e.questionStore[x.key].category)); });
const steps = (...list) => h('ol', { class: 'invite-steps' }, list.map((t) => h('li', null, t)));
function message(ctx) {
  const e = ctx.event; const open = missing(ctx); const who = `Es ${open.length > 1 ? 'fehlen' : 'fehlt'} noch: ${listOf(open)}.`;
  const start = outdated(e) && open.length ? `Neuer Link für „${e.name}“, bitte nur noch diesen benutzen. ${who}` : e.invite.sentAt && open.length ? `Erinnerung an „${e.name}“. ${who}` : `„${e.name}“: Wie gut kennen wir uns wirklich?`;
  const adult = event18(e) ? 'Ab 18: Es sind sinnliche Fragen dabei. Überspringen ist immer okay.\n\n' : '';
  return `${start}\n\n${adult}1. Link öffnen\n2. Deinen Namen antippen\n3. Fragen beantworten\n4. Antworten hier in die Gruppe schicken\n\n${e.deadline ? `Bitte bis ${formatDate(e.deadline)}. ` : ''}Deine Antworten sind verschlüsselt. Hier kann sie niemand lesen.`;
}
const inviteDialog = (ctx) => guarded(async () => {
  const id = ctx.event.id;
  if (!ctx.event.invite) { const invite = await newInvite(); if (ctx.event?.id !== id) return; ctx.commit({ ...ctx.event, invite: ctx.event.invite || invite }, { silent: true }); }
  const link = groupLink(ctx.event, builtinCatalog().questions, ctx.categoryNames());
  const again = Boolean(ctx.event.invite.sentAt && missing(ctx).length);
  const area = h('textarea', { rows: 9, value: message(ctx), key: 'invite-text' });
  const full = () => `${area.value.trim()}\n\n${link}`;
  const done = (text) => { ctx.commit({ ...ctx.event, invite: { ...ctx.event.invite, sentAt: new Date().toISOString(), mark: inviteMark(ctx.event) } }); if (text) announce(text); };
  openDialog({ title: again ? 'Alle erinnern' : 'Alle einladen', body: [
    field('Nachricht', area, { hint: 'Der Link kommt automatisch darunter. Er ist für alle derselbe.' }),
    h('div', { class: 'stack' }, button('In WhatsApp öffnen', guarded(async () => { const r = await sendText(full()); if (r !== 'cancelled') done(r === 'copied' && 'Nachricht kopiert. Füge sie im Chat ein.'); }), { kind: 'primary', size: 'lg', icon: 'chat', key: 'invite-wa' }),
      button('Nachricht kopieren', async () => { if (await copyText(full())) done('Nachricht kopiert'); else announce('Kopieren nicht möglich', 'error'); }, { icon: 'copy' })),
    h('p', { class: 'hint' }, 'Wähle in WhatsApp eure Gruppe aus.')],
  actions: (d) => [button('Schließen', () => d.close())] });
})();

/** Übernimmt eindeutige Antworten sofort. Gibt es etwas zu klären, öffnet sich die Übersicht. */
export async function takeText(ctx, raw) {
  const id = ctx.event.id; const { text, sealed, foreign } = await unlockText(ctx.event, raw);
  if (ctx.event?.id !== id) return;
  if (sealed && foreign === sealed && !/#a=/.test(text)) throw new Error('Diese Antworten gehören nicht zu diesem Spieleabend oder wurden nicht vollständig kopiert.');
  if (!/#a=/.test(text)) { importDialog(ctx, null, text); return; }
  const entries = analyzeBatch(ctx.event, pastedEntries(text));
  if (entries.some((e) => ['error', 'conflict'].includes(e.state))) { importDialog(ctx, null, text); return; }
  const chosen = entries.filter((e) => e.selected); const names = ctx.names();
  if (!chosen.length) { announce('Diese Antworten sind schon da.'); ctx.render(); return; }
  const before = ctx.event; let next = commitImport(ctx.event, entries);
  if (next.session) next = act(next, ctx.catalog(), 'resync');
  ctx.undo = { event: before, label: `Antworten von ${listOf(chosen.map((e) => names[e.participantId]))} übernommen.` };
  ctx.ui.fresh = chosen.map((e) => e.participantId); ctx.commit(next); ctx.ui.fresh = null;
  announce(`${listOf(chosen.map((e) => names[e.participantId]))} ${chosen.length > 1 ? 'sind' : 'ist'} dabei${foreign ? `. ${plural(foreign, 'fremde Nachricht', 'fremde Nachrichten')} übergangen.` : ''}`);
}
const paste = (ctx) => guarded(async () => {
  let text = '';
  try { text = await navigator.clipboard.readText(); } catch { importDialog(ctx); return; }
  if (!/#[axy]=[A-Za-z0-9]/.test(text)) { importDialog(ctx); announce('In der Zwischenablage sind keine Antworten.', 'error'); return; }
  await takeText(ctx, text);
})();

export function invitePanel(ctx) {
  const e = ctx.event; if (!e.participants.some((p) => p.packageId)) return null;
  const open = missing(ctx); const sent = Boolean(e.invite?.sentAt); const stale = sent && open.length > 0 && outdated(e);
  const send = (label, kind) => button(label, () => inviteDialog(ctx), { kind, size: sent ? undefined : 'lg', icon: 'chat', key: 'invite' });
  const take = button('Antworten einfügen', () => paste(ctx), { kind: stale ? 'secondary' : 'primary', icon: 'copy', key: 'take' });
  if (!sent) return h('section', { class: 'invite-panel', 'aria-label': 'Einladung' }, h('h2', null, 'So geht’s'), steps('Du schickst einen Link in eure WhatsApp-Gruppe.', 'Alle beantworten ihre Fragen und schicken die Antworten in die Gruppe.', 'Du kopierst die Antworten und fügst sie hier ein.'), send('Einladung verschicken', 'primary'));
  if (!open.length) return h('section', { class: 'invite-panel', 'aria-label': 'Einladung' }, h('h2', null, 'Alle haben geantwortet'), h('div', { class: 'invite-actions' }, button('Geänderte Antworten einfügen', () => paste(ctx), { icon: 'copy', key: 'take' })));
  return h('section', { class: 'invite-panel', 'aria-label': 'Einladung' }, h('h2', null, `Es ${open.length > 1 ? 'fehlen' : 'fehlt'} noch ${open.length > 3 ? plural(open.length, 'Person', 'Personen') : listOf(open)}`),
    stale ? h('p', null, 'Seit der Einladung gibt es neue Fragen oder Personen. Schick den Link noch einmal, der alte passt nicht mehr für alle.') : steps('Halte in WhatsApp eine Antwort gedrückt.', 'Tippe auf „Kopieren“.', 'Tippe hier auf „Antworten einfügen“.'),
    h('div', { class: 'invite-actions' }, stale ? [send('Neuen Link schicken', 'primary'), take] : [take, send('Alle erinnern', 'secondary')]));
}
export const invitedState = (e, p) => (e.invite?.sentAt && p.packageId && !e.responses[p.id] && !p.problem ? { key: 'sent', label: 'Eingeladen', hint: 'Antwort fehlt noch' } : null);
