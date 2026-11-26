// A GIF must start with the transition that reveals it and play continuously through
// it (fade, then Morph) without restarting, pausing or blanking.
// Usage: node scripts/gif-continuous.mjs <8-frame hue-cycling gif, 300ms/frame>
import puppeteer from 'puppeteer-core';
const [gif] = process.argv.slice(2);
const browser = await puppeteer.launch({ executablePath: '/usr/bin/google-chrome', headless: 'new', args: ['--no-sandbox', '--disable-gpu'] });
const page = await browser.newPage();
await page.setViewport({ width: 1440, height: 900 });
const errs = [];
page.on('pageerror', (e) => errs.push(e.message));
page.on('console', (m) => { if (m.type() === 'error') errs.push(m.text()); });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
await page.goto('http://localhost:5173/', { waitUntil: 'networkidle0' });
await page.click('.theme-card'); await page.waitForSelector('.canvas-slide'); await page.waitForFunction(() => !!window.__pp); await sleep(400);
await page.evaluate(() => window.__pp.C.addSlide('blank'));
await sleep(300);
const [fc] = await Promise.all([page.waitForFileChooser(), page.keyboard.down('Control').then(() => page.keyboard.down('Shift')).then(() => page.keyboard.press('KeyI'))]);
await page.keyboard.up('Shift'); await page.keyboard.up('Control');
await fc.accept([gif]);
await page.waitForFunction(() => document.querySelector('.canvas-stage img'), { timeout: 15000 });
await sleep(800);
await page.evaluate(() => {
  const { C, E } = window.__pp;
  const st = () => E.useEditor.getState();
  const s2 = st().deck.slides[1].id;
  E.update((d) => {
    const sl = d.slides.find((s) => s.id === s2);
    const im = sl.elements.find((e) => e.type === 'image');
    Object.assign(im, { x: 810, y: 390, w: 300, h: 300, rot: 0 });
    sl.transition = { ...sl.transition, type: 'fade', duration: 1500 };
  });
  C.duplicateSlides([s2]);
  const s3 = st().deck.slides[2].id;
  E.update((d) => {
    const sl = d.slides.find((s) => s.id === s3);
    const im = sl.elements.find((e) => e.type === 'image');
    Object.assign(im, { x: 760, y: 340, w: 400, h: 400 });
    sl.transition = { ...sl.transition, type: 'morph', duration: 1500 };
  });
  E.useEditor.setState({ slideId: st().deck.slides[0].id });
});
await sleep(600);
await page.keyboard.down('Control'); await page.keyboard.press('Enter'); await page.keyboard.up('Control');
await sleep(1500);

// Sample the on-screen pixel at the slide centre (where the GIF sits) as fast as possible.
const cdp = await page.createCDPSession();
const L = await page.$eval('.slideshow .player-layer', (e) => { const r = e.getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height / 2 }; });
async function sample(ms) {
  const out = []; const t0 = Date.now();
  while (Date.now() - t0 < ms) {
    const data = await page.screenshot({ encoding: 'base64', clip: { x: L.x - 1, y: L.y - 1, width: 2, height: 2 } });
    out.push({ t: Date.now() - t0, png: data });
  }
  return out;
}
await page.keyboard.press('ArrowRight');
const fade = await sample(3000);
await sleep(300);
const srcs = () => page.evaluate(() => [...document.querySelectorAll('.slideshow img')].map((i) => (i.closest('.player-prefetch') ? 'P:' : i.closest('.mo-layer, [class*=morph]') ? 'M:' : 'L:') + i.src.slice(-6)));
const before = await srcs();
await page.keyboard.press('ArrowRight');
const during = await srcs();
const morph = await sample(3000);
const after = await srcs();
console.error(JSON.stringify({ before, during, after }));
await page.screenshot({ path: process.argv[3] + '/cont-end.png' });
const info = await page.evaluate(() => ({
  geo: window.__pp.E.useEditor.getState().deck.slides.map((s) => s.elements.filter((e) => e.type === 'image').map((e) => [e.x, e.y, e.w, e.h])),
  stage: document.querySelector('.slideshow .player-stage')?.getBoundingClientRect(),
  imgs: [...document.querySelectorAll('.slideshow img')].map((i) => { const r = i.getBoundingClientRect(); return [r.x, r.y, r.width, r.height]; }),
}));
console.log(JSON.stringify({ fade, morph, errs, info, L }));
await browser.close();
