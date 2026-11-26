// UI click fuzz: random real clicks on visible controls. Usage: node scripts/fuzz-ui.mjs [clicks] [seed]
import puppeteer from 'puppeteer-core';
const N = Number(process.argv[2] || 600), SEED = Number(process.argv[3] || 1);
const browser = await puppeteer.launch({ executablePath: '/usr/bin/google-chrome', headless: 'new', args: ['--no-sandbox', '--disable-gpu'] });
const page = await browser.newPage();
await page.setViewport({ width: 1440, height: 900 });
const errors = [];
page.on('pageerror', (e) => errors.push('[pageerror] ' + e.message + '\n' + (e.stack || '').split('\n').slice(0, 4).join('\n')));
page.on('console', (m) => { if (m.type() === 'error' && !/Failed to load resource|favicon/.test(m.text())) errors.push('[console] ' + m.text().slice(0, 300)); });
page.on('dialog', (d) => d.dismiss());
await page.goto('http://localhost:5173/', { waitUntil: 'networkidle0' });
await page.click('.doc-card.tour');
await page.waitForSelector('.canvas-slide');
await new Promise((r) => setTimeout(r, 1000));
let seed = SEED;
const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
const history = [];
for (let i = 0; i < N; i++) {
  if (!page.url().includes('/edit/')) { await page.goBack().catch(() => {}); await page.waitForSelector('.canvas-slide', { timeout: 5000 }).catch(() => {}); }
  // close slideshow / file pickers occasionally
  if (await page.$('.slideshow, .presenter')) { await page.keyboard.press('Escape'); await new Promise((r) => setTimeout(r, 200)); continue; }
  const target = await page.evaluate((r) => {
    const sel = '.toolbar button, .inspector button, .inspector input[type=checkbox], .menu .menu-item:not(.disabled), .popover button, .sheet button, .nav-item, .menubar-title, .canvas-stage [data-el], .obj-row, .trans-tile, .seg, .popup';
    const all = [...document.querySelectorAll(sel)].filter((el) => {
      const b = el.getBoundingClientRect();
      if (b.width < 2 || b.height < 2 || b.bottom < 0 || b.top > innerHeight) return false;
      const t = (el.textContent || '') + (el.getAttribute('title') || '');
      if (/Close|All Presentations|Open…|Save|Export|Print|Presenter|Delete Slide|Choose…|Replace…|Image…|Video|Audio|Publish|Share/i.test(t)) return false;
      if (el.closest('.menubar-app')) return false;
      return true;
    });
    // prefer open menus/popovers
    const open = all.filter((el) => el.closest('.menu, .popover, .sheet'));
    const pool = open.length && r < 0.7 ? open : all;
    const el = pool[Math.floor(((r * 997) % 1) * pool.length)];
    if (!el) return null;
    const b = el.getBoundingClientRect();
    return { x: b.left + b.width / 2, y: b.top + b.height / 2, label: (el.className + ' ' + (el.getAttribute('title') || el.textContent || '')).slice(0, 60) };
  }, rnd());
  if (!target) { await page.keyboard.press('Escape'); continue; }
  history.push(target.label);
  const r = rnd();
  if (r < 0.08) { await page.mouse.click(target.x, target.y); await page.mouse.click(target.x, target.y); }
  else if (r < 0.14) { await page.mouse.move(target.x, target.y); await page.mouse.down(); await page.mouse.move(target.x + 60, target.y + 30, { steps: 4 }); await page.mouse.up(); }
  else if (r < 0.18) await page.mouse.click(target.x, target.y, { button: 'right' });
  else await page.mouse.click(target.x, target.y);
  if (rnd() < 0.15) await page.keyboard.press(['Escape', 'Delete', 'ArrowRight', 'Tab', 'Enter', 'a'][Math.floor(rnd() * 6)]);
  if (rnd() < 0.05) { await page.keyboard.down('Control'); await page.keyboard.press('KeyZ'); await page.keyboard.up('Control'); }
  await new Promise((res) => setTimeout(res, 30));
  if (errors.length) { console.log('after:', history.slice(-8).join(' | ')); break; }
}
const boundary = await page.$$eval('.error-box', (x) => x.map((e) => e.textContent));
console.log('clicks done:', history.length, 'error boxes:', JSON.stringify(boundary));
console.log(errors.length ? errors.slice(0, 6).join('\n') : 'no errors');
await browser.close();
