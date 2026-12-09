// Morph by Simple: text is never split into letters, unrelated things fade in place, the same objects move.
// Usage: node scripts/morph-simple.mjs [outdir] [baseURL]   (needs `npm run dev`; add ?qa to a production URL)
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

/** Morph `from` → `to` (one text box with the same id unless given) and look at it halfway. */
const run = async (mode, from, to, shot) => {
  await page.evaluate((mode, from, to) => {
    const { E } = window.__pp;
    const d = structuredClone(E.useEditor.getState().deck);
    const s1 = d.slides[0]; window.__t ??= structuredClone(s1.elements[0]);
    const box = (b) => ({ ...window.__t, id: 'box', x: 200, y: 200, w: 1500, h: 200, ...b, html: undefined, size: undefined, text: { ...window.__t.text, autofit: 'none', html: `<p>${b.html}</p>`, style: { ...window.__t.text.style, align: 'left', fontSize: b.size ?? 80 } } });
    s1.elements = [box(from)];
    const s2 = { ...structuredClone(s1), id: 's2', elements: [box(to)], transition: { ...s1.transition, type: 'morph', morphMode: mode, duration: 3000, easing: 'linear' } };
    d.slides = [s1, s2];
    E.useEditor.setState({ deck: d, slideId: s1.id, selection: [], editingId: null });
  }, mode, from, to);
  await sleep(300);
  await page.keyboard.down('Control'); await page.keyboard.press('Enter'); await page.keyboard.up('Control');
  await sleep(1500); await page.keyboard.press('ArrowRight'); await sleep(1500);
  const r = await page.evaluate(() => ({ toks: [...document.querySelectorAll('.mo-tok')].map((n) => n.textContent), whole: [...document.querySelectorAll('.mo-item .tb, .mo-layer .tb')].map((n) => n.textContent) }));
  if (shot) await page.screenshot({ path: `${out}/${shot}.png` });
  await sleep(2200);
  await page.keyboard.press('Escape'); await page.waitForSelector('.canvas-slide'); await sleep(500);
  return r;
};
let r = await run('objects', { html: 'Revenue in 2025' }, { html: 'Revenue in 2026', y: 600 });
check(r.toks.length > 0, 'Objects still keeps shared words', r);
r = await run('simple', { html: 'Revenue in 2025' }, { html: 'Revenue in 2026', y: 600 }, 'morph-simple-edit');
check(!r.toks.length && r.whole.length === 2, 'Simple: edited text changes as a whole', r);
r = await run('simple', { html: 'Our solar system' }, { html: 'Quarterly budget', y: 600 }, 'morph-simple-unrelated');
check(!r.toks.length && r.whole.length === 2, 'Simple: unrelated text fades as a whole', r);
r = await run('simple', { html: 'One short title' }, { html: 'One short title', y: 600, size: 140 }, 'morph-simple-scale');
check(r.toks.every((t) => /^(One|short|title)$/.test(t)), 'Simple: the same text at another size moves and grows as one', r);
r = await run('simple', { html: 'The quick brown fox jumps over' }, { html: 'The quick brown fox jumps over', w: 500, h: 600 });
check(!r.toks.length, 'Simple: text that wraps differently is not split', r);

await page.evaluate(() => { const { E } = window.__pp; E.useEditor.setState({ slideId: 's2', inspector: 'animate' }); }); await sleep(400);
const seg = await page.evaluate(() => { const b = [...document.querySelectorAll('.inspector .seg')].filter((x) => /^(Simple|Objects|Words|Letters)$/.test(x.textContent)); b[0]?.scrollIntoView({ block: 'center' }); return b.map((x) => [x.textContent, x.scrollWidth <= x.clientWidth + 1]); });
check(seg.length === 4 && seg.every((x) => x[1]), 'the four choices fit in the panel', seg);
await sleep(200); await page.screenshot({ path: `${out}/morph-simple-panel.png` });
check(!errs.length, 'no page errors', errs);
console.log(fails ? `${fails} failed` : 'all good');
await browser.close(); process.exit(fails ? 1 : 0);
