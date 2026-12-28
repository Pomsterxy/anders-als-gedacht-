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
