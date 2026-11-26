// GIF behaviour: still thumbnails + restart on slide appearance. Usage: node scripts/gif.mjs <gifPath>
import puppeteer from 'puppeteer-core';
const [gif] = process.argv.slice(2);
const browser = await puppeteer.launch({ executablePath: '/usr/bin/google-chrome', headless: 'new', args: ['--no-sandbox', '--disable-gpu'] });
const page = await browser.newPage();
await page.setViewport({ width: 1440, height: 900 });
const errs = [];
page.on('pageerror', (e) => errs.push(e.message));
page.on('console', (m) => { if (m.type() === 'error') errs.push(m.text()); });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
await page.goto('http://localhost:5173/', { waitUntil: 'networkidle0' });
await page.click('.theme-card'); await page.waitForSelector('.canvas-slide'); await page.waitForFunction(() => !!window.__pp); await sleep(400);
// insert GIF via file chooser
const [fc] = await Promise.all([page.waitForFileChooser(), page.keyboard.down('Control').then(() => page.keyboard.down('Shift')).then(() => page.keyboard.press('KeyI'))]);
await page.keyboard.up('Shift'); await page.keyboard.up('Control');
await fc.accept([gif]);
await page.waitForFunction(() => document.querySelector('.canvas-stage img'), { timeout: 15000 });
await sleep(1500);
// add a second slide without the gif
await page.evaluate(() => window.__pp.C.addSlide('blank'));
await sleep(800);
const res = {};
res.thumb = await page.evaluate(async () => {
  const t = document.querySelector('.nav-item .thumb-wrap img');
  if (!t) return 'no thumb img';
  const b = await (await fetch(t.src)).blob();
  return b.type;
});
// sample the current GIF frame colour inside the slideshow
let shotN = 0;
const out = process.argv[3];
// real on-screen pixels (canvas drawImage may only expose frame 0)
const frameColour = async () => {
  const b = await page.$eval('.slideshow .player-layer:not(.player-prefetch) img', (i) => { const r = i.getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 }; }).catch(() => null);
  if (!b) return 'none';
  const f = `${out}/gif-${++shotN}.png`;
  await page.screenshot({ path: f, clip: { x: b.x - 2, y: b.y - 2, width: 4, height: 4 } });
  return f;
};
const srcNow = () => page.evaluate(() => [...document.querySelectorAll('.slideshow .player-layer:not(.player-prefetch) img')][0]?.src || null);
await page.evaluate(() => { window.__pp.E.useEditor.setState({ slideId: window.__pp.E.useEditor.getState().deck.slides[0].id }); });
await page.keyboard.down('Control'); await page.keyboard.press('Enter'); await page.keyboard.up('Control');
await sleep(300);
res.first = { colour: await frameColour(), src: (await srcNow())?.slice(0, 40) };
const src1 = await srcNow();
await sleep(1100); res.later = await frameColour(); // should have advanced past red
await page.keyboard.press('ArrowRight'); await sleep(600);
await page.keyboard.press('ArrowLeft'); await sleep(250);
res.returned = { colour: await frameColour(), newUrl: (await srcNow()) !== src1 };
console.log(JSON.stringify({ res, errs }, null, 1));
await browser.close();
