// Beim Antworten und Auswählen darf die Seite nicht springen und kein Menü wieder aufklappen.
import { after, test } from 'node:test';
import assert from 'node:assert/strict';
import { b, go, join, open, readFileSync, ROOT, shutdown, writeTemp } from './helpers.mjs';
import { catalog, makeEvent } from '../fixtures/make.mjs';
import { participantHtml } from '../../src/participant/template.js';
import { createPackages, packageFor } from '../../src/state/event-store.js';
after(shutdown);
const TYPES = ['text', 'single_choice', 'dilemma', 'multi_choice', 'scale', 'number', 'ranking', 'person'];

test('Antworten in allen Formaten: nichts verrutscht, nichts wird neu aufgebaut', async () => {
  const event = createPackages(makeEvent(5, { count: 4 }), catalog).event; const pkg = packageFor(event, event.participants[0].id);
  const longest = (t) => catalog.filter((q) => q.answerType === t && q.context !== 'spontaneous').sort((x, y) => JSON.stringify(y).length - JSON.stringify(x).length)[0];
  Object.assign(pkg, { intensity: { min: 1, max: 4 }, roster: event.participants.slice(1).map(({ id, name }) => ({ id, name })), questions: TYPES.map((t, i) => ({ instanceId: `inst_${i}`, q: longest(t) })), replacements: [] });
  for (const { q } of pkg.questions) pkg.categories[q.category] = q.category;
  const { page, log } = await open(writeTemp('ruhe.html', participantHtml(readFileSync(join(ROOT, 'tests/output/participant-template.html'), 'utf8'), pkg)), { viewport: { width: 375, height: 560 }, hasTouch: true, isMobile: true });
  await b(page, 'Los geht’s').click();
  for (const type of TYPES) {
    await page.waitForTimeout(60);
    await page.evaluate(() => {
      window.scrollTo(0, 140);
      const els = [...document.querySelectorAll('.p-head, #q-title, .answers, .answer, .step, .q-tools')]; const foot = document.querySelector('.p-foot');
      const measure = () => [window.scrollY, foot.offsetHeight, ...els.map((x) => (x.isConnected ? Math.round(x.getBoundingClientRect().top) : 'ersetzt'))].join();
      const first = measure(); window.moved = []; window.look = () => { if (measure() !== first) window.moved.push(measure()); };
    });
    const look = () => page.evaluate(() => window.look());
    const field = page.locator('[data-key="a-text"], [data-key="a-number"]');
    if (await field.count()) { await field.evaluate((x) => x.focus({ preventScroll: true })); for (const c of '12') { await page.keyboard.type(c); await look(); } await page.waitForTimeout(450); await look(); await page.keyboard.press('Backspace'); await page.keyboard.press('Backspace'); await look(); await page.keyboard.type('3'); } else {
      const choices = page.locator('.answers input, .rank'); const n = await choices.count();
      for (let i = 0; i < n; i += 1) { await choices.nth(i).evaluate((x) => { x.focus({ preventScroll: true }); x.click(); }); await look(); }
    }
    await page.waitForTimeout(400); await look();
    assert.deepEqual(await page.evaluate(() => window.moved), [], type);
    await page.locator('[data-key="weiter"]').click();
  }
  await page.getByRole('heading', { name: 'Hast du selbst eine Frage?' }).waitFor();
  const draft = await page.evaluate(() => JSON.parse(localStorage.getItem(Object.keys(localStorage).find((k) => k.includes('draft:')))));
  assert.deepEqual(TYPES.map((_, i) => draft.answers[`inst_${i}`]?.status), TYPES.map(() => 'answered')); assert.deepEqual(log.errors, []);
});

test('Auswahlmenü bleibt auf Touchgeräten nach der Auswahl zu; mit Tastatur bleibt der Fokus erhalten', async () => {
  const event = createPackages(makeEvent(3, { count: 4 }), catalog).event;
  for (const touch of [true, false]) {
    const { page } = await open(undefined, { event, viewport: { width: 390, height: 800 }, ...(touch ? { hasTouch: true, isMobile: true } : {}) });
    await go(page, 'bibliothek');
    const select = page.locator('[data-key="f-category"]');
    await select.evaluate((x) => { x.closest('details')?.setAttribute('open', ''); x.focus(); window.scrollTo(0, 60); }); const y = await page.evaluate(() => window.scrollY);
    await select.selectOption('humor'); await page.waitForTimeout(80);
    assert.equal(await select.inputValue(), 'humor');
    assert.equal(await page.evaluate(() => document.activeElement?.dataset.key === 'f-category'), !touch); assert.equal(await page.evaluate(() => window.scrollY), y);
  }
});
