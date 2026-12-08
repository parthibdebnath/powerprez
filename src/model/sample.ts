import type { Deck, Slide, SlideElement, Transition, ShapeKind } from './types';
import { makeDeck, makeShape, makeText, makeChart, makeLine, makeAnimation, makeTable, makeImage, DEFAULT_TRANSITION, textBody } from './defaults';
import { uid } from './util';

// ============================================================================
// The built-in showcase ("Morph Tour"). It doubles as a regression deck for
// automated tests (sampleDeck() is synchronous; createShowcase() adds a photo).
// ============================================================================

function slide(elements: SlideElement[], p: Partial<Slide> = {}): Slide {
  return { id: uid(), elements, background: null, transition: { ...DEFAULT_TRANSITION }, animations: [], notes: '', advanceAfter: null, ...p };
}
const morph = (duration = 1600, morphMode: Transition['morphMode'] = 'objects'): Transition => ({ ...DEFAULT_TRANSITION, type: 'morph', duration, morphMode });
const tr = (type: Transition['type'], direction: Transition['direction'] = 'right', duration = 900): Transition => ({ ...DEFAULT_TRANSITION, type, direction, duration });

const H1 = { fontFamily: '@heading', fontWeight: 700, letterSpacing: -3 };
const grad = (a: string, b: string, angle = 135) => ({ type: 'gradient' as const, kind: 'linear' as const, angle, stops: [{ offset: 0, color: a }, { offset: 1, color: b }] });

export function sampleDeck(photoId?: string): Deck {
  const d = makeDeck('black', 'Powerprez Showcase');
  const W = d.width, H = d.height;
  const S: Slide[] = [];

  // ---------- 1. Title ----------
  const hero = makeShape('ellipse', { id: 'hero', name: 'Hero', x: W / 2 - 230, y: 130, w: 460, h: 460, fill: grad('#2997ff', '#bf5af2'), text: null });
  const title = makeText('Powerprez', { id: 'title', x: 0, y: 650, w: W, h: 150 }, { ...H1, fontSize: 132, align: 'center' });
  const sub = makeText('Presentations that move.', { id: 'sub', x: 0, y: 810, w: W, h: 70 }, { fontSize: 46, align: 'center', color: '@text2' });
  S.push(slide([hero, title, sub], { notes: 'Welcome! Press → or click to advance. Everything in this tour was built with Powerprez itself — open the editor to see how each slide works.' }));

  // ---------- 2. Morph: objects ----------
  S.push(slide([
    { ...hero, shape: 'roundRect', adj: 0.18, x: 120, y: 160, w: 760, h: 760, rot: 12, fill: grad('#ff375f', '#ff9f0a', 200) },
    { ...title, x: 980, y: 300, w: 820, h: 160, text: textBody('Morph', { ...H1, fontSize: 160 }) },
    { ...sub, x: 985, y: 480, w: 820, h: 200, text: textBody('Duplicate a slide, move things around — position, size, rotation, color and shape all animate.', { fontSize: 44, color: '@text2', lineHeight: 1.3 }) },
  ], { transition: morph(1800), notes: 'The circle on the previous slide is the same object. Morph matched it, then animated its geometry, gradient, size and rotation.' }));

  // ---------- 3–4. Morph: layout rearranging ----------
  const cardColors = ['#2997ff', '#30d158', '#ff9f0a', '#ff375f'];
  const cardLabels = ['Plan', 'Design', 'Build', 'Ship'];
  const cards = cardColors.map((c, i) => makeShape('roundRect', { id: 'card' + i, name: 'Card ' + cardLabels[i], x: 160 + i * 410, y: 420, w: 370, h: 370, adj: 0.12, fill: { type: 'solid', color: c }, text: textBody(cardLabels[i], { fontSize: 56, fontWeight: 700, align: 'center', color: '#fff' }, { vAlign: 'middle', autofit: 'none' }) }));
  const h3 = makeText('Rearrange anything', { id: 'h3', x: 160, y: 140, w: 1600, h: 140 }, { ...H1, fontSize: 104 });
  S.push(slide([h3, ...cards], { transition: morph(1400), notes: 'Four cards in a row…' }));
  S.push(slide([
    { ...h3, x: 160, y: 140, w: 700, h: 280, text: textBody('…and it just flows.', { ...H1, fontSize: 104, lineHeight: 1.05 }) },
    ...cards.map((c, i) => ({ ...c, x: 960 + (i % 2) * 400, y: 140 + Math.floor(i / 2) * 400, w: 360, h: 360, rot: i % 2 ? 4 : -4 })),
  ], { transition: morph(1500), notes: '…become a grid. Same objects, new layout. Morph handles text resizing too.' }));

  // ---------- 5–6. Morph: words ----------
  const sentence = makeText('Ideas move people', { id: 'sentence', x: 160, y: 430, w: W - 320, h: 200 }, { ...H1, fontSize: 150, align: 'center' });
  const orb = makeShape('ellipse', { id: 'orb', name: 'Orb', x: W - 340, y: -220, w: 560, h: 560, opacity: 0.4, fill: grad('#64d2ff', '#5e5ce6'), text: null });
  S.push(slide([orb, sentence], { transition: morph(1400), notes: 'Morph by Words…' }));
  S.push(slide([
    { ...orb, x: -220, y: H - 340, fill: grad('#30d158', '#64d2ff') },
    { ...sentence, text: textBody('People move ideas', { ...H1, fontSize: 150, align: 'center' }) },
  ], { transition: morph(1800, 'words'), notes: '…sends each word to its new place. Set it in Animate → Transition → Morph By: Words.' }));

  // ---------- 7–8. Morph: characters ----------
  const word = makeText('LISTEN', { id: 'word', x: 0, y: 380, w: W, h: 280 }, { fontFamily: '@heading', fontSize: 260, fontWeight: 800, align: 'center', letterSpacing: 6, color: '@accent1' });
  const cap = makeText('Morph by Characters', { id: 'cap', x: 0, y: 720, w: W, h: 70 }, { fontSize: 40, align: 'center', color: '@text2' });
  S.push(slide([word, cap], { transition: tr('fade', 'right', 700), notes: 'Watch the letters…' }));
  S.push(slide([{ ...word, text: textBody('SILENT', { fontFamily: '@heading', fontSize: 260, fontWeight: 800, align: 'center', letterSpacing: 6, color: '@accent4' }) }, cap], { transition: morph(2000, 'characters'), notes: '…every letter travels to its new spot. Anagrams are the classic trick.' }));

  // ---------- 9–10. Morph: picture zoom & crop (Ken Burns) ----------
  if (photoId) {
    const photo = makeImage(photoId, W, H, { id: 'photo', name: 'Photo', x: 0, y: 0 });
    const ptitle = makeText('Zoom into the detail', { id: 'ptitle', x: 120, y: 820, w: 1200, h: 140 }, { ...H1, fontSize: 96, color: '#ffffff' });
    ptitle.shadow = { color: 'rgba(0,0,0,0.45)', blur: 30, x: 0, y: 4 };
    S.push(slide([photo, ptitle], { transition: tr('fadeBlack', 'right', 1000), notes: 'Pictures morph too: crop, scale and position.' }));
    S.push(slide([
      { ...photo, x: 900, y: 120, w: 880, h: 840, radius: 40, crop: { l: 0.52, t: 0.08, r: 0.06, b: 0.12 } },
      { ...ptitle, x: 140, y: 380, w: 700, h: 300, text: textBody('Crop & zoom with Morph', { ...H1, fontSize: 96, color: '#ffffff', lineHeight: 1.05 }) },
    ], { transition: morph(2200), notes: 'Same image, different crop and frame — Morph produces a smooth zoom.' }));
  }

  // ---------- 11–12. Charts ----------
  const chart = makeChart('column', { id: 'chart', x: 140, y: 260, w: 1120, h: 700, options: { title: '', legend: 'bottom', gridlines: true, dataLabels: false, fontFamily: '@body', fontSize: 24, color: '@text', smooth: false } });
  const ctitle = makeText('Growth', { id: 'ctitle', x: 140, y: 100, w: 1200, h: 130 }, { ...H1, fontSize: 92 });
  const stat = makeShape('roundRect', { id: 'stat', x: 1340, y: 380, w: 440, h: 300, adj: 0.12, fill: { type: 'solid', color: '@bg2' }, text: textBody('Up 41% year over year', { fontSize: 46, fontWeight: 600, align: 'center', color: '@text' }, { vAlign: 'middle', autofit: 'none' }) });
  const arrow = makeLine({ id: 'arrow', x: 1270, y: 530, w: 70, h: 0, stroke: { color: '@text2', width: 6, dash: 'solid' }, endArrow: 'arrow' });
  arrow.x1 = 1; arrow.x2 = 0;
  S.push(slide([ctitle, chart, stat, arrow], {
    transition: tr('push', 'right', 800),
    animations: [makeAnimation('stat', 'entrance', 'floatIn', { direction: 'down', duration: 700 }), makeAnimation('arrow', 'entrance', 'wipe', { trigger: 'with', direction: 'right', duration: 500, delay: 300 })],
    notes: 'Click once to build in the callout (Float In + Wipe, played together).',
  }));
  S.push(slide([
    { ...ctitle, text: textBody('Growth, 2026', { ...H1, fontSize: 92 }) },
    { ...chart, series: [{ name: '2025', values: [14, 21, 18, 28] }, { name: '2026', values: [22, 30, 37, 44] }] },
    { ...stat, y: 260, h: 220, fill: { type: 'solid', color: '@accent2' }, text: textBody('+57%', { fontSize: 104, fontWeight: 800, align: 'center', color: '#000' }, { vAlign: 'middle', autofit: 'none' }) },
  ], { transition: morph(1500), notes: 'Change the numbers on a duplicated slide and Morph animates the bars.' }));

  // ---------- 13. Builds ----------
  const bt = makeText('Builds, step by step', { x: 140, y: 100, w: 1600, h: 130 }, { ...H1, fontSize: 92 });
  const items = ['Fly in, fade, zoom, wipe, pop…', 'Emphasis: pulse, spin, grow, teeter', 'Motion paths and exits', 'On click, with or after previous'];
  const rows = items.map((t, i) => makeText(t, { id: 'b' + i, x: 260, y: 300 + i * 150, w: 1400, h: 90 }, { fontSize: 54 }));
  const dots = items.map((_, i) => makeShape('ellipse', { id: 'd' + i, x: 160, y: 318 + i * 150, w: 54, h: 54, fill: { type: 'solid', color: `@accent${i + 1}` }, text: null }));
  S.push(slide([bt, ...dots, ...rows], {
    transition: tr('cube', 'right', 1000),
    animations: rows.flatMap((r, i) => [
      makeAnimation(dots[i].id, 'entrance', 'pop', { trigger: 'click', duration: 500 }),
      makeAnimation(r.id, 'entrance', 'floatIn', { trigger: 'with', direction: 'right', duration: 600, delay: 80 }),
    ]).concat([makeAnimation(dots[1].id, 'emphasis', 'spin', { trigger: 'after', amount: 360, duration: 800 })]),
    notes: 'Each click builds in one line. Builds are set in Animate with an object selected.',
  }));

  // ---------- 14. Table ----------
  const table = makeTable(5, 4, { x: 160, y: 280, w: 1600, h: 600 });
  const data = [['Feature', 'Powerprez', 'Web slides', 'Desktop'], ['Morph (objects, words, letters)', '✓', '—', '✓'], ['Runs on low-end PCs', '✓', '✓', '—'], ['Share a link', '✓', '✓', '—'], ['Works offline after load', '✓', '—', '✓']];
  table.cells = data.map((r) => r.map((c) => ({ html: `<p>${c}</p>`, align: c.length < 3 ? 'center' as const : 'left' as const })));
  table.cols = [0.46, 0.18, 0.18, 0.18];
  S.push(slide([makeText('Tables', { x: 160, y: 100, w: 1600, h: 130 }, { ...H1, fontSize: 92 }), table], {
    transition: tr('flip', 'right', 1000),
    animations: [makeAnimation(table.id, 'entrance', 'rise', { trigger: 'with', duration: 800 })],
    notes: 'Tables with header rows, banding, merged cells and per-cell fills.',
  }));

  // ---------- 15–16. Shapes + !! name matching ----------
  const kinds: ShapeKind[] = ['star5', 'heart', 'hexagon', 'triangle', 'diamond', 'cloud', 'lightning', 'moon', 'arrowRight', 'plus', 'star8', 'teardrop'];
  const palette = ['#ff375f', '#ff9f0a', '#ffd60a', '#30d158', '#64d2ff', '#0a84ff', '#5e5ce6', '#bf5af2'];
  const shapes = kinds.map((k, i) => makeShape(k, { id: 'sh' + i, name: '!!shape' + i, x: 200 + (i % 6) * 270, y: 330 + Math.floor(i / 6) * 300, w: 200, h: 200, fill: { type: 'solid', color: palette[i % 8] }, text: null }));
  const stitle = makeText('40 shapes, all morphable', { id: 'stitle', x: 160, y: 100, w: 1600, h: 130 }, { ...H1, fontSize: 92 });
  S.push(slide([stitle, ...shapes], { transition: tr('swap', 'right', 1000), notes: 'These are named “!!shape0”, “!!shape1”… — the “!!” prefix forces Morph to pair objects by name.' }));
  S.push(slide([
    { ...stitle, y: H / 2 - 70, text: textBody('Even into each other.', { ...H1, fontSize: 92, align: 'center' }) },
    ...shapes.map((s, i) => {
      const a = (i / shapes.length) * Math.PI * 2;
      return { ...s, shape: 'ellipse' as ShapeKind, adj: 0, x: W / 2 + Math.cos(a) * 640 - 60, y: H / 2 + Math.sin(a) * 380 - 60, w: 120, h: 120, rot: 0 };
    }),
  ], { transition: morph(2000), notes: 'Twelve different shapes become circles on an orbit — geometry morphing between different shape types.' }));

  // ---------- 17. Presenter tools ----------
  S.push(slide([
    makeText('Present like a pro', { x: 160, y: 100, w: 1600, h: 130 }, { ...H1, fontSize: 92 }),
    makeText('<ul><li>Presenter view with notes, timer and next slide</li><li>Laser pointer (L), black screen (B), slide grid (G)</li><li>Runs smoothly on any computer — no GPU required</li><li>Export to PDF, or publish a link anyone can open</li></ul>', { x: 160, y: 290, w: 1500, h: 560 }, { fontSize: 50, lineHeight: 1.5 }),
  ], { transition: tr('reveal', 'right', 1000), notes: 'Try Play › Play with Presenter View in the menu bar to see these notes next to the slide.' }));

  // ---------- 18. Thank you ----------
  S.push(slide([
    { ...hero, x: W / 2 - 70, y: 300, w: 140, h: 140, shape: 'star5', adj: 0.4, rot: 180, fill: { type: 'solid', color: '#ffd60a' } },
    { ...title, y: 500, text: textBody('Make something that moves.', { ...H1, fontSize: 100, align: 'center' }) },
    { ...sub, y: 650, text: textBody('Duplicate a slide → change it → choose Morph.', { fontSize: 46, align: 'center', color: '@text2' }) },
  ], { transition: morph(1800), notes: 'Thanks for watching. Close the slideshow (Esc) and explore how each slide was made.' }));

  d.slides = S;
  return d;
}

/** Procedural "photo" so the showcase needs no network. */
export async function makePhoto(): Promise<Blob | null> {
  const c = document.createElement('canvas');
  c.width = 1920; c.height = 1080;
  const g = c.getContext('2d');
  if (!g) return null;
  const sky = g.createLinearGradient(0, 0, 0, 1080);
  sky.addColorStop(0, '#0b1d51'); sky.addColorStop(0.45, '#7b3f8c'); sky.addColorStop(0.7, '#f28c5a'); sky.addColorStop(1, '#ffd59e');
  g.fillStyle = sky; g.fillRect(0, 0, 1920, 1080);
  const sun = g.createRadialGradient(1420, 640, 10, 1420, 640, 260);
  sun.addColorStop(0, '#fff6d8'); sun.addColorStop(0.35, '#ffd27a'); sun.addColorStop(1, 'rgba(255,190,110,0)');
  g.fillStyle = sun; g.beginPath(); g.arc(1420, 640, 260, 0, Math.PI * 2); g.fill();
  let s = 3;
  const r = () => ((s = (s * 9301 + 49297) % 233280) / 233280);
  g.fillStyle = 'rgba(255,255,255,0.8)';
  for (let i = 0; i < 160; i++) { g.globalAlpha = r() * 0.8; g.fillRect(r() * 1920, r() * 420, 2, 2); }
  g.globalAlpha = 1;
  const ridge = (y: number, amp: number, color: string, seed: number) => {
    g.fillStyle = color; g.beginPath(); g.moveTo(0, 1080);
    for (let x = 0; x <= 1920; x += 20) g.lineTo(x, y + Math.sin(x / 210 + seed) * amp + Math.sin(x / 67 + seed * 2) * amp * 0.3);
    g.lineTo(1920, 1080); g.closePath(); g.fill();
  };
  ridge(720, 70, '#5a2e6b', 1); ridge(800, 60, '#3b1f4f', 2.5); ridge(890, 50, '#22132f', 4); ridge(980, 30, '#120a1c', 6);
  return new Promise((res) => c.toBlob(res, 'image/webp', 0.9));
}

export async function createShowcase(): Promise<Deck> {
  const { putAsset } = await import('../io/db');
  const blob = await makePhoto().catch(() => null);
  if (!blob) return sampleDeck();
  const id = uid(16);
  await putAsset(id, blob);
  const d = sampleDeck(id);
  d.assets[id] = { id, mime: blob.type || 'image/webp', name: 'Sunset', size: blob.size, width: 1920, height: 1080 };
  return d;
}
