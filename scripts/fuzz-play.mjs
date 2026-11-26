// Slideshow fuzz: hammer the player with keys mid-transition / mid-build. Usage: node scripts/fuzz-play.mjs [presses] [seed]
import puppeteer from 'puppeteer-core';
const N = Number(process.argv[2] || 400), SEED = Number(process.argv[3] || 1);
const browser = await puppeteer.launch({ executablePath: '/usr/bin/google-chrome', headless: 'new', args: ['--no-sandbox', '--disable-gpu'] });
const page = await browser.newPage();
await page.setViewport({ width: 1280, height: 720 });
const errors = [];
page.on('pageerror', (e) => errors.push('[pageerror] ' + e.message + '\n' + (e.stack || '').split('\n').slice(0, 5).join('\n')));
page.on('console', (m) => { if (m.type() === 'error') errors.push('[console] ' + m.text()); });
await page.goto('http://localhost:5173/__test', { waitUntil: 'networkidle0' });
await new Promise((r) => setTimeout(r, 800));
let seed = SEED;
const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
const keys = ['ArrowRight', 'ArrowRight', 'ArrowRight', 'ArrowLeft', 'Space', 'PageDown', 'PageUp', 'Home', 'End', 'b', 'w', 'Digit3', 'Enter'];
for (let i = 0; i < N; i++) {
  const k = keys[Math.floor(rnd() * keys.length)];
  await page.keyboard.press(k === 'Space' ? ' ' : k === 'Digit3' ? '3' : k);
  const wait = rnd() < 0.6 ? rnd() * 80 : rnd() * 1200; // often mid-transition
  await new Promise((r) => setTimeout(r, wait));
  if (i % 25 === 0) {
    const st = await page.evaluate(() => ({ layers: document.querySelectorAll('.player-layer').length, morph: document.querySelectorAll('.morph-stage').length, end: !!document.querySelector('.player-end') }));
    if (st.layers > 4 || st.morph > 1) errors.push(`[state] too many layers at ${i}: ${JSON.stringify(st)}`);
  }
}
// settle and verify the final frame is a clean slide (no leftover animations)
await new Promise((r) => setTimeout(r, 2500));
const fin = await page.evaluate(() => ({
  layers: [...document.querySelectorAll('.player-layer')].filter((l) => !l.classList.contains('player-prefetch')).length,
  runningAnims: document.getAnimations().filter((a) => a.playState === 'running').length,
  anims: document.getAnimations().map((a) => a.playState + ':' + (a.effect?.target?.className || '')).slice(0, 6),
  morph: document.querySelectorAll('.morph-stage').length,
  visLayers: [...document.querySelectorAll('.player-layer')].map((l) => l.className + ' z=' + l.style.zIndex + ' vis=' + l.style.visibility + ' op=' + getComputedStyle(l).opacity),
}));
console.log('final', JSON.stringify(fin));
console.log(errors.length ? errors.slice(0, 8).join('\n') : 'no errors');
await browser.close();
