import registry from './fonts.json';

export type FontGroup = 'apple' | 'microsoft' | 'sans' | 'serif' | 'display' | 'script' | 'mono';
export interface FontInfo {
  /** Stored in decks and used as the CSS family name (see src/styles/fonts.css). */
  name: string;
  label: string;
  group: FontGroup;
  kind: 'sans' | 'serif' | 'mono' | 'script';
  /** Open font that renders this name, when the real typeface can't be bundled. */
  standIn?: string;
  hidden?: boolean;
}

const ALL: FontInfo[] = registry.fonts.map((f) => ({
  name: f.name,
  label: (f as { label?: string }).label ?? f.name,
  group: f.group as FontGroup,
  kind: f.kind as FontInfo['kind'],
  standIn: (f as { standIn?: string }).standIn,
  hidden: (f as { hidden?: boolean }).hidden,
}));

/** Fonts offered in pickers, in menu order. */
export const FONTS: FontInfo[] = ALL.filter((f) => !f.hidden);
export const FONT_GROUPS = registry.groups as { id: FontGroup; label: string }[];

const byName = new Map(ALL.map((f) => [f.name.toLowerCase(), f]));
export const fontInfo = (name: string): FontInfo | undefined => byName.get(name.trim().replace(/^["']|["']$/g, '').toLowerCase());

// Bundled fallbacks, so even an unknown family degrades the same way everywhere.
const FALLBACK: Record<FontInfo['kind'], string> = {
  sans: '"Inter Variable", sans-serif',
  serif: '"Source Serif 4 Variable", serif',
  mono: '"JetBrains Mono Variable", monospace',
  script: '"Inter Variable", cursive',
};

export function fontStack(name: string): string {
  const info = fontInfo(name);
  const kind = info?.kind
    ?? (/mono|courier|consol/i.test(name) ? 'mono' : /serif|playfair|lora|fraunces|merriweather|georgia|times|garamond/i.test(name) && !/sans/i.test(name) ? 'serif' : 'sans');
  return `"${info?.name ?? name}", ${FALLBACK[kind]}`;
}

export function fontLabel(name: string): string {
  if (name === '@heading') return 'Heading Font';
  if (name === '@body') return 'Body Font';
  return fontInfo(name)?.label ?? name.replace(/ Variable$/, '');
}
