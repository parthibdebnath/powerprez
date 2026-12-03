// A liquid-glass lens shows what's beneath it in the same place on every screen size and pixel density.
// A thin bar runs through the lens centre; inside the lens it must stay centred (editor and slideshow).
// Usage: node scripts/glass-shift.mjs [outdir] [baseURL]   (needs `npm run dev`)
import puppeteer from 'puppeteer-core';
const out = process.argv[2] || '.';
const base = process.argv[3] || 'http://localhost:5173/';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let fails = 0;
const check = (ok, msg) => { console.log((ok ? 'ok   ' : 'FAIL ') + msg); if (!ok) fails++; };
const screens = [[1366, 768, 1], [1920, 1080, 1], [1280, 800, 2], [1536, 864, 1.25], [1440, 900, 1.5], [1000, 700, 1]];
const browser = await puppeteer.launch({ executablePath: '/usr/bin/google-chrome', headless: 'new', args: ['--no-sandbox', '--disable-gpu'] });
for (const refraction of [0, 0.4]) for (const [w, h, dpr] of screens) {
  const page = await browser.newPage();
  await page.setViewport({ width: w, height: h, deviceScaleFactor: dpr });
  await page.goto(base, { waitUntil: 'networkidle0' });
  await page.click('.theme-card');
  await page.waitForFunction(() => !!window.__pp);
  await sleep(300);
  await page.evaluate((refraction) => {
    const { E } = window.__pp;
    const mk = (p) => ({ id: Math.random().toString(36).slice(2, 10), type: 'shape', name: 'S', shape: 'rect', adj: 0, x: 0, y: 0, w: 10, h: 10, rot: 0, opacity: 1, fill: { type: 'solid', color: '#ff0000' }, stroke: null, text: null, ...p });
    E.update((d) => {
      const s = d.slides[0];
      s.background = { type: 'solid', color: '#ffffff' };
      s.elements = [mk({ x: 958, y: 0, w: 4, h: 1080 }), mk({ id: 'lens', shape: 'ellipse', x: 760, y: 340, w: 400, h: 400, fill: { type: 'none' }, glass: { magnify: 1.5, refraction, frost: 0, tint: '#ffffff', tintAmount: 0, rim: 0, depth: 0 } })];
      s.animations = [];
    });
    E.select([]);
  }, refraction);
  await sleep(600);
  const measure = async (sel) => {
    const r = await page.evaluate((sel) => { const q = document.querySelector(sel).getBoundingClientRect(); return { x: q.left, y: q.top, w: q.width, h: q.height }; }, sel);
    const yMid = r.y + r.h * 0.5, y2 = r.y + r.h * 0.3;
    const png = await page.screenshot({ clip: { x: r.x, y: Math.floor(y2), width: r.w, height: Math.ceil(yMid - y2) + 1 }, encoding: 'binary' });
    const bars = await page.evaluate(async (b64) => {
      const img = new Image(); img.src = 'data:image/png;base64,' + b64; await img.decode();
      const c = document.createElement('canvas'); c.width = img.width; c.height = img.height; const g = c.getContext('2d'); g.drawImage(img, 0, 0);
      const row = (y) => { const d = g.getImageData(0, y, c.width, 1).data; let sx = 0, n = 0; for (let i = 0; i < c.width; i++) { const r = d[i * 4], gg = d[i * 4 + 1]; const red = Math.max(0, r - gg) / 255; sx += red * (i + 0.5); n += red; } return n ? sx / n / c.width : null; };
      return { mid: row(c.height - 1), upper: row(0) };
    }, Buffer.from(png).toString('base64'));
    return bars; // fraction of lens width where the bar appears (0.5 = centred)
  };
  const ed = await measure('.canvas-stage [data-el="lens"]');
  await page.keyboard.down('Control'); await page.keyboard.down('Shift'); await page.keyboard.press('Enter'); await page.keyboard.up('Shift'); await page.keyboard.up('Control');
  await sleep(1500);
  const pr = await measure('.player [data-el="lens"]');
  const tag = `refraction ${refraction}, ${w}x${h} @${dpr}x`;
  const ok = (v) => v.mid != null && Math.abs(v.mid - 0.5) < 0.01;
  check(ok(ed) && ok(pr), `${tag}: bar at ${(ed.mid * 100).toFixed(2)}% of the lens in the editor, ${(pr.mid * 100).toFixed(2)}% in the slideshow (upper ${(ed.upper * 100).toFixed(2)} / ${(pr.upper * 100).toFixed(2)})`);
  await page.screenshot({ path: `${out}/glass-shift-${refraction}-${w}x${h}@${dpr}.png` });
  await page.close();
}
await browser.close();
console.log(fails ? `${fails} check(s) failed` : 'all checks passed');
process.exit(fails ? 1 : 0);
