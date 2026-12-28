// Jede Kartenart und jedes Antwortformat wird tatsächlich gezeichnet und aufgedeckt.
import { after, test } from 'node:test';
import assert from 'node:assert/strict';
import { open, overflow, shutdown } from './helpers.mjs';
import { catalog, importAll, makeEvent, respond } from '../fixtures/make.mjs';
import { createPackages } from '../../src/state/event-store.js';
import { act } from '../../src/game/engine.js';
after(shutdown);

const formats = ['text', 'single_choice', 'multi_choice', 'dilemma', 'scale', 'number', 'ranking', 'person'];
for (const [w, height] of [[1366, 768], [320, 600]]) {
  test(`alle Antwortformate und Rundentypen darstellbar bei ${w} px`, { timeout: 120000 }, async () => {
    const seen = new Set(); const modules = new Set();
    await Promise.all(formats.map(async (type, n) => {
      // Feste Startwerte: jeder Lauf prüft dieselben Runden, statt eine Rundenart zufällig auszulassen
      const cfg = { seed: 100 + n, count: 6, distribution: 'identical', formats: Object.fromEntries(formats.map((f) => [f, f === type])), minIntensity: 1, maxIntensity: 4 };
      let e = createPackages(makeEvent(4, cfg), catalog).event;
      for (const k of Object.keys(e.config.categoryWeights)) e.config.categoryWeights[k] = 10;
      e = importAll(e, e.participants.map((p) => respond(e, p.id).response));
      e.gameSettings.actionEvery = 3; e.gameSettings.cardLimit = 0;
      e = act(e, catalog, 'start', { seed: 200 + n });
      const { page, log, context } = await open(undefined, { event: e, viewport: { width: w, height }, settings: { motion: 'off' } });
      await page.evaluate(() => { location.hash = '#/spiel'; });
      for (let i = 0; i < 34; i += 1) {
        const main = page.locator('[data-key="main"]');
        await page.locator('.game').waitFor();
        if (!(await main.count())) break;
        const cls = await page.locator('.g-card').getAttribute('class');
        modules.add(cls.match(/mod-(\w+)/)[1]);
        const bad = await overflow(page);
        assert.equal(bad, '', `${type}/${cls}: ${bad}`);
        const label = await main.innerText();
        if (/aufdecken/.test(label)) {
          assert.ok(!/GRUND-|GEHEIM-/.test(cls.includes('anonymous') ? (await page.content()).replace(/GEHEIM-\w+-\d+/g, '') : await page.locator('#app').innerHTML()), 'Antwort vor dem Aufdecken im DOM');
          await main.click(); await page.waitForTimeout(460);
          assert.equal(await page.locator('.reveal[data-focus]').count(), 1);
          seen.add((await page.locator('.reveal[data-focus]').getAttribute('class')).match(/type-(\w+)/)[1]);
          assert.equal(await overflow(page), '');
        }
        await main.click(); await page.waitForTimeout(460);
      }
      assert.deepEqual(log, { errors: [], requests: [] });
      await context.close();
    }));
    assert.deepEqual([...seen].sort(), [...formats].sort());
    for (const m of ['classic', 'dilemma', 'estimate', 'anonymous', 'compare', 'who', 'action']) assert.ok(modules.has(m), m);
  });
}
