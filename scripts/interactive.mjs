// Interactive Tour end-to-end: hover + click reactions, zoom links into skipped branch
// slides, Back / return-at-end, new builds and transitions. Screenshots go to argv[2].
// Run `npm run dev` first (port 5173), or pass a base URL as argv[3].
import puppeteer from 'puppeteer-core';
const out = process.argv[2] || '.';
const base = process.argv[3] || 'http://localhost:5173/';
const browser = await puppeteer.launch({ executablePath: '/usr/bin/google-chrome', headless: 'new', args: ['--no-sandbox', '--disable-gpu'] });
const page = await browser.newPage();
await page.setViewport({ width: 1280, height: 720 });
const logs = [];
page.on('pageerror', (e) => logs.push('[pageerror] ' + e.message));
page.on('console', (m) => { if (m.type() === 'error' || m.type() === 'warn') logs.push(`[${m.type()}] ${m.text()}`); });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let fails = 0;
const check = (ok, msg) => { console.log((ok ? 'ok   ' : 'FAIL ') + msg); if (!ok) fails++; };
const shot = (name) => page.screenshot({ path: `${out}/${name}.png` });
const count = () => page.evaluate(() => document.querySelector('.pc-count')?.textContent?.trim());
/** Centre (client px) of the live slide's object whose text includes `txt`. */
const centerOf = (txt) => page.evaluate((t) => {
  const layer = [...document.querySelectorAll('.player .player-layer')].find((l) => getComputedStyle(l).visibility !== 'hidden' && !l.classList.contains('player-prefetch'));
  const n = [...(layer?.querySelectorAll('[data-el]') || [])].find((x) => x.textContent.trim().startsWith(t) && !x.querySelector('[data-el]'));
  if (!n) return null;
  const r = n.getBoundingClientRect();
  return { x: r.left + r.width / 2, y: r.top + r.height / 2, w: r.width, h: r.height, id: n.dataset.el };
}, txt);
const nodeState = (id) => page.evaluate((i) => {
  const n = [...document.querySelectorAll(`.player [data-el="${i}"]`)].pop();
  if (!n) return null;
  const cs = getComputedStyle(n);
  return { vis: cs.visibility, op: cs.opacity, tf: cs.transform, filter: cs.filter, inline: n.style.transform, anims: n.getAnimations().length };
}, id);

await page.goto(base, { waitUntil: 'networkidle0' });
await page.click('.doc-card.tour.interactive');
await page.waitForSelector('.canvas-slide');
await sleep(1000);
// Inspector: select the Start button, open Animate
const hasHook = await page.evaluate(() => !!window.__pp); // dev builds only
if (hasHook) await page.evaluate(() => {
  const { E } = window.__pp;
  const st = E.useEditor.getState();
  const s = st.deck.slides[0];
  const start = s.elements.find((e) => e.name === 'Start');
  E.useEditor.setState({ selection: [start.id], inspector: 'animate' });
});
await sleep(600);
await shot('i00-inspector');
await page.evaluate(() => document.querySelector('.inspector .insp-scroll')?.scrollTo(0, 99999));
await sleep(300);
await shot('i01-inspector-interactivity');

// Play from the start
await page.keyboard.down('Control'); await page.keyboard.down('Shift'); await page.keyboard.press('Enter'); await page.keyboard.up('Shift'); await page.keyboard.up('Control');
await sleep(800);
await shot('i02-title-building');
await sleep(4200);
await shot('i03-title');
check((await count()) === '1 / 6', 'starts on slide 1');

// Hover Start → lift + glow; leave → reverses
const start = await centerOf('Start');
check(!!start, 'start button found');
await page.mouse.move(start.x, start.y, { steps: 4 });
await sleep(500);
let st = await nodeState(start.id);
check(st.anims >= 2 && /drop-shadow/.test(st.filter), `hover start: lift+glow running (anims=${st.anims}, filter=${st.filter.slice(0, 40)})`);
await shot('i04-hover-start');
// orb 3D tilt follows the pointer
const orb = await page.evaluate(() => {
  const layer = [...document.querySelectorAll('.player .player-layer')].find((l) => !l.classList.contains('player-prefetch'));
  const n = [...layer.querySelectorAll('[data-el]')].find((x) => !x.textContent.trim());
  const r = n.getBoundingClientRect(); return { x: r.left + r.width * 0.8, y: r.top + r.height * 0.25, id: n.dataset.el };
});
await page.mouse.move(orb.x, orb.y, { steps: 6 });
await sleep(700);
st = await nodeState(orb.id);
check(/rotateX/.test(st.inline), `orb tilts toward pointer (${st.inline.slice(0, 60)})`);
await shot('i05-orb-tilt');
st = await nodeState(start.id);
await sleep(400);
st = await nodeState(start.id);
check(!/drop-shadow\(rgb.*\d{2}px/.test(st.filter) || st.filter === 'none', `start button settles after leave (filter=${st.filter.slice(0, 50)})`);
await page.mouse.move(20, 20, { steps: 3 });
await sleep(900);
st = await nodeState(orb.id);
check(!/rotateX/.test(st.inline), 'orb tilt resets after leave');

// Click orb (one-shot) must not advance
await page.mouse.click(orb.x, orb.y);
await sleep(300);
check((await count()) === '1 / 6', 'clicking an object with a click effect does not advance');
await sleep(800);

// Click Start → next slide (menu, Zoom Through)
await page.mouse.click(start.x, start.y);
await sleep(1000);
await sleep(600);
check((await count()) === '2 / 6', 'Start button link goes to the menu');
await sleep(800);
await shot('i06-menu');

// Hover a card: lift + caption revealed
const c1 = await centerOf('Hover Lab');
const cap1 = await centerOf('Twelve hover');
check(!!c1 && !!cap1, 'menu card and caption found');
st = await nodeState(cap1.id);
check(st.vis === 'hidden', 'caption starts hidden');
await page.mouse.move(c1.x, c1.y, { steps: 4 });
await sleep(500);
st = await nodeState(cap1.id);
check(st.vis === 'visible' && Number(st.op) > 0.9, `caption revealed on hover (vis=${st.vis} op=${st.op})`);
await shot('i07-menu-hover');
await page.mouse.move(c1.x + 600, 40, { steps: 4 });
await sleep(600);
st = await nodeState(cap1.id);
check(st.vis === 'hidden', 'caption hides again when the pointer leaves');

// Click card → zoom into skipped slide 3
await page.mouse.move(c1.x, c1.y, { steps: 2 });
await page.mouse.click(c1.x, c1.y);
await sleep(380);
await shot('i08-zoom-in-mid');
await sleep(1200);
check((await count()) === '3 / 6', 'card zooms into the skipped Hover Lab slide');
await shot('i09-hover-lab');
// hover a few lab tiles
for (const [name, file] of [['Spotlight', 'i10-spotlight'], ['3D Tilt', 'i11-tilt3d'], ['Turn 3D', 'i12-turn3d'], ['Glow', 'i13-glow']]) {
  const t = await centerOf(name);
  if (!t) { check(false, `tile ${name} found`); continue; }
  await page.mouse.move(t.x + t.w * 0.3, t.y - t.h * 0.3, { steps: 5 });
  await sleep(600);
  await shot(file);
}
const tilt = await centerOf('3D Tilt');
await page.mouse.move(tilt.x + tilt.w * 0.4, tilt.y + tilt.h * 0.4, { steps: 5 });
await sleep(600);
st = await nodeState(tilt.id);
check(/rotateX/.test(st.inline), '3D Tilt tile follows pointer');
await page.mouse.move(10, 700, { steps: 3 });
await sleep(800);

// → at the end of a branch returns to the menu (zoom out)
await page.keyboard.press('ArrowRight');
await sleep(400);
await shot('i14-zoom-out-mid');
await sleep(1100);
check((await count()) === '2 / 6', 'branch returns to the menu when finished');

// Click Lab
const c2 = await centerOf('Click Lab');
await page.mouse.click(c2.x, c2.y);
await sleep(1500);
check((await count()) === '4 / 6', 'second card goes to Click Lab');
const q = await centerOf('What does');
const ans = await centerOf('Clicking the question');
check((await nodeState(ans.id)).vis === 'hidden', 'answer starts hidden');
await page.mouse.click(q.x, q.y);
await sleep(600);
st = await nodeState(ans.id);
check(st.vis === 'visible' && Number(st.op) > 0.9, 'click toggles answer on');
await shot('i15-click-reveal');
await page.mouse.click(q.x, q.y);
await sleep(700);
check((await nodeState(ans.id)).vis === 'hidden', 'second click toggles answer off');
const mv = await centerOf('Move the dot');
const dot = await page.evaluate(() => {
  const layer = [...document.querySelectorAll('.player .player-layer')].find((l) => !l.classList.contains('player-prefetch') && l.textContent.includes('Move the dot'));
  const n = [...layer.querySelectorAll('[data-el]')].filter((x) => !x.textContent.trim()).pop();
  return { id: n.dataset.el, x: n.getBoundingClientRect().left };
});
await page.mouse.click(mv.x, mv.y);
await sleep(900);
const dx = await page.evaluate((i) => [...document.querySelectorAll(`.player [data-el="${i}"]`)].pop().getBoundingClientRect().left, dot.id);
check(dx - dot.x > 100, `move button moves another object (${Math.round(dx - dot.x)}px)`);
const gear = await centerOf('');
void gear;
const shake = await centerOf('Shake me');
await page.mouse.click(shake.x, shake.y);
await sleep(200);
await shot('i16-click-lab');
await sleep(800);
check((await count()) === '4 / 6', 'clicks in Click Lab never advance the slide');
// ← on a linked slide goes back along the link
await page.keyboard.press('ArrowLeft');
await sleep(1500);
check((await count()) === '2 / 6', '← returns to the menu');

// Builds branch
const c3 = await centerOf('New Builds');
await page.mouse.click(c3.x, c3.y);
await sleep(1500);
check((await count()) === '5 / 6', 'third card goes to New Builds');
const names = ['letters', 'glitch', 'flicker', 'flip', 'unfold'];
for (let i = 0; i < names.length; i++) {
  await page.mouse.click(1200, 690); // empty area → next build
  await sleep(i === 0 ? 450 : 300);
  await shot(`i17-build-${i}-${names[i]}-mid`);
  await sleep(1300);
}
await shot('i18-builds-done');
const letters = await page.evaluate(() => document.querySelectorAll('.player .lt').length);
check(letters === 0, 'letter spans are removed after the build');
await page.keyboard.press('ArrowRight');
await sleep(1500);
check((await count()) === '2 / 6', 'builds branch returns to the menu');

// Linear order skips the branch slides
await page.keyboard.press('ArrowRight');
await sleep(350);
await shot('i19-glitch-transition-mid');
await sleep(2200);
check((await count()) === '6 / 6', 'menu → end slide skips the skipped branch slides');
await shot('i20-end');

console.log(fails ? `${fails} check(s) failed` : 'all checks passed');
console.log(logs.join('\n'));
await browser.close();
process.exit(fails ? 1 : 0);
