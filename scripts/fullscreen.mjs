// Full screen while presenting: only the presenter's Esc ends the show. Switching to another tab or
// window, or full screen ending by itself (a notification, a projector plugged in), must leave the
// show running; the next key press or click goes back to full screen. Esc still ends the show.
// Usage: node scripts/fullscreen.mjs [baseURL]   (dev server or `vite preview` with ?qa)
import puppeteer from 'puppeteer-core';
const base = process.argv[2] || 'http://localhost:5173/';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let fails = 0;
const check = (ok, msg) => { console.log((ok ? 'ok   ' : 'FAIL ') + msg); if (!ok) fails++; };
const browser = await puppeteer.launch({ executablePath: '/usr/bin/google-chrome', headless: 'new', args: ['--no-sandbox', '--disable-gpu'] });
const page = await browser.newPage();
await page.setViewport({ width: 1280, height: 720 });
const errs = [];
page.on('pageerror', (e) => errs.push(e.message));
await page.goto(base + (base.includes('?') ? '' : '?qa'), { waitUntil: 'networkidle0' });
await page.click('.doc-card.tour');
await page.waitForFunction(() => !!window.__pp, { polling: 100 });
await sleep(800);
const st = () => page.evaluate(() => ({ show: !!document.querySelector('.slideshow'), fs: !!document.fullscreenElement, index: window.__ppPlayer?.index, kbLock: !!navigator.keyboard?.lock }));
const start = async () => {
  await page.keyboard.down('Control'); await page.keyboard.down('Shift'); await page.keyboard.press('Enter'); await page.keyboard.up('Shift'); await page.keyboard.up('Control');
  await page.waitForFunction(() => !!document.querySelector('.slideshow') && !!window.__ppPlayer, { polling: 100 });
  await sleep(1200);
};
await start();
let s = await st();
check(s.show && s.fs, `the show starts full screen (${JSON.stringify(s)})`);

// 1) switch to another tab mid-transition and back
await page.keyboard.press('ArrowRight'); await sleep(150);
const other = await browser.newPage(); await other.bringToFront(); await sleep(2000);
await page.bringToFront(); await other.close(); await sleep(600);
s = await st();
check(s.show, `switching to another tab and back keeps the show running (${JSON.stringify(s)})`);
const before = s.index;
await page.keyboard.press('ArrowRight'); await sleep(1500);
s = await st();
check(s.show && s.fs && s.index > before, `the next key press goes back to full screen and moves on (${JSON.stringify(s)})`);

// 2) full screen ends by itself while the window is in front (notification, display change)
await page.evaluate(() => document.exitFullscreen()); await sleep(600);
s = await st();
check(s.show, `full screen ending by itself keeps the show running (Esc lock ${s.kbLock ? 'available' : 'unavailable'}) (${JSON.stringify(s)})`);
await page.mouse.click(640, 360); await sleep(1200);
s = await st();
check(s.show && s.fs, `a click goes back to full screen (${JSON.stringify(s)})`);

// 3) F leaves full screen on purpose: the show stays windowed, and stays that way on the next click
await page.keyboard.press('f'); await sleep(600);
s = await st();
check(s.show && !s.fs, `F leaves full screen and keeps presenting (${JSON.stringify(s)})`);
await page.keyboard.press('ArrowRight'); await sleep(1200);
s = await st();
check(s.show && !s.fs, `…and the show stays windowed after that (${JSON.stringify(s)})`);

// 4) Esc ends the show
await page.keyboard.press('f'); await sleep(800);
await page.keyboard.press('Escape'); await sleep(800);
s = await st();
check(!s.show && !s.fs, `Esc ends the show and leaves full screen (${JSON.stringify(s)})`);
check(errs.length === 0, `no errors${errs.length ? ': ' + errs.slice(0, 4).join(' | ') : ''}`);
console.log(fails ? `${fails} check(s) failed` : 'all checks passed');
await browser.close();
process.exit(fails ? 1 : 0);
