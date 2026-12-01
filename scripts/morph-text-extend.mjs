// Morph by Objects from "wordone" to "wordone - wordtwo" in two separately created text boxes:
// "wordone" should glide (fully visible) while only " - wordtwo" fades in.
// Usage: node scripts/morph-text-extend.mjs [outdir] [fromText] [toText] [same|separate] (dev server on 5173)
import puppeteer from 'puppeteer-core';
const [out, fromText = 'wordone', toText = 'wordone - wordtwo', ident = 'separate'] = process.argv.slice(2);
const browser = await puppeteer.launch({ executablePath: '/usr/bin/google-chrome', headless: 'new', args: ['--no-sandbox', '--disable-gpu'] });
const page = await browser.newPage();
await page.setViewport({ width: 1280, height: 720 });
const errs = [];
page.on('pageerror', (e) => errs.push(e.message));
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
await page.goto('http://localhost:5173/', { waitUntil: 'networkidle0' });
await page.click('.theme-card'); await page.waitForSelector('.canvas-slide'); await sleep(500);

await page.evaluate((fromText, toText, ident) => {
  const { E } = window.__pp;
  const d = structuredClone(E.useEditor.getState().deck);
  const s1 = d.slides[0];
  const t = structuredClone(s1.elements[0]);
  s1.elements = [{ ...t, id: 'boxA', text: { ...t.text, html: `<p>${fromText}</p>` } }];
  const s2 = { ...structuredClone(s1), id: 's2', transition: { ...s1.transition, type: 'morph', morphMode: 'objects', duration: 2000 } };
  s2.elements = [{ ...t, id: ident === 'same' ? 'boxA' : 'boxB', y: t.y + 120, text: { ...t.text, html: `<p>${toText}</p>` } }]; // 'separate': different id
  d.slides = [s1, s2];
  E.useEditor.setState({ deck: d, slideId: s1.id });
}, fromText, toText, ident);
await sleep(300);
await page.keyboard.down('Control'); await page.keyboard.press('Enter'); await page.keyboard.up('Control');
await sleep(1500);
await page.keyboard.press('ArrowRight');
const t0 = Date.now();
const lines = [];
for (let i = 0; i < 7; i++) {
  await sleep(280);
  const toks = await page.evaluate(() => [...document.querySelectorAll('.mo-tok')].map((n) => {
    const m = /translate\(([-\d.]+)px/.exec(n.style.transform);
    return `${n.textContent}[x=${m ? Math.round(+m[1]) : '?'} o=${(+getComputedStyle(n).opacity).toFixed(2)}]`;
  }).join(''));
  const fades = await page.evaluate(() => document.querySelectorAll('.mo-item .tb').length);
  lines.push(`${Date.now() - t0}ms  tokens: ${toks || '(none)'}  text-layers: ${fades}`);
  if (out && i === 3) await page.screenshot({ path: `${out}/morph-extend-mid.png` });
}
console.log(lines.join('\n'));
if (errs.length) console.log('errors:', errs.join('\n'));
await browser.close();
