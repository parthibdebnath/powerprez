// A liquid-glass shape holds a copy of whatever lies beneath it (see Glass.tsx), text boxes
// included. Code that looks for an object's own text must skip those copies, or a lens would be
// measured, split into letters or morphed as if it were the text underneath it.

const inLens = (n: Element, host: Element) => {
  const m = n.closest('[data-glass-mirror]');
  return !!m && m !== host && host.contains(m);
};

/** Text blocks that belong to `host` itself (or the objects grouped in it). */
export function ownTextBlocks(host: Element): HTMLElement[] {
  return [...host.querySelectorAll<HTMLElement>('.tb')].filter((n) => !inLens(n, host));
}

/** The first text block of `host` itself. */
export function ownTextBlock(host: Element | null | undefined): HTMLElement | null {
  if (!host) return null;
  for (const n of host.querySelectorAll<HTMLElement>('.tb')) if (!inLens(n, host)) return n;
  return null;
}
