// Screenshot of the Share sheet on a deployed site. Usage: node scripts/share-shot.mjs <baseUrl> <outFile>
import puppeteer from 'puppeteer-core';
const [base, file] = process.argv.slice(2);
const browser = await puppeteer.launch({ executablePath: '/usr/bin/google-chrome', headless: 'new', args: ['--no-sandbox', '--disable-gpu'] });
const page = await browser.newPage();
await page.setViewport({ width: 1600, height: 1000, deviceScaleFactor: 2 });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
await page.goto(base + '/', { waitUntil: 'networkidle0' });
await page.click('.doc-card.tour');
await page.waitForSelector('.canvas-slide'); await sleep(2000);
await page.click('.tb-item[title="Share"]');
await page.waitForSelector('.share-actions .btn.primary:not([disabled])', { timeout: 20000 });
await sleep(600);
await page.screenshot({ path: file });
await browser.close();
