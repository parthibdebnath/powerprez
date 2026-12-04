import type { Animation as Build, SlideElement } from '../model/types';
import { ownTextBlock } from '../render/ownText';

// "Typing" build: a text box's contents appear as if typed live, character by character
// (or word by word), with an optional blinking cursor. The final layout is fixed from the
// start (no reflow while typing), which keeps it smooth on low-end machines.
//
// Timing is driven by a WAAPI animation on the element, so the player's existing
// machinery (delays, "after previous", click-to-skip via finish()) works unchanged.

export const TYPING_DEFAULTS = { speed: 18, human: true, cursor: true, unit: 'char' as 'char' | 'word' };

export const typingOpts = (a: Build) => ({
  speed: Math.max(1, a.typeSpeed ?? TYPING_DEFAULTS.speed),
  human: a.typeHuman ?? TYPING_DEFAULTS.human,
  cursor: a.typeCursor ?? TYPING_DEFAULTS.cursor,
  unit: a.typeUnit ?? TYPING_DEFAULTS.unit,
});

export const isTyping = (a: Build) => a.kind === 'entrance' && a.effect === 'typewriter';

const textHtml = (el: SlideElement | undefined) => (el?.type === 'text' ? el.text.html : el?.type === 'shape' ? el.text?.html : undefined);

/** Plain text in reveal order; paragraph breaks become '\n'. */
export function plainText(html: string): string {
  return html
    .replace(/<\/(p|div|li)>|<br\s*\/?>/gi, '\n')
    .replace(/<[^>]*>/g, '')
    .replace(/&nbsp;/g, ' ').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&amp;/g, '&')
    .replace(/\n+$/, '');
}

function rng(seed: string) {
  let h = 2166136261;
  for (let i = 0; i < seed.length; i++) h = Math.imul(h ^ seed.charCodeAt(i), 16777619);
  return () => { h ^= h << 13; h ^= h >>> 17; h ^= h << 5; return ((h >>> 0) % 10000) / 10000; };
}

/** Reveal time (ms from start) for each character of `text`; last entry ≈ total duration. */
export function typingSchedule(text: string, a: Build, seed = a.id): number[] {
  const o = typingOpts(a);
  const base = 1000 / o.speed;
  const r = rng(seed);
  const times: number[] = [];
  let t = 0;
  let wordStart = 0;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i], prev = text[i - 1];
    if (o.unit === 'word') {
      // whole word appears at once; time advances per word (by its length, so speed stays in chars/s)
      if (i === 0 || (/\s/.test(prev) && !/\s/.test(ch))) {
        if (i > 0) t += (i - wordStart) * base * (o.human ? 0.75 + r() * 0.5 : 1);
        wordStart = i;
      }
      times.push(t);
      continue;
    }
    let d = base;
    if (o.human) {
      d *= 0.55 + r() * 0.9;                     // uneven keystrokes
      if (/[.!?]/.test(prev ?? '')) d *= 3.2;     // pause after a sentence
      else if (/[,;:]/.test(prev ?? '')) d *= 1.9;
      else if (prev === '\n') d *= 3.5;          // new paragraph
    } else if (prev === '\n') d *= 2;
    if (i > 0) t += d;
    times.push(t);
  }
  return times;
}

/** Duration of a typing build for this element (0 if it has no text). */
export function typingDuration(a: Build, el: SlideElement | undefined): number {
  const html = textHtml(el);
  if (!html) return a.duration;
  // a live value's length isn't known ahead: count it as a typical short number
  const text = plainText(html.replace(/\{\{[\s\S]*?\}\}/g, '00000'));
  if (!text) return a.duration;
  const s = typingSchedule(text, a);
  return Math.round(s[s.length - 1] + 1000 / typingOpts(a).speed);
}

/**
 * Run a typing build on a rendered element. Returns the timing animation
 * (finish() = reveal everything). Restores the original markup when done.
 */
export function runTyping(node: HTMLElement, a: Build, opacity: number, delay: number, duration: number): Animation | null {
  const tb = ownTextBlock(node);
  if (!tb) return null;
  const original = tb.innerHTML;
  const o = typingOpts(a);

  // Wrap every character in a span (layout is unchanged: spans are plain inline boxes).
  const chars: HTMLSpanElement[] = [];
  const walker = document.createTreeWalker(tb, NodeFilter.SHOW_TEXT);
  const texts: Text[] = [];
  for (let n = walker.nextNode(); n; n = walker.nextNode()) texts.push(n as Text);
  const owners: (HTMLElement | null)[] = [];
  let text = '';
  for (const tn of texts) {
    const frag = document.createDocumentFragment();
    const li = tn.parentElement?.closest('li') ?? null;
    for (const ch of tn.data) {
      const s = document.createElement('span');
      s.className = 'tc';
      s.textContent = ch;
      frag.append(s);
      chars.push(s);
      owners.push(li);
      text += ch;
    }
    tn.replaceWith(frag);
  }
  if (!chars.length) { tb.innerHTML = original; return null; }
  tb.classList.add('typing');
  const caret = document.createElement('span');
  caret.className = 'tcaret';
  if (o.cursor) chars[0].before(caret);

  // Schedule from the DOM text, scaled to the planned duration so step timing stays exact.
  const sched = typingSchedule(text, a);
  const end = sched[sched.length - 1] || 1;
  const k = (duration - 1000 / o.speed) / end;

  const anim = node.animate([{ opacity: 0 }, { opacity, offset: 0.0001 }, { opacity }], { duration: Math.max(1, duration), delay, fill: 'both', easing: 'linear' });
  let shown = 0;
  let raf = 0;
  const reveal = (upto: number) => {
    for (; shown < upto; shown++) {
      chars[shown].classList.add('on');
      owners[shown]?.classList.add('on');
    }
    if (o.cursor && shown > 0) chars[shown - 1].after(caret);
  };
  let restored = false;
  const restore = () => {
    if (restored) return;
    restored = true;
    cancelAnimationFrame(raf);
    tb.classList.remove('typing');
    tb.innerHTML = original;
  };
  const tick = () => {
    const t = (Number(anim.currentTime) || 0) - delay;
    if (t >= 0) {
      let i = shown;
      while (i < chars.length && sched[i] * k <= t) i++;
      if (i !== shown) reveal(i);
      caret.classList.toggle('typing-now', t < duration - 1000 / o.speed);
    }
    if (anim.playState === 'running' || anim.playState === 'paused') raf = requestAnimationFrame(tick);
  };
  raf = requestAnimationFrame(tick);
  anim.addEventListener('finish', () => { reveal(chars.length); restore(); });
  anim.addEventListener('cancel', restore);
  return anim;
}
