import { useMemo, useRef, useLayoutEffect, useState } from 'react';
import { sampleDeck } from './model/sample';
import { Player } from './present/Player';
import { MorphStage } from './engine/MorphStage';
import { SlideView } from './render/SlideView';
import type { Deck } from './model/types';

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
      location.href = q.get('play') ? `/__test?playdoc=${d.id}` : `/edit/${d.id}`;
    });
    return null;
  }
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
