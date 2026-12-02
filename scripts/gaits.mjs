// Walk / swim builds in the slideshow: captures a filmstrip of each and frame times under CPU
// throttling.  Usage: node scripts/gaits.mjs [outdir] [throttle] [baseURL]   (needs `npm run dev`)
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

await page.goto(base, { waitUntil: 'networkidle0' });
await page.click('.doc-card.tour:not(.interactive)');
await page.waitForSelector('.canvas-slide');
await page.waitForFunction(() => !!window.__pp);
await sleep(600);
const EFFECTS = [['entrance', 'walkIn'], ['entrance', 'swimIn'], ['emphasis', 'waddle'], ['emphasis', 'swimInPlace'], ['motion', 'swim'], ['exit', 'walkOut']];
const objId = await page.evaluate((EFFECTS) => {
  const { E } = window.__pp;
  const st = E.useEditor.getState();
  const img = st.deck.slides.flatMap((s) => s.elements).find((e) => e.type === 'shape' && !e.rot && e.w > 100);
  const rid = () => Math.random().toString(36).slice(2, 12);
  const o = { ...JSON.parse(JSON.stringify(img)), id: rid(), x: 760, y: 420, w: 400, h: 260, rot: 0 };
  E.update((d) => {
    const s = JSON.parse(JSON.stringify(d.slides[0]));
    s.id = rid(); s.transition = { ...s.transition, type: 'none', duration: 0 };
    s.elements = [o];
    s.animations = EFFECTS.map(([kind, effect]) => ({
      id: rid(), elementId: o.id, kind, effect: kind === 'motion' ? 'path' : effect, trigger: 'click', delay: 0,
      duration: 2400, direction: 'left', ...(kind === 'motion' ? { path: [{ x: -500, y: -200 }], gait: effect } : {}),
    }));
    d.slides.push(s);
  });
  const d = E.useEditor.getState().deck;
  E.useEditor.setState({ slideId: d.slides[d.slides.length - 1].id });
  return o.id;
}, EFFECTS);
await sleep(400);
await page.keyboard.down('Control'); await page.keyboard.press('Enter'); await page.keyboard.up('Control');
await sleep(2000);
const cdp = await page.createCDPSession();
for (const [kind, effect] of EFFECTS) {
  await cdp.send('Emulation.setCPUThrottlingRate', { rate: throttle });
  const ftP = page.evaluate(() => new Promise((res) => { const ft = []; let last = performance.now(); const t0 = last; const f = (t) => { ft.push(t - last); last = t; if (t - t0 < 2500) requestAnimationFrame(f); else res(ft); }; requestAnimationFrame(f); }));
  await page.mouse.click(1240, 690);
  const track = [];
  for (let i = 0; i < 8; i++) {
    await sleep(280);
    track.push(await page.evaluate((id) => { const n = document.querySelector(`.player [data-el="${id}"]`); const r = n.getBoundingClientRect(); const cs = getComputedStyle(n); return { x: Math.round(r.left), y: Math.round(r.top), rot: cs.rotate }; }, objId));
    if (i % 2 === 0) await page.screenshot({ path: `${out}/gait-${effect}-${i}.png` });
  }
  const ft = await ftP;
  await cdp.send('Emulation.setCPUThrottlingRate', { rate: 1 });
  await sleep(400);
  const s = [...ft].sort((a, b) => a - b);
  const moved = new Set(track.map((t) => `${t.x},${t.y}`)).size;
  const rots = new Set(track.map((t) => t.rot)).size;
  check(moved > 3 && rots > 2, `${kind} ${effect}: moves and tilts (${moved} positions, ${rots} angles); at ${throttle}x CPU med ${s[s.length >> 1].toFixed(1)}ms p95 ${s[Math.floor(s.length * 0.95)].toFixed(1)}ms, ${ft.filter((x) => x > 50).length} frames >50ms`);
}
console.log(fails ? `${fails} check(s) failed` : 'all checks passed');
console.log(logs.join('\n'));
await browser.close();
process.exit(fails ? 1 : 0);
