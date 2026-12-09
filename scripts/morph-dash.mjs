// A dash at the same place on both slides must stay put through a Morph and after it.
// Usage: node scripts/morph-dash.mjs [outdir] [baseURL]   (needs `npm run dev`; add ?qa to a production URL)
import puppeteer from 'puppeteer-core';
const [out = '.', base = 'http://localhost:5173/'] = process.argv.slice(2);
const browser = await puppeteer.launch({ executablePath: '/usr/bin/google-chrome', headless: 'new', args: ['--no-sandbox', '--disable-gpu'] });
const page = await browser.newPage();
await page.setViewport({ width: 1440, height: 900 });
const errs = []; page.on('pageerror', (e) => errs.push(e.message));
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let fails = 0;
const check = (ok, msg, got) => { console.log((ok ? 'ok   ' : 'FAIL ') + msg + (ok ? '' : '  → ' + JSON.stringify(got))); if (!ok) fails++; };
await page.goto(base, { waitUntil: 'networkidle0' });
await page.waitForSelector('.theme-card'); await page.click('.theme-card');
await page.waitForFunction(() => !!window.__pp); await sleep(500);

/** Vertical ink extent (rows) of dark pixels inside a screen box. */
const ink = async (box) => {
  const b64 = await page.screenshot({ clip: box, encoding: 'base64' });
  const r = await page.evaluate(async (b64) => {
    const img = new Image(); img.src = 'data:image/png;base64,' + b64; await img.decode();
    const c = document.createElement('canvas'); c.width = img.width; c.height = img.height;
    const g = c.getContext('2d'); g.drawImage(img, 0, 0);
    const d = g.getImageData(0, 0, c.width, c.height).data;
    let top = -1, bot = -1;
    for (let y = 0; y < c.height; y++) for (let x = 0; x < c.width; x++) {
      const i = (y * c.width + x) * 4;
      if (d[i] + d[i + 1] + d[i + 2] < 384) { if (top < 0) top = y; bot = y; break; }
    }
    return top < 0 ? null : [top, bot];
  }, b64);
  return r && [r[0] + box.y, r[1] + box.y];
};

const run = async (name, mode, A, B, opt = {}) => {
  await page.evaluate((mode, A, B, opt) => {
    const { E } = window.__pp;
    const d = structuredClone(E.useEditor.getState().deck);
    const s1 = d.slides[0]; window.__t ??= structuredClone(s1.elements[0]);
    const t = window.__t;
    const box = (h, o) => ({ ...t, id: 'box', x: 200, y: 300, w: o.w ?? 1500, h: o.h ?? 300, text: { ...t.text, autofit: o.autofit ?? 'none', html: `<p>${h}</p>`, style: { ...t.text.style, align: 'left', fontSize: o.size ?? 80, ...(o.font ? { fontFamily: o.font } : {}) } } });
    s1.elements = [box(A, opt)];
    if (opt.line) {
      // a short line drawn as a dash, the same on both slides
      E.useEditor.setState({ deck: d, slideId: s1.id });
      window.__pp.C.insertLine('line');
      const ln = structuredClone(E.useEditor.getState().deck.slides[0].elements.at(-1));
      Object.assign(ln, { id: 'dash', x: 900, y: 600, w: 60, h: 0, stroke: { ...ln.stroke, width: opt.line } });
      s1.elements.push(ln);
    }
    const s2 = { ...structuredClone(s1), id: 's2', elements: [box(B, { ...opt, ...(opt.b || {}) }), ...s1.elements.slice(1)], transition: { ...s1.transition, type: 'morph', morphMode: mode, duration: 4000, easing: 'linear' } };
    d.slides = [s1, s2];
    E.useEditor.setState({ deck: d, slideId: s1.id, selection: [], editingId: null });
  }, mode, A, B, opt);
  await sleep(300);
  await page.keyboard.down('Control'); await page.keyboard.press('Enter'); await page.keyboard.up('Control');
  await sleep(1500);
  // the dash on the start slide, as drawn
  const at = await page.evaluate((sel) => {
    // the editor stays mounted underneath: take the biggest copy, the one on the show screen
    let best = null;
    if (sel === 'dash') {
      for (const n of document.querySelectorAll('[data-el="dash"]')) { const b = n.getBoundingClientRect(); if (b.width && (!best || b.width > best.w)) best = { x: b.x, y: b.y - 10, w: b.width, h: Math.max(b.height, 20) }; }
      return best;
    }
    for (const tb of document.querySelectorAll('[data-el="box"]')) {
      const w = document.createTreeWalker(tb, NodeFilter.SHOW_TEXT); let n;
      while ((n = w.nextNode())) {
        const i = n.textContent.search(/[-–]/); if (i < 0) continue;
        const r = document.createRange(); r.setStart(n, i); r.setEnd(n, i + 1);
        const b = r.getBoundingClientRect();
        if (b.width && (!best || b.height > best.h)) best = { x: b.x, y: b.y, w: b.width, h: b.height };
      }
    }
    return best;
  }, opt.line ? 'dash' : 'text');
  if (!at) { check(false, name + ': dash found', at); await page.keyboard.press('Escape'); await sleep(500); return; }
  const box = { x: Math.round(at.x + at.w * 0.25), y: Math.max(0, Math.round(at.y - at.h)), width: Math.max(2, Math.round(at.w * 0.5)), height: Math.round(at.h * 3) };
  const seen = [['start', await ink(box)]];
  await page.keyboard.press('ArrowRight');
  for (let i = 0; i < 8; i++) { await sleep(500); seen.push([`${(i + 1) * 500}ms`, await ink(box)]); if (i === 3 && opt.shot) await page.screenshot({ path: `${out}/${opt.shot}-mid.png` }); }
  await sleep(1000); seen.push(['end', await ink(box)]);
  if (opt.shot) await page.screenshot({ path: `${out}/${opt.shot}.png` });
  const tops = seen.map((s) => s[1]?.[0] ?? -999);
  const end = tops[tops.length - 1];
  const moved = opt.moves ? true : tops.every((t) => Math.abs(t - tops[0]) <= 1);
  check(moved && Math.abs(tops[tops.length - 2] - end) <= 1 && (opt.moves || seen.every((s) => s[1])), name, seen.map((s) => s[0] + ':' + (s[1] ? s[1].join('-') : 'none')).join(' '));
  await page.keyboard.press('Escape'); await page.waitForSelector('.canvas-slide'); await sleep(500);
};

for (const mode of ['characters', 'words', 'objects', 'simple']) {
  await run(`${mode}: same dash, other words change`, mode, 'Q3 - Results', 'Q4 - Review');
  await run(`${mode}: identical text`, mode, 'Intro - Part one', 'Intro - Part one');
  await run(`${mode}: shrink to fit`, mode, 'Chapter - the long road home again and again', 'Chapter - the long road home again and once more', { autofit: 'shrink', w: 700, h: 120, size: 90 });
  await run(`${mode}: small text`, mode, 'a - b', 'a - c', { size: 28 });
  await run(`${mode}: dash on its own`, mode, '-', '-', { size: 120 });
}
for (const mode of ['characters', 'words', 'objects']) {
  await run(`${mode}: box that grows to fit`, mode, 'Q3 - Results', 'Q4 - Review', { autofit: 'resize', h: 50 });
  await run(`${mode}: mixed sizes on the line`, mode, '<span style="font-size:130px">Q3</span> - Results', '<span style="font-size:130px">Q4</span> - Review');
  await run(`${mode}: dash in a bigger size`, mode, 'Q3 <span style="font-size:130px">-</span> Results', 'Q4 <span style="font-size:130px">-</span> Review');
  await run(`${mode}: text grows`, mode, 'Q3 - Results', 'Q3 - Results', { b: { size: 120 }, moves: true });
  for (const font of ['Playfair Display', 'Fraunces', 'Montserrat', 'Nunito', 'DM Sans', 'Outfit']) await run(`${mode}: ${font}`, mode, 'Q3 - Results', 'Q4 - Review', { font });
  await run(`${mode}: en dash`, mode, 'Q3 – Results', 'Q4 – Review');
}
for (const mode of ['characters', 'words', 'objects', 'simple']) {
  await run(`${mode}: line used as a dash`, mode, 'Q3', 'Q4 review', { line: 6 });
  await run(`${mode}: thin line used as a dash`, mode, 'Q3', 'Q4 review', { line: 2.5 });
}
check(!errs.length, 'no page errors', errs);
console.log(fails ? `${fails} failed` : 'all good');
await browser.close(); process.exit(fails ? 1 : 0);
