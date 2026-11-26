// Live morph performance under CPU throttling, GPU disabled.
// Usage: node scripts/perf.mjs [throttle=4] [url]
import puppeteer from 'puppeteer-core';
const throttle = Number(process.argv[2] || 4);
const url = process.argv[3] || 'http://localhost:4173/__test';
const browser = await puppeteer.launch({ executablePath: '/usr/bin/google-chrome', headless: 'new',
  args: ['--no-sandbox', '--disable-gpu', '--disable-gpu-compositing', '--disable-software-rasterizer=false', '--window-size=1366,768'] });
const page = await browser.newPage();
await page.setViewport({ width: 1366, height: 768, deviceScaleFactor: 1 });
page.on('pageerror', (e) => console.log('[pageerror]', e.message));
await page.goto(url, { waitUntil: 'networkidle0' });
await page.evaluate(() => document.fonts.ready);
await new Promise((r) => setTimeout(r, Number(process.env.WAIT || 800)));
const cdp = await page.target().createCDPSession();
await cdp.send('Emulation.setCPUThrottlingRate', { rate: throttle });
const names = ['s1→s2 morph objects', 's2→s3 morph', 's3→s4 morph words', 's4→s5 fade', 's5→s6 morph chars', 's6→s7 push', 's7 build', 's7 build2', 's7→s8 morph chart', 's8→s9 morph'];
for (const name of names) {
  await page.evaluate(() => {
    window.__frames = [];
    let last = performance.now();
    const f = (t) => { window.__frames.push(t - last); last = t; if (window.__frames.length < 400 && performance.now() - window.__t0 < 2600) requestAnimationFrame(f); };
    window.__t0 = performance.now();
    requestAnimationFrame(f);
  });
  await page.keyboard.press('ArrowRight');
  await new Promise((r) => setTimeout(r, 2700));
  const fr = await page.evaluate(() => window.__frames.slice(1));
  // only frames during the first ~2s (transition window)
  const sorted = [...fr].sort((a, b) => a - b);
  const p = (q) => sorted[Math.min(sorted.length - 1, Math.floor(q * sorted.length))]?.toFixed(1);
  const long = fr.filter((x) => x > 33).length;
  console.log(`${name.padEnd(22)} frames=${fr.length} median=${p(0.5)}ms p95=${p(0.95)}ms max=${sorted[sorted.length-1]?.toFixed(1)}ms >33ms:${long}`);
}
await browser.close();
