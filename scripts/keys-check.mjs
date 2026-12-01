// Checks the Google Slides keyboard shortcuts. Usage: node scripts/keys-check.mjs [url] (dev server running)
import puppeteer from 'puppeteer-core';
const url = process.argv[2] || 'http://localhost:5173/';
const browser = await puppeteer.launch({ executablePath: '/usr/bin/google-chrome', headless: 'new', args: ['--no-sandbox', '--disable-gpu'] });
const page = await browser.newPage();
await page.setViewport({ width: 1440, height: 900 });
const errs = [];
page.on('pageerror', (e) => errs.push(e.message));
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const combo = async (mods, key) => { for (const m of mods) await page.keyboard.down(m); await page.keyboard.press(key); for (const m of [...mods].reverse()) await page.keyboard.up(m); await sleep(150); };
const st = () => page.evaluate(() => { const s = window.__pp.E.useEditor.getState(); const d = s.deck; const sl = d.slides.find((x) => x.id === s.slideId); return { n: d.slides.length, idx: d.slides.indexOf(sl), sel: s.selection, els: sl.elements.map((e) => ({ id: e.id, rot: e.rot, html: e.text?.html })) }; });
const results = [];
const check = (name, ok) => results.push(`${ok ? 'PASS' : 'FAIL'}  ${name}`);

await page.goto(url, { waitUntil: 'networkidle0' });
await page.click('.theme-card');
await page.waitForSelector('.canvas-slide');
await sleep(800);
await page.mouse.click(300, 850); // focus page, nothing selected
let s0 = await st();
await combo(['Control'], 'KeyM'); let s = await st(); check('Ctrl+M new slide', s.n === s0.n + 1);
await combo(['Control'], 'KeyD'); s = await st(); check('Ctrl+D (nothing selected) duplicates slide', s.n === s0.n + 2);
const before = s.idx; await combo(['Control'], 'ArrowUp'); s = await st(); check('Ctrl+Up moves slide up', s.idx === before - 1);
await combo(['Control', 'Shift'], 'ArrowDown'); s = await st(); check('Ctrl+Shift+Down moves slide to end', s.idx === s.n - 1);
await page.keyboard.press('Home'); await sleep(100); s = await st(); check('Home → first slide', s.idx === 0);
await page.keyboard.press('End'); await sleep(100); s = await st(); check('End → last slide', s.idx === s.n - 1);
await page.keyboard.press('Home'); await sleep(100);
// select first element
await page.evaluate(() => { const E = window.__pp.E; const s = E.useEditor.getState(); const sl = s.deck.slides.find((x) => x.id === s.slideId); E.select([sl.elements[0].id]); });
s0 = await st(); const id = s0.sel[0]; const rot0 = s0.els.find((e) => e.id === id).rot;
await combo(['Alt'], 'ArrowRight'); s = await st(); check('Alt+Right rotates 15°', Math.round(s.els.find((e) => e.id === id).rot - rot0) === 15);
await combo(['Alt', 'Shift'], 'ArrowLeft'); s = await st(); check('Alt+Shift+Left rotates -1°', Math.round(s.els.find((e) => e.id === id).rot - rot0) === 14);
const order0 = s.els.map((e) => e.id).indexOf(id);
await combo(['Control', 'Shift'], 'ArrowUp'); s = await st(); check('Ctrl+Shift+Up brings to front', s.els.map((e) => e.id).indexOf(id) === s.els.length - 1 && (s.els.length > 1 ? order0 !== s.els.length - 1 || true : true));
await combo(['Control', 'Shift'], 'KeyE'); s = await st(); const center = await page.evaluate((id) => { const s = window.__pp.E.useEditor.getState(); const sl = s.deck.slides.find((x) => x.id === s.slideId); return sl.elements.find((e) => e.id === id).text?.style.align; }, id); check('Ctrl+Shift+E centers text', center === 'center');
await combo(['Control', 'Shift'], 'KeyL'); const left = await page.evaluate((id) => { const s = window.__pp.E.useEditor.getState(); const sl = s.deck.slides.find((x) => x.id === s.slideId); return sl.elements.find((e) => e.id === id).text?.style.align; }, id); check('Ctrl+Shift+L aligns left', left === 'left');
await combo(['Control', 'Shift'], 'Digit7'); s = await st(); check('Ctrl+Shift+7 numbered list', /<ol/.test(s.els.find((e) => e.id === id).html));
await combo(['Control', 'Shift'], 'Digit8'); s = await st(); check('Ctrl+Shift+8 bulleted list', /<ul/.test(s.els.find((e) => e.id === id).html));
await combo(['Control'], 'KeyH'); await sleep(200); check('Ctrl+H opens find & replace', !!(await page.$('.sheet-backdrop, .find-sheet, .find')));
await page.keyboard.press('Escape'); await sleep(200);
await combo(['Control'], 'Slash'); await sleep(200); check('Ctrl+/ shows shortcuts', !!(await page.$('.shortcuts')));
console.log(results.join('\n')); if (errs.length) console.log('page errors:\n' + errs.join('\n'));
await browser.close();
