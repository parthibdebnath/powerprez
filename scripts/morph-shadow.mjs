// Checks that shadows fade smoothly through a Morph (text without fill, and a line).
// Usage: node scripts/morph-shadow.mjs [outdir] (dev server on 5173)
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
  const st = E.useEditor.getState();
  const s1 = st.deck.slides[0];
  const title = s1.elements[0];
  E.useEditor.getState();
  const sh = { color: 'rgba(255,0,0,1)', blur: 0, x: 30, y: 30 };
  const d = structuredClone(st.deck);
  const t = d.slides[0].elements.find((e) => e.id === title.id);
  t.shadow = sh;
  const s2 = structuredClone(d.slides[0]);
  s2.id = 'slide2';
  s2.elements.forEach((e) => { e.shadow = null; e.x += 200; });
  s2.transition = { ...s2.transition, type: 'morph', duration: 2000 };
  d.slides.push(s2);
  E.useEditor.setState({ deck: d, slideId: d.slides[0].id });
});
await sleep(300);
await page.evaluate(() => window.__pp.E.useEditor.setState({}));
await page.keyboard.down('Control'); await page.keyboard.press('Enter'); await page.keyboard.up('Control');
await sleep(1500);
await page.keyboard.press('ArrowRight');
const samples = [];
const t0 = Date.now();
for (let i = 0; i < 12; i++) {
  await sleep(160);
  const v = await page.evaluate(() => [...document.querySelectorAll('.mo-item')].map((n) => n.style.textShadow).filter(Boolean)[0] || '(none)');
  samples.push(`${Date.now() - t0}ms  ${v}`);
  if (out && i === 4) await page.screenshot({ path: `${out}/morph-shadow-mid.png` });
}
console.log(samples.join('\n'));
if (errs.length) console.log('errors:', errs.join('\n'));
await browser.close();
