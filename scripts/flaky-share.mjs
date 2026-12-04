// A shared link on a bad network: every file of the deck fails to download at first (some twice),
// then the network drops completely once the presentation is open. Every picture, GIF, sound and
// video must still be there on every slide, with no errors.
// Usage: node scripts/flaky-share.mjs <deck.pprez> [outdir] [baseURL]   (needs `npm run dev`)
import puppeteer from 'puppeteer-core';
import fs from 'fs';
const [deckFile, out = '.'] = process.argv.slice(2);
const base = process.argv[4] || 'http://localhost:5173/';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let fails = 0;
const check = (ok, msg) => { console.log((ok ? 'ok   ' : 'FAIL ') + msg); if (!ok) fails++; };
const browser = await puppeteer.launch({ executablePath: '/usr/bin/google-chrome', headless: 'new', args: ['--no-sandbox', '--disable-gpu', '--autoplay-policy=no-user-gesture-required'] });

// 1) unpack the deck file into published form (deck JSON + one file per asset)
const pack = await browser.newPage();
await pack.goto(base, { waitUntil: 'networkidle0' });
const pub = await pack.evaluate(async (b64) => {
  const F = await import('/src/io/file.ts');
  const DB = await import('/src/io/db.ts');
  const bin = atob(b64); const u = new Uint8Array(bin.length); for (let i = 0; i < bin.length; i++) u[i] = bin.charCodeAt(i);
  const deck = await F.blobToDeck(new Blob([u]));
  const files = {};
  for (const id of Object.keys(deck.assets)) {
    const b = await DB.getAssetBlob(id);
    const buf = new Uint8Array(await b.arrayBuffer());
    let s = ''; for (let i = 0; i < buf.length; i += 0x8000) s += String.fromCharCode(...buf.subarray(i, i + 0x8000));
    files[id] = { b64: btoa(s), type: deck.assets[id].mime };
    deck.assets[id].url = `${location.origin}/__flaky/${id}`;
  }
  return { deck, files };
}, fs.readFileSync(deckFile).toString('base64'));
await pack.close();
const ids = Object.keys(pub.files);
console.log(`deck: ${pub.deck.slides.length} slides, ${ids.length} files`);

// 2) the viewer, on its own profile, behind a flaky network
const ctx = await browser.createBrowserContext();
const v = await ctx.newPage();
await v.setViewport({ width: 1280, height: 800 });
const errs = [];
v.on('pageerror', (e) => errs.push('[pageerror] ' + e.message));
v.on('console', (m) => { if (m.type() === 'error' && !/net::ERR|Failed to load resource/.test(m.text())) errs.push('[console] ' + m.text()); });
const tries = new Map();
let offline = false;
await v.setRequestInterception(true);
v.on('request', (r) => {
  const url = r.url();
  if (url.includes('/api/deck?id=FLAKYDECK0001')) return r.respond({ status: 200, contentType: 'application/json', body: JSON.stringify(pub.deck) });
  const m = url.match(/\/__flaky\/([^?]+)/);
  if (m) {
    const n = (tries.get(m[1]) || 0) + 1; tries.set(m[1], n);
    const failTimes = ids.indexOf(m[1]) % 2 ? 2 : 1;
    if (offline || n <= failTimes) return r.abort('connectionreset');
    const f = pub.files[m[1]];
    return r.respond({ status: 200, contentType: f.type, body: Buffer.from(f.b64, 'base64') });
  }
  if (offline && !url.startsWith('data:') && !url.startsWith('blob:')) return r.abort('internetdisconnected');
  r.continue();
});
const t0 = Date.now();
await v.goto(base + 'p/FLAKYDECK0001?qa', { waitUntil: 'domcontentloaded' });
let sawProgress = false;
while (Date.now() - t0 < 60000) {
  if (await v.$('.pub-frame .player-stage')) break;
  if (!sawProgress) sawProgress = await v.evaluate(() => /Getting the presentation ready/.test(document.body.innerText));
  await sleep(100);
}
check(!!(await v.$('.pub-frame .player-stage')), `shared deck opens despite failing downloads (${((Date.now() - t0) / 1000).toFixed(1)} s)`);
check(sawProgress, 'shows download progress while it gets ready');
check(ids.every((id) => tries.get(id) >= 2), `every file was retried after failing (${ids.map((id) => tries.get(id)).join(', ')} attempts)`);

// 3) cut the network and present the whole deck
offline = true;
await v.setOfflineMode(true);
await sleep(500);
const settle = async () => { let q = 0; for (let i = 0; i < 400; i++) { const s = await v.evaluate(() => ({ ...window.__ppPlayer, anims: document.getAnimations().filter((a) => a.playState === 'running' && a.effect?.getComputedTiming().iterations !== Infinity).length })); if (!s.busy && s.anims === 0) { if (++q >= 3) return s; } else q = 0; await sleep(40); } return null; };
const broken = new Set();
let s = await settle(), n = 0;
let mediaChecked = 0;
while (s && !s.ended && n < 600) {
  const r = await v.evaluate(() => {
    const layer = [...document.querySelectorAll('.pub-frame .player-layer')].find((l) => getComputedStyle(l).visibility !== 'hidden' && !l.classList.contains('player-prefetch'));
    if (!layer) return { imgs: [], vids: [] };
    const imgs = [...layer.querySelectorAll('img')].filter((i) => getComputedStyle(i).visibility !== 'hidden').map((i) => ({ ok: i.complete && i.naturalWidth > 0, src: i.src.slice(0, 40) }));
    const vids = [...layer.querySelectorAll('video')].map((x) => ({ ok: x.readyState >= 2 || !!x.error === false && x.src.startsWith('blob:'), src: x.src.slice(0, 40), err: !!x.error }));
    return { imgs, vids };
  });
  for (const i of r.imgs) if (!i.ok) broken.add(`slide ${s.index + 1}: ${i.src}`);
  for (const x of r.vids) { mediaChecked++; if (x.err || !x.src.startsWith('blob:')) broken.add(`slide ${s.index + 1}: video ${x.src}`); }
  await v.keyboard.press('ArrowRight'); n++;
  s = await settle();
}
check(!!s && s.ended, `played to the end offline (${n} clicks)`);
check(broken.size === 0, `every picture and video shows on every slide while offline (${mediaChecked} video checks)${broken.size ? '\n      ' + [...broken].slice(0, 10).join('\n      ') : ''}`);
check(errs.length === 0, `no errors${errs.length ? '\n      ' + errs.slice(0, 6).join('\n      ') : ''}`);
await v.screenshot({ path: `${out}/flaky-share-end.png` });
console.log(fails ? `${fails} check(s) failed` : 'all checks passed');
await browser.close();
process.exit(fails ? 1 : 0);
