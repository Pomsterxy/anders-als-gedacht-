// Nur in der veröffentlichten Web-App: Offline-Betrieb und Hinweis zum Home-Bildschirm
import { h } from '../ui/dom.js';
import { logoMark } from '../ui/icons.js';
import { button } from '../ui/components.js';

let prompt = null;
const standalone = () => window.matchMedia('(display-mode: standalone)').matches || navigator.standalone === true;
const isApple = () => /iPhone|iPad|iPod/.test(navigator.userAgent) || (/Macintosh/.test(navigator.userAgent) && navigator.maxTouchPoints > 1);

export function setupWeb(getContext) {
  if (__WEB__) navigator.serviceWorker?.register('sw.js').catch(() => {});
  if (standalone()) navigator.storage?.persist?.().catch(() => {});
  const repaint = () => { const ctx = getContext(); if (ctx && ctx.route()[0] === 'start' && !document.querySelector('dialog[open]')) ctx.render(); };
  window.addEventListener('beforeinstallprompt', (e) => { e.preventDefault(); prompt = e; repaint(); });
  window.addEventListener('appinstalled', () => { prompt = null; repaint(); });
}

export function installHint(ctx) {
  if (standalone() || ctx.settings.installHint === false) return null;
  const hasEvents = ctx.events().length > 0;
  return h('section', { class: 'narrow' }, h('div', { class: 'install' }, logoMark(40), h('h2', null, 'Leg die App auf deinen Home-Bildschirm'),
    prompt ? h('p', null, 'Dann öffnest du sie wie jede andere App, auch ohne Internet.')
      : isApple() ? [h('ol', { class: 'steps' }, h('li', null, 'Öffne diese Seite in Safari.'), h('li', null, 'Tippe auf das Teilen-Symbol.'), h('li', null, 'Wähle „Zum Home-Bildschirm“.')),
        h('p', { class: 'hint' }, hasEvents ? 'Die App auf dem Home-Bildschirm startet leer. Speichere vorher eine Sicherung und importiere sie dort.' : 'Mach das am besten zuerst. Was du hier im Browser anlegst, erscheint später nicht in der App.')]
        : h('p', null, 'Öffne das Menü deines Browsers und wähle „App installieren“ oder „Zum Startbildschirm hinzufügen“.'),
    h('div', { class: 'install-foot' }, prompt && button('App installieren', async () => { const p = prompt; prompt = null; await p.prompt(); ctx.render(); }, { kind: 'primary', icon: 'download' }), button('Nicht mehr anzeigen', () => { ctx.saveSettings({ installHint: false }); ctx.render(); }, { kind: 'ghost', size: 'sm' }))));
}
