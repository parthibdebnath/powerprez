import type { Deck, Slide, SlideElement, Transition, Interaction } from './types';
import { makeDeck, makeShape, makeText, makeAnimation, DEFAULT_TRANSITION, textBody } from './defaults';
import { makeInteraction } from '../engine/interactions';
import { uid } from './util';

// ============================================================================
// "Interactive Tour": hover and click effects, a branching menu with zoom links,
// skipped branch slides that return on their own, and the newer builds and
// transitions. Also a regression deck for the browser checks in scripts/.
// ============================================================================

function slide(elements: SlideElement[], p: Partial<Slide> = {}): Slide {
  return { id: uid(), elements, background: null, transition: { ...DEFAULT_TRANSITION }, animations: [], notes: '', advanceAfter: null, ...p };
}
const tr = (type: Transition['type'], duration = 900, direction: Transition['direction'] = 'right'): Transition => ({ ...DEFAULT_TRANSITION, type, direction, duration });
const grad = (a: string, b: string, angle = 135) => ({ type: 'gradient' as const, kind: 'linear' as const, angle, stops: [{ offset: 0, color: a }, { offset: 1, color: b }] });
const H1 = { fontFamily: '@heading', fontWeight: 700, letterSpacing: -3 };
const ix = (trigger: Interaction['trigger'], effect: string, p: Partial<Interaction> = {}) => makeInteraction(trigger, effect, p);

function card(label: string, x: number, y: number, w: number, h: number, a: string, b: string, size = 56) {
  return makeShape('roundRect', {
    name: label, x, y, w, h, adj: 0.14, fill: grad(a, b),
    text: textBody(label, { fontSize: size, fontWeight: 700, align: 'center', color: '#ffffff' }, { vAlign: 'middle', autofit: 'none' }),
  });
}
function backButton(H: number) {
  return makeShape('roundRect', {
    name: 'Back Button', x: 70, y: H - 150, w: 230, h: 84, adj: 0.5, fill: { type: 'solid', color: 'rgba(255,255,255,0.14)' },
    text: textBody('← Back', { fontSize: 34, fontWeight: 600, color: '#ffffff', align: 'center' }, { vAlign: 'middle', autofit: 'none' }),
    link: { kind: 'back' }, interactions: [ix('hover', 'lift'), ix('hover', 'brighten', { amount: 1.6 })],
  });
}

export function interactiveDeck(): Deck {
  const d = makeDeck('black', 'Interactive Tour');
  const W = d.width, H = d.height;

  // ---------- 1. Title ----------
  const orb = makeShape('ellipse', { name: 'Orb', x: W / 2 - 170, y: 120, w: 340, h: 340, fill: grad('#64d2ff', '#bf5af2'), text: null });
  const title = makeText('Interactive', { name: 'Title', x: 0, y: 520, w: W, h: 170 }, { ...H1, fontSize: 150, align: 'center' });
  const sub = makeText('Hover things. Click things. Choose your own path.', { name: 'Subtitle', x: 0, y: 700, w: W, h: 70 }, { fontSize: 42, align: 'center', color: '@text2' });
  const start = makeShape('roundRect', {
    name: 'Start', x: W / 2 - 170, y: 830, w: 340, h: 100, adj: 0.5, fill: grad('#2997ff', '#5e5ce6'),
    text: textBody('Start  →', { fontSize: 40, fontWeight: 700, color: '#ffffff', align: 'center' }, { vAlign: 'middle', autofit: 'none' }),
    link: { kind: 'next' }, interactions: [ix('hover', 'lift', { amount: 10 }), ix('hover', 'halo', { color: '#64d2ff', amount: 40 }), ix('click', 'rubberBand', { duration: 500 })],
  });
  orb.interactions = [ix('hover', 'tilt3d'), ix('click', 'tada', { duration: 900 })];
  const s1 = slide([orb, title, sub, start], { notes: 'Hover the button and the orb, then click Start (or press →).' });
  s1.animations = [
    makeAnimation(title.id, 'entrance', 'lettersAssemble', { trigger: 'after', duration: 1600 }),
    makeAnimation(sub.id, 'entrance', 'focusIn', { trigger: 'after', duration: 700 }),
    makeAnimation(orb.id, 'emphasis', 'float', { trigger: 'with', duration: 3000, loop: true, amount: 22 }),
    makeAnimation(start.id, 'entrance', 'elastic', { trigger: 'after', duration: 800 }),
  ];

  // ---------- 2. Menu (branch point) ----------
  const menuTitle = makeText('Choose a path', { name: 'Menu Title', x: 140, y: 110, w: W - 280, h: 140 }, { ...H1, fontSize: 104 });
  const cw = 480, ch = 420, gap = 80, x0 = (W - (cw * 3 + gap * 2)) / 2, y0 = 340;
  const cards = [
    card('Hover Lab', x0, y0, cw, ch, '#ff375f', '#ff9f0a'),
    card('Click Lab', x0 + cw + gap, y0, cw, ch, '#30d158', '#64d2ff'),
    card('New Builds', x0 + 2 * (cw + gap), y0, cw, ch, '#5e5ce6', '#bf5af2'),
  ];
  const captions = ['Twelve hover effects to try', 'Toggles, reveals and one-shots', 'Kinetic type, glitch, 3D flips'].map((t, i) =>
    makeText(t, { name: 'Caption ' + (i + 1), x: cards[i].x - 20, y: y0 + ch + 30, w: cw + 40, h: 60 }, { fontSize: 32, align: 'center', color: '@text2' }));
  const hint = makeText('Each card zooms into its own branch. Back (or ←) zooms out again.', { name: 'Hint', x: 0, y: H - 130, w: W, h: 60 }, { fontSize: 30, align: 'center', color: '@text2' });
  const menu = slide([menuTitle, ...cards, ...captions, hint], { transition: tr('zoomThrough', 1000), notes: 'A menu slide. Hovering a card lifts it and reveals its caption; clicking zooms into a skipped slide.' });

  // ---------- 3. Branch: Hover Lab ----------
  const effects: [string, Partial<Interaction>][] = [
    ['lift', {}], ['grow', {}], ['shrink', {}], ['tilt', {}],
    ['turn3d', {}], ['halo', {}], ['move', { dx: 0, dy: -40 }], ['spotlight', {}],
    ['tilt3d', {}], ['magnetic', {}], ['brighten', {}], ['grayscale', {}],
  ];
  const tw = 360, th = 180, tg = 40, tx0 = (W - (tw * 4 + tg * 3)) / 2;
  const palette = [['#ff375f', '#ff9f0a'], ['#30d158', '#64d2ff'], ['#5e5ce6', '#bf5af2'], ['#ff9f0a', '#ffd60a']];
  const tiles = effects.map(([e, p], i) => {
    const t = card(({ lift: 'Lift', grow: 'Grow', shrink: 'Shrink', tilt: 'Tilt', turn3d: 'Turn 3D', halo: 'Glow', move: 'Move', spotlight: 'Spotlight', tilt3d: '3D Tilt', magnetic: 'Magnetic', brighten: 'Brighten', grayscale: 'B & W' } as Record<string, string>)[e],
      tx0 + (i % 4) * (tw + tg), 250 + Math.floor(i / 4) * (th + tg), tw, th, palette[i % 4][0], palette[i % 4][1], 40);
    t.interactions = [ix('hover', e, p)];
    return t;
  });
  const labTitle = makeText('Hover Lab', { name: 'Lab Title', x: 140, y: 90, w: 1200, h: 120 }, { ...H1, fontSize: 88 });
  const hoverLab = slide([labTitle, ...tiles, backButton(H)], { hidden: true, returnAfter: true, notes: 'Skipped slide: only reachable from the menu. Press → when done to return there.' });

  // ---------- 4. Branch: Click Lab ----------
  const clickTitle = makeText('Click Lab', { name: 'Lab Title', x: 140, y: 90, w: 1200, h: 120 }, { ...H1, fontSize: 88 });
  const answer = makeShape('roundRect', {
    name: 'Answer', x: 1040, y: 300, w: 740, h: 300, adj: 0.1, fill: { type: 'solid', color: 'rgba(255,255,255,0.1)' },
    text: textBody('Clicking the question toggles this answer. Click again to hide it.', { fontSize: 38, color: '#ffffff', lineHeight: 1.3 }, { vAlign: 'middle', padding: [24, 36, 24, 36] }),
  });
  const question = card('What does this do?', 140, 300, 820, 300, '#30d158', '#64d2ff', 52);
  question.interactions = [ix('click', 'reveal', { targetId: answer.id, duration: 360 }), ix('hover', 'lift', { amount: 8 })];
  const gear = makeShape('star8', { name: 'Gear', x: 160, y: 690, w: 220, h: 220, adj: 0.75, fill: grad('#ff9f0a', '#ff375f'), text: null, interactions: [ix('click', 'spin', { duration: 900, amount: 360 })] });
  const bell = makeShape('roundRect', { name: 'Shake Me', x: 460, y: 700, w: 360, h: 200, adj: 0.2, fill: grad('#5e5ce6', '#bf5af2'), text: textBody('Shake me', { fontSize: 44, fontWeight: 700, color: '#fff', align: 'center' }, { vAlign: 'middle', autofit: 'none' }), interactions: [ix('click', 'headShake', { duration: 800 })] });
  const mover = makeShape('ellipse', { name: 'Mover', x: 920, y: 720, w: 160, h: 160, fill: { type: 'solid', color: '#64d2ff' }, text: null });
  const moveBtn = makeShape('roundRect', { name: 'Move It', x: 1160, y: 730, w: 320, h: 140, adj: 0.5, fill: { type: 'solid', color: 'rgba(255,255,255,0.14)' }, text: textBody('Move the dot', { fontSize: 36, fontWeight: 600, color: '#fff', align: 'center' }, { vAlign: 'middle', autofit: 'none' }), interactions: [ix('click', 'move', { targetId: mover.id, dx: 560, dy: 0, duration: 700, easing: 'spring' })] });
  const clickLab = slide([clickTitle, question, answer, gear, bell, mover, moveBtn, backButton(H)], { hidden: true, returnAfter: true, notes: 'Click objects: none of these clicks advance the slide.' });

  // ---------- 5. Branch: New builds ----------
  const bTitle = makeText('New Builds', { name: 'Lab Title', x: 140, y: 90, w: 1600, h: 120 }, { ...H1, fontSize: 88 });
  const k1 = makeText('Letters rise', { name: 'Letters Rise', x: 140, y: 260, w: 800, h: 100 }, { fontSize: 72, fontWeight: 700, color: '@accent1' });
  const k2 = makeText('GLITCH', { name: 'Glitch', x: 140, y: 400, w: 800, h: 130 }, { fontSize: 110, fontWeight: 800, letterSpacing: 8 });
  const k3 = makeText('Neon flicker', { name: 'Neon', x: 140, y: 570, w: 800, h: 100 }, { fontSize: 72, fontWeight: 700, color: '#ff2d95' });
  const flip = card('Flip In (3D)', 1060, 260, 680, 220, '#ff375f', '#ff9f0a', 48);
  const swoop = card('Unfold (3D)', 1060, 520, 680, 220, '#30d158', '#64d2ff', 48);
  const builds = slide([bTitle, k1, k2, k3, flip, swoop, backButton(H)], { hidden: true, returnAfter: true, notes: 'Click (or press →) to play each build. At the end, → returns to the menu.' });
  builds.animations = [
    makeAnimation(k1.id, 'entrance', 'lettersRise', { trigger: 'click', duration: 1100 }),
    makeAnimation(k2.id, 'entrance', 'glitchIn', { trigger: 'click', duration: 900 }),
    makeAnimation(k3.id, 'entrance', 'flickerIn', { trigger: 'click', duration: 1400 }),
    makeAnimation(flip.id, 'entrance', 'flipIn', { trigger: 'click', duration: 900, direction: 'left' }),
    makeAnimation(swoop.id, 'entrance', 'unfold', { trigger: 'click', duration: 1000 }),
  ];

  // Menu cards link into the branches with zoom.
  const targets = [hoverLab, clickLab, builds];
  cards.forEach((c, i) => {
    c.link = { kind: 'slide', slideId: targets[i].id, zoom: true };
    c.interactions = [ix('hover', 'lift', { amount: 16 }), ix('hover', 'reveal', { targetId: captions[i].id, duration: 240 })];
  });

  // ---------- 6. End ----------
  const end = makeText('Make it yours', { name: 'End Title', x: 0, y: 400, w: W, h: 170 }, { ...H1, fontSize: 140, align: 'center' });
  const endSub = makeText('Select any object › Animate › Interactivity', { name: 'End Sub', x: 0, y: 600, w: W, h: 70 }, { fontSize: 40, align: 'center', color: '@text2' });
  const last = slide([end, endSub], { transition: tr('glitch', 900), notes: 'Branch slides are skipped, so the menu leads straight here.' });
  last.animations = [makeAnimation(end.id, 'entrance', 'lettersBlur', { trigger: 'after', duration: 1400 })];

  d.slides = [s1, menu, hoverLab, clickLab, builds, last];
  return d;
}
