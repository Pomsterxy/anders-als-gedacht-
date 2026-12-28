// Gastgeberseite der Online-Übergabe: Runde anlegen, aktuell halten, Antworten abholen, am Ende löschen.
import { clone, digest } from '../core/utils.js';
import { packageFor, assignmentOf } from '../state/event-store.js';
import { displayNames } from '../core/participants.js';
import { encodeInvite, webBase } from '../transfer/link.js';
import { analyzeBatch, commitImport } from '../transfer/response-import.js';
import { act } from '../game/engine.js';
import { createKeys, openAnswer, randomCode, sealRound, sha256 } from './crypto.js';
import * as store from './store.js';

export const roundUrl = (o) => `${webBase()}#r=${o.id}${o.key}`;
export const slotOf = async (id, packageId) => (await sha256(`${id}:${packageId}`)).slice(0, 16);
export const answerContext = (id, slot) => `antwort:${id}:${slot}`;
/* Kette von Nachweisen: Jede Änderung legt den vorigen offen und hinterlegt nur die Prüfsumme des nächsten. */
const proof = (o, n) => sha256(`${o.secret}:${n}`);
const ownerOf = async (o, n) => sha256(await proof(o, n));

function contentOf(event, builtin, categoryNames) {
  const names = displayNames(event.participants);
  return { v: 1, name: event.name, deadline: event.deadline || '', pub: event.online.pub,
    people: event.participants.filter((p) => p.packageId).map((p) => ({ name: names[p.id], invite: encodeInvite(packageFor(event, p.id, categoryNames), assignmentOf(event, p.id), builtin) })) };
}

export async function newRound() { const { priv, pub } = await createKeys(); return { id: randomCode(24), key: randomCode(28), secret: randomCode(40), n: 0, priv, pub, published: '', sharedAt: null, seen: [], waiting: [] }; }

/** Legt die Runde an oder überträgt Änderungen. Liefert die fortgeschriebenen Angaben oder null, wenn es die Runde nicht mehr gibt. */
export async function publish(event, builtin, categoryNames) {
  const o = event.online; const content = contentOf(event, builtin, categoryNames); const mark = digest(content);
  if (o.published === mark) return {};
  const box = await sealRound(o.key, o.id, content);
  if (!o.n) {
    try { await store.createRound(o.id, { box, owner: await ownerOf(o, 1), proof: '', n: 1, closed: false }); return { n: 1, published: mark }; } catch (e) { if (e.kind !== 'denied') throw e; /* vielleicht kam der erste Versuch doch an */ }
  }
  const now = await store.readRound(o.id);
  if (!now) { if (o.n) return null; throw new store.StoreError('denied'); }
  if (now.closed) return null;
  await store.updateRound(o.id, { box, owner: await ownerOf(o, now.n + 1), proof: await proof(o, now.n), n: now.n + 1, closed: false });
  return { n: now.n + 1, published: mark };
}

/** Holt neue Abgaben und entschlüsselt sie. Unlesbares wird übergangen, damit es nichts blockiert. */
export async function fetchAnswers(o) {
  const fresh = (await store.listAnswers(o.id)).filter((d) => !o.seen.includes(d.id));
  const codes = [];
  for (const d of fresh) { try { const code = await openAnswer(o.priv, answerContext(o.id, d.slot), d.box); if (typeof code === 'string' && /^[A-Za-z0-9]+$/.test(code)) codes.push(code); } catch { /* fremd oder beschädigt */ } }
  return { ids: fresh.map((d) => d.id), codes };
}

/** Übernimmt Abgaben nach derselben Prüfung wie jeder andere Import. Widersprüchliche bleiben zur Klärung liegen. */
export function takeAnswers(event, { ids, codes }, catalog) {
  let next = clone(event); const arrived = [];
  for (const code of codes) {
    const [entry] = analyzeBatch(next, [{ name: 'Online', text: `#a=${code}` }]);
    if (entry.selected) { next = commitImport(next, [entry]); arrived.push(entry.participantId); } else if (entry.state === 'conflict' && !next.online.waiting.includes(code)) next.online.waiting.push(code);
  }
  next.online.seen.push(...ids);
  if (arrived.length && next.session) next = act(next, catalog, 'resync');
  return { event: next, arrived: [...new Set(arrived)] };
}

/** Schließt die Runde und löscht alles, was dazu online liegt. Darf beliebig oft wiederholt werden. */
export async function eraseRound(o) {
  const now = await store.readRound(o.id);
  if (!now) return;
  if (!now.closed) await store.updateRound(o.id, { box: '', owner: await ownerOf(o, now.n + 1), proof: await proof(o, now.n), n: now.n + 1, closed: true });
  for (const d of await store.listAnswers(o.id, { slotsOnly: true })) await store.deleteAnswer(o.id, d.id);
  await store.deleteRound(o.id);
}
