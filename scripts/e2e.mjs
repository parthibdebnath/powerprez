// End-to-end editor flow with screenshots. Usage: node scripts/e2e.mjs <outdir>
import puppeteer from 'puppeteer-core';
const out = process.argv[2];
const browser = await puppeteer.launch({ executablePath: '/usr/bin/google-chrome', headless: 'new', args: ['--no-sandbox', '--disable-gpu'] });
const page = await browser.newPage();
await page.setViewport({ width: 1440, height: 900 });
const logs = [];
page.on('console', (m) => { if (m.type() === 'error' || m.type() === 'warn') logs.push(`[${m.type()}] ${m.text()}`); });
page.on('pageerror', (e) => logs.push(`[pageerror] ${e.message}\n${e.stack}`));
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const shot = async (n) => { await sleep(300); await page.screenshot({ path: `${out}/${n}.png` }); };
const center = async (sel) => { const h = await page.$(sel); if (!h) throw new Error('missing ' + sel); const b = await h.boundingBox(); return { x: b.x + b.width / 2, y: b.y + b.height / 2, b }; };
const combo = async (mods, key) => { for (const m of mods) await page.keyboard.down(m); await page.keyboard.press(key); for (const m of [...mods].reverse()) await page.keyboard.up(m); };
const dbl = async (x, y) => { await page.mouse.click(x, y); await sleep(60); await page.mouse.click(x, y); await sleep(250); };
const step = async (name, fn) => { try { await fn(); } catch (e) { logs.push(`[step ${name}] ${e.message}`); } };

await page.goto('http://localhost:5173/', { waitUntil: 'networkidle0' });
await page.click('.theme-card');
await page.waitForSelector('.canvas-slide');
await sleep(600);

await step('title', async () => {
  const title = await center('.canvas-stage .el');
  await dbl(title.x, title.y);
  await sleep(250);
  await combo(['Control'], 'KeyA');
  await page.keyboard.type('Quarterly Review');
  await page.keyboard.press('Escape');
  await shot('e01-title');
});

let shp;
await step('shape', async () => {
  await page.click('.tb-item[title="Shape"]');
  await sleep(300);
  await shot('e02-shapepicker');
  await page.click('.sp-cell[title="Rounded Rectangle"]');
  await sleep(300);
  shp = await center('.sel-box');
  await page.mouse.move(shp.x, shp.y); await page.mouse.down();
  for (let i = 1; i <= 10; i++) await page.mouse.move(shp.x - i * 30, shp.y + i * 10);
  await page.mouse.up();
  await shot('e03-dragged');
  const handles = await page.$$('.handle');
  const se = await handles[4].boundingBox();
  await page.mouse.move(se.x + 4, se.y + 4); await page.mouse.down();
  for (let i = 1; i <= 8; i++) await page.mouse.move(se.x + 4 + i * 15, se.y + 4 + i * 8);
  await page.mouse.up();
  const rh = await center('.rot-handle');
  await page.mouse.move(rh.x, rh.y); await page.mouse.down();
  for (let i = 1; i <= 8; i++) await page.mouse.move(rh.x + i * 12, rh.y + i * 3);
  await page.mouse.up();
  await shot('e04-resized-rotated');
});

let lb;
await step('dup+morph', async () => {
  await combo(['Control', 'Shift'], 'KeyD');
  await sleep(400);
  const els = await page.$$('.canvas-stage .el');
  lb = await els[els.length - 1].boundingBox();
  await page.mouse.click(lb.x + lb.width / 2, lb.y + lb.height / 2);
  for (let i = 0; i < 20; i++) await page.keyboard.press('ArrowRight');
  await page.keyboard.down('Shift'); for (let i = 0; i < 30; i++) await page.keyboard.press('ArrowRight'); await page.keyboard.up('Shift');
  await page.click('.tb-item[title="Animate"]');
  const cs = await (await page.$('.canvas-scroll')).boundingBox();
  await page.mouse.click(cs.x + 20, cs.y + 20);
  await sleep(200);
  await page.click('.trans-tile.morph');
  await shot('e05-morph-set');
});

await step('menu', async () => {
  const titles = await page.$$('.menubar-title');
  const b = await titles[5].boundingBox();
  await page.mouse.click(b.x + 5, b.y + 5);
  await shot('e06-menu');
  await page.keyboard.press('Escape');
});

await step('context', async () => {
  const els = await page.$$('.canvas-stage .el');
  const b = await els[els.length - 1].boundingBox();
  await page.mouse.click(b.x + b.width / 2, b.y + b.height / 2, { button: 'right' });
  await shot('e07-context');
  await page.keyboard.press('Escape');
});

await step('undo', async () => {
  const cs = await (await page.$('.canvas-scroll')).boundingBox();
  await page.mouse.click(cs.x + 20, cs.y + 20);
  await combo(['Control'], 'KeyZ');
  await combo(['Control', 'Shift'], 'KeyZ');
});

await step('table', async () => {
  await page.click('.tb-item[title="Table"]'); await sleep(200);
  const cells = await page.$$('.tp-cell');
  await cells[19].click(); await sleep(300);
  await shot('e08-table');
  const tb = await center('.canvas-stage table td');
  await dbl(tb.x, tb.y);
  await page.keyboard.type('Revenue'); await page.keyboard.press('Tab'); await page.keyboard.type('Cost');
  await shot('e09-table-edit');
  await page.keyboard.press('Escape'); await sleep(100); await page.keyboard.press('Backspace');
});

await step('chart', async () => {
  await page.click('.tb-item[title="Chart"]'); await sleep(200);
  await page.click('.cp-cell'); await sleep(300);
  await page.click('.tb-item[title="Format"]'); await sleep(200);
  await shot('e10-chart');
  await page.keyboard.press('Backspace');
});

await step('play', async () => {
  await page.click('.nav-item');
  await sleep(200);
  await combo(['Control', 'Shift'], 'Enter');
  await sleep(1300);
  await shot('e11-play');
  await page.keyboard.press('ArrowRight'); await sleep(900);
  await shot('e12-play-morph-mid');
  await sleep(1600);
  await shot('e13-play-s2');
  await page.keyboard.press('Escape'); await sleep(500);
  await shot('e14-back');
});

console.log('nav items:', await page.$$eval('.nav-item', (n) => n.length));
console.log(logs.join('\n'));
await browser.close();
