// Eingabekomponenten für alle Antwortformate. onChange(wert | null, { silent }) – null = nicht beantwortet.
import { h } from './dom.js';
import { icon } from './icons.js';
import { button } from './components.js';
import { clamp } from '../core/utils.js';

export function answerInput(q, value, onChange, { roster = [], labelledby }) {
  const group = { role: 'group', 'aria-labelledby': labelledby };
  const single = (options, cls = '') => h('div', { ...group, role: 'radiogroup', class: `answers ${cls}` }, options.map((o, i) => [
    cls === 'dilemma' && i === 1 && h('span', { class: 'or', 'aria-hidden': 'true' }, 'oder'),
    h('label', { class: 'answer' }, h('input', { type: 'radio', name: 'answer', checked: value === o.id, key: `a-${o.id}`, onChange: () => onChange(o.id) }), h('span', { class: 'answer-label' }, o.label), icon('check', 20)),
  ]));
  switch (q.answerType) {
    case 'text': {
      const counter = h('span', { class: 'counter', 'aria-hidden': 'true' }, `${(value || '').length} / ${q.maxLength}`);
      return h('div', { class: 'answers' }, h('textarea', { key: 'a-text', rows: q.multiline ? 5 : 3, maxlength: q.maxLength, value: value || '', 'aria-labelledby': labelledby, placeholder: 'Deine Antwort', enterkeyhint: 'enter',
        onInput: (e) => { counter.textContent = `${e.target.value.length} / ${q.maxLength}`; onChange(e.target.value.trim() ? e.target.value : null, { silent: true }); } }), counter);
    }
    case 'single_choice': return single(q.options);
    case 'dilemma': return single(q.options, 'dilemma');
    case 'person': return single(roster.map((r) => ({ id: r.id, label: r.name })));
    case 'multi_choice': {
      const list = value || [];
      return h('div', { ...group, class: 'answers' }, h('p', { class: 'hint' }, q.maxSelect === q.options.length ? 'Mehrere möglich' : `Bis zu ${q.maxSelect} auswählen`),
        q.options.map((o) => { const on = list.includes(o.id); return h('label', { class: `answer ${!on && list.length >= q.maxSelect ? 'is-disabled' : ''}` },
          h('input', { type: 'checkbox', checked: on, disabled: !on && list.length >= q.maxSelect, key: `a-${o.id}`, onChange: () => { const next = q.options.map((x) => x.id).filter((id) => (id === o.id ? !on : list.includes(id))); onChange(next.length >= q.minSelect ? next : null); } }), h('span', { class: 'answer-label' }, o.label), icon('check', 20)); }));
    }
    case 'scale': {
      const steps = Array.from({ length: q.max - q.min + 1 }, (_, i) => q.min + i);
      return h('div', { class: 'answers scale-input' }, h('div', { ...group, role: 'radiogroup', class: 'scale-steps' }, steps.map((n) => h('label', { class: 'step' }, h('input', { type: 'radio', name: 'answer', checked: value === n, key: `a-${n}`, 'aria-label': n === q.min ? `${n}: ${q.minLabel}` : n === q.max ? `${n}: ${q.maxLabel}` : String(n), onChange: () => onChange(n) }), h('span', null, n)))),
        h('div', { class: 'scale-ends', 'aria-hidden': 'true' }, h('span', null, `${q.min} = ${q.minLabel}`), h('span', null, `${q.max} = ${q.maxLabel}`)));
    }
    case 'number': {
      const input = h('input', { type: 'text', inputmode: q.integer ? 'numeric' : 'decimal', key: 'a-number', value: value === null || value === undefined ? '' : String(value).replace('.', ','), 'aria-labelledby': labelledby, autocomplete: 'off', class: 'number' });
      const error = h('p', { class: 'error', role: 'status' });
      const read = () => {
        const t = input.value.trim().replace(',', '.');
        const n = Number(t);
        const ok = /^-?\d+(\.\d+)?$/.test(t) && n >= q.min && n <= q.max && (!q.integer || Number.isInteger(n));
        error.textContent = t && !ok ? `Bitte eine ${q.integer ? 'ganze ' : ''}Zahl von ${q.min} bis ${q.max} eingeben.` : '';
        onChange(ok ? n : null, { silent: true });
      };
      input.addEventListener('input', read);
      const bump = (d) => { input.value = String(clamp((Number(input.value.replace(',', '.')) || 0) + d, q.min, q.max)); read(); };
      return h('div', { class: 'answers' }, h('div', { class: 'number-row' }, button('Weniger', () => bump(-1), { icon: 'minus', iconOnly: true }), input, button('Mehr', () => bump(1), { icon: 'plus', iconOnly: true }), h('span', { class: 'unit' }, q.unit)), error);
    }
    case 'ranking': {
      const order = value?.order || (Array.isArray(value) ? value : []);
      return h('div', { ...group, class: 'answers' }, h('p', { class: 'hint' }, 'Tippe in deiner Reihenfolge. Noch einmal tippen nimmt zurück.'),
        q.options.map((o) => { const i = order.indexOf(o.id); return h('button', { type: 'button', class: `answer rank ${i >= 0 ? 'is-on' : ''}`, key: `a-${o.id}`, 'aria-pressed': String(i >= 0), 'aria-label': i >= 0 ? `${o.label}, Platz ${i + 1}` : `${o.label}, noch ohne Platz`, onClick: () => { const next = i >= 0 ? order.filter((x) => x !== o.id) : [...order, o.id]; onChange(next.length === q.options.length ? next : null, { partial: next }); } }, h('span', { class: 'rank-no' }, i >= 0 ? i + 1 : ''), h('span', { class: 'answer-label' }, o.label)); }));
    }
    default: return h('p', null, 'Diese Frage wird mündlich beantwortet.');
  }
}
