// Product screenshots of a deployed (or local) Powerprez. Usage: node scripts/tour-shots.mjs <baseUrl> <outDir>
import puppeteer from 'puppeteer-core';
const [base, out] = process.argv.slice(2);
const browser = await puppeteer.launch({ executablePath: '/usr/bin/google-chrome', headless: 'new', args: ['--no-sandbox', '--disable-gpu', '--window-size=1600,1000'] });
const page = await browser.newPage();
await page.setViewport({ width: 1600, height: 1000, deviceScaleFactor: 2 });
const errs = [];
page.on('pageerror', (e) => errs.push(e.message));
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const shot = (n) => page.screenshot({ path: `${out}/${n}.png` });
const st = (fn, ...a) => page.evaluate(fn, ...a);

await page.goto(base + '/', { waitUntil: 'networkidle0' });
await st(() => document.fonts.ready); await sleep(600);
await shot('01-home');

await page.click('.doc-card.tour');
await page.waitForSelector('.canvas-slide'); await sleep(2500);
await shot('02-editor');

// slide 4 (cards grid), select a card → Format inspector
const S = () => window.__pp.E.useEditor.getState();
await page.waitForFunction(() => !!window.__pp);
await st(() => { const E = window.__pp.E; const s = E.useEditor.getState(); E.useEditor.setState({ slideId: s.deck.slides[3].id }); });
await sleep(1200);
await st(() => { const E = window.__pp.E; const s = E.useEditor.getState(); const sl = s.deck.slides[3]; const shp = sl.elements.find((e) => e.type === 'shape'); E.select([shp.id]); });
await sleep(900);
await shot('03-format-inspector');

// Animate tab
const tab = async (label) => { for (const b of await page.$$('.tb-item')) if ((await b.evaluate((n) => n.getAttribute('title') || n.textContent)).includes(label)) { await b.click(); return; } };
await tab('Animate'); await sleep(900);
await shot('04-animate-inspector');
await tab('Document'); await sleep(900);
await shot('05-document-themes');
await tab('Format'); await sleep(300);

// chart slide
const chartIdx = await st(() => window.__pp.E.useEditor.getState().deck.slides.findIndex((s) => s.elements.some((e) => e.type === 'chart')));
if (chartIdx >= 0) {
  await st((i) => { const E = window.__pp.E; E.select([]); E.useEditor.setState({ slideId: E.useEditor.getState().deck.slides[i].id }); }, chartIdx);
  await sleep(1200); await shot('06-chart-slide');
}

// Slideshow: mid-morph frame from slide 3 → 4
await st(() => { const E = window.__pp.E; E.select([]); E.useEditor.setState({ slideId: E.useEditor.getState().deck.slides[2].id }); });
await sleep(800);
await page.keyboard.down('Control'); await page.keyboard.press('Enter'); await page.keyboard.up('Control');
await sleep(1800);
await shot('07-slideshow');
await page.keyboard.press('ArrowRight'); await sleep(650);
await shot('08-morph-midway');
await sleep(1600);
await shot('09-morph-done');
await page.keyboard.press('Escape'); await sleep(800);
if (await page.$('.slideshow')) { await page.keyboard.press('Escape'); await sleep(800); }

// Presenter view
await page.keyboard.down('Control'); await page.keyboard.down('Alt'); await page.keyboard.press('Enter'); await page.keyboard.up('Alt'); await page.keyboard.up('Control');
await sleep(2200);
await shot('10-presenter-view');
await page.keyboard.press('Escape'); await sleep(800);
if (await page.$('.slideshow')) { await page.keyboard.press('Escape'); await sleep(800); }

// Share sheet
await page.click('.tb-item[title="Share"]'); await sleep(1200);
await shot('11-share');
console.log(JSON.stringify({ errs }));
await browser.close();
