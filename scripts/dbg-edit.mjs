import puppeteer from 'puppeteer-core';
const browser = await puppeteer.launch({ executablePath: '/usr/bin/google-chrome', headless: 'new', args: ['--no-sandbox', '--disable-gpu'] });
const page = await browser.newPage();
await page.setViewport({ width: 1440, height: 900 });
page.on('pageerror', (e) => console.log('[pageerror]', e.message));
page.on('console', (m) => console.log('[console]', m.type(), m.text()));
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
await page.goto('http://localhost:5173/', { waitUntil: 'networkidle0' });
await page.click('.theme-card');
await page.waitForSelector('.canvas-slide');
await sleep(600);
const h = await page.$('.canvas-stage .el');
const b = await h.boundingBox();
await page.evaluate(() => { document.addEventListener('dblclick', (e) => console.log('dblclick target', e.target.className), true); });
await page.mouse.click(b.x + b.width / 2, b.y + b.height / 2, { clickCount: 1 });
await sleep(50);
await page.mouse.click(b.x + b.width / 2, b.y + b.height / 2, { clickCount: 2 });
await sleep(300);
console.log(await page.evaluate(() => ({
  host: !!document.querySelector('.text-editor-host'),
  active: document.activeElement?.className,
  sel: document.querySelectorAll('.sel-box').length,
})));
await page.keyboard.down('Control'); await page.keyboard.press('KeyA'); await page.keyboard.up('Control');
await page.keyboard.type('Hello');
await page.keyboard.press('Escape');
await sleep(200);
console.log('after esc:', await page.evaluate(() => document.querySelector('.canvas-stage .el .tb')?.textContent));
await sleep(200);
console.log(await page.evaluate(() => document.querySelector('.text-editor-host')?.textContent));
await browser.close();
