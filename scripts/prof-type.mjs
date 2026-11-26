import puppeteer from 'puppeteer-core';
const browser = await puppeteer.launch({ executablePath: '/usr/bin/google-chrome', headless: 'new', args: ['--no-sandbox', '--disable-gpu', '--disable-gpu-compositing'] });
const page = await browser.newPage();
await page.setViewport({ width: 1366, height: 768 });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
await page.goto('http://localhost:5173/__test?stress=300x40', { waitUntil: 'domcontentloaded' });
await page.waitForSelector('.canvas-slide', { timeout: 120000 });
await sleep(2500);
const cdp = await page.target().createCDPSession();
await cdp.send('Emulation.setCPUThrottlingRate', { rate: 4 });
const tbox = await page.$('.canvas-stage [data-el] .tb');
const tb = await tbox.boundingBox();
await cdp.send('Profiler.enable');
await cdp.send('Profiler.setSamplingInterval', { interval: 300 });
await cdp.send('Profiler.start');
await page.mouse.click(tb.x + 5, tb.y + 5); await sleep(80); await page.mouse.click(tb.x + 5, tb.y + 5); await sleep(300);
await page.keyboard.type('Performance under pressure ', { delay: 30 });
await sleep(300);
const { profile } = await cdp.send('Profiler.stop');
await browser.close();
const byId = new Map(profile.nodes.map((n) => [n.id, n]));
const parent = new Map(); for (const n of profile.nodes) for (const c of n.children || []) parent.set(c, n.id);
const self = new Map(), total = new Map();
let i = 0;
for (const s of profile.samples) {
  const dt = profile.timeDeltas[i++] || 0;
  let n = byId.get(s); const k0 = `${n.callFrame.functionName || '(anon)'} ${n.callFrame.url.split('/').pop().split('?')[0]}:${n.callFrame.lineNumber}`;
  self.set(k0, (self.get(k0) || 0) + dt);
  const seen = new Set(); let id = s;
  while (id) { const m = byId.get(id); const k = `${m.callFrame.functionName || '(anon)'} ${m.callFrame.url.split('/').pop().split('?')[0]}:${m.callFrame.lineNumber}`; if (!seen.has(k)) { total.set(k, (total.get(k) || 0) + dt); seen.add(k); } id = parent.get(id); }
}
console.log('--- self'); console.log([...self.entries()].sort((a, b) => b[1] - a[1]).slice(0, 18).map(([k, v]) => `${(v / 1000).toFixed(0).padStart(6)}ms ${k}`).join('\n'));
console.log('--- total (app frames)'); console.log([...total.entries()].filter(([k]) => /tsx|ts:/.test(k)).sort((a, b) => b[1] - a[1]).slice(0, 25).map(([k, v]) => `${(v / 1000).toFixed(0).padStart(6)}ms ${k}`).join('\n'));
