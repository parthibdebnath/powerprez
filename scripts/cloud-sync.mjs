// Cloud library end to end with two "devices" (separate browser profiles) against `npm run dev`,
// whose /api/cloud runs locally on .cloud-dev/ (site password "dev").
// Covers: create library, autosave with media, encrypted at rest, sign in elsewhere, download,
// edits flowing both ways, a live update into an open editor, a conflict, delete propagation,
// offline edits, and a wrong password.  Usage: node scripts/cloud-sync.mjs [outdir] [baseURL]
import puppeteer from 'puppeteer-core';
import { readdirSync, readFileSync, statSync, rmSync } from 'node:fs';
import { join } from 'node:path';
const out = process.argv[2] || '.';
const base = process.argv[3] || 'http://localhost:5173/';
rmSync('.cloud-dev', { recursive: true, force: true });
const browser = await puppeteer.launch({ executablePath: '/usr/bin/google-chrome', headless: 'new', args: ['--no-sandbox', '--disable-gpu'] });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let fails = 0;
const check = (ok, msg) => { console.log((ok ? 'ok   ' : 'FAIL ') + msg); if (!ok) fails++; };
const logs = [];
const NAME = 'Test Library', PW = 'correct horse battery';

async function device(label) {
  const ctx = await browser.createBrowserContext();
  const page = await ctx.newPage();
  await page.setViewport({ width: 1280, height: 760 });
  page.on('pageerror', (e) => logs.push(`[${label} pageerror] ${e.message}`));
  page.on('console', (m) => { if (m.type() === 'error') logs.push(`[${label} ${m.type()}] ${m.text()}`); });
  // Import app modules at the exact URL the app loaded them from (dev server may add ?t=), so tests share its state.
  await page.evaluateOnNewDocument(() => {
    window.__mod = (path) => import(performance.getEntriesByType('resource').map((e) => e.name).find((n) => new URL(n).pathname === path) || path);
  });
  await page.goto(base, { waitUntil: 'networkidle0' });
  return page;
}
const shot = (p, n) => p.screenshot({ path: `${out}/${n}.png` });
const cloud = (p) => p.evaluate(() => window.__mod('/src/io/cloud.ts').then((m) => { const s = m.useCloud.getState(); return { status: s.status, name: s.name, docs: s.docs, remote: Object.fromEntries(Object.entries(s.remote).map(([k, v]) => [k, { deck: !!v.deck, gone: !!v.gone, title: v.info?.title }])), conflict: s.conflict?.title ?? null, error: s.error }; }));
async function waitStatus(p, want, ms = 20000) {
  const t = Date.now();
  let s;
  while (Date.now() - t < ms) { s = await cloud(p); if (want(s)) return s; await sleep(250); }
  return s;
}
const uploaded = (id, title) => (s) => allSynced(s) && s.remote[id]?.title === title;
const allSynced = (s) => s.status === 'synced' && Object.values(s.docs).every((d) => d === 'synced');
async function signIn(p, create) {
  await p.click('.home-actions .cloud-chip');
  await p.waitForSelector('.cloud-sheet');
  if (create === true) { const segs = await p.$$('.cloud-mode button'); await segs[1].click(); }
  const inputs = await p.$$('.cloud-form input.field');
  await inputs[0].type(NAME);
  await inputs[1].type(create === 'wrong' ? 'not the password' : PW);
  if (create === true) { await inputs[2].type(PW); await inputs[3].type('dev'); }
  await shot(p, create === true ? 'c01-create-form' : 'c05-signin-form');
  await p.click('.cloud-sheet .share-actions .btn.primary');
}
const closeSheet = (p) => p.evaluate(() => [...document.querySelectorAll('.sheet-foot .btn')].find((b) => b.textContent === 'Done')?.click());
const homeTitles = (p) => p.evaluate(() => [...document.querySelectorAll('.doc-card:not(.tour):not(.screen-test) .doc-name')].map((n) => n.textContent));
const goHome = async (p) => { await p.evaluate(() => document.querySelector('.menubar-app')?.click()); await p.waitForSelector('.home'); await sleep(500); };

// ---------- Device A: create a library; existing local work uploads
const A = await device('A');
await A.click('.doc-card.tour:not(.interactive)'); // showcase deck (has an image)
await A.waitForSelector('.canvas-slide');
await sleep(800);
await goHome(A);
await signIn(A, true);
let s = await waitStatus(A, (x) => x.status === 'synced' && Object.keys(x.docs).length > 0 && allSynced(x));
check(allSynced(s) && s.name === NAME, `library created and existing presentation uploaded (${JSON.stringify(s.docs)})`);
await shot(A, 'c02-account');
await closeSheet(A);
const showcaseId = Object.keys(s.docs)[0];

// Encrypted at rest: no plaintext title / slide text in any stored file
const walk = (d) => readdirSync(d).flatMap((f) => { const p = join(d, f); return statSync(p).isDirectory() ? walk(p) : [p]; });
const files = walk('.cloud-dev');
const assetFiles = files.filter((f) => /\/a\/[^/]+\/\d+$/.test(f));
check(files.some((f) => f.endsWith('/deck')) && files.some((f) => f.endsWith('/meta')) && assetFiles.length > 0, `deck, meta and media stored (${files.length} files, ${assetFiles.length} media chunks)`);
const leaks = files.filter((f) => !f.endsWith('owner.json')).filter((f) => { const t = readFileSync(f).toString('latin1'); return /Showcase|Powerprez|Morph/.test(t); });
check(leaks.length === 0, 'stored files are encrypted (no readable titles or text)');

// Autosave after an edit in the editor
await A.click('.doc-card:not(.tour):not(.screen-test)');
await A.waitForSelector('.canvas-slide');
await A.waitForFunction(() => !!window.__pp);
await A.evaluate(() => window.__pp.E.update((d) => { d.title = 'Edited on A'; }));
await sleep(1100);
s = await cloud(A);
check(s.status === 'syncing' || s.docs[showcaseId] === 'pending', `edit marks the presentation as waiting to upload (${s.status})`);
await shot(A, 'c03-editor-saving');
s = await waitStatus(A, allSynced);
check(allSynced(s), 'edit autosaved to the cloud within seconds');
await shot(A, 'c04-editor-saved');
const chip = await A.evaluate(() => document.querySelector('.titlebar .cloud-chip')?.textContent.trim());
check(chip === 'Saved', `title bar shows Saved (${chip})`);

// ---------- Device B: wrong password, then sign in and download
const B = await device('B');
await signIn(B, 'wrong');
await B.waitForSelector('.cloud-sheet .share-error', { timeout: 15000 });
const err = await B.evaluate(() => document.querySelector('.cloud-sheet .share-error')?.textContent);
check(/No cloud library matches/.test(err || ''), `wrong password is refused (${err})`);
await closeSheet(B);
await sleep(300);
await B.reload({ waitUntil: 'networkidle0' });
await signIn(B, false);
s = await waitStatus(B, (x) => x.status === 'synced' && x.remote[showcaseId]?.deck);
check(s.remote[showcaseId]?.title === 'Edited on A', 'B signs in and sees the presentation from A');
await closeSheet(B);
await sleep(600);
await shot(B, 'c06-b-home-cloud-only');
check((await B.$$('.doc-card.cloud-only')).length === 1, 'B shows it as a cloud presentation');
await B.click('.doc-card.cloud-only');
await B.waitForSelector('.canvas-slide', { timeout: 20000 });
await sleep(1500);
const bDeck = await B.evaluate(() => { const d = window.__pp?.E.useEditor.getState().deck; return d && { title: d.title, slides: d.slides.length, assets: Object.keys(d.assets).length }; });
const aDeck = await A.evaluate(() => { const d = window.__pp.E.useEditor.getState().deck; return { title: d.title, slides: d.slides.length, assets: Object.keys(d.assets).length }; });
check(JSON.stringify(bDeck) === JSON.stringify(aDeck), `B opens the same presentation (${JSON.stringify(bDeck)})`);
const imgs = await B.evaluate(async () => {
  const db = await window.__mod('/src/io/db.ts');
  const d = window.__pp.E.useEditor.getState().deck;
  const ids = Object.keys(d.assets);
  const blobs = await Promise.all(ids.map((id) => db.getAssetBlob(id)));
  return { ids: ids.length, have: blobs.filter((b) => b && b.size > 0).length };
});
check(imgs.ids > 0 && imgs.have === imgs.ids, `media downloaded and decrypted on B (${imgs.have}/${imgs.ids})`);
await shot(B, 'c07-b-editor');

// ---------- Live update: B edits, A (open in the editor, no unsaved edits) picks it up on focus
await B.evaluate(() => window.__pp.E.update((d) => { d.title = 'Edited on B'; }));
s = await waitStatus(B, uploaded(showcaseId, 'Edited on B'));
check(allSynced(s), 'B edit uploaded');
await A.evaluate(() => window.dispatchEvent(new Event('focus')));
await A.waitForFunction(() => window.__pp.E.useEditor.getState().deck?.title === 'Edited on B', { timeout: 15000 }).catch(() => {});
const aTitle = await A.evaluate(() => window.__pp.E.useEditor.getState().deck?.title);
check(aTitle === 'Edited on B', `A's open editor updates with B's change (${aTitle})`);
await shot(A, 'c08-a-live-update');

// ---------- Conflict: B edits offline while A edits online
await B.setOfflineMode(true);
await B.evaluate(() => window.dispatchEvent(new Event('offline')));
await B.evaluate(() => window.__pp.E.update((d) => { d.title = 'Offline edit on B'; }));
await sleep(2500);
s = await cloud(B);
check(s.status === 'offline' && s.docs[showcaseId] === 'pending', `offline edit is kept and waits (${s.status})`);
await shot(B, 'c09-b-offline');
await A.evaluate(() => window.__pp.E.update((d) => { d.title = 'Online edit on A'; }));
s = await waitStatus(A, uploaded(showcaseId, 'Online edit on A'));
check(allSynced(s), 'A edit uploaded meanwhile');
await B.setOfflineMode(false);
await B.evaluate(() => window.dispatchEvent(new Event('online')));
s = await waitStatus(B, (x) => !!x.conflict);
check(!!s.conflict, 'reconnecting B detects the conflict');
await sleep(400);
await shot(B, 'c10-conflict');
await B.evaluate(() => [...document.querySelectorAll('.sheet-foot .btn')].find((b) => b.textContent === 'Keep Both').click());
s = await waitStatus(B, (x) => allSynced(x) && Object.values(x.remote).filter((r) => r.deck).length === 2);
const titles = Object.values(s.remote).filter((r) => r.deck).map((r) => r.title).sort();
check(JSON.stringify(titles) === JSON.stringify(['Offline edit on B', 'Online edit on A (other device)']), `Keep Both keeps B's version and saves A's as a copy (${titles})`);

// ---------- Back on A's home: the copy appears; deleting it there removes it on B
await goHome(A);
await A.evaluate(() => window.__mod('/src/io/cloud.ts').then((m) => m.syncNow()));
const until = async (p, fn, ms = 10000) => { const t = Date.now(); let v; while (Date.now() - t < ms) { v = await fn(); if (v.ok) return v.val; await sleep(300); } return v.val; };
let aT = await until(A, async () => { const t = await homeTitles(A); return { ok: t.includes('Offline edit on B') && t.length === 2, val: t }; });
check(aT.includes('Offline edit on B') && aT.includes('Online edit on A (other device)'), `A's home shows both (${aT})`);
await shot(A, 'c11-a-home');
const copyId = Object.entries(s.remote).find(([, r]) => r.title?.includes('(other device)'))[0];
await A.evaluate((id) => window.__mod('/src/io/db.ts').then((db) => db.deleteDoc(id)), copyId);
await sleep(1500);
await goHome(B);
await B.evaluate(() => window.__mod('/src/io/cloud.ts').then((m) => m.syncNow()));
const bT = await until(B, async () => { const t = await homeTitles(B); return { ok: !t.some((x) => x.includes('(other device)')), val: t }; });
check(!bT.some((t) => t.includes('(other device)')), `delete on A removes it from B (${bT})`);
const bLocal = await B.evaluate((id) => window.__mod('/src/io/db.ts').then((db) => db.loadDoc(id)).then((d) => !!d), copyId);
check(!bLocal, 'and from B’s local storage');

// ---------- Session survives reload; sign out keeps local copies
await A.reload({ waitUntil: 'networkidle0' });
s = await waitStatus(A, (x) => x.status === 'synced');
check(s.name === NAME, 'A stays signed in after reload');
await A.evaluate(() => window.__mod('/src/io/cloud.ts').then((m) => m.signOut()));
s = await cloud(A);
aT = await homeTitles(A);
check(s.status === 'off' && aT.length >= 1, `sign out keeps presentations on this computer (${aT})`);

console.log(fails ? `${fails} check(s) failed` : 'all checks passed');
console.log(logs.join('\n'));
await browser.close();
process.exit(fails ? 1 : 0);
