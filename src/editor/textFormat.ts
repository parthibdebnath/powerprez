import type { TextAlign, TextBody, TextStyle } from '../model/types';
import { inertDiv } from '../model/util';
import { fontInfo } from '../model/fonts';
import { ownTextBlock } from '../render/ownText';

// What text really looks like. A box has a base style, and any part of its rich text can override
// it. Everything that shows or changes formatting (inspector, menus, shortcuts) goes through here,
// both for a whole box and for the part being edited, so the controls always match the slide.

/** Formatting shared by a piece of text; null = it differs within it. */
export type TextFormat = { [K in 'fontFamily' | 'fontSize' | 'fontWeight' | 'italic' | 'underline' | 'strike' | 'color' | 'align' | 'letterSpacing' | 'lineHeight' | 'textTransform']: TextStyle[K] | null };
const KEYS = ['fontFamily', 'fontSize', 'fontWeight', 'italic', 'underline', 'strike', 'color', 'align', 'letterSpacing', 'lineHeight', 'textTransform'] as const;

/** Properties set on characters, with their CSS name. */
export const CHAR_CSS = { fontFamily: 'font-family', fontSize: 'font-size', fontWeight: 'font-weight', color: 'color' } as const;
export type CharKey = keyof typeof CHAR_CSS;

const BLOCKS = 'p, li, div';
const isEl = (n: Node): n is HTMLElement => n.nodeType === 1;
const isText = (n: Node): n is Text => n.nodeType === 3;
const isBlock = (n: Node) => isEl(n) && /^(P|LI|DIV)$/.test(n.tagName);
const isList = (n: Node | null) => !!n && isEl(n as HTMLElement) && /^(UL|OL)$/.test((n as HTMLElement).tagName);

// ---------------- Reading ----------------

/** Text pieces and line breaks that carry formatting, in order (not the blanks between blocks). */
export function textLeaves(root: Node): Text[] {
  const out: Text[] = [];
  const walk = (n: Node) => {
    if (isText(n)) {
      if (n.data && (n.data.trim() || !(n.parentNode === root || isList(n.parentNode)))) out.push(n);
    } else n.childNodes.forEach(walk);
  };
  root.childNodes.forEach(walk);
  return out;
}

const SIZE_WORDS: Record<string, number> = { 'xx-small': 9, 'x-small': 10, small: 13, medium: 16, large: 18, 'x-large': 24, 'xx-large': 32, 'xxx-large': 48, '-webkit-xxx-large': 48 };

function cssSize(v: string, parent: () => number): number | null {
  const m = /^([\d.]+)(px|pt|em|rem|%)$/.exec(v.trim());
  if (!m) return SIZE_WORDS[v.trim()] ?? (v === 'smaller' ? parent() / 1.2 : v === 'larger' ? parent() * 1.2 : null);
  const n = parseFloat(m[1]);
  return m[2] === 'px' ? n : m[2] === 'pt' ? (n * 4) / 3 : m[2] === 'rem' ? n * 16 : parent() * (m[2] === 'em' ? n : n / 100);
}

/** Resolve the formatting at a node by applying the overrides from the box down to it. */
export function formatAt(node: Node, root: Node, base: TextStyle): TextFormat {
  const chain: HTMLElement[] = [];
  for (let n: Node | null = node; n && n !== root; n = n.parentNode) if (isEl(n)) chain.unshift(n);
  const f = { ...base } as TextStyle;
  for (const el of chain) {
    const s = el.style, tag = el.tagName;
    if (tag === 'B' || tag === 'STRONG') f.fontWeight = f.fontWeight < 600 ? 700 : 900;
    else if (tag === 'I' || tag === 'EM') f.italic = true;
    else if (tag === 'U') f.underline = true;
    else if (tag === 'S' || tag === 'STRIKE' || tag === 'DEL') f.strike = true;
    else if (tag === 'CODE') { f.fontFamily = 'JetBrains Mono Variable'; f.fontSize *= 0.9; }
    if (s.fontFamily) {
      const name = s.fontFamily.split(',')[0].replace(/["']/g, '').trim();
      f.fontFamily = fontInfo(name)?.name ?? name;
    }
    // super/subscript is drawn smaller but keeps the size of the text it belongs to
    if (s.fontSize) { const p = f.fontSize; f.fontSize = cssSize(s.fontSize, () => p) ?? p; }
    if (s.fontWeight) f.fontWeight = s.fontWeight === 'bold' ? 700 : s.fontWeight === 'normal' ? 400 : s.fontWeight === 'bolder' ? (f.fontWeight < 600 ? 700 : 900) : s.fontWeight === 'lighter' ? 400 : Number(s.fontWeight) || f.fontWeight;
    if (s.fontStyle) f.italic = s.fontStyle !== 'normal';
    // decorations add up: text inside can't switch off an outer underline
    const deco = `${s.getPropertyValue('text-decoration')} ${s.getPropertyValue('text-decoration-line')}`;
    if (/underline/.test(deco)) f.underline = true;
    if (/line-through/.test(deco)) f.strike = true;
    if (s.color && s.color !== 'inherit') f.color = s.color;
    if (s.textAlign && isBlock(el)) f.align = (s.textAlign === 'start' ? 'left' : s.textAlign === 'end' ? 'right' : s.textAlign) as TextAlign;
    if (s.lineHeight) f.lineHeight = Number(s.lineHeight) || f.lineHeight;
    if (s.letterSpacing) {
      const m = /^(-?[\d.]+)(em|px)$/.exec(s.letterSpacing);
      f.letterSpacing = m ? Number(m[1]) * (m[2] === 'em' ? 100 : 100 / f.fontSize) : 0;
    }
    if (s.textTransform) f.textTransform = s.textTransform as TextStyle['textTransform'];
  }
  f.fontSize = Math.round(f.fontSize * 10) / 10;
  f.letterSpacing = Math.round(f.letterSpacing * 10) / 10;
  return f;
}

export function mergeFormats(list: TextFormat[]): TextFormat {
  const out = { ...list[0] } as Record<string, unknown>;
  for (const f of list) for (const k of KEYS) if (out[k] !== f[k]) out[k] = null;
  return out as TextFormat;
}

/** Node whose formatting an empty text would be typed with. */
function emptyLeaf(root: Node): Node {
  let n = root;
  while (n.firstChild) n = n.firstChild;
  return n;
}

const cache = new WeakMap<TextBody, TextFormat>();
/** What a whole box shows. */
export function bodyFormat(body: TextBody): TextFormat {
  let f = cache.get(body);
  if (!f) {
    const root = inertDiv(body.html);
    const leaves = textLeaves(root);
    f = mergeFormats((leaves.length ? leaves : [emptyLeaf(root)]).map((n) => formatAt(n, root, body.style)));
    cache.set(body, f);
  }
  return f;
}

/** A box's base style brought in line with what it shows, where that is the same throughout. */
export function shownStyle(body: TextBody): TextStyle {
  const f = bodyFormat(body), out = { ...body.style } as Record<string, unknown>;
  for (const k of KEYS) if (f[k] != null) out[k] = f[k];
  return out as unknown as TextStyle;
}

/** Change every size in a text (used to step text of different sizes together). */
export function mapHtmlSizes(html: string, base: TextStyle, fn: (n: number) => number): string {
  const root = inertDiv(html);
  const sized = Array.from(root.querySelectorAll<HTMLElement>('[style]')).filter((e) => e.style.fontSize);
  const now = sized.map((e) => formatAt(e, root, base).fontSize!);
  sized.forEach((e, i) => { e.style.fontSize = `${fn(now[i])}px`; });
  return root.innerHTML;
}

/** The text block drawn on the canvas for an object: the editor while its text is being edited. */
export function shownBlock(id: string): HTMLElement | null {
  const stage = document.querySelector('.canvas-stage');
  return ownTextBlock(stage?.querySelector(`[data-el="${CSS.escape(id)}"]`)) ?? stage?.querySelector<HTMLElement>(`.text-editor-host[data-edit="${CSS.escape(id)}"] .tb`) ?? null;
}
/** How much "Shrink Text on Overflow" scales an object's text right now. */
export const textZoom = (id: string): number => Number(shownBlock(id)?.style.zoom) || 1;

// ---------------- Positions that survive rewriting the HTML ----------------

// A position counts characters, line breaks and block starts, so it stays put when spans come and go.

export function posOf(root: Node, node: Node, offset: number): number {
  let n = 0, done = false;
  const visit = (x: Node) => {
    if (isText(x)) { if (x === node) { n += offset; done = true; } else n += x.data.length; return; }
    if (isBlock(x) && x !== root) n++;
    const kids = x.childNodes;
    for (let i = 0; i < kids.length; i++) {
      if (x === node && i === offset) { done = true; return; }
      visit(kids[i]);
      if (done) return;
    }
    if (x === node) { done = true; return; }
    if (isEl(x) && x.tagName === 'BR') n++;
  };
  visit(root);
  return n;
}

export function pointAt(root: Node, target: number): [Node, number] {
  let n = 0, hit: [Node, number] | null = null, last: [Node, number] = [root, 0];
  const visit = (x: Node) => {
    if (isText(x)) {
      if (target <= n + x.data.length && (x.data.length || target === n)) { hit = [x, target - n]; return; }
      n += x.data.length; last = [x, x.data.length];
      return;
    }
    if (isEl(x) && x.tagName === 'BR') {
      if (n === target) { hit = [x.parentNode!, Array.prototype.indexOf.call(x.parentNode!.childNodes, x)]; return; }
      n++;
      return;
    }
    if (isBlock(x) && x !== root) { n++; last = [x, 0]; if (n === target && !x.firstChild) { hit = [x, 0]; return; } }
    // blanks between blocks aren't places to type
    for (const k of Array.from(x.childNodes)) { if (n > target) return; visit(k); if (hit) return; }
  };
  visit(root);
  return hit ?? last;
}

// ---------------- The part being edited ----------------

interface Piece { node: Text; from: number; to: number }

function selectedPieces(root: Node, range: Range): Piece[] {
  const out: Piece[] = [];
  for (const node of textLeaves(root)) {
    if (!range.intersectsNode(node)) continue;
    const from = range.startContainer === node ? range.startOffset : 0;
    const to = range.endContainer === node ? range.endOffset : node.data.length;
    if (to > from) out.push({ node, from, to });
  }
  return out;
}

/** The node whose formatting the caret shows. */
function caretNode(root: Node, range: Range): Node {
  let n: Node = range.startContainer;
  if (isText(n)) return n;
  if (n.childNodes.length) {
    n = n.childNodes[Math.min(range.startOffset, n.childNodes.length - 1)];
    while (n.firstChild) n = n.firstChild;
  }
  return root.contains(n) ? n : emptyLeaf(root);
}

/** Formatting of the selected text, or at the caret. */
export function rangeFormat(root: HTMLElement, range: Range, base: TextStyle): TextFormat {
  const pieces = range.collapsed ? [] : selectedPieces(root, range);
  return pieces.length ? mergeFormats(pieces.map((p) => formatAt(p.node, root, base))) : formatAt(caretNode(root, range), root, base);
}

export function coversAll(root: HTMLElement, range: Range): boolean {
  const all = textLeaves(root);
  if (!all.length) return true;
  const got = selectedPieces(root, range);
  return got.length === all.length && got.every((p) => p.from === 0 && p.to === p.node.data.length);
}

/** Text a change of `key` applies to: the selection, or around a caret everything that looks the
 *  same as the text it is in. 'all' = the whole box, so its base style should change instead. */
function targets(root: HTMLElement, range: Range, key: CharKey, base: TextStyle): Piece[] | 'all' {
  if (!range.collapsed) {
    if (coversAll(root, range)) return 'all';
    return selectedPieces(root, range);
  }
  const all = textLeaves(root);
  if (!all.length) return 'all';
  const at = caretNode(root, range);
  const val = (n: Node) => formatAt(n, root, base)[key];
  const v = val(at);
  if (all.every((n) => val(n) === v)) return 'all';
  const i = all.indexOf(at as Text);
  if (i < 0) return []; // on an empty line
  let a = i, b = i;
  while (a > 0 && val(all[a - 1]) === v) a--;
  while (b < all.length - 1 && val(all[b + 1]) === v) b++;
  return all.slice(a, b + 1).map((node) => ({ node, from: 0, to: node.data.length }));
}

function clearProp(scope: HTMLElement, css: string) {
  scope.querySelectorAll<HTMLElement>('[style]').forEach((e) => {
    e.style.removeProperty(css);
    if (!e.getAttribute('style')) { if (e.tagName === 'SPAN') e.replaceWith(...Array.from(e.childNodes)); else e.removeAttribute('style'); }
  });
}

/** Set a property on one run of text, reusing its span when it already has its own. */
function styleText(node: Text, css: string, value: string) {
  let n: Node = node;
  if (css === 'font-size') { const s = node.parentElement?.closest('sup, sub'); if (s) n = s; } // keeps it raised and small
  const p = n.parentElement!;
  if (p.tagName === 'SPAN' && p.childNodes.length === 1) { p.style.setProperty(css, value); return; }
  const span = node.ownerDocument.createElement('span');
  span.style.setProperty(css, value);
  n.parentNode!.insertBefore(span, n);
  span.appendChild(n);
}

/** Apply to part of the text. `value` gets each run's current format. Returns false when the whole
 *  box is meant, in which case nothing is touched and the caller changes the box's base style. */
export function styleRange(root: HTMLElement, range: Range, key: CharKey, base: TextStyle, value: (f: TextFormat) => string): boolean {
  const pieces = targets(root, range, key, base);
  if (pieces === 'all') return false;
  const css = CHAR_CSS[key];
  if (!pieces.length) {
    const n = caretNode(root, range);
    const block = (isEl(n) ? n : n.parentElement)?.closest<HTMLElement>(BLOCKS);
    if (block && block !== root && root.contains(block)) { const v = value(formatAt(n, root, base)); clearProp(block, css); block.style.setProperty(css, v); }
    return true;
  }
  const nodes = pieces.map(({ node, from, to }) => {
    const v = value(formatAt(node, root, base));
    if (to < node.data.length) node.splitText(to);
    return { node: from ? node.splitText(from) : node, v };
  });
  const chosen = new Map(nodes.map((x) => [x.node, x.v]));
  // A fully covered paragraph or bullet takes the property itself, so its line height and bullet follow.
  const blocks = new Set(nodes.map((x) => x.node.parentElement!.closest<HTMLElement>(BLOCKS)));
  for (const b of blocks) {
    if (!b || b === root || !root.contains(b) || b.querySelector('ul, ol')) continue;
    const own = textLeaves(b), v = chosen.get(own[0]);
    if (v == null || own.some((n) => chosen.get(n) !== v)) continue;
    clearProp(b, css);
    b.style.setProperty(css, v);
    own.forEach((n) => chosen.delete(n));
  }
  chosen.forEach((v, n) => styleText(n, css, v));
  if (key === 'fontSize') settleLines(root, base);
  return true;
}

/** A line is at least as tall as its paragraph's own size. Where all of its text is smaller, bring the
 *  paragraph down to it, so the box's default size doesn't keep holding lines (and bullets) apart. */
function settleLines(root: HTMLElement, base: TextStyle) {
  root.querySelectorAll<HTMLElement>('p, li').forEach((b) => {
    const runs = textLeaves(b);
    if (!runs.length || b.querySelector('ul, ol, code') || /font-size:\s*[\d.]+(em|%)/.test(b.innerHTML)) return;
    const top = Math.max(...runs.map((n) => formatAt(n, root, base).fontSize!));
    if (top < formatAt(b, root, base).fontSize!) b.style.fontSize = `${top}px`;
  });
}

/** Move character formatting from paragraphs onto their text, so part of a paragraph can lose it. */
export function blocksToRuns(root: HTMLElement, range: Range) {
  root.querySelectorAll<HTMLElement>('p[style], li[style]').forEach((b) => {
    if (!range.intersectsNode(b)) return;
    for (const css of Object.values(CHAR_CSS)) {
      const v = b.style.getPropertyValue(css);
      if (!v) continue;
      textLeaves(b).forEach((n) => {
        for (let p = n.parentElement; p && p !== b; p = p.parentElement) if (p.style.getPropertyValue(css)) return;
        styleText(n, css, v);
      });
      b.style.removeProperty(css);
    }
    if (!b.getAttribute('style')) b.removeAttribute('style');
  });
}

/** Give every run its own underline or strikethrough (instead of the box), so part of it can be switched off. */
export function decorateRuns(root: HTMLElement, line: 'underline' | 'line-through') {
  textLeaves(root).forEach((n) => {
    const span = n.ownerDocument.createElement('span');
    span.style.setProperty('text-decoration', line);
    n.replaceWith(span);
    span.appendChild(n);
  });
}

/** Align the paragraphs in the selection. Returns false when that is all of them. */
export function alignRange(root: HTMLElement, range: Range, align: TextAlign): boolean {
  const blocks = Array.from(root.querySelectorAll<HTMLElement>('p, li')).filter((b) => b.textContent || !b.querySelector('p, li'));
  const at = range.startContainer;
  const here = (isEl(at) ? at : at.parentElement)?.closest('p, li');
  const hit = blocks.filter((b) => (range.collapsed ? b === here : range.intersectsNode(b)));
  if (!hit.length || hit.length === blocks.length) return false;
  hit.forEach((b) => b.style.setProperty('text-align', align));
  return true;
}
