// Kleine Rückmeldungen auf Berührung. Ansichten werden oft neu gezeichnet; hier merkt sich die App, was gerade angetippt wurde,
// damit nur genau dieses Element reagiert. (iOS setzt beim Antippen keinen Fokus, deshalb der eigene Merker.)
let touched = null;
const calm = () => window.matchMedia('(prefers-reduced-motion: reduce)').matches || document.documentElement.dataset.motion === 'off';

if (typeof document !== 'undefined') {
  document.addEventListener('click', (e) => {
    const el = e.target.closest?.('[data-key]') || e.target.closest?.('label')?.querySelector('[data-key]');
    if (el) touched = { key: el.dataset.key, at: performance.now() };
    // Nur bewusstes Aufklappen bewegt sich, nicht jedes Neuzeichnen
    const box = e.target.closest?.('summary')?.parentElement;
    if (box && !box.open) { box.classList.add('is-opening'); setTimeout(() => box.classList.remove('is-opening'), 400); }
  }, true);
}

/** Nach dem Neuzeichnen: das eben angetippte Element kurz reagieren lassen */
export function acknowledge(root) {
  if (!touched || performance.now() - touched.at > 250) return;
  root.querySelector(`[data-key="${CSS.escape(touched.key)}"]`)?.closest('.toggle, .radio-card, .check, .btn')?.classList.add('is-touched');
}

/** Ein Schwung kleiner Spielkarten, nur für die beiden großen Momente: Fragebogen fertig, Abend vorbei. */
export function cardBurst(anchor) {
  if (!anchor || calm() || typeof anchor.animate !== 'function') return;
  const r = anchor.getBoundingClientRect();
  const layer = document.createElement('div');
  layer.className = 'burst'; layer.setAttribute('aria-hidden', 'true');
  document.body.append(layer);
  const colors = ['#FFC857', '#8062D4', '#CD628D', '#318F91', '#428AC5'];
  const runs = Array.from({ length: 18 }, (_, i) => {
    const c = document.createElement('span');
    c.style.background = colors[i % colors.length];
    c.style.left = `${r.left + r.width / 2}px`; c.style.top = `${r.top + r.height / 2}px`;
    layer.append(c);
    const angle = Math.PI * (1.08 + (0.84 * i) / 17); const far = 130 + ((i * 47) % 90);
    const x = Math.cos(angle) * far; const y = Math.sin(angle) * far; const spin = ((i * 83) % 320) - 160;
    return c.animate([
      { transform: 'translate(-50%, -50%) scale(.3)', opacity: 1 },
      { transform: `translate(calc(-50% + ${x}px), calc(-50% + ${y}px)) rotate(${spin}deg)`, opacity: 1, offset: 0.45, easing: 'cubic-bezier(.4, 0, .9, .6)' },
      { transform: `translate(calc(-50% + ${x * 1.25}px), calc(-50% + ${y + 260}px)) rotate(${spin * 2}deg)`, opacity: 0 },
    ], { duration: 1300 + ((i * 61) % 300), easing: 'cubic-bezier(.1, .8, .3, 1)', fill: 'forwards' }).finished;
  });
  Promise.allSettled(runs).then(() => layer.remove());
}
