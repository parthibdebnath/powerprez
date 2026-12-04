// Builds the "torture deck": every transition, every build effect, Morph chains (objects, words,
// characters), in-between slides, liquid glass, sounds, a video, a GIF, a photo, charts, tables,
// groups, auto-advance, a hidden slide and the two built-in sample decks, saved as one .pprez file
// for scripts/marathon.mjs.  Usage: node scripts/torture-deck.mjs <mediaDir> <out.pprez> [baseURL]
// mediaDir holds photo.jpg, anim.gif, clip.webm, ding.wav, hum.wav (any content; see marathon.mjs).
import puppeteer from 'puppeteer-core';
import fs from 'fs';
import path from 'path';
const [mediaDir, outFile] = process.argv.slice(2);
const base = process.argv[4] || 'http://localhost:5173/';
if (!mediaDir || !outFile) { console.log('usage: node scripts/torture-deck.mjs <mediaDir> <out.pprez> [baseURL]'); process.exit(2); }
const files = Object.fromEntries(['photo.jpg', 'anim.gif', 'clip.webm', 'ding.wav', 'hum.wav'].map((f) => [f, fs.readFileSync(path.join(mediaDir, f)).toString('base64')]));
const browser = await puppeteer.launch({ executablePath: '/usr/bin/google-chrome', headless: 'new', args: ['--no-sandbox', '--disable-gpu'] });
const page = await browser.newPage();
page.on('pageerror', (e) => console.log('[pageerror]', e.message));
await page.goto(base, { waitUntil: 'networkidle0' });
const b64 = await page.evaluate(async (files) => {
  const imp = (p) => import(/* @vite-ignore */ p);
  const D = await imp('/src/model/defaults.ts');
  const A = await imp('/src/engine/animations.ts');
  const T = await imp('/src/engine/transitions.ts');
  const { sampleDeck } = await imp('/src/model/sample.ts');
  const { interactiveDeck } = await imp('/src/model/interactiveSample.ts');
  const IMG = await imp('/src/io/images.ts');
  const F = await imp('/src/io/file.ts');
  const { uid } = await imp('/src/model/util.ts');
  const toFile = (name, type) => { const bin = atob(files[name]); const u = new Uint8Array(bin.length); for (let i = 0; i < bin.length; i++) u[i] = bin.charCodeAt(i); return new File([u], name, { type }); };
  const photo = await IMG.importImage(toFile('photo.jpg', 'image/jpeg'), 'photo.jpg');
  const gif = await IMG.importImage(toFile('anim.gif', 'image/gif'), 'anim.gif');
  const video = await IMG.importMedia(toFile('clip.webm', 'video/webm'));
  const ding = await IMG.importMedia(toFile('ding.wav', 'audio/wav'));
  const hum = await IMG.importMedia(toFile('hum.wav', 'audio/wav'));

  const deck = sampleDeck();
  deck.title = 'Torture Deck';
  const W = deck.width, H = deck.height;
  const tr = (type, p = {}) => ({ ...D.DEFAULT_TRANSITION, type, duration: 700, ...p });
  const slide = (elements, p = {}) => ({ id: uid(), elements, background: null, transition: tr('fade'), animations: [], notes: 'Notes for this slide.', advanceAfter: null, ...p });
  const title = (t) => D.makeText(t, { x: 80, y: 50, w: W - 160, h: 120, placeholder: 'title' }, { fontFamily: '@heading', fontSize: 72, fontWeight: 700 });
  const body = () => D.makeText('<p>First point with <b>bold</b> and <i>italic</i></p><p>Second point that is long enough to wrap onto another line in the box</p><p>Third</p>', { x: 80, y: 200, w: 820, h: 400 }, { fontSize: 36 });
  const pic = (p = {}) => D.makeImage(photo.id, 640, 400, { x: 1000, y: 200, ...p });
  const chart = () => D.makeChart('column', { x: 80, y: 640, w: 800, h: 400 });
  const table = () => D.makeTable(3, 3, { x: 1000, y: 640, w: 800, h: 300 });
  const shape = (k, p = {}) => D.makeShape(k, { x: 1400, y: 700, w: 240, h: 240, ...p });
  const glass = (p = {}) => D.makeShape('ellipse', { name: 'Lens', x: 1200, y: 300, w: 380, h: 380, fill: { type: 'none' }, glass: { magnify: 1.8, refraction: 0.4, frost: 0, tint: '#ffffff', tintAmount: 0.05, rim: 0.7, depth: 0.3 }, ...p });
  const S = [];

  // 1) every transition (each direction it has), with the full mix of content
  for (const t of T.TRANSITIONS) {
    const dirs = t.dir ? ['left', 'right', 'up', 'down'] : ['left'];
    for (const dir of dirs) {
      if (t.id === 'morph') continue;
      const s = slide([title(`Transition: ${t.label} ${t.dir ? dir : ''}`), body(), pic(), chart(), table(), shape('star5')], { transition: tr(t.id, { direction: dir }) });
      if (dir === 'left' && S.length % 4 === 0) s.transition.sound = { assetId: ding.id, name: 'ding', volume: 0.6, when: S.length % 8 ? 'with' : 'after' };
      S.push(s);
    }
  }
  // 2) every build effect, five per slide, mixed triggers, a sound on some
  const effects = [...A.ENTRANCE_EFFECTS.map((e) => ['entrance', e.id]), ...A.EMPHASIS_EFFECTS.map((e) => ['emphasis', e.id]), ...A.EXIT_EFFECTS.map((e) => ['exit', e.id])];
  for (let i = 0; i < effects.length; i += 5) {
    const chunk = effects.slice(i, i + 5);
    const els = [title(`Builds ${i / 5 + 1}: ${chunk.map((c) => c[1]).join(', ')}`)];
    const anims = [];
    chunk.forEach(([kind, eff], j) => {
      const isText = /letters|words|typewriter/.test(eff) || j === 2;
      const el = isText
        ? D.makeText(`<p>${eff} text build</p><p>second paragraph</p>`, { x: 80 + (j % 3) * 600, y: 250 + Math.floor(j / 3) * 400, w: 560, h: 300 }, { fontSize: 40 })
        : j === 3 ? D.makeImage(photo.id, 480, 300, { x: 80 + (j % 3) * 600, y: 250 + Math.floor(j / 3) * 400 })
          : D.makeShape(['roundRect', 'ellipse', 'hexagon', 'star5', 'heart'][j], { x: 80 + (j % 3) * 600, y: 250 + Math.floor(j / 3) * 400, w: 300, h: 300 });
      els.push(el);
      const p = { trigger: j === 0 ? 'click' : ['click', 'with', 'after'][j % 3], duration: 700 };
      if (eff === 'path') p.path = [{ x: 300, y: 0 }];
      if (A.GAIT_IDS?.has?.(eff)) p.duration = 1500;
      if (kind === 'emphasis' && j === 4) p.loop = true;
      if (j === 1) p.sound = { assetId: ding.id, name: 'ding', volume: 0.5, when: 'with' };
      anims.push(D.makeAnimation(el.id, kind, eff, p));
    });
    S.push(slide(els, { animations: anims, transition: tr(['fade', 'push', 'zoom', 'none'][(i / 5) % 4]) }));
  }
  // 3) motion paths with walk / swim gaits
  {
    const a = D.makeShape('ellipse', { x: 100, y: 500, w: 200, h: 200 }); const b = D.makeShape('roundRect', { x: 100, y: 800, w: 200, h: 150 });
    S.push(slide([title('Walk and swim'), a, b], { animations: [D.makeAnimation(a.id, 'motion', 'path', { path: [{ x: 1300, y: 0 }], gait: 'walk', duration: 2000 }), D.makeAnimation(b.id, 'motion', 'path', { trigger: 'with', path: [{ x: 1300, y: 0 }], gait: 'swim', duration: 2000 })] }));
  }
  // 4) Morph chain: objects → words → characters, with two in-between slides in the middle
  const mA = D.makeShape('roundRect', { id: 'mA', x: 100, y: 300, w: 400, h: 300, fill: { type: 'solid', color: '@accent1' } });
  const mT = D.makeText('Morph keeps moving', { id: 'mT', x: 100, y: 700, w: 1200, h: 140 }, { fontSize: 80 });
  const mG = glass({ id: 'mG', x: 1300, y: 200 });
  const mk = (dx, dy, s, txt, mode, p = {}) => slide([{ ...mA, x: mA.x + dx, y: mA.y + dy, w: mA.w * s, h: mA.h * s }, { ...mT, text: { ...mT.text, html: `<p>${txt}</p>` } }, { ...mG, x: mG.x - dx / 2 }], { transition: tr('morph', { duration: 1200, morphMode: mode }), ...p });
  S.push(mk(0, 0, 1, 'Morph keeps moving', 'objects', { transition: tr('fade') }));
  S.push(mk(400, 100, 1.3, 'Morph keeps on moving', 'words'));
  S.push(mk(800, -100, 0.8, 'Morph keeps on moving along', 'characters', { passThrough: true }));
  S.push(mk(1100, 200, 1.1, 'Morph moves along', 'objects', { passThrough: true }));
  S.push(mk(600, 300, 1, 'Morph arrives', 'characters'));
  // 5) glass over builds and a video, GIF
  {
    const sq = D.makeShape('rect', { x: 1250, y: 380, w: 200, h: 200, fill: { type: 'solid', color: '#ff9500' } });
    const t = D.makeText('Look closer', { x: 1100, y: 600, w: 600, h: 120 }, { fontSize: 64 });
    const lens = glass({ x: 1150, y: 300, w: 500, h: 500 });
    const vid = D.makeMedia('video', { assetId: video.id, x: 80, y: 250, w: 800, h: 450, autoplay: true, loop: true, muted: false, controls: false });
    const g = D.makeImage(gif.id, 320, 240, { x: 80, y: 760 });
    S.push(slide([title('Glass, video and GIF'), vid, g, sq, t, lens], {
      animations: [D.makeAnimation(t.id, 'entrance', 'flyIn', { direction: 'left', duration: 900, sound: { assetId: hum.id, name: 'hum', volume: 0.4, when: 'with', loop: true } }), D.makeAnimation(sq.id, 'emphasis', 'swimInPlace', { trigger: 'with', duration: 1500, loop: true })],
      transition: tr('zoom'),
    }));
  }
  // 6) group, rotation, flips, shrink-to-fit text, auto-advance, hidden slide
  {
    const a = D.makeShape('rect', { x: 200, y: 300, w: 200, h: 200, rot: 30 }); const b = D.makeShape('triangle', { x: 450, y: 300, w: 200, h: 200, flipH: true });
    const grp = { id: uid(), type: 'group', name: 'Group', x: 200, y: 300, w: 450, h: 200, rot: 10, opacity: 1, children: [{ ...a, x: 0, y: 0 }, { ...b, x: 250, y: 0 }], cw: 450, ch: 200 };
    const long = D.makeText('<p>' + 'Shrink this long paragraph until it fits the box. '.repeat(12) + '</p>', { x: 900, y: 300, w: 800, h: 300 }, { fontSize: 48 });
    long.text.autofit = 'shrink';
    S.push(slide([title('Groups, rotation, shrink-to-fit, auto-advance'), grp, long], { advanceAfter: 1200, animations: [D.makeAnimation(grp.id, 'entrance', 'spinIn', { duration: 800, trigger: 'after' })] }));
    S.push(slide([title('HIDDEN slide — must never show')], { hidden: true }));
  }
  // 7) the interactive tour at the end (zoom links, hovers, return-at-end branches)
  const inter = interactiveDeck();
  deck.slides = [...deck.slides, ...S, ...inter.slides];
  deck.slides.push(slide([title('The End')], { transition: tr('fadeBlack') }));
  for (const a of [photo, gif, video, ding, hum]) deck.assets[a.id] = a;
  const blob = await F.deckToBlob(deck);
  const buf = new Uint8Array(await blob.arrayBuffer());
  let s = ''; for (let i = 0; i < buf.length; i += 0x8000) s += String.fromCharCode(...buf.subarray(i, i + 0x8000));
  return { b64: btoa(s), slides: deck.slides.length, hidden: deck.slides.filter((x) => x.hidden).length };
}, files);
fs.writeFileSync(outFile, Buffer.from(b64.b64, 'base64'));
console.log(`wrote ${outFile}: ${b64.slides} slides (${b64.hidden} hidden), ${fs.statSync(outFile).size} bytes`);
await browser.close();
