// Whitelist sanitizer for rich text. Used on paste, on file open and on
// loading published decks (which are untrusted input).
import { CHART_KINDS, type ChartKind } from '../engine/screenChart';

const ALLOWED = new Set(['P', 'DIV', 'BR', 'SPAN', 'B', 'STRONG', 'I', 'EM', 'U', 'S', 'STRIKE', 'DEL', 'UL', 'OL', 'LI', 'A', 'SUB', 'SUP', 'FONT', 'CODE', 'MARK']);
const BLOCK = new Set(['P', 'DIV', 'LI', 'UL', 'OL']);
const STYLE_PROPS = [
  'color', 'background-color', 'font-size', 'font-family', 'font-weight', 'font-style', 'text-decoration',
  'text-decoration-line', 'letter-spacing', 'text-align', 'vertical-align', 'line-height', 'text-transform',
];

function cleanStyle(style: CSSStyleDeclaration, block: boolean): string {
  const out: string[] = [];
  for (const p of STYLE_PROPS) {
    if (!block && (p === 'text-align' || p === 'line-height')) continue;
    const v = style.getPropertyValue(p);
    if (!v || /url\(|expression|javascript:/i.test(v)) continue;
    out.push(`${p}: ${v}`);
  }
  return out.join('; ');
}

export function sanitizeHtml(html: string, opts: { keepStyles?: boolean } = {}): string {
  if (typeof DOMParser === 'undefined') return html;
  const keep = opts.keepStyles !== false;
  const doc = new DOMParser().parseFromString(`<body>${html}</body>`, 'text/html');
  const out = doc.createElement('div');

  const walk = (src: Node, dst: Node) => {
    src.childNodes.forEach((n) => {
      if (n.nodeType === Node.TEXT_NODE) {
        dst.appendChild(doc.createTextNode(n.textContent || ''));
        return;
      }
      if (n.nodeType !== Node.ELEMENT_NODE) return;
      const el = n as HTMLElement;
      let tag = el.tagName;
      if (!ALLOWED.has(tag)) {
        if (/^(SCRIPT|STYLE|IFRAME|OBJECT|EMBED|TEMPLATE|META|LINK|TITLE|HEAD|SVG|MATH|IMG|VIDEO|AUDIO|INPUT|BUTTON|SELECT|TEXTAREA)$/.test(tag)) return;
        if (/^H[1-6]$/.test(tag) || tag === 'BLOCKQUOTE' || tag === 'PRE' || tag === 'SECTION' || tag === 'ARTICLE' || tag === 'TR') tag = 'P';
        else { walk(el, dst); return; } // unwrap
      }
      if (tag === 'DIV') tag = 'P';
      if (tag === 'FONT') tag = 'SPAN';
      const c = doc.createElement(tag.toLowerCase());
      if (keep) {
        let st = cleanStyle(el.style, BLOCK.has(tag) || tag === 'P');
        if (el.tagName === 'FONT') {
          const color = el.getAttribute('color');
          if (color && /^[#\w(),.\s%]+$/.test(color)) st += `${st ? '; ' : ''}color: ${color}`;
        }
        if (st) c.setAttribute('style', st);
      }
      if (tag === 'A') {
        const href = el.getAttribute('href') || '';
        if (/^(https?:|mailto:)/i.test(href)) { c.setAttribute('href', href); c.setAttribute('target', '_blank'); c.setAttribute('rel', 'noopener noreferrer'); }
      }
      walk(el, c);
      dst.appendChild(c);
    });
  };
  walk(doc.body, out);

  // Ensure top-level content is wrapped in paragraphs / lists.
  const fixed = doc.createElement('div');
  let para: HTMLElement | null = null;
  Array.from(out.childNodes).forEach((n) => {
    const isBlock = n.nodeType === 1 && /^(P|UL|OL)$/.test((n as HTMLElement).tagName);
    if (isBlock) { para = null; fixed.appendChild(n); }
    else if (n.nodeType === 1 && (n as HTMLElement).tagName === 'LI') {
      const ul = doc.createElement('ul'); ul.appendChild(n); fixed.appendChild(ul); para = null;
    } else {
      if (!para) { para = doc.createElement('p'); fixed.appendChild(para); }
      para.appendChild(n);
    }
  });
  // Nested <p> inside <p> → flatten
  fixed.querySelectorAll('p p').forEach((p) => p.replaceWith(...Array.from(p.childNodes)));
  fixed.querySelectorAll('p').forEach((p) => { if (!p.childNodes.length) p.appendChild(doc.createElement('br')); });
  return fixed.innerHTML || '<p><br></p>';
}

const finite = (v: unknown, lo: number, hi: number) => (typeof v === 'number' && Number.isFinite(v) ? Math.min(hi, Math.max(lo, v)) : undefined);
const SAFE_COLOR = /^(@[a-z0-9]+(\/\d{1,3})?|#[0-9a-f]{3,8}|(rgb|hsl)a?\([\d.,\s%deg/]+\)|[a-z]{3,20})$/i;
const EASES = new Set(['smooth', 'linear', 'easeIn', 'easeOut', 'bounce', 'spring']);

/** Interactions feed numbers and colours into CSS: keep only well-formed values. */
function cleanInteractions(v: unknown): unknown[] {
  if (!Array.isArray(v)) return [];
  return v.filter((x) => x && typeof x === 'object').slice(0, 50).map((x) => {
    const r = x as Record<string, unknown>;
    const out: Record<string, unknown> = {
      id: String(r.id ?? '').slice(0, 64),
      trigger: r.trigger === 'click' ? 'click' : 'hover',
      effect: typeof r.effect === 'string' && /^[a-zA-Z0-9]{1,40}$/.test(r.effect) ? r.effect : 'lift',
      targetId: typeof r.targetId === 'string' ? r.targetId.slice(0, 64) : null,
      duration: finite(r.duration, 0, 60000) ?? 300,
    };
    if (typeof r.easing === 'string' && EASES.has(r.easing)) out.easing = r.easing;
    for (const [k, lo, hi] of [['amount', -100000, 100000], ['dx', -100000, 100000], ['dy', -100000, 100000]] as const) {
      const n = finite(r[k], lo, hi);
      if (n !== undefined) out[k] = n;
    }
    if (typeof r.color === 'string' && SAFE_COLOR.test(r.color.trim())) out.color = r.color.trim();
    return out;
  });
}

/** Liquid glass settings become CSS/SVG filter values: numbers in range and a plain colour only. */
function cleanGlass(v: unknown): unknown {
  if (!v || typeof v !== 'object') return null;
  const r = v as Record<string, unknown>;
  const n = (k: string, lo: number, hi: number, d: number) => finite(r[k], lo, hi) ?? d;
  return {
    magnify: n('magnify', 1, 4, 1.6), refraction: n('refraction', 0, 1, 0.35), frost: n('frost', 0, 24, 0),
    tint: typeof r.tint === 'string' && SAFE_COLOR.test(r.tint.trim()) ? r.tint.trim() : '#ffffff',
    tintAmount: n('tintAmount', 0, 1, 0.06), rim: n('rim', 0, 1, 0.6), depth: n('depth', 0, 1, 0.3),
  };
}

/** A sound clip on a build or transition: an asset id and numbers in range only. */
function cleanSound(v: unknown): unknown {
  if (!v || typeof v !== 'object') return null;
  const r = v as Record<string, unknown>;
  if (typeof r.assetId !== 'string' || !r.assetId) return null;
  return {
    assetId: r.assetId.slice(0, 64),
    name: typeof r.name === 'string' ? r.name.slice(0, 200) : undefined,
    volume: finite(r.volume, 0, 1) ?? 1,
    when: r.when === 'after' ? 'after' : 'with',
    delay: finite(r.delay, 0, 600000) ?? 0,
    loop: r.loop === true,
  };
}

/** Sanitize every rich-text field in an untrusted deck in place. */
export function sanitizeDeck<T>(deck: T): T {
  const visit = (o: unknown) => {
    if (!o || typeof o !== 'object') return;
    if (Array.isArray(o)) { o.forEach(visit); return; }
    const rec = o as Record<string, unknown>;
    for (const k of Object.keys(rec)) {
      const v = rec[k];
      if (k === 'html' && typeof v === 'string') rec[k] = sanitizeHtml(v);
      else if (k === 'interactions') rec[k] = cleanInteractions(v);
      else if (k === 'glass') rec[k] = cleanGlass(v);
      else if (k === 'sound') rec[k] = cleanSound(v);
      else if (k === 'screenChart') rec[k] = CHART_KINDS.includes(v as ChartKind) ? v : undefined;
      else if (k === 'gait') rec[k] = v === 'walk' || v === 'swim' ? v : undefined;
      else if (k === 'gaitSize' || k === 'gaitCount') rec[k] = finite(v, 0, 2000);
      else if ((k === 'url' || k === 'href') && typeof v === 'string' && /^\s*javascript:/i.test(v)) rec[k] = '';
      else visit(v);
    }
  };
  visit(deck);
  return deck;
}
