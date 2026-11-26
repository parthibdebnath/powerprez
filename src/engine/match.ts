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

export function matchElements(A: SlideElement[], B: SlideElement[]): MatchResult {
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
    if (b && !usedB.has(b.id) && !morphName(b) && compatible(a, b)) take(a, b);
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
  greedy(signature);
  // Loose matching (same geometry, different content) only when unambiguous:
  // exactly one unmatched candidate of that kind on each slide.
  const count = (list: SlideElement[], used: Set<string>) => {
    const m = new Map<string, number>();
    for (const e of list) { if (used.has(e.id) || morphName(e)) continue; const k = looseKey(e); if (k) m.set(k, (m.get(k) || 0) + 1); }
    return m;
  };
  const ca = count(A, usedA), cb = count(B, usedB);
  greedy((e) => { const k = looseKey(e); return k && ca.get(k) === 1 && cb.get(k) === 1 ? k : null; });

  return {
    pairs,
    outs: A.filter((a) => !usedA.has(a.id)),
    ins: B.filter((b) => !usedB.has(b.id)),
  };
}

function compatible(a: SlideElement, b: SlideElement): boolean {
  if (a.type === b.type) return true;
  // text box <-> shape with text is a reasonable morph
  const textish = (e: SlideElement) => e.type === 'text' || e.type === 'shape';
  return textish(a) && textish(b);
}
