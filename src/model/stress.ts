import type { Deck, SlideElement, ShapeKind } from './types';
import { makeDeck, makeShape, makeText, makeChart, makeTable, makeLine, DEFAULT_TRANSITION, makeAnimation, textBody } from './defaults';
import { uid } from './util';

// Large synthetic deck for stress tests: many slides, many elements, morph everywhere.
export function stressDeck(slides = 300, perSlide = 40): Deck {
  const d = makeDeck('graphite', `Stress ${slides}×${perSlide}`);
  const kinds: ShapeKind[] = ['rect', 'roundRect', 'ellipse', 'star5', 'hexagon', 'arrowRight', 'triangle', 'diamond', 'heart', 'cloud'];
  // Stable element ids across slides so everything morphs.
  const ids = Array.from({ length: perSlide }, () => uid());
  let seed = 7;
  const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  d.slides = Array.from({ length: slides }, (_, si) => {
    const els: SlideElement[] = [];
    for (let i = 0; i < perSlide; i++) {
      const x = rnd() * 1700, y = rnd() * 900, w = 60 + rnd() * 260, h = 40 + rnd() * 200;
      const k = i % 10;
      let e: SlideElement;
      if (k === 0) e = makeText(`Slide ${si + 1} — item ${i}`, { x, y, w: 520, h: 70 }, { fontSize: 36, fontWeight: 600 });
      else if (k === 1) e = makeText('The quick brown fox jumps over the lazy dog', { x, y, w: 600, h: 120 }, { fontSize: 28 });
      else if (k === 2 && i < 20) e = makeChart(['column', 'line', 'pie'][si % 3] as 'column', { x, y, w: 500, h: 320 });
      else if (k === 3 && i < 20) e = makeTable(4, 3, { x, y, w: 480, h: 220 });
      else if (k === 4) e = makeLine({ x, y, w, h: 0, endArrow: 'arrow' });
      else e = makeShape(kinds[(i + si) % kinds.length], {
        x, y, w, h, rot: rnd() * 40 - 20,
        fill: i % 3 === 0 ? { type: 'gradient', kind: 'linear', angle: rnd() * 360, stops: [{ offset: 0, color: '@accent1' }, { offset: 1, color: '@accent3' }] } : { type: 'solid', color: `@accent${1 + ((i + si) % 6)}` },
        text: i % 4 === 0 ? textBody(String(i), { align: 'center', color: '#fff', fontSize: 32 }, { vAlign: 'middle', autofit: 'none' }) : null,
      });
      e.id = ids[i];
      els.push(e);
    }
    return {
      id: uid(), elements: els, background: null, notes: `Notes for slide ${si + 1}`,
      transition: { ...DEFAULT_TRANSITION, type: si % 5 === 4 ? 'push' : 'morph', duration: 1200, morphMode: si % 7 === 3 ? 'words' : 'objects' },
      animations: si % 6 === 0 ? [makeAnimation(ids[5], 'entrance', 'fade'), makeAnimation(ids[6], 'emphasis', 'spin', { trigger: 'with' })] : [],
      advanceAfter: null,
    };
  });
  return d;
}
