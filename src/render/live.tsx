import { createContext, useContext, useMemo, useSyncExternalStore, type ReactNode } from 'react';
import type { Deck, InputField, SlideElement, TextBody } from '../model/types';
import { formatValue, hasTokens, parseNumber, resolveHtml, type Scope } from '../engine/formula';
import { inputFields, live, makeScope } from '../engine/live';
import { sliderOf, sliderText } from '../engine/slider';

/** How text with formulas is shown here: with previews (editor) or with the show's answers. */
export interface LiveScope {
  show: boolean;
  scope: Scope;
  /** Answer fields can be typed into here (the presenter's own screen, not a mirror). */
  canEdit: boolean;
  inputs: Map<string, unknown>;
  varName: (id: string) => string | undefined;
  /** A value as entered (show) or its preview (editor), by id. */
  raw: (id: string) => string | undefined;
}

/** No provider (home screen cards…): formulas are left as written. */
export const LiveCtx = createContext<LiveScope | null>(null);

const noSub = () => () => {};
const zero = () => 0;
/** Re-render on a new answer (only where answers are shown). */
export function useLiveVersion(on = true): number {
  return useSyncExternalStore(on ? live.subscribe : noSub, on ? live.version : zero, zero);
}

export function LiveProvider({ deck, show, canEdit = false, children }: { deck: Pick<Deck, 'slides' | 'variables'>; show: boolean; canEdit?: boolean; children: ReactNode }) {
  const vars = deck.variables;
  const inputs = inputFields(deck);
  // Only a change to the values themselves (or to which have answer fields) re-renders text:
  // editing anything else on a slide leaves this the same object.
  const sig = useMemo(() => [...inputs.keys()].sort().join(','), [inputs]);
  const value = useMemo<LiveScope>(() => {
    const list = vars || [];
    const names = new Map(list.map((v) => [v.id, v.name]));
    return { show, canEdit, inputs, scope: makeScope(list, show, inputs), varName: (id) => names.get(id), raw: show ? live.get : (id) => list.find((v) => v.id === id)?.value };
  }, [vars, show, canEdit, sig]); // eslint-disable-line
  return <LiveCtx.Provider value={value}>{children}</LiveCtx.Provider>;
}

/** Text HTML with its {{ formulas }} worked out. */
export function useLiveHtml(html: string): string {
  const ctx = useContext(LiveCtx);
  const has = !!ctx && hasTokens(html);
  const ver = useLiveVersion(has && ctx!.show);
  return useMemo(() => (has ? resolveHtml(html, ctx!.scope, { editor: !ctx!.show }) : html), [html, has, ver, ctx]); // eslint-disable-line
}

// ---------- Answer fields ----------

/** What an answer field shows for a value: the number in the field's format, or the text as typed. */
export function shownAnswer(input: InputField, raw: string): string {
  const slider = sliderOf(input);
  if (slider) { const n = parseNumber(raw); return n === null ? raw : sliderText(slider, n, input.format); }
  if (input.kind === 'number' && input.format) {
    const n = parseNumber(raw);
    if (n !== null) return formatValue(n, input.format);
  }
  return raw;
}

const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

/** The field's text with the answer in place of the prompt, keeping the first line's formatting. */
export function answerHtml(html: string, text: string): string {
  const m = /^\s*(<(p|li|ul|ol)\b[^>]*>)?((?:<(?:span|b|strong|i|em|u|s|font|mark|sup|sub)\b[^>]*>)*)/i.exec(html);
  const block = m?.[1] && /^<p/i.test(m[1]) ? m[1] : '<p>';
  const inline = m?.[3] || '';
  const close = [...inline.matchAll(/<(\w+)/g)].map((x) => `</${x[1]}>`).reverse().join('');
  return `${block}${inline}${esc(text)}${close}</p>`;
}

/** The element as it should look now: an answer field that's been filled in shows its answer. */
export function useShownElement<T extends SlideElement>(el: T): T {
  const ctx = useContext(LiveCtx);
  const input = ctx?.show && (el.type === 'text' || el.type === 'shape') ? el.input : null;
  useLiveVersion(!!input);
  const raw = input ? live.get(input.varId) : undefined;
  return useMemo(() => (input && raw ? withAnswer(el, input, raw) : el), [el, input, raw]);
}

export function withAnswer<T extends SlideElement>(el: T, input: InputField, raw: string): T {
  const body: TextBody | null = el.type === 'text' ? el.text : el.type === 'shape' ? el.text : null;
  if (!body) return el;
  // a slider's text can show the answer itself ("{{ guess }} people"), so it stays
  if (hasTokens(body.html) && sliderOf(input)) return el;
  return { ...el, text: { ...body, html: answerHtml(body.html, shownAnswer(input, raw)) } };
}

/** Non-hook version (Morph builds its own copies of the objects). */
export function shownElement<T extends SlideElement>(el: T, ctx: LiveScope | null): T {
  if (!ctx?.show || (el.type !== 'text' && el.type !== 'shape') || !el.input) return el;
  const raw = live.get(el.input.varId);
  return raw ? withAnswer(el, el.input, raw) : el;
}
