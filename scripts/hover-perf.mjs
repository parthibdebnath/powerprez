// Frame times while sweeping the pointer across the Hover Lab tiles at 6x CPU throttle.
import puppeteer from 'puppeteer-core';
const browser = await puppeteer.launch({ executablePath: '/usr/bin/google-chrome', headless: 'new', args: ['--no-sandbox', '--disable-gpu'] });
const page = await browser.newPage();
await page.setViewport({ width: 1280, height: 720 });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
await page.goto('http://localhost:5173/', { waitUntil: 'networkidle0' });
await page.click('.doc-card.tour.interactive');
await page.waitForSelector('.canvas-slide');
await page.evaluate(() => { const { E, C } = window.__pp; const id = E.useEditor.getState().deck.slides[2].id; C.updateDeck((d) => { d.slides[2].hidden = false; }); E.useEditor.setState({ slideId: id }); });
await sleep(300);
await page.keyboard.down('Control'); await page.keyboard.press('Enter'); await page.keyboard.up('Control');
await sleep(2500);
const cdp = await page.createCDPSession();
await cdp.send('Emulation.setCPUThrottlingRate', { rate: 6 });
const tiles = await page.evaluate(() => [...document.querySelectorAll('.player-layer:not(.player-prefetch) [data-el]')].filter((n) => n.textContent.trim() && n.getBoundingClientRect().height > 50).map((n) => { const r = n.getBoundingClientRect(); return [r.left + r.width / 2, r.top + r.height / 2, n.textContent.trim()]; }));
await page.evaluate(() => { window.__ft = []; let last = performance.now(); const f = (t) => { window.__ft.push(t - last); last = t; if (window.__ft.length < 100000) requestAnimationFrame(f); }; requestAnimationFrame(f); });
for (const [x, y] of tiles) { await page.mouse.move(x, y, { steps: 8 }); await sleep(250); }
const ft = await page.evaluate(() => window.__ft.slice(5));
ft.sort((a, b) => a - b);
const p = (q) => ft[Math.floor(ft.length * q)].toFixed(1);
console.log('tiles', tiles.length, 'frames', ft.length, 'median', p(0.5), 'p95', p(0.95), 'max', ft[ft.length - 1].toFixed(1));
await browser.close();
