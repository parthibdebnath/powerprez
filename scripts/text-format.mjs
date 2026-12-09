// The Text panel always shows what the text really looks like, and changes exactly that: whole boxes,
// carets, selections, mixed sizes, several boxes, shrunk text, undo.
// Usage: node scripts/text-format.mjs [outdir] [baseURL]   (needs `npm run dev`; add ?qa to a production URL)
import puppeteer from 'puppeteer-core';
const out = process.argv[2] || '.';
const base = process.argv[3] || 'http://localhost:5173/';
const browser = await puppeteer.launch({ executablePath: '/usr/bin/google-chrome', headless: 'new', args: ['--no-sandbox', '--disable-gpu'] });
const page = await browser.newPage();
await page.setViewport({ width: 1440, height: 900 });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let fails = 0;
const check = (ok, msg, got) => { console.log((ok ? 'ok   ' : 'FAIL ') + msg + (ok ? '' : '  → ' + JSON.stringify(got))); if (!ok) fails++; };
const errs = [];
page.on('pageerror', (e) => errs.push(e.message));
await page.goto(base, { waitUntil: 'networkidle0' });
await page.waitForSelector('.theme-card');
await page.click('.theme-card');
await page.waitForFunction(() => !!window.__pp);
await sleep(400);

const setup = async (boxes) => {
  await page.evaluate(() => window.__pp.E.useEditor.setState({ editingId: null })); await sleep(100);
  await page.evaluate((boxes) => {
    const { E } = window.__pp;
    E.select([]);
    E.update((d) => {
      const s = d.slides.find((x) => x.id === E.useEditor.getState().slideId);
      const tpl = JSON.parse(JSON.stringify(window.__tpl ??= JSON.parse(JSON.stringify(s.elements[0]))));
      s.elements = boxes.map((b, i) => ({ ...tpl, id: b.id, placeholder: undefined, x: 200, y: 80 + i * 450, w: 1500, h: b.h ?? 300,
        text: { ...tpl.text, html: b.html, vAlign: 'top', autofit: b.autofit ?? 'resize', style: { ...tpl.text.style, fontSize: 80, fontWeight: 400, align: 'left', letterSpacing: 0, fontFamily: '@heading', color: '@text', ...b.style } } }));
    });
  }, boxes);
  await sleep(150);
};
const body = (id = 'a') => page.evaluate((id) => { const s = window.__pp.E.currentSlide(); return s.elements.find((e) => e.id === id).text; }, id);
const SIZE = '.inspector .numfield[style*="76px"] input';
const panel = () => page.evaluate((SIZE) => {
  const p = document.querySelectorAll('.inspector .popup .popup-label');
  return { size: document.querySelector(SIZE)?.value, font: p[0]?.textContent, weight: p[1]?.textContent, bold: document.querySelector('.inspector [title="Bold"]')?.getAttribute('aria-pressed'), underline: document.querySelector('.inspector [title="Underline"]')?.getAttribute('aria-pressed'), color: document.querySelector('.inspector .colorwell .cw-inner')?.style.getPropertyValue('--c') };
}, SIZE);
/** Screen box of a word on the canvas. */
const word = (w) => page.evaluate((w) => {
  for (const tb of document.querySelectorAll('.canvas-stage .tb')) {
    const t = document.createTreeWalker(tb, 4);
    while (t.nextNode()) { const i = t.currentNode.data.indexOf(w); if (i < 0) continue; const r = document.createRange(); r.setStart(t.currentNode, i); r.setEnd(t.currentNode, i + w.length); const q = r.getBoundingClientRect(); return { x: q.left, y: q.top + q.height / 2, w: q.width, cx: q.left + q.width / 2 }; }
  }
}, w);
/** Font size as drawn, in slide units. */
const seen = (w) => page.evaluate((w) => {
  for (const tb of document.querySelectorAll('.canvas-stage .tb')) {
    const t = document.createTreeWalker(tb, 4);
    while (t.nextNode()) if (t.currentNode.data.includes(w)) return Math.round(parseFloat(getComputedStyle(t.currentNode.parentElement).fontSize) * (Number(tb.style.zoom) || 1) * 10) / 10;
  }
}, w);
const textTab = async () => { await page.evaluate(() => [...document.querySelectorAll('.insp-tabs button')].find((b) => b.textContent === 'Text')?.click()); await sleep(120); };
const clickBox = async (w) => { const q = await word(w); await sleep(500); await page.mouse.click(q.cx, q.y); await sleep(150); await textTab(); };
const edit = async (w) => { const q = await word(w); await sleep(500); await page.mouse.click(q.cx, q.y); await page.mouse.click(q.cx, q.y); await sleep(350); };
// click, then shift-click (a drag that starts inside an old selection would move that text)
const selectWord = async (w) => { const q = await word(w); await page.mouse.click(q.x + 0.5, q.y); await page.keyboard.down('Shift'); await page.mouse.click(q.x + q.w - 0.5, q.y); await page.keyboard.up('Shift'); await sleep(150); };
const typeSize = async (v, end = 'Enter') => { await page.click(SIZE); await page.keyboard.type(String(v)); if (end) await page.keyboard.press(end); await sleep(150); };
const picked = () => page.evaluate(() => getSelection().toString());
const esc = async () => { await page.keyboard.press('Escape'); await sleep(150); };
const sz = (n, t) => `<span style="font-size: ${n}px">${t}</span>`;
let p, b;

// ---- selecting a box
await setup([{ id: 'a', html: `<p><span style="font-size: 36px; font-family: &quot;Georgia&quot;, serif; color: rgb(255, 0, 0); font-weight: 700">Small words</span></p>` }]);
await clickBox('Small'); p = await panel();
check(p.size === '36' && (await seen('Small')) === 36, 'box: shows the size of its text, not the base size', p);
check(/Georgia/.test(p.font) && p.weight === 'Bold' && p.bold === 'true' && /255/.test(p.color), 'box: shows its font, weight and colour', p);
await page.screenshot({ path: `${out}/text-format-box.png` });
await page.click(SIZE); await page.mouse.click(700, 860); await sleep(150);
check((await body()).html.includes('36px'), 'looking at the size field changes nothing', await body());

await setup([{ id: 'a', html: `<p>${sz(36, 'Small')} and big</p>` }]);
await clickBox('Small'); p = await panel();
check(p.size === '', 'box: mixed sizes show as mixed', p);
await page.click(SIZE); await page.keyboard.press('ArrowUp'); await sleep(150);
check((await seen('Small')) === 37 && (await seen('big')) === 81, 'mixed: stepping changes each size by one', [await seen('Small'), await seen('big')]);
await typeSize(50); b = await body();
check((await seen('Small')) === 50 && (await seen('big')) === 50 && b.style.fontSize === 50 && !/font-size/.test(b.html), 'box: typing a size sets all of it', b);
await page.click(SIZE); await page.keyboard.press('ArrowUp'); await page.keyboard.press('ArrowUp'); await sleep(100);
check((await panel()).size === '52', 'arrow keys update the field', await panel());
await page.mouse.click(700, 860); await sleep(150);
check((await body()).style.fontSize === 52, 'and leaving the field keeps the new size', (await body()).style.fontSize);

// ---- typed size, then straight to another box
await setup([{ id: 'a', html: '<p>First</p>' }, { id: 'b', html: `<p>${sz(30, 'Second')}</p>` }]);
await clickBox('First'); await typeSize(64, null);
{ const q = await word('Second'); await page.mouse.click(q.cx, q.y); await sleep(200); }
check((await seen('First')) === 64 && (await seen('Second')) === 30, 'a typed size goes to the box it was typed for', [await seen('First'), await seen('Second')]);
check((await panel()).size === '30', 'and the panel moves on to the next box', await panel());
await page.evaluate(() => window.__pp.E.select(['a', 'b'])); await sleep(150);
check((await panel()).size === '', 'two boxes of different sizes show as mixed', await panel());

// ---- editing: caret and selection
await setup([{ id: 'a', html: `<p>Heading</p><p>${sz(36, 'detail <b>bold</b> text')}</p>` }]);
await edit('detail'); p = await panel();
check(p.size === '36' && p.bold === 'false', 'caret: size of the text it is in', p);
{ const q = await word('Heading'); await page.mouse.click(q.cx, q.y); await sleep(150); }
check((await panel()).size === '80', 'caret: follows to other text', await panel());
await page.keyboard.down('Control'); await page.keyboard.press('a'); await page.keyboard.up('Control'); await sleep(150);
check((await panel()).size === '', 'all selected: mixed', await panel());
await selectWord('bold'); p = await panel();
check(p.size === '36' && p.bold === 'true' && (await picked()) === 'bold', 'selection: its own format', [p, await picked()]);
{ const q = await word('detail'); await page.mouse.click(q.cx, q.y); await sleep(150); }
await typeSize(44);
check((await seen('detail')) === 44 && (await seen('bold')) === 44 && (await seen('Heading')) === 80, 'caret: a new size changes that text only', await body());
await page.keyboard.type('XY'); await sleep(150);
check(/detXYail|deXYtail|detaXYil/.test((await body()).html), 'and typing goes on at the caret', (await body()).html);
await page.keyboard.down('Control'); await page.keyboard.press('z'); await sleep(150);
check(!/XY/.test((await body()).html) && (await seen('bold')) === 44, 'undo: the typing', (await body()).html);
await page.keyboard.press('z'); await sleep(150);
check((await seen('bold')) === 36 && (await page.$('.text-editor-host')), 'undo: then the size', (await body()).html);
await page.keyboard.press('y'); await page.keyboard.up('Control'); await sleep(150);
check((await seen('bold')) === 44, 'redo', (await body()).html);

// ---- a font change keeps sizes
await selectWord('detail');
await page.evaluate(() => { const b = document.querySelector('.inspector .popup'); b.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, cancelable: true })); }); await sleep(250);
await page.evaluate(() => { const i = [...document.querySelectorAll('.menu-item, .menu [role=menuitem], .menu button')].find((x) => /^Body —/.test(x.textContent.trim())); window.__hit = !!i; if (i) { const r = i.getBoundingClientRect(); window.__at = [r.left + 20, r.top + r.height / 2]; } });
if (await page.evaluate(() => window.__hit)) { const [x, y] = await page.evaluate(() => window.__at); await page.mouse.move(x, y); await page.mouse.down(); await page.mouse.up(); }
await sleep(250); b = await body();
check(/font-family/.test(b.html) && (await seen('detail')) === 44, 'changing the font keeps the size', b.html);
check((await picked()) === 'detail', 'and keeps the selection', await picked());

// ---- whole text selected → the box itself
await setup([{ id: 'a', html: '<ul><li>One</li><li>Two</li></ul>' }]);
await edit('One');
await page.keyboard.down('Control'); await page.keyboard.press('a'); await page.keyboard.up('Control'); await sleep(100);
await typeSize(40); b = await body();
check(b.style.fontSize === 40 && !/font-size/.test(b.html), 'all selected: sets the box, so bullets and empty lines match', b);
await page.click('.inspector [title="Underline"]'); await sleep(150);
check((await body()).style.underline && (await panel()).underline === 'true', 'all selected: underline', await body());
await selectWord('Two'); await page.click('.inspector [title="Underline"]'); await sleep(200); b = await body();
check((await panel()).underline === 'false', 'underline can be switched off for part of it', b);
await selectWord('One');
check((await panel()).underline === 'true', 'and stays on the rest', b);
await selectWord('Two'); await typeSize(60); b = await body();
check(/<li style="[^"]*font-size: 60px/.test(b.html) && (await seen('One')) === 40, 'a whole bullet takes the size with its marker', b.html);
// spacing slider while editing, then typing must not bring the old text back
await page.evaluate(() => window.__pp.C.setTextStyle({ letterSpacing: 10 })); await sleep(150);
await page.keyboard.press('End'); await page.keyboard.type('!'); await sleep(150); b = await body();
check(b.style.letterSpacing === 10 && /!/.test(b.html) && /60px/.test(b.html), 'box changes while editing are kept', b);
await page.evaluate(() => window.__pp.C.setList('none')); await sleep(150);
check(/<p style="[^"]*60px/.test((await body()).html) && !(await page.$('.text-editor-host li')), 'removing bullets while editing shows at once and keeps sizes', (await body()).html);
await esc();
check(/60px/.test((await body()).html) && !/<li/.test((await body()).html), 'and survives closing the editor', (await body()).html);

// ---- a line whose words are all smaller than the box's default isn't held open by it
await setup([{ id: 'a', html: '<p>Title</p><p>one two</p><p>next</p>' }]);
await edit('one'); await selectWord('one'); await typeSize(30); await selectWord(' two'); await typeSize(40);
{ const h = await page.evaluate(() => document.querySelectorAll('.text-editor-host p')[1].offsetHeight); check(h < 60 && (await seen('one')) === 30 && (await seen('two')) === 40 && (await seen('next')) === 80, `line height follows its text (${h})`, (await body()).html); }
await esc(); await clickBox('Title');
check((await panel()).size === '', 'and the box still shows as mixed', await panel());

// ---- Bigger / Smaller
await setup([{ id: 'a', html: `<p>${sz(36, 'small')} large</p>` }]);
await edit('small'); await selectWord('small');
await page.keyboard.down('Control'); await page.keyboard.down('Shift'); await page.keyboard.press('Period'); await page.keyboard.up('Shift'); await page.keyboard.up('Control'); await sleep(200);
check((await seen('small')) === 40 && (await seen('large')) === 80, 'Bigger changes only the selected text', (await body()).html);
await page.keyboard.down('Control'); await page.keyboard.down('Shift'); await page.keyboard.press('KeyE'); await page.keyboard.up('Shift'); await page.keyboard.up('Control'); await sleep(200);
check((await body()).style.align === 'center', 'alignment shortcut works while editing', await body());
await esc();

// ---- text that shrinks to fit
await setup([{ id: 'a', h: 220, autofit: 'shrink', html: '<p>Shrunk line one</p><p>line two</p><p>line three</p><p>line four</p>' }]);
await clickBox('Shrunk'); p = await panel(); let s = await seen('Shrunk');
check(s < 60 && Math.abs(Number(p.size) - s) < 0.3, `shrunk box: shows the size seen (${p.size})`, [p, s]);
await edit('Shrunk'); await sleep(200); p = await panel();
check(Math.abs((await seen('Shrunk')) - s) < 0.3 && Math.abs(Number(p.size) - s) < 0.3, 'shrunk box: looks the same while editing', [p, await seen('Shrunk'), s]);
await page.screenshot({ path: `${out}/text-format-shrink.png` });
await typeSize(24);
check((await seen('Shrunk')) === 24 && (await panel()).size === '24', 'shrunk box: a size that fits is used as is', [await seen('Shrunk'), await panel()]);
await esc();

// ---- random mix of selections and changes: panel always equals the drawing
await setup([{ id: 'a', html: `<p>alpha ${sz(50, 'beta')} gamma</p><p>delta ${sz(30, '<b>eps</b> zeta')}</p><p><br></p><ul><li>eta theta</li></ul>` }]);
await edit('alpha');
let seed = 7; const rnd = (n) => (seed = (seed * 16807) % 2147483647) % n;
const WORDS = ['alpha', 'beta', 'gamma', 'delta', 'eps', 'zeta', 'eta t', 'theta'];
let bad = null;
for (let i = 0; i < 40 && !bad; i++) {
  const w = WORDS[rnd(WORDS.length)], v = 20 + rnd(60);
  if (!(await word(w))) continue; // split over two runs
  await selectWord(w);
  const got = await panel();
  if (got.size !== String(await seen(w))) { bad = ['shown', i, w, got, await seen(w), await picked()]; break; }
  const others = await Promise.all(WORDS.filter((x) => x !== w).map(seen));
  await typeSize(v);
  const after = await Promise.all(WORDS.filter((x) => x !== w).map(seen));
  if ((await seen(w)) !== v || (w !== 'eta t' && w !== 'theta' && JSON.stringify(others) !== JSON.stringify(after))) bad = ['set', i, w, v, await seen(w), others, after, await picked(), (await body()).html];
}
check(!bad, '40 random selections and size changes', bad);

check(!errs.length, 'no page errors', errs);
console.log(fails ? `${fails} failed` : 'all good');
await browser.close();
process.exit(fails ? 1 : 0);
