import type { Theme } from './types';

const t = (
  id: string, name: string, heading: string, body: string,
  c: Theme['colors'], background: Theme['background'] = { type: 'solid', color: '@bg' },
): Theme => ({ id, name, fonts: { heading, body }, colors: c, background });

export const THEMES: Theme[] = [
  t('white', 'Basic White', 'Inter Variable', 'Inter Variable', {
    bg: '#ffffff', bg2: '#f2f2f7', text: '#1d1d1f', text2: '#6e6e73',
    accent1: '#0071e3', accent2: '#34c759', accent3: '#ff9500', accent4: '#ff2d55', accent5: '#af52de', accent6: '#5ac8fa',
  }),
  t('black', 'Basic Black', 'Inter Variable', 'Inter Variable', {
    bg: '#000000', bg2: '#1c1c1e', text: '#f5f5f7', text2: '#a1a1a6',
    accent1: '#2997ff', accent2: '#30d158', accent3: '#ff9f0a', accent4: '#ff375f', accent5: '#bf5af2', accent6: '#64d2ff',
  }),
  t('graphite', 'Graphite', 'Inter Variable', 'Inter Variable', {
    bg: '#1d1d1f', bg2: '#2c2c2e', text: '#f5f5f7', text2: '#98989d',
    accent1: '#f5f5f7', accent2: '#86868b', accent3: '#2997ff', accent4: '#ff9f0a', accent5: '#30d158', accent6: '#bf5af2',
  }, { type: 'gradient', kind: 'linear', angle: 160, stops: [{ offset: 0, color: '#2c2c2e' }, { offset: 1, color: '#0b0b0c' }] }),
  t('gradient', 'Aurora', 'Outfit Variable', 'Inter Variable', {
    bg: '#120a2a', bg2: '#22134a', text: '#ffffff', text2: '#c9c2ff',
    accent1: '#a78bfa', accent2: '#22d3ee', accent3: '#f472b6', accent4: '#fbbf24', accent5: '#34d399', accent6: '#60a5fa',
  }, { type: 'gradient', kind: 'linear', angle: 135, stops: [{ offset: 0, color: '#1e1065' }, { offset: 0.55, color: '#4c1d95' }, { offset: 1, color: '#9d174d' }] }),
  t('editorial', 'Editorial', 'Playfair Display Variable', 'Source Serif 4 Variable', {
    bg: '#f7f3ec', bg2: '#ece4d6', text: '#1f1b16', text2: '#6b6156',
    accent1: '#9a3412', accent2: '#1e3a8a', accent3: '#3f6212', accent4: '#a16207', accent5: '#6b21a8', accent6: '#0f766e',
  }),
  t('ocean', 'Ocean', 'DM Sans Variable', 'DM Sans Variable', {
    bg: '#04293a', bg2: '#064663', text: '#ecfeff', text2: '#9bd3e0',
    accent1: '#38bdf8', accent2: '#2dd4bf', accent3: '#fde68a', accent4: '#fb7185', accent5: '#a5b4fc', accent6: '#86efac',
  }, { type: 'gradient', kind: 'linear', angle: 180, stops: [{ offset: 0, color: '#064663' }, { offset: 1, color: '#041c32' }] }),
  t('sunset', 'Sunset', 'Montserrat Variable', 'Nunito Variable', {
    bg: '#fff7ed', bg2: '#ffedd5', text: '#431407', text2: '#9a3412',
    accent1: '#f97316', accent2: '#e11d48', accent3: '#facc15', accent4: '#7c3aed', accent5: '#0891b2', accent6: '#16a34a',
  }, { type: 'gradient', kind: 'linear', angle: 160, stops: [{ offset: 0, color: '#fff7ed' }, { offset: 1, color: '#fed7aa' }] }),
  t('forest', 'Forest', 'Fraunces Variable', 'DM Sans Variable', {
    bg: '#0f1f17', bg2: '#173326', text: '#ecfdf5', text2: '#a7c4b5',
    accent1: '#4ade80', accent2: '#facc15', accent3: '#fb923c', accent4: '#f0abfc', accent5: '#67e8f9', accent6: '#d9f99d',
  }),
  t('bold', 'Bold Color', 'Space Grotesk Variable', 'Space Grotesk Variable', {
    bg: '#2b50ff', bg2: '#1a38d6', text: '#ffffff', text2: '#d6ddff',
    accent1: '#ffe14d', accent2: '#ff5c8a', accent3: '#3cffc8', accent4: '#ffffff', accent5: '#111111', accent6: '#ff9b3d',
  }),
  t('mono', 'Monospace', 'JetBrains Mono Variable', 'JetBrains Mono Variable', {
    bg: '#0d1117', bg2: '#161b22', text: '#e6edf3', text2: '#8b949e',
    accent1: '#58a6ff', accent2: '#3fb950', accent3: '#d29922', accent4: '#f85149', accent5: '#bc8cff', accent6: '#39c5cf',
  }),
  t('paper', 'Paper', 'Lora Variable', 'Lora Variable', {
    bg: '#fdfcf8', bg2: '#f3f0e6', text: '#2b2a27', text2: '#7a766c',
    accent1: '#c2410c', accent2: '#0369a1', accent3: '#15803d', accent4: '#b91c1c', accent5: '#7e22ce', accent6: '#a16207',
  }),
  t('poster', 'Poster', 'Bebas Neue', 'Raleway Variable', {
    bg: '#111111', bg2: '#222222', text: '#fafafa', text2: '#bdbdbd',
    accent1: '#ff3b30', accent2: '#ffcc00', accent3: '#0a84ff', accent4: '#fafafa', accent5: '#34c759', accent6: '#ff9500',
  }),
];

export const THEME_MAP = Object.fromEntries(THEMES.map((x) => [x.id, x]));

export const FONTS: { name: string; label: string; category: 'sans' | 'serif' | 'mono' | 'display' }[] = [
  { name: 'Inter Variable', label: 'Inter', category: 'sans' },
  { name: 'DM Sans Variable', label: 'DM Sans', category: 'sans' },
  { name: 'Outfit Variable', label: 'Outfit', category: 'sans' },
  { name: 'Space Grotesk Variable', label: 'Space Grotesk', category: 'sans' },
  { name: 'Montserrat Variable', label: 'Montserrat', category: 'sans' },
  { name: 'Nunito Variable', label: 'Nunito', category: 'sans' },
  { name: 'Raleway Variable', label: 'Raleway', category: 'sans' },
  { name: 'Oswald Variable', label: 'Oswald', category: 'display' },
  { name: 'Bebas Neue', label: 'Bebas Neue', category: 'display' },
  { name: 'Playfair Display Variable', label: 'Playfair Display', category: 'serif' },
  { name: 'Fraunces Variable', label: 'Fraunces', category: 'serif' },
  { name: 'Lora Variable', label: 'Lora', category: 'serif' },
  { name: 'Source Serif 4 Variable', label: 'Source Serif', category: 'serif' },
  { name: 'JetBrains Mono Variable', label: 'JetBrains Mono', category: 'mono' },
];

export function fontLabel(name: string): string {
  if (name === '@heading') return 'Heading Font';
  if (name === '@body') return 'Body Font';
  return FONTS.find((f) => f.name === name)?.label ?? name.replace(/ Variable$/, '');
}
