// End-to-end publish test against a deployed site. Usage: node scripts/live-publish.mjs <baseUrl> <outDir>
import puppeteer from 'puppeteer-core';
const [base, out] = process.argv.slice(2);
const browser = await puppeteer.launch({ executablePath: '/usr/bin/google-chrome', headless: 'new', args: ['--no-sandbox', '--disable-gpu'] });
const ctx = await browser.createBrowserContext();
const page = await ctx.newPage();
await page.setViewport({ width: 1440, height: 900 });
const errs = [];
page.on('pageerror', (e) => errs.push('[editor] ' + e.message));
page.on('console', (m) => { if (m.type() === 'error') errs.push('[editor console] ' + m.text()); });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
await page.goto(base + '/', { waitUntil: 'networkidle0' });
await page.click('.doc-card.tour');
await page.waitForSelector('.canvas-slide', { timeout: 20000 });
await sleep(1500);
await page.click('.tb-item[title="Share"]');
await page.waitForSelector('.share-actions .btn.primary:not([disabled])', { timeout: 20000 });
await page.click('.share-actions .btn.primary');
await page.waitForSelector('.share-link input, .share-error', { timeout: 120000 });
const shareErr = await page.$eval('.share-error', (e) => e.textContent).catch(() => null);
if (shareErr) { console.log('SHARE ERROR:', shareErr, errs.join('\n')); await page.screenshot({ path: `${out}/live-share-error.png` }); await browser.close(); process.exit(1); }
const url = await page.$eval('.share-link input', (i) => i.value);
await page.screenshot({ path: `${out}/live-share.png` });
// open the public link in a fresh, isolated context (like another person's computer)
const viewerCtx = await browser.createBrowserContext();
const v = await viewerCtx.newPage();
await v.setViewport({ width: 1280, height: 800 });
v.on('pageerror', (e) => errs.push('[viewer] ' + e.message));
await v.goto(url, { waitUntil: 'networkidle0' });
await v.waitForSelector('.pub-frame .player-stage', { timeout: 30000 });
await sleep(1500);
await v.screenshot({ path: `${out}/live-viewer.png` });
await v.keyboard.press('ArrowRight'); await sleep(2400);
await v.keyboard.press('ArrowRight'); await sleep(2400);
await v.screenshot({ path: `${out}/live-viewer-3.png` });
const imgs = await v.$$eval('img', (xs) => xs.map((i) => ({ ok: i.complete && i.naturalWidth > 0, src: i.src.slice(0, 60) })));
console.log(JSON.stringify({ url, title: await v.title(), imgs: imgs.slice(0, 3), errs }, null, 1));
await browser.close();
