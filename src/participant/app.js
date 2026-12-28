// Teilnehmeranwendung. Läuft in der eigenständigen Datei und – identisch – als private Erfassung am Gastgebergerät.
import { h, mount, focusHeading } from '../ui/dom.js';
import { icon, logoMark } from '../ui/icons.js';
import { answerInput } from '../ui/answer-input.js';
import { announce, button, confirmDialog, field, guarded, notice, openDialog, radioCards, saveStatus, toggle } from '../ui/components.js';
import { INTENSITIES, LIMITS } from '../core/schemas.js';
import { fileSlug, formatDate, plural } from '../core/utils.js';
import { copyText, download, openWhatsapp, pickFiles, readFiles, sendText, shareable, shareFile } from '../transfer/file-io.js';
import { answerUrl, encodeAnswers } from '../transfer/link.js';
import { cardBurst } from '../ui/motion.js';

/** Jedes Thema hat seine eigene Kartenfarbe */
const CARD_COLORS = { alltag: '#FFC857', humor: '#F39AB9', dilemmata: '#A98EF2', hypothetisch: '#8DBEEA', persoenlichkeit: '#7FD1C7', freundschaft: '#FFAE7A', kindheit: '#F7D98A', reisen: '#6FC3DF', werte: '#B7A5E8', zukunft: '#8FD6A8', gefuehle: '#F2A0A0', gruppe: '#FFC857' };
import * as D from './draft.js';

/** mode: 'file' (eigene Datei), 'link' (Web-App über einen Link) oder 'host' (Gastgebergerät). submit: schickt Antworten direkt ab. */
export function createParticipantApp(root, pkg, { storage, mode = 'file', initialDraft = null, onDraft, onSubmit, onExit, submit = null, sent = false, onSwitch = null }) {
  const key = `draft:${pkg.packageId}`;
  const items = D.itemsById(pkg);
  const host = mode === 'host'; const link = mode === 'link';
  let draft = initialDraft || D.createDraft(pkg);
  let view = draft.stage;
  let partial = null; // angefangene Rangfolge
  let exported = null;
  let timer = null;
  let restored = false;
  let dirtyExport = false; let sending = false;
  let deal = ''; // Richtung, aus der die nächste Karte kommt

  if (!host) {
    const saved = storage.read(key);
    if (saved.value && D.validateDraft(pkg, saved.value)) { draft = saved.value; view = draft.stage; restored = view !== 'welcome'; }
    if (saved.corrupt || (saved.value && !D.validateDraft(pkg, saved.value))) setTimeout(() => announce('Der gespeicherte Stand war beschädigt. Der Fragebogen beginnt von vorn.', 'error'), 300);
  }

  const status = h('div', { class: 'p-status' });
  const paintStatus = () => status.replaceChildren(host ? h('span', { class: 'save-status is-saved' }, icon('lock', 16), h('span', null, 'Private Eingabe')) : saveStatus(storage.status));
  if (!host) storage.onStatus(paintStatus);

  function persist() {
    clearTimeout(timer); timer = null;
    draft.stage = view === 'done' ? 'finish' : view;
    if (host) onDraft?.(draft); else storage.write(key, draft);
    paintStatus();
  }
  const persistSoon = () => { if (!host) storage.markUnsaved(); clearTimeout(timer); timer = setTimeout(persist, 350); };
  const flush = () => { if (timer) persist(); };
  const beforeUnload = (e) => { flush(); if (!host && dirtyExport && !storage.available) { e.preventDefault(); e.returnValue = ''; } };
  window.addEventListener('pagehide', flush);
  window.addEventListener('beforeunload', beforeUnload);

  if (sent && view === 'finish' && D.buildResponse(pkg, draft).draft.revision === draft.revision) { exported = { sent: true }; view = 'done'; }

  function set(next, { silent } = {}) { draft = next; dirtyExport = true; persistSoon(); if (!silent) render(); }
  function go(next) { view = next; partial = null; persist(); render(); focusHeading(root); if (next === 'done') cardBurst(root.querySelector('.p-hero')); }
  const visible = () => draft.slots.map((s, i) => ({ s, i })).filter((x) => x.s.current);

  /* ---------- Rahmen ---------- */
  function shell(content, footer) {
    const p = D.progress(draft);
    return [
      h('header', { class: 'p-head' }, h('div', { class: 'p-brand' }, logoMark(32), h('div', null, h('strong', null, pkg.eventName), h('span', null, `Fragebogen für ${pkg.participantName}`))), status,
        view !== 'welcome' && h('div', { class: 'deck', role: 'progressbar', 'aria-valuemin': 0, 'aria-valuemax': p.total, 'aria-valuenow': p.answered + p.skipped, 'aria-label': `${p.answered + p.skipped} von ${p.total} Fragen bearbeitet` }, deckCards())),
      h('main', { class: 'p-main', id: 'main' }, content),
      footer && h('footer', { class: 'p-foot' }, footer),
    ];
  }

  /** Eine kleine Karte pro Frage: beantwortet, ausgelassen, offen; die aktuelle ragt heraus */
  const cardState = (s, i) => `is-${D.answerOf(draft, s.current).status}${view === 'questions' && i === draft.index ? ' is-now' : ''}`;
  const deckCards = () => visible().map(({ s, i }) => h('span', { class: cardState(s, i) }));
  function paintProgress() {
    const bar = root.querySelector('.deck'); if (!bar) return;
    const p = D.progress(draft); const n = p.answered + p.skipped;
    bar.setAttribute('aria-valuenow', n); bar.setAttribute('aria-label', `${n} von ${p.total} Fragen bearbeitet`);
    visible().forEach(({ s, i }, at) => { if (bar.children[at]) bar.children[at].className = cardState(s, i); });
  }

  /* ---------- Begrüßung ---------- */
  function comfortForm(state, repaint) {
    const levels = [1, 2, 3, 4].filter((l) => l >= pkg.intensity.min && l <= pkg.intensity.max);
    return [
      h('fieldset', { class: 'plain' }, h('legend', null, 'Wie persönlich darf es werden?'),
        radioCards('comfort', state.maxIntensity, levels.map((l) => ({ id: l, name: l === levels[0] && levels.length > 1 ? `Nur ${INTENSITIES[l].name.toLowerCase()}` : `Bis „${INTENSITIES[l].name}“`, hint: INTENSITIES[l].hint })), (v) => { state.maxIntensity = v; repaint(); })),
      h('details', { class: 'more' }, h('summary', null, 'Themen ausschließen'),
        h('p', { class: 'hint' }, 'Abgewählte Themen kommen in deinem Fragebogen nicht vor. Die App zeigt niemandem an, was du ausgeschlossen hast.'),
        h('div', { class: 'checks' }, Object.entries(pkg.categories).map(([id, name]) => toggle(name, !state.excludedCategories.includes(id), (on) => { state.excludedCategories = on ? state.excludedCategories.filter((c) => c !== id) : [...state.excludedCategories, id]; }, { key: `cat-${id}` })))),
    ];
  }
  const comfortState = { maxIntensity: draft.comfort.maxIntensity, excludedCategories: [...draft.comfort.excludedCategories] };
  function saveComfort(state) {
    const { draft: next, result } = D.applyComfort(pkg, draft, state);
    draft = next; dirtyExport = true;
    if (result.replaced || result.blocked) announce([result.replaced && plural(result.replaced, 'Frage ersetzt', 'Fragen ersetzt'), result.blocked && plural(result.blocked, 'Frage entfällt', 'Fragen entfallen')].filter(Boolean).join(', '));
  }

  function welcome() {
    return shell([
      h('div', { class: 'p-hero' }, h('h1', null, `Hallo ${pkg.participantName}!`), h('p', null, `Bei „${pkg.eventName}“ raten alle, was du geantwortet hast. Dafür brauchen wir deine Antworten auf ${plural(draft.slots.length, 'Frage', 'Fragen')}.`), pkg.deadline && h('p', { class: 'deadline' }, icon('clock', 18), ` Bitte zurück bis ${formatDate(pkg.deadline)}`)),
      h('ul', { class: 'facts' }, h('li', null, icon('skip', 20), 'Du kannst jede Frage überspringen, tauschen oder später zurückziehen.'), h('li', null, icon('eye', 20), host ? 'Deine Antworten erscheinen erst im Spiel, wenn sie bewusst aufgedeckt werden.' : 'Alle hören deine Antworten erst beim Spieleabend.'),
        h('li', null, icon('lock', 20), host ? 'Danach verschwindet deine Eingabe. Andere Antworten siehst du hier nicht.' : submit ? 'Deine Antworten werden erst abgeschickt, wenn du am Ende darauf tippst. Lesen kann sie nur das Gerät der gastgebenden Person.' : link ? 'Alles bleibt auf deinem Gerät, bis du deine Antworten am Ende selbst verschickst.' : 'Alles bleibt auf deinem Gerät, bis du die Antwortdatei selbst verschickst. Sie ist nicht verschlüsselt.')),
      comfortForm(comfortState, render),
      onSwitch && h('p', null, button(`Ich bin nicht ${pkg.participantName}`, onSwitch, { kind: 'ghost', size: 'sm', icon: 'swap', key: 'switch' })),
    ], [button('Los geht’s', () => { saveComfort(comfortState); draft.index = visible()[0]?.i ?? 0; deal = 'deal-next'; go('questions'); }, { kind: 'primary', size: 'lg', icon: 'next', after: true })]);
  }

  /* ---------- Frage ---------- */
  function step(delta) {
    const list = visible();
    const at = list.findIndex((x) => x.i === draft.index) + delta;
    partial = null;
    if (at >= list.length) return go('own');
    if (at < 0) return go('welcome');
    draft.index = list[at].i;
    deal = delta > 0 ? 'deal-next' : 'deal-back';
    return go('questions');
  }

  function question() {
    const list = visible();
    if (!list.length) return shell([h('h1', null, 'Keine Fragen übrig'), notice('info', 'Mit deiner aktuellen Grenze passt keine Frage aus diesem Paket. Das ist völlig in Ordnung: Du kannst sie ändern oder trotzdem abgeben und beim Spiel mitraten.')], [button('Grenze ändern', comfortDialog, { icon: 'sliders' }), button('Weiter', () => go('own'), { kind: 'primary' })]);
    if (!draft.slots[draft.index]?.current) draft.index = list[0].i;
    const id = draft.slots[draft.index].current;
    const { q } = items.get(id);
    const a = D.answerOf(draft, id);
    const pos = list.findIndex((x) => x.i === draft.index) + 1;
    const answered = a.status === 'answered';
    const onChange = (value, meta = {}) => {
      partial = meta.partial && value === null ? meta.partial : null;
      const was = D.answerOf(draft, id);
      const next = value === null ? D.setAnswer(draft, id, { value: null, status: ['answered', 'withdrawn'].includes(was.status) ? 'withdrawn' : 'unanswered' }) : D.setAnswer(draft, id, { value, status: 'answered' });
      set(next, { silent: true });
      if (tag) tag.style.visibility = value === null ? '' : 'hidden';
      paintFoot(); paintProgress();
    };
    const tag = ['skipped', 'withdrawn'].includes(a.status) ? h('span', { class: 'tag' }, a.status === 'skipped' ? 'übersprungen' : 'zurückgezogen') : null;
    const nextButton = () => { const now = D.answerOf(draft, id).status; return button(pos === list.length ? 'Zum Abschluss' : 'Weiter', () => step(1), { kind: now === 'answered' ? 'primary' : 'secondary', size: 'lg', icon: 'next', after: true, key: 'weiter' }); };
    const footNext = h('div', { class: 'foot-next' }, nextButton());
    const extra = h('div', { class: 'after-answer' });
    const paintFoot = () => { const ok = D.answerOf(draft, id).status === 'answered'; const btn = footNext.firstElementChild; btn.classList.toggle('btn-primary', ok); btn.classList.toggle('btn-secondary', !ok); paintExtra(); };
    const paintExtra = () => {
      const now = D.answerOf(draft, id);
      const on = now.status === 'answered';
      // Einmal gezeigt bleibt der Platz belegt, damit beim Tippen nichts verrutscht
      extra.classList.toggle('is-off', !on); extra.inert = !on;
      if (!on || extra.childElementCount) return;
      extra.replaceChildren(...[
        q.allowReason && h('details', { class: 'more', open: Boolean(now.reason) }, h('summary', null, icon('chat', 18), ' Begründung hinzufügen (freiwillig)'),
          h('textarea', { rows: 3, maxlength: LIMITS.reason, value: now.reason, key: 'reason', 'aria-label': 'Freiwillige Begründung', placeholder: 'Warum gerade das?', onInput: (e) => set(D.setAnswer(draft, id, { reason: e.target.value }), { silent: true }) }),
          toggle('Begründung im Spiel zeigen', now.reasonReleased, (v) => set(D.setAnswer(draft, id, { reasonReleased: v }), { silent: true }), { key: 'reason-release' })),
        h('details', { class: 'more' }, h('summary', null, icon('eye', 18), ' Freigabe und Rücknahme'),
          toggle('Antwort im Spiel verwenden', now.released, (v) => set(D.setAnswer(draft, id, { released: v }), { silent: true }), { key: 'release', hint: 'Ausgeschaltet bleibt sie nur auf diesem Gerät und kommt nicht in die Rückgabe.' }),
          button('Antwort zurückziehen', () => { set(D.withdrawAnswer(draft, id)); announce('Antwort zurückgezogen'); }, { kind: 'ghost', icon: 'undo' })),
      ].filter(Boolean));
    };
    paintExtra();
    const dealt = deal; deal = '';
    const canReplace = Boolean(D.replaceQuestion(pkg, draft, draft.index));
    return shell([
      h('div', { class: 'q-meta' }, h('span', null, `Frage ${pos} von ${list.length}`), h('span', { class: 'q-cat' }, pkg.categories[q.category]), tag),
      h('section', { class: `q-card is-stacked ${dealt}`, style: { '--cat': CARD_COLORS[q.category] || '#A98EF2' } }, h('h1', { id: 'q-title', class: q.promptSelf.length > 110 ? 'is-long' : '' }, q.promptSelf),
        answerInput(q, partial ? { order: partial } : answered ? a.value : null, onChange, { roster: pkg.roster || [], labelledby: 'q-title' })),
      h('div', { class: 'q-tools' }, button('Überspringen', () => { draft = D.skipAnswer(draft, id); dirtyExport = true; step(1); }, { kind: 'ghost', icon: 'skip' }),
        button('Andere Frage', () => { const n = D.replaceQuestion(pkg, draft, draft.index); if (n) { partial = null; deal = 'deal-swap'; set(n); focusHeading(root); announce('Neue Frage'); } }, { kind: 'ghost', icon: 'swap', disabled: !canReplace, title: canReplace ? '' : 'Es gibt keine weitere passende Ersatzfrage' }),
        button('Übersicht', () => go('overview'), { kind: 'ghost', icon: 'list' })),
      !canReplace && h('p', { class: 'hint center' }, 'Keine weitere Ersatzfrage verfügbar. Überspringen geht immer.'),
      extra,
    ], [button('Zurück', () => step(-1), { icon: 'back', size: 'lg', key: 'zurueck' }), footNext]);
  }

  /* ---------- Übersicht ---------- */
  const LABEL = { answered: ['check', 'beantwortet'], unanswered: ['clock', 'offen'], skipped: ['skip', 'übersprungen'], withdrawn: ['undo', 'zurückgezogen'] };
  function overview() {
    const p = D.progress(draft);
    return shell([
      h('h1', null, 'Übersicht'), h('p', { class: 'lead' }, `${p.answered} beantwortet, ${p.skipped} ausgelassen, ${p.open} offen`),
      h('ol', { class: 'q-list' }, visible().map(({ s, i }, n) => { const { q } = items.get(s.current); const st = LABEL[D.answerOf(draft, s.current).status]; return h('li', null, h('button', { type: 'button', key: `o-${i}`, class: `q-row is-${D.answerOf(draft, s.current).status}`, onClick: () => { draft.index = i; go('questions'); } }, h('span', { class: 'q-no' }, n + 1), h('span', { class: 'q-text' }, q.promptSelf), h('span', { class: 'q-state' }, icon(st[0], 18), st[1]))); })),
      p.blocked > 0 && h('p', { class: 'hint' }, `${plural(p.blocked, 'Frage entfällt', 'Fragen entfallen')} wegen deiner persönlichen Grenze.`),
      h('div', { class: 'q-tools' }, button('Persönliche Grenze ändern', comfortDialog, { kind: 'ghost', icon: 'sliders' }), !host && button('Zwischenstand & Hilfe', helpDialog, { kind: 'ghost', icon: 'help' })),
    ], [button('Zu den Fragen', () => go('questions'), { icon: 'back', size: 'lg' }), button('Zum Abschluss', () => go('own'), { kind: 'primary', size: 'lg' })]);
  }
  function comfortDialog() {
    const state = { maxIntensity: draft.comfort.maxIntensity, excludedCategories: [...draft.comfort.excludedCategories] };
    openDialog({ title: 'Deine persönliche Grenze', body: (d) => [h('p', { class: 'hint' }, 'Gesperrte Fragen verschwinden sofort. Bereits gegebene Antworten darauf werden zurückgezogen.'), ...comfortForm(state, () => d.refresh())], actions: (d) => [button('Abbrechen', () => d.close()), button('Übernehmen', () => { saveComfort(state); Object.assign(comfortState, state); d.close(); persist(); render(); }, { kind: 'primary' })] });
  }

  /* ---------- Eigene Fragen ---------- */
  function own() {
    let text = ''; let level = pkg.intensity.min; let consent = false;
    const area = h('textarea', { rows: 3, maxlength: LIMITS.customQuestion, key: 'own-text', placeholder: 'Zum Beispiel: Welche Geschichte erzählt ihr seit Jahren falsch?', onInput: (e) => { text = e.target.value; } });
    const levels = [1, 2, 3, 4].filter((l) => l >= pkg.intensity.min && l <= draft.comfort.maxIntensity);
    return shell([
      h('h1', null, 'Hast du selbst eine Frage?'), h('p', { class: 'lead' }, 'Freiwillig: Schlage eine Frage vor, die ihr am Abend gemeinsam besprecht. Die App verrät nicht, von wem sie kommt.'),
      h('div', { class: 'panel' }, field('Deine Frage an die Runde', area),
        levels.length > 1 && field('Wie persönlich ist sie?', h('select', { key: 'own-level', value: String(level), onChange: (e) => { level = Number(e.target.value); } }, levels.map((l) => h('option', { value: l }, INTENSITIES[l].name)))),
        toggle('Diese Frage darf im Spiel vorkommen', consent, (v) => { consent = v; }, { key: 'own-consent' }),
        button('Frage hinzufügen', guarded(() => { if (!consent) throw new Error('Bitte schalte zuerst die Freigabe für das Spiel ein.'); set(D.addCustomQuestion(draft, text, level, consent)); announce('Frage hinzugefügt'); }), { icon: 'plus' })),
      draft.customQuestions.length > 0 && h('ul', { class: 'own-list' }, draft.customQuestions.map((c) => h('li', null, h('div', null, h('p', null, c.text), h('span', { class: 'hint' }, `${INTENSITIES[c.intensity].name} · ${c.consent ? 'freigegeben' : 'nicht freigegeben, bleibt hier'}`)), button('Frage entfernen', () => set({ ...draft, customQuestions: draft.customQuestions.filter((x) => x.id !== c.id) }), { icon: 'trash', iconOnly: true, kind: 'ghost', key: `rm-${c.id}` })))),
    ], [button('Zurück', () => go('questions'), { icon: 'back', size: 'lg' }), button(draft.customQuestions.length ? 'Weiter' : 'Ohne eigene Frage weiter', () => go('finish'), { kind: 'primary', size: 'lg', icon: 'next', after: true })]);
  }

  /* ---------- Abschluss ---------- */
  const fileName = (rev) => `AAG_${fileSlug(pkg.eventName, 'Abend')}_${fileSlug(pkg.participantName, 'Person')}_Antworten_r${rev}.json`;
  function build() { const r = D.buildResponse(pkg, draft); draft = r.draft; persist(); return r.response; }
  async function finish() {
    const p = D.progress(draft);
    if (!p.answered && !(await confirmDialog({ title: 'Ohne Antworten abgeben?', text: 'Du hast keine Frage beantwortet. Das ist erlaubt, du rätst beim Spiel einfach mit.', confirm: 'Trotzdem abgeben' }))) return;
    const response = build();
    if (host) { teardown(); onSubmit(response); return; }
    if (submit) {
      if (sending) return; sending = true;
      const message = answerMessage(response); announce('Antworten werden abgeschickt …');
      try { await submit(encodeAnswers(response)); exported = { sent: true }; dirtyExport = false; announce('Deine Antworten sind angekommen'); } catch (e) { exported = { sent: false, reason: e.message, message }; announce('Noch nicht abgeschickt', 'error'); } finally { sending = false; }
      go('done'); return;
    }
    if (link) { exported = { message: answerMessage(response) }; dirtyExport = false; go('done'); return; }
    exported = { name: fileName(response.responseRevision), text: JSON.stringify(response, null, 2), ok: false };
    exported.ok = download(exported.name, exported.text);
    dirtyExport = !exported.ok;
    go('done');
  }
  const answerMessage = (response) => `Hier sind meine Antworten für „${pkg.eventName}“. Nicht spicken!\n\n${answerUrl(encodeAnswers(response))}`;
  function finishView() {
    const p = D.progress(draft);
    return shell([
      h('h1', null, 'Fast geschafft'),
      h('dl', { class: 'tally' }, [[p.answered, 'beantwortet'], [p.skipped, 'ausgelassen'], [p.open, 'offen']].map(([n, l]) => h('div', null, h('dt', null, l), h('dd', null, n)))),
      p.open > 0 && h('p', null, 'Offene Fragen sind kein Problem. Du kannst sie beantworten oder einfach so abgeben.'),
      h('fieldset', { class: 'plain' }, h('legend', null, 'Dürfen deine Antworten auch anonym erscheinen?'), h('p', { class: 'hint' }, 'In „Wer war das?“ wird zuerst nur die Antwort gezeigt. Danach wird aufgelöst, dass sie von dir ist.'),
        radioCards('anon', draft.anonymousOk === null ? '' : draft.anonymousOk ? 'yes' : 'no', [{ id: 'yes', name: 'Ja, gern' }, { id: 'no', name: 'Lieber nicht' }], (v) => set({ ...draft, anonymousOk: v === 'yes' }), { cls: 'is-inline' })),
      host ? notice('lock', 'Nach dem Abschließen ist deine Eingabe nicht mehr zu sehen. Du kannst sie später über die Teilnehmerkarte wieder öffnen.')
        : submit ? notice('lock', h('p', null, 'Mit dabei sind deine persönliche Grenze und deine freigegebenen Fragen. Die Grenze beachtet die App, ohne sie anzuzeigen.'), h('p', null, 'Alles wird auf deinem Gerät verschlüsselt. Nur das Gerät der gastgebenden Person kann es öffnen.'))
        : link ? notice('info', h('p', null, h('strong', null, 'So geht es weiter: '), 'Du schickst deine Antworten als WhatsApp-Nachricht zurück. Sie stecken in einem Link und sind nicht auf den ersten Blick lesbar, aber auch nicht verschlüsselt.'), h('p', null, 'Mit dabei sind deine persönliche Grenze und deine freigegebenen Fragen. Die Grenze beachtet die App, ohne sie anzuzeigen.'))
        : notice('info', h('p', null, h('strong', null, 'So geht es weiter: '), 'Die App erstellt eine Datei mit deinen Antworten. Du schickst sie selbst an die Person zurück, die dir den Fragebogen gegeben hat.'), h('p', null, 'Die Datei ist nicht verschlüsselt und enthält deine Antworten, deine persönliche Grenze und deine freigegebenen Fragen. Die Grenze beachtet die App bei Spontanrunden, ohne sie anzuzeigen.')),
    ], [button('Zurück', () => go('own'), { icon: 'back', size: 'lg' }), button(host ? 'Abschließen und verbergen' : submit ? 'Antworten abschicken' : link ? 'Weiter zum Abschicken' : 'Antwortdatei erstellen', guarded(finish), { kind: 'primary', size: 'lg', icon: host ? 'lock' : link ? 'next' : 'download', after: link })]);
  }
  function sentView() {
    const change = button('Antworten ändern', () => { exported = null; go('overview'); }, { kind: 'ghost', icon: 'pen' });
    if (exported.sent) return shell([
      h('div', { class: 'p-hero done' }, h('h1', null, 'Angekommen!'), h('p', null, 'Danke, mehr musst du nicht tun. Bis zum Spieleabend!')),
      h('p', { class: 'hint' }, 'Du willst doch etwas ändern oder zurückziehen? Öffne denselben Link auf diesem Gerät, passe deine Antworten an und schick sie noch einmal ab. Die neue Fassung ersetzt die alte.'),
      h('div', { class: 'q-tools' }, change, button('Zwischenstand & Hilfe', helpDialog, { kind: 'ghost', icon: 'help' })),
    ]);
    return shell([
      h('div', { class: 'p-hero' }, h('h1', null, 'Noch nicht abgeschickt'), h('p', { role: 'alert' }, exported.reason), h('p', null, 'Deine Antworten sind auf diesem Gerät gespeichert.')),
      h('div', { class: 'stack' }, button('Noch einmal versuchen', guarded(finish), { kind: 'primary', size: 'lg', icon: 'swap', key: 'retry' }), exported.message && button('Stattdessen per WhatsApp senden', guarded(async () => { if ((await sendText(exported.message)) === 'copied') announce('Deine Antworten sind lang und wurden kopiert. Füge sie im Chat ein.'); }), { icon: 'chat' })),
      h('div', { class: 'q-tools' }, change),
    ]);
  }
  function done() {
    if (submit) return sentView();
    if (link) {
      exported ||= { message: answerMessage(build()) };
      return shell([
        h('div', { class: 'p-hero done' }, h('h1', null, 'Jetzt nur noch abschicken'), h('p', null, 'Tippe auf den Knopf und wähle in WhatsApp die Person, die dich eingeladen hat.')),
        h('div', { class: 'stack' }, button('Antworten per WhatsApp senden', guarded(async () => { if ((await sendText(exported.message)) === 'copied') announce('Deine Antworten sind lang und wurden kopiert. Füge sie im Chat ein.'); }), { kind: 'primary', size: 'lg', icon: 'chat' }),
          button('Nachricht kopieren', async () => { if (await copyText(exported.message)) announce('Kopiert. Füge die Nachricht in den Chat ein.'); else textDialog(exported.message); }, { icon: 'copy' })),
        h('p', { class: 'hint' }, 'Du willst doch etwas ändern oder zurückziehen? Passe deine Antworten an und schick sie danach noch einmal. Die neue Fassung ersetzt die alte.'),
        h('div', { class: 'q-tools' }, button('Antworten ändern', () => { exported = null; go('overview'); }, { kind: 'ghost', icon: 'pen' }), button('Zwischenstand & Hilfe', helpDialog, { kind: 'ghost', icon: 'help' })),
      ]);
    }
    if (!exported) { const response = build(); exported = { name: fileName(response.responseRevision), text: JSON.stringify(response, null, 2), ok: true }; }
    // Als .txt, weil Chrome das Teilen von .json-Dateien ablehnt. Der Import erkennt den Inhalt.
    const file = shareable(exported.name.replace(/\.json$/, '.txt'), exported.text, 'text/plain');
    return shell([
      h('div', { class: 'p-hero done' }, h('h1', null, exported.ok ? 'Deine Antwortdatei ist fertig' : 'Das Speichern hat nicht geklappt'), h('p', null, exported.ok ? 'Schau in deinen Downloads nach:' : 'Dein Browser erlaubt hier keinen Download. Nutze „Als Text kopieren“.'), h('code', { class: 'filename' }, exported.name)),
      h('ol', { class: 'steps' }, !file && h('li', null, 'Öffne deinen Messenger oder deine E-Mail.'), h('li', null, file ? 'Tippe unten auf „Per WhatsApp & Co. teilen“ und wähle den Chat.' : 'Hänge die Datei als Dokument an und schicke sie zurück.'), h('li', null, 'Fertig. Bis zum Spieleabend!')),
      h('div', { class: 'stack' }, file ? button('Per WhatsApp & Co. teilen', guarded(async () => { if (await shareFile(file)) announce('Datei übergeben. Schick sie im Chat ab.'); }), { kind: 'primary', icon: 'share' })
        : button('WhatsApp öffnen', () => openWhatsapp(`Hier kommen meine Antworten für „${pkg.eventName}“. Die Datei ${exported.name} hänge ich an.`), { kind: 'primary', icon: 'chat' }),
        button('Noch einmal speichern', () => { if (download(exported.name, exported.text)) announce('Download gestartet'); else announce('Speichern nicht möglich', 'error'); }, { icon: 'download' }),
        button('Als Text kopieren', async () => { if (await copyText(exported.text)) announce('Kopiert. Füge den Text vollständig in deine Nachricht ein.'); else textDialog(exported.text); }, { icon: 'copy' })),
      h('p', { class: 'hint' }, 'Du willst doch etwas ändern oder zurückziehen? Passe deine Antworten an und erstelle danach eine neue Datei. Sie bekommt automatisch die nächste Fassungsnummer.'),
      h('div', { class: 'q-tools' }, button('Antworten ändern', () => { exported = null; go('overview'); }, { kind: 'ghost', icon: 'pen' }), button('Zwischenstand & Hilfe', helpDialog, { kind: 'ghost', icon: 'help' })),
    ]);
  }
  const textDialog = (text) => openDialog({ title: 'Text zum Kopieren', body: [h('p', null, 'Markiere alles und kopiere es.'), h('textarea', { readonly: true, rows: 10, value: text, onFocus: (e) => e.target.select() })] });

  /* ---------- Hilfe, Zwischenstand, Löschen ---------- */
  function helpDialog() {
    const d = openDialog({ title: 'Zwischenstand & Hilfe', body: [
      h('h3', null, 'Zwischenstand'), h('p', null, storage.available ? link ? 'Dein Browser speichert automatisch. Öffne einfach wieder denselben Link im selben Browser.' : 'Dein Browser speichert automatisch. Verschiebst oder benennst du diese Datei um, findet er den Stand eventuell nicht wieder. Sichere ihn dann hier.' : 'Dieser Browser speichert hier nichts. Bitte sichere deinen Zwischenstand, bevor du die Seite schließt.'),
      h('div', { class: 'stack' }, button('Zwischenstand sichern', () => { flush(); const text = JSON.stringify({ type: 'aag.participant-backup', schemaVersion: 1, packageId: pkg.packageId, draft }); if (download(`AAG_${fileSlug(pkg.eventName)}_${fileSlug(pkg.participantName)}_Zwischenstand.json`, text)) { dirtyExport = false; announce('Zwischenstand gespeichert. Er enthält deine Antworten.'); } else textDialog(text); }, { icon: 'save' }),
        button('Zwischenstand laden', guarded(async () => {
          const [f] = await readFiles((await pickFiles()).slice(0, 1), LIMITS.fileBytes);
          if (!f) return;
          let data; try { data = JSON.parse(f.text); } catch { throw new Error('Diese Datei ist kein lesbarer Zwischenstand.'); }
          if (data?.type !== 'aag.participant-backup' || data.packageId !== pkg.packageId || !D.validateDraft(pkg, data.draft)) throw new Error('Dieser Zwischenstand gehört nicht zu deinem Fragebogen.');
          if (Object.keys(draft.answers).length && !(await confirmDialog({ title: 'Aktuellen Stand ersetzen?', text: 'Deine jetzigen Eingaben werden durch den Zwischenstand ersetzt.', confirm: 'Ersetzen' }))) return;
          draft = data.draft; exported = null; d.close(); go(draft.stage); announce('Zwischenstand geladen');
        }), { icon: 'upload' })),
      !link && h('h3', null, 'Die Datei lässt sich nicht bedienen?'), !link && h('p', null, 'Vorschauen in Messengern und Mailprogrammen führen den Fragebogen oft nicht aus. Speichere die Datei auf deinem Gerät und öffne sie in einem Browser. Klappt das nicht, bitte um den Textfragebogen oder antworte am Gerät der gastgebenden Person.'),
      h('h3', null, 'Deine Daten'), h('p', null, 'Hier löschst du alles, was dieser Fragebogen auf deinem Gerät gespeichert hat. Bereits gespeicherte oder verschickte Dateien musst du selbst entfernen.'),
      button('Alle meine Eingaben löschen', async () => {
        if (!(await confirmDialog({ title: 'Eingaben löschen?', text: 'Alle Antworten in diesem Fragebogen werden entfernt. Das lässt sich nicht rückgängig machen.', confirm: 'Löschen', danger: true }))) return;
        clearTimeout(timer); timer = null; storage.remove(key); draft = D.createDraft(pkg); exported = null; dirtyExport = false; Object.assign(comfortState, { maxIntensity: pkg.intensity.max, excludedCategories: [] }); view = 'welcome'; d.close(); render(); focusHeading(root); announce('Alle Eingaben gelöscht');
      }, { kind: 'danger', icon: 'trash' }),
    ] });
  }

  const views = { welcome, questions: question, overview, own, finish: finishView, done };
  function render() {
    mount(root, h('div', { class: `participant ${host ? 'is-host' : ''}` }, host && h('div', { class: 'capture-bar' }, icon('lock', 18), h('span', null, 'Bitte allein ausfüllen'), button('Später weitermachen', () => { flush(); persist(); teardown(); onExit(); }, { kind: 'ghost', size: 'sm' })), views[view]()));
    paintStatus();
  }
  function teardown() { clearTimeout(timer); window.removeEventListener('pagehide', flush); window.removeEventListener('beforeunload', beforeUnload); }

  render();
  if (restored) announce('Willkommen zurück. Dein letzter Stand ist wieder da.');
  return { render };
}
