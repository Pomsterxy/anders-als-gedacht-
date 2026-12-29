// Rotation über mehrere Spieleabende: Jedes Thema ist ein Kreis mit fester Reihenfolge, jeder Abend macht dort weiter,
// wo der letzte aufgehört hat. Eine Frage kommt so erst wieder, wenn das Thema einmal durch ist.
// Gemerkt wird je Thema nur eine Stelle. Sie passt auch in den kurzen Einladungslink.
import { checksum } from '../core/utils.js';

// Gemerkte Stellen liegen auf einem groben Raster, damit im Link ein Zeichen je Thema reicht.
const DIGITS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_';
const STEP = 729; const SPACE = STEP * DIGITS.length;
const place = (id) => parseInt(checksum(id), 36) % SPACE;
const isPlace = (n) => Number.isInteger(n) && n >= 0 && n < SPACE && n % STEP === 0;
const ahead = (id, from) => (place(id) - from + SPACE) % SPACE;
/** Fragen eines Themas in der Reihenfolge ab der gemerkten Stelle */
export const inOrder = (list, from) => list.map((q) => [ahead(q.id, from), q]).sort((a, b) => a[0] - b[0] || (a[1].id < b[1].id ? -1 : 1)).map((x) => x[1]);

const active = (weights) => Object.keys(weights).filter((c) => weights[c] > 0).sort();
/** Ergänzt fehlende Stellen zufällig, möglichst weit weg von schon benutzten Fragen. */
export function startRotation(saved, weights, catalog, known = new Set()) {
  const out = {};
  for (const c of active(weights)) {
    if (isPlace(saved?.[c])) { out[c] = saved[c]; continue; }
    const list = catalog.filter((q) => q.category === c); let best = Infinity;
    for (let i = 0; i < 24; i += 1) { const from = Math.floor(Math.random() * DIGITS.length) * STEP; const hits = inOrder(list, from).slice(0, 40).filter((q) => known.has(q.id)).length; if (hits < best) { best = hits; out[c] = from; } if (!hits) break; }
  }
  return out;
}
export function advance(rotation, used) {
  const out = { ...rotation }; const far = {};
  for (const q of used) if (isPlace(rotation[q.category])) far[q.category] = Math.max(far[q.category] ?? 0, ahead(q.id, rotation[q.category]) + 1);
  for (const [c, n] of Object.entries(far)) out[c] = (rotation[c] + Math.ceil(n / STEP) * STEP) % SPACE;
  return out;
}

/* Ein Zeichen je Thema, Themen alphabetisch */
export const packRotation = (rotation, weights) => active(weights).map((c) => DIGITS[rotation[c] / STEP]).join('');
export function unpackRotation(text, weights) {
  const cats = active(weights); if (typeof text !== 'string' || !/^[\w-]*$/.test(text) || text.length !== cats.length) return null;
  return Object.fromEntries(cats.map((c, i) => [c, DIGITS.indexOf(text[i]) * STEP]));
}
