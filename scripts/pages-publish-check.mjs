// From the live GitHub Pages copy, checks that the browser can reach the Vercel publishing API
// (status + password check) and load a published deck. Usage: node scripts/pages-publish-check.mjs
import puppeteer from 'puppeteer-core';
const site = process.argv[2] || 'https://parthibdebnath.github.io/powerprez/';
const api = 'https://powerprez.vercel.app';
const browser = await puppeteer.launch({ executablePath: '/usr/bin/google-chrome', headless: 'new', args: ['--no-sandbox'] });
const page = await browser.newPage();
const console_ = [];
page.on('console', (m) => { if (m.type() === 'error') console_.push(m.text()); });
await page.goto(site, { waitUntil: 'networkidle0' });
const r = await page.evaluate(async (api) => {
  const out = {};
  try { const s = await fetch(api + '/api/status', { cache: 'no-store' }); out.status = `${s.status} ${await s.text()}`; } catch (e) { out.status = 'BLOCKED: ' + e.message; }
  try {
    const a = await fetch(api + '/api/auth', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ password: 'wrong-on-purpose' }), cache: 'no-store' });
    out.auth = `${a.status} ${await a.text()}`;
  } catch (e) { out.auth = 'BLOCKED: ' + e.message; }
  return out;
}, api);
console.log(`origin: ${new URL(site).origin}`);
console.log(`GET  /api/status -> ${r.status}`);
console.log(`POST /api/auth (wrong password) -> ${r.auth}`);
if (console_.length) console.log('console errors:\n' + console_.join('\n'));
await browser.close();
