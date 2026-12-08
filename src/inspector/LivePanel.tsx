import { useEffect, useMemo, useState } from 'react';
import type { SlideElement, Variable } from '../model/types';
import { toast, useEditor } from '../store/editor';
import { Section, Row, PopUp, Segmented, Switch } from '../ui/controls';
import { evalToken, parseNumber, splitFormat, tokensIn } from '../engine/formula';
import { makeScope, live } from '../engine/live';
import { useLiveVersion } from '../render/live';
import { autoStep, sliderOf, snapRaw } from '../engine/slider';
import { addVariable, deleteVariable, insertFormula, renameVariable, setAnswerField, setAnswerKind, setAnswerOptions, setSliderRange, setVariableValue } from '../editor/liveValues';
import { textBodyOf } from './TextPanel';

// Inspector: answer fields and formulas for the selected text box or shape.

const stop = (e: React.KeyboardEvent) => e.stopPropagation();

/** A text field that commits on Enter / leaving it (and goes back on Esc). */
export function CommitField({ value, onCommit, placeholder, width, title, mono }: { value: string; onCommit: (v: string) => boolean | void; placeholder?: string; width?: number | string; title?: string; mono?: boolean }) {
  const [v, setV] = useState(value);
  useEffect(() => setV(value), [value]);
  const commit = () => { if (v !== value && onCommit(v) === false) setV(value); };
  return (
    <input className={'field' + (mono ? ' mono' : '')} style={{ width: width ?? '100%', minWidth: 0, flex: width ? undefined : 1 }} value={v} placeholder={placeholder} title={title} spellCheck={false}
      onChange={(e) => setV(e.target.value)} onBlur={commit}
      onKeyDown={(e) => { stop(e); if (e.key === 'Enter') (e.target as HTMLInputElement).blur(); if (e.key === 'Escape') { setV(value); setTimeout(() => (e.target as HTMLInputElement).blur()); } }} />
  );
}

export const NUMBER_FORMATS = [
  { value: '', label: 'As Typed' },
  { value: '#,##0', label: '1,234' },
  { value: '#,##0.##', label: '1,234.5' },
  { value: '$#,##0', label: '$1,234' },
  { value: '$#,##0.00', label: '$1,234.00' },
  { value: '0.#%', label: '12.5%' },
];

const SLIDER_FORMATS = [{ value: '', label: 'Automatic' }, ...NUMBER_FORMATS.slice(1)];

const RESULT_FORMATS = [
  { value: '', label: 'Automatic' },
  { value: '0', label: '12' },
  { value: '0.0', label: '12.3' },
  { value: '#,##0.##', label: '1,234.56' },
  { value: '$#,##0', label: '$1,234' },
  { value: '$#,##0.00', label: '$1,234.00' },
  { value: '0%', label: '12%' },
  { value: '0.0%', label: '12.3%' },
  { value: '+0.0%', label: '+12.3%' },
];

type Template = { id: string; label: string; make: (a: string, b: string) => string; two?: boolean; hint: string };
const TEMPLATES: Template[] = [
  { id: 'value', label: 'The Value Itself', make: (a) => a, hint: 'Shows the value as it is.' },
  { id: 'pctoff', label: 'How Far Off (%)', two: true, make: (a, b) => `pctoff(${a}, ${b}) | 0.0%`, hint: 'How far the answer is from the real value, as a percentage of the real value. Always positive.' },
  { id: 'pctchange', label: 'Over / Under (%)', two: true, make: (a, b) => `pctchange(${a}, ${b}) | +0.0%`, hint: 'Like How Far Off, with + when the answer is higher and − when it is lower.' },
  { id: 'diff', label: 'Difference', two: true, make: (a, b) => `diff(${a}, ${b}) | #,##0.##`, hint: 'The gap between the two, always positive.' },
  { id: 'accuracy', label: 'Accuracy (%)', two: true, make: (a, b) => `accuracy(${a}, ${b}) | 0%`, hint: '100% for a perfect answer, falling to 0% when it is off by 100% or more.' },
  { id: 'hilo', label: 'Too High / Too Low', two: true, make: (a, b) => `if(${a} > ${b}, "Too high!", if(${a} < ${b}, "Too low!", "Spot on!"))`, hint: 'Text that depends on the answer. Change the words in quotes.' },
  { id: 'close', label: 'Close or Not', two: true, make: (a, b) => `if(pctoff(${a}, ${b}) <= 10, "So close!", "Not quite")`, hint: 'Within 10% counts as close. Change the number or the words.' },
  { id: 'stars', label: 'Star Rating', two: true, make: (a, b) => `stars(accuracy(${a}, ${b}) / 20)`, hint: 'Five stars for a perfect answer, one fewer for every 20% it is off.' },
];

/** The Real Value pop-up's choice for typing a number instead of picking a value. */
const TYPED = '\u0000number';

function useScope(vars: Variable[]) {
  return useMemo(() => makeScope(vars, false, new Map()), [vars]);
}

export function LivePanel({ el }: { el: SlideElement }) {
  const deck = useEditor((s) => s.deck)!;
  const vars = useMemo(() => deck.variables || [], [deck.variables]);
  const body = textBodyOf(el);
  const scope = useScope(vars);
  if (!body || (el.type !== 'text' && el.type !== 'shape')) return null;
  const input = el.input;
  const v = input ? vars.find((x) => x.id === input.varId) : undefined;
  const tokens = tokensIn(body.html);
  const slider = sliderOf(input);
  const number = (x: string, set: (n: number) => boolean) => { const n = parseNumber(x); if (n === null) { toast(`“${x.trim().slice(0, 24)}” isn’t a number.`); return false; } return set(n); };

  return (
    <>
      <Section title="Audience Answer" defaultOpen={!!input}>
        <Row label="Answer Field">
          <Switch checked={!!input} onChange={(on) => setAnswerField(el, on)} />
        </Row>
        {!input && <p className="insp-hint">Type into this during the show: a guess, a vote count, a name. Other text can then show it or calculate with it.</p>}
        {input && (
          <>
            <Row label="Name">
              {v ? <CommitField value={v.name} mono onCommit={(n) => renameVariable(v.id, n)} title="Formulas use this name" />
                : <button className="btn" onClick={() => setAnswerField(el, true)}>Reconnect</button>}
            </Row>
            <Row label="Kind">
              <Segmented<'number' | 'slider' | 'text'> value={slider ? 'slider' : input.kind} onChange={(k) => setAnswerKind(el, k)}
                options={[{ value: 'number', label: 'Number' }, { value: 'slider', label: 'Slider' }, { value: 'text', label: 'Text' }]} />
            </Row>
            {slider && (
              <>
                <Row label="Start"><CommitField value={String(slider.from)} onCommit={(x) => number(x, (n) => setSliderRange(el, { from: n }))} title="Value at the left end" /></Row>
                <Row label="End"><CommitField value={String(slider.to)} onCommit={(x) => number(x, (n) => setSliderRange(el, { to: n }))} title="Value at the right end" /></Row>
                <Row label="Step"><CommitField value={input.slider?.step != null ? String(slider.step) : ''} placeholder={`automatic (${autoStep(slider.from, slider.to)})`}
                  onCommit={(x) => (x.trim() ? number(x, (n) => setSliderRange(el, { step: n })) : setSliderRange(el, { step: null }))} title="The slider stops at every step from the start, and at the end. Leave empty for a step that suits the range." /></Row>
              </>
            )}
            {input.kind === 'number' && (
              <Row label="Show As">
                <PopUp<string> value={input.format || ''} options={slider ? SLIDER_FORMATS : NUMBER_FORMATS} onChange={(f) => setAnswerOptions(el.id, { format: f || undefined })} />
              </Row>
            )}
            {v && (
              <Row label="Preview">
                <CommitField value={v.value} placeholder="while editing" onCommit={(x) => {
                  const y = slider && x.trim() ? snapRaw(slider, x) : x;
                  if (y === null || y === v.value) return false;
                  setVariableValue(v.id, y);
                }} title="Used while you edit, so you can see how the slides will look. During the show, what you type is used." />
              </Row>
            )}
            <p className="insp-hint">
              {slider ? 'In the show, drag the slider, or just start typing a number. ' : <>In the show, click it, press Tab{input.kind === 'number' ? ', or just start typing a number' : ''}. Enter keeps the answer, Esc undoes it. </>}
              The text here shows until {slider ? 'there’s an answer' : 'something is typed'}. Use <code>{`{{ ${v?.name ?? 'name'} }}`}</code> in any text to show the answer.
            </p>
          </>
        )}
      </Section>
      <Section title="Live Values" defaultOpen={tokens.length > 0}>
        {tokens.length > 0 && (
          <div className="lv-list">
            {tokens.map((t, i) => {
              const r = evalToken(t, scope);
              return (
                <div key={i} className={'lv-row' + (r.error ? ' err' : '')}>
                  <code>{t}</code>
                  <span>{r.error ? `⚠ ${r.error}` : r.missing ? 'needs a preview value' : `→ ${r.text || '(empty)'}`}</span>
                </div>
              );
            })}
          </div>
        )}
        <FormulaBuilder el={el} vars={vars} />
      </Section>
    </>
  );
}

function FormulaBuilder({ el, vars }: { el: SlideElement; vars: Variable[] }) {
  const deck = useEditor((s) => s.deck)!;
  const scope = useScope(vars);
  const answers = useMemo(() => {
    const ids = new Set<string>();
    const walk = (els: SlideElement[]) => els.forEach((e) => { if (e.input) ids.add(e.input.varId); if (e.type === 'group') walk(e.children); });
    deck.slides.forEach((s) => walk(s.elements));
    return ids;
  }, [deck.slides]);
  const firstAnswer = vars.find((v) => answers.has(v.id))?.name ?? vars[0]?.name ?? '';
  const firstFixed = vars.find((v) => !answers.has(v.id))?.name ?? '';
  const [tpl, setTpl] = useState(firstFixed && firstAnswer ? 'pctoff' : 'value');
  const [a, setA] = useState(firstAnswer);
  const [b, setB] = useState(firstFixed);
  // the real value can also be a number typed here ("2.2m", "$2,200,000")
  const [typed, setTyped] = useState(!firstFixed);
  const [num, setNum] = useState('');
  const numVal = parseNumber(num);
  const bExpr = typed ? (numVal === null ? '' : String(numVal)) : b;
  // values made after this opened (or renamed) are picked up
  useEffect(() => { if (!vars.some((v) => v.name === a)) setA(firstAnswer); }, [vars, a, firstAnswer]);
  useEffect(() => { if (b && !vars.some((v) => v.name === b)) setB(firstFixed); else if (!b && firstFixed) setB(firstFixed); }, [vars, b, firstFixed]);
  const t = TEMPLATES.find((x) => x.id === tpl)!;
  const [formula, setFormula] = useState('');
  const [edited, setEdited] = useState(false);
  const made = a && (!t.two || bExpr) ? t.make(a, bExpr) : '';
  const text = edited ? formula : made;
  const [expr, pattern] = splitFormat(text);
  const r = text.trim() ? evalToken(text, scope) : null;
  const names = vars.map((v) => ({ value: v.name, label: v.name + (answers.has(v.id) ? '  (answer)' : '') }));
  const addFixed = () => { const id = addVariable('real', '100'); requestAnimationFrame(() => { const n = useEditor.getState().deck?.variables?.find((x) => x.id === id)?.name; if (n) { setB(n); setTyped(false); setEdited(false); } }); };

  if (!vars.length) return (
    <>
      <p className="insp-hint">Show values in text, and calculate with them: <code>{'{{ price * 2 }}'}</code>. First make an answer field (above, on the text box the audience's answer goes in) or add a fixed value, like the real price.</p>
      <Row><button className="btn" onClick={() => addVariable('price', '100')}>Add Fixed Value</button></Row>
    </>
  );
  return (
    <div className="lv-builder">
      <Row label="Show">
        <PopUp<string> value={tpl} options={TEMPLATES.map((x) => ({ value: x.id, label: x.label }))} onChange={(x) => { setTpl(x); setEdited(false); }} />
      </Row>
      <Row label={t.two ? 'Answer' : 'Value'}>
        <PopUp<string> value={a} options={names} onChange={(x) => { setA(x); setEdited(false); }} />
      </Row>
      {t.two && (
        <Row label="Real Value">
          <PopUp<string> value={typed ? TYPED : b} options={[...names, 'sep', { value: TYPED, label: 'A Number…' }]}
            onChange={(x) => { if (x === TYPED) setTyped(true); else { setB(x); setTyped(false); } setEdited(false); }} />
          <button className="btn" title="Add a fixed value, like the real price" onClick={addFixed}>New…</button>
        </Row>
      )}
      {t.two && typed && (
        <Row label="Number">
          <input className="field" style={{ flex: 1, minWidth: 0 }} value={num} placeholder="e.g. 2.2m or $2,200,000" spellCheck={false} onKeyDown={stop}
            onChange={(e) => { setNum(e.target.value); setEdited(false); }} />
        </Row>
      )}
      <Row label="Format">
        <PopUp<string> value={(pattern ?? '').trim()} options={RESULT_FORMATS} onChange={(f) => { setFormula(expr.trim() + (f ? ` | ${f}` : '')); setEdited(true); }} />
      </Row>
      <Row label="Formula">
        <input className="field mono" style={{ flex: 1, minWidth: 0 }} value={text} spellCheck={false} onKeyDown={stop}
          onChange={(e) => { setFormula(e.target.value); setEdited(true); }} />
      </Row>
      <p className={'insp-hint' + (r?.error ? ' err' : '')}>
        {t.two && typed && num.trim() && numVal === null ? '⚠ That isn’t a number. Try 2200000, 2.2m or $2,200,000.' : null}
        {r ? (r.error ? `⚠ ${r.error}` : r.missing ? 'Give the values a preview to see the result.' : `With the previews: ${r.text}`) : ''}
        {!edited && <><br />{t.hint}</>}
      </p>
      <Row>
        <button className="btn primary" disabled={!text.trim() || !!r?.error} onMouseDown={(e) => e.preventDefault()} onClick={() => insertFormula(el, text)}>Insert into Text</button>
        <button className="btn" title="See, rename, change or delete every value in the deck" onClick={() => useEditor.setState({ inspector: 'document' })}>All Values…</button>
      </Row>
      <details className="lv-help">
        <summary>Formula help</summary>
        <p><b>Maths:</b> + − * / ^, <code>mod</code>, <code>15%</code> (= 0.15), brackets.</p>
        <p><b>Compare:</b> = != &lt; &lt;= &gt; &gt;=, <code>and</code> <code>or</code> <code>not</code>.</p>
        <p><b>Functions:</b> pctoff(a, b) · pctchange(a, b) · accuracy(a, b) · diff(a, b) · pct(a, b) · round(x, digits) · abs · min · max · avg · sum · closest(target, a, b…) · if(test, then, else) · ifmissing(x, fallback) · filled(x) · upper · lower · ordinal · plural(n, "one", "many") · stars(n, out of).</p>
        <p><b>Format</b> after a bar: <code>| 0.0</code> <code>| $#,##0.00</code> <code>| +0%</code> (the % sign is shown as written).</p>
        <p>Until an answer is typed in the show, anything that needs it shows “—”; <code>{'{{ guess ?? "?" }}'}</code> shows something else instead.</p>
      </details>
    </div>
  );
}

/** Document inspector: every named value of the deck. */
export function LiveValuesSection() {
  const deck = useEditor((s) => s.deck)!;
  useLiveVersion();
  const saved = Object.keys(live.saved(deck.id)).length;
  const vars = deck.variables || [];
  const fields = useMemo(() => {
    const m = new Map<string, number[]>();
    const walk = (els: SlideElement[], i: number) => els.forEach((e) => { if (e.input) m.set(e.input.varId, [...(m.get(e.input.varId) || []), i + 1]); if (e.type === 'group') walk(e.children, i); });
    deck.slides.forEach((s, i) => walk(s.elements, i));
    return m;
  }, [deck.slides]);
  return (
    <Section title="Live Values" defaultOpen={vars.length > 0}>
      {vars.map((v) => {
        const on = fields.get(v.id);
        return (
          <div key={v.id} className="lv-var">
            <CommitField value={v.name} mono width={96} onCommit={(n) => renameVariable(v.id, n)} title="Name used in formulas" />
            <CommitField value={v.value} placeholder={on ? 'preview' : 'value'} onCommit={(x) => setVariableValue(v.id, x)} title={on ? 'Preview while editing; typed in during the show' : 'Fixed value'} />
            <button className="btn icon" title="Remove" onClick={() => deleteVariable(v.id)}>×</button>
            <small>{on ? `answer field on slide ${[...new Set(on)].join(', ')}` : 'fixed value'}</small>
          </div>
        );
      })}
      <Row><button className="btn" onClick={() => addVariable('value', '')}>Add Fixed Value</button></Row>
      {saved > 0 && <Row><button className="btn" onClick={() => live.forget(deck.id)}>Forget Answers From the Last Show ({saved})</button></Row>}
      <p className="insp-hint">Fixed values (a real price, a target) can be used in any formula. Answers typed during the show are kept for 12 hours, so the show can be restarted from the slide it left off; starting from the first slide begins afresh.</p>
    </Section>
  );
}
