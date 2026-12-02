// Liquid glass stays live while presenting: (1) builds under the lens play inside it too,
// (2) a lens on a Move path reveals what it passes over, (3) a Morph under the lens morphs inside it.
// Screenshots mid-way and frame times at CPU throttle.  Usage: node scripts/glass-live.mjs [outdir] [throttle]
import puppeteer from 'puppeteer-core';
const out = process.argv[2] || '.';
const throttle = Number(process.argv[3] || 6);
const base = process.argv[4] || 'http://localhost:5173/';
const browser = await puppeteer.launch({ executablePath: '/usr/bin/google-chrome', headless: 'new', args: ['--no-sandbox', '--disable-gpu'] });
const page = await browser.newPage();
await page.setViewport({ width: 1280, height: 720 });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let fails = 0;
const check = (ok, msg) => { console.log((ok ? 'ok   ' : 'FAIL ') + msg); if (!ok) fails++; };
const logs = [];
page.on('pageerror', (e) => logs.push('[pageerror] ' + e.message));
page.on('console', (m) => { if (m.type() === 'error') logs.push('[error] ' + m.text()); });
const stats = (ft) => { const s = [...ft].sort((a, b) => a - b); return `med ${s[s.length >> 1].toFixed(1)}ms p95 ${s[Math.floor(s.length * 0.95)].toFixed(1)}ms, ${ft.filter((x) => x > 50).length} frames >50ms`; };
const frames = (ms) => page.evaluate((ms) => new Promise((res) => { const ft = []; let last = performance.now(); const t0 = last; const f = (t) => { ft.push(t - last); last = t; if (t - t0 < ms) requestAnimationFrame(f); else res(ft); }; requestAnimationFrame(f); }), ms);

await page.goto(base, { waitUntil: 'networkidle0' });
await page.click('.theme-card:nth-child(2)'); // Basic Black
await page.waitForFunction(() => !!window.__pp);
await sleep(500);
const ids = await page.evaluate(() => {
  const { E } = window.__pp;
  const rid = () => Math.random().toString(36).slice(2, 12);
  const d0 = E.useEditor.getState().deck;
  const s0 = d0.slides[0];
  const title = s0.elements.find((e) => e.placeholder === 'title');
  const mkShape = (p) => ({ id: rid(), type: 'shape', name: 'S', shape: 'roundRect', adj: 0.2, x: 0, y: 0, w: 200, h: 200, rot: 0, opacity: 1, fill: { type: 'solid', color: '@accent1' }, stroke: null, text: null, ...p });
  const lens = mkShape({ name: 'Lens', shape: 'ellipse', adj: 0, x: 760, y: 340, w: 400, h: 400, fill: { type: 'none' }, glass: { magnify: 2, refraction: 0.4, frost: 0, tint: '#ffffff', tintAmount: 0.04, rim: 0.75, depth: 0.35 }, shadow: { x: 0, y: 14, blur: 36, color: 'rgba(0,0,0,0.35)' } });
  const sq = mkShape({ x: 860, y: 440, w: 200, h: 200, fill: { type: 'solid', color: '#ff9500' } });
  const stripes = [0, 1, 2, 3, 4, 5].map((i) => mkShape({ x: 200 + i * 260, y: 820, w: 120, h: 120, shape: 'ellipse', fill: { type: 'solid', color: ['#ff3b30', '#34c759', '#0a84ff', '#ffd60a', '#bf5af2', '#64d2ff'][i] } }));
  const t = { ...JSON.parse(JSON.stringify(title)), id: rid(), x: 700, y: 360, w: 520, h: 160 };
  t.text.html = '<p>Look closer</p>';
  E.update((d) => {
    // Slide 1: builds under the lens (title flies in, square swims in place on a loop)
    const s1 = d.slides[0];
    s1.elements = [sq, t, lens];
    s1.animations = [
      { id: rid(), elementId: t.id, kind: 'entrance', effect: 'flyIn', trigger: 'click', delay: 0, duration: 1600, direction: 'left' },
      { id: rid(), elementId: sq.id, kind: 'emphasis', effect: 'swimInPlace', trigger: 'with', delay: 0, duration: 2000, direction: 'left', loop: true },
    ];
    // Slide 2: lens sweeps along a row of dots (Move), after a fade
    const s2 = JSON.parse(JSON.stringify(s1));
    s2.id = rid(); s2.transition = { ...s2.transition, type: 'fade', duration: 800 };
    const lens2 = { ...lens, id: rid(), x: 60, y: 680, w: 380, h: 380 };
    s2.elements = [...stripes.map((x) => ({ ...x, id: rid() })), lens2];
    s2.animations = [{ id: rid(), elementId: lens2.id, kind: 'motion', effect: 'path', trigger: 'click', delay: 0, duration: 3000, direction: 'left', path: [{ x: 1300, y: 0 }], easing: 'linear' }];
    // Slide 3 → 4: Morph; the square and dots move/resize under a fixed lens, the lens grows
    const s3 = JSON.parse(JSON.stringify(s1)); s3.id = rid(); s3.animations = []; s3.transition = { ...s3.transition, type: 'fade', duration: 600 };
    s3.elements = [{ ...sq, id: 'msq', x: 700, y: 400 }, { ...stripes[2], id: 'mdot', x: 1000, y: 600 }, { ...lens, id: 'mlens' }];
    const s4 = JSON.parse(JSON.stringify(s3)); s4.id = rid();
    s4.transition = { ...s4.transition, type: 'morph', duration: 3000, morphMode: 'objects', easing: 'linear' };
    s4.elements = [{ ...sq, id: 'msq', x: 1000, y: 520, w: 120, h: 120, fill: { type: 'solid', color: '#30d158' } }, { ...stripes[2], id: 'mdot', x: 760, y: 420 }, { ...lens, id: 'mlens', x: 700, y: 300, w: 480, h: 480 }];
    // Slide 5 / 6: the same shape loses its glass, then gets it back (Morph between glass and plain)
    const s5 = JSON.parse(JSON.stringify(s4)); s5.id = rid();
    s5.elements = s5.elements.map((e) => (e.id === 'mlens' ? { ...e, glass: null, fill: { type: 'solid', color: '#0a84ff' } } : e));
    const s6 = JSON.parse(JSON.stringify(s4)); s6.id = rid();
    d.slides.push(s2, s3, s4, s5, s6);
  });
  return { lens: lens.id, title: t.id, sq: sq.id };
});
await sleep(400);
await page.keyboard.down('Control'); await page.keyboard.down('Shift'); await page.keyboard.press('Enter'); await page.keyboard.up('Shift'); await page.keyboard.up('Control');
await sleep(1500);
const cdp = await page.createCDPSession();
const throttleOn = () => cdp.send('Emulation.setCPUThrottlingRate', { rate: throttle });
const throttleOff = () => cdp.send('Emulation.setCPUThrottlingRate', { rate: 1 });
const mirrorState = (id) => page.evaluate((id) => {
  const c = document.querySelector(`.player [data-mirror="${id}"]`);
  if (!c) return null;
  return { anims: c.getAnimations().length, vis: getComputedStyle(c).visibility, tr: getComputedStyle(c).translate };
}, id);

// 1) builds under the lens
await throttleOn();
const f1 = frames(1800);
await page.mouse.click(1240, 690);
await sleep(700);
const mid = await mirrorState(ids.title);
const loopCopy = await mirrorState(ids.sq);
check(loopCopy && loopCopy.anims > 0, `looping action (started with the click) plays on the copy inside the lens (${JSON.stringify(loopCopy)})`);
await page.screenshot({ path: `${out}/live-1-build-mid.png` });
const ft1 = await f1;
await throttleOff();
check(mid && mid.anims > 0 && mid.vis === 'visible', `entrance build plays on the copy inside the lens (${JSON.stringify(mid)})`);
console.log(`  build + loop under lens at ${throttle}x CPU: ${stats(ft1)}`);
await sleep(1500);
await page.screenshot({ path: `${out}/live-1-build-end.png` });

// 2) lens sweeping along a Move path
await page.keyboard.press('ArrowRight');
await sleep(1500);
await throttleOn();
const f2 = frames(3200);
await page.mouse.click(1240, 690);
await sleep(1500);
const sweep = await page.evaluate(() => { const l = document.querySelector('.player-layer:not([style*="hidden"]) [data-glass-mirror]') || [...document.querySelectorAll('.player [data-glass-mirror]')].pop(); return { anims: l.getAnimations().length, tr: getComputedStyle(l).translate }; });
await page.screenshot({ path: `${out}/live-2-sweep-mid.png` });
const ft2 = await f2;
await throttleOff();
check(sweep.anims > 0 && sweep.tr !== 'none', `lens contents counter-move while the lens travels (${JSON.stringify(sweep)})`);
console.log(`  sweeping lens at ${throttle}x CPU: ${stats(ft2)}`);
await sleep(1200);
const after = await page.evaluate(() => [...document.querySelectorAll('.player [data-glass-mirror]')].map((l) => getComputedStyle(l).translate));
check(after.some((t) => /-2600px/.test(t)), `after the move the lens shows where it ended up (copy offset ${after.join(' | ')})`);
await page.screenshot({ path: `${out}/live-2-sweep-end.png` });

// 3) Morph under the lens
await page.keyboard.press('ArrowRight');
await sleep(1500);
await throttleOn();
const f3 = frames(3200);
await page.keyboard.press('ArrowRight');
await sleep(1500);
const morph = await page.evaluate(() => {
  const st = document.querySelector('.morph-stage');
  if (!st) return null;
  const lensItem = [...st.querySelectorAll('.mo-item')].find((n) => n.querySelector(':scope > div > div > [aria-hidden]'));
  return { stage: true, lens: !!lensItem, copies: lensItem ? lensItem.querySelectorAll('.mo-item').length : 0, clip: lensItem ? getComputedStyle(lensItem.firstElementChild).clipPath.slice(0, 30) : '' };
});
await page.screenshot({ path: `${out}/live-3-morph-mid.png` });
const ft3 = await f3;
await throttleOff();
check(morph && morph.lens && morph.copies > 0, `Morph: lens morphs with its own live copy of what's beneath (${JSON.stringify(morph)})`);
console.log(`  Morph under a lens at ${throttle}x CPU: ${stats(ft3)}`);
await sleep(2000);
await page.screenshot({ path: `${out}/live-3-morph-end.png` });
// 4) Morph from a glass shape to the same shape without glass, and back
const errsBefore = logs.length;
await page.keyboard.press('ArrowRight');
await sleep(1500);
await page.screenshot({ path: `${out}/live-4-glass-to-plain-mid.png` });
await sleep(2200);
await page.keyboard.press('ArrowRight');
await sleep(1500);
await page.screenshot({ path: `${out}/live-4-plain-to-glass-mid.png` });
await sleep(2200);
const crashed = await page.evaluate(() => /went wrong/i.test(document.body.textContent || ''));
check(!crashed && logs.length === errsBefore, `Morph between a glass and a plain shape, both ways, without errors (${logs.slice(errsBefore).join(' | ') || 'none'})`);
console.log(fails ? `${fails} check(s) failed` : 'all checks passed');
console.log(logs.join('\n'));
await browser.close();
process.exit(fails ? 1 : 0);
