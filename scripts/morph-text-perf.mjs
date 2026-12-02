// Frame times of a character Morph on a long paragraph (~600 glyph clones) under CPU throttling.
// Usage: node scripts/morph-text-perf.mjs [throttle] [baseURL]   (needs `npm run dev`)
import puppeteer from 'puppeteer-core';
const throttle = Number(process.argv[2] || 6);
const base = process.argv[3] || 'http://localhost:5173/';
const browser = await puppeteer.launch({ executablePath: '/usr/bin/google-chrome', headless: 'new', args: ['--no-sandbox', '--disable-gpu'] });
const page = await browser.newPage();
await page.setViewport({ width: 1280, height: 720 });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
await page.goto(base, { waitUntil: 'networkidle0' });
await page.click('.theme-card');
await page.waitForFunction(() => !!window.__pp);
await sleep(300);
const A = 'The quick brown fox jumps over the lazy dog while the band plays on. '.repeat(5);
const B = 'A quick brown fox — then the lazy dog — jumps over the band as it plays: on and on. '.repeat(5);
await page.evaluate((A, B) => {
  const { E } = window.__pp;
  E.update((d) => {
    const s1 = d.slides[0];
    s1.elements = s1.elements.filter((e) => e.placeholder !== 'subtitle');
    const t = s1.elements.find((e) => e.placeholder === 'title');
    t.text.html = `<p>${A}</p>`; t.text.style.fontSize = 44; t.h = 700; t.y = 150;
    const s2 = JSON.parse(JSON.stringify(s1)); s2.id += 'b'; s2.elements.forEach((e) => { e.id += 'b'; });
    s2.elements.find((e) => e.placeholder === 'title').text.html = `<p>${B}</p>`;
    s2.transition = { ...s2.transition, type: 'morph', duration: 1500, morphMode: 'characters' };
    d.slides.push(s2);
  });
}, A, B);
await sleep(400);
await page.keyboard.down('Control'); await page.keyboard.down('Shift'); await page.keyboard.press('Enter'); await page.keyboard.up('Shift'); await page.keyboard.up('Control');
await sleep(1500);
const cdp = await page.createCDPSession();
await cdp.send('Emulation.setCPUThrottlingRate', { rate: throttle });
await page.evaluate(() => { window.__ft = []; let last = performance.now(); const f = (t) => { window.__ft.push(t - last); last = t; if (window.__ft.length < 400) requestAnimationFrame(f); }; requestAnimationFrame(f); });
await page.keyboard.press('ArrowRight');
await sleep(1500 * 2 + 1500);
const ft = await page.evaluate(() => window.__ft);
const clones = await page.evaluate(() => document.querySelectorAll('.mo-tok').length);
await cdp.send('Emulation.setCPUThrottlingRate', { rate: 1 });
const s = [...ft].sort((a, b) => a - b);
const q = (p) => s[Math.min(s.length - 1, Math.floor(s.length * p))].toFixed(1);
console.log(`throttle ${throttle}x: frames=${ft.length} med=${q(0.5)} p95=${q(0.95)} max=${s[s.length - 1].toFixed(1)} long(>50ms)=${ft.filter((x) => x > 50).length} (clones left after: ${clones})`);
await browser.close();
