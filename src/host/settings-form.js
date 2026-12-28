// Gemeinsame Formulare: Fragenauswahl (Experte) und Spielmischung.
import { h } from '../ui/dom.js';
import { button, field, radioCards, toggle } from '../ui/components.js';
import { ANSWER_TYPES, INTENSITIES, MODULES } from '../core/schemas.js';
import { ACTIONS, ORDERS, PARTICIPATION } from '../core/config.js';
import { whyUnavailable } from '../game/engine.js';

export function numberInput(value, onChange, { min, max, key, step = 1, by = 1 }) {
  const input = h('input', { type: 'number', inputmode: 'numeric', min, max, step, value, key,
    onChange: (e) => { const n = Math.round(Number(e.target.value)); const ok = e.target.value !== '' && Number.isFinite(n); const v = ok ? Math.min(max, Math.max(min, n)) : value; e.target.value = v; onChange(v); } });
  const move = (d) => button(`${by} ${d < 0 ? 'weniger' : 'mehr'}`, () => { const n = Math.min(max, Math.max(min, (Number(input.value) || 0) + d * by)); input.value = n; onChange(n); }, { icon: d < 0 ? 'minus' : 'plus', iconOnly: true, key: `${key}-${d < 0 ? 'minus' : 'plus'}` });
  const box = h('div', { class: 'stepper-input' }, move(-1), input, move(1));
  box.control = input;
  return box;
}

/** Regler mit relativem Gewicht; zeigt den daraus entstehenden Anteil. */
export function weightRow(label, value, total, onChange, { key, hint, disabled }) {
  const pct = h('output', { class: 'pct' }, value > 0 && total ? `${Math.round((value / total) * 100)} %` : 'aus');
  return h('div', { class: `weight ${disabled ? 'is-disabled' : ''}` }, h('label', { for: key }, label, hint && h('span', { class: 'hint' }, hint)),
    h('input', { type: 'range', id: key, key, min: 0, max: 50, step: 1, value: String(value), 'aria-valuetext': value ? `Gewicht ${value}` : 'aus', onInput: (e) => { pct.textContent = Number(e.target.value) ? `Gewicht ${e.target.value}` : 'aus'; }, onChange: (e) => onChange(Number(e.target.value)) }), pct);
}

export function questionSettings(ctx, config, update) {
  const total = Object.values(config.categoryWeights).reduce((a, b) => a + b, 0);
  const cats = ctx.categories();
  return [
    h('details', { class: 'group', open: true }, h('summary', null, 'Themen und Gewichtung'),
      h('p', { class: 'hint' }, 'Ein höherer Wert bringt mehr Fragen aus diesem Thema. 0 schaltet es aus.'),
      cats.map((c) => weightRow(c.name, config.categoryWeights[c.id] || 0, total, (v) => update({ categoryWeights: { ...config.categoryWeights, [c.id]: v } }), { key: `w-${c.id}` }))),
    h('details', { class: 'group' }, h('summary', null, 'Unterthemen ausschließen'),
      cats.filter((c) => config.categoryWeights[c.id] > 0).map((c) => h('fieldset', { class: 'plain' }, h('legend', null, c.name), h('div', { class: 'checks' }, c.subcategories.map((s) => { const id = `${c.id}/${s.id}`; return toggle(s.name, !config.excludedSubs.includes(id), (on) => update({ excludedSubs: on ? config.excludedSubs.filter((x) => x !== id) : [...config.excludedSubs, id] }), { key: `s-${id}` }); }))))),
    h('details', { class: 'group' }, h('summary', null, 'Antwortformate'),
      h('div', { class: 'checks' }, Object.entries(ANSWER_TYPES).map(([t, name]) => toggle(name, config.formats[t] !== false, (on) => update({ formats: { ...config.formats, [t]: on } }), { key: `fmt-${t}` })))),
  ];
}

export function intensityFields(config, update) {
  const select = (key, value, list, change) => h('select', { key, value: String(value), onChange: (e) => change(Number(e.target.value)) }, list.map((l) => h('option', { value: l }, `${l} · ${INTENSITIES[l].name}`)));
  return h('div', { class: 'row' },
    field('Von', select('int-min', config.minIntensity, [1, 2, 3, 4], (v) => update({ minIntensity: v, maxIntensity: Math.max(v, config.maxIntensity) }))),
    field('Höchstens', select('int-max', config.maxIntensity, [1, 2, 3, 4], (v) => update({ maxIntensity: v, minIntensity: Math.min(v, config.minIntensity) })), { hint: config.maxIntensity === 4 ? 'Stufe 4 enthält sehr persönliche Fragen. Alle können ihre eigene Grenze niedriger setzen.' : INTENSITIES[config.maxIntensity].hint }));
}

export function gameSettings(ctx, g, update, { availability = null } = {}) {
  const n = ctx.event.participants.length;
  const total = Object.values(g.roundWeights).reduce((a, b) => a + b, 0);
  const pick = (map) => Object.entries(map).map(([id, o]) => ({ id, name: o.name, hint: o.min && n < o.min ? `Braucht mindestens ${o.min} Personen.` : o.hint, disabled: Boolean(o.min && n < o.min) }));
  return [
    h('details', { class: 'group', open: true }, h('summary', null, 'Wer rät?'), radioCards('participation', g.participation, pick(PARTICIPATION), (v) => update({ participation: v }), { legend: 'Beteiligung', cls: 'compact' })),
    h('details', { class: 'group' }, h('summary', null, 'Reihenfolge'), radioCards('order', g.order, pick(ORDERS), (v) => update({ order: v }), { legend: 'Reihenfolge der Karten', cls: 'compact' }),
      ['person_blocks', 'theme_blocks'].includes(g.order) && field('Karten pro Block', numberInput(g.blockSize, (v) => update({ blockSize: v }), { min: 2, max: 20, key: 'block' })),
      toggle('Intensität langsam steigern', g.ramp, (v) => update({ ramp: v }), { key: 'ramp', hint: 'Beginnt mit lockeren Karten und wird alle fünf Karten etwas persönlicher.' })),
    h('details', { class: 'group' }, h('summary', null, 'Rundentypen'), h('p', { class: 'hint' }, 'Wie oft welche Runde vorkommt. 0 schaltet sie aus.'),
      Object.entries(MODULES).map(([id, m]) => {
        const none = availability && !availability[id];
        return weightRow(m.name, g.roundWeights[id] || 0, total, (v) => update({ roundWeights: { ...g.roundWeights, [id]: v } }), { key: `r-${id}`, disabled: n < m.minPlayers, hint: none ? whyUnavailable(ctx.event, id) : availability ? `${availability[id]} Karten möglich` : n < m.minPlayers ? whyUnavailable(ctx.event, id) : m.hint });
      })),
    h('details', { class: 'group' }, h('summary', null, 'Aktionskarten'),
      field('Wie oft?', h('select', { key: 'action-every', value: String(g.actionEvery), onChange: (e) => update({ actionEvery: Number(e.target.value) }) }, [[0, 'Nie'], [12, 'Selten (nach 12 Karten)'], [9, 'Ab und zu (nach 9 Karten)'], [7, 'Gelegentlich (nach 7 Karten)'], [6, 'Regelmäßig (nach 6 Karten)'], [4, 'Oft (nach 4 Karten)'], [2, 'Sehr oft (nach 2 Karten)'], [1, 'Nach jeder Karte']].map(([v, l]) => h('option', { value: v }, l)))),
      g.actionEvery > 0 && h('div', { class: 'checks wide' }, Object.entries(ACTIONS).map(([id, a]) => toggle(a.name, Boolean(g.actions[id]), (on) => update({ actions: { ...g.actions, [id]: on } }), { hint: a.hint, key: `act-${id}` })))),
  ];
}

export function limitFields(g, update) {
  return h('div', { class: 'row' }, field('Zeitlimit in Minuten', numberInput(g.timeLimitMin, (v) => update({ timeLimitMin: v }), { min: 0, by: 15, max: 1440, key: 'limit-time' }), { hint: '0 bedeutet: ohne Limit' }),
    field('Kartenlimit', numberInput(g.cardLimit, (v) => update({ cardLimit: v }), { min: 0, max: 2000, by: 5, key: 'limit-cards' }), { hint: 'Am Limit fragt die App nach. Sie beendet nichts von selbst.' }));
}
