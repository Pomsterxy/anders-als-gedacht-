// Das Handy ist das Hauptgerät: Bedienung ohne Tastatur, Sichern über das Teilen-Menü, Bildschirm bleibt an.
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { b, go, open, shutdown } from './helpers.mjs';
import { readyEvent } from '../fixtures/make.mjs';

after(shutdown);
const PHONE = { viewport: { width: 375, height: 667 }, hasTouch: true, isMobile: true };

test('Einrichten: Weiter immer sichtbar, Zahlen per Plus und Minus', async () => {
  const { page, log } = await open(undefined, { ...PHONE, event: readyEvent(5, { count: 12 }, 3) });
  await go(page, 'einrichten/3');
  const box = await page.locator('[data-key="wizard-next"]').boundingBox();
  assert.ok(box.y >= 0 && box.y + box.height <= 667, 'Weiter liegt ohne Scrollen im Bild');
  const count = page.getByLabel('Fragen pro Person');
  assert.equal(await count.inputValue(), '12');
  for (const [key, value] of [['count-plus', '13'], ['count-plus', '14'], ['count-minus', '13']]) { await page.locator(`[data-key="${key}"]`).tap(); assert.equal(await count.inputValue(), value); }
  await page.reload(); assert.equal(await count.inputValue(), '13');
  await count.fill('1'); await count.press('Tab'); await page.locator('[data-key="count-minus"]').tap(); assert.equal(await count.inputValue(), '1');
  assert.deepEqual(log.errors, []);
});

test('Sicherung über das Teilen-Menü, Abbrechen gilt nicht als gesichert', async () => {
  const { page, log } = await open(undefined, { ...PHONE, event: readyEvent(3, { count: 4 }, 3) });
  await page.evaluate(() => { window.shared = []; window.refuse = true; navigator.canShare = () => true; navigator.share = async ({ files }) => { if (window.refuse) throw new DOMException('', 'AbortError'); window.shared.push(files[0].name); }; });
  await go(page, 'hilfe'); await b(page, 'Sicherung speichern').click();
  const save = page.locator('dialog').getByRole('button', { name: 'Speichern', exact: true });
  await save.click(); await page.waitForTimeout(100); assert.equal(await page.locator('dialog[open]').count(), 1);
  await page.evaluate(() => { window.refuse = false; }); await save.click();
  await page.locator('dialog[open]').waitFor({ state: 'detached' });
  const shared = await page.evaluate(() => window.shared); assert.equal(shared.length, 1); assert.match(shared[0], /\.json$/);
  assert.deepEqual(log.errors, []);
});

test('Bildschirm bleibt nur während des laufenden Spiels an', async () => {
  const { page, log } = await open(undefined, { ...PHONE, event: readyEvent(3, { count: 4 }, 3) });
  await page.evaluate(() => { window.locks = 0; Object.defineProperty(navigator, 'wakeLock', { configurable: true, value: { request: async () => { window.locks += 1; return { addEventListener() {}, release: async () => { window.locks -= 1; } }; } } }); });
  const locks = (n) => page.waitForFunction((x) => window.locks === x, n, { timeout: 3000 });
  await go(page, 'spielstart'); await locks(0); await b(page, 'Spiel starten').click(); await locks(1);
  await b(page, 'Pause').click(); await locks(0); await b(page, 'Weiterspielen').click(); await locks(1);
  assert.deepEqual(log.errors, []);
});
