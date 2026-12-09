// Spotlight: however the pointer moves between spotlighted objects, everything returns to its own
// opacity once it leaves.  Usage: node scripts/spotlight.mjs [outdir] [baseURL]   (needs `npm run dev`; add ?qa to a production URL)
import puppeteer from 'puppeteer-core';
const [out = '.', base = 'http://localhost:5173/'] = process.argv.slice(2);
const browser = await puppeteer.launch({ executablePath: '/usr/bin/google-chrome', headless: 'new', args: ['--no-sandbox', '--disable-gpu'] });
const page = await browser.newPage();
await page.setViewport({ width: 1280, height: 720 });
const errs = []; page.on('pageerror', (e) => errs.push(e.message));
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let fails = 0;
const check = (ok, msg, got) => { console.log((ok ? 'ok   ' : 'FAIL ') + msg + (ok ? '' : '  → ' + JSON.stringify(got))); if (!ok) fails++; };
await page.goto(base, { waitUntil: 'networkidle0' });
await page.waitForSelector('.theme-card'); await page.click('.theme-card');
await page.waitForFunction(() => !!window.__pp); await sleep(500);
// a b c: spotlight on hover, touching each other; d: half transparent; e: click spotlight; tip: revealed by a; f: fades in on a click
await page.evaluate(() => {
  const { E } = window.__pp;
  const d = structuredClone(E.useEditor.getState().deck), s = d.slides[0], t = structuredClone(s.elements[0]);
  const box = (id, x, y, p = {}) => ({ ...t, id, name: id, placeholder: undefined, x, y, w: 300, h: 250, opacity: 1, fill: { type: 'solid', color: '#3366cc' }, text: { ...t.text, autofit: 'none', html: `<p>${id}</p>` }, ...p });
  const spot = (id, trigger = 'hover', amount = 0.2) => ({ id: 'i' + id, trigger, effect: 'spotlight', targetId: null, duration: 400, amount });
  s.elements = [
    box('a', 100, 100, { interactions: [{ id: 'ir', trigger: 'hover', effect: 'reveal', targetId: 'tip', duration: 260 }, spot('a')] }),
    box('b', 400, 100, { interactions: [spot('b')] }), box('c', 700, 100, { interactions: [spot('c', 'hover', 0.4)] }),
    box('d', 1100, 100, { opacity: 0.5 }), box('e', 1500, 100, { interactions: [spot('e', 'click')] }), box('tip', 100, 500), box('f', 700, 500),
  ];
  s.animations = [{ id: 'an', elementId: 'f', kind: 'entrance', effect: 'fade', trigger: 'click', delay: 0, duration: 800, direction: 'up' }];
  d.slides = [s];
  E.useEditor.setState({ deck: d, slideId: s.id, selection: [] });
});
await sleep(300);
await page.keyboard.down('Control'); await page.keyboard.press('Enter'); await page.keyboard.up('Control'); await sleep(1500);
const op = () => page.evaluate(() => Object.fromEntries([...document.querySelectorAll('.player .slide > [data-el]')].map((n) => { const c = getComputedStyle(n); return [n.dataset.el, c.visibility === 'hidden' ? 'hidden' : Math.round(parseFloat(c.opacity) * 100) / 100]; })));
const left = () => page.evaluate(() => [...document.querySelectorAll('.player .slide > [data-el]')].reduce((n, x) => n + x.getAnimations().filter((a) => a.effect.getKeyframes().some((k) => 'opacity' in k || 'transform' in k)).length, 0));
const at = (id) => page.evaluate((id) => { const r = document.querySelector(`.player .slide > [data-el="${id}"]`).getBoundingClientRect(); return [r.left + r.width / 2, r.top + r.height / 2]; }, id);
const P = {}; for (const id of ['a', 'b', 'c', 'd', 'e']) P[id] = await at(id);
const go = (id) => page.mouse.move(...P[id]), off = () => page.mouse.move(640, 690);
const same = (x, y) => JSON.stringify(x) === JSON.stringify(y);
const rest = { a: 1, b: 1, c: 1, d: 0.5, e: 1, tip: 'hidden', f: 'hidden' };
let o = await op(); check(same(o, rest), 'at rest', o);
await go('a'); await sleep(700); o = await op();
check(same(o, { a: 1, b: 0.2, c: 0.2, d: 0.1, e: 0.2, tip: 1, f: 'hidden' }), 'hover: others fade, the tooltip stays lit', o);
await page.screenshot({ path: `${out}/spotlight-on.png` });
await go('b'); await sleep(700); o = await op();
check(same(o, { a: 0.2, b: 1, c: 0.2, d: 0.1, e: 0.2, tip: 'hidden', f: 'hidden' }), 'straight on to the next one', o);
await off(); await sleep(700); o = await op(); check(same(o, rest) && !(await left()), 'leaving puts everything back, nothing left running', [o, await left()]);
let bad = null, seed = 3; const rnd = (n) => (seed = (seed * 16807) % 2147483647) % n;
for (let i = 0; i < 25 && !bad; i++) {
  for (let k = 2 + rnd(6); k--;) { await (rnd(4) ? go('abcd'[rnd(4)]) : off()); await sleep(rnd(220)); }
  await off(); await sleep(650); o = await op();
  if (!same(o, rest) || (await left())) bad = [i, o, await left()];
}
check(!bad, '25 random fast passes all return to normal', bad);
await page.mouse.click(...P.e); await sleep(600); await go('a'); await sleep(150); await go('c'); await sleep(100); await off(); await sleep(700); o = await op();
check(same(o, { a: 0.2, b: 0.2, c: 0.2, d: 0.1, e: 1, tip: 'hidden', f: 'hidden' }), 'a clicked spotlight stays on through hovering others', o);
await page.mouse.click(...P.e); await off(); await sleep(700); o = await op(); check(same(o, rest), 'and a second click ends it', o);
await page.keyboard.press('ArrowRight'); await sleep(300); await go('a'); await sleep(250); await go('b'); await sleep(900); await off(); await sleep(700); o = await op();
check(same(o, { ...rest, f: 1 }), 'an object building in meanwhile ends fully visible', o);
check(!errs.length, 'no page errors', errs);
console.log(fails ? `${fails} failed` : 'all good');
await browser.close(); process.exit(fails ? 1 : 0);
