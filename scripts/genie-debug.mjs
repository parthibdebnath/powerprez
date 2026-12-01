// Debug helper: captures the Genie raster for the test window and reports geometry.
// Usage: node scripts/genie-debug.mjs <outdir> (dev server on 5173)
import puppeteer from 'puppeteer-core';
import { writeFileSync } from 'node:fs';
const [out] = process.argv.slice(2);
const browser = await puppeteer.launch({ executablePath: '/usr/bin/google-chrome', headless: 'new', args: ['--no-sandbox', '--disable-gpu'] });
const page = await browser.newPage();
await page.setViewport({ width: 1280, height: 720 });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
await page.goto('http://localhost:5173/', { waitUntil: 'networkidle0' });
await page.click('.theme-card'); await page.waitForSelector('.canvas-slide'); await sleep(500);
await page.evaluate(() => {
  const { E } = window.__pp;
  const d = structuredClone(E.useEditor.getState().deck);
  const s1 = d.slides[0]; const t = s1.elements[0];
  s1.elements = [{ ...structuredClone(t), id: 'win', type: 'shape', shape: 'roundRect', adj: 0.06, x: 560, y: 200, w: 800, h: 520,
    fill: { type: 'gradient', kind: 'linear', angle: 160, stops: [{ offset: 0, color: '#5ac8fa' }, { offset: 1, color: '#5856d6' }] }, stroke: null,
    shadow: { color: 'rgba(0,0,0,0.35)', blur: 40, x: 0, y: 16 },
    text: { ...t.text, html: '<p>Window</p>', style: { ...t.text.style, color: '#ffffff', fontSize: 96, align: 'center' }, vAlign: 'middle', padding: [8, 12, 8, 12], autofit: 'none' } }];
  s1.animations = [];
  d.slides = [s1];
  E.useEditor.setState({ deck: d, slideId: s1.id });
});
await sleep(300);
await page.keyboard.down('Control'); await page.keyboard.press('Enter'); await page.keyboard.up('Control');
await sleep(1500);
const info = await page.evaluate(async () => {
  const node = document.querySelector('.player-layer:not(.player-prefetch) [data-el="win"]');
  const { prepareGenie } = await import('/src/engine/genie.ts');
  const { E } = window.__pp;
  const el = E.useEditor.getState().deck.slides[0].elements[0];
  const r = await prepareGenie(node, el);
  const chain = []; for (let n = node; n && !n.classList.contains('slide'); n = n.offsetParent) chain.push(`${n.className}@${n.offsetLeft},${n.offsetTop}`);
  return { chain, offsetParent: node.offsetParent?.className, k: r?.k, pad: r?.pad, size: r && [r.canvas.width, r.canvas.height], png: r?.canvas.toDataURL('image/png') };
});
const { png, ...rest } = info;
console.log(JSON.stringify(rest, null, 1));
if (png) writeFileSync(`${out}/genie-raster.png`, Buffer.from(png.split(',')[1], 'base64'));
await browser.close();
