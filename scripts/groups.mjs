// Group-editing UI flow. Usage: node scripts/groups.mjs <outdir>
import puppeteer from 'puppeteer-core';
const out = process.argv[2];
const browser = await puppeteer.launch({ executablePath: '/usr/bin/google-chrome', headless: 'new', args: ['--no-sandbox', '--disable-gpu'] });
const page = await browser.newPage();
await page.setViewport({ width: 1440, height: 900 });
const errs = [];
page.on('pageerror', (e) => errs.push(e.message));
page.on('console', (m) => { if (m.type() === 'error') errs.push(m.text()); });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const combo = async (mods, key) => { for (const m of mods) await page.keyboard.down(m); await page.keyboard.press(key); for (const m of [...mods].reverse()) await page.keyboard.up(m); };
const S = () => page.evaluate(() => { const s = window.__pp.E.useEditor.getState(); const sl = s.deck.slides.find((x) => x.id === s.slideId); return { path: s.groupPath, sel: s.selection, editing: s.editingId, els: sl.elements.map((e) => ({ id: e.id, type: e.type, x: e.x, y: e.y, w: e.w, h: e.h, rot: e.rot, kids: e.children?.map((k) => ({ id: k.id, x: k.x, y: k.y, html: k.text?.html })) })) }; });
const wb = (id) => page.evaluate((id) => { const s = window.__pp.E.useEditor.getState(); const sl = s.deck.slides.find((x) => x.id === s.slideId); return import('/src/model/groupGeom.ts').then((m) => m.worldBox(sl.elements, id)); }, id);
const res = {};

await page.goto('http://localhost:5173/', { waitUntil: 'networkidle0' });
await page.click('.theme-card'); await page.waitForSelector('.canvas-slide'); await page.waitForFunction(() => !!window.__pp); await sleep(400);
// clear slide, add two shapes
await page.evaluate(() => {
  const { C } = window.__pp;
  C.selectAll(); C.deleteSelection();
  C.insertShape('roundRect'); C.setWorldGeometry(window.__pp.E.useEditor.getState().selection, (b) => ({ ...b, x: 500, y: 300 }));
  C.insertShape('ellipse'); C.setWorldGeometry(window.__pp.E.useEditor.getState().selection, (b) => ({ ...b, x: 1050, y: 450 }));
});
await sleep(200);
await combo(['Control'], 'KeyA'); await combo(['Control'], 'KeyG'); await sleep(200);
let st = await S();
res.grouped = st.els.length === 1 && st.els[0].type === 'group';
const gid = st.els[0].id;
// rotate the group 30° via the inspector rotate field
await page.evaluate((gid) => window.__pp.C.setWorldGeometry([gid], (b) => ({ ...b, rot: 30 })), gid);
await sleep(200);
const kidA = st.els[0].kids[0].id, kidB = st.els[0].kids[1].id;
// double-click on child A's screen position
const scale = await page.evaluate(() => window.__pp.E.useEditor.getState().scale);
const slideRect = await page.$eval('.canvas-slide', (n) => { const r = n.getBoundingClientRect(); return { x: r.left, y: r.top }; });
const toScreen = (b) => ({ x: slideRect.x + (b.x + b.w / 2) * scale, y: slideRect.y + (b.y + b.h / 2) * scale });
const a0 = await wb(kidA), b0 = await wb(kidB);
const pA = toScreen(a0);
await page.mouse.click(pA.x, pA.y); await sleep(80); await page.mouse.click(pA.x, pA.y); await sleep(300);
st = await S();
res.entered = st.path[0] === gid && st.sel[0] === kidA;
await page.screenshot({ path: `${out}/g01-entered.png` });
// drag child A by (+60px, +40px) screen
await page.mouse.move(pA.x, pA.y); await page.mouse.down();
for (let i = 1; i <= 10; i++) await page.mouse.move(pA.x + i * 6, pA.y + i * 4);
await page.mouse.up(); await sleep(300);
const a1 = await wb(kidA), b1 = await wb(kidB);
res.dragDelta = { dx: +((a1.x - a0.x) * scale).toFixed(1), dy: +((a1.y - a0.y) * scale).toFixed(1) };
res.siblingStill = Math.abs(b1.x - b0.x) < 0.5 && Math.abs(b1.y - b0.y) < 0.5;
res.stillInGroup = (await S()).path[0] === gid;
await page.screenshot({ path: `${out}/g02-dragged.png` });
// double-click child B to edit its text, type
const pB = toScreen(b1);
await page.mouse.click(pB.x, pB.y); await sleep(80); await page.mouse.click(pB.x, pB.y); await sleep(250);
if (!(await S()).editing) { await page.mouse.click(pB.x, pB.y); await sleep(80); await page.mouse.click(pB.x, pB.y); await sleep(250); }
await page.keyboard.type('Inside!');
await page.screenshot({ path: `${out}/g03-text.png` });
await page.keyboard.press('Escape'); await sleep(150);
st = await S();
res.childText = st.els[0].kids?.find((k) => k.id === kidB)?.html;
// Esc again → exit group with group selected
await page.keyboard.press('Escape'); await sleep(150);
st = await S();
res.exited = st.path.length === 0 && st.sel[0] === gid;
// click outside then re-enter via Enter key
await page.keyboard.press('Enter'); await sleep(150);
res.enterKey = (await S()).path[0] === gid;
await page.mouse.click(slideRect.x + 20, slideRect.y + 20); await sleep(150);
res.clickOutsideExits = (await S()).path.length === 0;
// ungroup keeps positions
const aBefore = await wb(kidA);
await page.evaluate((gid) => window.__pp.E.select([gid]), gid);
await combo(['Control', 'Shift'], 'KeyG'); await sleep(200);
const aAfter = await wb(kidA);
res.ungroupStable = Math.abs(aAfter.x + aAfter.w / 2 - (aBefore.x + aBefore.w / 2)) < 0.5 && Math.abs(aAfter.y + aAfter.h / 2 - (aBefore.y + aBefore.h / 2)) < 0.5;
await page.screenshot({ path: `${out}/g04-ungrouped.png` });
console.log(JSON.stringify({ res, errs }, null, 1));
await browser.close();
