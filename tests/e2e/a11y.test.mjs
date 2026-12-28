import { after, test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { b, go, open, overflow, readFileSync, shutdown, stored } from './helpers.mjs';
import { catalog, readyEvent } from '../fixtures/make.mjs';
import { act } from '../../src/game/engine.js';
after(shutdown);
const axeSource = readFileSync(createRequire(import.meta.url).resolve('axe-core/axe.min.js'), 'utf8');
const axe = async (page, label) => {
  await page.evaluate((src) => { if (!window.axe) (0, eval)(src); }, axeSource).catch(() => {});
  const v = await page.evaluate(async () => (await window.axe.run(document, { runOnly: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'] })).violations.map((x) => `${x.id}: ${x.nodes.slice(0, 3).map((n) => `${n.target} ${n.any[0]?.message || ''}`).join(' | ')}`));
  assert.deepEqual(v, [], label);
};
const small = (page) => page.evaluate(() => [...document.querySelectorAll('button, a[href], select, input:not([type=file]), summary, textarea')].filter((el) => el.checkVisibility() && !el.closest('.skip-link')).map((el) => { const t = el.closest('label') || el; const r = t.getBoundingClientRect(); return [t.className || t.tagName, Math.round(r.width), Math.round(r.height)]; }).filter(([c, w, hh]) => (w < 44 || hh < 44) ).map(String).filter((x, i, all) => all.indexOf(x) === i));
const long = 'Maximiliane-Alexandrina von und zu Hohenschwangau';
const game = () => { const e = readyEvent(4, { count: 6 }, 3); e.participants[0].name = long.slice(0, 40); return act(e, catalog, 'start'); };

test('T45 Automatische Barrierefreiheitsprüfung (axe, WCAG 2.2 AA) und 44-px-Ziele', { timeout: 90000 }, async () => {
  await Promise.all(['start', 'neu', 'einrichten/1', 'einrichten/2', 'einrichten/3', 'einrichten/4', 'abend', 'spielstart', 'bibliothek', 'hilfe', 'spiel'].map(async (r) => {
    const e = r === 'spiel' ? game() : readyEvent(4, { count: 6 }, 3);
    const { page, context } = await open(undefined, { event: e, settings: { motion: 'off' }, bypassCSP: true });
    await go(page, r); await page.evaluate(() => document.querySelectorAll('details').forEach((d) => { d.open = true; }));
    await axe(page, r); assert.deepEqual(await small(page), [], r);
    if (r === 'spiel') { await page.waitForTimeout(470); await page.locator('[data-key="main"]').click(); await axe(page, 'aufgedeckt'); await b(page, 'Spielmenü').click(); await axe(page, 'Menü'); }
    if (r === 'abend') { await b(page, 'Rückgaben importieren').click(); await axe(page, 'Import'); await page.keyboard.press('Escape'); await go(page, `erfassen/${e.participants[3].id}`); await axe(page, 'Fragebogen Start'); await b(page, 'Los geht’s').click(); await axe(page, 'Fragebogen Frage'); assert.deepEqual(await small(page), []); }
    if (r === 'bibliothek') { await b(page, 'Neue Frage').click(); await axe(page, 'Editor'); }
    await context.close();
  }));
});

test('T44 Keine Überläufe: Smartphone, Tablet, Desktop, Quer, Beamer, 200 % Zoom', { timeout: 100000 }, async () => {
  const sizes = [[320, 568], [390, 844], [844, 390], [768, 1024], [1280, 720], [1920, 1080], [3840, 2160], [640, 400]];
  const bad = [];
  await Promise.all(sizes.map(async ([width, height]) => {
    const { page, context } = await open(undefined, { event: game(), viewport: { width, height }, settings: { motion: 'off' } });
    for (const r of ['start', 'neu', 'einrichten/1', 'einrichten/2', 'einrichten/3', 'einrichten/4', 'abend', 'bibliothek', 'hilfe', 'spiel']) {
      await go(page, r); await page.evaluate(() => document.querySelectorAll('details').forEach((d) => { d.open = true; }));
      const o = await overflow(page); if (o) bad.push(`${width}x${height} ${r}: ${o}`);
    }
    await page.waitForTimeout(470);
    const main = page.locator('[data-key="main"]');
    const box = await main.boundingBox(); assert.ok(box && box.y + box.height <= height + 1, `Hauptknopf sichtbar ${width}x${height}`);
    await main.click(); assert.equal(await overflow(page), '', `${width}x${height} aufgedeckt`);
    await context.close();
  }));
  assert.deepEqual(bad, []);
});

test('T45 Wesentlicher Ablauf nur mit Tastatur, Fokus bleibt sinnvoll', async () => {
  const { page } = await open();
  const press = async (...keys) => { for (const k of keys) await page.keyboard.press(k); };
  const tabTo = async (name) => { for (let i = 0; i < 60; i += 1) { await press('Tab'); if ((await page.evaluate(() => (document.activeElement.getAttribute('aria-label') || document.activeElement.innerText || document.activeElement.dataset.key || '').trim())).startsWith(name)) return; } throw new Error(`nicht erreichbar: ${name}`); };
  await tabTo('Neuer Spieleabend'); await press('Enter'); await page.getByText('Was für ein Abend wird es?').waitFor();
  assert.equal(await page.evaluate(() => document.activeElement.tagName), 'H1');
  await tabTo('Partyabend'); await press('Enter'); await page.getByText('Wer spielt mit?').waitFor();
  await tabTo('Name der Person'); await page.keyboard.type('Ada, Bo'); await press('Enter');
  await page.keyboard.type('Cy'); await press('Enter'); assert.equal(await page.locator('.people li').count(), 3);
  await tabTo('Weiter'); await press('Enter'); await page.getByText('Welche Fragen?').waitFor(); await tabTo('Weiter'); await press('Enter'); await page.getByText('Alles richtig?').waitFor(); await tabTo('Fragen zusammenstellen'); await press('Enter');
  await page.getByText('0 von 3').waitFor();
  await tabTo('Optionen für Ada'); await press('Enter');
  for (let i = 0; i < 25; i += 1) { await press('Tab'); assert.ok(await page.evaluate(() => document.activeElement === document.body || Boolean(document.activeElement.closest('dialog'))), 'Fokus bleibt im Dialog'); }
  await press('Escape'); await page.locator('dialog').waitFor({ state: 'detached' });
  assert.equal(await page.evaluate(() => document.activeElement.getAttribute('aria-label')), 'Optionen für Ada');
  assert.equal((await stored(page))[0].participants.length, 3);
});

test('T45 Vorlesebaum enthält vor der Aufdeckung keine Antwort, danach liegt der Fokus auf ihr', async () => {
  const e = readyEvent(3, { count: 5, formats: { text: true, single_choice: false, multi_choice: false, dilemma: false, scale: false, number: false, ranking: false, person: false } });
  Object.assign(e.gameSettings, { actionEvery: 0, roundWeights: { ...Object.fromEntries(Object.keys(e.gameSettings.roundWeights).map((k) => [k, 0])), classic: 10 } });
  const { page } = await open(undefined, { event: act(e, catalog, 'start') }); await go(page, 'spiel'); await page.waitForTimeout(470);
  assert.doesNotMatch(await page.locator('body').ariaSnapshot(), /GEHEIM|GRUND/);
  await page.locator('[data-key="main"]').focus(); await page.keyboard.press('Enter');
  assert.match(await page.evaluate(() => document.activeElement.innerText), /GEHEIM/);
});
