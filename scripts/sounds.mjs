// Sounds on transitions and builds: picks an audio file through the inspector (transition sound,
// "After Transition"; the same clip reused on a build, "With Effect"), presents, and checks each
// clip starts at the right moment, actually plays, and stops looping when the slide is left.
// Usage: node scripts/sounds.mjs [outdir] [baseURL]   (needs `npm run dev`)
import puppeteer from 'puppeteer-core';
import { writeFileSync } from 'node:fs';
const out = process.argv[2] || '.';
const base = process.argv[3] || 'http://localhost:5173/';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let fails = 0;
const check = (ok, msg) => { console.log((ok ? 'ok   ' : 'FAIL ') + msg); if (!ok) fails++; };

// A 1.2 s 440 Hz tone as a WAV file.
const wav = `${out}/tone.wav`;
{
  const rate = 22050, n = Math.round(rate * 1.2), buf = Buffer.alloc(44 + n * 2);
  buf.write('RIFF', 0); buf.writeUInt32LE(36 + n * 2, 4); buf.write('WAVEfmt ', 8); buf.writeUInt32LE(16, 16); buf.writeUInt16LE(1, 20); buf.writeUInt16LE(1, 22);
  buf.writeUInt32LE(rate, 24); buf.writeUInt32LE(rate * 2, 28); buf.writeUInt16LE(2, 32); buf.writeUInt16LE(16, 34); buf.write('data', 36); buf.writeUInt32LE(n * 2, 40);
  for (let i = 0; i < n; i++) buf.writeInt16LE(Math.round(Math.sin((2 * Math.PI * 440 * i) / rate) * 8000), 44 + i * 2);
  writeFileSync(wav, buf);
}

const browser = await puppeteer.launch({ executablePath: '/usr/bin/google-chrome', headless: 'new', args: ['--no-sandbox', '--disable-gpu', '--autoplay-policy=no-user-gesture-required'] });
const page = await browser.newPage();
await page.setViewport({ width: 1366, height: 800 });
const errs = [];
page.on('pageerror', (e) => errs.push(e.message));
if (process.env.DBG) page.on('console', (m) => console.log('[console]', m.type(), m.text()));
// Record every media play(): when, what, how loud, and whether it really started.
await page.evaluateOnNewDocument(() => {
  const orig = HTMLMediaElement.prototype.play;
  window.__plays = [];
  HTMLMediaElement.prototype.play = function () {
    const rec = { t: performance.now(), src: this.currentSrc || this.src, volume: this.volume, loop: this.loop, ok: null, el: this };
    window.__plays.push(rec);
    const p = orig.call(this);
    p.then(() => { rec.ok = true; }, (e) => { rec.ok = String(e); });
    return p;
  };
});
await page.goto(base, { waitUntil: 'networkidle0' });
await page.click('.doc-card.tour:not(.interactive)');
await page.waitForSelector('.canvas-slide');
await page.waitForFunction(() => !!window.__pp);
await sleep(600);

// Deck: A (plain) → B (fade 1 s; a shape that fades in on click).
const ids = await page.evaluate(() => {
  const { E } = window.__pp;
  const rid = () => Math.random().toString(36).slice(2, 12);
  const st = E.useEditor.getState();
  const src = st.deck.slides.find((s) => s.elements.some((e) => e.type === 'shape' && !e.rot && e.w > 100 && e.w < 900));
  const shp = src.elements.find((e) => e.type === 'shape' && !e.rot && e.w > 100 && e.w < 900);
  const mk = (extra) => ({ ...JSON.parse(JSON.stringify(src)), id: rid(), animations: [], advanceAfter: null, passThrough: undefined, ...extra });
  const box = { ...JSON.parse(JSON.stringify(shp)), id: 'snd-box', x: 700, y: 400, w: 500, h: 300 };
  const A = mk({ elements: [], transition: { ...src.transition, type: 'none', duration: 0, sound: null } });
  const B = mk({ elements: [box], transition: { ...src.transition, type: 'fade', duration: 1000, sound: null },
    animations: [{ id: 'snd-anim', elementId: 'snd-box', kind: 'entrance', effect: 'fade', trigger: 'click', delay: 0, duration: 800, direction: 'left' }] });
  E.update((d) => { d.slides = [A, B]; });
  E.useEditor.setState({ slideId: B.id, slideSelection: [B.id], inspector: 'animate' });
  E.select([]);
  return { A: A.id, B: B.id };
});
await sleep(500);

// Pick an option of the pop-up in the inspector row labelled `label` (inside section `section`).
const pickInRow = async (section, label, item, file) => {
  const pos = await page.evaluate((section, label) => {
    const sec = [...document.querySelectorAll('.insp-section')].find((s) => s.querySelector('.insp-title')?.textContent?.trim() === section);
    const row = [...(sec?.querySelectorAll('.insp-row') || [])].find((r) => r.querySelector('.insp-label')?.textContent?.trim() === label);
    row?.querySelector('.popup')?.scrollIntoView({ block: 'center' });
    const b = row?.querySelector('.popup')?.getBoundingClientRect();
    return b ? { x: b.left + b.width / 2, y: b.top + b.height / 2 } : null;
  }, section, label);
  if (!pos) throw new Error(`no ${label} pop-up in ${section}`);
  await page.mouse.move(pos.x, pos.y); await page.mouse.down(); await page.mouse.up();
  await sleep(350);
  const it = await page.evaluate((item) => { const m = [...document.querySelectorAll('.menu-item')].find((n) => n.textContent?.includes(item)); const r = m?.getBoundingClientRect(); return r ? { x: r.left + r.width / 2, y: r.top + r.height / 2 } : null; }, item);
  if (!it) { await page.screenshot({ path: `${out}/sound-menu-fail.png` }); throw new Error(`no menu item ${item}`); }
  const chooser = file ? page.waitForFileChooser() : null;
  await page.mouse.move(it.x, it.y); await page.mouse.down(); await page.mouse.up();
  if (chooser) { const c = await chooser; await c.accept([file]); if (process.env.DBG) console.log('accepted', file); }
  await sleep(800);
  if (process.env.DBG) console.log(await page.evaluate(() => { const d = window.__pp.E.useEditor.getState().deck; return JSON.stringify({ assets: Object.values(d.assets).filter((a) => a.mime.startsWith('audio')).length, toasts: document.querySelector('.toast')?.textContent }); }));
};
const clickText = async (sel, text) => {
  const p = await page.evaluate((sel, text) => { const n = [...document.querySelectorAll(sel)].find((x) => x.textContent?.trim() === text); n?.scrollIntoView({ block: 'center' }); const r = n?.getBoundingClientRect(); return r ? { x: r.left + r.width / 2, y: r.top + r.height / 2 } : null; }, sel, text);
  if (!p) throw new Error('no ' + text);
  await page.mouse.click(p.x, p.y); await sleep(300);
};
const model = () => page.evaluate((B) => { const d = window.__pp.E.useEditor.getState().deck; const s = d.slides.find((x) => x.id === B); return { t: s.transition.sound, a: s.animations[0].sound, asset: s.transition.sound ? d.assets[s.transition.sound.assetId] : null }; }, ids.B);

// 1) Transition sound from a file, played after the transition
await pickInRow('Sound', 'Sound', 'Choose Audio File', wav);
let m = await model();
check(!!m.t?.assetId && m.asset?.mime?.startsWith('audio/'), `transition sound chosen from a file and stored with the deck (${JSON.stringify(m.t)}, ${m.asset?.mime})`);
await clickText('button', 'Afterwards');
m = await model();
check(m.t?.when === 'after', `"Afterwards" set (${m.t?.when})`);
await page.screenshot({ path: `${out}/sound-transition-panel.png` });

// 2) The same clip on the build, reused from the deck's sounds, at 50 % volume
await page.evaluate(() => window.__pp.E.select(['snd-box'])); await sleep(400);
await pickInRow('Animate', 'Sound', 'tone');
await page.evaluate(() => window.__pp.C.updateAnimation('snd-anim', { sound: { ...window.__pp.E.useEditor.getState().deck.slides[1].animations[0].sound, volume: 0.5 } }));
m = await model();
check(m.a?.assetId === m.t?.assetId && m.a?.volume === 0.5 && (m.a?.when ?? 'with') === 'with', `build reuses the clip, with the effect, 50% (${JSON.stringify(m.a)})`);
await page.screenshot({ path: `${out}/sound-build-panel.png` });

// 3) Present from A
await page.evaluate((A) => { window.__pp.E.select([]); window.__pp.E.useEditor.setState({ slideId: A, slideSelection: [A] }); }, ids.A);
await sleep(300);
await page.keyboard.down('Control'); await page.keyboard.press('Enter'); await page.keyboard.up('Control');
await page.waitForSelector('.player'); await sleep(1200);
const plays = () => page.evaluate(() => window.__plays.filter((p) => /^blob:/.test(p.src)).map(({ t, src, volume, loop, ok, el }) => ({ t, src, volume, loop, ok, paused: el.paused, dur: el.duration })));
const before = (await plays()).length;
const t0 = await page.evaluate(() => performance.now());
await page.keyboard.press('ArrowRight'); // → B: fade 1 s, sound after it
await sleep(1800);
let p = (await plays()).slice(before);
check(p.length === 1 && p[0].t - t0 > 900 && p[0].t - t0 < 1300, `transition sound starts once the 1 s fade has finished (${p.map((x) => Math.round(x.t - t0) + 'ms').join(', ') || 'no sound'})`);
check(p[0]?.ok === true && p[0]?.dur > 1, `…and really plays (play() ${p[0]?.ok}, ${p[0]?.dur?.toFixed(2)} s long)`);
const t1 = await page.evaluate(() => performance.now());
await page.keyboard.press('ArrowRight'); // build with its sound
await sleep(600);
p = (await plays()).slice(before + 1);
check(p.length === 1 && p[0].t - t1 < 150 && Math.abs(p[0].volume - 0.5) < 0.01, `build sound starts with the effect at 50% (${p.map((x) => Math.round(x.t - t1) + 'ms vol ' + x.volume).join(', ') || 'no sound'})`);

// 4) A looping transition sound stops when the slide is left
await page.keyboard.press('Escape'); await sleep(500);
await page.evaluate((B) => window.__pp.E.update((d) => { const s = d.slides.find((x) => x.id === B); s.transition.sound = { ...s.transition.sound, when: 'with', loop: true }; s.animations = []; d.slides.push({ ...JSON.parse(JSON.stringify(d.slides[0])), id: 'snd-c' }); }), ids.B);
await page.evaluate((A) => window.__pp.E.useEditor.setState({ slideId: A }), ids.A); await sleep(300);
await page.keyboard.down('Control'); await page.keyboard.press('Enter'); await page.keyboard.up('Control');
await page.waitForSelector('.player'); await sleep(1000);
const n0 = (await plays()).length;
await page.keyboard.press('ArrowRight'); await sleep(2500);
p = (await plays()).slice(n0);
check(p.length === 1 && p[0].loop && !p[0].paused, `looping sound keeps playing on its slide (${JSON.stringify(p.map((x) => ({ loop: x.loop, paused: x.paused })))})`);
await page.keyboard.press('ArrowRight'); await sleep(600);
p = (await plays()).slice(n0);
check(p[0]?.paused === true, `…and stops when the show moves to the next slide (paused: ${p[0]?.paused})`);
// 5) Ending the show stops all sound
await page.keyboard.press('ArrowLeft'); await sleep(1500);
await page.keyboard.press('Escape'); await sleep(600);
const stillPlaying = await page.evaluate(() => window.__plays.filter((x) => /^blob:/.test(x.src) && !x.el.paused).length);
check(stillPlaying === 0, `leaving the slideshow stops every clip (${stillPlaying} still playing)`);

console.log(fails ? `${fails} check(s) failed` : 'all checks passed');
if (errs.length) console.log(errs.join('\n'));
await browser.close();
process.exit(fails ? 1 : 0);
