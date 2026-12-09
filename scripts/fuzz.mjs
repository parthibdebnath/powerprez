// Randomized editor fuzz: thousands of operations against the live app, checking invariants.
// Usage: node scripts/fuzz.mjs [ops=2000] [seed=1]
import puppeteer from 'puppeteer-core';
const OPS = Number(process.argv[2] || 2000), SEED = Number(process.argv[3] || 1);
const browser = await puppeteer.launch({ executablePath: '/usr/bin/google-chrome', headless: 'new', args: ['--no-sandbox', '--disable-gpu'] });
const page = await browser.newPage();
await page.setViewport({ width: 1400, height: 880 });
const errors = [];
page.on('pageerror', (e) => errors.push('[pageerror] ' + e.message + '\n' + (e.stack || '').split('\n').slice(0, 6).join('\n')));
page.on('console', (m) => { if (m.type() === 'error') errors.push('[console] ' + m.text()); });
await page.goto('http://localhost:5173/', { waitUntil: 'networkidle0' });
await page.click('.doc-card.tour');
await page.waitForSelector('.canvas-slide');
await page.waitForFunction(() => !!window.__pp);
const res = await page.evaluate(async (OPS, SEED) => {
  const { C, E } = window.__pp;
  const S = () => E.useEditor.getState();
  let seed = SEED;
  const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  const pick = (a) => a[Math.floor(rnd() * a.length)];
  const slide = () => S().deck.slides.find((s) => s.id === S().slideId);
  const shapes = ['rect', 'roundRect', 'ellipse', 'star5', 'arrowRight', 'heart', 'cloud', 'donut', 'frame', 'callout'];
  const log = [];
  const ops = {
    insertShape: () => C.insertShape(pick(shapes)),
    insertText: () => { C.insertTextBox(); E.useEditor.setState({ editingId: null }); },
    insertTable: () => C.insertTable(1 + Math.floor(rnd() * 5), 1 + Math.floor(rnd() * 5)),
    insertChart: () => C.insertChart(pick(['column', 'bar', 'line', 'pie', 'doughnut', 'area', 'scatter', 'stackedColumn'])),
    insertLine: () => C.insertLine(pick(['line', 'arrow', 'double', 'curve'])),
    selectRandom: () => { const els = slide().elements; E.select(els.filter(() => rnd() < 0.3).map((e) => e.id)); },
    selectAll: () => C.selectAll(),
    del: () => C.deleteSelection(),
    dup: () => C.duplicateSelection(),
    group: () => C.group(),
    ungroup: () => C.ungroup(),
    align: () => C.align(pick(['left', 'hcenter', 'right', 'top', 'vcenter', 'bottom'])),
    distribute: () => C.distribute(pick(['h', 'v'])),
    arrange: () => C.arrange(pick(['front', 'back', 'forward', 'backward'])),
    flip: () => C.flip(pick(['h', 'v'])),
    rotate: () => C.rotateBy(pick([90, -90, 15])),
    nudge: () => C.nudge(rnd() * 40 - 20, rnd() * 40 - 20),
    lock: () => C.setLocked(rnd() < 0.5),
    copyPaste: () => { C.copySelectionTo(null); C.pasteFromMenu(); },
    addSlide: () => C.addSlide(pick(['title', 'titleBullets', 'blank', 'twoColumn', 'quote', 'agenda'])),
    dupSlide: () => C.duplicateSlides(),
    delSlide: () => C.deleteSlides(),
    moveSlide: () => C.moveSlides([S().slideId], Math.floor(rnd() * S().deck.slides.length)),
    goSlide: () => E.setSlide(pick(S().deck.slides).id),
    hideSlide: () => C.toggleSlideHidden(),
    layout: () => C.applyLayout(pick(['title', 'titleBullets', 'section', 'photoTitle', 'bigNumber'])),
    transition: () => C.setTransition({ type: pick(['morph', 'fade', 'push', 'cube', 'none', 'zoom']), morphMode: pick(['simple', 'objects', 'words', 'characters']) }),
    anim: () => C.addAnimation(pick(['entrance', 'exit', 'emphasis', 'motion']), pick(['fade', 'flyIn', 'zoom', 'spin', 'pulse', 'fadeOut', 'path'])),
    removeAnim: () => { const a = slide().animations; if (a.length) C.removeAnimation(pick(a).id); },
    moveAnim: () => { const a = slide().animations; if (a.length) C.moveAnimation(pick(a).id, Math.floor(rnd() * a.length)); },
    textStyle: () => C.setTextStyle({ fontSize: 10 + Math.floor(rnd() * 120), fontWeight: pick([400, 700]), align: pick(['left', 'center', 'right']) }),
    list: () => C.setList(pick(['none', 'ul', 'ol'])),
    theme: () => C.setTheme(pick(['white', 'black', 'gradient', 'editorial', 'ocean', 'poster'])),
    ratio: () => C.setSlideSize(pick(['16:9', '4:3'])),
    copyStyle: () => { C.copyStyle(); C.pasteStyle(); },
    matchSize: () => C.matchSize(pick(['w', 'h', 'both'])),
    undo: () => E.undo(),
    redo: () => E.redo(),
    undoBurst: () => { for (let i = 0; i < 10; i++) E.undo(); },
    redoBurst: () => { for (let i = 0; i < 10; i++) E.redo(); },
    gesture: () => { const ids = S().selection; E.beginGesture(); for (let i = 0; i < 5; i++) E.updateElements(ids, (e) => { e.x += 3; e.w = Math.max(4, e.w + 2); }); E.endGesture(); },
    edit: () => { const e = slide().elements.find((x) => x.type === 'text' || x.type === 'shape'); if (e) E.useEditor.setState({ selection: [e.id], editingId: e.id }); },
    stopEdit: () => E.useEditor.setState({ editingId: null, cropId: null }),
    crop: () => { const e = slide().elements.find((x) => x.type === 'image'); if (e) E.useEditor.setState({ selection: [e.id], cropId: e.id }); },
    tableCell: () => { const e = slide().elements.find((x) => x.type === 'table'); if (e) E.useEditor.setState({ selection: [e.id], editingId: `${e.id}:0:0` }); },
    inspector: () => E.useEditor.setState({ inspector: pick(['format', 'animate', 'document', null]) }),
    enterGroup: () => { const c = E.activeContainer(slide().elements); const g = c.filter((e) => e.type === 'group'); if (g.length) { const x = pick(g); E.enterGroup(x.id); E.select([pick(x.children).id]); } },
    exitGroup: () => E.exitGroup(),
    selectChild: () => { const c = E.activeContainer(slide().elements); if (c.length) E.select(c.filter(() => rnd() < 0.5).map((e) => e.id).slice(0, 3)); },
    worldGeom: () => { const ids = S().selection; if (ids.length) C.setWorldGeometry(ids, (b) => ({ x: b.x + rnd() * 40 - 20, y: b.y + rnd() * 40 - 20, w: Math.max(5, b.w * (0.8 + rnd() * 0.4)), h: Math.max(5, b.h * (0.8 + rnd() * 0.4)), rot: b.rot + rnd() * 30 })); },
    zoom: () => E.useEditor.setState({ zoom: pick(['fit', 0.5, 1, 2]) }),
  };
  const names = Object.keys(ops);
  const check = () => {
    const d = S().deck;
    if (!d.slides.length) throw new Error('no slides');
    if (!d.slides.some((s) => s.id === S().slideId)) throw new Error('current slide missing');
    const slideIds = new Set();
    for (const s of d.slides) {
      if (slideIds.has(s.id)) throw new Error('duplicate slide id');
      slideIds.add(s.id);
      const ids = new Set();
      const walk = (els) => { for (const e of els) { if (ids.has(e.id)) throw new Error('duplicate element id on slide'); ids.add(e.id); for (const k of ['x', 'y', 'w', 'h', 'rot', 'opacity']) if (!Number.isFinite(e[k])) throw new Error(`non-finite ${k} on ${e.type}`); if (e.type === 'group') walk(e.children); } };
      walk(s.elements);
      for (const a of s.animations) if (!ids.has(a.elementId)) throw new Error('dangling animation ' + a.effect);
    }
    const deepIds = new Set(); const walk2 = (els) => els.forEach((e) => { deepIds.add(e.id); if (e.type === 'group') walk2(e.children); }); walk2(slide().elements);
    for (const id of S().selection) if (!deepIds.has(id)) throw new Error('selection points to missing element');
    // group invariants: entered path is valid; every group is non-empty & tight-ish
    let els = slide().elements;
    for (const gid of S().groupPath) { const g = els.find((e) => e.id === gid); if (!g || g.type !== 'group') throw new Error('invalid groupPath'); els = g.children; }
    const checkG = (list) => list.forEach((e) => { if (e.type === 'group') { if (!e.children.length) throw new Error('empty group'); checkG(e.children); } });
    checkG(slide().elements);
    JSON.stringify(d);
  };
  const raf = () => new Promise((r) => requestAnimationFrame(() => r()));
  for (let i = 0; i < OPS; i++) {
    const n = pick(names);
    log.push(n);
    try { ops[n](); } catch (e) { return { ok: false, at: i, op: n, err: String(e && e.stack || e), tail: log.slice(-15) }; }
    if (i % 7 === 0) await raf(); // let React render & effects run
    try { check(); } catch (e) { return { ok: false, at: i, op: n, err: 'INVARIANT: ' + e.message, tail: log.slice(-15) }; }
  }
  await raf(); await raf();
  return { ok: true, slides: S().deck.slides.length, elements: S().deck.slides.reduce((a, s) => a + s.elements.length, 0), past: S().past.length };
}, OPS, SEED);
await new Promise((r) => setTimeout(r, 800));
const errBox = await page.$('.error-box');
console.log(JSON.stringify(res, null, 1));
console.log('error boundary visible:', !!errBox);
console.log(errors.slice(0, 10).join('\n'));
await browser.close();
