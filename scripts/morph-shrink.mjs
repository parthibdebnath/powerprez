// Morph by Objects: same text, shrunk and moved down on slide 2 (duplicated slide).
// There should be one copy of the text at every moment.
// Usage: node scripts/morph-shrink.mjs <outdir> [variant] (dev server on 5173)
//   variant "font": smaller font size; "box": narrower box (text wraps differently); "both" (default)
import puppeteer from 'puppeteer-core';
const [out, variant = 'both'] = process.argv.slice(2);
const browser = await puppeteer.launch({ executablePath: '/usr/bin/google-chrome', headless: 'new', args: ['--no-sandbox', '--disable-gpu'] });
const page = await browser.newPage();
await page.setViewport({ width: 1280, height: 720 });
const errs = [];
page.on('pageerror', (e) => errs.push(e.message));
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
await page.goto('http://localhost:5173/', { waitUntil: 'networkidle0' });
await page.click('.theme-card'); await page.waitForSelector('.canvas-slide'); await sleep(500);

await page.evaluate((variant) => {
  const { E } = window.__pp;
  const d = structuredClone(E.useEditor.getState().deck);
  const s1 = d.slides[0];
  const t = s1.elements[0];
  t.text.html = '<p>Hello there, morph me</p>';
  s1.elements = [t];
  const s2 = { ...structuredClone(s1), id: 's2', transition: { ...s1.transition, type: 'morph', morphMode: 'objects', duration: 2000, easing: 'linear' } };
  const u = s2.elements[0];
  u.y += 380;
  if (variant !== 'box') u.text.style.fontSize = Math.round(t.text.style.fontSize * 0.45);
  if (variant !== 'font') { u.w = Math.round(t.w * 0.45); u.x = t.x + (t.w - u.w) / 2; }
  d.slides = [s1, s2];
  E.useEditor.setState({ deck: d, slideId: s1.id });
}, variant);
await sleep(300);
await page.keyboard.down('Control'); await page.keyboard.press('Enter'); await page.keyboard.up('Control');
await sleep(1500);
await page.keyboard.press('ArrowRight');
const t0 = Date.now();
for (const at of [500, 1000, 1400, 1700]) {
  await sleep(at - (Date.now() - t0));
  const info = await page.evaluate(() => {
    const layers = [...document.querySelectorAll('.mo-item .mo-layer, .mo-tok')].filter((n) => +getComputedStyle(n).opacity > 0.02 && n.textContent.trim());
    return layers.map((n) => `${n.className.split(' ')[0]}(o=${(+getComputedStyle(n).opacity).toFixed(2)})`).join(' ');
  });
  console.log(`${at}ms visible text layers: ${info}`);
  await page.screenshot({ path: `${out}/shrink-${variant}-${at}.png` });
}
if (errs.length) console.log('errors:', errs.join('\n'));
await browser.close();
