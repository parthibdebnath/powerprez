// Presentation-day marathon on the production build (vite preview). Opens the torture deck
// (scripts/torture-deck.mjs) the way a user does (drop the file on Home), then presents it:
//   A  forward through every click at full speed: no errors, no hangs, no skipped or repeated
//      steps, hidden slides never shown; a settled screenshot of every finished slide
//   B  the same again: every settled frame must match A (deterministic rendering)
//   C  backward from the end: each slide shown complete, matching A
//   D  forward at 4x CPU throttle: frame times per slide, hangs
//   E  key mashing mid-transition, then recovery: frames still match A
//   F  disruptions mid-transition: another tab brought to front, window resized, network offline,
//      page hidden; the show must carry on (and not drop out of the slideshow)
//   G  other screens (sizes, pixel densities): the slide looks the same, scaled
//   H  memory and DOM size don't grow pass after pass; leaving the show leaves the deck unchanged
// Usage: node scripts/marathon.mjs <deck.pprez> <outdir> [baseURL=http://localhost:4173/] [phases=ABCDEFGH]
import puppeteer from 'puppeteer-core';
import fs from 'fs';
const [deckFile, out] = process.argv.slice(2);
const base = process.argv[4] || 'http://localhost:4173/';
const PHASES = process.argv[5] || 'ABCDEFGH';
if (!deckFile || !out) { console.log('usage: node scripts/marathon.mjs <deck.pprez> <outdir> [baseURL] [phases]'); process.exit(2); }
fs.mkdirSync(out, { recursive: true });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let fails = 0;
const failList = [];
const check = (ok, msg) => { console.log((ok ? 'ok   ' : 'FAIL ') + msg); if (!ok) { fails++; failList.push(msg); } return ok; };
const t00 = Date.now();
const log = (...a) => console.log(`[${((Date.now() - t00) / 1000).toFixed(0).padStart(4)}s]`, ...a);

// a window as big as the largest screen tested (the headless default is 800x600)
const browser = await puppeteer.launch({ executablePath: '/usr/bin/google-chrome', headless: 'new', args: ['--no-sandbox', '--disable-gpu', '--autoplay-policy=no-user-gesture-required', '--window-size=2560,1440'] });
const page = await browser.newPage();
await page.setViewport({ width: 1366, height: 768 });
const errors = [];
page.on('pageerror', (e) => errors.push('[pageerror] ' + e.message + ' ' + (e.stack || '').split('\n').slice(1, 3).join(' ')));
page.on('console', (m) => { if (m.type() === 'error' && !/favicon|ERR_INTERNET_DISCONNECTED|net::ERR/.test(m.text())) errors.push('[console] ' + m.text()); });
const cdp = await page.createCDPSession();
const throttle = (rate) => cdp.send('Emulation.setCPUThrottlingRate', { rate });

// ---- open the deck the way a user does: drop the file on Home ----
await page.goto(base, { waitUntil: 'networkidle0' });
const b64 = fs.readFileSync(deckFile).toString('base64');
await page.evaluate(async (b64) => {
  const bin = atob(b64); const u = new Uint8Array(bin.length); for (let i = 0; i < bin.length; i++) u[i] = bin.charCodeAt(i);
  const dt = new DataTransfer(); dt.items.add(new File([u], 'torture.pprez', { type: 'application/x-powerprez' }));
  const home = document.querySelector('.home');
  home.dispatchEvent(new DragEvent('dragover', { dataTransfer: dt, bubbles: true, cancelable: true }));
  home.dispatchEvent(new DragEvent('drop', { dataTransfer: dt, bubbles: true, cancelable: true }));
}, b64);
await page.waitForFunction(() => location.pathname.includes('/edit/'), { timeout: 20000 });
const editUrl = new URL(page.url()); editUrl.search = '?qa';
await page.goto(editUrl.href, { waitUntil: 'networkidle0' });
await page.waitForFunction(() => !!window.__pp, { timeout: 20000 });
await sleep(1000);
const info = await page.evaluate(() => {
  const d = window.__pp.E.useEditor.getState().deck;
  const gifs = new Set(Object.values(d.assets).filter((a) => a.mime === 'image/gif').map((a) => a.id));
  const walk = (els, f) => els.some((e) => f(e) || (e.children && walk(e.children, f)));
  return {
    json: JSON.stringify(d.slides),
    slides: d.slides.map((s) => ({
      id: s.id, hidden: !!s.hidden, pass: !!s.passThrough, auto: s.advanceAfter != null,
      // things that legitimately change from one look to the next
      live: walk(s.elements, (e) => e.type === 'media' || (e.type === 'image' && gifs.has(e.assetId))) || s.animations.some((a) => a.loop || a.effect === 'glitchIn' || a.effect === 'glitchOut'),
      title: (s.elements.find((e) => e.placeholder === 'title')?.text?.html || '').replace(/<[^>]+>/g, '').slice(0, 40),
    })),
  };
});
const S = info.slides;
log(`deck: ${S.length} slides, ${S.filter((s) => s.hidden).length} hidden, ${S.filter((s) => s.pass).length} in-between, ${S.filter((s) => s.live).length} with live content`);

const state = () => page.evaluate(() => window.__ppPlayer ? { ...window.__ppPlayer, anims: document.getAnimations().filter((a) => a.playState === 'running' && a.effect?.getComputedTiming().iterations !== Infinity && (a.effect?.getComputedTiming().endTime ?? 0) < 1e7).length, crash: /went wrong/i.test(document.body.innerText) } : null);
/** Wait until nothing is moving (finite animations done, no transition/build in progress). */
const settle = async (timeout = 15000) => {
  const t0 = Date.now(); let quiet = 0, s;
  while (Date.now() - t0 < timeout) {
    s = await state();
    if (s && s.crash) return { ...s, hang: false, ms: Date.now() - t0 };
    if (s && !s.busy && s.anims === 0) { if (++quiet >= 3) return { ...s, hang: false, ms: Date.now() - t0 }; } else quiet = 0;
    await sleep(40);
  }
  return { ...s, hang: true, ms: Date.now() - t0 };
};
const startShow = async () => {
  await page.evaluate(() => { const { E } = window.__pp; const s = E.useEditor.getState(); E.useEditor.setState({ slideId: s.deck.slides[0].id, selection: [] }); });
  await sleep(200);
  const t0s = Date.now();
  await page.keyboard.down('Control'); await page.keyboard.down('Shift'); await page.keyboard.press('Enter'); await page.keyboard.up('Shift'); await page.keyboard.up('Control');
  try { await page.waitForFunction(() => !!document.querySelector('.player-stage') && !!window.__ppPlayer, { timeout: 60000, polling: 100 }); } catch (e) { await page.screenshot({ path: out + '/start-fail.png' }); console.log(await page.evaluate(async () => ({ stage: !!document.querySelector('.player-stage'), pl: !!window.__ppPlayer, qa: sessionStorage.getItem('pp-qa'), raf: await Promise.race([new Promise((r) => requestAnimationFrame(() => r('raf ok'))), new Promise((r) => setTimeout(() => r('NO RAF'), 1000))]), url: location.href, body: document.body.innerText.slice(0, 300) }))); throw e; }
  const st = await settle(); if (!startShow.logged) { startShow.logged = 1; log(`show started in ${Date.now() - t0s} ms`); } return st;
};
const exitShow = async () => { await page.keyboard.press('Escape'); await sleep(400); if (await page.$('.player-stage')) { await page.keyboard.press('Escape'); await sleep(400); } };
const stageClip = () => page.evaluate(() => { const r = document.querySelector('.player-stage').getBoundingClientRect(); return { x: r.left, y: r.top, width: r.width, height: r.height }; });
// park the pointer in a corner first, or a hover effect under it would show in the picture
const shot = async () => { await page.mouse.move(1, 1); await sleep(350); return shot0(); };
// captureBeyondViewport: false, or Chrome's resize-to-capture path sometimes returns a black frame on
// large screens (2560 px wide) that never appears on the real display
const shot0 = async () => Buffer.from(await page.screenshot({ clip: await stageClip(), encoding: 'binary', captureBeyondViewport: false }));

// pixel comparison in a helper page (scales both images to the same size first)
// (its own browser: a second tab would put the slideshow in the background, where it stops drawing)
const cmpBrowser = await puppeteer.launch({ executablePath: '/usr/bin/google-chrome', headless: 'new', args: ['--no-sandbox', '--disable-gpu'] });
const cmpPage = await cmpBrowser.newPage();
await cmpPage.setContent('<canvas></canvas>');
const compare = (a, b) => cmpPage.evaluate(async (a, b) => {
  const load = async (s) => { const i = new Image(); i.src = 'data:image/png;base64,' + s; await i.decode(); return i; };
  const [ia, ib] = [await load(a), await load(b)];
  const w = 480, h = Math.round(480 * ia.height / ia.width);
  const px = (img) => { const c = document.createElement('canvas'); c.width = w; c.height = h; const g = c.getContext('2d'); g.imageSmoothingQuality = 'high'; g.drawImage(img, 0, 0, w, h); return g.getImageData(0, 0, w, h).data; };
  const da = px(ia), db = px(ib);
  let sum = 0, big = 0;
  for (let i = 0; i < da.length; i += 4) { const d = Math.max(Math.abs(da[i] - db[i]), Math.abs(da[i + 1] - db[i + 1]), Math.abs(da[i + 2] - db[i + 2])); sum += d; if (d > 48) big++; }
  return { mean: sum / (w * h), big: big / (w * h) };
}, a.toString('base64'), b.toString('base64'));
// strict: the same screen; default: after disruptions; scaled: another screen size, where fine
// patterns and small text resample differently (a missing or moved object is far above these)
const same = (c, strict, scaled) => strict ? c.mean < 0.6 && c.big < 0.002 : scaled ? c.mean < 6 && c.big < 0.035 : c.mean < 3 && c.big < 0.01;

const memory = async () => {
  await cdp.send('HeapProfiler.collectGarbage'); await sleep(300); await cdp.send('HeapProfiler.collectGarbage');
  const h = await cdp.send('Runtime.getHeapUsage');
  const d = await cdp.send('Memory.getDOMCounters');
  const media = await page.evaluate(() => ({ audio: document.querySelectorAll('audio').length, video: document.querySelectorAll('video').length, playing: window.__ppSounds ? window.__ppSounds.active.playing + window.__ppSounds.active.pending : 0 }));
  return { heapMB: +(h.usedSize / 1048576).toFixed(1), nodes: d.nodes, listeners: d.jsEventListeners, docs: d.documents, ...media };
};

/** Walk forward through the whole show, one click at a time. */
const forward = async (label, opts = {}) => {
  const seen = new Map(); // slide index -> screenshot of the finished slide
  const issues = [];
  let s = await startShow();
  let prev = { index: s.index, step: s.step, steps: s.steps };
  const visits = [s.index];
  let clicks = 0, hangs = 0, worstSettle = 0;
  const perSlide = new Map();
  while (!s.ended && clicks < 1500) {
    if (s.crash) { issues.push(`crash screen at slide ${s.index + 1}`); break; }
    if (s.step >= s.steps && opts.shots !== false && !seen.has(s.index)) {
      const png = await shot();
      seen.set(s.index, png);
    }
    if (opts.frames) await page.evaluate(() => { window.__fr = []; let l = performance.now(); window.__frOn = true; const f = (t) => { window.__fr.push(t - l); l = t; if (window.__frOn) requestAnimationFrame(f); }; requestAnimationFrame(f); });
    await page.keyboard.press('ArrowRight'); clicks++;
    s = await settle(opts.timeout || 15000);
    worstSettle = Math.max(worstSettle, s.ms);
    if (opts.frames) {
      const fr = await page.evaluate(() => { window.__frOn = false; return window.__fr.slice(2); });
      const k = s.index; const cur = perSlide.get(k) || []; perSlide.set(k, cur.concat(fr));
    }
    if (process.env.VERBOSE || s.hang) log(`  click ${clicks}: slide ${s.index + 1} step ${s.step}/${s.steps} settled in ${s.ms} ms${s.hang ? ` HANG busy=${s.busy} anims=${s.anims}` : ''}`);
    if (s.hang) { hangs++; issues.push(`hang after click ${clicks} (slide ${s.index + 1} step ${s.step}/${s.steps}, busy=${s.busy}, anims=${s.anims})`); }
    if (!s.ended) {
      if (S[s.index]?.hidden) issues.push(`hidden slide ${s.index + 1} shown`);
      // one click = one step, or the next slide (in-between and auto-advance slides may pass by on their own)
      const sameSlide = s.index === prev.index;
      if (sameSlide && s.step !== prev.step + 1) issues.push(`slide ${s.index + 1}: step ${prev.step} → ${s.step} after one click`);
      if (!sameSlide) {
        const between = [];
        for (let i = prev.index + 1; i < s.index; i++) if (!S[i].hidden) between.push(i);
        const ok = s.index > prev.index && between.every((i) => S[i].pass || S[i].auto) && (prev.step >= prev.steps || S[prev.index].auto);
        if (!ok) issues.push(`slide ${prev.index + 1} (step ${prev.step}/${prev.steps}) → slide ${s.index + 1} after one click`);
        visits.push(s.index);
      }
    }
    prev = { index: s.index, step: s.step, steps: s.steps };
    if (opts.onClick) await opts.onClick(clicks, s);
    if (opts.maxClicks && clicks >= opts.maxClicks) break;
  }
  const expected = S.map((x, i) => i).filter((i) => !S[i].hidden);
  const missed = expected.filter((i) => !visits.includes(i) && !S[i].pass && !S[i].auto);
  check(issues.length === 0, `${label}: ${clicks} clicks, ${visits.length} slides, worst settle ${worstSettle} ms${issues.length ? '\n      ' + issues.slice(0, 12).join('\n      ') : ''}`);
  check(missed.length === 0, `${label}: every visible slide reached${missed.length ? ' — missed ' + missed.map((i) => i + 1).join(', ') : ''}`);
  return { seen, perSlide, clicks };
};
const compareAll = async (label, ref, other, opts = {}) => {
  const bad = [];
  let n = 0;
  for (const [i, png] of other) {
    if (!ref.has(i) || S[i].live) continue;
    const c = await compare(ref.get(i), png); n++;
    if (!same(c, opts.strict, opts.scaled)) { bad.push(`${i + 1} "${S[i].title}" (mean ${c.mean.toFixed(2)}, ${(c.big * 100).toFixed(2)}% px)`); fs.writeFileSync(`${out}/${label}-${i + 1}-ref.png`, ref.get(i)); fs.writeFileSync(`${out}/${label}-${i + 1}-got.png`, png); }
  }
  check(bad.length === 0, `${label}: ${n} finished slides match${bad.length ? ' — differ: \n      ' + bad.join('\n      ') : ''}`);
};

const mem = [];
const errCount = () => errors.length;
const errCheck = (label, from) => check(errors.length === from, `${label}: no errors${errors.length > from ? '\n      ' + [...new Set(errors.slice(from))].slice(0, 8).join('\n      ') : ''}`);
let A;
if (PHASES.includes('A')) {
  log('A: forward, full speed');
  const e0 = errCount();
  mem.push({ when: 'before A', ...(await memory()) });
  A = await forward('A forward', { maxClicks: Number(process.env.MAX_CLICKS || 0) });
  for (const [i, png] of A.seen) fs.writeFileSync(`${out}/A-${String(i + 1).padStart(3, '0')}.png`, png);
  const end = await page.evaluate(() => !!document.querySelector('.player-end'));
  check(end, 'A: end-of-show screen after the last slide');
  mem.push({ when: 'end of A (in show)', ...(await memory()) });
  await exitShow();
  const after = await page.evaluate(() => JSON.stringify(window.__pp.E.useEditor.getState().deck.slides));
  check(after === info.json, 'A: presenting leaves the deck unchanged');
  errCheck('A', e0);
}
if (PHASES.includes('B') && A) {
  log('B: forward again');
  const e0 = errCount();
  const B = await forward('B forward again');
  await compareAll('B', A.seen, B.seen, { strict: true });
  mem.push({ when: 'end of B (in show)', ...(await memory()) });
  await exitShow();
  errCheck('B', e0);
}
if (PHASES.includes('C') && A) {
  log('C: backward from the end');
  const e0 = errCount();
  await startShow();
  await page.keyboard.press('End'); await settle();
  const seen = new Map(); let s = await settle(); let presses = 0; const issues = [];
  let last = s.index;
  while (presses < 600) {
    if (s.step >= s.steps && !seen.has(s.index)) seen.set(s.index, await shot());
    if (s.index === 0 && s.step === 0) break;
    await page.keyboard.press('ArrowLeft'); presses++;
    s = await settle();
    if (s.hang) issues.push(`hang going back at slide ${s.index + 1}`);
    if (S[s.index]?.hidden) issues.push(`hidden slide ${s.index + 1} shown going back`);
    if (s.index > last) issues.push(`went forward (${last + 1} → ${s.index + 1}) on ←`);
    last = s.index;
  }
  check(issues.length === 0 && s.index === 0, `C backward: ${presses} presses back to the start${issues.length ? '\n      ' + issues.slice(0, 10).join('\n      ') : ''}`);
  await compareAll('C', A.seen, seen);
  await exitShow();
  errCheck('C', e0);
}
if (PHASES.includes('D')) {
  log('D: forward at 4x CPU throttle (school PC)');
  const e0 = errCount();
  await throttle(4);
  const D = await forward('D forward at 4x CPU', { frames: true, shots: false, timeout: 30000 });
  await throttle(1);
  const rows = [];
  for (const [i, fr] of D.perSlide) {
    if (fr.length < 5) continue;
    const s = [...fr].sort((a, b) => a - b);
    rows.push({ i, p50: s[s.length >> 1], p95: s[Math.floor(s.length * 0.95)], max: s[s.length - 1], long: fr.filter((x) => x > 50).length, n: fr.length });
  }
  rows.sort((a, b) => b.p95 - a.p95);
  console.log('  slowest slides at 4x CPU (p50 / p95 / max frame ms, frames >50ms):');
  for (const r of rows.slice(0, 12)) console.log(`    ${String(r.i + 1).padStart(3)} ${S[r.i].title.padEnd(42)} ${r.p50.toFixed(0).padStart(4)} ${r.p95.toFixed(0).padStart(4)} ${r.max.toFixed(0).padStart(5)}  ${r.long}/${r.n}`);
  const all = rows.flatMap((r) => D.perSlide.get(r.i)); const sorted = [...all].sort((a, b) => a - b);
  console.log(`  overall: ${all.length} frames, p50 ${sorted[sorted.length >> 1].toFixed(1)} ms, p95 ${sorted[Math.floor(sorted.length * 0.95)].toFixed(1)} ms, ${all.filter((x) => x > 100).length} frames > 100 ms`);
  fs.writeFileSync(`${out}/D-frames.json`, JSON.stringify(rows));
  await exitShow();
  errCheck('D', e0);
}
if (PHASES.includes('E') && A) {
  log('E: key mashing, then recovery');
  const e0 = errCount();
  await startShow();
  let seed = 7; const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  const keys = ['ArrowRight', 'ArrowRight', 'ArrowRight', 'ArrowLeft', ' ', 'PageDown', 'PageUp', 'Home', 'End', 'b', 'b', 'w', 'w', 'Enter', 'ArrowDown', 'ArrowUp', 'Backspace', 'n', 'p'];
  let worstLayers = 0;
  for (let i = 0; i < 600; i++) {
    const k = keys[Math.floor(rnd() * keys.length)];
    if (rnd() < 0.15) await page.mouse.click(683, 400); else await page.keyboard.press(k);
    await sleep(rnd() < 0.7 ? rnd() * 60 : rnd() * 700);
    if (i % 20 === 0) worstLayers = Math.max(worstLayers, await page.evaluate(() => document.querySelectorAll('.player-layer').length));
    if (!(await page.$('.player-stage'))) { await startShow(); }
  }
  // make sure black/white screens are off, then settle
  await sleep(500);
  const scr = await page.evaluate(() => window.__ppPlayer?.screen);
  if (scr && scr !== 'none') await page.keyboard.press(scr === 'black' ? 'b' : 'w');
  const st = await settle(20000);
  check(!st.hang && !st.crash, `E: settles after 600 random keys/clicks (max ${worstLayers} layers alive)`);
  // recovery: jump home and walk the first 30 slides, comparing with A
  await page.keyboard.press('Home'); await settle();
  const seen = new Map(); let s = await settle(); let n = 0;
  while (!s.ended && s.index < 30 && n < 200) {
    if (s.step >= s.steps && !seen.has(s.index)) seen.set(s.index, await shot());
    await page.keyboard.press('ArrowRight'); n++; s = await settle();
  }
  await compareAll('E', A.seen, seen);
  const leftovers = await page.evaluate(() => ({ layers: [...document.querySelectorAll('.player-layer')].filter((l) => !l.classList.contains('player-prefetch')).length, morph: document.querySelectorAll('.morph-stage:not(.parked)').length }));
  check(leftovers.layers <= 3, `E: no leftover layers after mashing (${JSON.stringify(leftovers)})`);
  await exitShow();
  errCheck('E', e0);
}
if (PHASES.includes('F') && A) {
  log('F: disruptions mid-transition');
  const e0 = errCount();
  await startShow();
  const issues = [];
  const seen = new Map();
  let s = await settle(); let n = 0;
  const disrupt = ['tab', 'resize', 'offline', 'hidden'];
  while (!s.ended && n < 400) {
    if (s.step >= s.steps && !seen.has(s.index)) seen.set(s.index, await shot());
    const kind = disrupt[n % disrupt.length];
    await page.keyboard.press('ArrowRight'); n++;
    await sleep(120 + (n % 5) * 60); // somewhere inside the transition or build
    if (kind === 'tab') { const other = await browser.newPage(); await other.bringToFront(); await sleep(1500); await page.bringToFront(); await other.close(); await sleep(100); }
    else if (kind === 'resize') { await page.setViewport({ width: 1100, height: 800 }); await sleep(150); await page.setViewport({ width: 1366, height: 768 }); }
    else if (kind === 'offline') { await cdp.send('Network.enable'); await cdp.send('Network.emulateNetworkConditions', { offline: true, latency: 0, downloadThroughput: -1, uploadThroughput: -1 }); await sleep(800); await cdp.send('Network.emulateNetworkConditions', { offline: false, latency: 0, downloadThroughput: -1, uploadThroughput: -1 }); }
    else { await cdp.send('Emulation.setFocusEmulationEnabled', { enabled: false }); await page.evaluate(() => { Object.defineProperty(document, 'visibilityState', { value: 'hidden', configurable: true }); document.dispatchEvent(new Event('visibilitychange')); }); await sleep(1000); await page.evaluate(() => { Object.defineProperty(document, 'visibilityState', { value: 'visible', configurable: true }); document.dispatchEvent(new Event('visibilitychange')); }); }
    s = await settle(20000);
    if (process.env.VERBOSE || s.hang) log(`  F click ${n} (${kind}): slide ${s.index + 1} step ${s.step}/${s.steps} settled in ${s.ms} ms${s.hang ? ` HANG busy=${s.busy} anims=${s.anims}` : ''}`);
    if (process.env.MAX_CLICKS && n >= Number(process.env.MAX_CLICKS)) break;
    if (s.hang) issues.push(`hang after ${kind} at slide ${s.index + 1} step ${s.step}/${s.steps}`);
    if (s.crash) { issues.push(`crash after ${kind}`); break; }
    if (!(await page.$('.player-stage'))) { issues.push(`the show ended after ${kind} at click ${n}`); await startShow(); s = await settle(); }
  }
  check(issues.length === 0, `F: ${n} clicks with a tab switch / resize / offline / hidden tab in the middle of each${issues.length ? '\n      ' + issues.slice(0, 10).join('\n      ') : ''}`);
  await compareAll('F', A.seen, seen);
  await exitShow();
  errCheck('F', e0);
}
if (PHASES.includes('G') && A) {
  log('G: other screens');
  const e0 = errCount();
  const sizes = process.env.G_SIZES ? process.env.G_SIZES.split(',').map((x) => x.split('x').map(Number)) : [[1920, 1080, 1], [1280, 800, 2], [1536, 864, 1.25], [1024, 768, 1], [2560, 1440, 1]];
  for (const [w, h, dpr] of sizes) {
    await page.setViewport({ width: w, height: h, deviceScaleFactor: dpr });
    await sleep(300);
    const G = await forward(`G ${w}x${h}@${dpr}x`);
    await compareAll(`G-${w}x${h}@${dpr}`, A.seen, G.seen, { scaled: true });
    await exitShow();
  }
  await page.setViewport({ width: 1366, height: 768, deviceScaleFactor: 1 });
  errCheck('G', e0);
}
if (PHASES.includes('H')) {
  log('H: memory');
  await startShow(); await settle();
  mem.push({ when: 'show restarted', ...(await memory()) });
  for (let k = 0; k < 2; k++) { await forward(`H soak ${k + 1}`, { shots: false }); mem.push({ when: `soak ${k + 1} end`, ...(await memory()) }); await exitShow(); }
  console.log('  memory:'); for (const m of mem) console.log('   ', JSON.stringify(m));
  const soak = mem.filter((m) => m.when.startsWith('soak'));
  if (soak.length >= 2) {
    const [a, b] = soak.slice(-2);
    check(b.heapMB - a.heapMB < 15 && b.nodes - a.nodes < 3000, `H: no growth between whole runs (heap ${a.heapMB} → ${b.heapMB} MB, DOM nodes ${a.nodes} → ${b.nodes})`);
    check(b.audio <= 4 && b.video <= 2 && b.playing === 0, `H: no leftover audio/video after leaving the show (${JSON.stringify({ audio: b.audio, video: b.video, playing: b.playing })})`);
  }
}
console.log(`\n${fails ? `${fails} check(s) failed:\n  - ` + failList.map((f) => f.split('\n')[0]).join('\n  - ') : 'all checks passed'} (${((Date.now() - t00) / 60000).toFixed(1)} min)`);
await browser.close(); await cmpBrowser.close();
process.exit(fails ? 1 : 0);
