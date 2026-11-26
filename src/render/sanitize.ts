// Whitelist sanitizer for rich text. Used on paste, on file open and on
// loading published decks (which are untrusted input).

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
  const out = document.createElement('div');

  const walk = (src: Node, dst: Node) => {
    src.childNodes.forEach((n) => {
      if (n.nodeType === Node.TEXT_NODE) {
        dst.appendChild(document.createTextNode(n.textContent || ''));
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
      const c = document.createElement(tag.toLowerCase());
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
  const fixed = document.createElement('div');
  let para: HTMLElement | null = null;
  Array.from(out.childNodes).forEach((n) => {
    const isBlock = n.nodeType === 1 && /^(P|UL|OL)$/.test((n as HTMLElement).tagName);
    if (isBlock) { para = null; fixed.appendChild(n); }
    else if (n.nodeType === 1 && (n as HTMLElement).tagName === 'LI') {
      const ul = document.createElement('ul'); ul.appendChild(n); fixed.appendChild(ul); para = null;
    } else {
      if (!para) { para = document.createElement('p'); fixed.appendChild(para); }
      para.appendChild(n);
    }
  });
  // Nested <p> inside <p> → flatten
  fixed.querySelectorAll('p p').forEach((p) => p.replaceWith(...Array.from(p.childNodes)));
  fixed.querySelectorAll('p').forEach((p) => { if (!p.childNodes.length) p.appendChild(document.createElement('br')); });
  return fixed.innerHTML || '<p><br></p>';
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
      else if ((k === 'url' || k === 'href') && typeof v === 'string' && /^\s*javascript:/i.test(v)) rec[k] = '';
      else visit(v);
    }
  };
  visit(deck);
  return deck;
}
