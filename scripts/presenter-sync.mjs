// Presenter view + audience window through a whole deck on the production build: after every click
// in the presenter view, the audience window must be on the same slide and build step, settled,
// with no errors in either window. Also: random fast clicks, then both must agree again; the
// audience window reloaded mid-show (projector cable wiggle, accidental F5) rejoins at the
// presenter's slide; ending the show closes the audience window.
// Usage: node scripts/presenter-sync.mjs <deck.pprez> [outdir] [baseURL=http://localhost:4173/]
import puppeteer from 'puppeteer-core';
import fs from 'fs';
const [deckFile, out = '.'] = process.argv.slice(2);
const base = process.argv[4] || 'http://localhost:4173/';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let fails = 0;
const check = (ok, msg) => { console.log((ok ? 'ok   ' : 'FAIL ') + msg); if (!ok) fails++; };
const browser = await puppeteer.launch({ executablePath: '/usr/bin/google-chrome', headless: 'new', args: ['--no-sandbox', '--disable-gpu', '--autoplay-policy=no-user-gesture-required'] });
const page = await browser.newPage();
await page.setViewport({ width: 1440, height: 860 });
const errs = [];
const hook = (p, tag) => { p.on('pageerror', (e) => errs.push(`[${tag}] ${e.message}`)); p.on('console', (m) => { if (m.type() === 'error' && !/net::ERR/.test(m.text())) errs.push(`[${tag} console] ${m.text()}`); }); };
hook(page, 'presenter');
await page.goto(base + '?qa', { waitUntil: 'networkidle0' });
await page.evaluate(async (b64) => {
  const bin = atob(b64); const u = new Uint8Array(bin.length); for (let i = 0; i < bin.length; i++) u[i] = bin.charCodeAt(i);
  const dt = new DataTransfer(); dt.items.add(new File([u], 'deck.pprez'));
  document.querySelector('.home').dispatchEvent(new DragEvent('drop', { dataTransfer: dt, bubbles: true, cancelable: true }));
}, fs.readFileSync(deckFile).toString('base64'));
await page.waitForFunction(() => location.pathname.includes('/edit/') && !!window.__pp, { timeout: 30000, polling: 100 });
await sleep(1000);
const popup = new Promise((res) => browser.once('targetcreated', async (t) => res(await t.page())));
await page.keyboard.down('Control'); await page.keyboard.down('Alt'); await page.keyboard.press('Enter'); await page.keyboard.up('Alt'); await page.keyboard.up('Control');
let aud = await popup;
hook(aud, 'audience');
await aud.setViewport({ width: 1280, height: 720 });
await aud.waitForFunction(() => !!window.__ppPlayer, { timeout: 30000, polling: 100 });
const both = async () => {
  const p = await page.evaluate(() => window.__ppPlayer ? { ...window.__ppPlayer, anims: document.getAnimations().filter((a) => a.playState === 'running' && a.effect?.getComputedTiming().iterations !== Infinity).length } : null);
  const a = await aud.evaluate(() => window.__ppPlayer ? { ...window.__ppPlayer, anims: document.getAnimations().filter((a) => a.playState === 'running' && a.effect?.getComputedTiming().iterations !== Infinity).length } : null).catch(() => null);
  return { p, a };
};
const settle = async (ms = 20000) => {
  const t0 = Date.now(); let q = 0, s;
  while (Date.now() - t0 < ms) {
    s = await both();
    const quiet = (x) => x && !x.busy && x.anims === 0;
    if (quiet(s.p) && quiet(s.a)) { if (++q >= 3) return { ...s, ok: true }; } else q = 0;
    await sleep(50);
  }
  return { ...s, ok: false };
};
let s = await settle();
const mismatches = [];
let clicks = 0;
while (!s.p?.ended && clicks < 400) {
  await page.keyboard.press('ArrowRight'); clicks++;
  s = await settle();
  if (!s.ok) mismatches.push(`click ${clicks}: didn't settle (presenter ${JSON.stringify(s.p)}, audience ${JSON.stringify(s.a)})`);
  else if (!s.p.ended && (s.p.index !== s.a.index || s.p.step !== s.a.step)) mismatches.push(`click ${clicks}: presenter slide ${s.p.index + 1} step ${s.p.step}, audience slide ${s.a.index + 1} step ${s.a.step}`);
  if (clicks === 40) {
    // audience window reloaded mid-show
    await aud.reload({ waitUntil: 'domcontentloaded' });
    await aud.waitForFunction(() => !!window.__ppPlayer, { timeout: 30000, polling: 100 });
    const r = await settle();
    check(r.ok && r.a.index === r.p.index, `audience window reloaded mid-show rejoins at the presenter's slide (presenter ${r.p.index + 1}, audience ${r.a?.index + 1})`);
  }
  if (clicks === 60) {
    // a burst of fast clicks, forwards and back
    for (let i = 0; i < 25; i++) { await page.keyboard.press(i % 5 === 4 ? 'ArrowLeft' : 'ArrowRight'); await sleep(30 + (i % 4) * 40); }
    const r = await settle();
    check(r.ok && r.p.index === r.a.index && r.p.step === r.a.step, `after 25 fast clicks both windows agree (presenter ${r.p.index + 1}/${r.p.step}, audience ${r.a.index + 1}/${r.a.step})`);
  }
}
check(mismatches.length === 0, `audience follows the presenter through the whole deck (${clicks} clicks)${mismatches.length ? '\n      ' + mismatches.slice(0, 8).join('\n      ') : ''}`);
await page.keyboard.press('Escape'); await sleep(1200);
const closed = aud.isClosed() || await aud.evaluate(() => /ended/i.test(document.body.innerText)).catch(() => true);
check(closed, 'ending the show closes (or ends) the audience window');
check(errs.length === 0, `no errors in either window${errs.length ? '\n      ' + [...new Set(errs)].slice(0, 6).join('\n      ') : ''}`);
console.log(fails ? `${fails} check(s) failed` : 'all checks passed');
await browser.close();
process.exit(fails ? 1 : 0);
