// Direct video links: inserted as native video (sized to the real aspect ratio), play in the
// slideshow, survive save/publish without being stored, and a dead link shows a clear placeholder.
// Usage: node scripts/video-link.mjs <url-of-a-16:9-mp4> <outDir>
import puppeteer from 'puppeteer-core';
const [videoUrl, out] = process.argv.slice(2);
const browser = await puppeteer.launch({ executablePath: '/usr/bin/google-chrome', headless: 'new', args: ['--no-sandbox', '--disable-gpu', '--autoplay-policy=no-user-gesture-required'] });
const page = await browser.newPage();
await page.setViewport({ width: 1440, height: 900 });
const errs = [];
page.on('pageerror', (e) => errs.push(e.message));
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
await page.goto('http://localhost:5173/', { waitUntil: 'networkidle0' });
await page.click('.theme-card'); await page.waitForSelector('.canvas-slide'); await page.waitForFunction(() => !!window.__pp); await sleep(400);
const res = {};

// 1. through the real menu dialog
await page.evaluate(() => window.__pp.C.addSlide('blank'));
await sleep(200);
const p = page.evaluate(() => import('/src/editor/menus.tsx').then((m) => m.insertOnlineVideo()));
await page.waitForSelector('.sheet input', { timeout: 5000 });
await page.type('.sheet input', videoUrl);
await page.keyboard.press('Enter');
await p;
await sleep(500);
res.inserted = await page.evaluate(() => {
  const s = window.__pp.E.useEditor.getState();
  const sl = s.deck.slides.find((x) => x.id === s.slideId);
  const m = sl.elements.find((e) => e.type === 'media');
  return m && { kind: m.kind, url: m.url, assetId: m.assetId, w: m.w, h: m.h, assets: Object.keys(s.deck.assets).length };
});
await page.screenshot({ path: `${out}/vl-editor.png` });
res.editorFrame = await page.evaluate(() => { const v = document.querySelector('.canvas-stage video'); return v ? { ready: v.readyState, vw: v.videoWidth } : 'no video'; });

// 2. dead link → placeholder, no crash
await page.evaluate(() => window.__pp.C.addSlide('blank'));
await sleep(200);
await page.evaluate((u) => window.__pp.C.insertEmbed(u), videoUrl.replace(/[^/]+$/, 'missing.mp4'));
await sleep(5500);
res.dead = await page.evaluate(() => document.querySelector('.canvas-stage .media-ph')?.textContent || 'no placeholder');

// 3. paste a link
await page.evaluate(() => window.__pp.C.addSlide('blank'));
await sleep(200);
await page.evaluate((u) => { const dt = new DataTransfer(); dt.setData('text/plain', u); document.dispatchEvent(new ClipboardEvent('paste', { clipboardData: dt, bubbles: true })); }, videoUrl);
await sleep(1500);
res.pasted = await page.evaluate(() => {
  const s = window.__pp.E.useEditor.getState();
  return s.deck.slides.find((x) => x.id === s.slideId).elements.map((e) => e.type + ':' + (e.kind || '')).join(',');
});

// 4. slideshow from slide 2: the video plays
await page.evaluate(() => { const E = window.__pp.E; E.useEditor.setState({ slideId: E.useEditor.getState().deck.slides[1].id }); });
await page.keyboard.down('Control'); await page.keyboard.press('Enter'); await page.keyboard.up('Control');
await sleep(1200);
await page.evaluate(() => document.querySelector('.slideshow video')?.play());
await sleep(1500);
res.playing = await page.evaluate(() => { const v = document.querySelector('.slideshow .player-layer:not(.player-prefetch) video'); return v ? { t: +v.currentTime.toFixed(2), paused: v.paused, src: v.src.slice(0, 30) } : 'none'; });
await page.screenshot({ path: `${out}/vl-show.png` });
console.log(JSON.stringify({ res, errs }, null, 1));
await browser.close();
