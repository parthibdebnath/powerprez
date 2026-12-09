// A video on a slide going full screen and back must not end the show, and an online video shows no tooltip.
// Usage: node scripts/video-fullscreen.mjs [outdir] [baseURL]   (needs `npm run dev`; add ?qa to a production URL)
import puppeteer from 'puppeteer-core';
const [out = '.', base = 'http://localhost:5173/'] = process.argv.slice(2);
const browser = await puppeteer.launch({ executablePath: '/usr/bin/google-chrome', headless: 'new', args: ['--no-sandbox', '--disable-gpu'] });
const page = await browser.newPage();
await page.setViewport({ width: 1440, height: 900 });
const errs = []; page.on('pageerror', (e) => errs.push(e.message));
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let fails = 0;
const check = (ok, msg, got) => { console.log((ok ? 'ok   ' : 'FAIL ') + msg + (ok ? '' : '  → ' + JSON.stringify(got))); if (!ok) fails++; };
await page.goto(base, { waitUntil: 'networkidle0' });
await page.waitForSelector('.theme-card'); await page.click('.theme-card');
await page.waitForFunction(() => !!window.__pp); await sleep(500);
await page.evaluate(async () => {
  const { C, E } = window.__pp;
  await C.insertEmbed('https://www.youtube.com/watch?v=dQw4w9WgXcQ');
  const d = structuredClone(E.useEditor.getState().deck);
  d.slides.push({ ...structuredClone(d.slides[0]), id: 'second' });
  E.useEditor.setState({ deck: d, selection: [], editingId: null });
});
await sleep(300);
const start = async () => {
  await page.keyboard.down('Control'); await page.keyboard.press('Enter'); await page.keyboard.up('Control');
  await page.waitForSelector('.slideshow iframe'); await sleep(800);
};
const state = () => page.evaluate(() => ({ show: !!document.querySelector('.slideshow'), fs: document.fullscreenElement?.tagName ?? null }));
await start();
const f = await page.evaluate(() => { const i = document.querySelector('.slideshow iframe'); return { title: i.getAttribute('title'), label: i.getAttribute('aria-label') }; });
check(!f.title && f.label, 'the online video has a label but no hover tooltip', f);
check((await state()).fs === 'HTML', 'the show starts full screen', await state());

// Full screen for the video (as its own full-screen button does), then Esc
await page.evaluate(() => { const b = document.createElement('button'); b.id = 'vfs'; b.style.cssText = 'position:fixed;left:0;top:0;z-index:99999;width:30px;height:30px'; b.onclick = (e) => { e.stopPropagation(); document.querySelector('.slideshow iframe').requestFullscreen(); }; document.body.append(b); });
await page.click('#vfs'); await sleep(600);
check((await state()).fs === 'IFRAME', 'the video goes full screen', await state());
await page.keyboard.press('Escape'); await sleep(800);
let s = await state();
check(s.show && s.fs === 'HTML', 'Esc on a full-screen video goes back to the full-screen slide', s);

// The browser taking the whole page out of full screen along with the video (as Esc or the
// player's own button can): the show carries on and asks for full screen again.
await page.evaluate(() => {
  const vid = document.querySelector('.slideshow iframe');
  window.__asked = 0;
  const real = Element.prototype.requestFullscreen;
  Element.prototype.requestFullscreen = function () { window.__asked++; return real.call(this); };
  let el = vid;
  Object.defineProperty(document, 'fullscreenElement', { configurable: true, get: () => el });
  document.dispatchEvent(new Event('fullscreenchange'));
  el = null;
  document.dispatchEvent(new Event('fullscreenchange'));
  delete document.fullscreenElement;
});
await sleep(800);
s = await state();
const asked = await page.evaluate(() => window.__asked);
check(s.show && asked > 0, 'a video leaving full screen with the page keeps the show going and asks for full screen again', { ...s, asked });
await page.keyboard.press('ArrowRight'); await sleep(1500);
check(await page.$('.slideshow'), 'the show still moves on afterwards', null);

// Browsers that don't let the show keep Esc (Safari, Firefox): the video's exit reaches the page as
// the page leaving full screen, a moment later and with the video still focused.
await page.evaluate(() => {
  if (navigator.keyboard) navigator.keyboard.lock = () => Promise.reject(new Error('not supported'));
  const vid = document.querySelector('.slideshow iframe');
  vid.setAttribute('tabindex', '0'); vid.focus();
  let el = vid;
  Object.defineProperty(document, 'fullscreenElement', { configurable: true, get: () => el });
  document.dispatchEvent(new Event('fullscreenchange'));
  el = document.documentElement; document.dispatchEvent(new Event('fullscreenchange'));
});
await sleep(1500);
await page.evaluate(() => {
  let el = null;
  Object.defineProperty(document, 'fullscreenElement', { configurable: true, get: () => el });
  document.dispatchEvent(new Event('fullscreenchange'));
  delete document.fullscreenElement;
  document.activeElement?.blur();
});
await sleep(800);
await page.keyboard.press('ArrowLeft'); await sleep(1500);
check(!!(await page.$('.slideshow')), 'without the Esc lock, a video leaving full screen with the page still keeps the show going', await state());

// A real Esc on the slide still ends the show
await page.keyboard.press('Escape'); await sleep(800);
check(!(await page.$('.slideshow')), 'Esc on the slide still ends the show', await state());
check(!errs.length, 'no page errors', errs);
console.log(fails ? `${fails} failed` : 'all good');
await browser.close(); process.exit(fails ? 1 : 0);
