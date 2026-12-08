import type { InputField, SlideElement, SliderRange, TextBody } from '../model/types';
import { textInset } from '../model/shapes';
import { clamp } from '../model/util';
import { formatValue, parseNumber } from './formula';

// ============================================================================
// Answer fields with a slider: the numbers (range, steps, text) and where its parts go.
//
// The slider sits along the bottom of the text box or shape, under the text. It takes its room as
// extra bottom padding (fieldBody), so everything that lays text out (the editor, auto-sizing,
// shrinking, Morph) makes space for it without knowing about sliders.
// ============================================================================

/** Largest start / end a slider can have: every whole number up to here is exact. */
export const SLIDER_LIMIT = 1e15;
const MIN_STEP = 1e-9;

export interface SliderSpec { from: number; to: number; step: number }

/** Digits after the decimal point. */
function decimals(n: number): number {
  const m = /^-?\d*(?:\.(\d+))?(?:e([+-]\d+))?$/i.exec(String(n));
  return m ? clamp((m[1]?.length ?? 0) - Number(m[2] ?? 0), 0, 12) : 0;
}

/** A step that gives about 100 to 1000 stops: 1 for 0–100 or 1–10, 0.01 for 0–1, 10,000 for 0–1,000,000. */
export function autoStep(from: number, to: number): number {
  const p = Math.floor(Math.log10(Math.abs(to - from) / 100) + 1e-9);
  const whole = Number.isInteger(from) && Number.isInteger(to) && Math.abs(to - from) > 1;
  return Math.max(MIN_STEP, Number(`1e${whole ? Math.max(0, p) : p}`));
}

const okEnd = (n: unknown): n is number => typeof n === 'number' && Number.isFinite(n) && Math.abs(n) <= SLIDER_LIMIT;

/** Why a range can't be used, or null. */
export function rangeProblem(r: SliderRange): string | null {
  if (!okEnd(r.from) || !okEnd(r.to)) return 'That number is too big for a slider.';
  if (r.from === r.to) return 'The start and the end need to be different.';
  if (Math.abs(r.to - r.from) < MIN_STEP) return 'The start and the end are too close together.';
  if (r.step != null && !(Number.isFinite(r.step) && r.step >= MIN_STEP)) return 'The step needs to be more than 0.';
  return null;
}

/** The slider of an answer field, or null for one that's only typed into (or has an unusable range: shared decks are untrusted). */
export function sliderOf(input: InputField | null | undefined): SliderSpec | null {
  const r = input?.kind === 'number' ? input.slider : null;
  if (!r || typeof r !== 'object' || !okEnd(r.from) || !okEnd(r.to) || Math.abs(r.to - r.from) < MIN_STEP) return null;
  const step = typeof r.step === 'number' && Number.isFinite(r.step) && r.step >= MIN_STEP ? r.step : autoStep(r.from, r.to);
  return { from: r.from, to: r.to, step };
}

// Stops are counted from the start, one step apart; the end is always the last stop, also when the
// steps don't come out even (0 to 100 in steps of 30: 0, 30, 60, 90, 100).
const spanOf = (s: SliderSpec) => Math.abs(s.to - s.from);
const lastStop = (s: SliderSpec) => Math.max(1, Math.ceil(spanOf(s) / s.step - 1e-9));
function stopAt(s: SliderSpec, k: number): number {
  if (k <= 0) return s.from;
  if (k >= lastStop(s)) return s.to;
  // (|| 0 turns -0 into 0)
  return Number((s.from + Math.sign(s.to - s.from) * k * s.step).toFixed(Math.max(decimals(s.from), decimals(s.step)))) || 0;
}
function nearestStop(s: SliderSpec, v: number): number {
  const span = spanOf(s), last = lastStop(s);
  const d = clamp((v - s.from) * Math.sign(s.to - s.from), 0, span);
  const k = Math.min(last - 1, Math.floor(d / s.step + 1e-9));
  const next = k + 1 >= last ? span : (k + 1) * s.step;
  return next - d <= (d - k * s.step) * (1 + 1e-9) ? k + 1 : k;
}

/** The nearest value the slider can stop at. */
export const snapTo = (s: SliderSpec, v: number) => stopAt(s, nearestStop(s, v));

/** How far along the slider a value is, 0 (start) to 1 (end). */
export const fracOf = (s: SliderSpec, v: number) => clamp((v - s.from) / (s.to - s.from), 0, 1) || 0;
export const valueAt = (s: SliderSpec, frac: number) => snapTo(s, s.from + clamp(frac, 0, 1) * (s.to - s.from));

/** Where the knob is for an answer as entered (the start until there is one). */
export function knobFrac(s: SliderSpec, raw: string | null | undefined): number {
  const n = raw ? parseNumber(raw) : null;
  return n === null ? 0 : fracOf(s, n);
}

/** A value as text: in the field's format, or plainly with as many decimals as the steps have.
 *  Thousands are separated from 10,000 up, so a slider over years shows 1999, not 1,999. */
export function sliderText(s: SliderSpec, n: number, format?: string): string {
  if (format) return formatValue(n, format);
  const d = Math.max(decimals(s.from), decimals(s.to), decimals(s.step));
  const big = Math.max(Math.abs(s.from), Math.abs(s.to)) >= 10000;
  return formatValue(n, (big ? '#,##0' : '0') + (d ? '.' + '#'.repeat(d) : ''));
}

/** What's kept for a typed answer: the nearest stop, or null when it isn't a number. */
export function snapRaw(s: SliderSpec, raw: string): string | null {
  const n = parseNumber(raw);
  return n === null ? null : sliderText(s, snapTo(s, n));
}

/** `by` stops up (to a larger number) or down from an answer. */
export function stepFrom(s: SliderSpec, raw: string, by: number): string {
  const n = parseNumber(raw);
  return sliderText(s, n === null ? s.from : stopAt(s, nearestStop(s, n) + by * Math.sign(s.to - s.from)));
}

/** Start and end for a new slider that suit the value the field has now. */
export function defaultRange(preview: string): SliderRange {
  const n = parseNumber(preview);
  if (n === null || (n >= 0 && n <= 100)) return { from: 0, to: 100 };
  const top = Math.min(SLIDER_LIMIT, Math.abs(n) * 2);
  const p = 10 ** Math.floor(Math.log10(top));
  const nice = Math.min(SLIDER_LIMIT, [1, 2, 5, 10].map((k) => k * p).find((x) => x >= top) ?? top);
  return n < 0 ? { from: -nice, to: nice } : { from: 0, to: nice };
}

// ---------- Where things go ----------

type Inset = [number, number, number, number];
const NO_INSET: Inset = [0, 0, 0, 0];

/** Sizes follow the text size of the box. */
function sizes(fontSize: number) {
  const knob = clamp(fontSize * 0.7, 36, 72), label = clamp(fontSize * 0.5, 24, 44);
  const above = knob * 0.3, between = knob * 0.22;
  return { knob, label, above, between, band: above + knob + between + label * 1.2 };
}

/** Full height the slider takes when the box has room for it. */
export const sliderRoom = (body: TextBody) => sizes(body.style.fontSize).band;
/** Narrowest useful width of a box sized tightly around its text. */
export const sliderMinWidth = (body: TextBody) => Math.ceil(sizes(body.style.fontSize).knob * 8);

/** Height the slider takes in this box: never more than 60% of a box with a fixed size. */
function bandOf(body: TextBody, h: number, inset: Inset): number {
  const full = sliderRoom(body);
  if (body.autofit === 'resize' || body.autofit === 'hug') return full;
  return Math.min(full, Math.max(1, 0.6 * (h * (1 - inset[0] - inset[2]) - body.padding[0] - body.padding[2])));
}

export interface SliderLayout {
  /** Ends and height of the line the knob's centre travels along. */
  x0: number; x1: number; y: number;
  /** Knob radius, track thickness. */
  r: number; t: number;
  /** Left and right edge of the labels, their text size and baseline. */
  left: number; right: number; label: number; ly: number;
  /** Top and height of the whole strip. */
  top: number; band: number;
}

export function sliderLayout(body: TextBody, w: number, h: number, inset: Inset = NO_INSET): SliderLayout {
  const [, ir, ib, il] = inset;
  const [, pr, pb, pl] = body.padding;
  const s = sizes(body.style.fontSize);
  const band = bandOf(body, h, inset), k = band / s.band;
  const left = il * w + pl, right = Math.max(left + 2, w * (1 - ir) - pr);
  const top = h * (1 - ib) - pb - band;
  const r = Math.min((s.knob * k) / 2, (right - left) / 4);
  return {
    x0: left + r, x1: right - r, y: top + (s.above + s.knob / 2) * k, r, t: r * 0.42,
    left, right, label: s.label * k, ly: top + band - s.label * k * 0.3, top, band,
  };
}

const textOfEl = (e: SlideElement) => (e.type === 'text' || e.type === 'shape' ? e.text : null);
export const insetOf = (e: SlideElement): Inset => (e.type === 'shape' ? textInset(e.shape) : NO_INSET);

const padded = new WeakMap<TextBody, { band: number; body: TextBody }>();
/** The text of a box as laid out: with room for the slider below it, when it has one. */
export function fieldBody(e: SlideElement): TextBody | null {
  const body = textOfEl(e);
  if (!body || !sliderOf(e.input)) return body;
  const band = bandOf(body, e.h, insetOf(e));
  const had = padded.get(body);
  if (had && had.band === band) return had.body;
  const [pt, pr, pb, pl] = body.padding;
  const out: TextBody = { ...body, padding: [pt, pr, pb + band, pl] };
  padded.set(body, { band, body: out });
  return out;
}
