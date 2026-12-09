import { useMemo, useState } from 'react';
import { ChevronDown, ChevronUp } from 'lucide-react';
import { Sheet } from '../ui/Dialog';
import { Checkbox } from '../ui/controls';
import { useEditor, update, toast } from '../store/editor';
import type { Deck, SlideElement } from '../model/types';
import { htmlToText, inertDiv } from '../model/util';

// Find & Replace across text boxes, shapes, tables, chart titles and notes.
// Replacement walks text nodes so formatting (bold, colors…) is preserved.

interface Hit { slideIdx: number; slideId: string; elId: string | null; where: string; snippet: string }

function mkRegex(q: string, caseSens: boolean, whole: boolean): RegExp | null {
  if (!q) return null;
  const esc = q.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  return new RegExp(whole ? `\\b${esc}\\b` : esc, caseSens ? 'g' : 'gi');
}

/** Which matches to replace, counting through an object's texts in order. Default: all. */
type Pick = (i: number) => boolean;

export function replaceInHtml(html: string, re: RegExp, rep: string, pick: Pick = () => true): { html: string; n: number } {
  const d = inertDiv(html);
  // Match on the running text, so a word with mixed formatting is found too. Lines never join up.
  const runs: { node: Text | null; at: number; len: number }[] = [];
  let text = '';
  const add = (node: Text | null, s: string) => { runs.push({ node, at: text.length, len: s.length }); text += s; };
  const walk = (node: Node) => node.childNodes.forEach((c) => {
    if (c.nodeType === 3) { add(c as Text, (c as Text).data); return; }
    if (c.nodeName === 'BR') { add(null, '\n'); return; }
    walk(c);
    if (/^(P|LI|DIV)$/.test(c.nodeName)) add(null, '\n');
  });
  walk(d);
  const all = new RegExp(re.source, re.flags.includes('g') ? re.flags : re.flags + 'g');
  const hits = [...text.matchAll(all)].filter((m) => m[0].length).filter((_, i) => pick(i));
  // from the end, so earlier positions stay valid; the new text takes the format the match starts in
  for (const m of hits.reverse()) {
    const from = m.index!, to = from + m[0].length;
    let first = true;
    for (const r of runs) {
      const a = Math.max(from, r.at), b = Math.min(to, r.at + r.len);
      if (!r.node || a >= b) continue;
      r.node.data = r.node.data.slice(0, a - r.at) + (first ? rep : '') + r.node.data.slice(b - r.at);
      first = false;
    }
  }
  return { html: d.innerHTML, n: hits.length };
}

function textsOf(e: SlideElement): { where: string; text: string }[] {
  if (e.type === 'text') return [{ where: e.name || 'Text', text: htmlToText(e.text.html) }];
  if (e.type === 'shape' && e.text) return [{ where: e.name || 'Shape', text: htmlToText(e.text.html) }];
  if (e.type === 'table') return [{ where: 'Table', text: e.cells.flat().map((c) => htmlToText(c.html)).join(' · ') }];
  if (e.type === 'chart') return [{ where: 'Chart', text: [e.options.title, ...e.categories, ...e.series.map((s) => s.name)].join(' · ') }];
  if (e.type === 'group') return e.children.flatMap(textsOf);
  return [];
}

function findAll(deck: Deck, re: RegExp): Hit[] {
  const hits: Hit[] = [];
  deck.slides.forEach((s, si) => {
    for (const e of s.elements) for (const { where, text } of textsOf(e)) {
      re.lastIndex = 0;
      let m: RegExpExecArray | null;
      while ((m = re.exec(text))) {
        const a = Math.max(0, m.index - 24), b = Math.min(text.length, m.index + m[0].length + 24);
        hits.push({ slideIdx: si, slideId: s.id, elId: e.id, where, snippet: (a ? '…' : '') + text.slice(a, b) + (b < text.length ? '…' : '') });
        if (!m[0].length) re.lastIndex++;
      }
    }
    re.lastIndex = 0;
    let m: RegExpExecArray | null;
    while ((m = re.exec(s.notes || ''))) {
      hits.push({ slideIdx: si, slideId: s.id, elId: null, where: 'Notes', snippet: s.notes.slice(Math.max(0, m.index - 24), m.index + m[0].length + 24) });
      if (!m[0].length) re.lastIndex++;
    }
  });
  return hits;
}

function replaceEl(e: SlideElement, re: RegExp, rep: string, pick: Pick = () => true): number {
  let n = 0, seen = 0;
  const each: Pick = () => pick(seen++);
  const r = (html: string) => { const o = replaceInHtml(html, re, rep, each); n += o.n; return o.html; };
  const sr = (s: string) => s.replace(re, (m) => { if (!each(0)) return m; n++; return rep; });
  const visit = (e: SlideElement) => {
    if (e.type === 'text') e.text.html = r(e.text.html);
    else if (e.type === 'shape' && e.text) e.text.html = r(e.text.html);
    else if (e.type === 'table') e.cells.forEach((row) => row.forEach((c) => { c.html = r(c.html); }));
    else if (e.type === 'chart') { e.options.title = sr(e.options.title); e.categories = e.categories.map(sr); e.series.forEach((s) => { s.name = sr(s.name); }); }
    else if (e.type === 'group') e.children.forEach(visit);
  };
  visit(e);
  return n;
}

export function FindSheet({ onClose }: { onClose: () => void }) {
  const deck = useEditor((s) => s.deck)!;
  const [q, setQ] = useState('');
  const [rep, setRep] = useState('');
  const [cs, setCs] = useState(false);
  const [whole, setWhole] = useState(false);
  const [curRaw, setCur] = useState(0);
  const re = mkRegex(q, cs, whole);
  const hits = useMemo(() => (re ? findAll(deck, re) : []), [deck, q, cs, whole]); // eslint-disable-line
  const cur = Math.max(0, Math.min(curRaw, hits.length - 1)); // replacing shortens the list

  const go = (i: number) => {
    if (!hits.length) return;
    const k = ((i % hits.length) + hits.length) % hits.length;
    setCur(k);
    const h = hits[k];
    useEditor.setState({ slideId: h.slideId, slideSelection: [h.slideId], selection: h.elId ? [h.elId] : [], editingId: null, groupPath: [], cropId: null, notes: h.elId ? useEditor.getState().notes : true });
  };

  const replaceAll = () => {
    if (!re) return;
    let n = 0;
    update((d) => {
      d.slides.forEach((s) => {
        s.elements.forEach((e) => { n += replaceEl(e as SlideElement, re, rep); });
        re.lastIndex = 0;
        s.notes = (s.notes || '').replace(re, () => { n++; return rep; });
      });
    });
    toast(n ? `Replaced ${n} occurrence${n > 1 ? 's' : ''}` : 'No matches');
  };

  const replaceOne = () => {
    const h = hits[cur];
    if (!h || !re) return;
    // the same match within its object (or the notes) as in the list
    const nth = hits.slice(0, cur).filter((x) => x.slideId === h.slideId && x.elId === h.elId).length;
    update((d) => {
      const s = d.slides.find((x) => x.id === h.slideId);
      if (!s) return;
      if (!h.elId) { let i = 0; s.notes = s.notes.replace(re, (m) => (i++ === nth ? rep : m)); return; }
      const e = s.elements.find((x) => x.id === h.elId);
      if (e) replaceEl(e as SlideElement, re, rep, (i) => i === nth);
    });
  };

  return (
    <Sheet open onClose={onClose} width={480}>
      <div className="sheet-head">Find & Replace</div>
      <div className="sheet-body find">
        <div className="find-row">
          <input className="field" autoFocus placeholder="Find" value={q} onChange={(e) => { setQ(e.target.value); setCur(0); }}
            onKeyDown={(e) => { e.stopPropagation(); if (e.key === 'Enter') go(e.shiftKey ? cur - 1 : cur + (hits[cur] && useEditor.getState().selection[0] === hits[cur].elId ? 1 : 0)); }} />
          <span className="find-count">{q ? (hits.length ? `${cur + 1} of ${hits.length}` : 'Not found') : ''}</span>
          <button className="btn icon" title="Previous" onClick={() => go(cur - 1)}><ChevronUp size={14} /></button>
          <button className="btn icon" title="Next" onClick={() => go(cur + 1)}><ChevronDown size={14} /></button>
        </div>
        <div className="find-row">
          <input className="field" placeholder="Replace with" value={rep} onChange={(e) => setRep(e.target.value)} onKeyDown={(e) => e.stopPropagation()} />
          <button className="btn" disabled={!hits.length} onClick={replaceOne}>Replace</button>
          <button className="btn" disabled={!hits.length} onClick={replaceAll}>Replace All</button>
        </div>
        <div className="find-row">
          <Checkbox checked={cs} onChange={setCs} label="Match case" />
          <Checkbox checked={whole} onChange={setWhole} label="Whole words" />
        </div>
        {hits.length > 0 && (
          <div className="find-results">
            {hits.slice(0, 200).map((h, i) => (
              <button key={i} className={'find-hit' + (i === cur ? ' on' : '')} onClick={() => go(i)}>
                <span className="fh-slide">{h.slideIdx + 1}</span>
                <span className="fh-where">{h.where}</span>
                <span className="fh-snip">{h.snippet}</span>
              </button>
            ))}
          </div>
        )}
      </div>
      <div className="sheet-foot"><button className="btn large primary" onClick={onClose}>Done</button></div>
    </Sheet>
  );
}
