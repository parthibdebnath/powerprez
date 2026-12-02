// Objects off the slide stay visible (dimmed) in the editor, are selectable there, and the
// slide has no light seam on its right edge at fit zoom.  Usage: node scripts/offslide.mjs [outdir] [baseURL]
import puppeteer from 'puppeteer-core';
const out = process.argv[2] || '.';
const base = process.argv[3] || 'http://localhost:5173/';
const browser = await puppeteer.launch({ executablePath: '/usr/bin/google-chrome', headless: 'new', args: ['--no-sandbox', '--disable-gpu'] });
const page = await browser.newPage();
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let fails = 0;
const check = (ok, msg) => { console.log((ok ? 'ok   ' : 'FAIL ') + msg); if (!ok) fails++; };
const errs = [];
page.on('pageerror', (e) => errs.push(e.message));

for (const vw of [1280, 1366, 1517]) {
  await page.setViewport({ width: vw, height: 760 });
  await page.goto(base, { waitUntil: 'networkidle0' });
  await page.click('.theme-card:nth-child(2)'); // dark theme: a light seam would stand out
  await page.waitForSelector('.canvas-slide');
  await page.waitForFunction(() => !!window.__pp);
  await sleep(500);
  // Right edge of the slide vs. the canvas just outside it: no near-white column in between.
  const seam = await page.evaluate(() => {
    const r = document.querySelector('.canvas-slide').getBoundingClientRect();
    return { right: r.right, top: r.top, bottom: r.bottom };
  });
  const clip = { x: Math.floor(seam.right) - 3, y: Math.round(seam.top + 40), width: 6, height: 40 };
  const buf = await page.screenshot({ clip, encoding: 'base64' });
  const bright = await page.evaluate(async (b64) => {
    const img = new Image(); img.src = 'data:image/png;base64,' + b64; await img.decode();
    const c = document.createElement('canvas'); c.width = img.width; c.height = img.height;
    const g = c.getContext('2d'); g.drawImage(img, 0, 0);
    const d = g.getImageData(0, 0, c.width, c.height).data;
    let max = 0;
    for (let i = 0; i < d.length; i += 4) max = Math.max(max, (d[i] + d[i + 1] + d[i + 2]) / 3);
    return max;
  }, buf);
  check(bright < 245, `no white seam at the slide's right edge (window ${vw}px, brightest ${Math.round(bright)})`);
}

// Park one object half off the slide and one fully off it.
const ids = await page.evaluate(() => {
  const { E } = window.__pp;
  const s = E.useEditor.getState();
  const sl = s.deck.slides.find((x) => x.id === s.slideId);
  const [a, b] = sl.elements;
  E.update((d) => {
    const ds = d.slides.find((x) => x.id === s.slideId);
    ds.elements[0].x = d.width - ds.elements[0].w / 2; // half off the right
    ds.elements[1].x = -ds.elements[1].w - 120;        // fully off the left
  });
  return [a.id, b.id];
});
await sleep(500);
await page.screenshot({ path: `${out}/offslide-1.png` });
const vis = [];
for (const id of ids) vis.push(await page.evaluate((id) => {
  const n = document.querySelector(`.canvas-stage [data-el="${id}"]`);
  n.scrollIntoView({ block: 'center', inline: 'center' });
  const r = n.getBoundingClientRect();
  const slide = document.querySelector('.canvas-slide').getBoundingClientRect();
  const x = r.left + Math.min(20, r.width / 2) , y = r.top + r.height / 2;
  const hit = document.elementFromPoint(r.right - 10, y)?.closest('[data-el]')?.dataset.el;
  return { offRight: r.right > slide.right, offLeft: r.left < slide.left, visible: r.width > 0 && getComputedStyle(n).visibility !== 'hidden', hit, x };
}, id));
await page.screenshot({ path: `${out}/offslide-1b-scrolled.png` });
check(vis[0].offRight && vis[0].visible, 'half-off object extends visibly past the right edge');
check(vis[1].offLeft && vis[1].visible, 'fully-off object is visible on the canvas');
check(vis[0].hit === ids[0] && vis[1].hit === ids[1], 'off-slide parts can be clicked');
// Click the fully-off object to select it.
const box = await page.evaluate((id) => { const r = document.querySelector(`.canvas-stage [data-el="${id}"]`).getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 }; }, ids[1]);
await page.mouse.click(box.x, box.y);
await sleep(200);
const sel = await page.evaluate(() => window.__pp.E.useEditor.getState().selection);
check(sel.includes(ids[1]), 'clicking an off-slide object selects it');
await page.screenshot({ path: `${out}/offslide-2-selected.png` });
const scrollable = await page.evaluate(() => { const s = document.querySelector('.canvas-scroll'); return s.scrollWidth > s.clientWidth; });
check(scrollable, 'canvas grows so off-slide objects can be scrolled to');

// Toggle off: clipped like the show.
await page.evaluate(() => import(performance.getEntriesByType('resource').map((e) => e.name).find((n) => new URL(n).pathname === '/src/store/ui.ts') || '/src/store/ui.ts').then((m) => m.setGrid('offSlide', false)));
await sleep(300);
const clipped = await page.evaluate(() => getComputedStyle(document.querySelector('.canvas-stage .slide')).overflow);
check(clipped === 'clip' || clipped === 'hidden', `View toggle turns it off (slide clips again: ${clipped})`);
await page.screenshot({ path: `${out}/offslide-3-off.png` });
// Long text running off the bottom, caret at its end (what a big Ctrl+Shift+V paste does): the slide
// must not scroll inside its clip.
await page.evaluate(() => {
  const { E } = window.__pp;
  const s = E.useEditor.getState();
  E.update((d) => {
    const sl = d.slides.find((x) => x.id === s.slideId);
    const t = sl.elements.find((e) => e.type === 'text');
    t.x = 100; t.y = 600; t.h = 1400;
    t.text.html = Array.from({ length: 40 }, (_, i) => `<p>Pasted line ${i + 1}</p>`).join('');
  });
});
await sleep(200);
const tid = await page.evaluate(() => { const s = window.__pp.E.useEditor.getState(); return s.deck.slides.find((x) => x.id === s.slideId).elements.find((e) => e.type === 'text').id; });
const tb = await page.evaluate((id) => { const r = document.querySelector(`.canvas-stage [data-el="${id}"]`).getBoundingClientRect(); return { x: r.left + 40, y: Math.min(r.top + 20, 600) }; }, tid);
await page.mouse.click(tb.x, tb.y);
await page.mouse.click(tb.x, tb.y, { clickCount: 2 });
await sleep(300);
await page.keyboard.down('Control'); await page.keyboard.press('End'); await page.keyboard.up('Control');
await page.keyboard.type(' more');
await sleep(300);
const scrolled = await page.evaluate(() => { const n = document.querySelector('.canvas-stage .slide'); n.scrollTop = 300; return { top: n.scrollTop, left: n.scrollLeft, editing: window.__pp.E.useEditor.getState().editingId }; });
check(scrolled.top === 0 && scrolled.left === 0, `slide can't scroll inside its clip while editing long text (scrollTop ${scrolled.top}, editing ${!!scrolled.editing})`);
await page.screenshot({ path: `${out}/offslide-3b-long-text.png` });
await page.keyboard.press('Escape');
await page.evaluate(() => import(performance.getEntriesByType('resource').map((e) => e.name).find((n) => new URL(n).pathname === '/src/store/ui.ts') || '/src/store/ui.ts').then((m) => m.setGrid('offSlide', true)));

// Presenting still clips to the slide.
await page.keyboard.down('Control'); await page.keyboard.down('Shift'); await page.keyboard.press('Enter'); await page.keyboard.up('Shift'); await page.keyboard.up('Control');
await sleep(1500);
const playClip = await page.evaluate(() => [...document.querySelectorAll('.player .slide')].every((n) => ['clip', 'hidden'].includes(getComputedStyle(n).overflow)));
check(playClip, 'slideshow still hides off-slide objects');
await page.screenshot({ path: `${out}/offslide-4-play.png` });

console.log(fails ? `${fails} check(s) failed` : 'all checks passed');
if (errs.length) console.log(errs.join('\n'));
await browser.close();
process.exit(fails ? 1 : 0);
