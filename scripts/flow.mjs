// Scripted UI flow with screenshots. Usage: node scripts/flow.mjs <outdir> [scenario]
import puppeteer from 'puppeteer-core';
const [out, scenario = 'basic'] = process.argv.slice(2);
const browser = await puppeteer.launch({ executablePath: '/usr/bin/google-chrome', headless: 'new', args: ['--no-sandbox', '--disable-gpu', '--window-size=1440,900'] });
const page = await browser.newPage();
await page.setViewport({ width: 1440, height: 900, deviceScaleFactor: 1 });
const logs = [];
page.on('console', (m) => { if (m.type() === 'error' || m.type() === 'warn') logs.push(`[${m.type()}] ${m.text()}`); });
page.on('pageerror', (e) => logs.push(`[pageerror] ${e.message}`));
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const shot = async (n) => { await sleep(350); await page.screenshot({ path: `${out}/${n}.png` }); };
const base = 'http://localhost:5173';
await page.goto(base + '/', { waitUntil: 'networkidle0' });
await shot('01-home');
if (scenario === 'basic' || scenario === 'tour') {
  // open tour
  await page.click('.doc-card.tour');
  await page.waitForSelector('.canvas-slide', { timeout: 10000 });
  await sleep(800);
  await shot('02-editor');
  // select the hero shape
  const el = await page.$('.canvas-stage [data-el="hero"]');
  if (el) { const b = await el.boundingBox(); await page.mouse.click(b.x + b.width / 2, b.y + b.height / 2); }
  await shot('03-selected');
  // go to slide 2
  await page.click('.nav-item:nth-child(2)');
  await sleep(300);
  await page.click('.tb-item[title="Animate"]');
  await shot('04-animate');
  await page.click('.tb-item[title="Document"]');
  await shot('05-document');
}
console.log(logs.join('\n'));
await browser.close();
