// Presenter view drives the audience window: clicking an interactive object (zoom link)
// in the presenter's slide must replay in the audience window, then → returns both.
// Also checks the Letters Focus build mid-way (blur on inline letter spans).
import puppeteer from 'puppeteer-core';
const out = process.argv[2] || '.';
const browser = await puppeteer.launch({ executablePath: '/usr/bin/google-chrome', headless: 'new', args: ['--no-sandbox', '--disable-gpu'] });
const page = await browser.newPage();
await page.setViewport({ width: 1440, height: 860 });
const logs = [];
const hook = (p, tag) => { p.on('pageerror', (e) => logs.push(`[${tag} pageerror] ${e.message}`)); p.on('console', (m) => { if (m.type() === 'error') logs.push(`[${tag}] ${m.text()}`); }); };
hook(page, 'presenter');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let fails = 0;
const check = (ok, msg) => { console.log((ok ? 'ok   ' : 'FAIL ') + msg); if (!ok) fails++; };
await page.goto('http://localhost:5173/', { waitUntil: 'networkidle0' });
await page.click('.doc-card.tour.interactive');
await page.waitForSelector('.canvas-slide');
await sleep(800);
// go to the menu slide (index 1) in the editor, then play with presenter view
await page.evaluate(() => { const { E } = window.__pp; const st = E.useEditor.getState(); E.useEditor.setState({ slideId: st.deck.slides[1].id }); });
await sleep(300);
const popup = new Promise((res) => browser.once('targetcreated', async (t) => res(await t.page())));
await page.keyboard.down('Control'); await page.keyboard.down('Alt'); await page.keyboard.press('Enter'); await page.keyboard.up('Alt'); await page.keyboard.up('Control');
const aud = await popup;
hook(aud, 'audience');
await aud.setViewport({ width: 1280, height: 720 });
await sleep(3000);
const audText = () => aud.evaluate(() => {
  const layers = [...document.querySelectorAll('.player-layer')].filter((l) => !l.classList.contains('player-prefetch') && getComputedStyle(l).visibility !== 'hidden');
  return layers.map((l) => l.textContent.slice(0, 30)).join(' | ');
});
check((await audText()).includes('Choose a path'), 'audience shows the menu');
const card = await page.evaluate(() => {
  const n = [...document.querySelectorAll('.pv-stage [data-el]')].find((x) => x.textContent.trim() === 'Click Lab');
  const r = n.getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
});
await page.mouse.move(card.x, card.y, { steps: 3 });
await sleep(400);
const capVis = await aud.evaluate(() => {
  const n = [...document.querySelectorAll('[data-el]')].find((x) => x.textContent.trim().startsWith('Toggles'));
  return n && getComputedStyle(n).visibility;
});
check(capVis === 'visible', `hover in presenter view reveals the caption in the audience window (${capVis})`);
await page.mouse.click(card.x, card.y);
await sleep(400);
await aud.screenshot({ path: `${out}/p1-audience-zoom-mid.png` });
await sleep(1300);
check((await audText()).includes('Click Lab'), 'audience followed the zoom link into Click Lab');
check(await page.evaluate(() => document.querySelector('.pv-label')?.textContent.includes('Slide 4')), 'presenter is on slide 4');
await page.screenshot({ path: `${out}/p2-presenter.png` });
// presenter clicks the question → audience answer appears
const q = await page.evaluate(() => {
  const n = [...document.querySelectorAll('.pv-stage [data-el]')].find((x) => x.textContent.trim().startsWith('What does'));
  const r = n.getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
});
await page.mouse.click(q.x, q.y);
await sleep(700);
const ans = await aud.evaluate(() => { const n = [...document.querySelectorAll('[data-el]')].find((x) => x.textContent.trim().startsWith('Clicking the question')); return n && getComputedStyle(n).visibility; });
check(ans === 'visible', 'click reaction mirrored to the audience');
await page.keyboard.press('ArrowRight');
await sleep(1600);
check((await audText()).includes('Choose a path'), 'end of branch returns the audience to the menu');
await page.keyboard.press('ArrowRight');
await sleep(500);
await sleep(400);
await aud.screenshot({ path: `${out}/p3-letters-blur-mid.png` });
const blurred = await aud.evaluate(() => [...document.querySelectorAll('.lt')].some((s) => /blur\((?!0)/.test(getComputedStyle(s).filter)));
check(blurred, 'Letters Focus blurs individual letters');
await sleep(2500);
check((await audText()).includes('Make it yours'), 'audience reaches the last slide');
console.log(fails ? `${fails} failed` : 'all checks passed');
console.log(logs.join('\n'));
await browser.close();
process.exit(fails ? 1 : 0);
