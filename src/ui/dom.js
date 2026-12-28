// Winzige DOM-Schicht. Texte landen ausschließlich in Textknoten, nie in innerHTML.
import { acknowledge } from './motion.js';
const SVG_NS = 'http://www.w3.org/2000/svg';
const SVG_TAGS = new Set(['svg', 'path', 'circle', 'rect', 'g', 'text', 'line']);

export function h(tag, props, ...children) {
  const el = SVG_TAGS.has(tag) ? document.createElementNS(SVG_NS, tag) : document.createElement(tag);
  for (const [k, v] of Object.entries(props || {})) {
    if (v === undefined || v === null || v === false) continue;
    if (k.startsWith('on')) el.addEventListener(k.slice(2).toLowerCase(), v);
    else if (k === 'class') el.setAttribute('class', v);
    else if (k === 'style') for (const [p, val] of Object.entries(v)) el.style.setProperty(p, val);
    else if (k === 'key') el.dataset.key = v;
    else if (['value', 'checked', 'selected', 'indeterminate'].includes(k)) el[k] = v;
    else el.setAttribute(k, v === true ? '' : String(v));
  }
  append(el, children);
  // <select> kennt seinen Wert erst, wenn die Optionen existieren
  if (tag === 'select' && props?.value !== undefined) el.value = props.value;
  return el;
}
function append(el, children) {
  for (const c of children.flat(Infinity)) {
    if (c === null || c === undefined || c === false || c === true) continue;
    el.append(c instanceof Node ? c : document.createTextNode(String(c)));
  }
}

/** Fokus nach dem Neuzeichnen zurückgeben. Auf Touchgeräten nicht an Auswahlmenüs: iOS klappt sie dadurch wieder auf. */
export function refocus(el) {
  if (!el || (el.matches('select, input[type=date]') && window.matchMedia('(pointer: coarse)').matches)) return false;
  el.focus({ preventScroll: true });
  return true;
}

/** Ersetzt den Inhalt und stellt Fokus, Cursor und Scrollposition über data-key wieder her. */
export function mount(root, ...content) {
  const active = document.activeElement;
  const key = root.contains(active) ? active.closest('[data-key]')?.dataset.key : null;
  const sel = key && 'selectionStart' in active ? [active.selectionStart, active.selectionEnd] : null;
  const y = window.scrollY;
  // Höhe halten, damit die Seite beim Austausch nicht zusammenfällt und nach oben springt
  root.style.minHeight = `${root.offsetHeight}px`;
  root.replaceChildren();
  append(root, content);
  root.style.minHeight = '';
  acknowledge(root);
  if (key) {
    const again = root.querySelector(`[data-key="${CSS.escape(key)}"]`);
    if (refocus(again)) { if (sel) try { again.setSelectionRange(...sel); } catch { /* kein Textfeld */ } }
  }
  if (window.scrollY !== y) window.scrollTo(0, y);
}

export function focusHeading(root) {
  const t = root.querySelector('h1, h2');
  if (t) { t.tabIndex = -1; t.focus({ preventScroll: true }); }
  window.scrollTo(0, 0);
}
