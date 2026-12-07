// The built-in Screen & Stress Test (/p/screen-test), opened from the home page with nothing signed in:
// plays every click full screen, on screens of different shapes, and checks that each chart fills the
// screen and names its shape, that nothing fails, and that the report lists every test.
// Usage: node scripts/screen-test.mjs [outdir] [baseURL] [throttle] [only]    (dev server or `vite preview`)
import puppeteer from 'puppeteer-core';
import fs from 'fs';
const out = process.argv[2] || '.';
const base = process.argv[3] || 'http://localhost:4173/';
const throttle = Number(process.argv[4] || 1);
const only = process.argv[5];
fs.mkdirSync(out, { recursive: true });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let fails = 0;
const check = (ok, msg) => { console.log((ok ? 'ok   ' : 'FAIL ') + msg); if (!ok) fails++; };
const SCREENS = [[1920, 1080, '16:9', 'Wide (16:9)'], [1024, 768, '4:3', 'Standard (4:3)'], [1366, 768, '16:9', 'Wide (16:9)'], [1280, 800, '16:10', 'Wide (16:9)'], [1280, 1024, '5:4', 'Standard (4:3)']].filter((s) => !only || `${s[0]}x${s[1]}` === only);
for (const [n, [w, h, ratio, deck]] of SCREENS.entries()) {
  const tag = `${w}x${h}`;
  const browser = await puppeteer.launch({ executablePath: '/usr/bin/google-chrome', headless: 'new', args: ['--no-sandbox', '--disable-gpu', `--window-size=${w},${h}`] });
  const page = await browser.newPage();
  await page.setViewport({ width: w, height: h });
  const errs = [];
  page.on('pageerror', (e) => errs.push(e.message));
  page.on('console', (m) => { if (m.type() === 'error') errs.push(m.text()); });
  const calls = [];
  page.on('request', (r) => { if (/\/api\/(deck|upload|auth)/.test(r.url())) calls.push(r.url()); });
  await page.goto(base + '?qa', { waitUntil: 'networkidle0' });
  await page.waitForSelector('.doc-card.screen-test', { timeout: 30000 });
  if (n === 0) await page.screenshot({ path: `${out}/home.png` });
  await page.click('.doc-card.screen-test');
  await page.waitForSelector('.pub-actions .btn.primary', { timeout: 60000 });
  await sleep(1500);
  if (n === 0) await page.screenshot({ path: `${out}/viewer.png` });
  await page.click('.pub-actions .btn.primary');
  await page.waitForSelector('.slideshow .player');
  check(await page.evaluate(() => !!document.fullscreenElement), `${tag}: full screen`);
  check((await page.$$('.player')).length === 1, `${tag}: only the show's own player is running`);
  const cdp = await page.createCDPSession();
  if (throttle > 1) await cdp.send('Emulation.setCPUThrottlingRate', { rate: throttle });
  const state = () => page.evaluate(() => window.__ppPlayer);
  const settle = async () => { await sleep(250); for (let i = 0; i < 400; i++) { const s = await state(); if (s && !s.busy) return s; await sleep(100); } throw new Error('never settled: ' + JSON.stringify(await state())); };
  const text = () => page.evaluate(() => document.querySelector('.player-chart')?.innerText.replace(/\s+/g, ' ') ?? null);
  let s = await settle(), seen = 0, last = -1;
  while (!s.ended) {
    if (s.index !== last) {
      last = s.index; seen++;
      const t = await text();
      if (t != null) {
        const r = await page.evaluate(() => { const c = document.querySelector('.player-chart .slide').getBoundingClientRect(); return { l: c.left, t: c.top, r: innerWidth - c.right, b: innerHeight - c.bottom }; });
        check(Object.values(r).every((v) => Math.abs(v) < 1), `${tag}: chart on slide ${s.index + 1} fills the screen exactly`);
        if (s.index === 1) check(t.includes(`${w} × ${h}`) && t.includes(`${ratio} `) && t.includes(deck), `${tag}: says ${w} × ${h}, ${ratio}, ${deck}`);
        if (s.index === s.total - 1) { check(!/not played|Nothing measured/.test(t), `${tag}: the report covers every test`); console.log('     ' + t); }
      }
    }
    await page.screenshot({ path: `${out}/${tag}-${String(s.index + 1).padStart(2, '0')}-${s.step}.png` });
    await sleep(s.index > 5 ? 600 : 1100);
    await page.keyboard.press('ArrowRight');
    s = await settle();
  }
  check(!errs.length, `${tag}: no errors${errs.length ? ': ' + [...new Set(errs)].slice(0, 5).join(' | ') : ''}`);
  check(!calls.length, `${tag}: no calls to the publishing server`);
  console.log(`     ${seen} stops`);
  await browser.close();
}
console.log(fails ? `${fails} FAILED` : 'all good');
process.exit(fails ? 1 : 0);
