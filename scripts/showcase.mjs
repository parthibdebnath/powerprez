// Play the showcase deck end-to-end, screenshot mid-transition and settled states.
import puppeteer from 'puppeteer-core';
const out = process.argv[2];
const browser = await puppeteer.launch({ executablePath: '/usr/bin/google-chrome', headless: 'new', args: ['--no-sandbox', '--disable-gpu'] });
const page = await browser.newPage();
await page.setViewport({ width: 1280, height: 720 });
const logs = [];
page.on('pageerror', (e) => logs.push('[pageerror] ' + e.message));
page.on('console', (m) => { if (m.type() === 'error' || m.type() === 'warn') logs.push(`[${m.type()}] ${m.text()}`); });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
await page.goto('http://localhost:5173/', { waitUntil: 'networkidle0' });
await page.click('.doc-card.tour');
await page.waitForSelector('.canvas-slide');
await sleep(1200);
await page.screenshot({ path: `${out}/editor.png` });
const n = await page.$$eval('.nav-item', (x) => x.length);
await page.keyboard.down('Control'); await page.keyboard.down('Shift'); await page.keyboard.press('Enter'); await page.keyboard.up('Shift'); await page.keyboard.up('Control');
await sleep(1500);
await page.screenshot({ path: `${out}/s01.png` });
let k = 1;
for (let i = 0; i < 40 && k < 60; i++) {
  const before = await page.evaluate(() => document.querySelector('.pc-count')?.textContent);
  await page.keyboard.press('ArrowRight');
  await sleep(550);
  await page.screenshot({ path: `${out}/t${String(++k).padStart(2, '0')}-mid.png` });
  await sleep(2000);
  const after = await page.evaluate(() => document.querySelector('.pc-count')?.textContent);
  await page.screenshot({ path: `${out}/t${String(k).padStart(2, '0')}-end-${(after || '').replace(/\D+/g, '_')}.png` });
  if (await page.$('.player-end')) break;
  void before;
}
console.log('slides', n, 'shots', k);
console.log(logs.join('\n'));
await browser.close();
