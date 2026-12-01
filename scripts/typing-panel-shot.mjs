// Screenshots of the Typing build options and the In-Between slide setting.
// Usage: node scripts/typing-panel-shot.mjs <outdir> (dev server on 5173)
import puppeteer from 'puppeteer-core';
const out = process.argv[2];
const browser = await puppeteer.launch({ executablePath: '/usr/bin/google-chrome', headless: 'new', args: ['--no-sandbox', '--disable-gpu'] });
const page = await browser.newPage();
await page.setViewport({ width: 1440, height: 900 });
const errs = [];
page.on('pageerror', (e) => errs.push(e.message));
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
await page.goto('http://localhost:5173/', { waitUntil: 'networkidle0' });
await page.click('.theme-card'); await page.waitForSelector('.canvas-slide'); await sleep(500);
await page.evaluate(() => {
  const { E, C } = window.__pp;
  const s = E.useEditor.getState(); const sl = s.deck.slides.find((x) => x.id === s.slideId);
  E.select([sl.elements[0].id]);
  C.addAnimation('entrance', 'typewriter');
  E.useEditor.setState({ inspector: 'animate' });
});
await sleep(500);
await page.screenshot({ path: `${out}/typing-panel.png` });
await page.evaluate(() => {
  const { E, C } = window.__pp;
  C.addSlide();
  C.updateDeck((d) => { const s = d.slides.find((x) => x.id === E.useEditor.getState().slideId); s.passThrough = true; s.advanceAfter = 0; });
  E.select([]);
});
await sleep(500);
await page.screenshot({ path: `${out}/inbetween-panel.png` });
if (errs.length) console.log('errors:', errs.join('\n'));
await browser.close();
