// Gemeinsame Bedienelemente beider Anwendungen.
import { h, refocus } from './dom.js';
import { acknowledge } from './motion.js';
import { icon } from './icons.js';

export function button(label, onClick, { kind = 'secondary', icon: ic, key, disabled, title, size, type = 'button', cls = '', iconOnly, pressed, after } = {}) {
  return h('button', { type, class: `btn btn-${kind} ${size ? `btn-${size}` : ''} ${iconOnly ? 'btn-icon' : ''} ${cls}`, onClick, key: key || (typeof label === 'string' ? label : undefined), disabled, title: title || (iconOnly ? label : undefined), 'aria-label': iconOnly ? label : undefined, 'aria-pressed': pressed === undefined ? undefined : String(pressed) },
    ic && !after && icon(ic, 20), !iconOnly && h('span', null, label), ic && after && icon(ic, 20));
}

let fieldId = 0;
export function field(label, control, { hint, error, optional } = {}) {
  const input = control.control || control; // zusammengesetzte Felder nennen ihr eigentliches Eingabefeld
  const id = input.id || `f${++fieldId}`;
  input.id = id;
  const describedBy = [hint && `${id}h`, error && `${id}e`].filter(Boolean).join(' ');
  if (describedBy) input.setAttribute('aria-describedby', describedBy);
  if (error) input.setAttribute('aria-invalid', 'true');
  return h('div', { class: 'field' }, h('label', { for: id }, label, optional && h('span', { class: 'muted' }, ' (freiwillig)')), control,
    hint && h('p', { class: 'hint', id: `${id}h` }, hint), error && h('p', { class: 'error', id: `${id}e` }, icon('warn', 16), ' ', error));
}

export function toggle(label, checked, onChange, { hint, key, disabled } = {}) {
  return h('label', { class: `toggle ${disabled ? 'is-disabled' : ''}` },
    h('input', { type: 'checkbox', role: 'switch', checked, disabled, key: key || `t-${label}`, onChange: (e) => onChange(e.target.checked) }), h('span', { class: 'toggle-track', 'aria-hidden': 'true' }),
    h('span', { class: 'toggle-text' }, h('span', null, label), hint && h('span', { class: 'hint' }, hint)));
}

export function radioCards(name, value, options, onChange, { legend, cls = '' } = {}) {
  return h('fieldset', { class: `radio-cards ${cls}` }, legend && h('legend', null, legend),
    options.map((o) => h('label', { class: `radio-card ${o.disabled ? 'is-disabled' : ''}` },
      h('input', { type: 'radio', name, value: String(o.id), checked: o.id === value, disabled: o.disabled, key: `${name}-${o.id}`, onChange: () => onChange(o.id) }),
      h('span', { class: 'radio-body' }, o.icon && icon(o.icon), h('span', null, h('strong', null, o.name), o.hint && h('span', { class: 'hint' }, o.hint))))));
}

export function avatar(p, initials, size = '') {
  return h('span', { class: `avatar ${size}`, style: { '--person': p?.color || '#ccc' }, 'aria-hidden': 'true' }, initials);
}

export function notice(kind, ...content) {
  return h('div', { class: `notice notice-${kind}`, role: kind === 'error' ? 'alert' : undefined }, icon({ error: 'warn', warn: 'warn', info: 'help', ok: 'check', lock: 'lock' }[kind]), h('div', null, content));
}

/** Modaler Dialog auf Basis des nativen Elements: Fokusfalle, Escape und Rückgabe inklusive. */
export function openDialog({ title, body, actions = [], wide, dismissable = true, onClose, cls = '' }) {
  const opener = document.activeElement?.closest?.('[data-key]')?.dataset.key;
  const id = `d${++fieldId}`;
  const box = h('div', { class: 'dialog-body' });
  const dialog = h('dialog', { class: `dialog ${wide ? 'dialog-wide' : ''} ${cls}`, 'aria-labelledby': id });
  const api = {
    close(value) { dialog.returnValue = value ?? ''; dialog.close(); },
    /** Inhalt neu aufbauen (Funktion body) */
    refresh() {
      const key = dialog.contains(document.activeElement) ? document.activeElement.closest('[data-key]')?.dataset.key : null;
      const top = box.scrollTop;
      box.replaceChildren(...[typeof body === 'function' ? body(api) : body].flat(Infinity).filter(Boolean));
      foot.replaceChildren(...(typeof actions === 'function' ? actions(api) : actions).filter(Boolean));
      box.scrollTop = top;
      acknowledge(dialog);
      if (key) refocus(dialog.querySelector(`[data-key="${CSS.escape(key)}"]`));
    },
    element: dialog,
  };
  const foot = h('div', { class: 'dialog-actions' });
  dialog.append(h('div', { class: 'dialog-head' }, h('h2', { id }, title), dismissable && button('Schließen', () => api.close(), { kind: 'ghost', icon: 'x', iconOnly: true, key: `${id}-x` })), box, foot);
  dialog.addEventListener('cancel', (e) => { if (!dismissable) e.preventDefault(); });
  dialog.addEventListener('close', () => {
    dialog.remove();
    onClose?.(dialog.returnValue);
    if (!document.activeElement || document.activeElement === document.body) if (opener) document.querySelector(`[data-key="${CSS.escape(opener)}"]`)?.focus();
  });
  document.body.append(dialog);
  api.refresh();
  dialog.showModal();
  return api;
}

export function confirmDialog({ title, text, confirm, cancel = 'Abbrechen', danger, extra }) {
  return new Promise((resolve) => {
    let ok = false;
    const d = openDialog({
      title, body: [...[text].flat().map((t) => (typeof t === 'string' ? h('p', null, t) : t)), extra].filter(Boolean), onClose: () => resolve(ok),
      actions: [button(cancel, () => d.close(), { kind: 'secondary', key: 'dlg-cancel' }), button(confirm, () => { ok = true; d.close(); }, { kind: danger ? 'danger' : 'primary', key: 'dlg-ok' })],
    });
  });
}

let live;
export function announce(text, kind = 'ok') {
  if (!live) { live = h('div', { class: 'toasts', role: 'status', 'aria-live': 'polite' }); }
  // Im offenen Dialog liegt alles andere hinter der Abdunkelung
  const host = [...document.querySelectorAll('dialog[open]')].pop() || document.body;
  if (live.parentNode !== host) host.append(live);
  const t = h('div', { class: `toast toast-${kind}` }, icon(kind === 'error' ? 'warn' : 'check', 18), h('span', null, text));
  live.append(t);
  while (live.children.length > 3) live.firstChild.remove();
  setTimeout(() => t.remove(), kind === 'error' ? 8000 : 4500);
}

const STATUS = { saved: ['check', 'Gespeichert'], unsaved: ['clock', 'Wird gespeichert'], unavailable: ['warn', 'Lokale Speicherung nicht verfügbar'], full: ['warn', 'Speicher voll, nicht gesichert'] };
export const saveStatus = (status) => h('span', { class: `save-status is-${status}`, role: 'status' }, icon(STATUS[status][0], 16), h('span', null, STATUS[status][1]));

/** Fehlerfänger für Knöpfe, deren Aktion eine verständliche Ausnahme werfen kann */
export const guarded = (fn) => async (...args) => { try { return await fn(...args); } catch (e) { announce(e.message || 'Das hat nicht geklappt.', 'error'); return undefined; } };
