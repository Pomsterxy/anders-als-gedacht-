// Geführte Einrichtung in vier Schritten
import { h } from '../ui/dom.js';
import { icon } from '../ui/icons.js';
import { announce, avatar, button, confirmDialog, field, guarded, notice, radioCards } from '../ui/components.js';
import { PROFILES } from '../core/config.js';
import { INTENSITIES, LIMITS } from '../core/schemas.js';
import { plural } from '../core/utils.js';
import * as E from '../state/event-store.js';
import { ADULT } from '../questions/builtin-catalog.js';
import { checkFeasibility } from '../questions/generator.js';
import { gameSettings, intensityFields, numberInput, questionSettings } from './settings-form.js';

const STEPS = ['Stil', 'Personen', 'Fragen', 'Prüfen'];

export function newEventView(ctx) {
  let name = ''; let deadline = '';
  return h('div', { class: 'page narrow' }, h('h1', null, 'Was für ein Abend wird es?'), h('p', { class: 'lead' }, 'Wähle ein Profil. Alles lässt sich später anpassen.'),
    h('div', { class: 'row' }, field('Name des Abends', h('input', { type: 'text', maxlength: LIMITS.eventName, placeholder: 'Zum Beispiel: Silvester bei Jana', key: 'ev-name', onInput: (e) => { name = e.target.value; } }), { optional: true }),
      field('Rückgabe bis', h('input', { type: 'date', key: 'ev-deadline', onChange: (e) => { deadline = e.target.value; } }), { optional: true })),
    h('div', { class: 'profiles' }, Object.entries(PROFILES).map(([id, p]) => h('button', { type: 'button', class: `profile profile-${id}`, key: `profile-${id}`, onClick: () => { const e = E.createEvent({ name, deadline, profile: id }); ctx.commit(e, { silent: true }); ctx.open(e.id); ctx.event ||= e; ctx.ui.expert = id === 'custom'; ctx.go('einrichten/2'); } },
      icon(p.icon, 30), h('strong', null, p.name), h('span', { class: 'profile-claim' }, p.claim), h('span', { class: 'profile-text' }, p.description), h('span', { class: 'profile-meta' }, `${p.prep.count} Fragen · Stufe ${p.prep.minIntensity} bis ${p.prep.maxIntensity}`)))));
}

export function setupView(ctx, step) {
  const e = ctx.event;
  const go = (n) => ctx.go(`einrichten/${n}`);
  const updateConfig = (patch) => ctx.commit({ ...e, config: { ...e.config, ...patch } });
  const updateGame = (patch) => ctx.commit({ ...ctx.event, gameSettings: { ...ctx.event.gameSettings, ...patch } });
  const n = e.participants.length;
  const check = checkFeasibility(ctx.catalog(), e.config, n);
  const issues = () => check.issues.map((i) => notice(i.level === 'error' ? 'error' : i.level === 'warn' ? 'warn' : 'info', i.text));
  const nav = (back, next, label = 'Weiter', disabled) => h('div', { class: 'wizard-nav' }, back ? button('Zurück', back, { icon: 'back' }) : h('span'), button(label, next, { kind: 'primary', size: 'lg', disabled, icon: 'next', after: true, key: 'wizard-next' }));

  const pages = {
    1: () => [h('h1', null, 'Stil des Abends'),
      h('div', { class: 'row' }, field('Name des Abends', h('input', { type: 'text', maxlength: LIMITS.eventName, value: e.name, key: 'ev-name', onChange: (x) => ctx.commit({ ...e, name: x.target.value.trim() || e.name }) })), field('Rückgabe bis', h('input', { type: 'date', value: e.deadline, key: 'ev-deadline', onChange: (x) => ctx.commit({ ...ctx.event, deadline: x.target.value }) }), { optional: true })),
      radioCards('profile', e.profile, Object.entries(PROFILES).map(([id, p]) => ({ id, name: p.name, hint: p.description, icon: p.icon })), async (id) => {
        if (await confirmDialog({ title: `Zu „${PROFILES[id].name}“ wechseln?`, text: 'Fragen- und Spieleinstellungen werden auf dieses Profil gesetzt. Personen bleiben erhalten.', confirm: 'Wechseln' })) ctx.commit(E.applyProfile(ctx.event, id)); else ctx.render();
      }, { legend: 'Profil' }), nav(null, () => go(2))],
    2: () => {
      const input = h('input', { type: 'text', maxlength: LIMITS.name, placeholder: 'Name', key: 'add-name', autocomplete: 'off', 'aria-label': 'Name der Person', enterkeyhint: 'done' });
      const add = guarded((x) => { x?.preventDefault(); const names = input.value.split(/[,;\n]/).map((s) => s.trim()).filter(Boolean); if (!names.length) throw new Error('Bitte gib einen Namen ein.'); let next = ctx.event; for (const name of names) next = E.addParticipant(next, name); input.value = ''; ctx.commit(next); });
      const names = ctx.names(); const initials = ctx.initials();
      return [h('h1', null, 'Wer spielt mit?'), h('p', { class: 'lead' }, 'Ab zwei Personen. Spielst du selbst mit, trag dich auch ein.'),
        h('form', { class: 'add-row', onSubmit: add }, input, button('Hinzufügen', null, { type: 'submit', icon: 'plus' })), h('p', { class: 'hint' }, 'Mehrere Namen mit Komma trennen. Mehr als den Namen braucht die App nicht.'),
        n ? h('ul', { class: 'people' }, e.participants.map((p) => h('li', null, avatar(p, initials[p.id]), h('input', { type: 'text', class: 'name-edit', value: p.name, maxlength: LIMITS.name, key: `name-${p.id}`, 'aria-label': `Name von ${names[p.id]}`, onChange: guarded((x) => { try { ctx.commit(E.renameParticipant(ctx.event, p.id, x.target.value)); } catch (err) { ctx.render(); throw err; } }) }), names[p.id] !== p.name && h('span', { class: 'tag' }, names[p.id]), button(`${names[p.id]} entfernen`, () => removeFlow(ctx, p.id), { icon: 'x', iconOnly: true, kind: 'ghost', key: `rm-${p.id}` })))) : h('div', { class: 'empty' }, icon('group', 36), h('p', null, 'Noch niemand eingetragen.')),
        nav(() => go(1), () => go(3), n < 2 ? `Noch ${plural(2 - n, 'Person', 'Personen')} nötig` : 'Weiter', n < 2)];
    },
    3: () => {
      const c = e.config;
      return [h('h1', null, 'Welche Fragen?'),
        h('div', { class: 'segmented', role: 'group', 'aria-label': 'Umfang der Einstellungen' }, button('Einfach', () => { ctx.ui.expert = false; ctx.render(); }, { pressed: !ctx.ui.expert, kind: 'seg' }), button('Experte', () => { ctx.ui.expert = true; ctx.render(); }, { pressed: Boolean(ctx.ui.expert), kind: 'seg' })),
        h('div', { class: 'panel' }, field('Fragen pro Person', numberInput(c.count, (v) => updateConfig({ count: v }), { min: 1, max: LIMITS.questionsPerPackage, key: 'count' }), { hint: `Ungefähr ${Math.max(1, Math.round(c.count * 0.6))} Minuten zum Ausfüllen (grobe Schätzung)` }),
          radioCards('distribution', c.distribution, [{ id: 'mixed', name: 'Gemischt', hint: 'Ein Teil gemeinsam, der Rest persönlich' }, { id: 'identical', name: 'Alle dieselben', hint: 'Ideal für Gruppenvergleiche' }, { id: 'individual', name: 'Alle verschiedene', hint: 'Mehr Abwechslung, keine Gruppenvergleiche' }], (v) => updateConfig({ distribution: v }), { legend: 'Verteilung' }),
          c.distribution === 'mixed' && field('Anteil gemeinsamer Fragen in Prozent', numberInput(c.sharedPct, (v) => updateConfig({ sharedPct: v }), { min: 0, max: 100, by: 5, key: 'shared' }), { hint: `Das sind ${check.shared} von ${c.count} Fragen.` }),
          h('h2', { class: 'h3' }, 'Intensität'), intensityFields(c, updateConfig)),
        ctx.ui.expert && [h('h2', null, 'Fragenauswahl'), questionSettings(ctx, c, updateConfig), h('h2', null, 'Spielablauf'), h('p', { class: 'hint' }, 'Diese Werte kannst du auch direkt vor dem Spiel und in jeder Pause ändern.'), gameSettings(ctx, e.gameSettings, updateGame)],
        issues(), nav(() => go(2), () => go(4))];
    },
    4: () => {
      const c = e.config;
      const total = Object.values(c.categoryWeights).reduce((a, b) => a + b, 0);
      const missing = e.participants.filter((p) => !p.packageId);
      const adult = ADULT.some((id) => c.categoryWeights[id] > 0);
      const create = guarded(async () => {
        if (adult && !(await confirmDialog({ title: 'Sind alle mindestens 18?', text: ['Dieser Abend enthält sinnliche Fragen. Lade nur Erwachsene ein, die Lust darauf haben.', 'Jede Person kann Fragen überspringen, eine Grenze setzen oder das Thema ganz ausschließen.'], confirm: 'Ja, alle sind 18 oder älter' }))) return;
        const { event, report } = E.createPackages(ctx.event, ctx.catalog(), missing.map((p) => p.id));
        ctx.commit(event, { silent: true });
        if (report.shortages.length) announce('Einige Pakete sind kleiner als gewünscht, weil passende Fragen fehlen.', 'error');
        else announce(report.overlaps ? `Fertig. ${plural(report.overlaps, 'individuelle Frage kommt', 'individuelle Fragen kommen')} mehrfach vor, weil der Pool knapp ist.` : 'Fragen zusammengestellt');
        ctx.go('abend');
      });
      return [h('h1', null, 'Alles richtig?'),
        h('dl', { class: 'summary' }, [['Abend', e.name], ['Personen', Object.values(ctx.names()).join(', ')], ['Fragen pro Person', `${c.count}, davon ${check.shared} gemeinsame`], ['Intensität', `${INTENSITIES[c.minIntensity].name} bis ${INTENSITIES[c.maxIntensity].name}`], ['Passende Fragen im Bestand', String(check.themes)], ['Punkte und Gewinner', 'gibt es nicht']].map(([k, v]) => h('div', null, h('dt', null, k), h('dd', null, v)))),
        h('h2', { class: 'h3' }, 'Erwartete Themenmischung'),
        h('ul', { class: 'mix' }, ctx.categories().filter((x) => c.categoryWeights[x.id] > 0).sort((a, b) => c.categoryWeights[b.id] - c.categoryWeights[a.id]).map((x) => { const pct = Math.round((c.categoryWeights[x.id] / total) * 100); return h('li', null, h('span', null, x.name), h('span', { class: 'bar', 'aria-hidden': 'true' }, h('span', { style: { width: `${pct}%` } })), h('span', { class: 'pct' }, `${pct} %`)); })),
        issues(), !missing.length && notice('info', 'Alle Personen haben schon Fragen. Neue Fragen für einzelne Personen erstellst du in der Vorbereitung.'),
        nav(() => go(3), missing.length ? create : () => ctx.go('abend'), missing.length ? (missing.length === n ? 'Fragen zusammenstellen' : `Fragen für ${plural(missing.length, 'neue Person', 'neue Personen')} erstellen`) : 'Zur Vorbereitung', missing.length > 0 && (!check.ok || n < 2))];
    },
  };
  return h('div', { class: 'page narrow' }, h('ol', { class: 'stepper', 'aria-label': 'Schritte' }, STEPS.map((s, i) => h('li', { class: i + 1 === step ? 'is-now' : i + 1 < step ? 'is-done' : '', 'aria-current': i + 1 === step ? 'step' : undefined }, h('span', null, i + 1 < step ? icon('check', 16) : i + 1), s))), pages[step]());
}

export async function removeFlow(ctx, pid) {
  const p = E.participantOf(ctx.event, pid);
  const name = ctx.names()[pid];
  if (p.packageId) {
    const ok = await confirmDialog({ title: `${name} entfernen?`, danger: true, confirm: 'Entfernen', text: [`Das Fragenpaket${ctx.event.responses[pid] ? ' und die importierten Antworten' : ''} von ${name} werden aus der App gelöscht. Eine später zurückgeschickte Datei lässt sich dann nicht mehr zuordnen.`, ...(Object.values(ctx.event.assignments).some((a) => a.roster?.includes(pid)) ? ['In anderen Fragebögen kann der Name weiterhin zur Auswahl stehen. Antworten, die auf diese Person zeigen, werden nicht gespielt.'] : [])] });
    if (!ok) return;
  }
  ctx.commit(E.removeParticipant(ctx.event, pid));
}
