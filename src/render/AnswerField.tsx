import { useEffect, useLayoutEffect, useRef, useState, type CSSProperties, type ReactNode } from 'react';
import type { ShapeElement, TextElement, Theme } from '../model/types';
import { live } from '../engine/live';
import { parseNumber, TOKEN_RE } from '../engine/formula';
import { fieldBody, insetOf, sliderLayout, sliderOf, snapRaw, stepFrom } from '../engine/slider';
import { textBoxStyle, textContentStyle } from './TextView';
import { htmlToText } from '../model/util';
import { useLiveVersion } from './live';
import { SliderStrip, sliding } from './Slider';

// ============================================================================
// An answer field during the show. Click it, press Tab, or (number fields) just start typing:
// the text becomes a text field with a caret, and everything that uses the value updates as
// you type. Enter or Tab keeps the answer, Esc puts back what was there before. Clicking
// elsewhere keeps the answer without moving the show on.
// A field with a slider can also be dragged (see Slider.tsx); typed numbers go to its nearest stop.
// ============================================================================

export const ANSWER_EVENT = 'pp-answer';
export interface AnswerStart { char?: string }

/** Starting characters that begin a number answer from the keyboard. */
export const NUMBER_START = /^[0-9$€£¥₹.]$/;

// A click that ends an answer (by clicking somewhere else) shouldn't also advance the show.
let swallowUntil = 0;
if (typeof window !== 'undefined') {
  window.addEventListener('pointerdown', (e) => {
    const a = document.activeElement;
    if (a instanceof HTMLElement && a.classList.contains('live-input') && !(e.target instanceof Element && e.target.closest('.live-field, .live-slider'))) swallowUntil = performance.now() + 1500;
  }, true);
}
/** True (once) for the click that ended an answer. */
export function swallowAnswerClick(): boolean {
  if (performance.now() < swallowUntil) { swallowUntil = 0; return true; }
  return false;
}
/** Is an answer being typed (or a slider dragged) right now? */
export const answering = () => sliding() || (document.activeElement instanceof HTMLElement && document.activeElement.classList.contains('live-input'));

/** Answer fields that can be typed into in this part of the page, in reading order. */
export function answerFields(root: ParentNode | null | undefined, kind?: 'number'): HTMLElement[] {
  if (!root) return [];
  const all = [...root.querySelectorAll<HTMLElement>('.live-field' + (kind ? `[data-kind="${kind}"]` : ''))];
  return all.filter((f) => getComputedStyle(f).visibility !== 'hidden' && !f.closest('[aria-hidden="true"]'))
    .sort((a, b) => { const p = a.getBoundingClientRect(), q = b.getBoundingClientRect(); return Math.abs(p.top - q.top) > 8 ? p.top - q.top : p.left - q.left; });
}
export function startAnswer(field: HTMLElement, char?: string) {
  field.dispatchEvent(new CustomEvent<AnswerStart>(ANSWER_EVENT, { detail: { char } }));
}

export function AnswerField({ el, theme, promptHtml, children }: { el: TextElement | ShapeElement; theme: Theme; promptHtml: string; children: (hideText: boolean) => ReactNode }) {
  const input = el.input!;
  const varId = input.varId;
  useLiveVersion();
  const value = live.get(varId) ?? '';
  const [editing, setEditing] = useState(false);
  const [bad, setBad] = useState(false);
  const before = useRef('');
  const host = useRef<HTMLDivElement>(null);
  const field = useRef<HTMLInputElement>(null);
  const pending = useRef<string | undefined>(undefined);
  const done = useRef(false);
  const [typo, setTypo] = useState<CSSProperties>({});
  const body = fieldBody(el)!;
  const slider = sliderOf(input);

  const start = (char?: string) => {
    if (editing) { field.current?.focus(); return; }
    // match the look of the text as drawn (its first line may have its own size or colour)
    const tb = host.current?.parentElement?.querySelector<HTMLElement>('.tb');
    if (tb) {
      const w = document.createTreeWalker(tb, NodeFilter.SHOW_TEXT);
      let n = w.nextNode();
      while (n && !n.textContent?.trim()) n = w.nextNode();
      const cs = getComputedStyle((n?.parentElement as HTMLElement) || tb);
      setTypo({ fontFamily: cs.fontFamily, fontSize: cs.fontSize, fontWeight: cs.fontWeight as CSSProperties['fontWeight'], fontStyle: cs.fontStyle, color: cs.color, letterSpacing: cs.letterSpacing });
    }
    before.current = live.get(varId) ?? '';
    pending.current = char;
    done.current = false;
    setBad(false);
    setEditing(true);
  };

  useLayoutEffect(() => {
    if (!editing) return;
    const f = field.current;
    if (!f) return;
    f.focus({ preventScroll: true });
    if (pending.current != null) {
      f.value = pending.current;
      live.set(varId, pending.current);
      pending.current = undefined;
      f.setSelectionRange(f.value.length, f.value.length);
    } else f.select();
  }, [editing]); // eslint-disable-line

  useEffect(() => {
    const h = host.current;
    if (!h) return;
    const on = (e: Event) => start((e as CustomEvent<AnswerStart>).detail?.char);
    h.addEventListener(ANSWER_EVENT, on);
    return () => h.removeEventListener(ANSWER_EVENT, on);
  });

  const valid = (v: string) => input.kind !== 'number' || !v.trim() || parseNumber(v) !== null;
  /** The answer as kept: a slider only takes the values it can stop at. */
  const kept = (v: string) => (slider && v ? snapRaw(slider, v) ?? v : v);

  const finish = (how: 'keep' | 'undo', thenNext = false) => {
    const f = field.current;
    const v = (f?.value ?? '').trim();
    if (how === 'keep' && !valid(v)) {
      setBad(false);
      requestAnimationFrame(() => setBad(true));
      return;
    }
    live.set(varId, how === 'keep' ? kept(v) : before.current);
    done.current = true;
    setEditing(false);
    setBad(false);
    f?.blur();
    if (thenNext) {
      // on to the next field of the slide
      const root = host.current?.closest('.slide');
      const all = answerFields(root);
      const i = all.findIndex((x) => x === host.current);
      const nx = all[(i + 1) % all.length];
      if (nx && nx !== host.current) requestAnimationFrame(() => startAnswer(nx));
    }
  };

  const inset = insetOf(el);
  const boxStyle = textBoxStyle(body, el.w, el.h, inset);
  const base = textContentStyle(body, theme);
  const fieldStyle: CSSProperties = {
    ...base, ...typo, width: '100%', whiteSpace: 'pre', overflow: 'hidden', columnCount: undefined,
    background: 'transparent', border: 0, outline: 0, padding: 0, margin: 0, height: `${Math.max(1, body.style.lineHeight)}em`,
    caretColor: (typo.color as string) || (base.color as string), boxShadow: 'none', borderRadius: 0,
  };
  const prompt = htmlToText(slider ? promptHtml.replace(TOKEN_RE, '') : promptHtml).trim().split('\n')[0] || '';
  const sl = slider && sliderLayout(el.text!, el.w, el.h, inset);

  return (
    <>
      {children(editing)}
      <div ref={host} className={'live-field' + (editing ? ' editing' : '') + (value ? ' filled' : '')} data-kind={input.kind}
        onPointerDown={(e) => e.stopPropagation()}
        onClick={(e) => { e.stopPropagation(); start(); }}
        style={{ position: 'absolute', inset: 0, cursor: 'text', transform: el.flipH || el.flipV ? `scale(${el.flipH ? -1 : 1},${el.flipV ? -1 : 1})` : undefined }}>
        {editing && (
          <div style={{ ...boxStyle, pointerEvents: 'auto' }}>
            <input ref={field} className={'live-input' + (bad ? ' bad' : '')} style={fieldStyle}
              defaultValue={value} placeholder={prompt} spellCheck={false} autoComplete="off" autoCorrect="off" autoCapitalize="off"
              inputMode={input.kind === 'number' && !(slider && Math.min(slider.from, slider.to) < 0) ? 'decimal' : 'text'} enterKeyHint="done" aria-label={prompt || 'Answer'}
              onChange={(e) => { live.set(varId, e.target.value); if (bad) setBad(false); }}
              onKeyDown={(e) => {
                e.stopPropagation();
                if (e.key === 'Enter') { e.preventDefault(); finish('keep'); }
                else if (e.key === 'Escape') { e.preventDefault(); finish('undo'); }
                else if (slider && (e.key === 'ArrowUp' || e.key === 'ArrowDown')) {
                  e.preventDefault();
                  const v = stepFrom(slider, e.currentTarget.value, (e.key === 'ArrowUp' ? 1 : -1) * (e.shiftKey ? 10 : 1));
                  e.currentTarget.value = v;
                  live.set(varId, v);
                  if (bad) setBad(false);
                } else if (e.key === 'Tab') { e.preventDefault(); finish('keep', true); }
              }}
              onBlur={() => { if (done.current) return; done.current = true; if (field.current) { const v = field.current.value.trim(); live.set(varId, valid(v) ? kept(v) : before.current); setEditing(false); setBad(false); } }}
            />
          </div>
        )}
        {slider && sl && (
          <SliderStrip spec={slider} varId={varId} knob={sl.r / (sl.x1 - sl.x0)} x0={sl.x0 - sl.left} x1={sl.right - sl.x1}
            style={{ position: 'absolute', left: sl.left, top: sl.top, width: sl.right - sl.left, height: sl.band }} />
        )}
      </div>
    </>
  );
}
