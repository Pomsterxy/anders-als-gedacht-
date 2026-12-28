// WhatsApp: Teilen-Menü und Links werden nachgebildet, es wird nichts verschickt.
import { after, test } from 'node:test';
import assert from 'node:assert/strict';
import { answerAll, b, choose, go, open, overflow, save, shutdown, stored, writeTemp } from './helpers.mjs';
import { catalog, makeEvent } from '../fixtures/make.mjs';
import { createPackages } from '../../src/state/event-store.js';
after(shutdown);
const event = (count = 4) => createPackages(makeEvent(3, { count }), catalog).event;
const fake = (page, share) => page.evaluate((withShare) => {
  window.links = []; window.shared = [];
  const click = HTMLAnchorElement.prototype.click;
  HTMLAnchorElement.prototype.click = function () { if (this.href.startsWith('https:')) window.links.push(this.href); else click.call(this); };
  if (!withShare) return;
  navigator.canShare = () => true;
  navigator.share = async ({ files, ...rest }) => { if (window.cancel) throw new DOMException('', 'AbortError'); window.shared.push({ name: files[0].name, type: files[0].type, text: await files[0].text(), rest: Object.keys(rest) }); };
}, share);
const text = (link) => decodeURIComponent(link.split('?text=')[1]);

test('Handy: Fragebogen teilen, Nachricht öffnen, Antwort teilen und importieren', async () => {
  const { page, log } = await open(undefined, { event: event(), viewport: { width: 390, height: 800 } });
  await fake(page, true); await go(page, 'abend');
  await b(page, 'Per WhatsApp').first().click();
  await page.evaluate(() => { window.cancel = true; }); await b(page, 'Datei teilen').click(); await page.waitForTimeout(100);
  assert.equal((await stored(page))[0].participants[0].fileCreatedAt, null, 'Abbruch zählt nicht');
  await page.evaluate(() => { window.cancel = false; }); await b(page, 'Datei teilen').click(); await page.getByText('Datei übergeben').waitFor();
  const [file] = await page.evaluate(() => window.shared);
  assert.match(file.name, /Ada.*\.html$/); assert.equal(file.type, 'text/html'); assert.deepEqual(file.rest, []);
  await b(page, 'In WhatsApp öffnen').click();
  const [link] = await page.evaluate(() => window.links);
  assert.ok(link.startsWith('https://wa.me/?text=')); assert.match(text(link), /Hallo Ada/); assert.ok(text(link).includes(file.name));
  assert.equal(await overflow(page), '');
  assert.equal((await stored(page))[0].participants[0].sentAt, null, 'nie von selbst als verschickt gemeldet');
  await page.locator('dialog').getByRole('button', { name: 'Als verschickt markieren' }).click(); await b(page, 'Erinnerung senden').click(); await b(page, 'In WhatsApp öffnen').click();
  assert.match(text((await page.evaluate(() => window.links))[1]), /Erinnerung/);

  const p = await open(writeTemp('geteilt.html', file.text), { viewport: { width: 390, height: 800 } });
  await fake(p.page, true); await answerAll(p.page);
  await save(p.page, () => b(p.page, 'Antwortdatei erstellen').click());
  await b(p.page, 'Per WhatsApp & Co. teilen').click(); await p.page.getByText('Datei übergeben').waitFor();
  const [answer] = await p.page.evaluate(() => window.shared);
  assert.match(answer.name, /_r1\.txt$/); assert.equal(answer.type, 'text/plain');
  await b(page, 'Rückgaben importieren').click(); await choose(page, () => b(page, 'Dateien auswählen').click(), [writeTemp(answer.name, answer.text)]);
  await page.locator('.import.is-new').waitFor(); await page.locator('[data-key="commit-import"]').click(); await page.getByText('1 von 3 Rückgaben importiert').waitFor();
  assert.deepEqual([log, p.log], [{ errors: [], requests: [] }, { errors: [], requests: [] }]);
});

test('Ohne Teilen-Menü: Datei speichern und Nachricht öffnen', async () => {
  const { page } = await open(undefined, { event: event() });
  await fake(page, false); await page.evaluate(() => { navigator.canShare = undefined; }); await go(page, 'abend');
  await b(page, 'Per WhatsApp').first().click();
  const f = await save(page, () => page.locator('dialog').getByRole('button', { name: 'Datei speichern' }).click()); assert.match(f, /\.html$/);
  await b(page, 'In WhatsApp öffnen').click(); assert.equal((await page.evaluate(() => window.links)).length, 1);
});

test('Textfragebogen: kurz als Link, lang über die Zwischenablage, nie abgeschnitten', async () => {
  for (const [count, short] of [[1, true], [40, false]]) {
    const { page } = await open(undefined, { event: event(count) });
    await fake(page, false); await go(page, 'abend');
    await b(page, 'Optionen für Ada').click(); await b(page, 'Textfragebogen').click(); await page.locator('dialog').getByRole('button', { name: 'Per WhatsApp' }).click();
    if (!short) await page.getByText('wurde kopiert').waitFor();
    const [link] = await page.evaluate(() => window.links);
    assert.ok(link.length <= 6000); if (short) assert.match(text(link), /\[\[ENDE\]\]$/); else assert.equal(text(link), '');
  }
});
