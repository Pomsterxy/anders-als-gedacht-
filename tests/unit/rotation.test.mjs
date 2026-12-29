// Wiederholungen über viele Spieleabende
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { catalog, makeEvent, readyEvent } from '../fixtures/make.mjs';
import { applyProfile, createPackages } from '../../src/state/event-store.js';
import { packRotation, startRotation, unpackRotation } from '../../src/questions/rotation.js';
import { PROFILES } from '../../src/core/config.js';
import { act, availability } from '../../src/game/engine.js';

/** Spielt mehrere Abende hintereinander und zählt Hauptfragen, die schon einmal dran waren */
function evenings(profile, people, nights, rotate = true) {
  let rotation = {}; const seen = new Set(); const repeats = [];
  for (let i = 0; i < nights; i += 1) {
    const e = applyProfile(makeEvent(people), profile); e.config.seed = i * 977 + 5;
    const r = createPackages(e, catalog, undefined, rotate ? startRotation(rotation, e.config.categoryWeights, catalog) : null); if (rotate) rotation = { ...rotation, ...r.rotation };
    const ids = [...new Set(r.used.map((q) => q.id))]; repeats.push(ids.filter((id) => seen.has(id)).length); ids.forEach((id) => seen.add(id)); assert.equal(r.report.shortages.length, 0);
  }
  return { repeats, total: repeats.reduce((a, b) => a + b, 0), seen: seen.size };
}

test('Rotation: mehrere Abende ohne Wiederholung, danach weniger als beim Losen', () => {
  for (const profile of Object.keys(PROFILES)) {
    const rot = evenings(profile, 4, 8); const old = evenings(profile, 4, 8, false);
    assert.ok(rot.repeats.slice(0, profile === 'sensual' ? 5 : 8).every((x) => x === 0), `${profile}: ${rot.repeats}`); assert.ok(rot.total < old.total, `${profile}: ${rot.total} statt ${old.total}`);
  }
});

test('Rotation: Stellen überstehen den Link, Unsinn wird abgelehnt', () => {
  const w = { alltag: 3, humor: 0, reisen: 1 }; const r = startRotation({ alltag: 729 * 7, reisen: 'x' }, w, catalog); assert.equal(r.alltag, 729 * 7); assert.ok(Number.isInteger(r.reisen)); assert.equal(r.humor, undefined);
  assert.deepEqual(unpackRotation(packRotation(r, w), w), r); for (const bad of [null, 5, 'a', 'a!', 'abc']) assert.equal(unpackRotation(bad, w), null);
});

test('Spontanrunden meiden Karten früherer Abende und nehmen sonst die ältesten', () => {
  const e = readyEvent(4); const all = availability(e, catalog).pool; const groups = all.map((q) => q.semanticGroup);
  const s = act(e, catalog, 'start', { seed: 3, avoid: groups.slice(0, 60) }).session; const pool = availability(e, catalog, s).pool;
  assert.ok(pool.length >= 16 && pool.filter((q) => groups.slice(0, 60).includes(q.semanticGroup)).length <= 16);
  const tired = availability(e, catalog, { ...s, avoid: groups }).pool; assert.ok(tired.length > 0 && tired.length <= 24);
});
