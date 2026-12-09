// Regression checks for editing and presenting bugs that lose or change work.
// Usage: node scripts/audit.mjs [outdir] [baseURL]   (needs `npm run dev`; add ?qa to a production URL)
import puppeteer from 'puppeteer-core';
const base = process.argv[3] || 'http://localhost:5173/';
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
const ev = (fn, ...a) => page.evaluate(fn, ...a);
await ev(() => {
  const { E } = window.__pp; const s = E.currentSlide();
  const t = JSON.parse(JSON.stringify(s.elements[0]));
  window.mk = (id, x, y, p = {}) => ({ ...t, id, name: id, placeholder: undefined, x, y, w: 300, h: 200, fill: { type: 'solid', color: '#3366cc' }, text: { ...t.text, autofit: 'none', html: `<p>${id}</p>`, style: { ...t.text.style, fontSize: 60 } }, ...p });
  window.slides = (list) => {
    const d = structuredClone(E.useEditor.getState().deck), tpl = structuredClone(d.slides[0]);
    d.slides = list.map((s, i) => ({ ...structuredClone(tpl), id: 's' + i, animations: [], advanceAfter: null, passThrough: undefined, transition: { ...tpl.transition, type: 'none' }, ...s }));
    E.useEditor.setState({ editingId: null, selection: [], groupPath: [], past: [], future: [], inspector: 'format' });
    E.useEditor.setState({ deck: d, slideId: 's0', slideSelection: ['s0'] });
  };
  window.deck = () => E.useEditor.getState().deck;
});
const at = (id, root = '.canvas-stage') => ev((id, root) => { const r = document.querySelector(`${root} [data-el="${id}"]`).getBoundingClientRect(); return [r.left + r.width / 2, r.top + r.height / 2]; }, id, root);
const edit = async (id) => { const p = await at(id); await sleep(500); await page.mouse.click(...p); await page.mouse.click(...p); await sleep(300); };
const all = async () => { await page.keyboard.down('Control'); await page.keyboard.press('a'); await page.keyboard.up('Control'); };
const html = (i, k = 0) => ev((i, k) => window.deck().slides[i].elements[k]?.text?.html, i, k);

// ---- editing text, then going to a duplicated slide
await ev(() => window.slides([{ elements: [window.mk('a', 200, 200)] }, { elements: [window.mk('a', 200, 200, { })] }]));
await ev(() => window.__pp.E.update((d) => { d.slides[1].elements[0].text.html = '<p>second</p>'; })); await sleep(200);
await edit('a'); await all(); await page.keyboard.type('changed'); await sleep(100);
await page.click('.nav-item[data-slide="s1"]'); await sleep(400);
check(/changed/.test(await html(0)) && /second/.test(await html(1)), 'text edited on one slide is not written to its duplicate', [await html(0), await html(1)]);

// ---- Undo from the toolbar while editing
await ev(() => window.slides([{ elements: [window.mk('a', 200, 200)] }])); await sleep(200);
await edit('a'); await all(); await page.keyboard.type('typed'); await sleep(200);
await ev(() => [...document.querySelectorAll('.tb-item')].find((b) => b.textContent.includes('Undo')).click()); await sleep(400);
check(/<p>a<\/p>/.test(await html(0)), 'Undo while editing really undoes', await html(0));

// ---- grouping
await ev(() => { window.slides([{ elements: [window.mk('a', 200, 200), window.mk('b', 300, 250), window.mk('c', 400, 300)] }]); window.__pp.E.select(['c', 'a', 'b']); window.__pp.C.group(); });
check((await ev(() => window.deck().slides[0].elements[0].children.map((c) => c.id).join())) === 'a,b,c', 'grouping keeps what is in front of what', await ev(() => window.deck().slides[0].elements[0].children.map((c) => c.id)));
await ev(() => { window.slides([{ elements: [] }]); const { E, C } = window.__pp; C.insertLine(); C.insertLine(); E.update((d) => { const [x, y] = d.slides[0].elements; Object.assign(x, { x: 200, y: 400, w: 300, h: 0 }); Object.assign(y, { x: 700, y: 400, w: 300, h: 0 }); }); E.select(E.currentSlide().elements.map((e) => e.id)); C.group(); });
await sleep(200);
const flat = await ev(() => { const g = window.deck().slides[0].elements[0]; const n = document.querySelector(`.canvas-stage [data-el="${g.id}"] > div`); return { tf: n.style.transform }; });
check(!/scale\([^)]*, ?0\)/.test(flat.tf), 'lines grouped in a row stay visible', flat);
await ev(() => { const { E, C } = window.__pp; const g = E.currentSlide().elements[0]; E.enterGroup(g.id); E.select([g.children[0].id]); C.nudge(0, 10); });
check(await ev(() => { const bad = []; JSON.stringify(window.deck().slides[0], (k, v) => { if (typeof v === 'number' && !Number.isFinite(v)) bad.push(k); return v; }); return !bad.length; }), 'and can be moved inside the group', await ev(() => window.deck().slides[0].elements[0]));

// ---- quick drag: the last bit of movement counts
await ev(() => window.slides([{ elements: [window.mk('a', 200, 200)] }])); await sleep(600);
{
  const p = await at('a');
  const before = await ev(() => window.deck().slides[0].elements[0].x);
  await ev(([x, y]) => { const t = document.elementFromPoint(x, y), o = (dx) => ({ bubbles: true, clientX: x + dx, clientY: y, pointerId: 1, button: 0, isPrimary: true, ctrlKey: false }); const sc = document.querySelector('.canvas-scroll'); sc.setPointerCapture = () => {}; t.dispatchEvent(new PointerEvent('pointerdown', o(0))); sc.dispatchEvent(new PointerEvent('pointermove', o(150))); sc.dispatchEvent(new PointerEvent('pointerup', o(150))); }, p);
  await sleep(200);
  const after = await ev(() => window.deck().slides[0].elements[0].x);
  check(after - before > 100, 'a very quick drag still moves the object', [before, after]);
}

// ---- copies
await ev(() => { window.slides([{ elements: [window.mk('a', 200, 200, { interactions: [{ id: 'i1', trigger: 'hover', effect: 'grow', targetId: null, duration: 200 }] })] }]); window.__pp.E.select(['a']); window.__pp.C.duplicateSelection(500); });
await sleep(200);
await page.keyboard.down('Control'); await page.keyboard.press('Enter'); await page.keyboard.up('Control'); await sleep(1400);
{
  const id2 = await ev(() => window.deck().slides[0].elements[1].id);
  const tf = (id) => ev((id) => getComputedStyle(document.querySelector(`.player [data-el="${id}"]`)).transform, id);
  await page.mouse.move(...await at('a', '.player')); await sleep(350); await page.mouse.move(...await at(id2, '.player')); await sleep(60);
  await sleep(400);
  const t = [await tf('a'), await tf(id2)];
  check(/1\.1/.test(t[1]) && !/1\.1/.test(t[0]), 'a duplicated object reacts to the pointer itself, not its original', t);
  await page.mouse.move(5, 5); await page.keyboard.press('Escape'); await page.waitForSelector('.canvas-slide'); await sleep(400);
}

// ---- slides
await ev(() => { window.slides([0, 1, 2, 3, 4].map(() => ({ elements: [] }))); window.__pp.E.setSlide('s3'); window.__pp.C.deleteSlides(['s0']); });
check((await ev(() => window.__pp.E.useEditor.getState().slideId)) === 's3', 'deleting another slide stays on this one', await ev(() => window.__pp.E.useEditor.getState().slideId));
await ev(() => { const g = { ...window.mk('g', 0, 0), type: 'group', cw: 300, ch: 200, children: [window.mk('k', 0, 0)] }; delete g.text; window.slides([{ elements: [g], animations: [{ id: 'n', elementId: 'k', kind: 'entrance', effect: 'fade', trigger: 'click', delay: 0, duration: 500, direction: 'up' }] }]); window.__pp.C.applyLayout('title'); });
check((await ev(() => window.deck().slides[0].animations.length)) === 1, 'changing the layout keeps builds inside groups', null);

// ---- find & replace: Replace changes one match, the chosen one
await ev(() => window.slides([{ elements: [window.mk('a', 200, 200, {}), window.mk('b', 600, 200)] }]));
await ev(() => window.__pp.E.update((d) => { d.slides[0].elements[0].text.html = '<p>cat <b>cat</b></p><p>cat</p>'; d.slides[0].elements[1].text.html = '<p>ca<b>t</b> cost</p>'; }));
await page.keyboard.down('Control'); await page.keyboard.press('f'); await page.keyboard.up('Control'); await page.waitForSelector('.find');
await page.type('.find input[placeholder="Find"]', 'cat'); await page.type('.find input[placeholder="Replace with"]', '$&dog');
const btn = (t) => ev((t) => [...document.querySelectorAll('.find button')].find((b) => b.textContent === t).click(), t);
await ev(() => document.querySelectorAll('.find-hit')[1].click()); await sleep(100); await btn('Replace'); await sleep(150);
check((await html(0)) === '<p>cat <b>$&amp;dog</b></p><p>cat</p>', 'Replace changes only the chosen match', await html(0));
await btn('Replace All'); await sleep(150);
check(!/cat/.test((await html(0)) + (await html(0, 1)).replace(/<[^>]+>/g, '')), 'Replace All also finds words with mixed formatting', [await html(0), await html(0, 1)]);
await ev(() => [...document.querySelectorAll('.sheet-foot button')].find((b) => b.textContent === 'Done').click()); await sleep(300);

// ---- presenting
await ev(() => window.slides([{ elements: [window.mk('a', 200, 200)], advanceAfter: 1500 }, { elements: [window.mk('b', 200, 200)] }])); await sleep(200);
await page.keyboard.down('Control'); await page.keyboard.press('Enter'); await page.keyboard.up('Control'); await sleep(900);
await page.keyboard.press('b'); await sleep(2200);
let st = await ev(() => ({ i: window.__ppPlayer.index, s: window.__ppPlayer.screen }));
check(st.s === 'black' && st.i === 0, 'a blacked-out screen stays black on slides that advance by themselves', st);
await page.keyboard.press('b'); await sleep(300); await page.keyboard.press('g'); await sleep(400);
await page.keyboard.press('Escape'); await sleep(500);
check((await page.$('.slideshow')) && !(await page.$('.slide-grid-overlay')), 'Esc closes the slide overview, not the show', null);
if (await page.$('.slideshow')) await page.keyboard.press('Escape');
await page.waitForSelector('.canvas-slide'); await sleep(400);
await ev(() => window.slides([{ elements: [window.mk('a', 200, 200)] }, { elements: [window.mk('b', 200, 200)], animations: [{ id: 'x', elementId: 'b', kind: 'exit', effect: 'fade', trigger: 'click', delay: 0, duration: 3000, direction: 'up' }] }])); await sleep(300);
await page.keyboard.down('Control'); await page.keyboard.press('Enter'); await page.keyboard.up('Control'); await sleep(1400);
await page.keyboard.press('ArrowRight'); await sleep(700); await page.keyboard.press('ArrowRight'); await sleep(600); await page.keyboard.press('Home'); await sleep(3300); await page.keyboard.press('ArrowRight'); await sleep(500);
const op = await ev(() => { const n = document.querySelector('.player .player-layer:not(.player-prefetch) [data-el="b"]'); return n && getComputedStyle(n).opacity + getComputedStyle(n).visibility; });
check(op === '1visible', 'leaving a slide halfway through a build leaves nothing behind', op);
await page.keyboard.press('Escape'); await page.waitForSelector('.canvas-slide'); await sleep(400);

// ---- leaving with the browser's Back button right after a change
await ev(() => window.slides([{ elements: [window.mk('a', 200, 200)] }])); await sleep(1500);
await ev(() => { window.__pp.E.update((d) => { d.title = 'Last second'; }); history.back(); }); await sleep(1200);
check(await ev(() => document.body.innerText.includes('Last second')), 'Back right after a change still saves it', null);

check(!errs.length, 'no page errors', errs);
console.log(fails ? `${fails} failed` : 'all good');
await browser.close(); process.exit(fails ? 1 : 0);
