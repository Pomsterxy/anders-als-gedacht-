// Online-Übergabe im Browser: ein Link für alle, Antworten kommen von selbst.
import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { createRequire } from 'node:module';
import { answerAll, b, go, join, launch, overflow, readFileSync, ROOT, shutdown, watch } from './helpers.mjs';
import { catalog, makeEvent } from '../fixtures/make.mjs';
import { createStore } from '../fixtures/firestore.mjs';
import { createPackages } from '../../src/state/event-store.js';

let server; let base;
before(async () => { server = createServer((q, r) => { r.writeHead(q.url === '/' ? 200 : 404, { 'content-type': 'text/html' }).end(q.url === '/' ? readFileSync(join(ROOT, 'tests/output/web-online.html')) : ''); }); await new Promise((r) => { server.listen(0, '127.0.0.1', r); }); base = `http://localhost:${server.address().port}/`; });
after(async () => { await shutdown(); server.closeAllConnections(); server.close(); });
const event = () => createPackages(makeEvent(3, { count: 5 }), catalog).event;

async function visit(store, url, { event: e, ...options } = {}) {
  const context = await (await launch()).newContext({ viewport: { width: 375, height: 667 }, hasTouch: true, isMobile: true, serviceWorkers: 'block', ...options });
  context.setDefaultTimeout(8000); await store.attach(context);
  await context.addInitScript(() => { window.links = []; const click = HTMLAnchorElement.prototype.click; HTMLAnchorElement.prototype.click = function () { if (this.href.startsWith('https:')) window.links.push(this.href); else click.call(this); }; });
  const page = await context.newPage(); const log = { errors: [], requests: [] }; watch(page, log);
  if (e) { await page.goto(`${base}leer`); await page.evaluate((x) => { localStorage.setItem(`aag:v1:event:${x.id}`, JSON.stringify(x)); localStorage.setItem('aag:v1:settings', JSON.stringify({ activeEvent: x.id, sound: false })); }, e); }
  await page.goto(url); log.errors.length = 0;
  return { context, page, log };
}
const real = (log) => log.errors.filter((x) => !/Failed to load resource|ERR_|Service Worker registration blocked/.test(x));
const look = (page) => page.evaluate(() => { document.dispatchEvent(new Event('visibilitychange')); });
async function inviteAll(host) {
  await b(host.page, 'Einladung verschicken').tap(); await b(host.page, 'In WhatsApp öffnen').tap();
  const text = decodeURIComponent((await host.page.evaluate(() => window.links.at(-1))).split('?text=')[1]);
  await b(host.page, 'Schließen').first().tap(); return { text, link: /http\S+$/.exec(text)[0] };
}

test('Kompletter Weg: ein Link, Namen wählen, abschicken, Antworten sind da', async () => {
  const store = createStore(); const host = await visit(store, `${base}#/abend`, { event: event() });
  assert.equal(await overflow(host.page), '');
  const { text, link } = await inviteAll(host); assert.match(text, /^Hallo zusammen/); assert.ok(link.length < 100, 'kurzer Link');
  await host.page.getByText('Es fehlen noch Ada, Bruno und Cem').waitFor();

  const guest = await visit(store, link); await guest.page.getByRole('heading', { name: 'Wer bist du?' }).waitFor(); assert.equal(await overflow(guest.page), '');
  await guest.page.getByRole('button', { name: 'Bruno' }).tap(); await guest.page.getByRole('heading', { name: 'Hallo Bruno!' }).waitFor(); assert.equal(await overflow(guest.page), '');
  await b(guest.page, 'Ich bin nicht Bruno').tap(); await guest.page.getByRole('button', { name: 'Ada' }).tap();
  await answerAll(guest.page);
  store.setDown(true); await b(guest.page, 'Antworten abschicken').tap(); await guest.page.getByRole('heading', { name: 'Noch nicht abgeschickt' }).waitFor(); assert.equal(await overflow(guest.page), '');
  store.setDown(false); await b(guest.page, 'Noch einmal versuchen').tap(); await guest.page.getByRole('heading', { name: 'Angekommen!' }).waitFor();
  await guest.page.reload(); await guest.page.getByRole('heading', { name: 'Angekommen!' }).waitFor();

  await look(host.page); await host.page.getByText('1 von 3 haben geantwortet').waitFor(); await host.page.getByText('Ada hat geantwortet').first().waitFor();
  assert.ok(!(await host.page.locator('body').innerText()).includes('GEHEIM'), 'Antworten bleiben verborgen');
  // Geänderte Antworten ersetzen die alten ohne Zutun
  await b(guest.page, 'Antworten ändern').tap(); await b(guest.page, 'Zum Abschluss').tap(); await b(guest.page, 'Ohne eigene Frage weiter').tap(); await guest.page.getByText('Lieber nicht').tap();
  await guest.page.waitForTimeout(500); await guest.page.reload(); await guest.page.getByRole('heading', { name: 'Fast geschafft' }).waitFor(); // geändert, aber noch nicht abgeschickt
  await b(guest.page, 'Antworten abschicken').tap(); await guest.page.getByRole('heading', { name: 'Angekommen!' }).waitFor();
  await b(host.page, 'Jetzt prüfen').tap(); await host.page.waitForFunction(() => Object.keys(localStorage).some((k) => k.startsWith('aag:v1:event:') && Object.values(JSON.parse(localStorage[k]).responses).some((r) => r.revision === 2 && r.anonymousOk === false)));

  // Zweites Gerät sieht, wer schon geantwortet hat
  const second = await visit(store, link); await second.page.getByRole('button', { name: /Ada.*hat geantwortet/ }).tap(); await second.page.getByRole('heading', { name: 'Bist du Ada?' }).waitFor(); await b(second.page, 'Abbrechen').tap();
  await second.page.getByRole('button', { name: 'Cem' }).tap(); await answerAll(second.page); await b(second.page, 'Antworten abschicken').tap(); await second.page.getByRole('heading', { name: 'Angekommen!' }).waitFor();

  await b(host.page, 'Jetzt prüfen').tap(); await host.page.getByText('Es fehlt noch Bruno').waitFor();
  await b(host.page, 'Alle erinnern').tap(); assert.match(await host.page.locator('[data-key="invite-text"]').inputValue(), /Es fehlt noch Bruno/); await b(host.page, 'Schließen').first().tap();
  const all = store.seen.map((x) => x.url + x.text).join('\n'); for (const word of ['GEHEIM', 'Ada', 'Testabend']) assert.ok(!all.includes(word), 'nur verschlüsselt');
  for (const x of [host, guest, second]) assert.deepEqual(real(x.log), []);

  await b(host.page, 'Spieleabend löschen').tap(); await b(host.page, 'Endgültig löschen').tap();
  await host.page.waitForFunction(() => JSON.parse(localStorage['aag:v1:settings']).onlineCleanup?.length === 0);
  const late = await visit(store, link); await late.page.getByText('Diese Runde ist beendet').waitFor();
});

test('Neue Fragen: alter Fragebogen wird nicht still verschluckt, Umbenennen kommt an', async () => {
  const store = createStore(); const host = await visit(store, `${base}#/abend`, { event: event() }); const { link } = await inviteAll(host);
  const guest = await visit(store, link); await guest.page.getByRole('button', { name: 'Ada' }).tap(); await answerAll(guest.page);
  await b(host.page, 'Optionen für Ada').tap(); await b(host.page, 'Fragen neu erstellen').tap(); await b(host.page, 'Neue Fragen erstellen').tap();
  await b(host.page, 'Jetzt prüfen').tap(); await host.page.getByText('Zuletzt geprüft').waitFor();
  await b(guest.page, 'Antworten abschicken').tap(); await guest.page.getByText('Für dich gibt es inzwischen neue Fragen').waitFor();
  await guest.page.reload(); await guest.page.getByRole('heading', { name: 'Wer bist du?' }).waitFor();
});

test('Ohne Netz: Fragebogen geht weiter, Gastgeber bekommt klare Auskunft', async () => {
  const store = createStore(); const host = await visit(store, `${base}#/abend`, { event: event() });
  store.setDown(true); await b(host.page, 'Einladung verschicken').tap(); await host.page.getByText('Keine Verbindung').first().waitFor();
  store.setDown(false); const { link } = await inviteAll(host);
  const guest = await visit(store, link); await guest.page.getByRole('button', { name: 'Cem' }).tap(); await b(guest.page, 'Los geht’s').tap();
  store.setDown(true); await guest.page.reload(); await guest.page.locator('.q-card').waitFor();
  await look(host.page); await host.page.getByText('Die App versucht es weiter').waitFor();
  const fresh = await visit(store, link); await fresh.page.getByRole('heading', { name: 'Die Fragen konnten nicht geladen werden' }).waitFor();
  store.setDown(false); await b(fresh.page, 'Noch einmal versuchen').tap(); await fresh.page.getByRole('heading', { name: 'Wer bist du?' }).waitFor();
  const bad = await visit(store, link.slice(0, -5)); await bad.page.getByRole('heading', { name: 'Der Link ist unvollständig' }).waitFor();
});

test('Barrierefreiheit der Einladung und Namenswahl', async () => {
  const axe = readFileSync(createRequire(import.meta.url).resolve('axe-core/axe.min.js'), 'utf8'); const store = createStore();
  const check = async (page, name) => { await page.waitForTimeout(400); await page.evaluate(axe); const r = await page.evaluate(() => window.axe.run()); assert.deepEqual(r.violations.map((v) => `${name}: ${v.id} ${v.nodes[0].html.slice(0, 120)}`), []); };
  const host = await visit(store, `${base}#/abend`, { event: event(), bypassCSP: true }); await check(host.page, 'Einladen');
  const { link } = await inviteAll(host); await check(host.page, 'Eingeladen'); await go(host.page, 'hilfe'); await check(host.page, 'Hilfe');
  const guest = await visit(store, link, { bypassCSP: true }); await guest.page.getByRole('heading', { name: 'Wer bist du?' }).waitFor(); await check(guest.page, 'Namen');
});
