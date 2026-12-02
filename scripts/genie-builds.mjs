// Genie build in/out actually animates in the slideshow (for a shape, a text box and an image),
// rather than the object popping in. Samples the genie canvas mid-build for drawn pixels.
// Usage: node scripts/genie-builds.mjs [outdir] [baseURL]   (needs `npm run dev`, or a preview URL)
import puppeteer from 'puppeteer-core';
const out = process.argv[2] || '.';
const base = process.argv[3] || 'http://localhost:5173/';
const browser = await puppeteer.launch({ executablePath: '/usr/bin/google-chrome', headless: 'new', args: ['--no-sandbox', '--disable-gpu'] });
const page = await browser.newPage();
await page.setViewport({ width: 1280, height: 720 });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let fails = 0;
const check = (ok, msg) => { console.log((ok ? 'ok   ' : 'FAIL ') + msg); if (!ok) fails++; };
const logs = [];
page.on('pageerror', (e) => logs.push('[pageerror] ' + e.message));
page.on('console', (m) => { if (m.type() === 'error' || m.type() === 'warn') logs.push(`[${m.type()}] ${m.text()}`); });

await page.goto(base, { waitUntil: 'networkidle0' });
await page.click('.doc-card.tour:not(.interactive)'); // showcase: has an image and a themed font
await page.waitForSelector('.canvas-slide');
await page.waitForFunction(() => !!window.__pp);
await sleep(600);
// A fresh last slide with: a shape (Genie in), a text box (Genie in), the image (Genie in), then the shape Genie out.
const kinds = await page.evaluate(() => {
  const { E } = window.__pp;
  const st = E.useEditor.getState();
  const img = st.deck.slides.flatMap((s) => s.elements).find((e) => e.type === 'image');
  const id = () => Math.random().toString(36).slice(2, 12);
  const sid = id();
  const proto0 = st.deck.slides.flatMap((s) => s.elements).find((e) => e.type === 'shape' && !e.rot && e.w > 100);
  const shape = { ...JSON.parse(JSON.stringify(proto0)), id: id(), x: 160, y: 200, w: 480, h: 320, rot: 0, flipH: false, flipV: false };
  E.update((d) => {
    const proto = d.slides[0];
    const s = JSON.parse(JSON.stringify(proto));
    s.id = sid; s.hidden = false; s.transition = { ...s.transition, type: 'none', duration: 0 };
    const text = JSON.parse(JSON.stringify(proto.elements.find((e) => e.type === 'text')));
    text.id = id(); text.x = 760; text.y = 220; text.w = 900; text.h = 200;
    const els = [shape, text];
    if (img) { const im = JSON.parse(JSON.stringify(img)); im.id = id(); im.x = 700; im.y = 560; im.w = 480; im.h = 300; im.rot = 0; els.push(im); }
    s.elements = els;
    const mk = (elementId, kind, effect, trigger = 'click') => ({ id: id(), elementId, kind, effect, trigger, delay: 0, duration: 1400, direction: 'down', easing: 'smooth' });
    s.animations = [mk(shape.id, 'entrance', 'genie'), mk(text.id, 'entrance', 'genie'), ...(img ? [mk(els[2].id, 'entrance', 'genie')] : []), mk(shape.id, 'exit', 'genieOut')];
    d.slides.push(s);
  });
  return ['shape', 'text', ...(img ? ['image'] : []), 'shape (out)'];
});
// Play from the new last slide
await page.evaluate(() => { const { E } = window.__pp; const d = E.useEditor.getState().deck; E.useEditor.setState({ slideId: d.slides[d.slides.length - 1].id }); });
await sleep(400);
await page.keyboard.down('Control'); await page.keyboard.press('Enter'); await page.keyboard.up('Control');
await sleep(2500);
for (let i = 0; i < kinds.length; i++) {
  await page.mouse.click(1240, 690);
  await sleep(500);
  const mid = await page.evaluate(() => {
    const cv = [...document.querySelectorAll('.player .genie-canvas')].pop();
    if (!cv || !cv.width) return { canvas: !!cv, ink: 0 };
    const g = cv.getContext('2d');
    const d = g.getImageData(0, 0, cv.width, cv.height).data;
    let ink = 0;
    for (let j = 3; j < d.length; j += 16) if (d[j] > 20) ink++;
    return { canvas: true, ink, op: getComputedStyle(cv).opacity };
  });
  await page.screenshot({ path: `${out}/genie-${i}.png` });
  check(mid.canvas && mid.ink > 50, `Genie ${kinds[i]}: animating mid-build (canvas ${mid.canvas}, drawn pixels ${mid.ink})`);
  await sleep(1300);
}
console.log(fails ? `${fails} check(s) failed` : 'all checks passed');
console.log(logs.join('\n'));
await browser.close();
process.exit(fails ? 1 : 0);
