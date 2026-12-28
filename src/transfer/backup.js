// Sicherungen der Hauptanwendung. Umfang ist wählbar: Spieleabend und/oder Bibliothek.
import { clone, digest } from '../core/utils.js';
import { isObject } from '../core/schemas.js';
import { validateEvent } from '../state/event-store.js';
import { validateLibrary } from '../state/library-store.js';

export function createBackup({ event = null, library = null }, now = new Date()) {
  const payload = { event: clone(event), library: clone(library) };
  return { type: 'aag.backup', schemaVersion: 1, exportedAt: now.toISOString(), scope: [event && 'event', library && 'library'].filter(Boolean), ...payload, integrity: digest(payload) };
}

/** Prüft eine Sicherung vollständig; wirft mit verständlicher Meldung. */
export function readBackup(text) {
  let d;
  try { d = JSON.parse(String(text).replace(/^\uFEFF/, '')); } catch { throw new Error('Die Sicherung ist beschädigt und lässt sich nicht lesen.'); }
  if (!isObject(d) || d.type !== 'aag.backup') {
    if (d?.type === 'aag.response') throw new Error('Das ist eine Antwortdatei. Importiere sie in der Vorbereitung des Spieleabends.');
    if (d?.type === 'aag.questions') throw new Error('Das ist ein Fragenpaket. Importiere es in der Fragenbibliothek.');
    throw new Error('Das ist keine Sicherung von ANDERS ALS GEDACHT.');
  }
  if (d.schemaVersion !== 1) throw new Error('Diese Sicherung stammt aus einer anderen Programmversion und kann nicht sicher gelesen werden.');
  if (!d.event && !d.library) throw new Error('Die Sicherung ist leer.');
  if (d.integrity !== digest({ event: d.event ?? null, library: d.library ?? null })) throw new Error('Die Prüfsumme der Sicherung stimmt nicht. Die Datei wurde verändert oder beschädigt.');
  if (d.event && !validateEvent(d.event)) throw new Error('Der Spieleabend in der Sicherung ist unvollständig oder widersprüchlich.');
  if (d.library && !validateLibrary(d.library)) throw new Error('Die Fragenbibliothek in der Sicherung ist ungültig.');
  return d;
}
