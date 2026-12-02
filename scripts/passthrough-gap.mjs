// In-between slides hand off without a pause: A → (click) → B in-between → C. Records every frame
// of the slideshow and reports the longest stretch where nothing moves between B's transition
// ending and C's starting.  Usage: node scripts/passthrough-gap.mjs [throttle] [baseURL]  (needs `npm run dev`,
// or the production build: npm run build && npx vite preview --port 4173, baseURL http://localhost:4173/)
import puppeteer from 'puppeteer-core';
const throttle = Number(process.argv[2] || 4);
const base = process.argv[3] || 'http://localhost:5173/';
const browser = await puppeteer.launch({ executablePath: '/usr/bin/google-chrome', headless: 'new', args: ['--no-sandbox', '--disable-gpu'] });
const page = await browser.newPage();
await page.setViewport({ width: 1280, height: 720 });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let fails = 0;
const check = (ok, msg) => { console.log((ok ? 'ok   ' : 'FAIL ') + msg); if (!ok) fails++; };
const errs = [];
page.on('pageerror', (e) => errs.push(e.message));
await page.goto(base, { waitUntil: 'networkidle0' });
await page.click('.doc-card.tour:not(.interactive)');
await page.waitForSelector('.canvas-slide');
// (the production build exposes the test hook only with ?qa)
await sleep(800);
const docUrl = new URL(page.url());
await page.goto(`${docUrl.origin}${docUrl.pathname}?qa`, { waitUntil: 'networkidle0' });
await page.waitForFunction(() => !!window.__pp, { timeout: 15000 });
await sleep(600);
const cdp = await page.createCDPSession();

// Cases: [B's transition, C's transition, B has a build, chain of two in-betweens]
const CASES = [
  ['fade', 'morph', false, false], ['fade', 'fade', false, false], ['morph', 'morph', false, false],
  ['push', 'morph', true, false], ['morph', 'morph', false, true], ['fade', 'morph', false, 'heavy'], ['morph', 'morph', false, 'heavy'],
];
for (const [tb, tc, build, chain] of CASES.filter((c, i) => !process.env.ONLY || process.env.ONLY.split(',').includes(String(i)))) {
  await page.evaluate((tb, tc, build, chain) => {
    const { E } = window.__pp;
    const rid = () => Math.random().toString(36).slice(2, 12);
    const st = E.useEditor.getState();
    const src = st.deck.slides.find((s) => s.elements.some((e) => e.type === 'shape' && !e.rot && e.w > 100 && e.w < 900));
    const shp = src.elements.find((e) => e.type === 'shape' && !e.rot && e.w > 100 && e.w < 900);
    const mk = (x, y, w, color, tr, extra = {}) => ({ ...JSON.parse(JSON.stringify(src)), id: rid(), animations: [], advanceAfter: null, passThrough: undefined,
      transition: { ...src.transition, type: tr, duration: 1000, morphMode: 'objects', easing: 'smooth' },
      elements: [{ ...JSON.parse(JSON.stringify(shp)), id: 'box', x, y, w, h: w * 0.6, fill: { type: 'solid', color } }, { ...JSON.parse(JSON.stringify(shp)), id: 'box2', x: 1500 - x, y: 700, w: 200, h: 120, fill: { type: 'solid', color: '#888' } }], ...extra });
    const A = mk(100, 100, 400, '#ff3b30', 'none');
    const B = mk(700, 300, 500, '#34c759', tb, { passThrough: true, advanceAfter: 0 });
    if (build) B.animations = [{ id: rid(), elementId: 'box2', kind: 'emphasis', effect: 'pulse', trigger: 'with', delay: 0, duration: 600, direction: 'left' }];
    const B2 = mk(300, 500, 300, '#ffd60a', tb, { passThrough: true, advanceAfter: 0 });
    const C = mk(1200, 600, 600, '#0a84ff', tc);
    if (chain === 'heavy') {
      // Real content: the three busiest tour slides, the middle one an in-between, Morph-linked.
      const all = window.__ppTour || (window.__ppTour = JSON.parse(JSON.stringify(st.deck.slides)));
      const busy = [...all].sort((a, b) => b.elements.length - a.elements.length).slice(0, 3).map((x) => JSON.parse(JSON.stringify(x)));
      busy.forEach((x) => { x.animations = []; x.advanceAfter = null; x.passThrough = undefined; });
      busy[1].passThrough = true; busy[1].advanceAfter = 0;
      busy[1].transition = { ...busy[1].transition, type: tb, duration: 1000, morphMode: 'objects' };
      busy[2].transition = { ...busy[2].transition, type: tc, duration: 1000, morphMode: 'objects' };
      E.update((d) => { d.slides = busy; });
      E.useEditor.setState({ slideId: busy[0].id });
      return;
    }
    E.update((d) => { d.slides = chain ? [A, B, B2, C] : [A, B, C]; });
    E.useEditor.setState({ slideId: A.id });
  }, tb, tc, build, chain);
  await sleep(500);
  await page.keyboard.down('Control'); await page.keyboard.press('Enter'); await page.keyboard.up('Control');
  await sleep(1500);
  await cdp.send('Emulation.setCPUThrottlingRate', { rate: throttle });
  // Per frame: is anything moving? (a running WAAPI animation or a running Morph stage)
  const rec = page.evaluate(() => new Promise((res) => {
    const fr = []; const t0 = performance.now(); let prev = '';
    const f = (t) => {
      // What's on screen: every visible layer's / Morph item's / object's transform and opacity.
      const sig = [...document.querySelectorAll('.player .player-layer:not(.player-prefetch), .player .player-layer:not(.player-prefetch) .mo-item, .player .player-layer:not(.player-prefetch) [data-el]')]
        .filter((n) => getComputedStyle(n.closest('.player-layer')).visibility !== 'hidden')
        .map((n) => { const c = getComputedStyle(n); const r = n.getBoundingClientRect(); return `${c.transform}|${c.opacity}|${c.clipPath}|${Math.round(r.left * 10)},${Math.round(r.top * 10)},${Math.round(r.width * 10)}`; }).join(';') +
        [...document.querySelectorAll('.player .morph-stage *')].filter((n) => getComputedStyle(n.closest('.player-layer')).visibility !== 'hidden').map((n) => n.getAttribute('style')).join(';');
      const info = window.__gapDebug ? [...document.querySelectorAll('.player .player-layer')].map((l) => (l.classList.contains('player-prefetch') ? 'p' : l.querySelector('.morph-stage') ? (l.style.visibility === 'visible' ? 'M' : 'm') : 'L') + (l.getAnimations().length ? '*' : '')).join('') : '';
      fr.push([t - t0, sig !== prev, info]); prev = sig;
      if (t - t0 < 4500 * 1) requestAnimationFrame(f); else res(fr);
    };
    requestAnimationFrame(f);
  }));
  if (process.env.DBG) await page.evaluate(() => { window.__gapDebug = 1; });
  await sleep(50);
  await page.mouse.click(1240, 690);
  if (process.env.SHOTS) for (let i = 0; i < 16; i++) { await sleep(200); await page.screenshot({ path: `${process.env.SHOTS}/pt-${tb}-${tc}-${i}.png` }); }
  const fr = await rec;
  await cdp.send('Emulation.setCPUThrottlingRate', { rate: 1 });
  // Find gaps: still stretches after the first motion and before the last motion.
  const first = fr.findIndex((x) => x[1]); let last = fr.length - 1; while (last > 0 && !fr[last][1]) last--;
  let gap = 0, cur = null, lastMovingT = null;
  // (from 300ms in: the first frames after the click are the click being handled, not a hand-off)
  for (let i = first; i <= last; i++) {
    if (fr[i][0] < fr[first][0] + 300) { lastMovingT = fr[i][0]; continue; }
    if (fr[i][1]) { if (lastMovingT != null) gap = Math.max(gap, fr[i][0] - lastMovingT); lastMovingT = fr[i][0]; }
  }
  void cur;
  if (process.env.DBG) { for (let i = first; i <= last; i++) if (i > Number(process.env.DBG_FROM || 40) && i < Number(process.env.DBG_TO || 90)) console.log(i, fr[i][0].toFixed(0), fr[i][1] ? 'move' : 'STILL', fr[i][2]); }
  if (process.env.TL) { let line = ''; for (let i = first; i <= last; i++) line += fr[i][1] ? '#' : '.'; console.log(line); }
  const ft = fr.slice(first, last + 1).map((x, i, a) => (i ? x[0] - a[i - 1][0] : 0)).slice(1).sort((a, b) => a - b);
  const label = `${tb} in-between${build ? ' with a build' : ''}${chain === 'heavy' ? ' (busy tour slides)' : chain ? ' ×2' : ''} → ${tc}`;
  const end = await page.evaluate(() => document.querySelector('.player [data-el="box"]')?.getBoundingClientRect().left);
  check(gap <= 34, `${label}: longest pause at the hand-off ${gap.toFixed(0)}ms (frame med ${ft[ft.length >> 1].toFixed(0)}ms, at ${throttle}x CPU); ends with box at x=${Math.round(end)}`);
  await page.keyboard.press('Escape'); await sleep(300);
  while (await page.$('.player')) { await page.keyboard.press('Escape'); await sleep(300); }
}
console.log(fails ? `${fails} check(s) failed` : 'all checks passed');
if (errs.length) console.log(errs.join('\n'));
await browser.close();
process.exit(fails ? 1 : 0);
