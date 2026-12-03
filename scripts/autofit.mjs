// "Resize Box to Fit Text": the box height follows its text exactly (grows and shrinks) for text
// boxes, placeholders and shapes with text, when typing, deleting, changing size or switching the
// option on.  Usage: node scripts/autofit.mjs [outdir] [baseURL]   (needs `npm run dev`)
import puppeteer from 'puppeteer-core';
const out = process.argv[2] || '.';
const base = process.argv[3] || 'http://localhost:5173/';
const browser = await puppeteer.launch({ executablePath: '/usr/bin/google-chrome', headless: 'new', args: ['--no-sandbox', '--disable-gpu'] });
const page = await browser.newPage();
await page.setViewport({ width: 1366, height: 768 });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let fails = 0;
const check = (ok, msg) => { console.log((ok ? 'ok   ' : 'FAIL ') + msg); if (!ok) fails++; };
const errs = [];
page.on('pageerror', (e) => errs.push(e.message));
await page.goto(base, { waitUntil: 'networkidle0' });
await page.click('.theme-card');
await page.waitForFunction(() => !!window.__pp);
await sleep(500);

// Height of the element vs. the height its text actually needs (text block + insets), in slide px.
const fit = (id) => page.evaluate((id) => {
  const { E } = window.__pp;
  const s = E.useEditor.getState();
  const find = (els) => { for (const e of els) { if (e.id === id) return e; if (e.children) { const f = find(e.children); if (f) return f; } } };
  const el = find(s.deck.slides.find((x) => x.id === s.slideId).elements);
  const body = el.type === 'text' ? el.text : el.text;
  const host = document.querySelector(`.canvas-stage [data-el="${id}"]`);
  const tb = document.querySelector('.canvas-stage .text-editor-host .tb') && s.editingId === id ? document.querySelector('.canvas-stage .text-editor-host .tb') : host.querySelector('.tb');
  // natural height of the text: measure a clone without any forced height
  const scale = host.getBoundingClientRect().height / el.h || 1;
  let natural = 0;
  if (tb) { const r = document.createRange(); r.selectNodeContents(tb); const rects = [...r.getClientRects()]; if (rects.length) natural = (Math.max(...rects.map((q) => q.bottom)) - Math.min(...rects.map((q) => q.top))) / scale; }
  return { h: Math.round(el.h), need: Math.round(natural + body.padding[0] + body.padding[2]), autofit: body.autofit, tbH: tb ? Math.round(tb.offsetHeight) : null };
}, id);
const sel = (id) => page.evaluate((id) => window.__pp.E.select([id]), id);
const setHtml = (id, html) => page.evaluate((id, html) => window.__pp.E.update((d) => { for (const s of d.slides) for (const e of s.elements) if (e.id === id) (e.type === 'text' ? e.text : e.text).html = html; }), id, html);
const setStyle = (id, patch) => page.evaluate((id, patch) => window.__pp.E.update((d) => { for (const s of d.slides) for (const e of s.elements) if (e.id === id) Object.assign(e.text.style, patch); }), id, patch);
const setFit = (id, v) => page.evaluate((id, v) => window.__pp.E.update((d) => { for (const s of d.slides) for (const e of s.elements) if (e.id === id) e.text.autofit = v; }), id, v);
const near = (r, tol = 3) => Math.abs(r.h - r.need) <= tol;

// 1) new text box
await page.evaluate(() => window.__pp.C.insertTextBox());
await sleep(500);
await page.keyboard.press('Escape'); await sleep(200);
const tid = await page.evaluate(() => { const s = window.__pp.E.useEditor.getState(); const els = s.deck.slides.find((x) => x.id === s.slideId).elements; return els[els.length - 1].id; });
let r = await fit(tid);
console.log('new text box', JSON.stringify(r));
await setHtml(tid, '<p>One</p><p>Two</p><p>Three</p><p>Four</p><p>Five</p>'); await sleep(500);
r = await fit(tid); check(r.autofit === 'resize' && near(r), `grows with more lines (${JSON.stringify(r)})`);
await setHtml(tid, '<p>One</p>'); await sleep(500);
r = await fit(tid); check(near(r), `shrinks when lines are removed (${JSON.stringify(r)})`);
await setStyle(tid, { fontSize: 120 }); await sleep(500);
r = await fit(tid); check(near(r), `follows a bigger font size (${JSON.stringify(r)})`);
await setStyle(tid, { fontSize: 24 }); await sleep(500);
r = await fit(tid); check(near(r), `follows a smaller font size (${JSON.stringify(r)})`);

// typing for real
await sel(tid); await sleep(100);
const box = await page.evaluate((id) => { const q = document.querySelector(`.canvas-stage [data-el="${id}"]`).getBoundingClientRect(); return { x: q.left + q.width / 2, y: q.top + q.height / 2 }; }, tid);
await page.mouse.click(box.x, box.y, { clickCount: 2 }); await sleep(300);
await page.keyboard.down('Control'); await page.keyboard.press('End'); await page.keyboard.up('Control');
for (let i = 0; i < 4; i++) { await page.keyboard.press('Enter'); await page.keyboard.type('line ' + i); }
await sleep(500);
r = await fit(tid); check(near(r), `grows while typing new lines (${JSON.stringify(r)})`);
for (let i = 0; i < 4 * 7; i++) await page.keyboard.press('Backspace');
await sleep(500);
r = await fit(tid); check(near(r), `shrinks while deleting lines (${JSON.stringify(r)})`);
await page.keyboard.press('Escape'); await sleep(300);
r = await fit(tid); check(near(r), `still fits after leaving the editor (${JSON.stringify(r)})`);
await page.screenshot({ path: `${out}/autofit-1.png` });

// 2) switching the option on for a box that's too tall / too short
await setFit(tid, 'none'); await sleep(200);
await page.evaluate((id) => window.__pp.E.update((d) => { for (const s of d.slides) for (const e of s.elements) if (e.id === id) e.h = 600; }), tid); await sleep(300);
await setFit(tid, 'resize'); await sleep(600);
r = await fit(tid); check(near(r), `switching "Resize Box to Fit Text" on snaps a too-tall box to its text (${JSON.stringify(r)})`);
await setFit(tid, 'none'); await sleep(200);
await page.evaluate((id) => window.__pp.E.update((d) => { for (const s of d.slides) for (const e of s.elements) if (e.id === id) e.h = 20; }), tid); await sleep(300);
await setFit(tid, 'resize'); await sleep(600);
r = await fit(tid); check(near(r), `…and grows a too-short box (${JSON.stringify(r)})`);

// 3) title placeholder and a shape with text
const ph = await page.evaluate(() => { const s = window.__pp.E.useEditor.getState(); return s.deck.slides.find((x) => x.id === s.slideId).elements.find((e) => e.placeholder === 'title')?.id; });
if (ph) {
  await setFit(ph, 'resize'); await setHtml(ph, '<p>A much longer title that needs to wrap over several lines of the slide</p>'); await sleep(600);
  r = await fit(ph); check(Math.abs(r.h - (r.tbH + 16)) <= 2, `title placeholder fits its lines (${JSON.stringify(r)})`);
}
await page.evaluate(() => window.__pp.C.insertShape('roundRect')); await sleep(400);
const sid = await page.evaluate(() => { const s = window.__pp.E.useEditor.getState(); const els = s.deck.slides.find((x) => x.id === s.slideId).elements; return els[els.length - 1].id; });
await page.keyboard.press('Escape'); await sleep(200);
await setHtml(sid, '<p>Shape</p><p>with</p><p>many</p><p>lines</p><p>of</p><p>text</p>');
await setFit(sid, 'resize'); await sleep(600);
r = await fit(sid); check(near(r), `shape with text fits its text when set to resize (${JSON.stringify(r)})`);
// 4) Fit Box Tightly Around Text
await setHtml(tid, '<p>Hi</p>'); await setStyle(tid, { fontSize: 48, align: 'center' }); await sleep(300);
const before = await page.evaluate((id) => { const s = window.__pp.E.useEditor.getState(); const e = s.deck.slides[0].elements.find((x) => x.id === id); return { x: e.x, w: e.w }; }, tid);
await setFit(tid, 'hug'); await sleep(600);
const hug = async (id) => page.evaluate((id) => {
  const s = window.__pp.E.useEditor.getState(); const e = s.deck.slides[0].elements.find((x) => x.id === id);
  const tb = document.querySelector(`.canvas-stage [data-el="${id}"] .tb`);
  const r = document.createRange(); r.selectNodeContents(tb); const q = [...r.getClientRects()]; const k = document.querySelector(`.canvas-stage [data-el="${id}"]`).getBoundingClientRect().width / e.w;
  const textW = (Math.max(...q.map((z) => z.right)) - Math.min(...q.map((z) => z.left))) / k;
  return { x: Math.round(e.x), w: Math.round(e.w), h: Math.round(e.h), textW: Math.round(textW + e.text.padding[1] + e.text.padding[3]), cx: Math.round(e.x + e.w / 2) };
}, id);
let hg = await hug(tid);
check(Math.abs(hg.w - hg.textW) <= 3 && hg.w < before.w, `tight fit: box hugs a short word (${JSON.stringify(hg)}, was ${before.w} wide)`);
check(Math.abs(hg.cx - Math.round(before.x + before.w / 2)) <= 2, `centred text stays centred (${hg.cx} vs ${Math.round(before.x + before.w / 2)})`);
await setHtml(tid, '<p>Hi there, this line is much longer now</p><p>and a second line</p>'); await sleep(600);
hg = await hug(tid);
check(Math.abs(hg.w - hg.textW) <= 3, `tight fit grows with a longer line, no wrapping (${JSON.stringify(hg)})`);
const lines = await page.evaluate((id) => {
  const tb = document.querySelector(`.canvas-stage [data-el="${id}"] .tb`);
  const tops = new Set(); const w = document.createTreeWalker(tb, NodeFilter.SHOW_TEXT); let n;
  while ((n = w.nextNode())) { const r = document.createRange(); r.selectNodeContents(n); for (const q of r.getClientRects()) tops.add(Math.round(q.top)); }
  return tops.size;
}, tid);
check(lines === 2, `lines break only where typed (${lines} lines)`);
// dragging its width hands over to "Resize Box to Fit Text" (wraps at the new width)
await sel(tid); await sleep(200);
const hd = await page.evaluate(() => { const hs = [...document.querySelectorAll('.handle')].map((h) => h.getBoundingClientRect()); const right = hs.reduce((a, b) => (b.left > a.left ? b : a)); const mid = hs.filter((h) => Math.abs(h.left - right.left) < 2).sort((a, b) => a.top - b.top); const m = mid[Math.floor(mid.length / 2)]; return { x: m.left + m.width / 2, y: m.top + m.height / 2 }; });
await page.mouse.move(hd.x, hd.y); await page.mouse.down(); await page.mouse.move(hd.x - 120, hd.y, { steps: 6 }); await page.mouse.up(); await sleep(600);
const after = await fit(tid);
check(after.autofit === 'resize' && near(after), `dragging the width switches to wrapping at that width, height still fits (${JSON.stringify(after)})`);

// 5) a liquid-glass shape over a big text box sizes to its own text, not the copy of what's beneath it
const lens = await page.evaluate(() => {
  const { E } = window.__pp;
  const s = E.useEditor.getState();
  const tpl = s.deck.slides[0].elements.find((e) => e.type === 'text');
  E.update((d) => {
    const sl = d.slides.find((x) => x.id === s.slideId);
    sl.elements.push({ ...JSON.parse(JSON.stringify(tpl)), id: 'big', x: 100, y: 100, w: 1700, h: 600, text: { ...JSON.parse(JSON.stringify(tpl.text)), html: '<p>A long line of text sitting underneath the glass lens</p><p>and another</p><p>and another</p>', autofit: 'none' } });
    sl.elements.push({ id: 'lensT', type: 'shape', name: 'Glass', shape: 'roundRect', adj: 0.2, x: 600, y: 200, w: 500, h: 300, rot: 0, opacity: 1, fill: { type: 'none' }, stroke: null,
      text: { html: '<p>Lens</p>', style: { ...JSON.parse(JSON.stringify(tpl.text.style)), fontSize: 40, align: 'center' }, vAlign: 'middle', padding: [8, 12, 8, 12], autofit: 'hug' },
      glass: { magnify: 1.5, refraction: 0.4, frost: 0, tint: '#ffffff', tintAmount: 0.05, rim: 0.6, depth: 0.3 } });
  });
  return true;
});
void lens;
await sleep(800);
const lg = await page.evaluate(() => { const s = window.__pp.E.useEditor.getState(); const e = s.deck.slides.find((x) => x.id === s.slideId).elements.find((x) => x.id === 'lensT'); return { x: Math.round(e.x), w: Math.round(e.w), h: Math.round(e.h) }; });
check(lg.w < 200 && lg.h < 80 && Math.abs(lg.x + lg.w / 2 - 850) <= 2, `glass shape hugs its own text, not the text beneath the lens (${JSON.stringify(lg)})`);

const shownInPanel =await page.evaluate((id) => { window.__pp.E.select([id]); window.__pp.E.useEditor.setState({ inspector: 'format' }); return true; }, sid);
void shownInPanel;
await page.screenshot({ path: `${out}/autofit-2.png` });
console.log(fails ? `${fails} check(s) failed` : 'all checks passed');
if (errs.length) console.log(errs.join('\n'));
await browser.close();
process.exit(fails ? 1 : 0);
