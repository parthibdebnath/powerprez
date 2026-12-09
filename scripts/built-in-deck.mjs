// Built-in presentations (public/decks/<id>): a home screen card opens a view-only player that
// shows every slide with its pictures. With `thumb`, also saves the card picture from slide 1.
// Usage: node scripts/built-in-deck.mjs [outdir] [baseURL] [id] [thumb]   (needs `npm run dev`, or any deployed site)
import puppeteer from 'puppeteer-core';
const [out = '.', base = 'http://localhost:5173/', id = 'crispr', thumb] = process.argv.slice(2);
const browser = await puppeteer.launch({ executablePath: '/usr/bin/google-chrome', headless: 'new', args: ['--no-sandbox', '--disable-gpu', '--autoplay-policy=no-user-gesture-required'] });
const page = await browser.newPage();
await page.setViewport({ width: 1440, height: 900 });
const errs = []; page.on('pageerror', (e) => errs.push(e.message));
const bad = []; page.on('response', (r) => { if (r.status() >= 400 && r.url().includes('/decks/')) bad.push(r.status() + ' ' + r.url()); });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let fails = 0;
const check = (ok, msg, got) => { console.log((ok ? 'ok   ' : 'FAIL ') + msg + (ok ? '' : '  → ' + JSON.stringify(got))); if (!ok) fails++; };

await page.goto(base, { waitUntil: 'networkidle0' });
await page.waitForSelector('.home');
const card = await page.$('.doc-card.built-in');
check(!!card, 'the home screen has the presentation card', null);
if (!thumb) {
  const img = await page.$eval('.doc-card.built-in img', (i) => ({ ok: i.complete && i.naturalWidth > 0 })).catch(() => null);
  check(img?.ok, 'its picture shows', img);
}
await card.click();
await page.waitForSelector('.pub-frame .player-stage', { timeout: 60000 });
check(new URL(page.url()).pathname.endsWith(`/p/${id}`), 'it opens the view-only player at /p/' + id, page.url());
await sleep(2000);
if (thumb) {
  const el = await page.$('.pub-frame');
  await el.screenshot({ path: `${out}/thumb-full.png` });
  console.log('saved', `${out}/thumb-full.png`);
}
const head = await page.evaluate(() => ({ title: document.title, buttons: [...document.querySelectorAll('.pub-actions button')].map((b) => b.textContent.trim() || b.getAttribute('aria-label')) }));
check(!head.buttons.some((b) => /download|edit/i.test(b)), 'no Download or Edit button', head);
const total = await page.$eval('.pub-goto', (n) => Number((/of (\d+)/.exec(n.textContent) || [])[1]));
// Step through the whole show: every picture on each slide must load.
const broken = new Set();
let steps = 0;
for (; steps < 400; steps++) {
  const imgs = await page.$$eval('.pub-frame img', (xs) => xs.filter((i) => i.complete && i.naturalWidth === 0 && i.getAttribute('src')).map((i) => i.getAttribute('src').slice(0, 60)));
  imgs.forEach((s) => broken.add(s));
  await page.keyboard.press('ArrowRight'); await sleep(900);
  if (await page.$('.player-end, .show-end')) break;
}
check(!broken.size, 'every picture loads', [...broken]);
check(!bad.length, 'no missing files', bad);
console.log(`     stepped ${steps} times through ${total} slides`);
// The slide box: jump to a slide, present from there, come back to the same place
{
  const q = await browser.newPage(); await q.setViewport({ width: 1440, height: 900 });
  q.on('pageerror', (e) => errs.push('[goto] ' + e.message));
  await q.goto(new URL(`p/${id}`, base).href, { waitUntil: 'networkidle0' });
  await q.waitForSelector('.pub-frame .player-stage', { timeout: 60000 }); await sleep(1000);
  const box = () => q.$eval('.pub-goto input', (i) => i.value);
  check(await box() === '1', 'the slide box starts at 1', await box());
  const n = Math.min(total, 12);
  await q.click('.pub-goto input'); await q.keyboard.type(String(n)); await q.keyboard.press('Enter'); await sleep(1500);
  check(await box() === String(n), `typing ${n} and Return goes to slide ${n}`, await box());
  await q.keyboard.press('ArrowRight'); await sleep(300); await q.keyboard.press('ArrowRight'); await sleep(1500);
  const here = Number(await box());
  check(here > n, 'arrow keys still move on after using the box', here);
  await q.click('.pub-actions .btn.primary'); await sleep(1500);
  const showSlide = await q.evaluate(() => document.querySelector('.slideshow .player-stage')?.getAttribute('data-slide-index'));
  await q.keyboard.press('ArrowRight'); await sleep(300); await q.keyboard.press('ArrowRight'); await sleep(1500);
  await q.keyboard.press('Escape'); await sleep(1200);
  const after = Number(await box());
  check(!(await q.$('.slideshow')) && after >= here, 'the show starts where you were and you come back where it ended, not to slide 1', { here, after, showSlide });
  await q.click('.pub-goto input'); await q.keyboard.type('999'); await q.keyboard.press('Enter'); await sleep(1500);
  check(await box() === String(total), 'a number past the end goes to the last slide', await box());
  await q.close();
}
// A fresh visitor opening the link directly, presenting full screen
const ctx = await browser.createBrowserContext();
const v = await ctx.newPage(); await v.setViewport({ width: 1280, height: 800 });
v.on('pageerror', (e) => errs.push('[visitor] ' + e.message));
await v.goto(new URL(`p/${id}`, base).href, { waitUntil: 'networkidle0' });
await v.waitForSelector('.pub-frame .player-stage', { timeout: 60000 });
await v.click('.pub-actions .btn.primary'); await sleep(1500);
check(!!(await v.$('.slideshow')), 'a visitor with only the link can present it', null);
await v.keyboard.press('ArrowRight'); await sleep(1200);
await v.keyboard.press('Escape'); await sleep(800);
check(!(await v.$('.slideshow')) && !!(await v.$('.pub-frame')), 'Esc returns to the viewer, not an editor', v.url());
check(!errs.length, 'no page errors', errs);
console.log(fails ? `${fails} failed` : 'all good');
await browser.close(); process.exit(fails ? 1 : 0);
