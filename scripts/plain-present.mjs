// Presenting is plain by default: Present on a shared link and Play in the editor go straight to full
// screen in one click, with no presenter view, no second window and no controls over the slide until
// the mouse goes to the bottom middle. Presenter view is still there when asked for.
// Usage: node scripts/plain-present.mjs [outdir] [baseURL=http://localhost:4173/]   (`vite preview`)
import puppeteer from 'puppeteer-core';
const out = process.argv[2] || '/tmp', base = process.argv[3] || 'http://localhost:4173/';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let fails = 0;
const check = (ok, msg) => { console.log((ok ? 'ok   ' : 'FAIL ') + msg); if (!ok) fails++; };
const browser = await puppeteer.launch({ executablePath: '/usr/bin/google-chrome', headless: 'new', args: ['--no-sandbox', '--disable-gpu'] });
const page = await browser.newPage();
await page.setViewport({ width: 1280, height: 720 });
page.on('pageerror', (e) => check(false, 'page error: ' + e.message));
const st = () => page.evaluate(() => {
  const c = document.querySelector('.player-controls');
  return { show: !!document.querySelector('.slideshow'), presenter: !!document.querySelector('.presenter'), fs: !!document.fullscreenElement, bar: c ? Number(getComputedStyle(c).opacity) : null, count: c?.textContent };
});
const plain = async (name) => {
  await page.waitForSelector('.slideshow .player-layer', { timeout: 20000 }); await sleep(800);
  let s = await st();
  check(s.show && s.fs && !s.presenter && (await browser.pages()).filter((p) => p.url().startsWith('http')).length === 1, `${name}: full screen, no presenter view, no second window (${JSON.stringify(s)})`);
  check(s.bar === 0, `${name}: no controls at the start`);
  await page.screenshot({ path: `${out}/${name}.png` });
  await page.mouse.move(500, 300); await page.mouse.move(640, 360); await sleep(500);
  check((await st()).bar === 0, `${name}: moving the mouse over the slide shows no controls`);
  await page.mouse.move(640, 690); await sleep(500);
  check((await st()).bar === 1, `${name}: controls appear at the bottom middle`);
  await page.click('.player-controls button[title^="Next"]'); await sleep(2500);
  const before = s.count; s = await st();
  check(s.count !== before, `${name}: Next works (${before} → ${s.count})`);
  await sleep(1000);
  check((await st()).bar === 0, `${name}: they go away again`);
  await page.keyboard.press('Space'); await sleep(1500);
  check((await st()).show, `${name}: Space moves on`);
  await page.keyboard.press('Escape'); await sleep(800);
  s = await st();
  check(!s.show && !s.fs, `${name}: Esc ends the show`);
};
await page.goto(base + '?qa', { waitUntil: 'networkidle0' });
await page.waitForSelector('.doc-card.tour', { timeout: 30000 });
await page.click('.doc-card.tour');
await page.waitForSelector('.tb-item[title="Play"]'); await sleep(1000);
await page.screenshot({ path: `${out}/editor.png` });
await page.click('.tb-item[title="Play"]');
await plain('editor-play');
await page.click('.tb-more'); await sleep(300);
check(await page.evaluate(() => document.body.innerText.includes('Play with Presenter View')), 'the arrow beside Play still offers presenter view');
await page.screenshot({ path: `${out}/menu.png` });
await page.goto('about:blank');
const link = process.argv[4] || base + '#/p/screen-test';
await page.goto(link, { waitUntil: 'networkidle0' });
if (!(await page.$('.pub-actions'))) await page.goto(base + 'p/screen-test', { waitUntil: 'networkidle0' });
await page.waitForSelector('.pub-actions .btn.primary', { timeout: 60000 });
await page.screenshot({ path: `${out}/shared.png` });
check((await page.$eval('.pub-actions .btn.primary', (b) => b.textContent.trim())) === 'Present', 'shared link: the main button is Present');
await page.click('.pub-actions .btn.primary');
await plain('shared-present');
await page.click('.pub-actions [aria-label="Presenter view"]'); await sleep(2000);
check((await st()).presenter, 'shared link: presenter view opens when asked for');
await browser.close();
console.log(fails ? `${fails} failed` : 'all ok');
process.exit(fails ? 1 : 0);
