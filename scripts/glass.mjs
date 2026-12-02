// Liquid glass: a magnifier over a photo and text, in the editor and the slideshow; presets;
// clicks on the lens select the lens (not the copied objects inside it); frame times while
// dragging the lens and during a slide transition under CPU throttling (school-PC check).
// Usage: node scripts/glass.mjs [outdir] [throttle] [baseURL]   (needs `npm run dev`)
import puppeteer from 'puppeteer-core';
const out = process.argv[2] || '.';
const throttle = Number(process.argv[3] || 6);
const base = process.argv[4] || 'http://localhost:5173/';
const browser = await puppeteer.launch({ executablePath: '/usr/bin/google-chrome', headless: 'new', args: ['--no-sandbox', '--disable-gpu'] });
const page = await browser.newPage();
await page.setViewport({ width: 1280, height: 720 });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let fails = 0;
const check = (ok, msg) => { console.log((ok ? 'ok   ' : 'FAIL ') + msg); if (!ok) fails++; };
const logs = [];
page.on('pageerror', (e) => logs.push('[pageerror] ' + e.message));
page.on('console', (m) => { if (m.type() === 'error') logs.push(`[error] ${m.text()}`); });
const frames = (ms) => page.evaluate((ms) => new Promise((res) => {
  const ft = []; let last = performance.now(); const t0 = last;
  const f = (t) => { ft.push(t - last); last = t; if (t - t0 < ms) requestAnimationFrame(f); else res(ft); };
  requestAnimationFrame(f);
}), ms);
const stats = (ft) => { const s = [...ft].sort((a, b) => a - b); return `med ${s[s.length >> 1].toFixed(1)}ms p95 ${s[Math.floor(s.length * 0.95)].toFixed(1)}ms max ${s[s.length - 1].toFixed(1)}ms, ${ft.filter((x) => x > 50).length} frames >50ms`; };

await page.goto(base, { waitUntil: 'networkidle0' });
await page.click('.doc-card.tour:not(.interactive)');
await page.waitForSelector('.canvas-slide');
await page.waitForFunction(() => !!window.__pp);
await sleep(800);
// Slide with a photo, a text block and a chart-ish shape row; then a magnifier on top.
const ids = await page.evaluate((LX, LY) => {
  const { E, C } = window.__pp;
  const st = E.useEditor.getState();
  const img = st.deck.slides.flatMap((s) => s.elements).find((e) => e.type === 'image');
  const rid = () => Math.random().toString(36).slice(2, 12);
  const sid = rid();
  E.update((d) => {
    const s = JSON.parse(JSON.stringify(d.slides[0]));
    s.id = sid; s.transition = { ...s.transition, type: 'fade', duration: 1200 }; s.animations = [];
    const t = JSON.parse(JSON.stringify(s.elements.find((e) => e.type === 'text')));
    t.id = rid(); t.x = 980; t.y = 160; t.w = 840; t.h = 700;
    t.text.html = '<p>The cell membrane controls what enters and leaves the cell.</p>'; t.text.style.fontSize = 56;
    const els = [t];
    if (img) { const im = JSON.parse(JSON.stringify(img)); im.id = rid(); im.x = 100; im.y = 140; im.w = 800; im.h = 800; im.rot = 0; els.unshift(im); }
    s.elements = els;
    d.slides.push(s);
    // a plain slide before it, to time the transition into the glass slide
  });
  E.useEditor.setState({ slideId: sid, selection: [] });
  C.insertGlassLens();
  const s2 = E.useEditor.getState();
  const sl = s2.deck.slides.find((x) => x.id === sid);
  const lens = sl.elements[sl.elements.length - 1];
  E.update((d) => { const L = d.slides.find((x) => x.id === sid).elements.find((e) => e.id === lens.id); L.x = LX; L.y = LY; });
  return { sid, lens: lens.id, text: sl.elements.find((e) => e.type === 'text').id };
}, Number(process.env.LX || 360), Number(process.env.LY || 300));
await sleep(800);
await page.screenshot({ path: `${out}/glass-1-editor.png` });
const inLens = await page.evaluate((id) => {
  const n = document.querySelector(`.canvas-stage [data-el="${id}"]`);
  return { copies: n.querySelectorAll('.glass-lens .el').length, ids: n.querySelectorAll('.glass-lens [data-el]').length, filter: !!n.querySelector('filter feDisplacementMap') };
}, ids.lens);
check(inLens.copies > 0 && inLens.ids === 0, `lens shows the objects beneath (${inLens.copies} copies, ${inLens.ids} with ids)`);
check(inLens.filter, 'refraction filter in place');
// Click in the middle of the lens: selects the lens
const c = await page.evaluate((id) => { const r = document.querySelector(`.canvas-stage [data-el="${id}"]`).getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 }; }, ids.lens);
await page.mouse.click(600, 690); await sleep(150); await page.mouse.click(c.x, c.y);
await sleep(200);
check((await page.evaluate(() => window.__pp.E.useEditor.getState().selection)).includes(ids.lens), 'clicking the lens selects the lens');
await page.evaluate(() => window.__pp.E.useEditor.setState({ inspector: 'format' }));
await sleep(400);
await page.evaluate(() => document.querySelector('.inspector .insp-scroll')?.scrollTo(0, 0));
await page.screenshot({ path: `${out}/glass-2-inspector.png` });

// Presets
const presets = await page.$$eval('.glass-presets .btn', (b) => b.map((x) => x.textContent));
for (let i = 0; i < presets.length; i++) {
  await page.evaluate((i) => document.querySelectorAll('.glass-presets .btn')[i].click(), i);
  await sleep(300);
  await page.screenshot({ path: `${out}/glass-3-preset-${presets[i].replace(/\s/g, '')}.png`, clip: { x: 212, y: 82, width: 800, height: 600 } });
}
await page.evaluate(() => document.querySelectorAll('.glass-presets .btn')[0].click());
await sleep(300);

// Baseline: the same drag with glass switched off (how slow is dragging any shape here?)
const dragTest = async (label) => {
  const cdp0 = await page.createCDPSession();
  const p0 = await page.evaluate((id) => { const r = document.querySelector(`.canvas-stage [data-el="${id}"]`).getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 }; }, ids.lens);
  await cdp0.send('Emulation.setCPUThrottlingRate', { rate: throttle });
  await page.mouse.move(p0.x, p0.y);
  await page.mouse.down();
  const fp = frames(2500);
  for (let i = 0; i < 40; i++) { await page.mouse.move(p0.x + i * 6, p0.y + Math.sin(i / 5) * 40); await sleep(40); }
  await page.mouse.up();
  const ft = await fp;
  await cdp0.send('Emulation.setCPUThrottlingRate', { rate: 1 });
  await page.evaluate(() => window.__pp.E.undo());
  console.log(`${label} at ${throttle}x CPU: ${stats(ft)}`);
  return ft;
};
if (process.env.BASELINE) {
  await page.evaluate((id) => window.__pp.E.update((d) => { for (const s of d.slides) for (const e of s.elements) if (e.id === id) e.glass = null; }), ids.lens);
  await sleep(300);
  await dragTest('drag plain shape (baseline)');
  await page.evaluate(() => window.__pp.E.undo());
  await sleep(300);
}
// Drag the lens at throttle: frame times
const cdp = await page.createCDPSession();
await cdp.send('Emulation.setCPUThrottlingRate', { rate: throttle });
await page.mouse.move(c.x, c.y);
await page.mouse.down();
const dragP = frames(2500);
for (let i = 0; i < 40; i++) { await page.mouse.move(c.x + i * 6, c.y + Math.sin(i / 5) * 40); await sleep(40); }
await page.mouse.up();
const drag = await dragP;
console.log(`drag lens at ${throttle}x CPU: ${stats(drag)}`);
await cdp.send('Emulation.setCPUThrottlingRate', { rate: 1 });

// Slideshow: transition into the glass slide, at throttle
await page.evaluate(() => { const { E } = window.__pp; const d = E.useEditor.getState().deck; E.useEditor.setState({ slideId: d.slides[d.slides.length - 2].id }); });
await sleep(300);
await page.keyboard.down('Control'); await page.keyboard.press('Enter'); await page.keyboard.up('Control');
await sleep(2500);
await cdp.send('Emulation.setCPUThrottlingRate', { rate: throttle });
const transP = frames(2200);
await page.keyboard.press('ArrowRight');
const trans = await transP;
await cdp.send('Emulation.setCPUThrottlingRate', { rate: 1 });
console.log(`fade into the glass slide at ${throttle}x CPU: ${stats(trans)}`);
await sleep(1500);
await page.screenshot({ path: `${out}/glass-4-show.png` });
// (the lens only copies what it can show; here it may sit over plain background after the drag test)
const shown = await page.evaluate(() => [...document.querySelectorAll('.player .glass-lens')].some((l) => !!l.querySelector('[data-glass-mirror] .slide-bg')));
check(shown, 'lens shows its magnified view in the slideshow');
const idle = await frames(1500);
console.log(`idle slideshow with lens: ${stats(idle)}`);
console.log(fails ? `${fails} check(s) failed` : 'all checks passed');
console.log(logs.join('\n'));
await browser.close();
process.exit(fails ? 1 : 0);
