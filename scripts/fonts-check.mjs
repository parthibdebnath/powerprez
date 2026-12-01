// Usage: node scripts/fonts-check.mjs <out.png> (with 'vite preview --port 4317' running). Checks every bundled font family loads.
import puppeteer from 'puppeteer-core';
import { readFileSync } from 'node:fs';
const reg = JSON.parse(readFileSync('src/model/fonts.json','utf8'));
const browser = await puppeteer.launch({ executablePath: '/usr/bin/google-chrome', headless: 'new', args: ['--no-sandbox'] });
const page = await browser.newPage();
await page.setViewport({ width: 1400, height: 1900 });
await page.goto('http://localhost:4317/', { waitUntil: 'networkidle0' });
const res = await page.evaluate(async (names) => {
  const out = [];
  const box = document.createElement('div');
  box.style.cssText = 'position:fixed;inset:0;background:#fff;z-index:99999;columns:2;padding:20px;font-size:22px;color:#000';
  document.body.append(box);
  for (const n of names) {
    const faces = await document.fonts.load(`400 22px "${n}"`, 'Hamburgefonstiv');
    const d = document.createElement('div'); d.style.fontFamily = `"${n}", monospace`; d.textContent = n + ' — Hamburgefonstiv 0123';
    box.append(d);
    out.push([n, faces.length]);
  }
  await document.fonts.ready;
  return out;
}, reg.fonts.map((f) => f.name));
console.log(res.filter(([, c]) => c === 0).map(([n]) => 'NOT LOADED: ' + n).join('\n') || `all ${res.length} families loaded from bundle`);
await page.screenshot({ path: process.argv[2] });
await browser.close();
