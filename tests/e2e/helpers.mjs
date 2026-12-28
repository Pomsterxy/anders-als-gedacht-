// Gemeinsame Werkzeuge der Browsertests. Läuft über file:// und ohne Netz.
import { createRequire } from 'node:module';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { execFileSync } from 'node:child_process';

const { chromium } = createRequire(import.meta.url)('playwright');
export const ROOT = join(dirname(fileURLToPath(import.meta.url)), '../..');
export const MAIN = join(ROOT, 'dist/ANDERS_ALS_GEDACHT.html');
if (!existsSync(MAIN) || !existsSync(join(ROOT, 'tests/output/participant-template.html'))) execFileSync('node', [join(ROOT, 'scripts/build.mjs')]);
export const url = (file) => pathToFileURL(file).href;
export const tmp = () => mkdtempSync(join(tmpdir(), 'aag-'));

let seedFile;
const seedPage = () => { if (!seedFile) { seedFile = join(tmp(), 'leer.html'); writeFileSync(seedFile, '<!doctype html><title>leer</title>'); } return seedFile; };

let browser;
// Versprechen statt Browser merken: sonst starten parallele Aufrufe mehrere Browser
export const launch = () => (browser ||= chromium.launch());
export const shutdown = async () => { await (await browser)?.close(); browser = null; };

/** Neuer, vom Netz getrennter Kontext; sammelt Fehler und jede Netzwerkanfrage. */
export async function open(file = MAIN, { event, library, settings, block, ...options } = {}) {
  const context = await (await launch()).newContext({ viewport: { width: 1280, height: 800 }, offline: true, acceptDownloads: true, ...options });
  const log = { errors: [], requests: [] };
  if (block) await context.addInitScript(() => Object.defineProperty(window, 'localStorage', { get() { throw new DOMException('gesperrt', 'SecurityError'); } }));
  context.setDefaultTimeout(6000);
  const page = await context.newPage();
  watch(page, log);
  if (event || library || settings) {
    // Genau einmal einspielen: Ein Init-Skript liefe bei jedem Neuladen erneut und könnte gespeicherte Stände überschreiben.
    await page.goto(url(seedPage()));
    await page.evaluate(({ event: e, library: l, settings: s }) => {
      if (e) localStorage.setItem(`aag:v1:event:${e.id}`, JSON.stringify(e));
      if (l) localStorage.setItem('aag:v1:library', JSON.stringify(l));
      localStorage.setItem('aag:v1:settings', JSON.stringify({ sound: true, motion: 'auto', textScale: 1, ...(e ? { activeEvent: e.id } : {}), ...s }));
    }, { event, library, settings });
  }
  await page.goto(url(file));
  return { context, page, log };
}
export function watch(page, log) {
  page.on('pageerror', (e) => log.errors.push(e.message));
  page.on('console', (m) => { if (['error', 'warning'].includes(m.type())) log.errors.push(m.text()); });
  page.on('request', (r) => { if (!/^(file|data|blob):/.test(r.url())) log.requests.push(r.url()); });
}
export const go = async (page, path) => { await page.evaluate((p) => { location.hash = `#/${p}`; }, path); await page.waitForTimeout(60); };
export const b = (page, name, exact = true) => page.getByRole('button', { name, exact });
export async function save(page, trigger, dir = tmp()) {
  const [d] = await Promise.all([page.waitForEvent('download'), trigger()]);
  const path = join(dir, d.suggestedFilename());
  await d.saveAs(path);
  return path;
}
export async function choose(page, trigger, files) {
  const [c] = await Promise.all([page.waitForEvent('filechooser'), trigger()]);
  await c.setFiles(files);
}
export const stored = (page) => page.evaluate(() => Object.keys(localStorage).filter((k) => k.startsWith('aag:v1:event:')).map((k) => JSON.parse(localStorage[k])));
export const overflow = (page) => page.evaluate(async () => {
  // Endzustand messen, nicht die Karte im Flug; seitliches Scrollen darf auch währenddessen nicht entstehen
  if (document.documentElement.scrollWidth > document.documentElement.clientWidth + 1) return 'Seite scrollt während der Bewegung';
  await Promise.allSettled(document.getAnimations().map((x) => x.finished));
  const w = document.documentElement.clientWidth;
  if (document.documentElement.scrollWidth > w + 1) return `Seite ${document.documentElement.scrollWidth} > ${w}`;
  const bad = [...document.querySelectorAll('body *')].find((el) => { const r = el.getBoundingClientRect(); return r.width > 2 && !el.closest('svg, .hero-cards, .offscreen, .sr, .skip-link') && (r.right > w + 1.5 || r.left < -1.5) && getComputedStyle(el).visibility !== 'hidden'; });
  return bad ? `${bad.tagName}.${bad.className} ${bad.textContent.slice(0, 40)}` : '';
});
export function writeTemp(name, content) { const dir = tmp(); const p = join(dir, name); writeFileSync(p, content); return p; }
export { mkdirSync, readFileSync, join };

/** Beantwortet den ganzen Fragebogen und bleibt auf der Abschlussseite stehen. */
export async function answerAll(page, { secret = 'GEHEIM', reason } = {}) {
  await b(page, 'Los geht’s').click();
  const seen = new Set();
  for (let i = 0; i < 60; i += 1) {
    if (await page.getByRole('heading', { name: 'Hast du selbst eine Frage?' }).count()) break;
    // Wie ein Mensch erst tippen, wenn die Karte liegt
    await page.evaluate(() => Promise.allSettled(document.getAnimations().map((x) => x.finished)));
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
