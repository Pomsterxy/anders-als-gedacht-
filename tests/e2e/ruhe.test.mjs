// Beim Antworten und Auswählen darf die Seite nicht springen und kein Menü wieder aufklappen.
import { after, test } from 'node:test';
import assert from 'node:assert/strict';
import { answerAll, b, go, join, open, readFileSync, ROOT, shutdown, writeTemp } from './helpers.mjs';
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
    // Erst messen, wenn die neue Karte ausgeteilt ist
    await page.evaluate(() => Promise.all(document.getAnimations().map((x) => x.finished)));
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

test('Bewegung nur als Antwort auf eine Handlung, auf Wunsch gar nicht', async () => {
  const event = createPackages(makeEvent(3, { count: 4 }), catalog).event; const pkg = packageFor(event, event.participants[0].id);
  const file = writeTemp('karten.html', participantHtml(readFileSync(join(ROOT, 'tests/output/participant-template.html'), 'utf8'), pkg));
  for (const reducedMotion of ['no-preference', 'reduce']) {
    const moving = reducedMotion === 'no-preference';
    const { page, log } = await open(file, { reducedMotion, viewport: { width: 390, height: 800 } });
    const running = () => page.evaluate(() => document.getAnimations().map((a) => a.animationName).filter(Boolean));
    await b(page, 'Los geht’s').click(); assert.equal((await running()).includes('deal'), moving);
    assert.equal(await page.locator('.deck span').count(), pkg.questions.length); assert.equal(await page.locator('.deck .is-now').count(), 1);
    await page.locator('[data-key="weiter"]').click(); await page.locator('[data-key="zurueck"]').click(); assert.equal((await running()).includes('deal-back'), moving);
    await page.locator('[data-key="zurueck"]').click();
    await answerAll(page); await b(page, 'Antwortdatei erstellen').click(); assert.equal(await page.locator('.burst').count(), moving ? 1 : 0);
    if (moving) await page.locator('.burst').waitFor({ state: 'detached' });
    assert.deepEqual(log.errors, []);
  }
});

test('Handy: Navigation unten verdeckt am Seitenende nichts', async () => {
  const event = createPackages(makeEvent(3, { count: 4 }), catalog).event;
  const { page } = await open(undefined, { event, viewport: { width: 390, height: 700 } });
  for (const path of ['start', 'abend', 'bibliothek', 'hilfe', 'einrichten/2', 'spielstart']) {
    await go(page, path); await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight));
    const [last, nav] = await page.evaluate(() => [Math.max(...[...document.querySelectorAll('main button, main p, main input')].filter((x) => x.checkVisibility() && !x.closest('.wizard-nav')).map((x) => x.getBoundingClientRect().bottom)), [...document.querySelectorAll('.top nav, .wizard-nav')].find((x) => x.checkVisibility()).getBoundingClientRect().top]);
    assert.ok(last <= nav, `${path}: ${last} > ${nav}`);
  }
});
