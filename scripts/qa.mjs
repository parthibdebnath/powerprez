// Visual + functional QA of secondary surfaces. Usage: node scripts/qa.mjs <outdir>
import puppeteer from 'puppeteer-core';
const out = process.argv[2];
const browser = await puppeteer.launch({ executablePath: '/usr/bin/google-chrome', headless: 'new', args: ['--no-sandbox', '--disable-gpu'] });
const page = await browser.newPage();
await page.setViewport({ width: 1440, height: 900 });
const errors = [];
const watch = (p, tag) => { p.on('pageerror', (e) => errors.push(`[${tag} pageerror] ${e.message}`)); p.on('console', (m) => { if (m.type() === 'error' && !/Failed to load resource/.test(m.text())) errors.push(`[${tag}] ${m.text().slice(0, 200)}`); }); };
watch(page, 'main');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const shot = async (p, n) => { await sleep(400); await p.screenshot({ path: `${out}/${n}.png` }); };
const res = {};

await page.goto('http://localhost:5173/', { waitUntil: 'networkidle0' });
await page.click('.doc-card.tour');
await page.waitForSelector('.canvas-slide');
await page.waitForFunction(() => !!window.__pp);
await sleep(800);

// 1) .pprez round trip
res.roundtrip = await page.evaluate(async () => {
  const { deckToBlob, blobToDeck } = await import('/src/io/file.ts');
  const d = window.__pp.E.useEditor.getState().deck;
  const blob = await deckToBlob(d);
  const d2 = await blobToDeck(blob);
  return { size: blob.size, slides: d2.slides.length === d.slides.length, assets: Object.keys(d2.assets).length, sameJson: JSON.stringify(d2.slides) === JSON.stringify(d.slides) };
});

// 2) character formatting inside a text box
await page.click('.nav-item:nth-child(2)'); await sleep(300);
const tEl = await page.$('.canvas-stage [data-el="title"]');
const tb = await tEl.boundingBox();
await page.mouse.click(tb.x + 40, tb.y + tb.height / 2); await sleep(60); await page.mouse.click(tb.x + 40, tb.y + tb.height / 2); await sleep(300);
await page.keyboard.down('Shift'); for (let i = 0; i < 3; i++) await page.keyboard.press('ArrowRight'); await page.keyboard.up('Shift');
await page.keyboard.down('Control'); await page.keyboard.press('KeyI'); await page.keyboard.up('Control');
await shot(page, 'q01-text-editing');
await page.keyboard.press('Escape');
res.italic = await page.evaluate(() => { const s = window.__pp.E.useEditor.getState(); const sl = s.deck.slides[1]; return sl.elements.find((e) => e.id === 'title').text.html; });

// 3) Objects list + find sheet
await page.mouse.click(tb.x + 40, tb.y + tb.height / 2);
await page.click('.insp-tabs .seg:last-child').catch(() => {});
await shot(page, 'q02-arrange-objects');
await page.keyboard.down('Control'); await page.keyboard.press('KeyF'); await page.keyboard.up('Control');
await sleep(200); await page.keyboard.type('Morph');
await shot(page, 'q03-find');
await page.keyboard.press('Escape');

// 4) image crop on the photo slide
const idx = await page.evaluate(() => window.__pp.E.useEditor.getState().deck.slides.findIndex((s) => s.elements.some((e) => e.type === 'image')));
if (idx >= 0) {
  await page.click(`.nav-item:nth-child(${idx + 2})`); await sleep(400);
  const im = await page.$('.canvas-stage [data-el="photo"]');
  const ib = await im.boundingBox();
  await page.mouse.click(ib.x + ib.width / 2, ib.y + ib.height / 2); await sleep(60); await page.mouse.click(ib.x + ib.width / 2, ib.y + ib.height / 2); await sleep(400);
  await shot(page, 'q04-crop');
  await page.keyboard.press('Escape');
}

// 5) share sheet (no API in dev → setup hint)
await page.click('.tb-item[title="Share"]'); await sleep(500);
await shot(page, 'q05-share');
await page.keyboard.press('Escape');

// 6) print layout
await page.evaluate(() => { window.print = () => {}; }); await page.mouse.click(700, 160); await page.keyboard.down('Control'); await page.keyboard.press('KeyP'); await page.keyboard.up('Control');
await sleep(300);
await page.click('.sheet .btn.primary').catch(() => {});
await sleep(1200);
await page.emulateMediaType('print');
await page.pdf({ path: `${out}/q06-export.pdf`, preferCSSPageSize: true, printBackground: true }).catch((e) => errors.push('pdf ' + e.message));
await page.emulateMediaType('screen');
await page.evaluate(() => window.dispatchEvent(new Event('afterprint')));
await sleep(300);

// 7) dark mode
await page.emulateMediaFeatures([{ name: 'prefers-color-scheme', value: 'dark' }]);
await page.click('.nav-item:nth-child(3)'); await sleep(300);
await shot(page, 'q07-dark');
await page.emulateMediaFeatures([{ name: 'prefers-color-scheme', value: 'light' }]);

// 8) presenter view + audience window
const newTarget = new Promise((r) => browser.once('targetcreated', r));
await page.keyboard.down('Control'); await page.keyboard.down('Alt'); await page.keyboard.press('Enter'); await page.keyboard.up('Alt'); await page.keyboard.up('Control');
const t = await Promise.race([newTarget, sleep(4000)]);
await sleep(1500);
await shot(page, 'q08-presenter');
if (t) {
  const aud = await t.page();
  watch(aud, 'audience');
  await aud.setViewport({ width: 1280, height: 720 });
  await sleep(1500);
  await page.keyboard.press('ArrowRight'); await sleep(2200);
  await shot(page, 'q09-presenter-next');
  await aud.screenshot({ path: `${out}/q10-audience.png` });
  res.sync = { presenter: await page.evaluate(() => document.querySelector('.pv-label')?.textContent), audienceLayers: await aud.$$eval('.player-layer', (x) => x.length) };
}
await page.keyboard.press('Escape'); await sleep(500);

// 9) public viewer with mocked API
const deckJson = await page.evaluate(() => JSON.stringify(window.__pp.E.useEditor.getState().deck));
const pub = await browser.newPage();
watch(pub, 'public');
await pub.setViewport({ width: 1280, height: 800 });
await pub.setRequestInterception(true);
pub.on('request', (r) => (r.url().includes('/api/deck') ? r.respond({ status: 200, contentType: 'application/json', body: deckJson }) : r.continue()));
await pub.goto('http://localhost:5173/p/AAAAAAAAAAAAAAAA', { waitUntil: 'networkidle0' });
await sleep(1200);
await pub.screenshot({ path: `${out}/q11-public.png` });
await pub.keyboard.press('ArrowRight'); await sleep(2200);
await pub.screenshot({ path: `${out}/q12-public-next.png` });
const missing = await browser.newPage();
await missing.setRequestInterception(true);
missing.on('request', (r) => (r.url().includes('/api/deck') ? r.respond({ status: 404, body: '{}' }) : r.continue()));
await missing.goto('http://localhost:5173/p/BBBBBBBBBBBBBBBB', { waitUntil: 'networkidle0' });
res.missingText = await missing.$eval('.empty-title', (e) => e.textContent).catch(() => 'n/a');

console.log(JSON.stringify(res, null, 1));
console.log(errors.length ? errors.join('\n') : 'no errors');
await browser.close();
