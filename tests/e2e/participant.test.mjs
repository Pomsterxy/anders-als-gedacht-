import { after, test } from 'node:test';
import assert from 'node:assert/strict';
import { b, choose, join, open, overflow, readFileSync, ROOT, save, shutdown, tmp, writeTemp } from './helpers.mjs';
import { catalog, makeEvent } from '../fixtures/make.mjs';
import { createPackages, packageFor } from '../../src/state/event-store.js';
import { participantHtml } from '../../src/participant/template.js';
import { analyzeBatch } from '../../src/transfer/response-import.js';
after(shutdown);
const template = readFileSync(join(ROOT, 'tests/output/participant-template.html'), 'utf8');
const formats = ['text', 'single_choice', 'multi_choice', 'dilemma', 'scale', 'number', 'ranking', 'person'];
const names = Object.fromEntries((await import('../../src/questions/builtin-catalog.js')).builtinCatalog().categories?.map((c) => [c.id, c.name]) || []);
function file(cfg = {}, people = undefined, mutate) {
  const e = createPackages(makeEvent(4, { count: 8, ...cfg }, people), catalog).event;
  const pid = e.participants[0].id;
  const pkg = packageFor(e, pid, Object.keys(names).length ? names : undefined);
  mutate?.(pkg);
  return { e, pid, pkg, path: writeTemp('Fragen.html', participantHtml(template, pkg)) };
}
const phone = { viewport: { width: 390, height: 780 }, hasTouch: true, isMobile: true };

test('T10/T12 Jedes Antwortformat per Oberfläche bedienen, exportieren und fehlerfrei importieren', { timeout: 90000 }, async () => {
  await Promise.all(formats.map(async (type) => {
    const f = file({ count: 3, formats: Object.fromEntries(formats.map((x) => [x, x === type])) });
    const { page, log, context } = await open(f.path, phone);
    await b(page, 'Los geht’s').click();
    const got = [];
    for (const { q } of f.pkg.questions) {
      assert.equal(q.answerType, type);
      if (type === 'text') await page.locator('[data-key="a-text"]').fill('Grüße 🎈 „Zitat“');
      else if (type === 'number') { await page.locator('[data-key="a-number"]').fill('abc'); assert.match(await page.locator('.error').innerText(), /Zahl von/); await page.locator('[data-key="a-number"]').fill(String(q.max)); }
      else if (type === 'ranking') { for (const o of [...q.options].reverse()) await page.locator(`[data-key="a-${o.id}"]`).tap(); }
      else if (type === 'multi_choice') { for (const o of q.options.slice(0, q.maxSelect)) await page.locator('.answer', { has: page.locator(`[data-key="a-${o.id}"]`) }).tap(); if (q.maxSelect < q.options.length) assert.ok(await page.locator('.answers input:disabled').count()); }
      else await page.locator('.answer, .step').last().tap();
      got.push(type);
      assert.equal(await overflow(page), '');
      await page.locator('[data-key="weiter"]').tap();
    }
    await b(page, 'Ohne eigene Frage weiter').tap();
    const path = await save(page, () => b(page, 'Antwortdatei erstellen').tap());
    const r = JSON.parse(readFileSync(path, 'utf8'));
    const [entry] = analyzeBatch(f.e, [{ name: 'x', text: JSON.stringify(r) }]);
    assert.equal(entry.state, 'new', entry.text); assert.equal(entry.count, 3);
    assert.deepEqual(log, { errors: [], requests: [] });
    await context.close();
  }));
});

test('T11 Grenze senken, Thema sperren, Frage tauschen, überspringen', async () => {
  const f = file({ count: 14, minIntensity: 1, maxIntensity: 3 });
  const { page, log } = await open(f.path, phone);
  await page.getByText('Nur locker', { exact: true }).click();
  await page.getByText('Themen ausschließen').click();
  const cat = f.pkg.questions[0].q.category;
  await page.locator(`[data-key="cat-${cat}"]`).uncheck({ force: true });
  await b(page, 'Los geht’s').click();
  await b(page, 'Übersicht').click();
  const all = [...f.pkg.questions, ...f.pkg.replacements].map((x) => x.q);
  const shown = await page.locator('.q-text').allInnerTexts();
  assert.ok(shown.length);
  for (const t of shown) { const q = all.find((x) => x.promptSelf === t.trim()); assert.equal(q.intensity, 1); assert.notEqual(q.category, cat); }
  await page.locator('.q-row').first().click();
  const old = await page.locator('#q-title').innerText();
  const swap = b(page, 'Andere Frage');
  if (await swap.isEnabled()) { await swap.click(); assert.notEqual(await page.locator('#q-title').innerText(), old); }
  await b(page, 'Überspringen').click();
  await b(page, 'Übersicht').click();
  assert.equal(await page.locator('.q-row.is-skipped').count(), 1);
  assert.deepEqual(log.errors, []);
});

test('T13/T19 Rücknahme und nicht freigegebene Inhalte verlassen das Gerät nicht', async () => {
  const f = file({ count: 3, formats: Object.fromEntries(formats.map((x) => [x, x === 'text'])) });
  const { page } = await open(f.path, phone);
  await b(page, 'Los geht’s').click();
  for (const t of ['ZURUECK', 'NICHTFREI', 'OFFEN']) {
    await page.locator('[data-key="a-text"]').fill(t);
    await page.getByText('Freigabe und Rücknahme').click();
    if (t === 'ZURUECK') await b(page, 'Antwort zurückziehen').click();
    if (t === 'NICHTFREI') await page.locator('[data-key="release"]').uncheck({ force: true });
    await page.locator('[data-key="weiter"]').click();
  }
  await page.locator('[data-key="own-text"]').fill('Was war euer peinlichster Tanz?');
  await b(page, 'Frage hinzufügen').click();
  await page.locator('.own-list li').waitFor();
  // Nur eingetippt, nicht „hinzugefügt“: geht trotzdem mit
  await page.locator('[data-key="own-text"]').fill('Wer von euch singt am lautesten?'); await b(page, 'Frage übernehmen und weiter').click();
  const text = readFileSync(await save(page, () => b(page, 'Antwortdatei erstellen').click()), 'utf8');
  assert.doesNotMatch(text, /ZURUECK|NICHTFREI/); assert.match(text, /OFFEN/); assert.match(text, /peinlichster Tanz/); assert.match(text, /singt am lautesten/);
  // Korrektur ergibt die nächste Fassung
  await b(page, 'Antworten ändern').click(); await page.locator('.q-row').first().click(); await page.locator('[data-key="a-text"]').fill('NEU');
  await b(page, 'Übersicht').click(); await b(page, 'Zum Abschluss').click(); await b(page, 'Weiter').click();
  const second = JSON.parse(readFileSync(await save(page, () => b(page, 'Antwortdatei erstellen').click()), 'utf8'));
  assert.equal(second.responseRevision, 2);
});

test('T15 Neuladen mitten im Fragebogen; Zwischenstand auf anderem Gerät laden', async () => {
  const f = file({ formats: { text: true, single_choice: false, multi_choice: false, dilemma: false, scale: false, number: false, ranking: false, person: false } });
  const { page } = await open(f.path, phone);
  await b(page, 'Los geht’s').click();
  await page.locator('[data-key="a-text"]').fill('MERKEN'); await page.locator('[data-key="weiter"]').click();
  const title = await page.locator('#q-title').innerText();
  await page.locator('[data-key="a-text"]').fill('ZWEI');
  await page.reload();
  assert.equal(await page.locator('#q-title').innerText(), title);
  assert.equal(await page.locator('[data-key="a-text"]').inputValue(), 'ZWEI');
  await b(page, 'Übersicht').click(); await b(page, 'Zwischenstand & Hilfe').click();
  const backup = await save(page, () => b(page, 'Zwischenstand sichern').click());
  const other = await open(f.path, { ...phone, block: true });
  assert.match(await other.page.locator('.save-status').innerText(), /nicht verfügbar/);
  await b(other.page, 'Los geht’s').click(); await b(other.page, 'Übersicht').click(); await b(other.page, 'Zwischenstand & Hilfe').click();
  await choose(other.page, () => b(other.page, 'Zwischenstand laden').click(), backup);
  await other.page.locator('.q-row').first().click();
  assert.equal(await other.page.locator('[data-key="a-text"]').inputValue(), 'MERKEN');
  assert.deepEqual(other.log.errors, []);
});

test('T43 Schädliche und ungewöhnliche Texte bleiben Text', async () => {
  const evil = '</script><img src=x onerror="window.XSS=1">'; const name = 'Zoë <b>🦊</b> \u2028';
  const f = file({ count: 3, formats: Object.fromEntries(formats.map((x) => [x, x === 'text'])) }, ['Zoë <b>🦊</b>', 'Bo', 'Cy', 'Di'], (p) => { p.eventName = evil; p.questions[0].q.promptSelf = `${evil}<!-- <script>window.XSS=2</script>`; });
  assert.ok(name);
  const { page, log } = await open(f.path, phone);
  await b(page, 'Los geht’s').click();
  assert.match(await page.locator('#q-title').innerText(), /<\/script><img src=x onerror/);
  await page.locator('[data-key="a-text"]').fill(evil);
  assert.equal(await page.evaluate(() => window.XSS), undefined);
  assert.equal(await page.locator('#app img').count(), 0);
  assert.deepEqual(log, { errors: [], requests: [] });
});

test('Eingaben löschen entfernt den lokalen Stand vollständig', async () => {
  const f = file({ count: 3, formats: Object.fromEntries(formats.map((x) => [x, x === 'text'])) });
  const { page } = await open(f.path, phone);
  await b(page, 'Los geht’s').click(); await page.locator('[data-key="a-text"]').fill('WEGDAMIT'); await page.waitForTimeout(450);
  assert.match(await page.evaluate(() => JSON.stringify(localStorage)), /WEGDAMIT/);
  await b(page, 'Übersicht').click(); await b(page, 'Zwischenstand & Hilfe').click(); await b(page, 'Alle meine Eingaben löschen').click(); await b(page, 'Löschen').click();
  await page.getByText('Hallo Ada!').waitFor(); await page.waitForTimeout(450);
  assert.doesNotMatch(await page.evaluate(() => JSON.stringify(localStorage)), /WEGDAMIT/);
});
