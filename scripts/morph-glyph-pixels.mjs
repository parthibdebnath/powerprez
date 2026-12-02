// Morph glyph pixels: for every theme, "example" → "example - introduction" (characters), the
// dash's floating copy must cover the same pixel rows as the real text (no hop at the handover).
// Checks mid-transition (AT ms, default 3800 of 4000) or, with AT=4600, the settled end frame.
// Usage: AT=3800 node scripts/morph-glyph-pixels.mjs   (needs `npm run dev`; A=/B=/MODE= to vary)
import puppeteer from 'puppeteer-core';
const [A, B] = [process.env.A || 'example', process.env.B || 'example - introduction'];
const browser = await puppeteer.launch({ executablePath: '/usr/bin/google-chrome', headless: 'new', args: ['--no-sandbox', '--disable-gpu'] });
const page = await browser.newPage();
// Freeze animation frames once the morph has painted its settled end frame, so it can be inspected.
await page.evaluateOnNewDocument(() => {
  const raf = window.requestAnimationFrame.bind(window);
  window.__held = [];
  window.__release = () => { const h = window.__held; window.__held = []; h.forEach((f) => raf(f)); window.__hold = false; };
  window.requestAnimationFrame = (f) => {
    if (window.__hold && performance.now() > window.__holdAfter && document.querySelector('.mo-tok[data-settled]')) { window.__held.push(f); return 0; }
    return raf(f);
  };
});
await page.setViewport({ width: 1280, height: 720 });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const inkRows = async (clip) => {
  const b64 = await page.screenshot({ clip, encoding: 'base64' });
  return page.evaluate(async (b64) => {
    const img = new Image(); img.src = 'data:image/png;base64,' + b64; await img.decode();
    const c = document.createElement('canvas'); c.width = img.width; c.height = img.height;
    const g = c.getContext('2d'); g.drawImage(img, 0, 0);
    const d = g.getImageData(0, 0, c.width, c.height).data;
    // background = corner pixel; ink = rows differing strongly from it
    const bg = [d[0], d[1], d[2]];
    let top = -1, bot = -1;
    for (let y = 0; y < c.height; y++) for (let x = 0; x < c.width; x++) {
      const i = (y * c.width + x) * 4;
      if (Math.abs(d[i] - bg[0]) + Math.abs(d[i + 1] - bg[1]) + Math.abs(d[i + 2] - bg[2]) > 200) { if (top < 0) top = y; bot = y; }
    }
    return [top, bot];
  }, b64);
};
let bad = 0;
const nThemes = await (async () => { await page.goto('http://localhost:5173/', { waitUntil: 'networkidle0' }); return page.$$eval('.theme-card', (x) => x.length); })();
for (let ti = 0; ti < (process.env.N ? Number(process.env.N) : nThemes); ti++) {
  await page.goto('http://localhost:5173/', { waitUntil: 'networkidle0' });
  const name = await page.$$eval('.theme-card span', (x, i) => x[i].textContent, ti);
  await (await page.$$('.theme-card'))[ti].click();
  await page.waitForFunction(() => !!window.__pp);
  await sleep(300);
  await page.evaluate((A, B, MODE) => {
    const { E } = window.__pp;
    E.update((d) => {
      const s1 = d.slides[0];
      s1.elements = s1.elements.filter((e) => e.placeholder !== 'subtitle');
      const t = s1.elements.find((e) => e.placeholder === 'title');
      t.text.html = t.text.html.replace(/>[^<>]*</, `>${A}<`);
      const s2 = JSON.parse(JSON.stringify(s1)); s2.id += 'b'; s2.elements.forEach((e) => { e.id += 'b'; });
      s2.elements.find((e) => e.placeholder === 'title').text.html = t.text.html.replace(`>${A}<`, `>${B}<`);
      s2.transition = { ...s2.transition, type: 'morph', duration: 4000, morphMode: MODE, easing: 'linear' };
      d.slides.push(s2);
    });
  }, A, B, process.env.MODE || 'characters');
  await sleep(300);
  await page.keyboard.down('Control'); await page.keyboard.down('Shift'); await page.keyboard.press('Enter'); await page.keyboard.up('Shift'); await page.keyboard.up('Control');
  await sleep(1200);
  await page.evaluate(() => { window.__hold = true; window.__holdAfter = performance.now() + 3000; });
  await page.keyboard.press('ArrowRight');
  await sleep(Number(process.env.AT || 3800));
  if (process.env.PROBE) console.log("PROBE", name, JSON.stringify(await page.evaluate(() => {
    const probe = () => { const p = document.createElement('span'); p.style.cssText = 'display:inline-block;width:0;height:0;vertical-align:baseline'; return p; };
    const n = [...document.querySelectorAll('.mo-tok')].find((x) => x.textContent === '-');
    const p1 = probe(); n.appendChild(p1); const cloneBase = p1.getBoundingClientRect().top; const cloneTop = n.getBoundingClientRect().top; p1.remove();
    const tb = [...document.querySelectorAll('.player .tb')].find((x) => x.textContent.includes('-'));
    if (!tb) return 'no real tb';
    const w = document.createTreeWalker(tb, NodeFilter.SHOW_TEXT); let t; while ((t = w.nextNode())) if (t.textContent.includes('-')) break;
    const i = t.textContent.indexOf('-'); const rg = document.createRange(); rg.setStart(t, i); rg.setEnd(t, i + 1);
    const rr = rg.getClientRects()[0];
    const p2 = probe(); rg.collapse(true); rg.insertNode(p2); const realBase = p2.getBoundingClientRect().top; p2.remove();
    return { cloneTop, cloneBase, realTop: rr.top, realBase, cloneAsc: cloneBase - cloneTop, realAsc: realBase - rr.top, h: rr.height, lh: getComputedStyle(n).lineHeight };
  })));
  const r = await page.evaluate(() => { const n = [...document.querySelectorAll('.mo-tok')].find((x) => x.textContent === '-'); if (!n) return null; const b = n.getBoundingClientRect(); return { x: b.left, y: b.top, width: b.width, height: b.height, ff: getComputedStyle(n).fontFamily.slice(0, 30), tt: getComputedStyle(n).textTransform }; });
  if (!r) { console.log(name, 'no dash clone'); continue; }
  const clip = { x: Math.floor(r.x) + 2, y: Math.floor(r.y), width: Math.max(4, Math.floor(r.width) - 4), height: Math.ceil(r.height) };
  const before = await inkRows(clip);
  await page.evaluate(() => window.__release());
  await sleep(1500);
  const after = await inkRows(clip);
  console.log(name.padEnd(12), r.ff.padEnd(32), r.tt, 'clone', before, 'real', after, before[0] === after[0] && before[1] === after[1] ? '' : '  <-- MISMATCH');
  if (before[0] !== after[0] || before[1] !== after[1]) bad++;
}
console.log(bad ? `${bad} theme(s) mismatched` : 'all themes match');
await browser.close();
process.exit(bad ? 1 : 0);
