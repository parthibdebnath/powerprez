// The slideshow keeps going when something in it fails (src/present/ShowGuard.tsx):
// (1) a one-off failure on a slide: the show picks up again on that slide
// (2) a slide that always fails: the show skips it and carries on
// (3) the player failing everywhere: safe mode shows the remaining slides, keys still work, Esc exits
// (0) the screen is kept awake while presenting (wake lock), and again after switching tabs
// Uses the test hook window.__ppFailAt.  Usage: node scripts/recover.mjs [outdir] [baseURL]  (needs `npm run dev`)
import puppeteer from 'puppeteer-core';
const out = process.argv[2] || '.';
const base = process.argv[3] || 'http://localhost:5173/';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let fails = 0;
const check = (ok, msg) => { console.log((ok ? 'ok   ' : 'FAIL ') + msg); if (!ok) fails++; };
const browser = await puppeteer.launch({ executablePath: '/usr/bin/google-chrome', headless: 'new', args: ['--no-sandbox', '--disable-gpu'] });
const page = await browser.newPage();
await page.setViewport({ width: 1280, height: 720 });
const pageErrors = [];
page.on('pageerror', (e) => pageErrors.push(e.message));
await page.goto(base, { waitUntil: 'networkidle0' });
await page.click('.doc-card.tour');
await page.waitForFunction(() => !!window.__pp, { polling: 100 });
await sleep(800);
// record wake-lock requests
await page.evaluate(() => {
  window.__locks = { taken: 0, released: 0 };
  const fake = () => { window.__locks.taken++; const s = window.__lastLock = { released: false, release: async () => { if (!s.released) { s.released = true; window.__locks.released++; } } }; (window.__all ||= []).push(s); return Promise.resolve(s); };
  Object.defineProperty(navigator, 'wakeLock', { configurable: true, value: { request: fake } });
});
await page.keyboard.down('Control'); await page.keyboard.down('Shift'); await page.keyboard.press('Enter'); await page.keyboard.up('Shift'); await page.keyboard.up('Control');
await page.waitForFunction(() => !!window.__ppPlayer, { polling: 100 });
await sleep(300);
let locks = await page.evaluate(() => ({ ...window.__locks, held: window.__all.filter((x) => !x.released).length }));
check(locks.held === 1, `presenting keeps the screen awake (${JSON.stringify(locks)})`);
await page.evaluate(async () => {
  Object.defineProperty(document, 'visibilityState', { value: 'hidden', configurable: true }); document.dispatchEvent(new Event('visibilitychange'));
  // the browser drops the lock while hidden
  Object.defineProperty(document, 'visibilityState', { value: 'visible', configurable: true });
  window.__lastLock.released = true;
});
await page.evaluate(() => { document.dispatchEvent(new Event('visibilitychange')); });
await sleep(200);
locks = await page.evaluate(() => ({ ...window.__locks, held: window.__all.filter((x) => !x.released).length }));
check(locks.held === 1 && locks.taken >= 2, `…and takes it again on returning to the tab after the browser dropped it (${JSON.stringify(locks)})`);
const st = () => page.evaluate(() => ({ ...window.__ppPlayer, safe: !!document.querySelector('.safe-show'), crashed: /went wrong/i.test(document.body.innerText), inShow: !!document.querySelector('.slideshow') }));
const until = async (f, ms = 8000) => { const t0 = Date.now(); let s; while (Date.now() - t0 < ms) { s = await st(); if (f(s)) return s; await sleep(50); } return s; };
const next = async () => { await page.keyboard.press('ArrowRight'); await sleep(50); };
// walk to slide 3, finishing its builds
while ((await st()).index < 2) { await next(); await sleep(400); }
await until((s) => !s.busy);

// (1) one-off: slide 4 fails twice, then works
await page.evaluate(() => { window.__ppFailAt = 3; window.__ppFailLeft = 2; });
await page.evaluate(() => { const orig = window.__ppFailAt; let left = 2; Object.defineProperty(window, '__ppFailAt', { configurable: true, get() { return left-- > 0 ? orig : undefined; } }); });
while ((await st()).index < 3) { await next(); await sleep(300); if ((await st()).index > 3) break; }
let s = await until((x) => x.index === 3 && !x.busy);
check(s.inShow && !s.crashed && s.index === 3 && !s.safe, `a one-off failure on slide 4: the show picks up again on slide 4 (${JSON.stringify({ index: s.index + 1, safe: s.safe, crashed: s.crashed })})`);
await page.evaluate(() => { delete window.__ppFailAt; });
await page.screenshot({ path: `${out}/recover-1.png` });

// (2) slide 6 always fails: skipped
while ((await st()).index < 4) { await next(); await sleep(300); }
await until((x) => !x.busy);
s = await st();
while (s.step < s.steps) { await next(); s = await until((x) => !x.busy); }
await page.evaluate(() => { window.__ppFailAt = 5; });
await next();
s = await until((x) => x.index >= 6 && !x.busy);
check(s.inShow && !s.crashed && s.index === 6 && !s.safe, `a slide that always fails (6) is skipped: now on slide ${s.index + 1}`);
await page.evaluate(() => { delete window.__ppFailAt; });
await next(); await sleep(600);
s = await st();
check(s.index >= 6 && !s.crashed, `…and the show carries on (slide ${s.index + 1}, step ${s.step}/${s.steps})`);

// (3) everything fails: safe mode
await page.evaluate(() => { window.__ppFailAt = 'all'; });
await next();
s = await until((x) => x.safe, 10000);
check(s.safe && s.inShow && !s.crashed, `the player failing everywhere: safe mode takes over (on slide ${s.index + 1})`);
const before = s.index;
await page.keyboard.press('ArrowRight'); await sleep(300);
s = await st();
const img = await page.evaluate(() => { const r = document.querySelector('.safe-show .slide, .safe-show > div > *'); return !!r; });
check(s.index > before && img, `safe mode: → moves on (${before + 1} → ${s.index + 1}) and draws the slide`);
await page.screenshot({ path: `${out}/recover-safe.png` });
await page.keyboard.press('ArrowLeft'); await sleep(300);
check((await st()).index === before, 'safe mode: ← goes back');
await page.evaluate(() => { delete window.__ppFailAt; });
await page.keyboard.press('Escape'); await sleep(600);
s = await st();
check(!s.inShow && !s.crashed, 'Esc leaves the show back to the editor');
locks = await page.evaluate(() => ({ ...window.__locks, held: window.__all.filter((x) => !x.released).length }));
check(locks.held === 0, `leaving the show lets the screen sleep again (${JSON.stringify(locks)})`);
const unexpected = pageErrors.filter((m) => !/test failure on slide/.test(m));
check(unexpected.length === 0, `no other errors${unexpected.length ? ': ' + unexpected.slice(0, 4).join(' | ') : ''}`);
console.log(fails ? `${fails} check(s) failed` : 'all checks passed');
await browser.close();
process.exit(fails ? 1 : 0);
