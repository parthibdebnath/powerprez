// Answer fields with a slider, end to end. Inspector: turning one on, start / end / step, bad values.
// Show: dragging (also off-centre, past the ends, let go over other things), typing, Esc, stepping
// with ↑ ↓, the show never moving on by accident, turned / flipped / grouped / oval boxes, Morph,
// touch. Presenter view: the panel's slider and the slide's, with the audience window following.
// Usage: node scripts/slider.mjs [outdir] [baseURL=http://localhost:5173/]
import puppeteer from 'puppeteer-core';
import { mkdirSync } from 'node:fs';
const out = process.argv[2] || '/tmp/slider'; mkdirSync(out, { recursive: true });
const base = process.argv[3] || 'http://localhost:5173/';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let fails = 0;
const near0 = (a, b) => Math.hypot(a.x - b.x, a.y - b.y) <= 1;
const check = (ok, msg) => { console.log((ok ? 'ok   ' : 'FAIL ') + msg); if (!ok) fails++; };
const browser = await puppeteer.launch({ executablePath: '/usr/bin/google-chrome', headless: 'new', args: ['--no-sandbox', '--disable-gpu', '--window-size=1440,900'] });
const page = await browser.newPage();
await page.setViewport({ width: 1440, height: 860 });
const errs = [];
const hook = (p, tag) => { p.on('pageerror', (e) => errs.push(`[${tag}] ${e.message}`)); p.on('console', (m) => { if (m.type() === 'error' && !/net::ERR|favicon/.test(m.text())) errs.push(`[${tag} console] ${m.text()}`); }); };
hook(page, 'main');
await page.goto(base + '?qa', { waitUntil: 'networkidle0' });
await page.evaluate(() => localStorage.clear());
await page.click('.doc-card.tour');
await page.waitForFunction(() => !!window.__pp, { polling: 100, timeout: 30000 });
await sleep(800);

await page.evaluate(() => {
  const { E } = window.__pp;
  const style = (p = {}) => ({ fontFamily: '@body', fontSize: 60, fontWeight: 600, italic: false, underline: false, strike: false, color: '@text', align: 'center', lineHeight: 1.2, letterSpacing: 0, paragraphSpacing: 0, textTransform: 'none', ...p });
  const el = (type, id, html, x, y, w, h, p = {}, st = {}) => ({ id, type, name: '', x, y, w, h, rot: 0, opacity: 1, shadow: null, fill: { type: 'none' }, stroke: null, ...(type === 'shape' ? { shape: 'roundRect', adj: 0.12 } : {}), text: { html, style: style(st), vAlign: 'middle', padding: [8, 12, 8, 12], autofit: 'none' }, ...p });
  const tr = (type) => ({ type, duration: type === 'morph' ? 1000 : 400, direction: 'left', morphMode: 'objects', easing: 'smooth' });
  const inp = (varId, from, to, p = {}) => ({ input: { varId, kind: 'number', slider: { from, to }, ...p } });
  const slide = (id, elements, t = 'fade') => ({ id, elements, background: null, transition: tr(t), animations: [], notes: '' });
  const fill = { fill: { type: 'solid', color: '@accent1' } }, W = { color: '#ffffff', fontSize: 40 };
  E.update((d) => {
    d.variables = [{ id: 'g', name: 'guess', value: '250' }, { id: 'p', name: 'price', value: '400' }, ...['a', 'b', 'c', 'o', 'z', 'l'].map((x) => ({ id: x, name: 'v' + x, value: '50' }))];
    const s1 = slide('S1', [el('text', 'field', '<p>What does it cost?</p>', 360, 200, 1200, 240), el('text', 'echo', '<p>{{ guess ?? "…" }}</p>', 360, 700, 1200, 140)]);
    s1.elements[0].input = { varId: 'g', kind: 'number', format: '$#,##0' };
    const s2 = slide('S2', [
      el('shape', 'rot', '<p>Turned</p>', 120, 160, 560, 220, { ...fill, rot: 90, ...inp('a', 0, 100) }, W),
      el('shape', 'flip', '<p>Flipped</p>', 760, 80, 560, 220, { ...fill, flipH: true, flipV: true, ...inp('b', 100, 0) }, W),
      el('shape', 'oval', '<p>Oval</p>', 1380, 60, 460, 360, { ...fill, shape: 'ellipse', ...inp('o', 1, 10) }, W),
      { id: 'grp', type: 'group', name: '', x: 760, y: 420, w: 900, h: 220, rot: 0, opacity: 1, cw: 600, ch: 220, children: [el('shape', 'child', '<p>{{ vc ?? "nobody" }} of 1,000</p>', 0, 0, 600, 220, { ...fill, ...inp('c', 0, 1000, { slider: { from: 0, to: 1000, step: 300 } }) }, W)] },
      el('text', 'plain', '<p>type</p>', 120, 800, 500, 120, { input: { varId: 'z', kind: 'number' } }),
      el('shape', 'lens', '<p>Glass</p>', 900, 760, 700, 240, { glass: { magnify: 1, refraction: 0.4, frost: 4, tint: '#ffffff', tintAmount: 0.2 }, ...inp('l', 0, 1) }, { fontSize: 40 }),
    ]);
    d.slides.unshift(s1, s2);
  });
  E.useEditor.setState({ slideId: 'S1', selection: ['field'], inspector: 'format' });
});
await sleep(500);

// ---------- Inspector ----------
const row = (label) => page.evaluateHandle((l) => [...document.querySelectorAll('.insp-row')].find((r) => r.querySelector('.insp-label')?.textContent === l), label);
const clickText = (sel, t) => page.evaluate((s, x) => { const n = [...document.querySelectorAll(s)].find((e) => e.textContent.trim() === x); n?.click(); return !!n; }, sel, t);
const setRow = async (label, v) => { const i = await (await row(label)).$('input'); await i.click(); await i.evaluate((n) => n.select()); await page.keyboard.press('Backspace'); await page.keyboard.type(v); await page.keyboard.press('Enter'); await sleep(200); return i.evaluate((n) => n.value); };
const model = (id = 'field') => page.evaluate((id) => { const d = window.__pp.E.useEditor.getState().deck; const e = d.slides.flatMap((s) => s.elements).find((x) => x.id === id); return { h: e.h, input: e.input, guess: d.variables.find((v) => v.id === 'g').value }; }, id);
if (!(await page.evaluate(() => [...document.querySelectorAll('.seg')].some((s) => s.textContent === 'Slider')))) await clickText('.inspector button, .seg, .tab', 'Text');
await sleep(300);
check(await clickText('.seg', 'Slider'), 'the inspector offers Slider as a kind of answer');
await sleep(300);
let m = await model();
check(m.input.slider?.from === 0 && m.input.slider?.to === 500 && m.h > 240, `turning it on picks a range that fits the preview and makes the box taller (${JSON.stringify(m)})`);
check(await setRow('End', '$1,000') === '1000', 'End takes a number the way people write it');
check(await setRow('Start', '1000') === '0', 'a start equal to the end is refused');
check(await setRow('Start', 'abc') === '0', 'a start that isn’t a number is refused');
check(await setRow('Start', '100') === '100', 'Start');
check(await setRow('Step', '-2') === '', 'a negative step is refused');
check(await setRow('Step', '50') === '50', 'Step');
check(await setRow('Preview', '5') === '100', 'the preview stays within the range');
check(await setRow('Preview', '620') === '600', 'the preview goes to the nearest stop');
m = await model();
check(JSON.stringify(m.input.slider) === '{"from":100,"to":1000,"step":50}' && m.guess === '600', `saved (${JSON.stringify(m)})`);
await page.screenshot({ path: `${out}/1-editor.png` });

// ---------- Boxes that size themselves, and editing their text ----------
await page.evaluate(() => window.__pp.E.update((d) => {
  const s = d.slides[0], f = JSON.parse(JSON.stringify(s.elements[0]));
  for (const [id, autofit, y] of [['tall', 'resize', 560], ['tight', 'hug', 760]]) s.elements.push({ ...JSON.parse(JSON.stringify(f)), id, x: 200, y, w: 700, h: 100, input: null, text: { ...f.text, html: '<p>Hi</p>', autofit } });
}));
await sleep(400);
const box = (id) => page.evaluate((id) => { const e = window.__pp.E.useEditor.getState().deck.slides[0].elements.find((x) => x.id === id); return e && { w: e.w, h: e.h, html: e.text.html }; }, id);
const b0 = { tall: await box('tall'), tight: await box('tight') };
for (const id of ['tall', 'tight']) await page.evaluate((id) => window.__pp.E.update((d) => { d.slides[0].elements.find((x) => x.id === id).input = { varId: 'g', kind: 'number', slider: { from: 0, to: 100 } }; }), id);
await sleep(500);
const b1 = { tall: await box('tall'), tight: await box('tight') };
check(b1.tall.h > b0.tall.h + 60 && b1.tall.w === b0.tall.w, `a box that follows its text makes room by itself (${b0.tall.h} → ${b1.tall.h})`);
check(b1.tight.h > b0.tight.h + 60 && b1.tight.w > b0.tight.w + 150, `a tight box also gets wide enough to slide in (${b0.tight.w} → ${b1.tight.w})`);
await sleep(500);
check(JSON.stringify(await box('tight')) === JSON.stringify(b1.tight) && JSON.stringify(await box('tall')) === JSON.stringify(b1.tall), 'sizes settle');
for (const id of ['tall', 'tight']) {
  const tb = (sel) => page.evaluate((s) => { const n = document.querySelector(s); const g = document.createRange(); g.selectNodeContents(n); const r = g.getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height / 2 }; }, sel);
  const still = await tb(`.canvas-slide [data-el="${id}"] .tb`);
  await page.evaluate((id) => window.__pp.E.useEditor.setState({ selection: [id], editingId: id }), id); await sleep(300);
  const now = await tb('.text-editor-host .tb');
  check(near0(still, now), `${id}: text stays put when it's edited (${JSON.stringify([still, now])})`);
  check(await page.evaluate((id) => !!document.querySelector(`.canvas-slide [data-el="${id}"] .slider-knob`), id), `${id}: the slider still shows while its text is edited`);
  await page.keyboard.down('Control'); await page.keyboard.press('a'); await page.keyboard.up('Control'); await page.keyboard.press('Backspace'); await page.keyboard.press('Escape'); await sleep(400);
  check(!!(await box(id)), `${id}: emptied of text, a slider isn't thrown away`);
}
await page.evaluate(() => window.__pp.E.update((d) => { d.slides[0].elements = d.slides[0].elements.filter((e) => e.id !== 'tall' && e.id !== 'tight'); }));
await sleep(300);

// ---------- Show ----------
const play = async (slideId, presenter = false) => {
  await page.evaluate((id) => { document.activeElement?.blur(); window.__pp.E.useEditor.setState({ slideId: id, selection: [] }); }, slideId);
  await sleep(200);
  await page.keyboard.down('Control'); if (presenter) await page.keyboard.down('Alt'); await page.keyboard.press('Enter'); if (presenter) await page.keyboard.up('Alt'); await page.keyboard.up('Control');
  await page.waitForFunction(() => !!window.__ppPlayer && !!document.querySelector('.player'), { polling: 100, timeout: 15000 });
  await sleep(900);
};
const st = (p = page) => p.evaluate(() => ({ show: !!document.querySelector('.slideshow, .presenter'), index: window.__ppPlayer?.index, busy: window.__ppPlayer?.busy, typing: document.activeElement?.classList.contains('live-input') ? document.activeElement.value : null }));
const inLayer = (id, fn, p = page) => p.evaluate((id, fn) => {
  const layer = [...document.querySelectorAll('.player-layer:not(.player-prefetch)')].find((l) => l.querySelector(`[data-el="${id}"]`));
  return new Function('n', fn)(layer?.querySelector(`[data-el="${id}"]`));
}, id, fn);
const shown = (id, p) => inLayer(id, 'return n?.querySelector(".tb")?.innerText.trim()', p);
const mid = (sel) => `const r = n.querySelector('${sel}').getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height / 2 };`;
const knob = (id, p) => inLayer(id, mid('.slider-knob'), p);
const ends = async (id) => [await inLayer(id, mid('.live-slider > span:first-child')), await inLayer(id, mid('.live-slider > span:last-child'))];
/** Where a fraction of the slider is, on the knob's line. */
const at = async (id, f) => { const [a, b] = await ends(id), k = await knob(id); const dx = b.x - a.x, dy = b.y - a.y, L = dx * dx + dy * dy; const t = ((k.x - a.x) * dx + (k.y - a.y) * dy) / L; return { x: k.x + dx * (f - t), y: k.y + dy * (f - t) }; };
const dragTo = async (id, f, steps = 6) => { const k = await knob(id), q = await at(id, f); await page.mouse.move(k.x, k.y); await page.mouse.down(); await page.mouse.move(q.x, q.y, { steps }); await page.mouse.up(); await sleep(200); };
const near = (a, b, d = 2) => Math.hypot(a.x - b.x, a.y - b.y) <= d;
const settle = async (p = page) => { for (let i = 0; i < 100; i++) { if (!(await st(p)).busy) { await sleep(150); return; } await sleep(50); } };

await play('S1');
let s = await st();
check(s.index === 0 && await shown('field') === 'What does it cost?' && await shown('echo') === '…', 'starts with no answer: the question shows');
check(near(await knob('field'), await at('field', 0)), 'the knob starts at the start');
await page.screenshot({ path: `${out}/2-show-empty.png` });
{ // just pressing the knob answers with the start value
  const k = await knob('field'); await page.mouse.click(k.x + 5, k.y); await sleep(200);
  check(await shown('field') === '$100', `pressing the knob where it is: the start counts as an answer (${await shown('field')})`);
}
{
  const k = await knob('field'), q = await at('field', 0.5);
  await page.mouse.move(k.x, k.y); await page.mouse.down(); await page.mouse.move(q.x, q.y, { steps: 5 }); await sleep(150);
  check(await shown('field') === '$550' && await shown('echo') === '550', `everything follows while dragging (${await shown('field')} / ${await shown('echo')})`);
  await page.mouse.move(q.x + 2000, 60, { steps: 4 }); await sleep(100);
  check(await shown('field') === '$1,000', `dragged past the end: stops at the end (${await shown('field')})`);
  await page.mouse.move(q.x, 60); await page.mouse.up(); await sleep(300);
  s = await st();
  check(s.index === 0 && !s.busy && await shown('field') === '$550', `let go elsewhere on the slide: keeps the answer, the show doesn't move (${JSON.stringify(s)})`);
}
{ // Esc mid-drag
  const k = await knob('field'), q = await at('field', 0.9);
  await page.mouse.move(k.x, k.y); await page.mouse.down(); await page.mouse.move(q.x, q.y, { steps: 4 }); await page.keyboard.press('Escape'); await sleep(200);
  check((await st()).show && await shown('field') === '$550', `Esc while dragging puts it back and doesn't end the show (${await shown('field')})`);
  await page.mouse.move(k.x, k.y); await page.mouse.up(); await sleep(200);
  s = await st(); check(s.index === 0 && await shown('field') === '$550', 'letting go after that does nothing');
}
{ const q = await at('field', 0.25); await page.mouse.click(q.x, q.y); await sleep(200); check(await shown('field') === '$350' || await shown('field') === '$300', `clicking the track jumps there (${await shown('field')})`); }
for (const k of '777') await page.keyboard.press(k);
await sleep(150);
check((await st()).typing === '777', 'typing a number works too');
await page.keyboard.press('Enter'); await sleep(200);
check(await shown('field') === '$800' && await shown('echo') === '800', `…and goes to the nearest stop (${await shown('field')})`);
await page.keyboard.press('Tab'); await sleep(150); await page.keyboard.press('ArrowUp'); await page.keyboard.press('ArrowUp'); await page.keyboard.press('ArrowDown'); await sleep(100);
check((await st()).typing === '850', `↑ ↓ while typing move by one step (${(await st()).typing})`);
await page.keyboard.press('Escape'); await sleep(200);
check(await shown('field') === '$800', 'Esc undoes it');
{ // grab the slider while typing
  await page.keyboard.press('9'); await sleep(100); await dragTo('field', 0);
  s = await st(); check(await shown('field') === '$100' && s.typing === null, `dragging while typing: the slider wins (${await shown('field')}, ${JSON.stringify(s)})`);
}
await dragTo('field', 1);
await page.keyboard.press('ArrowRight'); await settle();
check((await st()).index === 1, '→ right after a drag moves the show on');

// other boxes
for (const [id, want] of [['rot', '75'], ['flip', '25'], ['oval', '8']]) { await dragTo(id, 0.75); check(await shown(id) === want, `${id}: dragged three quarters along (${await shown(id)}, want ${want})`); check(near(await knob(id), await at(id, id === 'oval' ? 7 / 9 : 0.75), 3), `${id}: the knob is under the pointer`); }
await dragTo('child', 0.95); check(await shown('child') === '1000 of 1,000', `grouped and stretched, text with a formula stays, uneven steps reach the end (${await shown('child')})`);
await dragTo('child', 0.31); check(await shown('child') === '300 of 1,000', `…and stop on the steps (${await shown('child')})`);
await dragTo('lens', 0.5); check(await shown('lens') === '0.5', `glass (${await shown('lens')})`);
check((await st()).index === 1, 'none of it moved the show on');
{ // typing in one field, then dragging another
  const r = await inLayer('plain', mid('.live-field')); await page.mouse.click(r.x, r.y); await sleep(100); await page.keyboard.type('12'); await dragTo('rot', 0.2); await sleep(100);
  check(await shown('plain') === '12' && await shown('rot') === '20', `dragging one keeps what was being typed in another (${await shown('plain')} / ${await shown('rot')})`);
  await page.mouse.click(547, 542); await settle();
  check((await st()).index === 2, 'the next ordinary click moves the show on');
  await page.keyboard.press('ArrowLeft'); await settle();
}
await page.screenshot({ path: `${out}/3-show-shapes.png` });
{ // touch
  const cdp = await page.createCDPSession(); const k = await knob('rot'), q = await at('rot', 0.6);
  const t = (type, p) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: p ? [{ x: p.x, y: p.y }] : [] });
  await t('touchStart', k); for (let i = 1; i <= 5; i++) await t('touchMove', { x: k.x + (q.x - k.x) * i / 5, y: k.y + (q.y - k.y) * i / 5 }); await t('touchEnd'); await sleep(500);
  check(await shown('rot') === '60' && (await st()).index === 1, `touch (${await shown('rot')})`);
}
await page.keyboard.press('Escape'); await sleep(800);
check(!(await st()).show, 'Esc (not dragging) ends the show');

// ---------- Morph ----------
await page.evaluate(() => window.__pp.E.update((d) => {
  const s = JSON.parse(JSON.stringify(d.slides[1])); s.id = 'S3'; s.transition = { ...s.transition, type: 'morph', duration: 1600 };
  const by = (id) => s.elements.find((e) => e.id === id);
  Object.assign(by('flip'), { x: 1200, y: 700, w: 640, flipH: false, flipV: false }); by('rot').rot = 0; by('oval').input = null; by('plain').input.slider = { from: 0, to: 50 }; by('plain').h = 220; Object.assign(by('lens'), { x: 200, y: 560 });
  d.slides.splice(2, 0, s);
}));
await play('S2'); await sleep(1500);
const before = await knob('flip');
await page.keyboard.press('ArrowRight'); await sleep(800);
await page.screenshot({ path: `${out}/4-morph-middle.png` });
const ks = await page.evaluate(() => [...document.querySelectorAll('.morph-stage')].filter((x) => getComputedStyle(x.closest('.player-layer') ?? x).visibility !== 'hidden').flatMap((x) => [...x.querySelectorAll('.mo-slider .slider-knob')].map((n) => { const r = n.getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height / 2 }; })));
const midText = await page.evaluate(() => [...document.querySelectorAll('.morph-stage')].filter((x) => getComputedStyle(x.closest('.player-layer') ?? x).visibility !== 'hidden').map((x) => x.innerText.replace(/\s+/g, ' ')).join(' | '));
await settle();
const after = await knob('flip');
check(/0\.5/.test(midText), `a glass shape keeps its text during a Morph (${midText})`);
check(ks.length >= 5 && ks.some((k) => k.x > Math.min(before.x, after.x) && k.x < Math.max(before.x, after.x) && k.y > before.y && k.y < after.y), `mid-Morph the sliders are drawn and on their way (${ks.length})`);
await page.screenshot({ path: `${out}/5-morph-end.png` });
await page.keyboard.press('Escape'); await sleep(800);

// ---------- Presenter view ----------
const popup = new Promise((res) => browser.once('targetcreated', async (t) => res(await t.page())));
await play('S1', true);
const aud = await popup; hook(aud, 'audience');
await aud.setViewport({ width: 1280, height: 720 });
await aud.waitForFunction(() => !!window.__ppPlayer, { timeout: 30000, polling: 100 });
await sleep(1200);
await dragTo('field', 0.5);
check(await shown('field', aud) === '$550', `dragged on the presenter's slide → the audience sees it (${await shown('field', aud)})`);
const a0 = await knob('field', aud);
const strip = await page.evaluate(() => { const r = document.querySelector('.pv-slider').getBoundingClientRect(); return { x: r.x, y: r.y + r.height / 2, w: r.width }; });
await page.mouse.move(strip.x + strip.w / 2, strip.y); await page.mouse.down(); await page.mouse.move(strip.x + strip.w + 80, strip.y, { steps: 5 }); await page.mouse.up(); await sleep(400);
check(await shown('field', aud) === '$1,000' && (await knob('field', aud)).x > a0.x + 50, `dragged in the Answers panel → the audience's knob moves (${await shown('field', aud)})`);
check(await page.evaluate(() => document.activeElement?.tagName) !== 'INPUT', 'the panel’s slider doesn’t take the keyboard');
await page.click('.pv-answers input'); await page.keyboard.down('Control'); await page.keyboard.press('a'); await page.keyboard.up('Control'); await page.keyboard.type('333'); await page.keyboard.press('Enter'); await sleep(300);
check(await shown('field', aud) === '$350', `typed in the panel → nearest stop (${await shown('field', aud)})`);
check((await st(aud)).index === 0 && (await st()).index === 0, 'both still on the slide');
await page.screenshot({ path: `${out}/6-presenter.png` });
check(await aud.evaluate(() => document.querySelectorAll('.live-slider').length) === 0, 'the audience window has nothing to drag');
await page.keyboard.press('ArrowRight'); await settle(page); await settle(aud);
check((await st(aud)).index === 1, '→ moves both on');
await aud.screenshot({ path: `${out}/7-audience.png` });
await page.keyboard.press('Escape'); await sleep(800);

// ---------- Slow computer: frames while dragging ----------
{
  await play('S1');
  const cdp = await page.createCDPSession(); await cdp.send('Emulation.setCPUThrottlingRate', { rate: 6 });
  await page.evaluate(() => { window.__f = []; let t = performance.now(); const go = (n) => { window.__f.push(n - t); t = n; window.__r = requestAnimationFrame(go); }; window.__r = requestAnimationFrame(go); });
  await dragTo('field', 1, 60); await dragTo('field', 0, 60);
  const f = await page.evaluate(() => { cancelAnimationFrame(window.__r); return window.__f.slice(2).sort((a, b) => a - b); });
  await cdp.send('Emulation.setCPUThrottlingRate', { rate: 1 });
  check(f[Math.floor(f.length * 0.5)] < 34, `6x slower CPU: median frame ${f[Math.floor(f.length * 0.5)].toFixed(0)} ms, 95% under ${f[Math.floor(f.length * 0.95)].toFixed(0)} ms`);
  await page.keyboard.press('Escape'); await sleep(800);
}
check(errs.length === 0, `no errors${errs.length ? ': ' + errs.slice(0, 5).join(' | ') : ''}`);

// ---------- Safe mode (the plain slideshow used when the player keeps failing) ----------
await play('S1');
await page.evaluate(() => { window.__ppFailAt = 'all'; }); await page.keyboard.press('ArrowRight');
await page.waitForSelector('.safe-show', { timeout: 20000 }); await page.keyboard.press('Home'); await sleep(500);
{
  const g = () => page.evaluate(() => { const n = document.querySelector('.safe-show [data-el="field"]'), c = (x) => { const r = x.getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height / 2 }; }; return n && { knob: c(n.querySelector('.slider-knob')), end: c(n.querySelector('.live-slider > span:last-child')), text: n.querySelector('.tb').innerText.trim() }; });
  const p = await g();
  await page.mouse.move(p.knob.x, p.knob.y); await page.mouse.down(); await page.mouse.move(p.end.x, p.knob.y, { steps: 4 }); await page.mouse.move(p.end.x, 40); await page.mouse.up(); await sleep(300);
  const q = await g();
  check(q?.text === '$1,000', `safe mode: dragging works and doesn't move the show on (${q?.text})`);
}
console.log(fails ? `${fails} check(s) failed` : 'all checks passed');
await browser.close();
process.exit(fails ? 1 : 0);
