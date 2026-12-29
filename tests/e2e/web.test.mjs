// Web-App über einen lokalen Webserver: Links, Einfügen, Offline-Start. WhatsApp wird nie wirklich geöffnet.
import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { existsSync, readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { extname } from 'node:path';
import { answerAll, b, go, join, launch, overflow, ROOT, shutdown, watch } from './helpers.mjs';
import { catalog, makeEvent } from '../fixtures/make.mjs';
import { createPackages } from '../../src/state/event-store.js';

const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.png': 'image/png', '.webmanifest': 'application/manifest+json' };
let server; let base; let up = true; let lag = 0; const paths = [];
before(async () => {
  server = createServer(async (req, res) => {
    paths.push(req.url); if (lag) await new Promise((r) => { setTimeout(r, lag); });
    if (!up) { req.socket.destroy(); return; }
    const path = req.url.replace(/^\/spiel\//, ''); const file = join(ROOT, 'dist/web', path || 'index.html');
    if (!req.url.startsWith('/spiel/') || !existsSync(file)) { res.writeHead(404).end(); return; }
    res.writeHead(200, { 'content-type': TYPES[extname(file)] }).end(readFileSync(file));
  });
  await new Promise((r) => { server.listen(0, '127.0.0.1', r); });
  base = `http://localhost:${server.address().port}/spiel/`;
});
after(async () => { await shutdown(); server.closeAllConnections(); server.close(); });

async function visit(url, { event, ...options } = {}) {
  const context = await (await launch()).newContext({ viewport: { width: 390, height: 800 }, permissions: ['clipboard-read', 'clipboard-write'], ...options });
  context.setDefaultTimeout(6000);
  const page = await context.newPage(); const log = { errors: [], requests: [] }; watch(page, log);
  if (event) { await page.goto(`${base}icons/icon-192.png`); await page.evaluate((e) => { localStorage.setItem(`aag:v1:event:${e.id}`, JSON.stringify(e)); localStorage.setItem('aag:v1:settings', JSON.stringify({ activeEvent: e.id, sound: false })); }, event); }
  await page.goto(url);
  await page.evaluate(() => { window.links = []; const click = HTMLAnchorElement.prototype.click; HTMLAnchorElement.prototype.click = function () { if (this.href.startsWith('https:')) window.links.push(this.href); else click.call(this); }; });
  return { context, page, log };
}
const sent = async (page) => decodeURIComponent((await page.evaluate(() => window.links.at(-1))).split('?text=')[1]);
const linkIn = (text) => /http\S+$/.exec(text)[0];
const event = () => createPackages(makeEvent(3, { count: 14 }), catalog).event;

test('Einzelner Link: schicken, beantworten, Antwort einfügen', async () => {
  const host = await visit(`${base}#/abend`, { event: event() });
  await b(host.page, 'Optionen für Ada').click(); await b(host.page, 'Eigenen Link schicken').click(); await b(host.page, 'In WhatsApp öffnen').click();
  const invitation = await sent(host.page);
  assert.match(invitation, /^Hallo Ada/); assert.doesNotMatch(invitation, /Datei/);
  assert.equal(await overflow(host.page), ''); await b(host.page, 'Schließen').first().click();

  const guest = await visit(linkIn(invitation));
  assert.match(await guest.page.title(), /Fragebogen für Ada/);
  await answerAll(guest.page, { reason: 'Einfach so' });
  await guest.page.reload(); await guest.page.getByRole('heading', { name: 'Fast geschafft' }).waitFor();
  await guest.page.evaluate(() => { window.links = []; HTMLAnchorElement.prototype.click = function () { window.links.push(this.href); }; navigator.share = async ({ text }) => { window.links.push(`x?text=${encodeURIComponent(text)}`); }; });
  await b(guest.page, 'Weiter zum Abschicken').click(); assert.equal(await overflow(guest.page), '');
  await b(guest.page, 'Antworten per WhatsApp senden').click(); await guest.page.waitForFunction(() => window.links.length === 1);
  const reply = await sent(guest.page);
  assert.doesNotMatch(reply, /GEHEIM/, 'Antworten stehen nicht lesbar in der Nachricht');

  await host.page.evaluate(() => navigator.clipboard.writeText('nur Text')); await b(host.page, 'Einladung verschicken').click(); await b(host.page, 'In WhatsApp öffnen').click(); await b(host.page, 'Schließen').first().click();
  await b(host.page, 'Antworten einfügen').click(); await host.page.getByText('In der Zwischenablage sind keine Antworten').waitFor(); assert.equal(await overflow(host.page), ''); await b(host.page, 'Abbrechen').click();
  await host.page.evaluate((t) => navigator.clipboard.writeText(t), `[28.12.26, 20:15] Ada: ${reply}`);
  await b(host.page, 'Antworten einfügen').click(); await host.page.getByText('1 von 3 haben geantwortet').waitFor();
  assert.ok(!(await host.page.locator('body').innerText()).includes('GEHEIM'));

  // Derselbe Antwort-Link, direkt angetippt: bekannt auf dem Gerät mit dem Spieleabend, sonst eine Anleitung
  await host.page.goto('about:blank'); await host.page.goto(linkIn(reply)); await host.page.locator('.import.is-duplicate').waitFor();
  const other = await visit(linkIn(reply)); await other.page.getByRole('heading', { name: 'Antworten für deinen Spieleabend' }).waitFor();
  await b(other.page, 'Antworten kopieren').click(); await other.page.getByText('Kopiert. Öffne').waitFor(); assert.equal(await other.page.evaluate(() => navigator.clipboard.readText()), linkIn(reply));

  for (const x of [host, guest, other]) { assert.deepEqual(x.log.errors, []); assert.ok(x.log.requests.every((u) => u.startsWith(base)), 'nur die eigene Adresse'); }
  assert.ok(paths.every((p) => !/[#?]/.test(p) && p.length < 60), 'der Server sieht nie den Inhalt eines Links');
});

test('Startet nach dem ersten Besuch ohne Server und ist installierbar', async () => {
  const { page, context, log } = await visit(base);
  const manifest = await page.evaluate(() => document.querySelector('link[rel=manifest]').href); const data = await (await context.request.get(manifest)).json();
  assert.equal(data.display, 'standalone'); for (const i of data.icons) assert.equal((await context.request.get(base + i.src)).status(), 200);
  await page.getByRole('heading', { name: 'Leg die App auf deinen Home-Bildschirm' }).waitFor();
  await page.evaluate(() => navigator.serviceWorker.ready);
  up = false;
  try { await page.goto(`${base}#/hilfe`); await page.reload(); await page.getByRole('heading', { name: 'So funktioniert’s' }).waitFor(); await page.getByText('Alle einladen').waitFor(); } finally { up = true; }
  await go(page, 'start'); await b(page, 'Nicht mehr anzeigen').click(); assert.equal(await page.getByText('Home-Bildschirm').count(), 0);
  assert.deepEqual(log.errors.filter((e) => !/ERR_|Failed to load/.test(e)), []);
});

test('iPhone: Anleitung zum Home-Bildschirm, kaputter Link mit Erklärung', async () => {
  const { page } = await visit(base, { userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 Version/18.0 Mobile/15E148 Safari/604.1' });
  await page.getByText('Tippe auf das Teilen-Symbol.').waitFor(); assert.equal(await overflow(page), '');
  const bad = await visit(`${base}#f=abc`); await bad.page.getByRole('heading', { name: 'Der Fragebogen lässt sich nicht öffnen' }).waitFor(); assert.deepEqual(bad.log.errors, []);
});

test('Barrierefreiheit der neuen Ansichten', async () => {
  const axe = readFileSync(createRequire(import.meta.url).resolve('axe-core/axe.min.js'), 'utf8');
  const { page } = await visit(`${base}#/start`, { event: event(), bypassCSP: true });
  const check = async (name) => { await page.waitForTimeout(300); await page.evaluate(axe); const r = await page.evaluate(() => window.axe.run()); assert.deepEqual(r.violations.map((v) => `${name}: ${v.id} ${v.nodes[0].html.slice(0, 120)}`), []); };
  await check('Start'); await go(page, 'abend'); await check('Einladen'); await b(page, 'Einladung verschicken').click(); await check('Senden'); await b(page, 'In WhatsApp öffnen').click(); const link = linkIn(await sent(page));
  await b(page, 'Schließen').first().click(); await check('Eingeladen'); await page.evaluate(() => navigator.clipboard.writeText('x')); await b(page, 'Antworten einfügen').click(); await check('Einfügen'); await b(page, 'Abbrechen').click(); await go(page, 'hilfe'); await check('Hilfe');
  const guest = await visit(link, { bypassCSP: true }); await guest.page.waitForTimeout(300); await guest.page.evaluate(axe); assert.deepEqual((await guest.page.evaluate(() => window.axe.run())).violations.map((v) => v.id), []);
  await page.goto(`${base}#/start`); await page.goto(`${base}#a=abc`); await check('Antwort-Link');
});

test('Kompletter Weg: ein Link für die Gruppe, Namen antippen, alle Antworten auf einmal einfügen', async () => {
  const host = await visit(`${base}#/abend`, { event: event() }); assert.equal(await overflow(host.page), '');
  await b(host.page, 'Einladung verschicken').click(); assert.equal(await overflow(host.page), ''); await b(host.page, 'In WhatsApp öffnen').click();
  const text = await sent(host.page); const link = linkIn(text); assert.match(text, /1\. Link öffnen\n2\. Deinen Namen antippen/); assert.ok(link.length < 230, String(link.length)); await b(host.page, 'Schließen').first().click();
  await host.page.getByText('Es fehlen noch Ada, Bruno und Cem').waitFor();
  const answer = async (name, wrong) => {
    const guest = await visit(link); await guest.page.getByRole('heading', { name: 'Wer bist du?' }).waitFor(); assert.equal(await overflow(guest.page), '');
    if (wrong) { await b(guest.page, wrong).click(); await b(guest.page, `Ich bin nicht ${wrong}`).click(); await guest.page.getByRole('heading', { name: 'Wer bist du?' }).waitFor(); await guest.page.evaluate(() => { window.links = []; const c = HTMLAnchorElement.prototype.click; HTMLAnchorElement.prototype.click = function () { if (this.href.startsWith('https:')) window.links.push(this.href); else c.call(this); }; }); }
    await b(guest.page, name).click(); await guest.page.getByRole('heading', { name: `Hallo ${name}!` }).waitFor(); assert.equal(await overflow(guest.page), '');
    await answerAll(guest.page); await guest.page.evaluate(() => { window.links = []; navigator.share = async ({ text: t }) => { window.links.push(`x?text=${encodeURIComponent(t)}`); }; });
    await b(guest.page, 'Weiter zum Abschicken').click(); await b(guest.page, 'Antworten per WhatsApp senden').click(); await guest.page.waitForFunction(() => window.links.length === 1); assert.equal(await overflow(guest.page), '');
    assert.deepEqual(guest.log.errors, []); assert.ok(guest.log.requests.every((u) => u.startsWith(base)), 'nur die eigene Adresse');
    const reply = await sent(guest.page); await guest.page.reload(); await guest.page.getByRole('heading', { name: 'Fast geschafft' }).waitFor(); return reply;
  };
  const [ada, bruno] = await Promise.all([answer('Ada', 'Cem'), answer('Bruno')]); assert.match(linkIn(ada), /#y=/);
  await host.page.evaluate((t) => navigator.clipboard.writeText(t), `[28.12.26, 20:15] Ada: ${ada}\n[28.12.26, 20:19] Cem: Haha\n[28.12.26, 20:20] Bruno: ${bruno}`);
  await b(host.page, 'Antworten einfügen').click(); await host.page.getByText('2 von 3 haben geantwortet').waitFor(); await host.page.getByText('Ada und Bruno sind dabei').first().waitFor(); await host.page.getByText('Es fehlt noch Cem').waitFor();
  assert.ok(!(await host.page.locator('body').innerText()).includes('GEHEIM')); await b(host.page, 'Antworten einfügen').click(); await host.page.getByText('Diese Antworten sind schon da').waitFor();
  await b(host.page, 'Rückgängig machen').click(); await host.page.getByText('0 von 3 haben geantwortet').waitFor();

  // Antwort im Chat angetippt: auf dem Gerät mit dem Spieleabend sofort übernommen, sonst Anleitung. Abgeschnitten: klare Meldung.
  await host.page.goto('about:blank'); await host.page.goto(linkIn(bruno)); await host.page.getByText('1 von 3 haben geantwortet').waitFor();
  const other = await visit(linkIn(bruno)); await other.page.getByRole('heading', { name: 'Antworten für deinen Spieleabend' }).waitFor(); await b(other.page, 'Antworten kopieren').click(); await other.page.getByText('Kopiert. Öffne').waitFor(); assert.equal(await other.page.evaluate(() => navigator.clipboard.readText()), linkIn(bruno));
  const cut = await visit(link.slice(0, 120)); await cut.page.getByText('nicht vollständig').waitFor();

  // Neue Fragen: Die App verlangt einen neuen Link
  await b(host.page, 'Optionen für Ada').click(); await b(host.page, 'Fragen neu erstellen').click(); await b(host.page, 'Neue Fragen erstellen').click(); await b(host.page, 'Neuen Link schicken').waitFor();
  await host.page.evaluate((t) => navigator.clipboard.writeText(t), ada); await b(host.page, 'Antworten einfügen').click(); await host.page.getByText('älteren Fragenpaket').waitFor();
  assert.deepEqual(host.log.errors, []);
});

test('Sinnlicher Abend: Altersabfrage, Hinweis in der Einladung und im Fragebogen', async () => {
  const host = await visit(base); await b(host.page, 'Neuer Spieleabend').click(); await host.page.locator('[data-key="profile-sensual"]').click();
  await host.page.locator('[data-key="add-name"]').fill('Ada, Bruno'); await host.page.keyboard.press('Enter');
  const next = () => host.page.locator('[data-key="wizard-next"]').click(); await next(); await next(); await next();
  await host.page.getByText('Sind alle mindestens 18?').waitFor(); assert.equal(await overflow(host.page), ''); await b(host.page, 'Abbrechen').click(); await host.page.getByRole('heading', { name: 'Alles richtig?' }).waitFor();
  await next(); await b(host.page, 'Ja, alle sind 18 oder älter').click(); await b(host.page, 'Einladung verschicken').click(); await b(host.page, 'In WhatsApp öffnen').click();
  const text = await sent(host.page); assert.match(text, /Ab 18/); assert.ok(linkIn(text).length < 230);
  const guest = await visit(linkIn(text)); await b(guest.page, 'Bruno').click(); await guest.page.getByText('enthält sinnliche Fragen').waitFor(); assert.equal(await overflow(guest.page), '');
  await b(guest.page, 'Los geht’s').click(); await guest.page.getByText('Sinnlich & spicy').first().waitFor(); assert.deepEqual([...host.log.errors, ...guest.log.errors], []);
});

test('Zwei Abende hintereinander: neue Fragen, neue Spontankarten und weiterhin gültige Links', async () => {
  const host = await visit(base); const page = host.page; const next = () => page.locator('[data-key="wizard-next"]').click();
  for (let i = 0; i < 2; i += 1) {
    await page.goto(`${base}#/neu`); await page.locator('[data-key="profile-friends"]').click(); await page.locator('[data-key="add-name"]').fill('Ada, Bruno, Cleo'); await page.keyboard.press('Enter');
    await next(); await next(); await next(); await b(page, 'Einladung verschicken').click(); await b(page, 'In WhatsApp öffnen').click(); const link = linkIn(await sent(page)); assert.ok(link.length < 235, `${link.length}`);
    const guest = await visit(link); await b(guest.page, 'Cleo').click(); await b(guest.page, 'Los geht’s').waitFor(); assert.deepEqual(guest.log.errors, []); await guest.context?.close(); await page.keyboard.press('Escape'); await page.evaluate(() => { window.sent = undefined; });
  }
  const lists = await page.evaluate(() => Object.keys(localStorage).filter((k) => k.includes('event:')).map((k) => { const e = JSON.parse(localStorage[k]); const ev = e.questionStore ? e : e.value || e.data; return Object.values(ev.assignments).flatMap((a) => a.questions.map((x) => ev.questionStore[x.key].id)); }));
  assert.equal(lists.length, 2); assert.equal(lists[0].filter((id) => lists[1].includes(id)).length, 0); assert.deepEqual(host.log.errors, []);
});

test('Handy mit alter gespeicherter Fassung: Der Link lädt von selbst die neue und öffnet sich', async () => {
  const [link] = JSON.parse(readFileSync(join(ROOT, 'tests/fixtures/old-links.json'), 'utf8')).filter((x) => x.from === 'e1d410c' && x.profile === 'sensual');
  const { page, log } = await visit(base); await page.evaluate(() => navigator.serviceWorker.ready); await page.waitForTimeout(300);
  // Nachgestellt: gespeicherte Fassung, die diesen Stand nicht kennt, und ein Netz, das für die erste Antwort zu langsam ist
  await page.evaluate(async () => { for (const k of await caches.keys()) { const c = await caches.open(k); const r = await c.match('./'); const t = await r.text(); await c.put('./', new Response(t.replaceAll('[15,20]', '[15,15]'), { headers: { 'content-type': 'text/html' } })); } });
  lag = 3600; try { await page.goto('about:blank'); await page.goto(`${base}#e=${link.code}`); await page.getByText('Einen Moment').waitFor(); } finally { lag = 0; }
  await page.getByText('Wer bist du?').waitFor(); assert.deepEqual(log.errors, []);
  await page.goto('about:blank'); await page.goto(`${base}#e=${link.code.slice(0, 60)}`); await page.getByText('Der Link lässt sich nicht öffnen').waitFor(); await b(page, 'Neu laden').click(); await page.getByText('nicht vollständig').waitFor();
});
