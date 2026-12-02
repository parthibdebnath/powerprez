// Genie build: minimize a "window" into a Dock at the bottom edge, then restore it.
// Saves frames to <outdir>/genie-{out,in}-<ms>.png. Usage: node scripts/genie.mjs <outdir> [dir] [dockAt]
import puppeteer from 'puppeteer-core';
const [out, dir = 'down', dockAt = '0.3'] = process.argv.slice(2);
const browser = await puppeteer.launch({ executablePath: '/usr/bin/google-chrome', headless: 'new', args: ['--no-sandbox', '--disable-gpu'] });
const page = await browser.newPage();
await page.setViewport({ width: 1280, height: 720 });
const errs = [];
page.on('pageerror', (e) => errs.push(e.message));
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
await page.goto('http://localhost:5173/', { waitUntil: 'networkidle0' });
await page.click('.theme-card'); await page.waitForSelector('.canvas-slide'); await sleep(500);

await page.evaluate((dir, dockAt) => {
  const { E } = window.__pp;
  const d = structuredClone(E.useEditor.getState().deck);
  const s1 = d.slides[0];
  const t = s1.elements[0];
  // a window-like card: rounded rect with a gradient and a title
  const win = {
    ...structuredClone(t), id: 'win', type: 'shape', shape: 'roundRect', adj: 0.06, x: 560, y: 200, w: 800, h: 520,
    fill: { type: 'gradient', kind: 'linear', angle: 160, stops: [{ offset: 0, color: '#5ac8fa' }, { offset: 1, color: '#5856d6' }] },
    stroke: null, shadow: { color: 'rgba(0,0,0,0.35)', blur: 40, x: 0, y: 16 },
    text: { ...t.text, html: '<p>Window</p>', style: { ...t.text.style, color: '#ffffff', fontSize: 96, align: 'center' }, vAlign: 'middle', padding: [8, 12, 8, 12], autofit: 'none' },
  };
  s1.elements = [win];
  s1.animations = [
    { id: 'g1', elementId: 'win', kind: 'exit', effect: 'genieOut', trigger: 'click', delay: 0, duration: 1600, direction: dir, dockAt: +dockAt },
    { id: 'g2', elementId: 'win', kind: 'entrance', effect: 'genie', trigger: 'click', delay: 0, duration: 1600, direction: dir, dockAt: +dockAt },
  ];
  d.slides = [s1];
  E.useEditor.setState({ deck: d, slideId: s1.id });
}, dir, dockAt);
await sleep(300);
await page.keyboard.down('Control'); await page.keyboard.press('Enter'); await page.keyboard.up('Control');
await sleep(1500);
for (const phase of ['out', 'in']) {
  await page.keyboard.press('ArrowRight');
  const t0 = Date.now();
  for (const at of [300, 650, 1000, 1300]) {
    await sleep(Math.max(0, at - (Date.now() - t0)));
    await page.screenshot({ path: `${out}/genie-${phase}-${at}.png` });
  }
  await sleep(900);
  const strips = await page.evaluate(() => document.querySelectorAll('.genie-strip').length);
  await page.screenshot({ path: `${out}/genie-${phase}-end.png` });
  console.log(`${phase}: leftover strips after finish = ${strips}`);
}
if (errs.length) console.log('errors:', errs.join('\n'));
await browser.close();
