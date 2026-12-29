// Spielvorbereitung, Spielfläche und Rückblick
import { webBase } from '../transfer/link.js';
import { cardBurst } from '../ui/motion.js';
import { h } from '../ui/dom.js';
import { icon, logoMark } from '../ui/icons.js';
import { announce, avatar, button, confirmDialog, field, notice, openDialog, toggle } from '../ui/components.js';
import { play } from '../ui/audio.js';
import { ACTIONS, PROFILES } from '../core/config.js';
import { INTENSITIES, LIMITS, MODULES, unitFor } from '../core/schemas.js';
import { clone, formatDuration, plural } from '../core/utils.js';
import { act, availability, heartbeat, playedEntries, stateOf, summary, timerNow, whyUnavailable } from '../game/engine.js';
import { cardView, groupLimits } from '../game/cards.js';
import { answeredCount } from '../state/event-store.js';
import { importDialog } from './import-dialog.js';
import { captureFlow } from './dashboard.js';
import { backupDialog, deleteFlow } from './home.js';
import { gameSettings, limitFields } from './settings-form.js';

export function gameSetupView(ctx) {
  const e = ctx.event; const av = availability(e, ctx.catalog()); const g = e.gameSettings;
  const update = (patch) => ctx.commit({ ...ctx.event, gameSettings: { ...ctx.event.gameSettings, ...patch } });
  const ready = e.participants.filter((p) => answeredCount(e.responses[p.id]));
  const missing = e.participants.filter((p) => !answeredCount(e.responses[p.id]));
  const names = ctx.names();
  const playable = av.prepared.some((c) => g.roundWeights[c.module] > 0);
  return h('div', { class: 'page narrow' }, h('h1', null, 'Bereit für den Abend?'), h('p', { class: 'lead' }, `${plural(av.answers, 'Antwort', 'Antworten')} von ${plural(ready.length, 'Person', 'Personen')} liegen bereit. Die App verrät keine davon.`),
    missing.length > 0 && notice('info', h('p', null, `Ohne Rückgabe: ${missing.map((p) => names[p.id]).join(', ')}. Sie raten mit und können in jeder Pause nachreichen.`)),
    h('div', { class: 'panel' }, h('h2', { class: 'h3' }, 'Spielprofil'), h('div', { class: 'chips' }, Object.entries(PROFILES).filter(([id]) => id !== 'custom').map(([id, p]) => button(p.name, () => { update({ ...clone(p.game), timeLimitMin: g.timeLimitMin, cardLimit: g.cardLimit }); announce(`Spielmischung „${p.name}“ übernommen`); }, { icon: p.icon, key: `gp-${id}` })))),
    limitFields(g, update), h('h2', null, 'Feineinstellungen'), gameSettings(ctx, g, update, { availability: av.byModule }),
    !playable && notice('error', av.answers ? 'Mit den gewählten Rundentypen gibt es keine vorbereitete Karte. Erhöhe das Gewicht eines möglichen Rundentyps.' : 'Es liegen noch keine spielbaren Antworten vor.'),
    h('div', { class: 'wizard-nav' }, button('Zurück', () => ctx.go('abend'), { icon: 'back' }), button('Spiel starten', () => { ctx.commit(act(ctx.event, ctx.catalog(), 'start', { avoid: ctx.seen() }), { silent: true }); play('special'); ctx.go('spiel'); }, { kind: 'primary', size: 'lg', icon: 'play', disabled: !playable })));
}

/** Rechnet mit Layoutmaßen, weil die Drehanimation die sichtbaren Maße kurz verfälscht. */
function showReveal() {
  const stage = document.querySelector('.stage'); const box = stage?.querySelector('.reveal[data-focus]');
  if (!box) return;
  // In niedrigen Fenstern scrollt die ganze Spielfläche unter einer festen Fußleiste
  const game = stage.closest('.game');
  const whole = getComputedStyle(game).overflowY === 'auto';
  const scroller = whole ? game : stage;
  const top = box.offsetTop - (whole ? 0 : stage.offsetTop);
  const room = scroller.clientHeight - (whole ? game.querySelector('.g-foot').offsetHeight : 0);
  scroller.scrollTop = Math.max(0, Math.min(top - 12, top + box.offsetHeight + 16 - room));
}

/* ---------- Spielfläche ---------- */
let clockTimer = null;
export function stopClock() { clearInterval(clockTimer); clockTimer = null; }

export function gameView(ctx) {
  const e = ctx.event; const s = e.session; const state = stateOf(e);
  const names = ctx.names(); const initials = ctx.initials();
  const person = (id) => e.participants.find((p) => p.id === id);
  const nameTag = (id) => h('strong', { class: 'who', style: { '--person': person(id)?.color || '#ddd' } }, names[id] || 'Jemand');
  const segs = (list) => list.map((x) => (x.person ? nameTag(x.person) : x.text));
  const fill = (text, ids) => text.split(/(\{\d\})/).map((t) => (/^\{\d\}$/.test(t) ? nameTag(ids[Number(t[1])]) : t));

  /** Führt eine Aktion aus und fokussiert danach den Karteninhalt für Vorlesehilfen. */
  const does = (type, payload = {}, sound) => {
    const next = act(ctx.event, ctx.catalog(), type, { serial: ctx.event.session.serial, ...payload });
    if (next === ctx.event) return false;
    ctx.ui.anim = type;
    ctx.commit(next);
    const now = stateOf(next);
    if (sound) play(next.session.current?.kind === 'talk' && type !== 'reveal' && next.session.current.action ? 'special' : sound);
    if (now === 'review') ctx.go('rueckblick');
    else document.querySelector('[data-focus]')?.focus({ preventScroll: true });
    // Auflösung sichtbar machen, auch wenn sie auf kleinen Bildschirmen unter dem Rand beginnt
    if (type === 'reveal') showReveal(); else { document.querySelector('.stage')?.scrollTo(0, 0); document.querySelector('.game')?.scrollTo(0, 0); }
    return true;
  };

  const played = playedEntries(s).length;
  const clock = h('span', { class: 'g-clock' });
  const paintClock = () => { const t = timerNow(ctx.event.session); clock.textContent = formatDuration(t.activeMs); };
  paintClock();
  stopClock();
  clockTimer = setInterval(() => { if (!ctx.event?.session || !document.contains(clock)) { stopClock(); return; } paintClock(); if (ctx.event.session.timer.running) ctx.commit(heartbeat(ctx.event), { silent: true }); }, 10000);

  let content; let main = null; let tools = [];
  if (state === 'paused') content = pausePanel();
  else if (state === 'choose') content = choosePanel();
  else if (state === 'limit') content = limitPanel();
  else if (state === 'exhausted') content = exhaustedPanel();
  else {
    const inHistory = state === 'history';
    const card = inHistory ? s.history[s.view].card : s.current;
    const view = cardView(e, card, { revealed: inHistory || s.phase === 'revealed', hint: s.hint });
    content = cardPanel(view, card, inHistory);
    if (inHistory) main = button('Zur aktuellen Karte', () => does('forward', { toCurrent: true }), { kind: 'yellow', size: 'xl', key: 'main' });
    else if (state === 'hidden' || state === 'hint') main = button(card.module === 'anonymous' ? 'Person aufdecken' : card.module === 'compare' ? 'Antworten aufdecken' : 'Antwort aufdecken', () => does('reveal', {}, 'reveal'), { kind: 'yellow', size: 'xl', key: 'main', icon: 'eye' });
    else main = button('Nächste Karte', () => does('next', {}, 'card'), { kind: 'yellow', size: 'xl', key: 'main', icon: 'next', after: true });
    const canBack = s.history.slice(0, inHistory ? s.view : undefined).some((x) => x.result === 'played');
    tools = [button('Zurück', () => does('back'), { kind: 'dark', icon: 'back', disabled: !canBack, key: 'g-back' }),
      !inHistory && view.hintAvailable && ['hidden', 'hint'].includes(state) && button('Hilfe', () => does('hint'), { kind: 'dark', icon: 'bulb', disabled: s.hint, key: 'g-hint' }),
      !inHistory && ['hidden', 'hint', 'spontaneous'].includes(state) && button('Überspringen', () => does('skip', {}, 'card'), { kind: 'dark', icon: 'skip', key: 'g-skip' })];
  }

  function guessLine(view) {
    if (view.kind !== 'answer' || !view.mode || view.module === 'compare') return null;
    const g = view.guesserIds;
    if (view.mode === 'turn' && g[0]) return h('p', { class: 'guess' }, nameTag(g[0]), ' rät.');
    if (view.mode === 'duel' && g.length === 2) return h('p', { class: 'guess' }, nameTag(g[0]), ' und ', nameTag(g[1]), ' vergleichen ihre Vermutungen.');
    if (view.mode === 'group') return h('p', { class: 'guess' }, 'Beratet euch und einigt euch auf einen Tipp.');
    return h('p', { class: 'guess' }, 'Alle geben einen Tipp ab.');
  }

  function cardPanel(view, card, inHistory) {
    const m = view.action ? { icon: { all_in: 'group', role_swap: 'swap', mind_reading: 'eye', opinion_duel: 'split', tell_more: 'chat', brave_choice: 'exclaim', perspective: 'mask', common_ground: 'plus', topic_change: 'flag', surprise: 'spark' }[view.action] } : MODULES[view.module];
    const prompt = view.action === 'topic_change' ? `Neues Thema: ${ctx.categoryName(card.boost)}` : view.prompt;
    const text = view.promptSegments ? segs(view.promptSegments) : prompt;
    const length = (view.promptSegments ? view.promptSegments.map((x) => x.text || names[x.person] || '').join('') : prompt).length;
    return h('article', { class: `g-card mod-${view.action ? 'action' : view.module} ${view.revealed ? 'is-revealed' : ''} ${ctx.ui.anim === 'next' || ctx.ui.anim === 'skip' || ctx.ui.anim === 'start' ? 'is-new' : ''}` },
      h('div', { class: 'g-type' }, icon(m.icon, 22), h('span', null, view.surprise ? `Überraschung: ${view.title}` : view.title), inHistory && h('span', { class: 'tag' }, 'Rückschau')),
      h('div', { class: 'g-question', tabindex: '-1', 'data-focus': !view.revealed || view.kind === 'talk' || inHistory ? true : undefined },
        view.leadSegments ? h('p', { class: 'g-lead' }, segs(view.leadSegments)) : view.lead && h('p', { class: 'g-lead' }, view.lead),
        h('h1', { class: length > 170 ? 'len-l' : length > 90 ? 'len-m' : '' }, text),
        view.module === 'compare' && !view.revealed && h('p', { class: 'g-people' }, view.personIds.map((id) => h('span', { class: 'person-chip' }, avatar(person(id), initials[id], 'sm'), names[id])))),
      view.kind === 'talk' && view.options && h('div', { class: 'g-options is-two' }, view.options.map((o) => h('div', { class: 'g-option' }, o))),
      view.instruction && h('p', { class: 'g-instruction' }, fill(view.instruction, view.personIds)),
      view.module === 'anonymous' && h('div', { class: 'reveal is-static' }, answerBody(view.answers[0], view.question, view)),
      !view.revealed && guessLine(view), view.hint && !view.revealed && hintBox(view.hint),
      view.kind === 'answer' && (view.revealed ? revealed(view) : view.module !== 'anonymous' && h('div', { class: 'flap', 'aria-hidden': 'true' }, h('span', null, '?'))));
  }

  function hintBox(x) {
    const body = x.type === 'options' ? h('ul', { class: 'g-options' }, x.items.map((o) => h('li', { class: 'g-option' }, o)))
      : x.type === 'scale' ? h('p', null, `Von ${x.min} (${x.minLabel}) bis ${x.max} (${x.maxLabel})`) : x.type === 'range' ? h('p', null, `Zwischen ${x.min.toLocaleString('de-DE')} und ${x.max.toLocaleString('de-DE')} · ${x.unit}`)
        : h('p', { class: 'g-people' }, x.ids.map((id) => h('span', { class: 'person-chip' }, avatar(person(id), initials[id], 'sm'), names[id])));
    return h('div', { class: 'g-hint', role: 'status' }, h('p', { class: 'g-lead' }, { options: 'Diese Möglichkeiten gab es:', scale: 'Diese Skala gab es:', range: 'Möglicher Bereich:', persons: 'Zur Auswahl stehen:' }[x.type]), body);
  }

  function answerBody(a, q, view) {
    if (a.withdrawn) return h('p', { class: 'withdrawn' }, 'Diese Antwort wurde zurückgezogen.');
    switch (q.answerType) {
      case 'single_choice': case 'dilemma': case 'multi_choice': {
        const on = [a.value].flat();
        return h('ul', { class: `g-options ${q.answerType === 'dilemma' ? 'is-two' : ''}` }, q.options.map((o) => h('li', { class: `g-option ${on.includes(o.id) ? 'is-chosen' : 'is-other'}` }, on.includes(o.id) && icon('check', 24), h('span', null, o.label), on.includes(o.id) && h('span', { class: 'sr' }, ' (gewählt)'))));
      }
      case 'scale': return h('div', { class: 'g-scale' }, h('p', { class: 'big' }, a.value, h('small', null, ` von ${q.max}`)), scaleTrack(q, [{ value: a.value, label: view.personIds?.[0] ? initials[view.personIds[0]] : '', color: person(view.personIds?.[0])?.color }]));
      case 'number': return h('p', { class: 'big' }, a.value.toLocaleString('de-DE'), h('small', null, ` ${unitFor(a.value, q.unit)}`));
      case 'ranking': return h('ol', { class: 'g-rank' }, a.value.map((id) => h('li', null, q.options.find((o) => o.id === id).label)));
      case 'person': return h('p', { class: 'big' }, nameTag(a.value));
      default: return h('p', { class: `g-text ${a.text.length > 160 ? 'len-l' : a.text.length > 60 ? 'len-m' : ''}` }, a.text);
    }
  }
  function scaleTrack(q, marks) {
    const seen = {};
    const highest = Math.max(1, ...marks.map((x) => marks.filter((y) => y.value === x.value).length));
    return h('div', { class: 'track-wrap', style: { '--highest': highest }, 'aria-hidden': 'true' }, h('div', { class: 'track' }, marks.map((x) => { seen[x.value] = (seen[x.value] || 0) + 1; return h('span', { class: 'marker', style: { '--at': `${((x.value - q.min) / (q.max - q.min)) * 100}%`, '--stack': seen[x.value] - 1, '--person': x.color || '#FFC857' } }, x.label || x.value); })), h('div', { class: 'ends' }, h('span', null, q.minLabel), h('span', null, q.maxLabel)));
  }

  function revealed(view) {
    const compare = view.module === 'compare';
    return h('div', { class: `reveal type-${view.question.answerType} ${ctx.ui.anim === 'reveal' ? 'is-fresh' : ''}`, tabindex: '-1', 'data-focus': state === 'revealed' ? true : undefined },
      view.module === 'anonymous' ? h('div', { class: 'author' }, h('p', null, 'Das war'), avatar(person(view.authorId), initials[view.authorId], 'xl'), h('p', { class: 'big' }, names[view.authorId] || 'jemand, der nicht mehr dabei ist'))
        : compare ? [view.question.answerType === 'scale' && scaleTrack(view.question, view.answers.filter((a) => !a.withdrawn).map((a) => ({ value: a.value, label: initials[a.pid], color: person(a.pid)?.color }))),
          h('ul', { class: 'g-compare' }, view.answers.map((a) => h('li', { style: { '--person': person(a.pid)?.color || '#ddd' } }, avatar(person(a.pid), initials[a.pid]), h('div', null, h('h2', null, names[a.pid] || 'Nicht mehr dabei'), h('p', null, a.withdrawn ? 'Antwort zurückgezogen' : a.text), a.reason && h('p', { class: 'reason' }, `„${a.reason}“`)))))]
          : answerBody(view.answers[0], view.question, view),
      !compare && (view.reason || view.answers[0].reason) && h('p', { class: 'reason' }, h('span', { class: 'sr' }, 'Begründung: '), `„${view.reason || view.answers[0].reason}“`), view.discussion && h('p', { class: 'discussion' }, icon('chat', 22), h('span', null, view.discussion)));
  }

  /* ---------- Sonderzustände ---------- */
  function choosePanel() {
    const av = availability(e, ctx.catalog(), s);
    const count = {}; for (const c of av.prepared) if ((e.gameSettings.roundWeights[c.module] || 0) > 0) for (const id of c.subjectIds) (count[id] ||= new Set()).add(c.refs[0].inst);
    return h('div', { class: 'g-panel' }, h('h1', { tabindex: '-1', 'data-focus': true }, 'Um wen geht es als Nächstes?'), h('div', { class: 'choose' }, e.participants.map((p) => h('button', { type: 'button', key: `ch-${p.id}`, disabled: !count[p.id], style: { '--person': p.color }, onClick: () => does('choose', { pid: p.id }, 'card') }, avatar(p, initials[p.id], 'lg'), h('strong', null, names[p.id]), h('span', null, count[p.id] ? 'Karten vorhanden' : 'Keine Karte mehr')))), button('Zufällig weiter', () => does('choose', {}, 'card'), { kind: 'yellow', size: 'lg', icon: 'spark' }));
  }
  function limitPanel() {
    const time = s.limitReason === 'time';
    return h('div', { class: 'g-panel' }, h('h1', { tabindex: '-1', 'data-focus': true }, time ? 'Die geplante Zeit ist um' : 'Das war die letzte geplante Karte'), h('p', { class: 'lead' }, 'Unterhaltet euch in Ruhe zu Ende. Wie soll es weitergehen?'),
      h('div', { class: 'stack' }, time ? button('15 Minuten verlängern', () => does('extend', { minutes: 15 }, 'card'), { kind: 'yellow', size: 'lg' }) : button('10 Karten verlängern', () => does('extend', { cards: 10 }, 'card'), { kind: 'yellow', size: 'lg' }), button('Ohne Limit weiterspielen', () => does('extend', {}, 'card'), { kind: 'dark', size: 'lg' }), button('Spiel beenden', () => does('finish'), { kind: 'dark', size: 'lg', icon: 'flag' })));
  }
  function exhaustedPanel() {
    const av = availability(e, ctx.catalog(), s); const talk = av.pool.length + av.custom.length; const off = av.prepared.length;
    return h('div', { class: 'g-panel' }, h('h1', { tabindex: '-1', 'data-focus': true }, off ? 'Keine Karte passt zur aktuellen Mischung' : 'Alle vorbereiteten Karten sind gespielt'), h('p', { class: 'lead' }, off ? `${plural(av.answers, 'Antwort ist', 'Antworten sind')} noch ungespielt, aber die passenden Rundentypen sind ausgeschaltet.` : 'Gespielte Antworten wiederholt die App nicht. Ihr könnt mit spontanen Fragen weitermachen oder den Abend beenden.'),
      h('div', { class: 'stack' }, off > 0 && button('Mischung anpassen', mixDialog, { kind: 'yellow', size: 'lg', icon: 'sliders' }), off > 0 && button('Weiter', () => does('next', {}, 'card'), { kind: 'dark', size: 'lg', icon: 'next' }), talk > 0 && button('Spontane Frage ziehen', () => does('fill', {}, 'card'), { kind: off ? 'dark' : 'yellow', size: 'lg', icon: 'bolt' }), button('Rückgabe nachträglich importieren', () => importDialog(ctx), { kind: 'dark', size: 'lg', icon: 'upload' }), button('Spiel beenden', () => does('finish'), { kind: 'dark', size: 'lg', icon: 'flag' })));
  }
  function pausePanel() {
    const missing = e.participants.filter((p) => !e.responses[p.id] && p.packageId);
    return h('div', { class: 'g-panel' }, h('h1', { tabindex: '-1', 'data-focus': true }, 'Pause'), h('p', { class: 'lead' }, `${plural(played, 'Karte', 'Karten')} gespielt. Die Spielzeit steht.`),
      h('div', { class: 'stack' }, button('Weiterspielen', () => does('resume'), { kind: 'yellow', size: 'xl', icon: 'play', key: 'main' }), button(webBase() ? 'Antworten einfügen' : 'Rückgaben importieren', () => importDialog(ctx), { kind: 'dark', size: 'lg', icon: 'upload' }),
        missing.length > 0 && button('Jemand möchte hier antworten', () => captureChooser(), { kind: 'dark', size: 'lg', icon: 'lock' }), button('Mischung anpassen', mixDialog, { kind: 'dark', size: 'lg', icon: 'sliders' }), button('Vorbereitung öffnen', () => ctx.go('abend'), { kind: 'dark', size: 'lg', icon: 'group' }), button('Sicherung speichern', () => backupDialog(ctx), { kind: 'dark', size: 'lg', icon: 'save' }), button('Spiel beenden', finishGame, { kind: 'dark', size: 'lg', icon: 'flag' })));
  }

  /* ---------- Dialoge ---------- */
  function captureChooser() {
    const d = openDialog({ title: 'Wer möchte antworten?', body: [h('div', { class: 'menu-list' }, e.participants.filter((p) => p.packageId).map((p) => button(names[p.id], () => { d.close(); captureFlow(ctx, p.id); }, { kind: 'menu', icon: e.responses[p.id] ? 'check' : 'pen', key: `cap-${p.id}` })))] });
  }
  function mixDialog() {
    openDialog({ title: 'Mischung anpassen', wide: true, body: (d) => { const av = availability(ctx.event, ctx.catalog(), ctx.event.session); const update = (patch) => { ctx.commit({ ...ctx.event, gameSettings: { ...ctx.event.gameSettings, ...patch } }); keepOpen(d); }; return [h('p', { class: 'hint' }, 'Änderungen gelten ab der nächsten Karte.'), gameSettings(ctx, ctx.event.gameSettings, update, { availability: av.byModule })]; }, actions: (d) => [button('Fertig', () => d.close(), { kind: 'primary' })] });
  }
  // Aufgeklappte Gruppen nach einer Änderung offen halten
  function keepOpen(d) { const open = [...d.element.querySelectorAll('details')].map((x) => x.open); d.refresh(); d.element.querySelectorAll('details').forEach((x, i) => { x.open = open[i]; }); }
  async function finishGame() { if (await confirmDialog({ title: 'Spiel beenden?', text: 'Danach kommt ein kurzer Rückblick. Ihr könnt von dort aus auch weiterspielen.', confirm: 'Beenden' })) { does('finish'); requestAnimationFrame(() => cardBurst(document.querySelector('.review .tally'))); } }
  function liveDialog() {
    const area = h('textarea', { rows: 3, maxlength: LIMITS.customQuestion, key: 'live-q' }); const { cap } = groupLimits(e); const max = cap; let level = 1; let now = true;
    const d = openDialog({ title: 'Eigene Frage für die Runde', body: [field('Frage', area), max > 1 && field('Wie persönlich?', h('select', { key: 'live-level', onChange: (x) => { level = Number(x.target.value); } }, Array.from({ length: max }, (_, i) => h('option', { value: i + 1 }, INTENSITIES[i + 1].name)))), toggle('Direkt als nächste Karte', true, (v) => { now = v; }, { key: 'live-now' })], actions: () => [button('Abbrechen', () => d.close()), button('Hinzufügen', () => { if (!does('live', { text: area.value, intensity: level })) { announce('Bitte schreibe eine Frage mit mindestens 5 Zeichen.', 'error'); return; } d.close(); if (now && ctx.event.session.status === 'active') does('special', { module: 'custom' }, 'special'); announce('Frage aufgenommen'); }, { kind: 'primary' })] });
  }
  function personDialog() {
    const av = availability(e, ctx.catalog(), s);
    const d = openDialog({ title: 'Um wen soll es gehen?', body: [h('p', { class: 'hint' }, 'Eine noch verdeckte Karte wird dabei übersprungen.'), h('div', { class: 'menu-list' }, e.participants.map((p) => button(names[p.id], () => { d.close(); if (!does('person', { pid: p.id }, 'card')) announce('Dafür gibt es keine passende Karte mehr.', 'error'); }, { kind: 'menu', icon: 'point', disabled: !av.prepared.some((c) => c.subjectIds.includes(p.id) && e.gameSettings.roundWeights[c.module] > 0), key: `pd-${p.id}` })))] });
  }
  function specialDialog() {
    const av = availability(e, ctx.catalog(), s);
    const swappable = s.phase === 'revealed' || s.history.some((x) => x.result === 'played' && x.card.subjectIds?.length);
    const run = (payload) => { d.close(); if (!does('special', payload, 'special')) announce('Diese Runde ist gerade nicht möglich.', 'error'); };
    const d = openDialog({ title: 'Runde wählen', wide: true, body: [h('p', { class: 'hint' }, 'Eine noch verdeckte Karte wird dabei übersprungen.'), h('h3', null, 'Rundentypen'), h('div', { class: 'menu-list two' }, Object.entries(MODULES).map(([id, m]) => h('button', { type: 'button', class: 'home-link', disabled: !av.byModule[id], key: `sp-${id}`, onClick: () => run({ module: id }) }, icon(m.icon, 24), h('span', null, h('strong', null, m.name), h('span', null, av.byModule[id] ? m.hint : whyUnavailable(e, id)))))),
      h('h3', null, 'Aktionskarten'), h('div', { class: 'menu-list two' }, Object.entries(ACTIONS).map(([id, a]) => h('button', { type: 'button', class: 'home-link', disabled: id === 'role_swap' && !swappable, key: `sa-${id}`, onClick: () => run({ action: id }) }, icon('spark', 24), h('span', null, h('strong', null, a.name), h('span', null, id === 'role_swap' && !swappable ? 'Geht, sobald die erste Personenkarte gespielt ist.' : a.hint)))))] });
  }
  function menu() {
    const full = document.fullscreenElement;
    const item = (label, ic, fn, o) => button(label, () => { d.close(); fn(); }, { kind: 'menu', icon: ic, ...o });
    const playing = state !== 'paused';
    const free = !['paused', 'history', 'choose', 'limit', 'exhausted'].includes(state);
    const d = openDialog({ title: 'Spielmenü', cls: 'dialog-menu', body: [h('div', { class: 'menu-list' },
      free && item('Runde wählen', 'spark', specialDialog), free && item('Person wechseln', 'group', personDialog), item('Eigene Frage eingeben', 'pen', liveDialog, { disabled: state === 'history' }), item('Mischung anpassen', 'sliders', mixDialog), playing && item('Pause', 'pause', () => does('pause')),
      document.fullscreenEnabled && item(full ? 'Vollbild verlassen' : 'Vollbild', 'full', () => (full ? document.exitFullscreen() : document.documentElement.requestFullscreen()).catch(() => announce('Vollbild ist hier nicht möglich.', 'error'))),
      item(ctx.settings.sound ? 'Ton ausschalten' : 'Ton einschalten', ctx.settings.sound ? 'mute' : 'sound', () => { ctx.saveSettings({ sound: !ctx.settings.sound }); announce(ctx.settings.sound ? 'Ton an' : 'Ton aus'); }), item('Spiel beenden', 'flag', finishGame)),
    h('div', { class: 'size-row' }, h('span', null, 'Schriftgröße'), button('Kleiner', () => ctx.saveSettings({ textScale: Math.max(0.8, Math.round((ctx.settings.textScale - 0.1) * 10) / 10) }), { icon: 'minus', iconOnly: true, key: 'ts-minus' }), button('Größer', () => ctx.saveSettings({ textScale: Math.min(1.6, Math.round((ctx.settings.textScale + 0.1) * 10) / 10) }), { icon: 'plus', iconOnly: true, key: 'ts-plus' }))] });
  }

  const root = h('div', { class: `game is-${state}` }, h('header', { class: 'g-head' }, h('div', { class: 'g-brand' }, logoMark(34), h('span', null, e.name)), h('p', { class: 'g-info' }, h('span', null, plural(played, 'Karte', 'Karten')), clock), h('div', { class: 'g-buttons' }, state !== 'paused' && button('Pause', () => does('pause'), { kind: 'dark', icon: 'pause', iconOnly: true, key: 'g-pause' }), button('Spielmenü', menu, { kind: 'dark', icon: 'menu', iconOnly: true, key: 'g-menu' }))),
    h('main', { class: 'stage', id: 'main' }, content), main && h('footer', { class: 'g-foot' }, main, h('div', { class: 'g-tools' }, tools)));
  // Klasse für die Ein-Mal-Animation nach dem Zeichnen verbrauchen
  queueMicrotask(() => { ctx.ui.anim = null; });
  return root;
}

export function reviewView(ctx) {
  const e = ctx.event; const x = summary(e);
  const LABEL = { ...Object.fromEntries(Object.entries(MODULES).map(([k, m]) => [k, m.short])), action: 'Aktionskarten' };
  const stat = (n, l) => h('div', null, h('dt', null, l), h('dd', null, n));
  return h('div', { class: 'page narrow review' }, h('h1', null, 'Das war euer Abend'), h('p', { class: 'lead' }, x.cards ? 'Keine Punkte, keine Gewinner. Nur ein paar neutrale Zahlen.' : 'Ihr habt keine Karte gespielt.'),
    h('dl', { class: 'tally' }, stat(x.cards, x.cards === 1 ? 'Karte gespielt' : 'Karten gespielt'), stat(x.players, 'Personen dabei'), stat(formatDuration(x.activeMs), 'Spielzeit'), x.pausedMs >= 60000 && stat(formatDuration(x.pausedMs), 'Pausen'), stat(x.special, 'Spezialrunden'), stat(x.talk, 'Spontanrunden')),
    x.cards > 0 && h('p', { class: 'hint' }, `Rundentypen: ${Object.entries(x.modules).map(([k, n]) => `${LABEL[k]} ${n}`).join(' · ')}. Übersprungen: ${x.skipped}.`),
    h('div', { class: 'stack' }, button('Doch weiterspielen', () => { ctx.commit(act(ctx.event, ctx.catalog(), 'reopen'), { silent: true }); ctx.go('spiel'); }, { icon: 'play' }), button('Neuer Spieleabend', () => ctx.go('neu'), { icon: 'plus' })),
    h('section', { class: 'panel' }, h('h2', { class: 'h3' }, 'Antworten jetzt löschen'), h('p', null, 'Die Antworten waren nur für diesen Abend gedacht. Entferne sie mit allen anderen Daten dieses Abends aus der App. Eure Fragenbibliothek bleibt.'), button('Spieleabend löschen', () => deleteFlow(ctx, e), { kind: 'danger', icon: 'trash' })));
}
