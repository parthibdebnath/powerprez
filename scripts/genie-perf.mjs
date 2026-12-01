// Frame rate of a Genie minimize with the CPU throttled (simulates a low-end PC, no GPU).
// Usage: node scripts/genie-perf.mjs [throttle=4] (dev server on 5173)
import puppeteer from 'puppeteer-core';
const throttle = +(process.argv[2] || 4);
const browser = await puppeteer.launch({ executablePath: '/usr/bin/google-chrome', headless: 'new', args: ['--no-sandbox', '--disable-gpu'] });
const page = await browser.newPage();
await page.setViewport({ width: 1920, height: 1080 });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
await page.goto('http://localhost:5173/', { waitUntil: 'networkidle0' });
await page.click('.theme-card'); await page.waitForSelector('.canvas-slide'); await sleep(500);
await page.evaluate(() => {
  const { E } = window.__pp;
  const d = structuredClone(E.useEditor.getState().deck);
  const s1 = d.slides[0]; const t = s1.elements[0];
  s1.elements = [{ ...structuredClone(t), id: 'win', type: 'shape', shape: 'roundRect', adj: 0.06, x: 560, y: 200, w: 800, h: 520,
    fill: { type: 'gradient', kind: 'linear', angle: 160, stops: [{ offset: 0, color: '#5ac8fa' }, { offset: 1, color: '#5856d6' }] }, stroke: null,
    shadow: { color: 'rgba(0,0,0,0.35)', blur: 40, x: 0, y: 16 },
    text: { ...t.text, html: '<p>Window</p>', style: { ...t.text.style, color: '#ffffff', fontSize: 96, align: 'center' }, vAlign: 'middle', padding: [8, 12, 8, 12], autofit: 'none' } }];
  s1.animations = [{ id: 'g1', elementId: 'win', kind: 'exit', effect: 'genieOut', trigger: 'click', delay: 0, duration: 1000, direction: 'down', dockAt: 0.3 }];
  d.slides = [s1];
  E.useEditor.setState({ deck: d, slideId: s1.id });
});
await sleep(300);
await page.keyboard.down('Control'); await page.keyboard.press('Enter'); await page.keyboard.up('Control');
await sleep(2000);
const cdp = await page.target().createCDPSession();
await cdp.send('Emulation.setCPUThrottlingRate', { rate: throttle });
await page.evaluate(() => { window.__frames = []; const f = (t) => { window.__frames.push(t); if (window.__frames.length < 400) requestAnimationFrame(f); }; requestAnimationFrame(f); });
await page.keyboard.press('ArrowRight');
await sleep(1000 * throttle * 0 + 1600);
const r = await page.evaluate(() => {
  const f = window.__frames; const gaps = f.slice(1).map((t, i) => t - f[i]);
  const during = gaps.slice(0, Math.min(gaps.length, 90));
  const avg = during.reduce((a, b) => a + b, 0) / during.length;
  return { frames: during.length, avgMs: avg.toFixed(1), worstMs: Math.max(...during).toFixed(1) };
});
console.log(`CPU ${throttle}x slower, 1920x1080: avg frame ${r.avgMs} ms (~${Math.round(1000 / r.avgMs)} fps), worst ${r.worstMs} ms`);
await browser.close();
