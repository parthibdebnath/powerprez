// Screenshot of the font picker's Apple submenu. Usage: node scripts/fontmenu-shot.mjs <out.png> (dev server on 5173)
import puppeteer from 'puppeteer-core';
const browser = await puppeteer.launch({ executablePath: '/usr/bin/google-chrome', headless: 'new', args: ['--no-sandbox', '--disable-gpu'] });
const page = await browser.newPage();
await page.setViewport({ width: 1440, height: 900 });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
await page.goto('http://localhost:5173/', { waitUntil: 'networkidle0' });
await page.click('.theme-card'); await page.waitForSelector('.canvas-slide'); await sleep(600);
await page.evaluate(() => { const E = window.__pp.E; const s = E.useEditor.getState(); const sl = s.deck.slides.find((x) => x.id === s.slideId); E.select([sl.elements[0].id]); E.useEditor.setState({ inspector: 'format' }); });
await sleep(300);
await page.evaluate(() => [...document.querySelectorAll('button, [role=tab], .seg-item, span')].find((n) => n.textContent.trim() === 'Text' && n.closest('.inspector, .insp, aside'))?.click());
await sleep(300);
const btn = await page.$('.insp-section .popup'); const b = await btn.boundingBox();
await page.mouse.move(b.x + 10, b.y + 5); await page.mouse.down(); await page.mouse.up(); await sleep(300);
const items = await page.$$('.menu-item');
for (const it of items) { if ((await it.evaluate((n) => n.textContent)).includes('Apple')) { await it.hover(); break; } }
await sleep(1200);
await page.screenshot({ path: process.argv[2] });
await browser.close();
