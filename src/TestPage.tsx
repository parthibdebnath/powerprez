import { useMemo, useRef, useLayoutEffect, useState } from 'react';
import { sampleDeck } from './model/sample';
import { Player } from './present/Player';
import { MorphStage } from './engine/MorphStage';
import { SlideView } from './render/SlideView';
import type { Deck, SlideElement, TextStyle, TextBody, TextElement } from './model/types';
import { makeText, makeShape, textBody } from './model/defaults';
import { appUrl } from './router';

// Engine test harness:
//   /__test                       → play the sample deck
//   /__test?morph=1&p=0.5         → freeze the morph slide 0→1 at progress p
//   /__test?slide=3               → render slide 3 statically
export default function TestPage() {
  const deck = useMemo(() => sampleDeck(), []);
  const q = new URLSearchParams(location.search);
  const stress = q.get('stress');
  if (stress) {
    const [n, per] = stress.split('x').map(Number);
    import('./model/stress').then(async ({ stressDeck }) => {
      const { saveDoc } = await import('./io/db');
      const t0 = performance.now();
      const d = stressDeck(n || 300, per || 40);
      await saveDoc(d);
      console.log('stress deck saved in', Math.round(performance.now() - t0), 'ms');
      location.href = appUrl(q.get('play') ? `/__test?playdoc=${d.id}` : `/edit/${d.id}`);
    });
    return null;
  }
  if (q.get('textlab')) return <TextLab />;
  const playdoc = q.get('playdoc');
  if (playdoc) return <PlayDoc id={playdoc} />;
  const morphFrom = q.get('morph');
  const still = q.get('slide');
  if (morphFrom != null) return <FrozenMorph deck={deck} to={Number(morphFrom)} p={Number(q.get('p') ?? 0.5)} />;
  if (still != null) {
    const s = deck.slides[Number(still)];
    return <Fit w={deck.width} h={deck.height}><SlideView slide={s} theme={deck.theme} width={deck.width} height={deck.height} mode="present" /></Fit>;
  }
  return <div style={{ position: 'fixed', inset: 0 }}><Player deck={deck} /></div>;
}

function TextLab() {
  const d = useMemo(() => {
    const deck = sampleDeck();
    const T = (html: string, p: Partial<TextElement>, st: Partial<TextStyle> = {}, extra: Partial<TextBody> = {}) => {
      const e = makeText('', p, { fontSize: 30, ...st });
      e.text = { ...textBody(html, { fontSize: 30, ...st }), ...extra };
      e.stroke = { color: '#ff375f', width: 2, dash: 'dash' };
      return e;
    };
    const els: SlideElement[] = [
      T('<p>Shrink on overflow: this paragraph is far too long for its small box, so the text should scale down until it fits neatly inside the dashed outline without spilling out at all.</p>', { x: 40, y: 40, w: 420, h: 160 }, {}, { autofit: 'shrink' }),
      T('<ul><li>Bullet one</li><li>Bullet two<ul><li>Nested circle</li></ul></li></ul><ol><li>First</li><li>Second<ol><li>Sub a</li></ol></li></ol>', { x: 500, y: 40, w: 420, h: 380 }),
      T('<p>Two columns of text flowing from the first column into the second column automatically, like a newsletter layout in a slide.</p>', { x: 960, y: 40, w: 900, h: 160 }, {}, { columns: 2 }),
      T('<p>A <a href="https://example.com">link</a>, <mark>highlight</mark>, E=mc<sup>2</sup>, H<sub>2</sub>O, <b>bold</b> <i>italic</i> <u>under</u> <s>strike</s></p>', { x: 40, y: 460, w: 900, h: 90 }),
      T('<p>tracking and caps</p>', { x: 40, y: 600, w: 600, h: 70 }, { letterSpacing: 20, textTransform: 'uppercase' }),
      T('<p>Bottom aligned</p>', { x: 700, y: 600, w: 300, h: 200 }, { align: 'right' }, { vAlign: 'bottom', autofit: 'none' }),
      makeShape('ellipse', { x: 1100, y: 300, w: 360, h: 360, text: textBody('Text inside an oval wraps within the visible area', { fontSize: 30, align: 'center', color: '#fff' }, { vAlign: 'middle', autofit: 'none' }) }),
      makeShape('triangle', { x: 1500, y: 300, w: 360, h: 320, fill: { type: 'solid', color: '@accent2' }, text: textBody('Triangle text', { fontSize: 30, align: 'center', color: '#fff' }, { vAlign: 'middle', autofit: 'none' }) }),
      makeShape('callout', { x: 1100, y: 720, w: 500, h: 280, fill: { type: 'solid', color: '@accent3' }, text: textBody('Speech bubble with text', { fontSize: 34, align: 'center', color: '#000' }, { vAlign: 'middle', autofit: 'none' }) }),
    ];
    deck.theme = { ...deck.theme, colors: { ...deck.theme.colors, bg: '#ffffff', text: '#1d1d1f', text2: '#6e6e73' }, background: { type: 'solid', color: '#ffffff' } };
    return { deck, slide: { ...deck.slides[0], elements: els, background: null } };
  }, []);
  return <Fit w={d.deck.width} h={d.deck.height}><SlideView slide={d.slide} theme={d.deck.theme} width={d.deck.width} height={d.deck.height} mode="present" /></Fit>;
}

function PlayDoc({ id }: { id: string }) {
  const [deck, setDeck] = useState<Deck | null>(null);
  useLayoutEffect(() => { import('./io/db').then(({ loadDoc }) => loadDoc(id).then((d) => setDeck(d ?? null))); }, [id]);
  if (!deck) return null;
  return <div style={{ position: 'fixed', inset: 0 }}><Player deck={deck} /></div>;
}

function Fit({ w, h, children }: { w: number; h: number; children: React.ReactNode }) {
  const s = Math.min(innerWidth / w, innerHeight / h);
  return (
    <div style={{ position: 'fixed', inset: 0, background: '#000' }}>
      <div style={{ position: 'absolute', left: 0, top: 0, width: w, height: h, transform: `scale(${s})`, transformOrigin: '0 0' }}>{children}</div>
    </div>
  );
}

function FrozenMorph({ deck, to, p }: { deck: ReturnType<typeof sampleDeck>; to: number; p: number }) {
  const a = deck.slides[to - 1], b = deck.slides[to];
  const fr = useRef<HTMLDivElement>(null), tr = useRef<HTMLDivElement>(null);
  const [ready, setReady] = useState(false);
  useLayoutEffect(() => { document.fonts.ready.then(() => setReady(true)); }, []);
  return (
    <Fit w={deck.width} h={deck.height}>
      <div ref={fr} style={{ position: 'absolute', inset: 0 }}><SlideView slide={a} theme={deck.theme} width={deck.width} height={deck.height} mode="present" /></div>
      <div ref={tr} style={{ position: 'absolute', inset: 0, visibility: 'hidden' }}><SlideView slide={b} theme={deck.theme} width={deck.width} height={deck.height} mode="present" /></div>
      {ready && (
        <div style={{ position: 'absolute', inset: 0 }} id="morph-ready">
          <MorphStage from={a} to={b} theme={deck.theme} width={deck.width} height={deck.height} duration={1000} mode={b.transition.morphMode}
            fromRoot={fr.current} toRoot={tr.current} onDone={() => {}} fixedProgress={p} easingName="linear" />
        </div>
      )}
    </Fit>
  );
}
