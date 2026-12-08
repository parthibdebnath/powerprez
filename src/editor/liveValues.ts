import type { Deck, ID, InputField, SlideElement, SliderRange, TextBody, Variable } from '../model/types';
import type { Draft } from 'immer';
import { update, updateElements, useEditor, toast } from '../store/editor';
import { cleanName, namesIn, renameInHtml, tokensIn, NAME_RE, RESERVED } from '../engine/formula';
import { uid } from '../model/util';
import { defaultRange, fieldBody, insetOf, rangeProblem, sliderOf, sliderRoom, snapRaw } from '../engine/slider';
import { getActiveEditor, execFormat } from './TextEditor';
import { textBody } from '../model/defaults';
import { findDeep } from '../model/groupGeom';

// Live values in the editor: named values, answer fields, and formulas in text.

type AnyEl = Draft<SlideElement> | SlideElement;

/** Every rich text of the deck (text boxes, shapes, table cells), for reading or rewriting. */
function eachHtml(d: Pick<Deck, 'slides'>, fn: (html: string) => string | void) {
  const walk = (els: AnyEl[]) => els.forEach((e) => {
    if ((e.type === 'text' || e.type === 'shape') && e.text) { const r = fn(e.text.html); if (typeof r === 'string') e.text.html = r; }
    if (e.type === 'table') e.cells.forEach((row) => row.forEach((c) => { const r = fn(c.html); if (typeof r === 'string') c.html = r; }));
    if (e.type === 'group') walk(e.children);
  });
  d.slides.forEach((s) => walk(s.elements));
}

/** Names used by formulas anywhere in the deck. */
export function namesUsed(d: Pick<Deck, 'slides'>): Set<string> {
  const out = new Set<string>();
  eachHtml(d, (h) => { for (const t of tokensIn(h)) for (const n of namesIn(t.split('|')[0])) out.add(n.toLowerCase()); });
  return out;
}

export function uniqueName(vars: Variable[], base: string): string {
  const b = cleanName(base) || 'value';
  const taken = new Set(vars.map((v) => v.name.toLowerCase()));
  if (!taken.has(b.toLowerCase())) return b;
  for (let i = 2; ; i++) if (!taken.has(`${b}${i}`.toLowerCase())) return `${b}${i}`;
}

/** Why a name can't be used, or null. */
export function nameProblem(vars: Variable[], name: string, self?: ID): string | null {
  if (!name) return 'Give it a name.';
  if (!NAME_RE.test(name)) return 'Letters, digits and _ only, starting with a letter.';
  if (RESERVED.has(name.toLowerCase())) return `“${name}” is a word formulas already use.`;
  if (vars.some((v) => v.id !== self && v.name.toLowerCase() === name.toLowerCase())) return `There's already a value called “${name}”.`;
  return null;
}

export function addVariable(base = 'value', value = ''): ID {
  const id = uid();
  update((d) => {
    d.variables ||= [];
    d.variables.push({ id, name: uniqueName(d.variables, base), value });
  });
  return id;
}

export function setVariableValue(id: ID, value: string) {
  update((d) => { const v = d.variables?.find((x) => x.id === id); if (v) v.value = value.slice(0, 200); }, { key: 'var-value:' + id });
}

/** Rename a value, and every formula that uses it. */
export function renameVariable(id: ID, raw: string): boolean {
  const deck = useEditor.getState().deck;
  const v = deck?.variables?.find((x) => x.id === id);
  if (!deck || !v) return false;
  const name = raw.trim();
  if (name === v.name) return true;
  const problem = nameProblem(deck.variables || [], name, id);
  if (problem) { toast(problem); return false; }
  const from = v.name;
  update((d) => {
    const x = d.variables!.find((y) => y.id === id)!;
    x.name = name;
    eachHtml(d, (h) => (h.includes('{{') ? renameInHtml(h, from, name) : undefined));
  });
  return true;
}

/** Remove a value; its answer fields go back to plain text. */
export function deleteVariable(id: ID) {
  const deck = useEditor.getState().deck;
  const v = deck?.variables?.find((x) => x.id === id);
  let used = 0;
  if (deck && v) eachHtml(deck, (h) => { for (const t of tokensIn(h)) if (namesIn(t.split('|')[0]).some((n) => n.toLowerCase() === v.name.toLowerCase())) used++; });
  if (used) toast(`Removed “${v!.name}”: ${used} formula${used > 1 ? 's use' : ' uses'} it and now show${used > 1 ? '' : 's'} a warning. Undo to bring it back.`);
  update((d) => {
    d.variables = (d.variables || []).filter((v) => v.id !== id);
    const walk = (els: Draft<SlideElement>[]) => els.forEach((e) => { if (e.input?.varId === id) e.input = null; if (e.type === 'group') walk(e.children); });
    d.slides.forEach((s) => walk(s.elements));
  });
}

/** Turn a text box or shape into an answer field (or back). */
export function setAnswerField(el: SlideElement, on: boolean) {
  const deck = useEditor.getState().deck!;
  if (on) {
    let varId = el.input?.varId;
    const id = uid();
    const vars = deck.variables || [];
    const name = uniqueName(vars, vars.some((v) => v.name === 'guess') ? 'answer' : 'guess');
    update((d) => {
      d.variables ||= [];
      if (!varId || !d.variables.some((v) => v.id === varId)) { d.variables.push({ id, name, value: '50' }); varId = id; }
    });
    updateElements([el.id], (e) => {
      if (e.type !== 'text' && e.type !== 'shape') return;
      if (!e.text) e.text = textBody('', { align: 'center' }, { vAlign: 'middle', autofit: 'none' }) as Draft<TextBody>;
      if (!e.text.html.replace(/<[^>]*>/g, '').trim()) e.text.html = '<p>Type here</p>';
      e.input = { varId: varId!, kind: 'number' };
    });
    return;
  }
  const varId = el.input?.varId;
  const shrink = roomFor(el, false);
  updateElements([el.id], (e) => { e.input = null; if (shrink) e.h = Math.max(20, e.h + shrink); });
  if (!varId) return;
  // forget the value too, unless something else still uses it
  const after = useEditor.getState().deck!;
  const v = after.variables?.find((x) => x.id === varId);
  if (!v) return;
  let fields = 0;
  const walk = (els: SlideElement[]) => els.forEach((e) => { if (e.input?.varId === varId) fields++; if (e.type === 'group') walk(e.children); });
  after.slides.forEach((s) => walk(s.elements));
  if (!fields && !namesUsed(after).has(v.name.toLowerCase())) update((d) => { d.variables = (d.variables || []).filter((x) => x.id !== varId); });
}

export function setAnswerOptions(elId: ID, p: Partial<InputField>) {
  updateElements([elId], (e) => { if (e.input) Object.assign(e.input, p); }, { key: 'answer:' + elId });
}

// ---------- Sliders ----------

/** Ranges of sliders turned off this session, to bring back when they're turned on again. */
const lastRange = new Map<string, SliderRange>();

/** Change an answer field and keep its preview a value its slider can have, as one undo step. */
function updateField(id: ID, fn: (e: SlideElement) => void) {
  const { slideId } = useEditor.getState();
  update((d) => {
    const s = d.slides.find((x) => x.id === slideId);
    const e = s && findDeep(s.elements as SlideElement[], id);
    if (!e?.input) return;
    fn(e);
    const v = d.variables?.find((x) => x.id === e.input!.varId), spec = sliderOf(e.input);
    if (v && spec) v.value = snapRaw(spec, v.value) ?? '';
  });
}

/** How much taller (or shorter) a box with a fixed size gets with or without a slider, so its text keeps its room. */
function roomFor(el: SlideElement, slider: boolean): number {
  const body = el.type === 'text' || el.type === 'shape' ? el.text : null;
  if (!body || body.autofit === 'resize' || body.autofit === 'hug' || slider === !!sliderOf(el.input)) return 0;
  const [it, , ib] = insetOf(el);
  return (slider ? sliderRoom(body) : body.padding[2] - fieldBody(el)!.padding[2]) / Math.max(0.2, 1 - it - ib);
}

/** How an answer is given: typed as a number, with a slider (typing works too), or typed as text. */
export function setAnswerKind(el: SlideElement, to: 'number' | 'slider' | 'text') {
  const had = sliderOf(el.input);
  if (!el.input || (to === 'slider') === !!had && el.input.kind === (to === 'text' ? 'text' : 'number')) return;
  const { docId, deck } = useEditor.getState();
  const key = `${docId}:${el.id}`;
  if (had) lastRange.set(key, { ...el.input.slider! });
  const preview = deck?.variables?.find((v) => v.id === el.input!.varId)?.value ?? '';
  const grow = roomFor(el, to === 'slider');
  updateField(el.id, (e) => {
    e.h = Math.max(20, e.h + grow);
    e.input!.kind = to === 'text' ? 'text' : 'number';
    e.input!.slider = to === 'slider' ? { ...(lastRange.get(key) ?? defaultRange(preview)) } : null;
  });
}

/** Change a slider's start, end or step (null = automatic). False when the result can't be used. */
export function setSliderRange(el: SlideElement, p: { from?: number; to?: number; step?: number | null }): boolean {
  const cur = el.input?.slider;
  if (!cur) return false;
  const next: SliderRange = { from: p.from ?? cur.from, to: p.to ?? cur.to };
  const step = p.step === undefined ? cur.step : p.step;
  if (step != null) next.step = step;
  const problem = rangeProblem(next);
  if (problem) { toast(problem); return false; }
  updateField(el.id, (e) => { e.input!.slider = next; });
  return true;
}

/** Put a formula into a text: at the caret while editing it, otherwise as a new last line. */
export function insertFormula(el: SlideElement, formula: string) {
  const token = `{{ ${formula.trim()} }}`;
  const editing = useEditor.getState().editingId === el.id && getActiveEditor();
  if (editing) { execFormat('insertText', token); return; }
  updateElements([el.id], (e) => {
    if (e.type !== 'text' && e.type !== 'shape') return;
    if (!e.text) e.text = textBody('', { align: 'center' }, { vAlign: 'middle', autofit: 'none' }) as Draft<TextBody>;
    const empty = !e.text.html.replace(/<[^>]*>/g, '').replace(/&nbsp;/g, '').trim();
    const esc = token.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
    e.text.html = empty ? `<p>${esc}</p>` : `${e.text.html}<p>${esc}</p>`;
  });
}
