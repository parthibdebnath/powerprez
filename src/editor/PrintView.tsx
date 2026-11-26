import { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { useEditor } from '../store/editor';
import { SlideView } from '../render/SlideView';
import { stateAfter, buildSteps } from '../engine/animations';
import { warmUp } from '../present/Slideshow';
import { Sheet } from '../ui/Dialog';
import { Checkbox } from '../ui/controls';

// PDF export via the browser's print pipeline: vector text, exact fonts.
// Each slide is laid out at 13.333in × 7.5in (PowerPoint's 16:9 size).
export function PrintView({ onDone }: { onDone: () => void }) {
  const deck = useEditor((s) => s.deck)!;
  const [opts, setOpts] = useState({ notes: false, skipped: false, open: true });
  const [printing, setPrinting] = useState(false);

  useEffect(() => {
    if (!printing) return;
    let cancelled = false;
    warmUp(deck).then(() => {
      if (cancelled) return;
      document.documentElement.classList.add('printing');
      const done = () => { document.documentElement.classList.remove('printing'); onDone(); };
      window.addEventListener('afterprint', done, { once: true });
      setTimeout(() => window.print(), 50);
    });
    return () => { cancelled = true; };
  }, [printing]); // eslint-disable-line

  const ratio = deck.width / deck.height;
  const pageW = ratio > 1.5 ? 13.333 : 10, pageH = 7.5;
  const scale = (pageW * 96) / deck.width;
  const slides = deck.slides.filter((s) => opts.skipped || !s.hidden);

  return (
    <>
      {!printing && (
        <Sheet open onClose={onDone} width={360}>
          <div className="sheet-head">Export PDF</div>
          <div className="sheet-body" style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
            <div className="label-2 small">Choose “Save as PDF” as the destination in the print dialog.</div>
            <Checkbox checked={opts.notes} onChange={(v) => setOpts({ ...opts, notes: v })} label="Include presenter notes" />
            <Checkbox checked={opts.skipped} onChange={(v) => setOpts({ ...opts, skipped: v })} label="Include skipped slides" />
          </div>
          <div className="sheet-foot">
            <button className="btn large" onClick={onDone}>Cancel</button>
            <button className="btn large primary" onClick={() => setPrinting(true)}>Export…</button>
          </div>
        </Sheet>
      )}
      {printing && createPortal(
        <div className="print-root">
          <style>{`@page { size: ${pageW}in ${opts.notes ? pageH * 1.6 : pageH}in; margin: 0; }`}</style>
          {slides.map((s) => {
            const st = stateAfter(s, buildSteps(s), 999);
            return (
              <div key={s.id} className="print-page" style={{ width: `${pageW}in`, height: `${opts.notes ? pageH * 1.6 : pageH}in` }}>
                <div style={{ width: deck.width * scale, height: deck.height * scale, position: 'relative', overflow: 'hidden' }}>
                  {/* zoom (not transform) — Chrome's PDF path mis-scales transformed layers */}
                  <div style={{ position: 'absolute', left: 0, top: 0, width: deck.width, height: deck.height, zoom: scale } as React.CSSProperties}>
                    <SlideView slide={s} theme={deck.theme} width={deck.width} height={deck.height} mode="thumb" hiddenIds={st.hidden}
                      slideNumber={deck.settings.showSlideNumbers ? deck.slides.indexOf(s) + 1 : undefined} />
                  </div>
                </div>
                {opts.notes && <div className="print-notes">{s.notes}</div>}
              </div>
            );
          })}
        </div>,
        document.body,
      )}
    </>
  );
}
