// Audience answers and live values, end to end: a slide with an answer field and a slide that
// calculates with it (and a Morph after it). Single screen: typing straight away, Enter, Esc,
// a bad number, clicking away, the next slides updating, restarting keeps or clears answers.
// Presenter view: answers typed in the presenter window (on the slide or in the Answers panel)
// reach the audience window at once, also inside a Morph built ahead of time.
// Usage: node scripts/live-values.mjs [baseURL=http://localhost:5173/]   (dev server or `vite preview`)
import puppeteer from 'puppeteer-core';
const base = process.argv[2] || 'http://localhost:5173/';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let fails = 0;
const check = (ok, msg) => { console.log((ok ? 'ok   ' : 'FAIL ') + msg); if (!ok) fails++; };
const browser = await puppeteer.launch({ executablePath: '/usr/bin/google-chrome', headless: 'new', args: ['--no-sandbox', '--disable-gpu', '--window-size=1440,900'] });
const page = await browser.newPage();
await page.setViewport({ width: 1440, height: 860 });
const errs = [];
const hook = (p, tag) => { p.on('pageerror', (e) => errs.push(`[${tag}] ${e.message}`)); p.on('console', (m) => { if (m.type() === 'error' && !/net::ERR|favicon/.test(m.text())) errs.push(`[${tag} console] ${m.text()}`); }); };
hook(page, 'main');
await page.goto(base + (base.includes('?') ? '' : '?qa'), { waitUntil: 'networkidle0' });
await page.evaluate(() => localStorage.clear());
await page.click('.doc-card.tour');
await page.waitForFunction(() => !!window.__pp, { polling: 100, timeout: 30000 });
await sleep(800);

// Build the slides
await page.evaluate(() => {
  const { E } = window.__pp;
  const style = (p = {}) => ({ fontFamily: '@body', fontSize: 72, fontWeight: 600, italic: false, underline: false, strike: false, color: '#111111', align: 'center', lineHeight: 1.2, letterSpacing: 0, paragraphSpacing: 0, textTransform: 'none', ...p });
  const text = (id, html, y, p = {}) => ({ id, type: 'text', name: '', x: 360, y, w: 1200, h: 140, rot: 0, opacity: 1, shadow: null, fill: { type: 'none' }, stroke: null, text: { html, style: style(), vAlign: 'middle', padding: [8, 12, 8, 12], autofit: 'none' }, ...p });
  const tr = (type) => ({ type, duration: type === 'morph' ? 900 : 400, direction: 'left', morphMode: 'objects', easing: 'smooth' });
  E.update((d) => {
    d.variables = [{ id: 'g', name: 'guess', value: '50' }, { id: 'p', name: 'price', value: '80' }];
    const s1 = { id: 'S1', elements: [text('title', '<p>Guess the price</p>', 120), text('ans', '<p>Type a guess</p>', 420, { input: { varId: 'g', kind: 'number', format: '$#,##0' } }), text('echo', '<p>{{ guess ?? "…" }}</p>', 700)], background: null, transition: tr('fade'), animations: [], notes: '' };
    const s2 = { id: 'S2', elements: [text('res', '<p>{{ pctoff(guess, price) | 0.0% }}</p>', 300), text('msg', '<p>{{ if(guess &gt; price, "Too high", "Too low") }}</p>', 600)], background: null, transition: tr('fade'), animations: [], notes: '' };
    const s3 = { id: 'S3', elements: [text('res', '<p>{{ pctoff(guess, price) | 0.0% }}</p>', 100, { x: 200 }), text('msg', '<p>{{ if(guess &gt; price, "Too high", "Too low") }}</p>', 800, { x: 500 })], background: null, transition: tr('morph'), animations: [], notes: '' };
    d.slides.unshift(s1, s2, s3);
  });
  E.useEditor.setState({ slideId: 'S2', selection: [] });
});
await sleep(600);
const canvasText = (id) => page.evaluate((id) => document.querySelector(`.canvas-slide [data-el="${id}"] .tb`)?.innerText.trim(), id);
check(await canvasText('res') === '37.5%', `editor shows the formula worked out with the previews (${await canvasText('res')})`);
check(await canvasText('msg') === 'Too low', `editor: text that depends on a value (${await canvasText('msg')})`);
await page.evaluate(() => window.__pp.E.update((d) => { d.slides[1].elements[0].text.html = '<p>{{ pctof(guess, price) }}</p>'; }));
await sleep(300);
check(/no function/.test(await canvasText('res')), `editor: a mistake in a formula says what's wrong (${await canvasText('res')})`);
await page.evaluate(() => window.__pp.E.update((d) => { d.slides[1].elements[0].text.html = '<p>{{ pctoff(guess, price) | 0.0% }}</p>'; }));

const play = async (slideId, presenter = false) => {
  await page.evaluate((id) => window.__pp.E.useEditor.setState({ slideId: id, selection: [] }), slideId);
  await sleep(200);
  // Ctrl+Enter: play from this slide; Ctrl+Alt+Enter: presenter view
  await page.keyboard.down('Control'); if (presenter) await page.keyboard.down('Alt'); await page.keyboard.press('Enter'); if (presenter) await page.keyboard.up('Alt'); await page.keyboard.up('Control');
  await page.waitForFunction(() => !!window.__ppPlayer && !!document.querySelector('.player'), { polling: 100, timeout: 15000 });
  await sleep(900);
};
const st = (p = page) => p.evaluate(() => ({ show: !!document.querySelector('.slideshow, .presenter'), index: window.__ppPlayer?.index, busy: window.__ppPlayer?.busy, typing: document.activeElement?.classList.contains('live-input') ? document.activeElement.value : null }));
const shown = (id, p = page) => p.evaluate((id) => {
  const layer = [...document.querySelectorAll('.player-layer:not(.player-prefetch)')].find((l) => l.querySelector(`[data-el="${id}"]`));
  return layer?.querySelector(`[data-el="${id}"] .tb`)?.innerText.trim();
}, id);
const settle = async (p = page) => { for (let i = 0; i < 100; i++) { const s = await st(p); if (!s.busy) { await sleep(150); return; } await sleep(50); } };

// ---------- Single screen ----------
await play('S1');
let s = await st();
check(s.show && s.index === 0, `show starts on the answer slide (${JSON.stringify(s)})`);
check(await shown('echo') === '…', `nothing entered yet: a fallback shows (${await shown('echo')})`);
check(await shown('ans') === 'Type a guess', 'the answer field shows its prompt');
for (const k of '100') await page.keyboard.press(k);
await sleep(200);
s = await st();
check(s.typing === '100', `typing a number goes straight into the answer field (${JSON.stringify(s)})`);
check(await shown('echo') === '100', `text using it updates as you type (${await shown('echo')})`);
await page.keyboard.press('Enter'); await sleep(300);
s = await st();
check(s.index === 0 && s.typing === null, `Enter keeps the answer and doesn't move on (${JSON.stringify(s)})`);
check(await shown('ans') === '$100', `the field shows the answer in its format (${await shown('ans')})`);
await page.keyboard.press('ArrowRight'); await settle();
s = await st();
check(s.index === 1, `→ goes on to the next slide (${JSON.stringify(s)})`);
check(await shown('res') === '25.0%' && await shown('msg') === 'Too high', `the next slide works it out: ${await shown('res')} / ${await shown('msg')}`);
await page.keyboard.press('ArrowLeft'); await settle();
// bad number, then Esc
const fieldBox = async () => page.evaluate(() => { const l = [...document.querySelectorAll('.player-layer:not(.player-prefetch)')].pop(); const r = l.querySelector('[data-el="ans"]').getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height / 2 }; });
let fb = await fieldBox();
await page.mouse.click(fb.x, fb.y); await sleep(250);
s = await st();
check(s.typing === '100' && s.index === 0, `clicking the field edits it, without moving on (${JSON.stringify(s)})`);
await page.keyboard.down('Control'); await page.keyboard.press('a'); await page.keyboard.up('Control');
for (const k of 'abc') await page.keyboard.press(k);
await page.keyboard.press('Enter'); await sleep(300);
s = await st();
const bad = await page.evaluate(() => document.querySelector('.live-input')?.classList.contains('bad'));
check(s.typing === 'abc' && bad, `a number field won't take “abc”: it shakes and stays open (${JSON.stringify(s)})`);
await page.keyboard.press('Escape'); await sleep(400);
s = await st();
check(s.show && s.index === 0 && s.typing === null, `Esc while typing undoes it and doesn't end the show (${JSON.stringify(s)})`);
check(await shown('ans') === '$100', `…the answer is back to what it was (${await shown('ans')})`);
// click away keeps it, doesn't advance
fb = await fieldBox();
await page.mouse.click(fb.x, fb.y); await sleep(250);
await page.keyboard.down('Control'); await page.keyboard.press('a'); await page.keyboard.up('Control');
for (const k of '70') await page.keyboard.press(k);
await page.mouse.click(200, 200); await sleep(400);
s = await st();
check(s.index === 0 && s.typing === null && await shown('ans') === '$70', `clicking elsewhere keeps the answer and stays on the slide (${JSON.stringify(s)}, ${await shown('ans')})`);
await page.keyboard.press('ArrowRight'); await settle();
check(await shown('res') === '12.5%' && await shown('msg') === 'Too low', `new answer, new result: ${await shown('res')} / ${await shown('msg')}`);
await sleep(1200); // let the Morph build ahead
await page.keyboard.press('ArrowRight');
await sleep(450);
const mid = await page.evaluate(() => [...document.querySelectorAll('.morph-stage')].filter((m) => getComputedStyle(m.closest('.player-layer')).visibility !== 'hidden').map((m) => m.innerText.replace(/\s+/g, ' ').trim()).join(' | '));
check(/12\.5%/.test(mid) && !/—|pctoff/.test(mid), `the Morph shows the worked-out values mid-way (${mid})`);
await settle();
check(await shown('res') === '12.5%', `after the Morph (${await shown('res')})`);
await page.keyboard.press('Escape'); await sleep(800);
check(!(await st()).show, 'Esc (not typing) ends the show');
await play('S2');
await settle();
check(await shown('res') === '12.5%', `restarted further on: the answers are still there (${await shown('res')})`);
await page.keyboard.press('Escape'); await sleep(800);
await play('S1');
check(await shown('echo') === '…' && await shown('ans') === 'Type a guess', `started from the first slide: begins afresh (${await shown('echo')})`);
await page.keyboard.press('Escape'); await sleep(800);

// ---------- Presenter view ----------
const popup = new Promise((res) => browser.once('targetcreated', async (t) => res(await t.page())));
await play('S1', true);
const aud = await popup;
hook(aud, 'audience');
await aud.setViewport({ width: 1280, height: 720 });
await aud.waitForFunction(() => !!window.__ppPlayer, { timeout: 30000, polling: 100 });
await sleep(1200);
const hasPanel = await page.evaluate(() => !!document.querySelector('.pv-answers input'));
check(hasPanel, 'presenter view has an Answers panel');
await page.click('.pv-answers input');
for (const k of '120') await page.keyboard.press(k);
await sleep(400);
check(await shown('ans', aud) === '$120', `typed in the presenter's panel → the audience sees it at once (${await shown('ans', aud)})`);
check(await shown('echo', aud) === '120', `…and the text using it (${await shown('echo', aud)})`);
check((await st(page)).show, 'Enter / typing in the panel doesn\'t move the show');
await page.keyboard.press('Escape'); await sleep(200);
check((await st(page)).show, 'Esc in the panel doesn\'t end the show');
await page.mouse.click(5, 5);
// type on the slide in the presenter window
await page.keyboard.press('9'); await sleep(250);
s = await st(page);
check(s.typing === '9', `presenter window: typing a number goes into the slide's answer field (${JSON.stringify(s)})`);
await sleep(200);
check(await shown('echo', aud) === '9', `…the audience sees each key as it's typed (${await shown('echo', aud)})`);
await page.keyboard.press('Backspace'); for (const k of '120') await page.keyboard.press(k);
await page.keyboard.press('Enter'); await sleep(300);
check((await st(page)).index === 0 && (await st(aud)).index === 0, 'Enter keeps it and both stay on the slide');
await page.keyboard.press('ArrowRight'); await settle(page); await settle(aud);
check(await shown('res', aud) === '50.0%', `audience: next slide works it out (${await shown('res', aud)})`);
// change the answer from the panel while the Morph to the next slide is already built
await sleep(1500);
await page.click('.pv-answers input');
await page.keyboard.down('Control'); await page.keyboard.press('a'); await page.keyboard.up('Control');
for (const k of '88') await page.keyboard.press(k);
await page.mouse.click(5, 5);
await sleep(600);
check(await shown('res', aud) === '10.0%', `answer corrected on the next slide → audience updates (${await shown('res', aud)})`);
await sleep(1200);
await page.keyboard.press('ArrowRight');
await sleep(450);
const amid = await aud.evaluate(() => [...document.querySelectorAll('.morph-stage')].filter((m) => getComputedStyle(m.closest('.player-layer')).visibility !== 'hidden').map((m) => m.innerText.replace(/\s+/g, ' ').trim()).join(' | '));
check(/10\.0%/.test(amid) && !/50\.0%/.test(amid), `audience Morph uses the corrected answer (${amid})`);
await settle(aud);
check(await shown('res', aud) === '10.0%' && await shown('res', page) === '10.0%', `both agree after the Morph (${await shown('res', aud)} / ${await shown('res', page)})`);
// audience reload rejoins with the answers
await aud.reload({ waitUntil: 'domcontentloaded' });
await aud.waitForFunction(() => !!window.__ppPlayer, { timeout: 30000, polling: 100 });
await sleep(1500);
check(await shown('res', aud) === '10.0%', `audience window reloaded: answers come back (${await shown('res', aud)})`);
const audEdit = await aud.evaluate(() => document.querySelectorAll('.live-field').length);
check(audEdit === 0, 'the audience window has nothing to type into');
await page.keyboard.press('Escape'); await sleep(800);

check(errs.length === 0, `no errors${errs.length ? ': ' + errs.slice(0, 5).join(' | ') : ''}`);
console.log(fails ? `${fails} check(s) failed` : 'all checks passed');
await browser.close();
process.exit(fails ? 1 : 0);
