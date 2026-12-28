// Teilnehmende: stabile IDs, unterscheidbare Namen, Initialen und Farben.
import { uid } from './utils.js';
import { PALETTE } from './config.js';
import { LIMITS } from './schemas.js';

export function initialsOf(name) {
  const words = name.trim().split(/[\s-]+/).filter(Boolean);
  const first = (w) => Array.from(w)[0] || '';
  return (words.length > 1 ? first(words[0]) + first(words[words.length - 1]) : Array.from(words[0] || '?').slice(0, 2).join('')).toUpperCase();
}

/** Nach den zwölf Grundfarben folgen gleichmäßig verteilte helle Farbtöne. */
export const colorAt = (i) => (i < PALETTE.length ? PALETTE[i] : `hsl(${Math.round((i * 137.508) % 360)} 75% ${74 - (i % 3) * 6}%)`);

export function createParticipant(event, name) {
  const clean = String(name).replace(/\s+/g, ' ').trim().slice(0, LIMITS.name);
  if (!clean) throw new Error('Bitte gib einen Namen ein.');
  const taken = new Set(event.participants.map((p) => p.color));
  let i = 0;
  while (taken.has(colorAt(i))) i += 1;
  return { id: uid('pt'), name: clean, color: colorAt(i), packageId: null, fileCreatedAt: null, sentAt: null, problem: null, away: false };
}

/** Anzeigename, bei Namensgleichheit mit fortlaufender Nummer: „Max (2)“ */
export function displayNames(participants) {
  const count = {};
  for (const p of participants) { const k = p.name.toLowerCase(); count[k] = (count[k] || 0) + 1; }
  const seen = {};
  const names = {};
  for (const p of participants) {
    const k = p.name.toLowerCase();
    seen[k] = (seen[k] || 0) + 1;
    names[p.id] = count[k] > 1 ? `${p.name} (${seen[k]})` : p.name;
  }
  return names;
}

/** Eindeutige Initialen; Gleichstände erhalten eine Ziffer. */
export function displayInitials(participants) {
  const out = {};
  const count = {};
  for (const p of participants) { const i = initialsOf(p.name); count[i] = (count[i] || 0) + 1; }
  const seen = {};
  for (const p of participants) {
    const i = initialsOf(p.name);
    seen[i] = (seen[i] || 0) + 1;
    out[p.id] = count[i] > 1 ? `${i}${seen[i]}` : i;
  }
  return out;
}
