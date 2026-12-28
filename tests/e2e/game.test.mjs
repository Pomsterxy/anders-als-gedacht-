import { after, test } from 'node:test';
import assert from 'node:assert/strict';
import { b, go, open, shutdown, stored } from './helpers.mjs';
import { catalog, readyEvent } from '../fixtures/make.mjs';
import { act } from '../../src/game/engine.js';
after(shutdown);
const start = async (n, cfg, who, tweak, opts) => { let e = readyEvent(n, cfg, who); Object.assign(e.gameSettings, { actionEvery: 0 }, tweak); e = act(e, catalog, 'start'); const x = await open(undefined, { event: e, ...opts }); await go(x.page, 'spiel'); return { ...x, e }; };
const session = async (page) => (await stored(page))[0].session;
const wait = (page) => page.waitForTimeout(470);

// Kartenart festlegen: Die erste Karte ist sonst zufällig und kann eine Spontankarte ohne Auflösung sein
const only = (type) => ({ roundWeights: { classic: 0, dilemma: 0, estimate: 0, anonymous: 0, compare: 0, who: 0, spontaneous: 0, custom: 0, [type]: 10 } });

test('T32 Doppelklick und Dreifachklick überspringen nichts', async () => {
  const { page } = await start(3, { count: 5 }, undefined, only('classic'));
  await wait(page);
  await page.locator('[data-key="main"]').dblclick(); let s = await session(page);
  assert.equal(s.phase, 'revealed'); assert.equal(s.history.length, 0);
  await wait(page);
  await page.locator('[data-key="main"]').click({ clickCount: 3 }); s = await session(page);
  assert.equal(s.history.length, 1); assert.notEqual(s.phase, 'revealed');
});

test('T32 Doppelklick auf einer Spontankarte geht genau eine Karte weiter', async () => {
  const { page } = await start(3, { count: 5 }, undefined, only('classic'));
  await wait(page);
  await b(page, 'Spielmenü').click(); await b(page, 'Runde wählen').click(); await page.locator('[data-key="sp-spontaneous"]').click();
  let s = await session(page); assert.equal(s.current.kind, 'talk'); const before = s.serial;
  await wait(page);
  await page.locator('[data-key="main"]').dblclick(); s = await session(page);
  assert.equal(s.serial, before + 1); assert.equal(s.phase, 'hidden');
});

test('T26/T33 Hilfe, Zurück, Überspringen, Neuladen', async () => {
  const { page, log } = await start(4, { count: 8, formats: { text: false, multi_choice: false, scale: false, number: false, ranking: false, person: false, dilemma: false, single_choice: true } }, 4, { roundWeights: { classic: 10, dilemma: 0, estimate: 0, anonymous: 0, compare: 0, who: 0, spontaneous: 0, custom: 0 } });
  await wait(page);
  await b(page, 'Hilfe').click();
  assert.ok(await page.locator('.g-hint .g-option').count() >= 2);
  assert.equal(await page.locator('.is-chosen').count(), 0);
  await wait(page); await page.locator('[data-key="main"]').click(); assert.equal(await page.locator('.is-chosen').count(), 1);
  const first = await page.locator('.g-card h1').innerText();
  await wait(page); await page.locator('[data-key="main"]').click(); await wait(page);
  const second = await page.locator('.g-card h1').innerText();
  await b(page, 'Zurück').click(); assert.equal(await page.locator('.g-card h1').innerText(), first); assert.equal(await page.locator('.is-chosen').count(), 1);
  await page.reload(); await page.locator('.game').waitFor();
  await b(page, 'Zur aktuellen Karte').click(); assert.equal(await page.locator('.g-card h1').innerText(), second); assert.equal(await page.locator('.is-chosen').count(), 0);
  await wait(page); await b(page, 'Überspringen').click(); await wait(page);
  const s = await session(page); assert.deepEqual(s.history.map((x) => x.result), ['played', 'skipped']);
  assert.deepEqual(log.errors, []);
});

test('T29/T30/T31/T47 Spielmenü: Runde wählen, Mischung ändern, eigene Frage, Person wechseln, Schriftgröße', async () => {
  const { page, log } = await start(4, { count: 8 }, undefined, { roundWeights: { ...only('classic').roundWeights, dilemma: 10, estimate: 10 } });
  await wait(page);
  await b(page, 'Spielmenü').click(); await b(page, 'Runde wählen').click(); assert.ok(await page.locator('[data-key="sa-role_swap"]').isDisabled()); await page.keyboard.press('Escape');
  await page.locator('[data-key="main"]').click(); await wait(page);
  await b(page, 'Spielmenü').click(); await b(page, 'Runde wählen').click(); await page.locator('[data-key="sa-role_swap"]').click();
  assert.match(await page.locator('.g-type').innerText(), /Rollentausch/);
  await wait(page); await b(page, 'Spielmenü').click(); await b(page, 'Mischung anpassen').click();
  await page.getByText('Rundentypen', { exact: true }).click();
  await page.locator('[data-key="r-classic"]').fill('0');
  assert.equal(await page.locator('dialog details[open]').count(), 2, 'aufgeklappte Gruppen bleiben offen');
  await b(page, 'Fertig').click();
  assert.equal((await stored(page))[0].gameSettings.roundWeights.classic, 0);
  await b(page, 'Spielmenü').click(); await b(page, 'Eigene Frage eingeben').click(); await page.locator('[data-key="live-q"]').fill('Was war heute gut?'); await b(page, 'Hinzufügen').click();
  assert.equal(await page.locator('.g-card h1').innerText(), 'Was war heute gut?');
  await wait(page); await b(page, 'Spielmenü').click(); await b(page, 'Größer').click();
  assert.equal(await page.evaluate(() => getComputedStyle(document.documentElement).getPropertyValue('--game-scale').trim()), '1.1');
  await b(page, 'Schließen').click(); await b(page, 'Spielmenü').click(); await b(page, 'Person wechseln').click(); await page.locator('[data-key^="pd-"]:enabled').first().click();
  await wait(page); assert.equal(await page.locator('.game.is-hidden').count(), 1);
  assert.deepEqual(log.errors, []);
});

test('T29 Manuelle Wahl der Person', async () => {
  const { page } = await start(3, { count: 4 }, 3, { order: 'manual' });
  await page.getByText('Um wen geht es als Nächstes?').waitFor();
  await page.locator('.choose button').nth(1).click(); await page.locator('.g-card').waitFor();
  assert.ok(JSON.stringify((await session(page)).current).includes((await stored(page))[0].participants[1].id));
});

test('T35/T36 Limit und erschöpfter Pool führen zu verständlichen Auswahlen', async () => {
  const { page } = await start(2, { count: 1, distribution: 'individual' }, 2, { cardLimit: 1, roundWeights: { classic: 10, dilemma: 10, estimate: 10, anonymous: 0, compare: 0, who: 10, spontaneous: 0, custom: 0 } });
  await wait(page); await page.locator('[data-key="main"]').click(); await wait(page); await page.locator('[data-key="main"]').click();
  await page.getByText('Das war die letzte geplante Karte').waitFor(); await wait(page); await b(page, '10 Karten verlängern').click();
  await wait(page); await page.locator('[data-key="main"]').click(); await wait(page); await page.locator('[data-key="main"]').click();
  await page.getByText('Alle vorbereiteten Karten sind gespielt').waitFor(); await wait(page); await b(page, 'Spontane Frage ziehen').click();
  await page.locator('.is-spontaneous').waitFor(); await wait(page);
  await b(page, 'Spielmenü').click(); await b(page, 'Spiel beenden').click(); await b(page, 'Beenden').click();
  await b(page, 'Doch weiterspielen').click(); await page.locator('.game').waitFor();
});

test('T46 Reduzierte Bewegung, Ton aus, Audio blockiert', async () => {
  const { page, log, context } = await start(3, { count: 4 }, 3, {}, { reducedMotion: 'reduce' });
  await context.addInitScript(() => { window.AudioContext = class { constructor() { throw new Error('blockiert'); } }; window.webkitAudioContext = undefined; });
  await page.reload(); await wait(page);
  await page.locator('[data-key="main"]').click();
  assert.equal(await page.evaluate(() => document.getAnimations().length), 0);
  await wait(page); await page.locator('[data-key="main"]').click(); await wait(page);
  await b(page, 'Spielmenü').click(); await b(page, 'Ton ausschalten').click();
  assert.equal(await page.evaluate(() => JSON.parse(localStorage['aag:v1:settings']).sound), false);
  await page.locator('[data-key="main"]').click();
  assert.deepEqual(log.errors, []);
});

test('T49 Vierzig Personen mit je 25 Fragen: Bedienung bleibt schnell', { timeout: 60000 }, async () => {
  const { page, log } = await start(40, { count: 25 });
  await wait(page);
  const ms = [];
  for (let i = 0; i < 6; i += 1) { ms.push(await page.evaluate(() => { const t = performance.now(); document.querySelector('[data-key="main"]').click(); return performance.now() - t; })); await wait(page); }
  assert.ok(Math.max(...ms) < 400, ms.join()); await go(page, 'abend'); assert.equal(await page.locator('.person').count(), 40);
  assert.deepEqual(log.errors, []);
});
