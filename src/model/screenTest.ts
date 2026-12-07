import type { Deck, Slide, SlideElement, Transition, ShapeKind, Sound, Animation, Glass, ShapeElement } from './types';
import { makeDeck, makeShape, makeText, makeChart, makeTable, makeImage, makeMedia, makeAnimation, DEFAULT_TRANSITION, textBody } from './defaults';
import { chartElements, type ChartKind } from '../engine/screenChart';
import { uid } from './util';
import { makePhoto } from './sample';
import clipUrl from '../media/test-pattern.webm?url';

// ============================================================================
// "Screen & Stress Test": run it on the computer and projector you'll present with.
// First what the screen shows (its shape, how close to the edges is safe, what the back row
// sees), then the heaviest things a deck can do, then a report of how smoothly they ran.
// Built into the app and opened at /p/screen-test (see home/loadPublic.ts).
// ============================================================================

export interface TestMedia { photo?: string; chime?: string; whoosh?: string; clip?: string }

function slide(elements: SlideElement[], p: Partial<Slide> = {}): Slide {
  return { id: uid(), elements, background: null, transition: { ...DEFAULT_TRANSITION }, animations: [], notes: '', advanceAfter: null, ...p };
}
const tr = (type: Transition['type'], duration = 1000, p: Partial<Transition> = {}): Transition => ({ ...DEFAULT_TRANSITION, type, duration, ...p });
const grad = (a: string, b: string, angle = 135) => ({ type: 'gradient' as const, kind: 'linear' as const, angle, stops: [{ offset: 0, color: a }, { offset: 1, color: b }] });
const H1 = { fontFamily: '@heading', fontWeight: 700, letterSpacing: -2 };
const PALETTE = ['#ff375f', '#ff9f0a', '#ffd60a', '#30d158', '#64d2ff', '#0a84ff', '#5e5ce6', '#bf5af2'];
const KINDS: ShapeKind[] = ['star5', 'heart', 'hexagon', 'triangle', 'diamond', 'cloud', 'roundRect', 'moon', 'ellipse', 'plus', 'star8', 'teardrop'];

const CLEAR: Glass = { magnify: 1.15, refraction: 0.7, frost: 0, tint: '#ffffff', tintAmount: 0.05, rim: 0.8, depth: 0.3 };
const ZOOMED: Glass = { magnify: 2, refraction: 0.5, frost: 0, tint: '#ffffff', tintAmount: 0.04, rim: 0.8, depth: 0.35 };
const FROST: Glass = { magnify: 1, refraction: 0.25, frost: 12, tint: '#ffffff', tintAmount: 0.18, rim: 0.6, depth: 0.15 };
const BUBBLE: Glass = { magnify: 1.3, refraction: 0.95, frost: 0, tint: '#bfe3ff', tintAmount: 0.08, rim: 0.95, depth: 0.45 };

const lens = (shape: ShapeKind, x: number, y: number, w: number, h: number, glass: Glass, p: Partial<ShapeElement> = {}) =>
  makeShape(shape, { name: 'Glass', x, y, w, h, fill: { type: 'none' }, text: null, glass, shadow: { x: 0, y: 16, blur: 40, color: 'rgba(0,0,0,0.4)' }, ...p });
/** The name of the test; also what the report calls it (frameMeter.ts). */
const heading = (t: string, p: Partial<SlideElement> = {}) =>
  makeText(t, { id: 'heading', name: 'Title', placeholder: 'title', x: 110, y: 64, w: 1700, h: 100, shadow: { color: 'rgba(0,0,0,0.6)', blur: 18, x: 0, y: 3 }, ...(p as object) }, { ...H1, fontSize: 68, color: '#ffffff' });

export function screenTestDeck(media: TestMedia = {}): Deck {
  const d = makeDeck('gradient', 'Screen & Stress Test');
  const W = d.width, H = d.height;
  const S: Slide[] = [];
  const snd = (id: string | undefined, p: Partial<Sound> = {}): Sound | null => (id ? { assetId: id, name: 'Test sound', volume: 0.7, ...p } : null);
  const photo = (p: Partial<SlideElement> = {}): SlideElement => (media.photo
    ? makeImage(media.photo, W, H, { id: 'photo', name: 'Photo', ...(p as object) })
    : makeShape('rect', { id: 'photo', name: 'Photo', w: W, h: H, fill: grad('#0b1d51', '#f28c5a', 180), text: null, ...(p as object) }));
  const anim = makeAnimation;
  const chart = (kind: ChartKind, notes: string) => slide(chartElements(kind, W), { screenChart: kind, background: { type: 'solid', color: kind === 'seats' ? '#f8fafc' : '#0b1220' }, notes });

  // ---------- Start ----------
  {
    const orbs = [['#22d3ee', 160, 120, 420], ['#f472b6', 1380, 560, 480], ['#fbbf24', 1300, 60, 260]].map(([c, x, y, s]) =>
      makeShape('ellipse', { name: 'Orb', x: x as number, y: y as number, w: s as number, h: s as number, fill: grad(c as string, '#7c3aed'), text: null }));
    const t = makeText('Screen & Stress Test', { name: 'Start Title', x: 0, y: 390, w: W, h: 170 }, { ...H1, fontSize: 138, align: 'center' });
    const s = makeText('Play this full screen on the computer and projector you’ll use on the day.', { name: 'Subtitle', x: 460, y: 590, w: W - 920, h: 130 }, { fontSize: 44, align: 'center', color: '@text2', lineHeight: 1.3 });
    const k = makeText('→ or click: next     ←: back     Esc: stop', { name: 'Keys', x: 0, y: 860, w: W, h: 60 }, { fontSize: 32, align: 'center', color: '@text2' });
    S.push(slide([...orbs, t, s, k], {
      notes: 'Slides 2 to 5 check the screen. The rest are stress tests, and the last slide reports how smoothly they ran.',
      animations: [
        anim(t.id, 'entrance', 'lettersAssemble', { trigger: 'after', duration: 1600 }),
        ...orbs.map((o, i) => anim(o.id, 'emphasis', 'float', { trigger: 'with', duration: 3200 + i * 700, loop: true, amount: 30 })),
      ],
    }));
  }

  // ---------- The screen ----------
  S.push(chart('shape', 'Full screen on the projector: the outline on the outside is the shape of the picture the computer sends, and the number in the circle says it outright. Round circle and all four corner numbers visible = the projector shows it untouched.'));
  S.push(chart('edges', 'For each side, note the lowest number whose bar ends before the picture does. That is the margin to leave, in % of the slide.'));
  S.push(chart('seats', 'Walk to the back row and sit down. Note the lowest row you can see and the smallest text you can read.'));
  {
    const rows = [
      ['What you saw', 'What to do'],
      ['Round circle, blue outside (or 16:10)', 'Make the deck Wide (16:9)'],
      ['Round circle, orange outside (or 5:4)', 'Make the deck Standard (4:3)'],
      ['The circle is an oval', 'Set the projector’s Aspect to Auto or Native, then look again'],
      ['A corner number is missing', 'Turn off Overscan or Zoom on the projector, or leave a bigger margin'],
      ['Dark bands outside the outline', 'Fine as it is. To fill them, set the computer to the projector’s own resolution'],
    ];
    const t = makeTable(rows.length, 2, { name: 'What To Do', x: 110, y: 230, w: 1700, h: 720 });
    t.cells = rows.map((r) => r.map((c) => ({ html: `<p>${c}</p>`, vAlign: 'middle' as const })));
    t.cols = [0.42, 0.58];
    t.style = { ...t.style, fontSize: 36, headerFill: '#0369a1' };
    S.push(slide([makeText('So which deck size?', { name: 'Decision Title', x: 110, y: 80, w: 1700, h: 110 }, { ...H1, fontSize: 76 }), t], {
      background: { type: 'solid', color: '#0b1220' }, notes: 'Go back with ← to look at the charts again after changing a projector setting.',
    }));
  }

  // ---------- Glass over a photo, everything moving ----------
  {
    const word = makeText('LIQUID GLASS', { id: 'gword', name: 'Big Word', x: 0, y: 400, w: W, h: 260 }, { ...H1, fontSize: 220, fontWeight: 800, align: 'center', color: '#ffffff' });
    const under = Array.from({ length: 16 }, (_, i) => makeShape(KINDS[i % KINDS.length], {
      id: 'gu' + i, name: 'Under ' + i, x: 130 + (i % 8) * 215, y: i < 8 ? 235 : 760, w: 130, h: 130, fill: { type: 'solid', color: PALETTE[i % 8] }, text: null,
    }));
    const L = [
      lens('ellipse', 80, 300, 440, 440, ZOOMED, { id: 'gl0' }), lens('ellipse', 1420, 180, 360, 360, BUBBLE, { id: 'gl1' }),
      lens('roundRect', 700, 700, 560, 280, FROST, { id: 'gl2', adj: 0.4 }), lens('ellipse', 1240, 640, 320, 320, CLEAR, { id: 'gl3' }),
    ];
    const paths = [[{ x: 620, y: -60 }, { x: 1240, y: 40 }], [{ x: -520, y: 320 }, { x: -1080, y: 60 }], [{ x: -420, y: -180 }, { x: 260, y: -320 }], [{ x: 220, y: -320 }, { x: -760, y: -300 }]];
    S.push(slide([photo(), ...under, word, heading('Glass: four moving lenses'), ...L], {
      transition: tr('fadeBlack', 1000), notes: 'Plays by itself. Watch for jerky lenses.',
      animations: [
        ...under.map((u, i) => anim(u.id, 'emphasis', ['float', 'spin', 'swing', 'pulse'][i % 4], { trigger: 'with', duration: 1800 + (i % 5) * 300, loop: true })),
        ...L.map((l, i) => anim(l.id, 'motion', 'path', { trigger: 'with', duration: 5000, path: paths[i] })),
      ],
    }));
    S.push(slide([
      photo({ x: -500, y: -260, w: 2880, h: 1620 }),
      ...under.map((u, i) => { const a = (i / 16) * Math.PI * 2; return { ...u, x: W / 2 + Math.cos(a) * 760 - 65, y: H / 2 + 40 + Math.sin(a) * 380 - 65, rot: 180 }; }),
      { ...word, text: textBody('GLASS LIQUID', { ...H1, fontSize: 220, fontWeight: 800, align: 'center', color: '#ffe9c7' }) },
      heading('Glass: Morph under lenses'),
      { ...L[0], x: 700, y: 280, w: 560, h: 560 }, { ...L[1], x: 150, y: 560, w: 420, h: 420 },
      { ...L[2], x: 1180, y: 200, w: 620, h: 300, adj: 0.2 }, { ...L[3], x: 1380, y: 620 },
    ], { transition: tr('morph', 3000, { morphMode: 'words' }), notes: 'One click, one three-second Morph.' }));
    S.push(slide([
      photo({ x: 0, y: 0, w: W, h: H }),
      ...under.map((u, i) => ({ ...u, shape: 'ellipse' as ShapeKind, x: 160 + i * 102, y: 520 + Math.sin(i / 1.6) * 300, w: 84, h: 84 })),
      { ...word, y: 760, text: textBody('ONE BIG LENS', { ...H1, fontSize: 150, fontWeight: 800, align: 'center', color: '#ffffff' }) },
      heading('Glass: Morph under lenses'),
      { ...L[0], shape: 'roundRect' as ShapeKind, adj: 0.2, x: 160, y: 200, w: 1600, h: 560, glass: CLEAR }, { ...L[1], x: 1500, y: 700, w: 340, h: 340 },
      { ...L[2], x: 90, y: 800, w: 420, h: 200 }, { ...L[3], x: 1000, y: 340 },
    ], { transition: tr('morph', 3000, { morphMode: 'characters' }) }));
  }

  // ---------- Many objects morphing, hands-free ----------
  {
    const N = 96;
    const bits = Array.from({ length: N }, (_, i) => makeShape(KINDS[i % KINDS.length], {
      id: 'bit' + i, name: 'Bit ' + i, x: 180 + (i % 16) * 100, y: 230 + Math.floor(i / 16) * 125, w: 72, h: 72,
      fill: i % 3 ? { type: 'solid', color: PALETTE[i % 8] } : grad(PALETTE[i % 8], PALETTE[(i + 3) % 8]), text: null,
    }));
    const place = (f: (i: number) => Partial<ShapeElement>) => [heading('Morph: 96 objects at once'), ...bits.map((b, i) => ({ ...b, ...f(i) }))];
    S.push(slide(place(() => ({})), { transition: tr('zoomThrough', 1000), notes: 'Click once: three Morphs play in a row.' }));
    S.push(slide(place((i) => { const a = (i / N) * Math.PI * 6, r = 90 + i * 4; return { x: W / 2 + Math.cos(a) * r * 1.5 - 36, y: 590 + Math.sin(a) * r * 0.85 - 36, rot: i * 12 }; }), { transition: tr('morph', 1800), passThrough: true }));
    S.push(slide(place((i) => ({ shape: KINDS[(i + 5) % KINDS.length], x: 60 + i * 18.5, y: 560 + Math.sin(i / 8) * 330, w: 90, h: 90, rot: -i * 8 })), { transition: tr('morph', 1800), passThrough: true }));
    S.push(slide(place((i) => ({ shape: 'ellipse', x: W / 2 + Math.cos((i / N) * Math.PI * 2) * (i % 2 ? 780 : 480) - 30, y: 600 + Math.sin((i / N) * Math.PI * 2) * (i % 2 ? 390 : 240) - 30, w: 60, h: 60, rot: 0 })), { transition: tr('morph', 1800) }));
  }

  // ---------- Every letter moving ----------
  {
    const A = 'Every single letter on this slide is its own moving object. When the next slide arrives, each one finds its new place, changes size and changes colour, all at the same time.';
    const B = 'Each one finds its new place at the same time, changes colour and changes size. When the next slide arrives, every single letter is its own moving object, all on this slide.';
    const p = (t: string, x: number, y: number, w: number, size: number, color: string) =>
      makeText(t, { id: 'para', name: 'Paragraph', x, y, w, h: 700 }, { fontSize: size, fontWeight: 600, lineHeight: 1.35, color });
    S.push(slide([heading('Morph: letter by letter'), p(A, 110, 250, 1700, 72, '#ffffff')], { transition: tr('push', 800, { direction: 'right' }) }));
    S.push(slide([heading('Morph: letter by letter'), p(B, 420, 270, 1390, 60, '#fbbf24')], { transition: tr('morph', 2600, { morphMode: 'characters' }) }));
  }

  // ---------- Builds on top of each other, with sound ----------
  {
    const fx = ['flyIn', 'zoom', 'growTurn', 'bounce', 'drop', 'spinIn', 'blur', 'flipIn', 'unfold', 'focusIn', 'glitchIn', 'lightSpeedIn', 'rollIn', 'backIn', 'elastic', 'flickerIn', 'diamond', 'stretch', 'wheel', 'pop', 'split', 'wipe', 'floatIn', 'rise'];
    const em = ['tada', 'wobble', 'flip3d', 'rubberBand', 'heartbeat', 'hueShift', 'glow', 'glitch'];
    const out = ['flyOut', 'hinge', 'rollOut', 'backOut', 'flipOut', 'spinOut', 'lightSpeedOut', 'shrinkTurn'];
    const tiles = fx.map((e, i) => makeShape('roundRect', {
      name: 'Tile ' + e, x: 110 + (i % 6) * 290, y: 240 + Math.floor(i / 6) * 195, w: 250, h: 160, adj: 0.16, fill: grad(PALETTE[i % 8], PALETTE[(i + 2) % 8]),
      shadow: { x: 0, y: 10, blur: 24, color: 'rgba(0,0,0,0.35)' }, text: textBody(String(i + 1), { fontSize: 64, fontWeight: 800, align: 'center', color: '#ffffff' }, { vAlign: 'middle', autofit: 'none' }),
    }));
    const wave = (kind: Animation['kind'], list: string[], gap: number, duration: number, first: Animation['trigger'], sound: Sound | null) =>
      tiles.map((t, i) => anim(t.id, kind, list[i % list.length], { trigger: i ? 'with' : first, delay: i * gap, duration, direction: (['left', 'up', 'right', 'down'] as const)[i % 4], sound: i ? null : sound }));
    S.push(slide([heading('Builds: 24 at once, with sound'), ...tiles], {
      transition: tr('cube', 1000, { direction: 'right' }),
      notes: 'Three waves: in (by itself), emphasis (click), out (click). Each starts with a sound: check that it comes from the room’s speakers.',
      animations: [
        ...wave('entrance', fx, 50, 1000, 'after', snd(media.chime)),
        ...wave('emphasis', em, 30, 1200, 'click', snd(media.whoosh)),
        ...wave('exit', out, 30, 1000, 'click', snd(media.chime)),
      ],
    }));
  }

  // ---------- Endless loops under frosted glass ----------
  {
    const fx = ['spin', 'float', 'swing', 'pulse', 'hueShift', 'wobble', 'breathe', 'swimInPlace', 'waddle', 'flip3d'];
    const bits = Array.from({ length: 40 }, (_, i) => makeShape(KINDS[i % KINDS.length], {
      name: 'Loop ' + i, x: 90 + (i % 10) * 178, y: 220 + Math.floor(i / 10) * 205, w: 130, h: 130, fill: grad(PALETTE[i % 8], PALETTE[(i + 4) % 8]), text: null,
    }));
    const card = lens('roundRect', 460, 380, 1000, 400, FROST, {
      adj: 0.12, text: textBody('Forty objects that never stop, seen through frosted glass', { fontSize: 60, fontWeight: 700, align: 'center', color: '#ffffff' }, { vAlign: 'middle', autofit: 'none', padding: [30, 60, 30, 60] }),
    });
    S.push(slide([heading('Loops: 40 under frosted glass'), ...bits, card], {
      transition: tr('whirl', 1100), notes: 'Leave this one running for half a minute and listen for the fan.',
      animations: bits.map((b, i) => anim(b.id, 'emphasis', fx[i % fx.length], { trigger: 'with', duration: 1600 + (i % 7) * 250, loop: true })),
    }));
  }

  // ---------- Data ----------
  {
    const c = makeChart('column', { id: 'tchart', x: 110, y: 230, w: 1000, h: 740, categories: ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug'], series: [{ name: 'A', values: [12, 19, 15, 24, 18, 27, 22, 30] }, { name: 'B', values: [16, 22, 27, 31, 25, 20, 33, 28] }, { name: 'C', values: [8, 11, 18, 14, 22, 26, 17, 24] }] });
    const t = makeTable(8, 4, { id: 'ttable', x: 1170, y: 250, w: 640, h: 690 });
    t.cells = Array.from({ length: 8 }, (_, r) => ['', 'A', 'B', 'C'].map((h, k) => ({ html: `<p>${r ? (k ? c.series[k - 1].values[r - 1] : c.categories[r - 1]) : h || 'Month'}</p>` })));
    S.push(slide([heading('Charts and tables'), c, t], { transition: tr('flip', 1000, { direction: 'right' }), animations: [anim(c.id, 'entrance', 'wipe', { trigger: 'after', duration: 1000, direction: 'left' }), anim(t.id, 'entrance', 'unfold', { trigger: 'with', duration: 1000 })] }));
    S.push(slide([heading('Charts and tables'), { ...c, x: 810, series: c.series.map((s, i) => ({ ...s, values: [...s.values].reverse().map((v) => v * (1.2 + i * 0.3)) })) }, { ...t, x: 110 }], { transition: tr('morph', 2000) }));
  }

  // ---------- Video with things moving over it ----------
  if (media.clip) {
    const v = makeMedia('video', { name: 'Test Clip', assetId: media.clip, x: 110, y: 230, w: 1280, h: 720, autoplay: true, loop: true, muted: true, controls: false, radius: 30 });
    const type = makeText('The clip should run evenly while this text types itself out and the shapes keep turning.', { name: 'Typed Text', x: 1440, y: 240, w: 400, h: 460 }, { fontSize: 40, lineHeight: 1.35 });
    const spin = [0, 1, 2].map((i) => makeShape(KINDS[i * 2], { name: 'Spinner', x: 1000 + i * 250, y: 760, w: 210, h: 210, opacity: 0.9, fill: grad(PALETTE[i], PALETTE[i + 4]), text: null }));
    S.push(slide([heading('Video with motion on top'), v, type, ...spin], {
      transition: tr('iris', 1000), notes: 'The counter in the clip makes a stutter easy to see.',
      animations: [anim(type.id, 'entrance', 'typewriter', { trigger: 'after', typeSpeed: 24, typeCursor: true }), ...spin.map((s, i) => anim(s.id, 'emphasis', 'spin', { trigger: 'with', duration: 2400 + i * 500, loop: true, amount: 360 }))],
    }));
  }

  // ---------- Full-screen transitions back to back ----------
  {
    const list: [Transition['type'], string][] = [['cube', 'Cube'], ['swap', 'Swap'], ['zoomThrough', 'Zoom Through'], ['whirl', 'Whirl'], ['glitch', 'Glitch'], ['blinds', 'Blinds']];
    list.forEach(([type, name], i) => S.push(slide([
      photo({ id: 'tp' + i }), makeShape('rect', { name: 'Shade', x: 0, y: 0, w: W, h: H, opacity: 0.45, fill: grad(PALETTE[i], PALETTE[(i + 3) % 8]), text: null }),
      heading('Transitions: six in a row'),
      makeText(name, { name: 'Transition Name', x: 0, y: 410, w: W, h: 260 }, { ...H1, fontSize: 200, fontWeight: 800, align: 'center', color: '#ffffff' }),
      ...Array.from({ length: 8 }, (_, k) => makeShape(KINDS[(k + i) % KINDS.length], { x: 150 + k * 210, y: 780, w: 140, h: 140, fill: { type: 'solid', color: PALETTE[(k + i) % 8] }, text: null })),
    ], { transition: tr(type, 1100, { direction: 'right' }), passThrough: i < list.length - 1, notes: i ? '' : 'Plays by itself through six transitions.' })));
  }

  // ---------- Report ----------
  S.push(chart('report', 'Smooth: nobody will notice anything. Watchable: fine, but simplify that kind of slide if you can. Choppy: avoid it on this computer. To repeat the test, end the show and play it again from the start.'));

  d.slides = S;
  return stableIds(d);
}

/** The same ids every time the deck is built, so the presenter view and the audience window (which
 *  each build their own copy) mean the same objects. */
function stableIds(d: Deck): Deck {
  const map = new Map<string, string>();
  const add = (o: { id: string }, p: string) => { if (/^[A-Za-z0-9]{10}$/.test(o.id) && !map.has(o.id)) map.set(o.id, `${p}-${map.size}`); };
  for (const s of d.slides) { add(s, 's'); s.elements.forEach((e) => add(e, 'e')); s.animations.forEach((a) => add(a, 'a')); }
  const slides = JSON.parse(JSON.stringify(d.slides).replace(/"([A-Za-z0-9]{10})"/g, (m, id: string) => (map.has(id) ? `"${map.get(id)}"` : m))) as Slide[];
  return { ...d, id: 'screen-test', slides };
}

/** A short mono 16-bit WAV from a function of time (s) giving -1..1. */
function wav(seconds: number, f: (t: number) => number): Blob {
  const rate = 22050, n = Math.round(seconds * rate), v = new DataView(new ArrayBuffer(44 + n * 2));
  const str = (o: number, s: string) => { for (let i = 0; i < s.length; i++) v.setUint8(o + i, s.charCodeAt(i)); };
  str(0, 'RIFF'); v.setUint32(4, 36 + n * 2, true); str(8, 'WAVEfmt '); v.setUint32(16, 16, true); v.setUint16(20, 1, true); v.setUint16(22, 1, true);
  v.setUint32(24, rate, true); v.setUint32(28, rate * 2, true); v.setUint16(32, 2, true); v.setUint16(34, 16, true); str(36, 'data'); v.setUint32(40, n * 2, true);
  for (let i = 0; i < n; i++) v.setInt16(44 + i * 2, Math.max(-1, Math.min(1, f(i / rate))) * 32000, true);
  return new Blob([v.buffer], { type: 'audio/wav' });
}

async function build(): Promise<Deck> {
  const tone = (t: number, hz: number, at: number) => (t < at ? 0 : Math.sin(2 * Math.PI * hz * t) * Math.exp(-(t - at) * 5) * Math.min(1, (t - at) * 200));
  const chime = wav(1.4, (t) => 0.3 * (tone(t, 659, 0) + tone(t, 880, 0.14) + tone(t, 1319, 0.28)));
  let low = 0;
  const whoosh = wav(1, (t) => { const k = Math.sin(Math.PI * t); low += (Math.random() * 2 - 1 - low) * (0.04 + 0.3 * k); return low * k * k * 1.2; });
  const photo = await makePhoto().catch(() => null);
  const media: TestMedia = { chime: 'test-chime', whoosh: 'test-whoosh', clip: 'test-clip', photo: photo ? 'test-photo' : undefined };
  const d = screenTestDeck(media);
  // Files live in memory (no browser storage), so this also works in a private window or on a locked-down PC.
  const add = (id: string, b: Blob, name: string, p = {}) => { d.assets[id] = { id, mime: b.type, name, size: b.size, url: URL.createObjectURL(b), ...p }; };
  add('test-chime', chime, 'Chime.wav');
  add('test-whoosh', whoosh, 'Whoosh.wav');
  if (photo) add('test-photo', photo, 'Sunset', { width: 1920, height: 1080 });
  d.assets['test-clip'] = { id: 'test-clip', mime: 'video/webm', name: 'Test pattern.webm', size: 1492446, width: 1280, height: 720, url: new URL(clipUrl, location.href).href };
  return d;
}

let made: Promise<Deck> | null = null;
/** The deck with its picture, sounds and clip. */
export function createScreenTest(): Promise<Deck> {
  made ??= build().catch((e) => { made = null; throw e; });
  return made;
}
