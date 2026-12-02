import type {
  Deck, Slide, SlideElement, ShapeElement, TextElement, ImageElement, LineElement, TableElement,
  ChartElement, MediaElement, TextBody, TextStyle, Transition, Theme, ShapeKind, Animation, ChartType, TableCell,
} from './types';
import { uid, textToHtml } from './util';
import { SHAPES } from './shapes';
import { THEMES } from './themes';

export const DEFAULT_TRANSITION: Transition = {
  type: 'none', duration: 1000, direction: 'left', morphMode: 'objects', easing: 'smooth',
};

export const TRANSITION_DEFAULT_DURATION: Record<string, number> = {
  morph: 2000, fade: 700, fadeBlack: 1000, push: 800, wipe: 900, split: 900, reveal: 1000, cover: 800, uncover: 800,
  zoom: 800, shape: 1000, flip: 1000, cube: 1000, swap: 1000, slide: 800, dissolve: 1000, blinds: 1000, none: 0,
};

export function textStyle(p: Partial<TextStyle> = {}): TextStyle {
  return {
    fontFamily: '@body', fontSize: 40, fontWeight: 400, italic: false, underline: false, strike: false,
    color: '@text', align: 'left', lineHeight: 1.2, letterSpacing: 0, paragraphSpacing: 0, textTransform: 'none',
    ...p,
  };
}

export function textBody(text = '', style: Partial<TextStyle> = {}, extra: Partial<TextBody> = {}): TextBody {
  return {
    html: text.startsWith('<') ? text : textToHtml(text),
    style: textStyle(style),
    vAlign: 'top',
    padding: [8, 12, 8, 12],
    autofit: 'resize',
    ...extra,
  };
}

const base = (p: Partial<SlideElement>) => ({
  id: uid(), name: '', x: 0, y: 0, w: 200, h: 100, rot: 0, opacity: 1, shadow: null, ...p,
});

export function makeText(text: string, p: Partial<TextElement> = {}, style: Partial<TextStyle> = {}): TextElement {
  return {
    ...base(p), type: 'text', name: p.name || 'Text',
    text: p.text || textBody(text, style),
    fill: { type: 'none' }, stroke: null, ...p,
  } as TextElement;
}

export function makeShape(shape: ShapeKind, p: Partial<ShapeElement> = {}): ShapeElement {
  return {
    ...base(p), type: 'shape', shape, name: p.name || SHAPES[shape].label,
    adj: SHAPES[shape].adj, fill: { type: 'solid', color: '@accent1' }, stroke: null,
    text: textBody('', { align: 'center', color: '#ffffff', fontSize: 36 }, { vAlign: 'middle', autofit: 'none' }),
    ...p,
  } as ShapeElement;
}

export function makeLine(p: Partial<LineElement> = {}): LineElement {
  return {
    ...base({ h: 0, w: 400, ...p }), type: 'line', name: p.name || 'Line',
    x1: 0, y1: 0.5, x2: 1, y2: 0.5, stroke: { color: '@text', width: 4, dash: 'solid' },
    startArrow: 'none', endArrow: 'none', curve: 0, ...p,
  } as LineElement;
}

export function makeImage(assetId: string, w: number, h: number, p: Partial<ImageElement> = {}): ImageElement {
  return {
    ...base({ w, h, ...p }), type: 'image', name: p.name || 'Image', assetId,
    crop: { l: 0, t: 0, r: 0, b: 0 }, radius: 0, stroke: null, filters: null, mask: null, ...p,
  } as ImageElement;
}

export function makeTable(rows: number, cols: number, p: Partial<TableElement> = {}): TableElement {
  const cells: TableCell[][] = Array.from({ length: rows }, (_, r) =>
    Array.from({ length: cols }, (_, c) => ({ html: r === 0 ? `<p>Header ${c + 1}</p>` : '<p><br></p>' })));
  return {
    ...base({ w: Math.min(1400, cols * 280), h: rows * 80, ...p }), type: 'table', name: 'Table',
    cols: Array(cols).fill(1 / cols), rows: Array(rows).fill(1 / rows), cells,
    style: {
      fontFamily: '@body', fontSize: 28, color: '@text', headerRow: true, headerCol: false, banded: true,
      headerFill: '@accent1', headerColor: '#ffffff', bandFill: '@text/6', cellFill: 'transparent',
      borderColor: '@text/20', borderWidth: 2, borders: 'horizontal', cellPadding: 16,
    },
    ...p,
  } as TableElement;
}

export function makeChart(chartType: ChartType = 'column', p: Partial<ChartElement> = {}): ChartElement {
  return {
    ...base({ w: 1100, h: 640, ...p }), type: 'chart', name: 'Chart', chartType,
    categories: ['Q1', 'Q2', 'Q3', 'Q4'],
    series: [
      { name: '2025', values: [12, 19, 15, 24] },
      { name: '2026', values: [16, 22, 27, 31] },
    ],
    options: {
      title: '', legend: 'bottom', gridlines: true, dataLabels: false, fontFamily: '@body', fontSize: 24,
      color: '@text', smooth: false, min: null, max: null,
    },
    ...p,
  } as ChartElement;
}

export function makeMedia(kind: MediaElement['kind'], p: Partial<MediaElement> = {}): MediaElement {
  return {
    ...base({ w: 960, h: kind === 'audio' ? 96 : 540, ...p }), type: 'media', kind, name: kind === 'audio' ? 'Audio' : 'Video',
    assetId: null, url: null, autoplay: false, loop: false, muted: false, controls: true, posterAssetId: null, radius: 0, ...p,
  } as MediaElement;
}

const GAIT_IDS = new Set(['walkIn', 'walkOut', 'swimIn', 'swimOut', 'waddle', 'swimInPlace']);

export function makeAnimation(elementId: string, kind: Animation['kind'], effect: string, p: Partial<Animation> = {}): Animation {
  const gait = GAIT_IDS.has(effect);
  return {
    id: uid(), elementId, kind, effect, trigger: 'click', delay: 0,
    duration: gait ? (kind === 'emphasis' ? 2000 : 2400) : kind === 'emphasis' ? 1000 : 600, direction: gait ? 'left' : 'up', ...p,
  };
}

// ---------------- Layouts ----------------

export interface LayoutDef {
  id: string;
  name: string;
  build: (W: number, H: number, theme: Theme) => SlideElement[];
}

const title = (text: string, p: Partial<TextElement>, s: Partial<TextStyle> = {}) =>
  makeText(text, { placeholder: 'title', name: 'Title', ...p }, { fontFamily: '@heading', fontSize: 96, fontWeight: 700, lineHeight: 1.05, letterSpacing: -2, ...s });
const body = (text: string, p: Partial<TextElement>, s: Partial<TextStyle> = {}) =>
  makeText(text, { placeholder: 'body', name: 'Body', ...p }, { fontSize: 44, lineHeight: 1.3, ...s });

const bullets = (items: string[]) => `<ul>${items.map((i) => `<li>${i}</li>`).join('')}</ul>`;

export const LAYOUTS: LayoutDef[] = [
  {
    id: 'title', name: 'Title',
    build: (W, H) => [
      title('Presentation Title', { x: 160, y: H * 0.34, w: W - 320, h: 140 }, { align: 'center', fontSize: 128 }),
      body('Subtitle', { placeholder: 'subtitle', name: 'Subtitle', x: 240, y: H * 0.34 + 170, w: W - 480, h: 70 }, { align: 'center', color: '@text2', fontSize: 48 }),
    ],
  },
  {
    id: 'titleBullets', name: 'Title & Bullets',
    build: (W) => [
      title('Slide Title', { x: 120, y: 90, w: W - 240, h: 120 }, { fontSize: 80 }),
      body(bullets(['First point', 'Second point', 'Third point']), { x: 120, y: 270, w: W - 240, h: 600 }),
    ],
  },
  {
    id: 'titleOnly', name: 'Title Only',
    build: (W) => [title('Slide Title', { x: 120, y: 90, w: W - 240, h: 120 }, { fontSize: 80 })],
  },
  {
    id: 'section', name: 'Section',
    build: (W, H) => [
      title('Section Title', { x: 160, y: H / 2 - 80, w: W - 320, h: 130 }, { fontSize: 112 }),
      makeShape('rect', { name: 'Accent Bar', x: 166, y: H / 2 - 120, w: 120, h: 12, text: null }),
    ],
  },
  {
    id: 'twoColumn', name: 'Two Columns',
    build: (W) => [
      title('Slide Title', { x: 120, y: 90, w: W - 240, h: 120 }, { fontSize: 80 }),
      body(bullets(['Point one', 'Point two']), { x: 120, y: 270, w: (W - 300) / 2, h: 560 }),
      body(bullets(['Point three', 'Point four']), { name: 'Body 2', x: 180 + (W - 300) / 2, y: 270, w: (W - 300) / 2, h: 560 }),
    ],
  },
  {
    id: 'bigNumber', name: 'Big Number',
    build: (W, H) => [
      title('100%', { x: 120, y: H * 0.2, w: W - 240, h: 360 }, { align: 'center', fontSize: 320, color: '@accent1', letterSpacing: -4 }),
      body('Supporting statement', { placeholder: 'subtitle', x: 240, y: H * 0.2 + 390, w: W - 480, h: 70 }, { align: 'center', color: '@text2' }),
    ],
  },
  {
    id: 'quote', name: 'Quote',
    build: (W, H) => [
      makeText('“A memorable quote goes here.”', { name: 'Quote', placeholder: 'title', x: 200, y: H * 0.3, w: W - 400, h: 260 },
        { fontFamily: '@heading', fontSize: 88, fontWeight: 600, align: 'center', lineHeight: 1.15, italic: true }),
      body('— Attribution', { placeholder: 'subtitle', x: 200, y: H * 0.3 + 300, w: W - 400, h: 70 }, { align: 'center', color: '@text2' }),
    ],
  },
  {
    id: 'photoTitle', name: 'Photo & Title',
    build: (W, H) => [
      makeShape('rect', { name: 'Photo Placeholder', placeholder: 'media', x: W / 2, y: 0, w: W / 2, h: H, fill: { type: 'solid', color: '@bg2' }, text: textBody('Drop an image', { align: 'center', color: '@text2', fontSize: 32 }, { vAlign: 'middle', autofit: 'none' }) }),
      title('Slide Title', { x: 120, y: H / 2 - 160, w: W / 2 - 220, h: 200 }, { fontSize: 88 }),
      body('Description', { placeholder: 'subtitle', x: 120, y: H / 2 + 70, w: W / 2 - 220, h: 140 }, { color: '@text2' }),
    ],
  },
  {
    id: 'agenda', name: 'Agenda',
    build: (W) => [
      title('Agenda', { x: 120, y: 90, w: W - 240, h: 120 }, { fontSize: 80 }),
      body('<ol><li>Introduction</li><li>Background</li><li>Proposal</li><li>Next steps</li></ol>', { x: 120, y: 270, w: W - 240, h: 600 }, { fontSize: 52, lineHeight: 1.5 }),
    ],
  },
  { id: 'blank', name: 'Blank', build: () => [] },
];

export const LAYOUT_MAP = Object.fromEntries(LAYOUTS.map((l) => [l.id, l]));

export function makeSlide(layoutId: string, W: number, H: number, theme: Theme): Slide {
  const layout = LAYOUT_MAP[layoutId] || LAYOUT_MAP.blank;
  const elements = layout.build(W, H, theme);
  return {
    id: uid(), elements, background: null, transition: { ...DEFAULT_TRANSITION }, animations: [],
    notes: '', layout: layout.id, advanceAfter: null,
  };
}

export function makeDeck(themeId = 'white', title = 'Untitled Presentation', ratio: '16:9' | '4:3' = '16:9'): Deck {
  const theme = structuredClone(THEMES.find((x) => x.id === themeId) || THEMES[0]);
  const W = ratio === '16:9' ? 1920 : 1440, H = 1080;
  const now = Date.now();
  return {
    version: 1, id: uid(14), title, width: W, height: H, theme,
    slides: [makeSlide('title', W, H, theme)], assets: {},
    settings: { loop: false, autoPlay: false, showSlideNumbers: false, allowDownload: true },
    createdAt: now, updatedAt: now,
  };
}

/** Walk all elements, including group children. */
export function* walkElements(els: SlideElement[]): Generator<SlideElement> {
  for (const e of els) {
    yield e;
    if (e.type === 'group') yield* walkElements(e.children);
  }
}

export function cloneWithNewIds<T extends SlideElement>(el: T): T {
  const c = structuredClone(el);
  const reid = (e: SlideElement) => { e.id = uid(); if (e.type === 'group') e.children.forEach(reid); };
  reid(c);
  return c;
}
