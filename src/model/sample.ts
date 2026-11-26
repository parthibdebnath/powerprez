import type { Deck, Slide, SlideElement } from './types';
import { makeDeck, makeShape, makeText, makeChart, makeLine, makeAnimation, DEFAULT_TRANSITION, textBody } from './defaults';
import { uid } from './util';

// A built-in tour deck that exercises morph (objects, words, characters),
// builds and transitions. Also used by automated rendering tests.

function slide(elements: SlideElement[], p: Partial<Slide> = {}): Slide {
  return { id: uid(), elements, background: null, transition: { ...DEFAULT_TRANSITION }, animations: [], notes: '', advanceAfter: null, ...p };
}
const morph = (duration = 1600, morphMode: 'objects' | 'words' | 'characters' = 'objects') => ({ ...DEFAULT_TRANSITION, type: 'morph' as const, duration, morphMode });

export function sampleDeck(): Deck {
  const d = makeDeck('black', 'Welcome to Powerprez');
  const W = d.width, H = d.height;

  const circle = makeShape('ellipse', { id: 'hero', name: 'Hero', x: W / 2 - 230, y: 130, w: 460, h: 460, fill: { type: 'gradient', kind: 'linear', angle: 135, stops: [{ offset: 0, color: '#2997ff' }, { offset: 1, color: '#bf5af2' }] }, text: null });
  const title = makeText('Powerprez', { id: 'title', x: 0, y: H / 2 + 300, w: W, h: 140 }, { fontFamily: '@heading', fontSize: 120, fontWeight: 700, align: 'center', letterSpacing: -3 });
  const sub = makeText('Presentations that move.', { id: 'sub', x: 0, y: H / 2 + 440, w: W, h: 70 }, { fontSize: 44, align: 'center', color: '@text2' });

  const s1 = slide([circle, { ...title, y: H - 330 }, { ...sub, y: H - 190 }]);
  s1.notes = 'Welcome! This deck shows off Morph. Press → to advance.';

  // Slide 2: same objects, moved / resized / recolored → morph objects
  const s2 = slide([
    { ...circle, shape: 'roundRect', adj: 0.18, x: 120, y: 160, w: 760, h: 760, fill: { type: 'gradient', kind: 'linear', angle: 200, stops: [{ offset: 0, color: '#ff375f' }, { offset: 1, color: '#ff9f0a' }] }, rot: 12 },
    { ...title, x: 980, y: 300, w: 820, h: 140, text: textBody('Morph', { fontFamily: '@heading', fontSize: 150, fontWeight: 700, letterSpacing: -3 }) },
    { ...sub, x: 985, y: 470, w: 820, h: 200, text: textBody('Duplicate a slide, move things around, and Powerprez animates the difference.', { fontSize: 44, color: '@text2', lineHeight: 1.3 }) },
  ], { transition: morph(1800) });

  // Slide 3: word morph
  const sentence = makeText('Ideas move people', { id: 'sentence', x: 160, y: 420, w: W - 320, h: 200 }, { fontFamily: '@heading', fontSize: 140, fontWeight: 700, align: 'center', letterSpacing: -3 });
  const s3 = slide([{ ...circle, x: W - 300, y: -200, w: 500, h: 500, shape: 'ellipse', adj: 0, rot: 0, opacity: 0.35 }, sentence], { transition: morph(1600) });
  const s4 = slide([
    { ...circle, x: -200, y: H - 300, w: 520, h: 520, shape: 'ellipse', adj: 0, rot: 0, opacity: 0.35, fill: { type: 'solid', color: '#30d158' } },
    { ...sentence, text: textBody('People move ideas', { fontFamily: '@heading', fontSize: 140, fontWeight: 700, align: 'center', letterSpacing: -3 }) },
  ], { transition: morph(1800, 'words') });

  // Slide 5: character morph (anagram)
  const word = makeText('LISTEN', { id: 'word', x: 0, y: 400, w: W, h: 260 }, { fontFamily: '@heading', fontSize: 240, fontWeight: 800, align: 'center', letterSpacing: 4, color: '@accent1' });
  const s5 = slide([word], { transition: { ...DEFAULT_TRANSITION, type: 'fade', duration: 700 } });
  const s6 = slide([{ ...word, text: textBody('SILENT', { fontFamily: '@heading', fontSize: 240, fontWeight: 800, align: 'center', letterSpacing: 4, color: '@accent4' }) }], { transition: morph(2000, 'characters') });

  // Slide 7: chart morph + builds
  const chart = makeChart('column', { id: 'chart', x: 160, y: 260, w: 1100, h: 700 });
  const ctitle = makeText('Growth', { id: 'ctitle', x: 160, y: 100, w: 1200, h: 120 }, { fontFamily: '@heading', fontSize: 88, fontWeight: 700 });
  const note = makeShape('roundRect', { id: 'note', x: 1340, y: 380, w: 440, h: 300, adj: 0.12, fill: { type: 'solid', color: '@bg2' }, text: textBody('Up 41% year over year', { fontSize: 48, fontWeight: 600, align: 'center', color: '@text' }, { vAlign: 'middle', autofit: 'none' }) });
  const arrow = makeLine({ id: 'arrow', x: 1260, y: 520, w: 80, h: 0, stroke: { color: '@text2', width: 6, dash: 'solid' }, endArrow: 'arrow', startArrow: 'none' });
  arrow.x1 = 1; arrow.x2 = 0; arrow.y1 = 0.5; arrow.y2 = 0.5;
  const s7 = slide([ctitle, chart, note, arrow], {
    transition: { ...DEFAULT_TRANSITION, type: 'push', direction: 'right', duration: 800 },
    animations: [makeAnimation('note', 'entrance', 'floatIn', { direction: 'down', duration: 700 }), makeAnimation('arrow', 'entrance', 'wipe', { trigger: 'with', direction: 'right', duration: 500, delay: 300 })],
  });
  const s8 = slide([
    { ...ctitle, text: textBody('Growth, 2026', { fontFamily: '@heading', fontSize: 88, fontWeight: 700 }) },
    { ...chart, series: [{ name: '2025', values: [14, 21, 18, 28] }, { name: '2026', values: [22, 30, 37, 44] }] },
    { ...note, y: 260, h: 220, fill: { type: 'solid', color: '@accent2' }, text: textBody('+57%', { fontSize: 96, fontWeight: 800, align: 'center', color: '#000' }, { vAlign: 'middle', autofit: 'none' }) },
  ], { transition: morph(1500) });

  const s9 = slide([
    { ...circle, x: W / 2 - 60, y: H / 2 - 60, w: 120, h: 120, shape: 'star5', adj: 0.4, rot: 180, fill: { type: 'solid', color: '#ffd60a' } },
    makeText('Thank you', { x: 0, y: H / 2 + 120, w: W, h: 140 }, { fontFamily: '@heading', fontSize: 110, fontWeight: 700, align: 'center' }),
  ], { transition: morph(1600) });

  d.slides = [s1, s2, s3, s4, s5, s6, s7, s8, s9];
  return d;
}
