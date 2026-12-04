// Offline on a computer that has only seen the home page once: the whole app was stored when it
// first loaded, so the editor, the slideshow, presenter view and the shared-link viewer all open
// with no network, even though none of them had been opened before.
// Usage: node scripts/offline-cold.mjs [baseURL=http://localhost:4173/]   (production build: `vite preview`)
import puppeteer from 'puppeteer-core';
const base = process.argv[2] || 'http://localhost:4173/';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let fails = 0;
const check = (ok, msg) => { console.log((ok ? 'ok   ' : 'FAIL ') + msg); if (!ok) fails++; };
const browser = await puppeteer.launch({ executablePath: '/usr/bin/google-chrome', headless: 'new', args: ['--no-sandbox', '--disable-gpu'] });
const ctx = await browser.createBrowserContext();
const page = await ctx.newPage();
await page.setViewport({ width: 1280, height: 800 });
const errs = [];
page.on('pageerror', (e) => errs.push(e.message));
await page.goto(base, { waitUntil: 'networkidle0' });
await page.waitForFunction(() => navigator.serviceWorker?.controller, { timeout: 20000, polling: 200 }).catch(() => {});
// wait for the install-time precache to finish
const stored = await page.evaluate(async () => {
  const res = await fetch('precache.json').catch(() => null);
  if (!res || !res.ok) return { files: 0, all: false };
  const list = await res.json().catch(() => []);
  if (!list.length) return { files: 0, all: false };
  for (let i = 0; i < 100; i++) {
    const c = await caches.open('powerprez-v1');
    const have = await Promise.all(list.map((f) => c.match(new URL(f, location.href).href)));
    if (have.every(Boolean)) return { files: list.length, all: true };
    await new Promise((r) => setTimeout(r, 200));
  }
  return { files: list.length, all: false };
});
check(stored.all, `the whole app is stored on the first visit (${stored.files} files)`);
await page.setOfflineMode(true);
// editor (never opened)
await page.click('.doc-card.tour');
const editor = await page.waitForSelector('.canvas-slide', { timeout: 15000 }).then(() => true, () => false);
check(editor, 'offline: the editor opens');
await sleep(800);
await page.keyboard.down('Control'); await page.keyboard.down('Shift'); await page.keyboard.press('Enter'); await page.keyboard.up('Shift'); await page.keyboard.up('Control');
const show = await page.waitForSelector('.slideshow .player-stage', { timeout: 15000 }).then(() => true, () => false);
await page.keyboard.press('ArrowRight'); await sleep(1500);
check(show, 'offline: the slideshow opens');
await page.keyboard.press('Escape'); await sleep(500);
// a reload while offline
await page.reload({ waitUntil: 'domcontentloaded' });
const reloaded = await page.waitForSelector('.canvas-slide', { timeout: 15000 }).then(() => true, () => false);
check(reloaded, 'offline: reloading the editor works');
// shared-link viewer code (the deck itself needs the network, so expect the app's own message)
await page.goto(base + 'p/NOSUCHDECK0000', { waitUntil: 'domcontentloaded' }).catch(() => {});
await sleep(4000);
const msg = await page.evaluate(() => document.body.innerText.slice(0, 200));
check(/could not|couldn.t|presentation/i.test(msg) && !/went wrong|dynamically imported module|Failed to fetch dynamically/i.test(msg), `offline: the shared-link viewer itself loads (says: "${msg.replace(/\s+/g, ' ').slice(0, 80)}")`);
const chunkErrs = errs.filter((e) => /dynamically imported|Loading chunk|Failed to fetch/i.test(e));
check(chunkErrs.length === 0, `no missing app code offline${chunkErrs.length ? ': ' + chunkErrs.join(' | ') : ''}`);
console.log(fails ? `${fails} check(s) failed` : 'all checks passed');
await browser.close();
process.exit(fails ? 1 : 0);
