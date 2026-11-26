// Offline check against the production preview build.
import puppeteer from 'puppeteer-core';
const browser = await puppeteer.launch({ executablePath: '/usr/bin/google-chrome', headless: 'new', args: ['--no-sandbox', '--disable-gpu'] });
const page = await browser.newPage();
await page.setViewport({ width: 1280, height: 800 });
const errs = [];
page.on('pageerror', (e) => errs.push(e.message));
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
await page.goto('http://localhost:4173/', { waitUntil: 'networkidle0' });
await page.waitForFunction(() => navigator.serviceWorker?.controller || navigator.serviceWorker?.ready, { timeout: 10000 });
await page.click('.doc-card.tour');
await page.waitForSelector('.canvas-slide');
await sleep(1500);
const url = page.url();
await page.goto('http://localhost:4173/', { waitUntil: 'networkidle0' }); // ensure SW controls + caches assets
await page.goto(url, { waitUntil: 'networkidle0' });
await sleep(1000);
await page.setOfflineMode(true);
await page.reload({ waitUntil: 'domcontentloaded' });
const ok = await page.waitForSelector('.canvas-slide', { timeout: 10000 }).then(() => true).catch(() => false);
await page.keyboard.down('Control'); await page.keyboard.press('Enter'); await page.keyboard.up('Control');
await sleep(1500);
await page.keyboard.press('ArrowRight'); await sleep(2500);
const playing = await page.$('.slideshow .player-stage');
console.log(JSON.stringify({ editorOffline: ok, presentingOffline: !!playing, errors: errs }));
await browser.close();
