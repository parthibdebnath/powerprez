// Editor stress test on a huge deck. Usage: node scripts/stress.mjs [slides x per] [throttle] [base]
import puppeteer from 'puppeteer-core';
const size = process.argv[2] || '300x40';
const throttle = Number(process.argv[3] || 1);
const base = process.argv[4] || 'http://localhost:4173';
const browser = await puppeteer.launch({ executablePath: '/usr/bin/google-chrome', headless: 'new', args: ['--no-sandbox', '--disable-gpu', '--disable-gpu-compositing'] });
const page = await browser.newPage();
await page.setViewport({ width: 1366, height: 768 });
const logs = [];
page.on('pageerror', (e) => logs.push('[pageerror] ' + e.message));
page.on('console', (m) => { if (m.type() === 'error' || /stress deck/.test(m.text())) logs.push(`[${m.type()}] ${m.text()}`); });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const frames = async (fn, ms) => {
  await page.evaluate(() => { window.__fr = []; let l = performance.now(); window.__on = true; const f = (t) => { window.__fr.push(t - l); l = t; if (window.__on) requestAnimationFrame(f); }; requestAnimationFrame(f); });
  await fn();
  await sleep(ms);
  const fr = await page.evaluate(() => { window.__on = false; return window.__fr.slice(1); });
  const s = [...fr].sort((a, b) => a - b);
  return `frames=${fr.length} med=${s[Math.floor(s.length / 2)]?.toFixed(1)} p95=${s[Math.floor(s.length * 0.95)]?.toFixed(1)} max=${s[s.length - 1]?.toFixed(1)} long(>50)=${fr.filter((x) => x > 50).length}`;
};

const t0 = Date.now();
await page.goto(`${base}/__test?stress=${size}`, { waitUntil: 'domcontentloaded' });
await page.waitForSelector('.canvas-slide', { timeout: 120000 });
await page.waitForFunction(() => document.querySelectorAll('.canvas-stage [data-el]').length > 0);
console.log(`generate+save+open: ${Date.now() - t0}ms`);
await sleep(1500);
const cdp = await page.target().createCDPSession();
await cdp.send('Emulation.setCPUThrottlingRate', { rate: throttle });
console.log('DOM nodes:', await page.evaluate(() => document.getElementsByTagName('*').length));
console.log('heap MB:', await page.evaluate(() => Math.round((performance.memory?.usedJSHeapSize || 0) / 1e6)));

// slide switching via PageDown
const sw = [];
for (let i = 0; i < 10; i++) {
  const ms = await page.evaluate(async () => {
    const t = performance.now();
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'PageDown', code: 'PageDown', bubbles: true }));
    await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
    return performance.now() - t;
  });
  sw.push(ms);
}
console.log('slide switch ms:', sw.map((x) => x.toFixed(0)).join(' '));

// navigator scroll
console.log('navigator scroll:', await frames(async () => {
  await page.evaluate(async () => { const l = document.querySelector('.nav-list'); for (let i = 0; i < 40; i++) { l.scrollTop += 300; await new Promise((r) => requestAnimationFrame(r)); } });
}, 300));

// drag a shape
const el = await page.$$('.canvas-stage [data-el]');
const b = await el[7].boundingBox();
console.log('drag:', await frames(async () => {
  await page.mouse.move(b.x + b.width / 2, b.y + b.height / 2); await page.mouse.down();
  for (let i = 0; i < 40; i++) { await page.mouse.move(b.x + b.width / 2 + i * 6, b.y + b.height / 2 + i * 3); }
  await page.mouse.up();
}, 300));
await sleep(1500);
console.log('autosave ms:', await page.evaluate(() => Math.round(window.__ppSaveMs || -1)));

// typing into a text box
const tbox = await page.$('.canvas-stage [data-el] .tb');
const tb = await tbox.boundingBox();
await page.mouse.click(tb.x + 5, tb.y + 5); await sleep(80); await page.mouse.click(tb.x + 5, tb.y + 5); await sleep(300);
console.log('typing:', await frames(async () => { await page.keyboard.type('Performance under pressure ', { delay: 30 }); }, 300));
await page.keyboard.press('Escape');

// undo burst
console.log('undo x20:', await frames(async () => { for (let i = 0; i < 20; i++) { await page.keyboard.down('Control'); await page.keyboard.press('KeyZ'); await page.keyboard.up('Control'); } }, 300));
console.log('heap MB after:', await page.evaluate(() => Math.round((performance.memory?.usedJSHeapSize || 0) / 1e6)));
console.log(logs.join('\n'));
await browser.close();
