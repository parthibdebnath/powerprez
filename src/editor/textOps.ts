import { inertDiv } from '../model/util';

// Operations on rich-text HTML used when formatting a whole text box
// (not in edit mode): set a property for the box and strip conflicting
// inline overrides so the change is visible everywhere.

const PROP_CSS: Record<string, string[]> = {
  fontFamily: ['font-family'],
  fontSize: ['font-size'],
  fontWeight: ['font-weight'],
  italic: ['font-style'],
  underline: ['text-decoration', 'text-decoration-line'],
  strike: ['text-decoration', 'text-decoration-line'],
  color: ['color'],
  align: ['text-align'],
  lineHeight: ['line-height'],
  letterSpacing: ['letter-spacing'],
  textTransform: ['text-transform'],
};

const TAGS: Record<string, string[]> = {
  fontWeight: ['B', 'STRONG'],
  italic: ['I', 'EM'],
  underline: ['U'],
  strike: ['S', 'STRIKE', 'DEL'],
};

export function stripInline(html: string, props: string[]): string {
  const css = new Set(props.flatMap((p) => PROP_CSS[p] || []));
  const tags = new Set(props.flatMap((p) => TAGS[p] || []));
  if (!css.size && !tags.size) return html;
  const d = inertDiv(html);
  d.querySelectorAll<HTMLElement>('[style]').forEach((el) => {
    css.forEach((c) => el.style.removeProperty(c));
    if (!el.getAttribute('style')?.trim()) el.removeAttribute('style');
  });
  if (tags.size) {
    d.querySelectorAll<HTMLElement>([...tags].join(',')).forEach((el) => el.replaceWith(...Array.from(el.childNodes)));
  }
  // unwrap empty spans
  d.querySelectorAll('span:not([style])').forEach((el) => el.replaceWith(...Array.from(el.childNodes)));
  return d.innerHTML;
}

/** Toggle list type for the whole body. */
export function setListType(html: string, type: 'none' | 'ul' | 'ol'): string {
  const d = inertDiv(html);
  const paras: { html: string; attr: string }[] = [];
  // a line keeps its own size, colour and alignment
  const attr = (c: Element) => (c.getAttribute('style') ? ` style="${c.getAttribute('style')!.replace(/&/g, '&amp;').replace(/"/g, '&quot;')}"` : '');
  const collect = (n: Element) => {
    Array.from(n.children).forEach((c) => {
      if (c.tagName === 'UL' || c.tagName === 'OL') collect(c);
      else if (c.tagName === 'LI' || c.tagName === 'P') {
        // nested lists inside li
        const clone = c.cloneNode(true) as HTMLElement;
        clone.querySelectorAll('ul,ol').forEach((x) => x.remove());
        paras.push({ html: clone.innerHTML || '<br>', attr: attr(c) });
        c.querySelectorAll(':scope > ul, :scope > ol').forEach((x) => collect(x));
      } else paras.push({ html: c.outerHTML, attr: '' });
    });
  };
  collect(d);
  if (!paras.length) paras.push({ html: '<br>', attr: '' });
  if (type === 'none') return paras.map((p) => `<p${p.attr}>${p.html}</p>`).join('');
  return `<${type}>${paras.map((p) => `<li${p.attr}>${p.html}</li>`).join('')}</${type}>`;
}

export function listTypeOf(html: string): 'none' | 'ul' | 'ol' | 'mixed' {
  const hasUl = /<ul/i.test(html), hasOl = /<ol/i.test(html), hasP = /<p/i.test(html);
  if (hasUl && !hasOl && !hasP) return 'ul';
  if (hasOl && !hasUl && !hasP) return 'ol';
  if (!hasUl && !hasOl) return 'none';
  return 'mixed';
}
