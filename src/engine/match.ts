import type { SlideElement } from '../model/types';
import { htmlToText } from '../model/util';

// Morph object matching, mirroring PowerPoint's rules:
//  1. Names starting with "!!" match the same name on the other slide (any type).
//  2. Objects that share identity (a duplicated slide keeps element ids) match.
//  3. Objects of the same type and same content (text, picture, shape kind+text) match, nearest first.
//  4. Remaining shapes of the same geometry / lines / charts / tables match nearest-first.
// Everything else fades out / in.

export interface MatchResult {
  pairs: [SlideElement, SlideElement][];
  outs: SlideElement[];
  ins: SlideElement[];
}

const center = (e: SlideElement) => ({ x: e.x + e.w / 2, y: e.y + e.h / 2 });
const dist = (a: SlideElement, b: SlideElement) => { const p = center(a), q = center(b); return Math.hypot(p.x - q.x, p.y - q.y); };

export function textOf(e: SlideElement): string {
  if (e.type === 'text') return htmlToText(e.text.html).trim();
  if (e.type === 'shape' && e.text) return htmlToText(e.text.html).trim();
  return '';
}

function signature(e: SlideElement): string | null {
  switch (e.type) {
    case 'text': { const t = textOf(e); return t ? 'text:' + t : null; }
    case 'shape': { const t = textOf(e); return t ? `shape:${e.shape}:${t}` : null; }
    case 'image': return 'image:' + e.assetId;
    case 'media': return 'media:' + (e.assetId || e.url);
    case 'chart': return 'chart:' + e.chartType;
    case 'table': return `table:${e.cells.length}x${e.cols.length}`;
    case 'line': return 'line';
    case 'group': return 'group:' + e.children.length;
  }
}

function looseKey(e: SlideElement): string | null {
  switch (e.type) {
    case 'shape': return 'shape:' + e.shape;
    case 'line': return 'line';
    case 'chart': return 'chart';
    case 'table': return 'table';
    case 'image': return null; // different pictures should cross-fade, not morph
    case 'text': return null;
    default: return null;
  }
}

const morphName = (e: SlideElement) => (e.name && e.name.startsWith('!!') ? e.name.toLowerCase() : null);

/** Simple Morph: a text box whose text was replaced by something else isn't the same thing any more. */
const unrelatedText = (a: SlideElement, b: SlideElement) => {
  const bare = (e: SlideElement) => e.type === 'text' && e.fill.type === 'none' && !e.stroke?.width;
  if (!bare(a) || !bare(b)) return false;
  const ta = textOf(a), tb = textOf(b);
  return !!ta && !!tb && textOverlap(ta, tb) < 0.5;
};

/** `strict` (Simple Morph) pairs only the same object or the same content, never "another one of that kind". */
export function matchElements(A: SlideElement[], B: SlideElement[], strict = false): MatchResult {
  const usedA = new Set<string>(), usedB = new Set<string>();
  const pairs: [SlideElement, SlideElement][] = [];
  const take = (a: SlideElement, b: SlideElement) => { pairs.push([a, b]); usedA.add(a.id); usedB.add(b.id); };

  // 1. "!!" names
  const named = new Map<string, SlideElement>();
  for (const b of B) { const n = morphName(b); if (n && !named.has(n)) named.set(n, b); }
  for (const a of A) {
    const n = morphName(a);
    if (!n) continue;
    const b = named.get(n);
    if (b && !usedB.has(b.id)) take(a, b);
  }

  // 2. identity — only if the two are plausibly the same object (same type, or an explicit !! name handled above)
  const byId = new Map(B.map((b) => [b.id, b]));
  for (const a of A) {
    if (usedA.has(a.id)) continue;
    const b = byId.get(a.id);
    if (b && !usedB.has(b.id) && !morphName(b) && compatible(a, b) && !(strict && unrelatedText(a, b))) take(a, b);
  }

  // 3 & 4: greedy nearest by key
  const greedy = (keyFn: (e: SlideElement) => string | null) => {
    const cand: { a: SlideElement; b: SlideElement; d: number }[] = [];
    const bucket = new Map<string, SlideElement[]>();
    for (const b of B) {
      if (usedB.has(b.id) || morphName(b)) continue;
      const k = keyFn(b);
      if (!k) continue;
      (bucket.get(k) || bucket.set(k, []).get(k)!).push(b);
    }
    for (const a of A) {
      if (usedA.has(a.id) || morphName(a)) continue;
      const k = keyFn(a);
      if (!k) continue;
      for (const b of bucket.get(k) || []) cand.push({ a, b, d: dist(a, b) });
    }
    cand.sort((x, y) => x.d - y.d);
    for (const c of cand) if (!usedA.has(c.a.id) && !usedB.has(c.b.id)) take(c.a, c.b);
  };
  greedy(strict ? (e) => (['text', 'shape', 'image', 'media'].includes(e.type) ? signature(e) : null) : signature);
  // 3b. Text that was extended or edited ("Ideas" → "Ideas - and more"): same kind of box, mostly
  //     shared text. Best overlap first, then nearest.
  {
    const kindOf = (e: SlideElement) => (e.type === 'text' ? 'text' : e.type === 'shape' && e.text ? 'shape:' + e.shape : null);
    const cand: { a: SlideElement; b: SlideElement; s: number; d: number }[] = [];
    for (const a of A) {
      if (usedA.has(a.id) || morphName(a)) continue;
      const ka = kindOf(a), ta = textOf(a);
      if (!ka || !ta) continue;
      for (const b of B) {
        if (usedB.has(b.id) || morphName(b) || kindOf(b) !== ka) continue;
        const tb = textOf(b);
        if (!tb) continue;
        const sim = textOverlap(ta, tb);
        if (sim >= 0.5) cand.push({ a, b, s: sim, d: dist(a, b) });
      }
    }
    cand.sort((x, y) => y.s - x.s || x.d - y.d);
    for (const c of cand) if (!usedA.has(c.a.id) && !usedB.has(c.b.id)) take(c.a, c.b);
  }
  const rest = () => ({ pairs, outs: A.filter((a) => !usedA.has(a.id)), ins: B.filter((b) => !usedB.has(b.id)) });
  if (strict) return rest();
  // Loose matching (same geometry, different content) only when unambiguous:
  // exactly one unmatched candidate of that kind on each slide.
  const count = (list: SlideElement[], used: Set<string>) => {
    const m = new Map<string, number>();
    for (const e of list) { if (used.has(e.id) || morphName(e)) continue; const k = looseKey(e); if (k) m.set(k, (m.get(k) || 0) + 1); }
    return m;
  };
  const ca = count(A, usedA), cb = count(B, usedB);
  greedy((e) => { const k = looseKey(e); return k && ca.get(k) === 1 && cb.get(k) === 1 ? k : null; });

  return rest();
}

function compatible(a: SlideElement, b: SlideElement): boolean {
  if (a.type === b.type) return true;
  // text box <-> shape with text is a reasonable morph
  const textish = (e: SlideElement) => e.type === 'text' || e.type === 'shape';
  return textish(a) && textish(b);
}

const words = (t: string) => t.split(/\s+/).filter(Boolean);

function lcsLen<T>(a: T[], b: T[], weight: (x: T) => number): number {
  const n = a.length, m = b.length;
  if (!n || !m) return 0;
  let prev = new Float64Array(m + 1), cur = new Float64Array(m + 1);
  for (let i = n - 1; i >= 0; i--) {
    for (let j = m - 1; j >= 0; j--) cur[j] = a[i] === b[j] ? prev[j + 1] + weight(a[i]) : Math.max(prev[j], cur[j + 1]);
    [prev, cur] = [cur, prev];
  }
  return prev[0];
}

/** Letters shared as runs of at least `minRun`: take the longest common stretch, then recurse on
 *  what's left on either side of it (Ratcliff/Obershelp, as in Python's difflib). */
function sharedRuns(a: string[], b: string[], minRun: number): number {
  const longest = (a0: number, a1: number, b0: number, b1: number): [number, number, number] => {
    let best = 0, bi = a0, bj = b0;
    let prev = new Uint16Array(b1 - b0 + 1), cur = new Uint16Array(b1 - b0 + 1);
    for (let i = a0; i < a1; i++) {
      for (let j = b0; j < b1; j++) {
        const k = j - b0 + 1;
        cur[k] = a[i] === b[j] ? prev[k - 1] + 1 : 0;
        if (cur[k] > best) { best = cur[k]; bi = i - best + 1; bj = j - best + 1; }
      }
      [prev, cur] = [cur, prev];
      cur.fill(0);
    }
    return [bi, bj, best];
  };
  const go = (a0: number, a1: number, b0: number, b1: number): number => {
    if (a1 - a0 < minRun || b1 - b0 < minRun) return 0;
    const [i, j, len] = longest(a0, a1, b0, b1);
    if (len < minRun) return 0;
    return len + go(a0, i, b0, j) + go(i + len, a1, j + len, b1);
  };
  return go(0, a.length, 0, b.length);
}

function editDistance(a: string[], b: string[]): number {
  let prev = Array.from({ length: b.length + 1 }, (_, j) => j);
  for (let i = 1; i <= a.length; i++) {
    const cur = [i];
    for (let j = 1; j <= b.length; j++) cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    prev = cur;
  }
  return prev[b.length];
}

/**
 * How much of the shorter text survives, in order, in the other (0..1).
 * Words count by length; when whole words don't line up (a typo fix, "2025" → "2026")
 * an edit-distance similarity of the characters is used instead.
 */
export function textOverlap(a: string, b: string, unit?: 'words' | 'characters'): number {
  if (a === b) return 1;
  const wa = words(a), wb = words(b);
  const len = (w: string[]) => w.reduce((n, x) => n + x.length, 0);
  const shortW = Math.min(len(wa), len(wb));
  const byWords = shortW && wa.length * wb.length <= 40000 ? lcsLen(wa, wb, (x) => x.length) / shortW : 0;
  if (unit === 'words') return byWords;
  // Characters: the better of
  //  - edit distance relative to the longer text (small edits: "2025" → "2026", typo fixes), and
  //  - how much of the shorter text survives as shared runs of 3+ letters ("wordone" → "wordonewordtwo").
  //    Runs, not scattered letters, so "apples" vs "quantum physics" stays low.
  const ca = [...a], cb = [...b];
  const longC = Math.max(ca.length, cb.length), shortC = Math.min(ca.length, cb.length);
  const small = ca.length * cb.length <= 160000;
  const editSim = longC && small ? 1 - editDistance(ca, cb) / longC : 0;
  const runSim = shortC && small ? sharedRuns(ca, cb, Math.min(3, shortC)) / shortC : 0;
  const byChars = Math.max(editSim, runSim);
  return unit === 'characters' ? byChars : Math.max(byWords, byChars);
}
