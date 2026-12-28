// Vollständiger Abend über die echte Oberfläche: Einrichtung → Dateien → Teilnehmende → Import → Spiel → Löschen
import { after, test } from 'node:test';
import assert from 'node:assert/strict';
import { b, choose, go, open, readFileSync, save, shutdown, stored, tmp, writeTemp } from './helpers.mjs';
after(shutdown);

/** Beantwortet einen Teilnehmer-Fragebogen von der Begrüßung bis zur Antwortdatei. */
export async function answerAll(page, { secret = 'GEHEIM', reason } = {}) {
  await b(page, 'Los geht’s').click();
  const seen = new Set();
  for (let i = 0; i < 60; i += 1) {
    if (await page.getByRole('heading', { name: 'Hast du selbst eine Frage?' }).count()) break;
    const radios = page.locator('.answers input[type=radio]'); const boxes = page.locator('.answers input[type=checkbox]');
    if (await page.locator('[data-key="a-text"]').count()) { await page.locator('[data-key="a-text"]').fill(`${secret}-${i}`); seen.add('text'); }
    else if (await page.locator('[data-key="a-number"]').count()) { await page.locator('[data-key="a-number"]').fill('3'); const range = (await page.locator('main').innerText()).match(/von (\d+) bis/); if (range) await page.locator('[data-key="a-number"]').fill(range[1]); seen.add('number'); }
    else if (await page.locator('.rank').count()) { const n = await page.locator('.rank').count(); for (let k = n - 1; k >= 0; k -= 1) await page.locator('.rank').nth(k).click(); seen.add('ranking'); }
    else if (await boxes.count()) { await boxes.first().check({ force: true }); seen.add('multi'); }
    else if (await radios.count()) { await radios.nth(1).check({ force: true }); seen.add('radio'); }
    if (reason && i === 0) { await page.getByText('Begründung hinzufügen').click(); await page.locator('[data-key="reason"]').fill(reason); }
    await page.locator('[data-key="weiter"]').click();
  }
  await page.locator('.p-foot .btn-primary').click();
  await page.getByText('Ja, gern').click();
  return seen;
}

test('T01/T02/T09/T10/T12/T16/T25/T33/T34/T37/T38/T47/T50 Vollständiger Ablauf über die Oberfläche', { timeout: 110000 }, async () => {
  const dir = tmp();
  const { page, log } = await open();
  assert.equal(await page.title(), 'ANDERS ALS GEDACHT');
  await b(page, 'Neuer Spieleabend').click();
  await page.locator('[data-key="ev-name"]').fill('Probeabend');
  await page.locator('[data-key="profile-party"]').click();
  await page.locator('[data-key="add-name"]').fill('Ada, Bruno, Cem');
  await page.keyboard.press('Enter');
  await page.locator('[data-key="add-name"]').fill('Dana');
  await b(page, 'Hinzufügen').click();
  assert.equal(await page.locator('.people li').count(), 4);
  await page.locator('[data-key="wizard-next"]').click();
  // T02: Profilwerte plausibel und im Expertenmodus änderbar
  await b(page, 'Experte').click();
  assert.equal(await page.locator('[data-key="count"]').inputValue(), '12');
  await page.locator('[data-key="count"]').fill('10'); await page.locator('[data-key="count"]').press('Tab');
  assert.equal((await stored(page))[0].config.count, 10);
  await page.locator('[data-key="wizard-next"]').click();
  await page.locator('[data-key="wizard-next"]').click();
  await page.getByText('0 von 4 Rückgaben importiert').waitFor();
  // Dateien speichern
  const files = [];
  for (let i = 0; i < 4; i += 1) files.push(await save(page, () => b(page, 'Datei speichern').first().click(), dir));
  assert.match(files[0], /AAG_Probeabend_Ada_Fragen\.html$/);
  const e = (await stored(page))[0];
  // T09: eine Datei enthält weder fremde Paket- noch die Hauptdaten
  const html = readFileSync(files[0], 'utf8');
  for (const p of e.participants.slice(1)) assert.ok(!html.includes(p.packageId));
  assert.ok(html.length < 400000);
  // Drei Personen antworten auf getrennten „Geräten“
  const answers = await Promise.all(files.slice(0, 3).map(async (f, i) => {
    const p = await open(f, { viewport: { width: 390, height: 780 } });
    await answerAll(p.page, { secret: `GEHEIM${i}`, reason: `WARUM${i}` });
    const path = await save(p.page, () => b(p.page, 'Antwortdatei erstellen').click(), dir);
    await p.page.getByText('Deine Antwortdatei ist fertig').waitFor();
    assert.deepEqual(p.log, { errors: [], requests: [] });
    await p.context.close();
    return path;
  }));
  // Import von zwei Dateien samt einer kaputten
  const broken = writeTemp('kaputt.json', '{"type":');
  await b(page, 'Rückgaben importieren').click();
  await choose(page, () => b(page, 'Dateien auswählen').click(), [answers[0], answers[1], broken]);
  await page.locator('.import.is-new').nth(2 - 1).waitFor(); assert.equal(await page.locator('.import.is-new').count(), 2);
  assert.equal(await page.locator('.import.is-error').count(), 1);
  assert.doesNotMatch(await page.content(), /GEHEIM|WARUM/);
  await page.locator('[data-key="commit-import"]').click();
  await page.getByText('2 von 4 Rückgaben importiert').waitFor();
  // Rückgängig und wiederholen
  await b(page, 'Rückgängig machen').click();
  await page.getByText('0 von 4 Rückgaben importiert').waitFor();
  await b(page, 'Rückgaben importieren').click();
  await choose(page, () => b(page, 'Dateien auswählen').click(), [answers[0], answers[1]]);
  await page.locator('[data-key="commit-import"]').click();
  for (const r of ['start', 'einrichten/2', 'einrichten/4', 'hilfe', 'bibliothek', 'abend', 'spielstart']) { await go(page, r); assert.doesNotMatch(await page.content(), /GEHEIM|WARUM/, r); }
  await b(page, 'Spiel starten').click();
  assert.doesNotMatch(await page.content(), /WARUM/);
  let revealed = 0;
  for (let i = 0; i < 4; i += 1) {
    await page.waitForTimeout(470);
    const main = page.locator('[data-key="main"]');
    if (/aufdecken/.test(await main.innerText())) { await main.click(); revealed += 1; await page.waitForTimeout(470); }
    await main.click();
  }
  assert.ok(revealed > 0);
  // Pause, Neuladen, Nachimport, weiterspielen
  await b(page, 'Pause').click();
  const before = (await stored(page))[0].session;
  await page.reload();
  assert.equal(await page.getByRole('heading', { name: 'Pause' }).count(), 1);
  await b(page, 'Rückgaben importieren').click();
  await choose(page, () => b(page, 'Dateien auswählen').click(), [answers[2]]);
  await page.locator('[data-key="commit-import"]').click();
  await b(page, 'Weiterspielen').click();
  const now = (await stored(page))[0];
  assert.equal(now.session.history.length, before.history.length);
  assert.equal(Object.keys(now.responses).length, 3);
  await b(page, 'Spielmenü').click(); await b(page, 'Spiel beenden').click(); await b(page, 'Beenden').click();
  await page.getByText('Das war euer Abend').waitFor();
  const review = await page.locator('main').innerText();
  assert.equal(Number(review.match(/Karten gespielt\s+(\d+)/)[1]), (await stored(page))[0].session.history.filter((x) => x.result === 'played').length);
  assert.doesNotMatch(review, /Ada|Bruno|GEHEIM/);
  // Löschen: Bibliothek und Einstellungen bleiben
  await page.evaluate(() => localStorage.setItem('aag:v1:library', localStorage.getItem('aag:v1:library') || '{"probe":1}'));
  await b(page, 'Spieleabend löschen').click();
  await page.getByText(/verschickte und heruntergeladene Dateien/).waitFor();
  await b(page, 'Endgültig löschen').click();
  await page.locator('.hero').waitFor();
  const keys = await page.evaluate(() => Object.keys(localStorage));
  assert.ok(!keys.some((k) => k.includes('event')), keys.join());
  assert.ok(keys.includes('aag:v1:library') && keys.includes('aag:v1:settings'));
  assert.doesNotMatch(await page.evaluate(() => JSON.stringify(localStorage)), /GEHEIM|WARUM|Ada/);
  // T50: neuer Abend ist leer
  await b(page, 'Neuer Spieleabend').click(); await page.locator('[data-key="profile-cozy"]').click();
  const fresh = (await stored(page))[0];
  assert.deepEqual([fresh.participants.length, Object.keys(fresh.responses).length, fresh.session], [0, 0, null]);
  assert.deepEqual(log, { errors: [], requests: [] });
});
