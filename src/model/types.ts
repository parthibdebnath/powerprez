// Core document model. Everything is plain JSON so decks serialize, diff and
// undo cheaply (structural sharing via immer).
//
// Coordinates are in "slide pixels": the slide is deck.width x deck.height
// (1920x1080 for 16:9). Font sizes are also in slide pixels (Keynote-style pt).
//
// Colors are CSS color strings OR theme references like "@accent1", "@text".
// Fonts may be "@heading" / "@body" theme references.

export type ID = string;

export type ThemeColorKey =
  | 'bg' | 'bg2' | 'text' | 'text2'
  | 'accent1' | 'accent2' | 'accent3' | 'accent4' | 'accent5' | 'accent6';

export interface Theme {
  id: string;
  name: string;
  colors: Record<ThemeColorKey, string>;
  fonts: { heading: string; body: string };
  /** Default slide background. */
  background: Fill;
}

export interface GradientStop { offset: number; color: string }

export type Fill =
  | { type: 'none' }
  | { type: 'solid'; color: string }
  | { type: 'gradient'; kind: 'linear' | 'radial'; angle: number; stops: GradientStop[] }
  | { type: 'image'; assetId: ID; fit: 'cover' | 'contain' | 'stretch' | 'tile'; opacity?: number };

export type DashStyle = 'solid' | 'dash' | 'dot' | 'dashdot' | 'longdash';

export interface Stroke {
  color: string;
  width: number;
  dash: DashStyle;
}

export type ArrowHead = 'none' | 'arrow' | 'open' | 'circle' | 'square' | 'diamond';

export interface Shadow {
  color: string;
  blur: number;
  x: number;
  y: number;
}

export type ShapeKind =
  | 'rect' | 'roundRect' | 'ellipse' | 'triangle' | 'rightTriangle' | 'diamond'
  | 'parallelogram' | 'trapezoid' | 'pentagon' | 'hexagon' | 'octagon'
  | 'star4' | 'star5' | 'star6' | 'star8' | 'plus' | 'arrowRight' | 'arrowLeft'
  | 'arrowUp' | 'arrowDown' | 'arrowLeftRight' | 'chevron' | 'homePlate' | 'heart' | 'callout'
  | 'roundCallout' | 'donut' | 'pie' | 'arc' | 'blockArc' | 'cloud' | 'lightning' | 'moon'
  | 'cylinder' | 'cube' | 'frame' | 'teardrop' | 'snipRect' | 'bracketPair' | 'wave';

export type TextAlign = 'left' | 'center' | 'right' | 'justify';
export type VAlign = 'top' | 'middle' | 'bottom';
/** resize: height follows the text (wraps at the box width). hug: width and height hug the text
 *  (lines break only where typed). shrink: text scales down to fit. */
export type Autofit = 'none' | 'shrink' | 'resize' | 'hug';

export interface TextStyle {
  fontFamily: string;
  fontSize: number;
  fontWeight: number;
  italic: boolean;
  underline: boolean;
  strike: boolean;
  color: string;
  align: TextAlign;
  lineHeight: number;     // multiplier
  letterSpacing: number;  // em * 100 (tracking), e.g. -2 = -0.02em
  paragraphSpacing: number; // px after each paragraph
  textTransform: 'none' | 'uppercase' | 'lowercase' | 'capitalize';
}

export interface TextBody {
  /** Sanitized rich HTML (p/div, span with inline style, b, i, u, s, ul/ol/li, br, a). */
  html: string;
  style: TextStyle;
  vAlign: VAlign;
  padding: [number, number, number, number]; // t r b l
  autofit: Autofit;
  columns?: number;
}

interface BaseElement {
  id: ID;
  /** Display name. Names starting with "!!" force morph matching across slides. */
  name: string;
  x: number;
  y: number;
  w: number;
  h: number;
  rot: number;        // degrees clockwise
  opacity: number;    // 0..1
  flipH?: boolean;
  flipV?: boolean;
  locked?: boolean;
  hidden?: boolean;
  shadow?: Shadow | null;
  /** Optional hyperlink on click during presentation. */
  link?: Link | null;
  /** Hover / click reactions during presentation (see src/engine/interactions.ts). */
  interactions?: Interaction[];
  /** Placeholder role from a layout — lets layouts re-flow content. */
  placeholder?: 'title' | 'subtitle' | 'body' | 'number' | 'media';
  /** Text boxes and shapes: an answer field the presenter types into during the show. */
  input?: InputField | null;
}

/**
 * A named value that text can show and calculate with: {{ price }}, {{ pctoff(guess, price) | 0.0% }}.
 * A value with an input field is entered during the show (its `value` is only a preview while
 * editing); one without is a fixed value of the deck.
 */
export interface Variable {
  id: ID;
  name: string;
  /** Fixed value, or the preview shown while editing for one that's entered during the show. */
  value: string;
}

/** Makes a text box or shape an answer field: during the show, click it (or just start typing, or drag its slider) to fill it in. */
export interface InputField {
  /** The Variable it fills. */
  varId: ID;
  kind: 'number' | 'text';
  /** How an entered number is shown in the field (e.g. "$#,##0.00"); empty = as typed. */
  format?: string;
  /** Number fields: a slider under the text, to drag instead of typing (see src/engine/slider.ts). */
  slider?: SliderRange | null;
}

/** Values at the left and right end of a slider (the start may be the larger one). No step = a suitable one. */
export interface SliderRange { from: number; to: number; step?: number }

/**
 * Click action. `slide` may point at a skipped (hidden) slide, which is how branches are
 * built: a menu slide links to skipped slides, and those link `back` to where you came from.
 * `zoom`: the target slide grows out of the clicked object (and shrinks back into it on return).
 */
export type Link = (
  | { kind: 'url'; url: string }
  | { kind: 'slide'; slideId: ID }
  | { kind: 'next' | 'prev' | 'first' | 'last' | 'end' | 'back' }
) & { zoom?: boolean };

export type InteractTrigger = 'hover' | 'click';

/**
 * An object's live reaction while presenting. State effects (lift, grow, move, reveal…) go to
 * their active state on hover and return when the pointer leaves; on click they toggle.
 * One-shot effects (pulse, shake, spin…) play once per hover/click.
 */
export interface Interaction {
  id: ID;
  trigger: InteractTrigger;
  effect: string;
  /** Object that reacts; null/undefined = the object itself. */
  targetId?: ID | null;
  duration: number; // ms
  easing?: 'smooth' | 'linear' | 'easeIn' | 'easeOut' | 'bounce' | 'spring';
  /** Effect strength: scale factor, degrees, opacity or px, depending on the effect. */
  amount?: number;
  /** Move effect: offset in slide px. */
  dx?: number;
  dy?: number;
  /** Glow colour (CSS or theme ref); default accent 1. */
  color?: string;
}

/**
 * Liquid glass: the shape becomes a lens over whatever lies beneath it on the slide
 * (src/render/Glass.tsx). Replaces the fill while set.
 */
export interface Glass {
  /** Zoom of what's underneath (1 = none … 4). */
  magnify: number;
  /** Bending of the picture toward the rim (0..1). */
  refraction: number;
  /** Frosted blur, slide px (0..24). */
  frost: number;
  /** Tint colour and strength (0..1). */
  tint: string;
  tintAmount: number;
  /** Light catching the rim (0..1). */
  rim: number;
  /** Thickness: darkening toward the edge (0..1). */
  depth: number;
}

export interface ShapeElement extends BaseElement {
  type: 'shape';
  shape: ShapeKind;
  /** Shape adjustment (0..1), meaning depends on shape (corner radius, arrow head, star depth...). */
  adj: number;
  fill: Fill;
  stroke: Stroke | null;
  text: TextBody | null;
  glass?: Glass | null;
}

export interface TextElement extends BaseElement {
  type: 'text';
  text: TextBody;
  fill: Fill;
  stroke: Stroke | null;
}

export interface ImageCrop { l: number; t: number; r: number; b: number } // fractions removed from each side

export interface ImageFilters {
  brightness: number; // 1 = none
  contrast: number;
  saturate: number;
  grayscale: number;  // 0..1
  sepia: number;
  blur: number;       // px
}

export interface ImageElement extends BaseElement {
  type: 'image';
  assetId: ID;
  crop: ImageCrop;
  radius: number;
  stroke: Stroke | null;
  filters?: ImageFilters | null;
  /** Mask shape (for "mask with shape"). */
  mask?: ShapeKind | null;
  alt?: string;
}

export interface LineElement extends BaseElement {
  type: 'line';
  // Line endpoints are relative to the bounding box (x,y,w,h): from (x1,y1) to (x2,y2) in 0..1 fractions.
  x1: number; y1: number; x2: number; y2: number;
  stroke: Stroke;
  startArrow: ArrowHead;
  endArrow: ArrowHead;
  /** Curvature (-1..1), 0 = straight. */
  curve: number;
}

export interface TableCell {
  html: string;
  fill?: string | null;
  colSpan?: number;
  rowSpan?: number;
  merged?: boolean; // covered by another cell's span
  align?: TextAlign;
  vAlign?: VAlign;
}

export interface TableElement extends BaseElement {
  type: 'table';
  cols: number[];      // column width fractions (sum 1)
  rows: number[];      // row height fractions (sum 1)
  cells: TableCell[][];
  style: {
    fontFamily: string;
    fontSize: number;
    color: string;
    headerRow: boolean;
    headerCol: boolean;
    banded: boolean;
    headerFill: string;
    headerColor: string;
    bandFill: string;
    cellFill: string;
    borderColor: string;
    borderWidth: number;
    borders: 'all' | 'horizontal' | 'outer' | 'none';
    cellPadding: number;
  };
}

export type ChartType = 'column' | 'bar' | 'stackedColumn' | 'line' | 'area' | 'pie' | 'doughnut' | 'scatter';

export interface ChartSeries { name: string; values: number[]; color?: string }

export interface ChartElement extends BaseElement {
  type: 'chart';
  chartType: ChartType;
  categories: string[];
  series: ChartSeries[];
  options: {
    title: string;
    legend: 'none' | 'top' | 'bottom' | 'right';
    gridlines: boolean;
    dataLabels: boolean;
    fontFamily: string;
    fontSize: number;
    color: string;
    smooth: boolean;
    min?: number | null;
    max?: number | null;
  };
}

export interface MediaElement extends BaseElement {
  type: 'media';
  kind: 'video' | 'audio' | 'embed';
  assetId?: ID | null;
  /** External URL (YouTube/Vimeo for embed, or a direct media URL). */
  url?: string | null;
  autoplay: boolean;
  loop: boolean;
  muted: boolean;
  controls: boolean;
  posterAssetId?: ID | null;
  radius: number;
}

export interface GroupElement extends BaseElement {
  type: 'group';
  /** Children coordinates are relative to the group's box at its original size (cw x ch). */
  children: SlideElement[];
  cw: number;
  ch: number;
}

export type SlideElement =
  | ShapeElement | TextElement | ImageElement | LineElement
  | TableElement | ChartElement | MediaElement | GroupElement;

export type ElementType = SlideElement['type'];

// ---------- Transitions ----------

export type TransitionType =
  | 'none' | 'morph' | 'fade' | 'fadeBlack' | 'push' | 'wipe' | 'split' | 'reveal' | 'cover'
  | 'uncover' | 'zoom' | 'shape' | 'flip' | 'cube' | 'swap' | 'slide' | 'dissolve' | 'blinds'
  | 'zoomThrough' | 'whirl' | 'glitch' | 'iris' | 'stretch';

export type Direction = 'left' | 'right' | 'up' | 'down';

/** simple: text is never split up, and only things that clearly belong together morph; the rest fades. */
export type MorphMode = 'simple' | 'objects' | 'words' | 'characters';

/** A sound clip that plays with a transition or build, or once it has finished. */
export interface Sound {
  /** The audio file (an asset of the deck). */
  assetId: ID;
  /** File name, for the inspector. */
  name?: string;
  /** 0..1 (default 1). */
  volume?: number;
  /** Start together with the effect (default) or once it has finished. */
  when?: 'with' | 'after';
  /** Extra wait after that point (ms). */
  delay?: number;
  /** Repeat until the slide is left. */
  loop?: boolean;
}

export interface Transition {
  type: TransitionType;
  duration: number; // ms
  direction: Direction;
  morphMode: MorphMode;
  easing: 'smooth' | 'linear' | 'easeIn' | 'easeOut' | 'spring';
  /** Plays when the slide is moved to (with the transition, or after it). */
  sound?: Sound | null;
}

// ---------- Animations (builds) ----------

export type AnimKind = 'entrance' | 'emphasis' | 'exit' | 'motion';
export type AnimTrigger = 'click' | 'with' | 'after';

export type EntranceEffect =
  | 'appear' | 'fade' | 'flyIn' | 'floatIn' | 'rise' | 'zoom' | 'growTurn' | 'wipe'
  | 'split' | 'wheel' | 'bounce' | 'pop' | 'blur' | 'drop' | 'spinIn' | 'typewriter' | 'genie';
export type EmphasisEffect =
  | 'pulse' | 'spin' | 'growShrink' | 'teeter' | 'shake' | 'bounceEmph' | 'flash' | 'colorPulse' | 'transparency' | 'jiggle';
export type ExitEffect =
  | 'disappear' | 'fadeOut' | 'flyOut' | 'floatOut' | 'sink' | 'zoomOut' | 'shrinkTurn' | 'wipeOut'
  | 'splitOut' | 'wheelOut' | 'popOut' | 'blurOut' | 'spinOut' | 'genieOut';

export interface Animation {
  id: ID;
  elementId: ID;
  kind: AnimKind;
  effect: string; // EntranceEffect | EmphasisEffect | ExitEffect | 'path'
  trigger: AnimTrigger;
  delay: number;     // ms
  duration: number;  // ms
  direction: Direction;
  /** Emphasis: amount (scale factor for grow, degrees for spin, opacity for transparency). */
  amount?: number;
  repeat?: number;
  /** For text: animate by paragraph. */
  byParagraph?: boolean;
  /** Motion path: list of points relative to element center (slide px). */
  path?: { x: number; y: number }[];
  easing?: 'smooth' | 'linear' | 'easeIn' | 'easeOut' | 'bounce' | 'spring';
  /** Typing build: characters per second, human rhythm, blinking cursor, reveal unit. */
  typeSpeed?: number;
  typeHuman?: boolean;
  typeCursor?: boolean;
  typeUnit?: 'char' | 'word';
  /** Genie: where the Dock sits along the chosen slide edge (0..1, default 0.5). */
  dockAt?: number;
  /** Emphasis: keep repeating until the slide is left (doesn't hold up the next click). */
  loop?: boolean;
  /** Motion path style: travel by walking (stepping, rocking) or swimming (waves). */
  gait?: 'walk' | 'swim';
  /** Walk / swim builds and gaits: step height or wave height (slide px; unset = from object size). */
  gaitSize?: number;
  /** Walk / swim: number of steps or waves (unset/0 = from distance). */
  gaitCount?: number;
  /** Sound clip played with this build (or after it). */
  sound?: Sound | null;
}

export interface Slide {
  id: ID;
  elements: SlideElement[];
  background: Fill | null; // null => theme background
  transition: Transition;
  animations: Animation[];
  notes: string;
  hidden?: boolean;
  layout?: string;
  /** Auto-advance after N ms (null = only on click). */
  advanceAfter?: number | null;
  /** In-between slide: plays its transition and builds without waiting for clicks, then moves on
   *  (after `advanceAfter` ms, default 0). Chains of them play straight through. */
  passThrough?: boolean;
  section?: string | null;
  /** End of a branch: when the slide is finished, return to the slide that linked here
   *  (if it was reached by a link) instead of going on to the next slide. */
  returnAfter?: boolean;
  /** Screen chart: while presenting, the slide is redrawn to fill the whole screen, whatever its
   *  shape, to check the projector (see src/engine/screenChart.ts). */
  screenChart?: 'shape' | 'edges' | 'seats' | 'report';
}

export interface Asset {
  id: ID;
  mime: string;
  name: string;
  size: number;
  width?: number;
  height?: number;
  /** Remote URL (for published decks). Locally the bytes live in IndexedDB. */
  url?: string;
}

export interface DeckSettings {
  loop: boolean;
  autoPlay: boolean;
  showSlideNumbers: boolean;
  /** Whether viewers of a published link may download a copy. */
  allowDownload: boolean;
}

export interface Deck {
  version: 1;
  id: ID;
  title: string;
  width: number;
  height: number;
  theme: Theme;
  slides: Slide[];
  assets: Record<ID, Asset>;
  settings: DeckSettings;
  /** Named values for live text (see Variable). */
  variables?: Variable[];
  createdAt: number;
  updatedAt: number;
}
