// Slideshow stress: big deck, many morphs. Usage: node scripts/stress-play.mjs [size] [throttle] [steps]
import puppeteer from 'puppeteer-core';
const size = process.argv[2] || '60x40', throttle = Number(process.argv[3] || 6), steps = Number(process.argv[4] || 12);
const browser = await puppeteer.launch({ executablePath: '/usr/bin/google-chrome', headless: 'new', args: ['--no-sandbox', '--disable-gpu', '--disable-gpu-compositing'] });
const page = await browser.newPage();
await page.setViewport({ width: 1366, height: 768 });
page.on('pageerror', (e) => console.log('[pageerror]', e.message));
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
await page.goto(`http://localhost:4173/__test?stress=${size}&play=1`, { waitUntil: 'domcontentloaded' });
await page.waitForSelector('.player-stage', { timeout: 60000 });
await sleep(2000);
const cdp = await page.target().createCDPSession();
await cdp.send('Emulation.setCPUThrottlingRate', { rate: throttle });
let worst = 0, totalLong = 0;
for (let i = 0; i < steps; i++) {
  await page.evaluate(() => { window.__fr = []; let l = performance.now(); window.__on = true; const f = (t) => { window.__fr.push(t - l); l = t; if (window.__on) requestAnimationFrame(f); }; requestAnimationFrame(f); });
  await page.keyboard.press('ArrowRight');
  await sleep(1700);
  const fr = await page.evaluate(() => { window.__on = false; return window.__fr.slice(1); });
  const s = [...fr].sort((a, b) => a - b);
  const long = fr.filter((x) => x > 34).length;
  worst = Math.max(worst, s[s.length - 1]); totalLong += long;
  console.log(`step ${String(i + 1).padStart(2)} frames=${fr.length} med=${s[Math.floor(s.length / 2)].toFixed(1)} p95=${s[Math.floor(s.length * 0.95)].toFixed(1)} max=${s[s.length - 1].toFixed(1)} long=${long}`);
  await sleep(500); // presenter pause between clicks
}
console.log(`worst frame ${worst.toFixed(1)}ms, long frames total ${totalLong}`);
await browser.close();
