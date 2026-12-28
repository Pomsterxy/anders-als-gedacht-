// Zeichnet die App-Symbole aus dem Logo. Nur nötig, wenn sich das Logo ändert (braucht Playwright).
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
const { chromium } = createRequire(import.meta.url)('playwright');
const out = join(dirname(fileURLToPath(import.meta.url)), '../src/web/icons');
const mark = '<g transform="rotate(10 40 34)"><rect x="26" y="12" width="28" height="42" rx="6" fill="#FFC857"/><path d="M40 22v14M40 43.5v.01" stroke="#30204E" stroke-width="6" stroke-linecap="round" fill="none"/></g><g transform="rotate(-9 24 32)"><rect x="9" y="10" width="29" height="43" rx="6" fill="#8062D4" stroke="#20172F" stroke-width="2.5"/><path d="M18 25.5a5.5 5.5 0 1 1 8.2 4.800c-2 1.200-2.700 2.200-2.700 4.700M23.500 42.500v.01" stroke="#fff" stroke-width="5" stroke-linecap="round" fill="none"/></g>';
const browser = await chromium.launch();
for (const [name, size, scale] of [['icon-192', 192, .78], ['icon-512', 512, .78], ['icon-maskable-512', 512, .62], ['apple-touch-icon', 180, .74]]) {
  const page = await browser.newPage({ viewport: { width: size, height: size } });
  const w = size * scale; const p = (size - w) / 2;
  await page.setContent(`<body style="margin:0;background:#20172F"><svg style="position:absolute;left:${p}px;top:${p}px" width="${w}" height="${w}" viewBox="0 0 64 64">${mark}</svg>`);
  await page.screenshot({ path: join(out, `${name}.png`) });
}
await browser.close();
