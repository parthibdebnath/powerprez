// The torture deck in Firefox: forward through every click (no errors, no hangs, every slide
// reached), and each finished slide compared with Chrome's (marathon.mjs phase A screenshots).
// Usage: node scripts/firefox-run.mjs <deck.pprez> <chromeShotsDir> [outdir] [baseURL=http://localhost:4173/]
import puppeteer from 'puppeteer-core';
import fs from 'fs';
const [deckFile, refDir, out = '.'] = process.argv.slice(2);
const base = process.argv[5] || 'http://localhost:4173/';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let fails = 0;
const check = (ok, msg) => { console.log((ok ? 'ok   ' : 'FAIL ') + msg); if (!ok) fails++; };
const browser = await puppeteer.launch({ browser: 'firefox', executablePath: '/usr/bin/firefox', headless: true, extraPrefsFirefox: { 'media.autoplay.default': 0, 'dom.screenwakelock.enabled': true } });
const page = await browser.newPage();
await page.setViewport({ width: 1366, height: 768 });
const errs = [];
page.on('pageerror', (e) => errs.push('[pageerror] ' + (e.message || e)));
page.on('console', (m) => { if (m.type() === 'error') errs.push('[console] ' + m.text()); });
await page.goto(base + '?qa', { waitUntil: 'load' });
await sleep(1500);
await page.evaluate(async (b64) => {
  const bin = atob(b64); const u = new Uint8Array(bin.length); for (let i = 0; i < bin.length; i++) u[i] = bin.charCodeAt(i);
  const dt = new DataTransfer(); dt.items.add(new File([u], 'deck.pprez'));
  document.querySelector('.home').dispatchEvent(new DragEvent('drop', { dataTransfer: dt, bubbles: true, cancelable: true }));
}, fs.readFileSync(deckFile).toString('base64'));
await page.waitForFunction(() => location.pathname.includes('/edit/') && !!window.__pp, { timeout: 30000, polling: 100 });
await sleep(1500);
const info = await page.evaluate(() => {
  const d = window.__pp.E.useEditor.getState().deck;
  const gifs = new Set(Object.values(d.assets).filter((a) => a.mime === 'image/gif').map((a) => a.id));
  const walk = (els, f) => els.some((e) => f(e) || (e.children && walk(e.children, f)));
  return d.slides.map((s) => ({ hidden: !!s.hidden, pass: !!s.passThrough, auto: s.advanceAfter != null, live: walk(s.elements, (e) => e.type === 'media' || (e.type === 'image' && gifs.has(e.assetId))) || s.animations.some((a) => a.loop || /glitch/.test(a.effect)) }));
});
await page.evaluate(() => { const { E } = window.__pp; const s = E.useEditor.getState(); E.useEditor.setState({ slideId: s.deck.slides[0].id, selection: [] }); });
await sleep(300);
await page.keyboard.down('Control'); await page.keyboard.down('Shift'); await page.keyboard.press('Enter'); await page.keyboard.up('Shift'); await page.keyboard.up('Control');
await page.waitForFunction(() => !!window.__ppPlayer && !!document.querySelector('.player-stage'), { timeout: 30000, polling: 100 });
const state = () => page.evaluate(() => ({ ...window.__ppPlayer, anims: document.getAnimations().filter((a) => a.playState === 'running' && a.effect?.getComputedTiming().iterations !== Infinity).length, crash: /went wrong/i.test(document.body.innerText) }));
const settle = async () => { const t0 = Date.now(); let q = 0, s; while (Date.now() - t0 < 20000) { s = await state(); if (s.crash) return { ...s, hang: false }; if (!s.busy && s.anims === 0) { if (++q >= 3) return { ...s, hang: false }; } else q = 0; await sleep(50); } return { ...s, hang: true }; };
const shots = new Map();
const issues = [];
let s = await settle(), clicks = 0;
const visits = new Set([s.index]);
while (!s.ended && clicks < 600) {
  if (s.step >= s.steps && !shots.has(s.index) && !info[s.index].live) {
    const r = await page.evaluate(() => { const q = document.querySelector('.player-stage').getBoundingClientRect(); return { x: q.left, y: q.top, width: q.width, height: q.height }; });
    shots.set(s.index, Buffer.from(await page.screenshot({ clip: r, encoding: 'binary' })));
  }
  await page.keyboard.press('ArrowRight'); clicks++;
  s = await settle();
  if (s.crash) { issues.push(`crash at slide ${s.index + 1}`); break; }
  if (s.hang) issues.push(`hang at slide ${s.index + 1} step ${s.step}/${s.steps}`);
  if (info[s.index]?.hidden && !s.ended) issues.push(`hidden slide ${s.index + 1} shown`);
  visits.add(s.index);
}
const missed = info.map((x, i) => i).filter((i) => !info[i].hidden && !info[i].pass && !info[i].auto && !visits.has(i));
check(issues.length === 0 && s.ended, `Firefox: ${clicks} clicks to the end${issues.length ? '\n      ' + issues.slice(0, 10).join('\n      ') : ''}`);
check(missed.length === 0, `Firefox: every visible slide reached${missed.length ? ' — missed ' + missed.map((i) => i + 1).join(', ') : ''}`);
check(errs.length === 0, `Firefox: no errors${errs.length ? '\n      ' + [...new Set(errs)].slice(0, 8).join('\n      ') : ''}`);
await browser.close();

// compare with Chrome (in Chrome)
const chrome = await puppeteer.launch({ executablePath: '/usr/bin/google-chrome', headless: 'new', args: ['--no-sandbox', '--disable-gpu'] });
const cmp = await chrome.newPage();
const bad = [];
let n = 0;
for (const [i, png] of shots) {
  const ref = `${refDir}/A-${String(i + 1).padStart(3, '0')}.png`;
  if (!fs.existsSync(ref)) continue;
  const c = await cmp.evaluate(async (a, b) => {
    const load = async (s) => { const i = new Image(); i.src = 'data:image/png;base64,' + s; await i.decode(); return i; };
    const [ia, ib] = [await load(a), await load(b)];
    const w = 480, h = Math.round(480 * ia.height / ia.width);
    const px = (img) => { const c = document.createElement('canvas'); c.width = w; c.height = h; const g = c.getContext('2d'); g.drawImage(img, 0, 0, w, h); return g.getImageData(0, 0, w, h).data; };
    const da = px(ia), db = px(ib); let sum = 0, big = 0;
    for (let k = 0; k < da.length; k += 4) { const d = Math.max(Math.abs(da[k] - db[k]), Math.abs(da[k + 1] - db[k + 1]), Math.abs(da[k + 2] - db[k + 2])); sum += d; if (d > 64) big++; }
    return { mean: sum / (w * h), big: big / (w * h) };
  }, fs.readFileSync(ref).toString('base64'), png.toString('base64'));
  n++;
  // different browsers anti-alias text differently: allow that, catch anything misplaced or missing
  if (!(c.mean < 6 && c.big < 0.02)) { bad.push(`${i + 1} (mean ${c.mean.toFixed(2)}, ${(c.big * 100).toFixed(2)}% px)`); fs.writeFileSync(`${out}/ff-${i + 1}.png`, png); }
}
check(bad.length === 0, `Firefox looks like Chrome on ${n} finished slides${bad.length ? ' — differ: ' + bad.join(', ') : ''}`);
await chrome.close();
console.log(fails ? `${fails} check(s) failed` : 'all checks passed');
process.exit(fails ? 1 : 0);
