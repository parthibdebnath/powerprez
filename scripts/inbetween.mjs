// Checks typing builds and chained in-between slides in the slideshow.
// Deck: S1 (normal) → B1 (in-between, typing on click) → B2 (in-between, Morph) → S2 (normal).
// One → from S1 should play through B1 and B2 and stop on S2; ← from S2 returns to S1.
// Usage: node scripts/inbetween.mjs [outdir] (dev server on 5173)
import puppeteer from 'puppeteer-core';
const out = process.argv[2];
const browser = await puppeteer.launch({ executablePath: '/usr/bin/google-chrome', headless: 'new', args: ['--no-sandbox', '--disable-gpu'] });
const page = await browser.newPage();
await page.setViewport({ width: 1280, height: 720 });
const errs = [];
page.on('pageerror', (e) => errs.push(e.message));
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
await page.goto('http://localhost:5173/', { waitUntil: 'networkidle0' });
await page.click('.theme-card'); await page.waitForSelector('.canvas-slide'); await sleep(500);

await page.evaluate(() => {
  const { E } = window.__pp;
  const d = structuredClone(E.useEditor.getState().deck);
  const s1 = d.slides[0];
  s1.elements[0].text.html = '<p>Slide one</p>';
  const mk = (id, extra) => ({ ...structuredClone(s1), id, ...extra });
  const b1 = mk('b1', { passThrough: true, advanceAfter: 0 });
  b1.elements[0].text.html = '<p>Typing, live. Hello world!</p>';
  b1.animations = [{ id: 'ty', elementId: b1.elements[0].id, kind: 'entrance', effect: 'typewriter', trigger: 'click', delay: 0, duration: 500, direction: 'left', typeSpeed: 25 }];
  const b2 = mk('b2', { passThrough: true, advanceAfter: 0, transition: { ...s1.transition, type: 'morph', duration: 800 } });
  b2.elements[0].text.html = '<p>Typing, live. Hello world!</p>';
  b2.elements[0].x += 300;
  const s2 = mk('s2', { transition: { ...s1.transition, type: 'fade', duration: 400 } });
  s2.elements[0].text.html = '<p>Slide two</p>';
  d.slides = [s1, b1, b2, s2];
  E.useEditor.setState({ deck: d, slideId: s1.id });
});
await sleep(300);
await page.keyboard.down('Control'); await page.keyboard.press('Enter'); await page.keyboard.up('Control');
await sleep(1500);
const text = () => page.evaluate(() => {
  const layer = [...document.querySelectorAll('.player-layer')].find((l) => !l.classList.contains('player-prefetch') && l.getAttribute('aria-hidden') !== 'true');
  const tb = layer?.querySelector('.tb');
  if (!tb) return '?';
  if (tb.classList.contains('typing')) return 'typing: "' + [...tb.querySelectorAll('.tc.on')].map((n) => n.textContent).join('') + '"';
  return tb.textContent;
});
const log = [];
log.push('start: ' + await text());
await page.keyboard.press('ArrowRight');
const t0 = Date.now();
let shot = false;
for (let i = 0; i < 26; i++) {
  await sleep(150);
  const v = await text();
  log.push(`${Date.now() - t0}ms ${v}`);
  if (out && !shot && /typing: ".{8,}/.test(v)) { await page.screenshot({ path: `${out}/typing-mid.png` }); shot = true; }
}
log.push('final: ' + await text());
await page.keyboard.press('ArrowLeft'); await sleep(500);
log.push('after ←: ' + await text());
console.log(log.join('\n'));
if (errs.length) console.log('errors:', errs.join('\n'));
await browser.close();
