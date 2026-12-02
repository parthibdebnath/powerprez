// Liquid glass performance on the production build, CPU-throttled, GPU off (school-PC check).
// Compares the same slide with the lens as glass vs. as a plain shape:
//   editor: drag the lens, drag another object, type in a text box, switch slides
//   slideshow: fade in, a build under the lens, the lens sweeping, a Morph under the lens
// Usage: npm run build && npx vite preview --port 4173 &  node scripts/glass-perf.mjs [throttle] [baseURL]
import puppeteer from 'puppeteer-core';
const throttle = Number(process.argv[2] || 6);
const base = process.argv[3] || 'http://localhost:4173/';
const browser = await puppeteer.launch({ executablePath: '/usr/bin/google-chrome', headless: 'new', args: ['--no-sandbox', '--disable-gpu'] });
const page = await browser.newPage();
await page.setViewport({ width: 1366, height: 768 });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const errs = [];
page.on('pageerror', (e) => errs.push(e.message));
const cdp = await page.createCDPSession();
const thr = (on) => cdp.send('Emulation.setCPUThrottlingRate', { rate: on ? throttle : 1 });
const frames = (ms) => page.evaluate((ms) => new Promise((res) => { const ft = []; let last = performance.now(); const t0 = last; const f = (t) => { ft.push(t - last); last = t; if (t - t0 < ms) requestAnimationFrame(f); else res(ft); }; requestAnimationFrame(f); }), ms);
const fmt = (ft) => { const s = [...ft].sort((a, b) => a - b); const fps = 1000 / (ft.reduce((a, b) => a + b, 0) / ft.length); return `${fps.toFixed(0).padStart(3)} fps  med ${s[s.length >> 1].toFixed(0).padStart(3)}ms  p95 ${s[Math.floor(s.length * 0.95)].toFixed(0).padStart(3)}ms`; };

await page.goto(base, { waitUntil: 'networkidle0' });
await page.click('.doc-card.tour:not(.interactive)'); // showcase deck: a photo, many slides (navigator thumbnails)
await page.waitForSelector('.canvas-slide');
await sleep(800);
const docUrl = new URL(page.url());
await page.goto(`${docUrl.origin}${docUrl.pathname}?qa`, { waitUntil: 'networkidle0' });
await page.waitForFunction(() => !!window.__pp, { timeout: 15000 });
await sleep(1000);

const ids = await page.evaluate(() => {
  const { E } = window.__pp;
  const st = E.useEditor.getState();
  const img = st.deck.slides.flatMap((s) => s.elements).find((e) => e.type === 'image');
  const rid = () => Math.random().toString(36).slice(2, 12);
  const sid = rid();
  const lens = { id: 'perf-lens', type: 'shape', name: 'Lens', shape: 'ellipse', adj: 0, x: 620, y: 260, w: 420, h: 420, rot: 0, opacity: 1, fill: { type: 'none' }, stroke: null, text: null,
    glass: { magnify: 2, refraction: 0.4, frost: 0, tint: '#ffffff', tintAmount: 0.04, rim: 0.75, depth: 0.35 }, shadow: { x: 0, y: 14, blur: 36, color: 'rgba(0,0,0,0.35)' } };
  E.update((d) => {
    const s = JSON.parse(JSON.stringify(d.slides[0]));
    s.id = sid; s.animations = []; s.transition = { ...s.transition, type: 'fade', duration: 1000 };
    const t = JSON.parse(JSON.stringify(s.elements.find((e) => e.type === 'text')));
    t.id = 'perf-text'; t.x = 980; t.y = 200; t.w = 820; t.h = 500; t.text.html = '<p>The cell membrane controls what enters and leaves the cell.</p>'; t.text.style.fontSize = 64;
    const box = { id: 'perf-box', type: 'shape', name: 'Box', shape: 'roundRect', adj: 0.2, x: 1200, y: 760, w: 300, h: 200, rot: 0, opacity: 1, fill: { type: 'solid', color: '@accent2' }, stroke: null, text: null };
    const els = [t, box];
    if (img) { const im = JSON.parse(JSON.stringify(img)); im.id = 'perf-img'; im.x = 100; im.y = 140; im.w = 800; im.h = 800; im.rot = 0; els.unshift(im); }
    s.elements = [...els, lens];
    s.animations = [{ id: rid(), elementId: 'perf-box', kind: 'entrance', effect: 'flyIn', trigger: 'click', delay: 0, duration: 1500, direction: 'left' },
      { id: rid(), elementId: 'perf-lens', kind: 'motion', effect: 'path', trigger: 'click', delay: 0, duration: 2500, direction: 'left', path: [{ x: 700, y: 200 }], easing: 'linear' }];
    // morph target: everything shifts, lens grows
    const s2 = JSON.parse(JSON.stringify(s)); s2.id = sid + 'm'; s2.animations = [];
    s2.transition = { ...s2.transition, type: 'morph', duration: 2500, morphMode: 'objects' };
    for (const e of s2.elements) { if (e.id === 'perf-lens') { e.x = 900; e.y = 200; e.w = 560; e.h = 560; } else { e.x += 160; e.y += 60; } }
    d.slides.splice(1, 0, s, s2);
  }, { history: false });
  E.useEditor.setState({ slideId: sid, selection: [] });
  return { sid };
});
await sleep(1500);
if (process.env.SHOT) { await page.screenshot({ path: process.env.SHOT }); console.log(await page.evaluate(() => ({ slide: window.__pp.E.useEditor.getState().slideId, n: document.querySelectorAll('.canvas-stage [data-el]').length, url: location.href }))); }

const center = (id) => page.evaluate((id) => { const n = document.querySelector(`.canvas-stage [data-el="${id}"]`); if (!n) throw new Error('missing ' + id + ' on ' + window.__pp.E.useEditor.getState().slideId + ' / ' + [...document.querySelectorAll('.canvas-stage [data-el]')].map((x) => x.dataset.el).join(',')); const r = n.getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 }; }, id);
const drag = async (id) => {
  await page.mouse.click(700, 740); await sleep(150);
  const c = await center(id).catch(async (e) => { await page.screenshot({ path: '/tmp/claude-1000/-home-computelab-Documents-powerprez/9ad22f8e-f629-458e-8207-b2a7559a4e91/scratchpad/perf-fail.png' }); console.log('player?', !!(await page.$('.player')), 'stage?', !!(await page.$('.canvas-stage'))); throw e; });
  await thr(true);
  await page.mouse.move(c.x, c.y);
  await page.mouse.down();
  const fp = frames(2600);
  for (let i = 0; i < 50; i++) { await page.mouse.move(c.x + i * 4, c.y + Math.sin(i / 6) * 30); await sleep(40); }
  await page.mouse.up();
  const ft = await fp;
  await thr(false);
  await page.evaluate(() => window.__pp.E.undo());
  await sleep(300);
  return ft;
};
const typing = async () => {
  await page.mouse.click(700, 740); await sleep(150);
  const c = await center('perf-text');
  await page.mouse.click(c.x, c.y); await page.mouse.click(c.x, c.y, { clickCount: 2 }); await sleep(300);
  await page.keyboard.press('End');
  await thr(true);
  const fp = frames(2600);
  for (let i = 0; i < 24; i++) { await page.keyboard.type('a'); await sleep(90); }
  const ft = await fp;
  await thr(false);
  await page.keyboard.press('Escape'); await sleep(100); await page.keyboard.press('Escape');
  await page.evaluate(() => window.__pp.E.update((d) => { for (const sl of d.slides) for (const e of sl.elements) if (e.id === 'perf-text') e.text.html = '<p>The cell membrane controls what enters and leaves the cell.</p>'; }, { history: false }));
  await sleep(300);
  return ft;
};
const switching = async () => {
  await thr(true);
  const t0 = Date.now();
  const fp = frames(3000);
  for (let i = 0; i < 6; i++) { await page.keyboard.press(i % 2 ? 'ArrowUp' : 'ArrowDown'); await sleep(300); }
  const ft = await fp;
  await thr(false);
  void t0;
  await page.evaluate((sid) => window.__pp.E.useEditor.setState({ slideId: sid, selection: [] }), ids.sid);
  await sleep(500);
  return ft;
};
const show = async () => {
  const res = {};
  await page.evaluate((sid) => { const { E } = window.__pp; const d = E.useEditor.getState().deck; E.useEditor.setState({ slideId: d.slides[0].id }); void sid; }, ids.sid);
  await sleep(300);
  await page.keyboard.down('Control'); await page.keyboard.press('Enter'); await page.keyboard.up('Control');
  await sleep(2000);
  const step = async (label, act, ms) => { await thr(true); const fp = frames(ms); await act(); res[label] = await fp; await thr(false); await sleep(600); };
  await step('fade into lens slide', () => page.keyboard.press('ArrowRight'), 1400);
  await step('build under lens', () => page.mouse.click(1300, 740), 1800);
  await step('lens sweeping', () => page.mouse.click(1300, 740), 2800);
  await step('morph under lens', () => page.keyboard.press('ArrowRight'), 2900);
  for (let i = 0; i < 4 && await page.$('.player'); i++) { await page.keyboard.press('Escape'); await sleep(700); }
  await page.evaluate((sid) => window.__pp.E.useEditor.setState({ slideId: sid, selection: [] }), ids.sid);
  await sleep(500);
  return res;
};
const setGlass = (on) => page.evaluate((on) => window.__pp.E.update((d) => { for (const s of d.slides) for (const e of s.elements) if (e.id === 'perf-lens') e.glass = on ? { magnify: 2, refraction: 0.4, frost: 0, tint: '#ffffff', tintAmount: 0.04, rim: 0.75, depth: 0.35 } : null; }, { history: false }), on);

const sidNow = () => page.evaluate(() => window.__pp.E.useEditor.getState().slideId);
if (process.env.DEBUG) {
  console.log('before', await sidNow());
  await setGlass(false); await sleep(500); console.log('after setGlass', await sidNow());
  await page.mouse.click(700, 740); await sleep(300); console.log('after click', await sidNow());
  process.exit(0);
}
// TRACE=<case>: Chrome trace of one case, glass vs. plain; prints where the main thread's time goes.
if (process.env.TRACE) {
  const fs = await import('node:fs');
  const summary = {};
  for (const mode of ['plain', 'glass']) {
    await setGlass(mode === 'glass'); await sleep(800);
    const file = `/tmp/claude-1000/-home-computelab-Documents-powerprez/9ad22f8e-f629-458e-8207-b2a7559a4e91/scratchpad/trace-${mode}.json`;
    await page.tracing.start({ path: file, categories: ['devtools.timeline', 'disabled-by-default-devtools.timeline', 'blink', 'cc', 'v8.execute'] });
    if (process.env.TRACE === 'drag-other') await drag('perf-box');
    else if (process.env.TRACE === 'drag-lens') await drag('perf-lens');
    else if (process.env.TRACE === 'morph') { const r = await show(); void r; }
    await page.tracing.stop();
    const ev = JSON.parse(fs.readFileSync(file, 'utf8')).traceEvents;
    const main = ev.find((e) => e.name === 'thread_name' && e.args?.name === 'CrRendererMain');
    const tid = main?.tid;
    const by = {};
    for (const e of ev) if (e.tid === tid && e.ph === 'X' && e.dur && ['Paint', 'PaintImage', 'Layout', 'UpdateLayoutTree', 'RecalculateStyles', 'PrePaint', 'Layerize', 'UpdateLayer', 'CompositeLayers', 'FunctionCall', 'EventDispatch', 'HitTest', 'RasterTask', 'Commit', 'ProxyMain::BeginMainFrame::commit', 'ScheduleStyleRecalculation', 'TimerFire', 'FireAnimationFrame'].includes(e.name)) by[e.name] = (by[e.name] || 0) + e.dur / 1000;
    // raster can run on other threads in software mode
    for (const e of ev) if (e.ph === 'X' && e.dur && (e.name === 'RasterTask' || e.name === 'TileManager::RunRasterTask' || e.name === 'RasterBufferProvider::PlaybackToMemory')) by['raster(all threads):' + e.name] = (by['raster(all threads):' + e.name] || 0) + e.dur / 1000;
    // time per thread (top-level slices only) and the biggest event names on non-main threads
    const names = {}; for (const e of ev) if (e.name === 'thread_name') names[e.pid + ':' + e.tid] = e.args?.name;
    const perThread = {};
    const stack = {};
    for (const e of ev.filter((x) => x.ph === 'X' && x.dur).sort((a, b) => a.ts - b.ts)) {
      const k = e.pid + ':' + e.tid; const end = stack[k] || 0;
      if (e.ts >= end) { perThread[names[k] || k] = (perThread[names[k] || k] || 0) + e.dur / 1000; stack[k] = e.ts + e.dur; }
      if (e.tid !== tid && e.dur > 0) by['  ' + (names[k] || '?') + ' > ' + e.name] = (by['  ' + (names[k] || '?') + ' > ' + e.name] || 0) + e.dur / 1000;
    }
    for (const [t, v] of Object.entries(perThread)) by['THREAD ' + t] = v;
    summary[mode] = by;
  }
  const keys = [...new Set(Object.keys(summary.plain).concat(Object.keys(summary.glass)))].sort((a, b) => (summary.glass[b] || 0) - (summary.glass[a] || 0));
  for (const k of keys) console.log(k.padEnd(56), String(Math.round(summary.plain[k] || 0)).padStart(7), String(Math.round(summary.glass[k] || 0)).padStart(7));
  await browser.close();
  process.exit(0);
}
const results = {};
for (const mode of ['plain shape', 'glass']) {
  await setGlass(mode === 'glass');
  await sleep(800);
  const r = {};
  const ONLY = process.env.ONLY;
  const reps = Number(process.env.REPS || 1);
  const rep = async (fn) => { const all = []; for (let i = 0; i < reps; i++) all.push(...await fn()); return all; };
  if (!ONLY || ONLY === 'drag-lens') r['drag the lens'] = await rep(() => drag('perf-lens'));
  if (!ONLY || ONLY === 'drag-other') r['drag another object'] = await rep(() => drag('perf-box'));
  if (!ONLY) r['type in text'] = await typing();
  if (!ONLY) r['switch slides'] = await switching();
  if (!ONLY || ONLY === 'show') Object.assign(r, await show());
  results[mode] = r;
}
console.log(`CPU ${throttle}x, GPU off, production build\n${''.padEnd(22)}${'plain shape'.padEnd(36)}glass`);
for (const k of Object.keys(results.glass)) console.log(`${k.padEnd(22)}${fmt(results['plain shape'][k]).padEnd(36)}${fmt(results.glass[k])}`);
if (errs.length) console.log(errs.join('\n'));
await browser.close();
