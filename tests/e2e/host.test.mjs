import { after, test } from 'node:test';
import assert from 'node:assert/strict';
import { b, choose, go, open, readFileSync, save, shutdown, stored, tmp, writeTemp } from './helpers.mjs';
import { catalog, importAll, makeEvent, readyEvent, respond } from '../fixtures/make.mjs';
import { createPackages } from '../../src/state/event-store.js';
import { act } from '../../src/game/engine.js';
after(shutdown);
const textOnly = Object.fromEntries(['text', 'single_choice', 'multi_choice', 'dilemma', 'scale', 'number', 'ranking', 'person'].map((x) => [x, x === 'text']));

test('T14/T39 Gesperrter Speicher: Hinweis, weiter nutzbar, Sicherung und Wiederherstellung', async () => {
  const { page, log } = await open(undefined, { block: true });
  await page.getByText('Dieser Browser speichert hier nichts.').waitFor();
  await b(page, 'Neuer Spieleabend').click(); await page.locator('[data-key="ev-name"]').fill('Ohne Speicher'); await page.locator('[data-key="profile-cozy"]').click();
  await page.locator('[data-key="add-name"]').fill('Ada, Bo'); await page.keyboard.press('Enter');
  await b(page, 'Sicherung speichern').click();
  const path = await save(page, () => b(page, 'Speichern').click());
  assert.deepEqual(log.errors, []);
  const two = await open();
  await choose(two.page, () => two.page.getByText('Sicherung importieren').click(), path);
  await b(two.page, 'Wiederherstellen').click();
  await two.page.locator('[data-key="ev-name"]').waitFor();
  assert.equal((await stored(two.page))[0].participants.length, 2);
  // Beschädigte Sicherung verändert nichts
  await go(two.page, 'start');
  const bad = writeTemp('x.json', readFileSync(path, 'utf8').replace('"Ada"', '"Eva"'));
  await choose(two.page, () => two.page.getByText('Sicherung importieren').click(), bad);
  await two.page.locator('.toast-error').waitFor();
  assert.equal((await stored(two.page))[0].participants[0].name, 'Ada');
});

test('T24 Private Erfassung am Gastgebergerät zeigt nichts Fremdes und nichts danach', async () => {
  const e = readyEvent(3, { count: 3, formats: textOnly }, 2);
  const { page, log } = await open(undefined, { event: e });
  await go(page, 'abend');
  await b(page, 'Optionen für Cem').click(); await b(page, 'Hier am Gerät antworten').click();
  await page.getByText('Alle anderen schauen bitte weg.').waitFor();
  await b(page, 'Ich bin Cem').click();
  await b(page, 'Los geht’s').click();
  for (let i = 0; i < 3; i += 1) { assert.doesNotMatch(await page.content(), /GEHEIM|GRUND/); await page.locator('[data-key="a-text"]').fill(`PRIVAT${i}`); await page.locator('[data-key="weiter"]').click(); }
  await b(page, 'Ohne eigene Frage weiter').click(); await b(page, 'Abschließen und verbergen').click();
  await page.getByText('3 von 3 Rückgaben importiert').waitFor();
  assert.doesNotMatch(await page.content(), /PRIVAT|GEHEIM/);
  assert.equal(Object.keys((await stored(page))[0].captureDrafts).length, 0);
  // Browser-Zurück führt nicht zu Antworten
  await page.goBack(); await page.waitForTimeout(150);
  assert.doesNotMatch(await page.locator('body').innerHTML(), /PRIVAT\d/);
  assert.deepEqual(log.errors, []);
});

test('T24 Unterbrochene Erfassung bleibt verborgen und lässt sich fortsetzen', async () => {
  const e = createPackages(makeEvent(3, { count: 3, formats: textOnly }), catalog).event;
  const { page } = await open(undefined, { event: e });
  const start = async () => { await go(page, 'abend'); await b(page, 'Optionen für Ada').click(); await b(page, 'Hier am Gerät antworten').click(); await b(page, 'Ich bin Ada').click(); await b(page, 'Los geht’s').click(); };
  await start(); await page.locator('[data-key="a-text"]').fill('HALB'); await b(page, 'Später weitermachen').click();
  await page.getByText('0 von 3 Rückgaben importiert').waitFor();
  assert.doesNotMatch(await page.content(), /HALB/);
  await page.reload(); await start();
  assert.equal(await page.locator('[data-key="a-text"]').inputValue(), 'HALB');
});

test('T23 Textfragebogen: speichern, ausfüllen, einfügen, importieren', async () => {
  const e = createPackages(makeEvent(3, { count: 3, formats: textOnly }), catalog).event;
  const { page } = await open(undefined, { event: e });
  await go(page, 'abend'); await b(page, 'Optionen für Ada').click(); await b(page, 'Textfragebogen').click();
  const text = readFileSync(await save(page, () => b(page, 'Als Textdatei speichern').click()), 'utf8');
  const filled = text.replace(/^(Antwort:)[ \t]*$/gm, '$1 TEXTANTWORT').replace(/(\[\[ANONYM[^]*?Antwort:) TEXTANTWORT/, '$1 ja');
  assert.notEqual(filled, text);
  await b(page, 'Rückgaben importieren').click(); await page.getByText('Text statt Datei einfügen').click();
  await page.locator('[data-key="paste"]').fill(filled); await b(page, 'Text prüfen').click();
  assert.equal(await page.locator('.import.is-new').count(), 1);
  assert.doesNotMatch(await page.content(), /TEXTANTWORT/);
  await page.locator('[data-key="commit-import"]').click();
  await page.getByText('1 von 3 Rückgaben importiert').waitFor();
});

test('T18/T20 Konflikt und ältere Fassung nur mit ausdrücklicher Bestätigung', async () => {
  const e0 = createPackages(makeEvent(3, { count: 3, formats: textOnly }), catalog).event; const pid = e0.participants[0].id;
  const a = respond(e0, pid).response; const c = respond(e0, pid, { reason: false }).response;
  const e = importAll(e0, [a]);
  const { page } = await open(undefined, { event: e }); await go(page, 'abend');
  await b(page, 'Rückgaben importieren').click();
  await choose(page, () => b(page, 'Dateien auswählen').click(), [writeTemp('b.json', JSON.stringify(c))]);
  await page.locator('.import.is-conflict').waitFor();
  assert.equal(await page.locator('[data-key="commit-import"]').innerText(), 'Schließen');
  await b(page, 'Trotzdem diese Fassung verwenden').click(); await b(page, 'Diese verwenden').click();
  await page.locator('[data-key="commit-import"]').click();
  assert.doesNotMatch(JSON.stringify((await stored(page))[0].responses), /GRUND/);
});

test('T04 Gleiche Namen: getrennte Dateien; ZIP mit allen Dateien', async () => {
  const e = createPackages(makeEvent(3, { count: 3 }, ['Jo', 'Jo', 'Kim']), catalog).event;
  const { page } = await open(undefined, { event: e }); await go(page, 'abend');
  const dir = tmp(); const one = await save(page, () => b(page, 'Datei speichern').first().click(), dir); const two = await save(page, () => b(page, 'Datei speichern').first().click(), dir);
  assert.notEqual(one, two);
  const zip = await save(page, () => b(page, 'Alle Dateien als ZIP').click(), dir);
  const { execFileSync } = await import('node:child_process');
  assert.equal(execFileSync('python3', ['-c', 'import sys,zipfile;z=zipfile.ZipFile(sys.argv[1]);print(z.testzip(),len(set(z.namelist())))', zip]).toString().trim(), 'None 3');
});

test('T06/T41 Manuelle Kontrolle: austauschen und anheften erzeugt ein neues Paket', async () => {
  const e = createPackages(makeEvent(3, { count: 4 }), catalog).event;
  const { page, log } = await open(undefined, { event: e }); await go(page, 'abend');
  await b(page, 'Optionen für Ada').click(); await b(page, 'Fragen ansehen und bearbeiten').click(); await b(page, 'Fragen anzeigen').click();
  const texts = () => page.locator('.manual p').allInnerTexts();
  const before = await texts();
  await page.locator('[data-key="pin-0"]').click(); await b(page, 'Nicht angeheftete neu mischen').click();
  const after2 = await texts();
  assert.equal(after2[0], before[0]); assert.notDeepEqual(after2.slice(1), before.slice(1));
  await b(page, 'Frage hinzufügen').click(); await page.locator('.pick button').first().click();
  assert.equal((await texts()).length, 5);
  await b(page, 'Änderungen übernehmen').click();
  const now = (await stored(page))[0];
  assert.notEqual(now.participants[0].packageId, e.participants[0].packageId);
  assert.equal(now.assignments[now.participants[0].packageId].questions.length, 5);
  assert.deepEqual(log.errors, []);
});

test('T41/T42 Bibliothek: Suche, Editor, Favorit, Masse, eigene Kategorie, Paket, Wiederherstellung', { timeout: 60000 }, async () => {
  const { page, log } = await open(); await go(page, 'bibliothek');
  await page.locator('[data-key="lib-search"]').fill('Lieblingsgericht'); await page.waitForTimeout(350);
  assert.ok(await page.locator('.lib li').count() < 15);
  assert.equal(await page.evaluate(() => document.activeElement.dataset.key), 'lib-search');
  await page.locator('.lib-main').first().click(); await b(page, 'Bearbeiten').click();
  await page.locator('[data-key="ed-promptSelf"]').fill('Was ist dein allerliebstes Testgericht?'); await b(page, 'Speichern').click();
  await page.locator('[data-key="lib-search"]').fill('Testgericht'); await page.waitForTimeout(350);
  await page.locator('.lib-main').first().click();
  assert.match(await page.locator('.game-preview').innerText(), /Was hat Alex geantwortet\?.*Testgericht/s);
  await b(page, 'Original wiederherstellen').click(); await page.locator('.preview-q', { hasText: 'Lieblingsgericht' }).waitFor(); await page.keyboard.press('Escape');
  // Neue Frage mit Fehler, dann gültig
  await b(page, 'Neue Frage').click(); await b(page, 'Speichern').click(); await page.locator('dialog .notice-error').waitFor();
  await page.locator('[data-key="ed-type"]').selectOption('single_choice');
  await page.locator('[data-key="ed-promptSelf"]').fill('Welche Probefrage wählst du?');
  for (const [k, v] of [['a', 'Eins'], ['b', 'Zwei'], ['c', 'Drei']]) await page.locator(`[data-key="opt-${k}"]`).fill(v);
  await b(page, 'Speichern').click(); await page.getByText(/Frage gespeichert|Gespeichert\. Klingt/).first().waitFor();
  await page.locator('[data-key="lib-search"]').fill('Probefrage'); await page.waitForTimeout(350);
  assert.equal(await page.locator('.lib li').count(), 1);
  await b(page, 'Zu Favoriten').click(); assert.equal(await b(page, 'Aus Favoriten entfernen').count(), 1);
  // Massenbearbeitung mit Vorschau
  await page.locator('.lib input[type=checkbox]').check(); await page.locator('[data-key="bulk"]').click();
  await page.locator('[data-key="b-active"]').selectOption('no'); await page.getByText('ausschalten', { exact: true }).waitFor();
  await b(page, 'Auf 1 Frage anwenden').click(); assert.equal(await page.locator('.lib .is-off').count(), 1);
  // Export und Import in eine frische Bibliothek
  await b(page, 'Weitere Werkzeuge').click(); await page.getByText('Fragenpaket exportieren').click(); await page.getByText('Eigene Fragen').last().click();
  const pack = await save(page, () => b(page, 'Speichern').click());
  const two = await open(); await go(two.page, 'bibliothek'); await b(two.page, 'Weitere Werkzeuge').click();
  await choose(two.page, () => two.page.getByText('Fragenpaket importieren').click(), pack);
  await two.page.locator('dialog[open] .btn-primary').click();
  await two.page.getByText('1 eigene').waitFor();
  assert.equal(JSON.parse(await two.page.evaluate(() => localStorage['aag:v1:library'])).custom[0].promptSelf, 'Welche Probefrage wählst du?');
  await b(two.page, 'Weitere Werkzeuge').click();
  await choose(two.page, () => two.page.getByText('Fragenpaket importieren').click(), writeTemp('x.json', '{"foo":1}'));
  await two.page.locator('.toast-error').waitFor();
  assert.deepEqual([log.errors, two.log.errors], [[], []]);
});

test('T43 Gastgeberseite: HTML in Namen, Fragen und Antworten wird nie ausgeführt', async () => {
  const evil = '<img src=x onerror=window.XSS=1>';
  let e = createPackages(makeEvent(3, { count: 3, formats: textOnly }, [evil, 'Bo 🦊', 'Çem']), catalog).event; e.name = `</script>${evil}`;
  e = importAll(e, e.participants.map((p) => { const { packageId, ...r } = respond(e, p.id).response; return { packageId, ...r }; }));
  for (const r of Object.values(e.responses)) for (const a of Object.values(r.answers)) { a.value = evil; a.reason = evil; }
  Object.assign(e.gameSettings, { actionEvery: 0, roundWeights: { dilemma: 0, estimate: 0, anonymous: 0, compare: 0, who: 0, spontaneous: 0, custom: 0, classic: 10 } });
  const { page, log } = await open(undefined, { event: act(e, catalog, 'start') });
  for (const r of ['start', 'einrichten/2', 'einrichten/4', 'abend', 'spiel']) { await go(page, r); assert.equal(await page.locator('#app img').count(), 0); }
  await page.waitForTimeout(470); await page.locator('[data-key="main"]').click(); await page.locator('.reveal', { hasText: 'onerror' }).first().waitFor();
  assert.equal(await page.evaluate(() => window.XSS), undefined);
  await go(page, 'abend'); const f = await save(page, () => b(page, 'Alle Dateien als ZIP').click()); assert.ok(f);
  assert.deepEqual(log, { errors: [], requests: [] });
});

test('Beschädigte gespeicherte Daten: Hinweis statt leerer Seite', async () => {
  const { page, log } = await open(undefined, { library: { kaputt: true }, settings: { activeEvent: 'gibtsnicht' } });
  await page.getByText('Gespeicherte Daten waren beschädigt').waitFor();
  await go(page, 'spiel'); await page.locator('.hero').waitFor();
  assert.deepEqual(log.errors, []);
});
