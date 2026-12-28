// Dateien speichern, lesen, teilen und kopieren – jeweils mit ehrlichem Rückgabewert.
import { h } from '../ui/dom.js';

export function download(name, content, type = 'application/json') {
  try {
    const url = URL.createObjectURL(new Blob([content], { type: `${type}${typeof content === 'string' ? ';charset=utf-8' : ''}` }));
    const a = h('a', { href: url, download: name });
    document.body.append(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 60000);
    return true;
  } catch { return false; }
}

export function shareable(name, content, type) {
  try { const file = new File([content], name, { type }); return navigator.canShare?.({ files: [file] }) ? file : null; } catch { return null; }
}

/** Sichert eine Datei: auf Touchgeräten über das Teilen-Menü („In Dateien sichern“, WhatsApp …), sonst als Download. */
export async function saveFile(name, content, type = 'application/json') {
  if (window.matchMedia('(pointer: coarse)').matches) {
    // Chrome lässt .json nicht teilen; dort ist der Download der verlässliche Weg
    const file = shareable(name, content, type);
    if (file) {
      try { await navigator.share({ files: [file] }); return 'shared'; } catch (e) { if (e.name === 'AbortError') return 'cancelled'; }
    }
  }
  return download(name, content, type) ? 'downloaded' : 'failed';
}

/** Teilen-Menü des Geräts. true = übergeben, false = abgebrochen. Ob die Person etwas abschickt, erfährt die App nicht. */
export async function shareFile(file) {
  try { await navigator.share({ files: [file] }); return true; } catch (e) {
    if (e.name === 'AbortError') return false;
    throw new Error('Teilen war hier nicht möglich. Speichere die Datei und hänge sie in WhatsApp an.');
  }
}

// Länger sollte ein Link nicht werden, sonst schneiden Browser oder WhatsApp den Text ab
const MAX_LINK = 6000;
export const whatsappUrl = (text) => { const url = `https://wa.me/?text=${encodeURIComponent(text)}`; return url.length <= MAX_LINK ? url : null; };
/** Öffnet WhatsApp mit fertigem Text; die Person wählt dort den Chat. Dateien kann ein Link nicht mitgeben. */
export function openWhatsapp(text) {
  const url = whatsappUrl(text);
  if (!url) return false;
  const a = h('a', { href: url, target: '_blank', rel: 'noopener noreferrer' });
  document.body.append(a);
  a.click();
  a.remove();
  return true;
}

/** Öffnet WhatsApp mit dem Text. Sehr lange Texte gehen über das Teilen-Menü oder die Zwischenablage, nie abgeschnitten. */
export async function sendText(text) {
  if (openWhatsapp(text)) return 'opened';
  if (typeof navigator.share === 'function') {
    try { await navigator.share({ text }); return 'opened'; } catch (e) { if (e.name === 'AbortError') return 'cancelled'; }
  }
  if (!(await copyText(text))) throw new Error('Senden war hier nicht möglich. Bitte versuche es in einem anderen Browser.');
  openWhatsapp('');
  return 'copied';
}

export async function copyText(text) {
  try { await navigator.clipboard.writeText(text); return true; } catch { /* Ausweichweg folgt */ }
  const host = [...document.querySelectorAll('dialog[open]')].pop() || document.body;
  const area = h('textarea', { class: 'offscreen', readonly: true, 'aria-hidden': 'true' });
  area.value = text;
  host.append(area);
  area.select();
  let ok = false;
  try { ok = document.execCommand('copy'); } catch { ok = false; }
  area.remove();
  return ok;
}

/** Öffnet die Dateiauswahl. Ohne accept-Filter, weil iOS JSON-Dateien sonst teils ausgraut. */
export function pickFiles({ multiple = false } = {}) {
  return new Promise((resolve) => {
    const input = h('input', { type: 'file', multiple, class: 'offscreen', 'data-testid': 'file-input', 'aria-hidden': 'true', tabindex: '-1' });
    const done = (files) => { input.remove(); resolve(files); };
    input.addEventListener('change', () => done([...input.files]));
    input.addEventListener('cancel', () => done([]));
    document.body.append(input);
    input.click();
  });
}

export async function readFiles(files, maxBytes) {
  return Promise.all(files.map(async (f) => {
    if (f.size > maxBytes) return { name: f.name, error: 'Die Datei ist zu groß.' };
    try { return { name: f.name, text: await f.text() }; } catch { return { name: f.name, error: 'Die Datei konnte nicht gelesen werden.' }; }
  }));
}
