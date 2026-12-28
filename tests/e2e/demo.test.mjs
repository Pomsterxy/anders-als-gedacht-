// Die ausgelieferten Demo-Dateien funktionieren mit der ausgelieferten Hauptdatei.
import { after, test } from 'node:test';
import assert from 'node:assert/strict';
import { b, choose, join, MAIN, open, readFileSync, ROOT, shutdown } from './helpers.mjs';
import { readPack } from '../../src/state/library-store.js';
after(shutdown);
const demo = (n) => join(ROOT, 'demo', n);
test('Demo: Sicherung laden, Antwort importieren, spielen; Einladung öffnen', async () => {
  const { page, log } = await open();
  await choose(page, () => page.getByText('Sicherung importieren').click(), demo('1_Demo-Abend_Sicherung.json'));
  await b(page, 'Wiederherstellen').click(); await page.getByText('3 von 4 Rückgaben importiert').waitFor();
  await b(page, 'Rückgaben importieren').click();
  await choose(page, () => b(page, 'Dateien auswählen').click(), demo('3_Demo-Antwort_Jonas.json'));
  await page.locator('[data-key="commit-import"]').click(); await page.getByText('4 von 4 Rückgaben importiert').waitFor();
  await b(page, 'Spiel vorbereiten').click(); await b(page, 'Spiel starten').click(); await page.locator('.g-card').waitFor();
  const inv = await open(demo('2_Demo-Einladung_Jonas.html'), { viewport: { width: 390, height: 800 } });
  await inv.page.getByText('Hallo Jonas!').waitFor();
  assert.deepEqual([log, inv.log], [{ errors: [], requests: [] }, { errors: [], requests: [] }]);
});
test('T01/T47 Auslieferung enthält keine externe Abhängigkeit; Fragenpaket ist gültig', () => {
  const html = readFileSync(MAIN, 'utf8');
  assert.doesNotMatch(html, /<(script|link|img|iframe)[^>]+(src|href)="https?:/i);
  assert.doesNotMatch(html, /\b(fetch|XMLHttpRequest|WebSocket|sendBeacon|EventSource|importScripts)\s*\(|serviceWorker|\beval\(|new Function/);
  assert.match(html, /connect-src 'none'/);
  const pack = JSON.parse(readFileSync(join(ROOT, 'dist/AAG_Fragenpaket_Original.json'), 'utf8'));
  assert.ok(readPack(pack)); assert.ok(pack.questions.length >= 1001);
});
