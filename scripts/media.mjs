// Media insertion checks. Usage: node scripts/media.mjs <mediaDir> <outDir>
import puppeteer from 'puppeteer-core';
const [dir, out] = process.argv.slice(2);
const browser = await puppeteer.launch({ executablePath: '/usr/bin/google-chrome', headless: 'new', args: ['--no-sandbox', '--disable-gpu', '--autoplay-policy=no-user-gesture-required'] });
const page = await browser.newPage();
await page.setViewport({ width: 1440, height: 900 });
const errs = [];
page.on('pageerror', (e) => errs.push(e.message));
page.on('console', (m) => { if (m.type() === 'error') errs.push(m.text()); });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
await page.goto('http://localhost:5173/', { waitUntil: 'networkidle0' });
// Photo & Title layout deck
await page.click('.theme-card'); await page.waitForSelector('.canvas-slide'); await sleep(500);
await page.click('.tb-item[title="Add Slide"]'); await sleep(200);
const items = await page.$$('.menu .menu-item');
for (const it of items) { if ((await it.evaluate((n) => n.textContent)).includes('Photo & Title')) { await it.click(); break; } }
await sleep(400);
// select placeholder and pick image via menu → file chooser
const ph = await page.$('.canvas-stage [data-el]');
const pb = await ph.boundingBox();
await page.mouse.click(pb.x + pb.width / 2, pb.y + pb.height / 2);
const [fc] = await Promise.all([page.waitForFileChooser(), page.keyboard.down('Control').then(() => page.keyboard.down('Shift')).then(() => page.keyboard.press('KeyI'))]);
await page.keyboard.up('Shift'); await page.keyboard.up('Control');
await fc.accept([`${dir}/huge.jpg`]);
const t0 = Date.now();
await page.waitForFunction(() => { const s = window.__pp.E.useEditor.getState(); return s.deck.slides.find((x) => x.id === s.slideId).elements.some((e) => e.type === 'image'); }, { timeout: 30000 });
console.log('import ms', Date.now() - t0);
await sleep(300);
const info = await page.evaluate(() => {
  const s = window.__pp.E.useEditor.getState();
  const sl = s.deck.slides.find((x) => x.id === s.slideId);
  const img = sl.elements.find((e) => e.type === 'image');
  const a = img && s.deck.assets[img.assetId];
  return { img: img && { w: img.w, h: img.h, ph: img.placeholder, crop: img.crop, assetId: img.assetId }, assetKeys: Object.keys(s.deck.assets), asset: a ? { w: a.width, h: a.height, mime: a.mime, kb: Math.round(a.size / 1024) } : null };
});
await page.screenshot({ path: `${out}/m01-photo.png` });
// video via Media menu
await page.click('.tb-item[title="Media"]'); await sleep(400);
let vb = null;
for (const it of await page.$$('.menu .menu-item')) if (/^Video(…|\.\.\.)/.test(await it.evaluate((n) => n.textContent.trim()))) vb = await it.boundingBox();
const [fc2] = await Promise.all([page.waitForFileChooser(), page.mouse.click(vb.x + 20, vb.y + vb.height / 2)]);
await fc2.accept([`${dir}/clip.mp4`, `${dir}/alpha.png`]);
await sleep(2500);
const els = await page.evaluate(() => { const s = window.__pp.E.useEditor.getState(); return s.deck.slides.find((x) => x.id === s.slideId).elements.map((e) => e.type + (e.kind ? ':' + e.kind : '')); });
await page.screenshot({ path: `${out}/m02-video.png` });
// play to see the video element live
await page.keyboard.down('Control'); await page.keyboard.press('Enter'); await page.keyboard.up('Control');
await sleep(2000);
const vid = await page.evaluate(() => { const v = document.querySelector('.slideshow video'); return v && { controls: v.controls, ready: v.readyState, w: v.videoWidth }; });
await page.screenshot({ path: `${out}/m03-play.png` });
console.log(JSON.stringify({ info, els, vid, errs }, null, 1));
await browser.close();
