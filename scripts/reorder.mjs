// Navigator drag-reorder + keyboard scroll checks on a long deck.
import puppeteer from 'puppeteer-core';
const browser = await puppeteer.launch({ executablePath: '/usr/bin/google-chrome', headless: 'new', args: ['--no-sandbox', '--disable-gpu'] });
const page = await browser.newPage();
await page.setViewport({ width: 1440, height: 900 });
const errs = [];
page.on('pageerror', (e) => errs.push(e.message));
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
await page.goto('http://localhost:5173/__test?stress=60x5', { waitUntil: 'domcontentloaded' });
await page.waitForSelector('.nav-item'); await page.waitForFunction(() => !!window.__pp); await sleep(800);
const order = () => page.evaluate(() => window.__pp.E.useEditor.getState().deck.slides.map((s) => s.id));
const before = await order();
const items = await page.$$('.nav-item');
const a = await items[0].boundingBox(), c = await items[3].boundingBox();
await page.mouse.move(a.x + 80, a.y + a.height / 2); await page.mouse.down();
for (let i = 1; i <= 12; i++) await page.mouse.move(a.x + 80, a.y + a.height / 2 + ((c.y + 4 - a.y - a.height / 2) * i) / 12);
await page.mouse.up(); await sleep(300);
const after = await order();
const movedTo = after.indexOf(before[0]);
// keyboard: go to slide 50 with ArrowDown in the navigator, the active item must be rendered & visible
await page.click('.nav-list');
for (let i = 0; i < 49; i++) await page.keyboard.press('ArrowDown');
await sleep(400);
const vis = await page.evaluate(() => {
  const s = window.__pp.E.useEditor.getState();
  const el = document.querySelector(`.nav-item[data-slide="${s.slideId}"]`);
  const l = document.querySelector('.nav-list').getBoundingClientRect();
  if (!el) return 'not rendered';
  const r = el.getBoundingClientRect();
  return r.top >= l.top - 1 && r.bottom <= l.bottom + 1 ? 'visible' : 'offscreen';
});
console.log(JSON.stringify({ movedTo, sameSet: after.length === before.length, activeSlideItem: vis, errs }));
await browser.close();
