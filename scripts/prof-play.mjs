import puppeteer from 'puppeteer-core';
const browser = await puppeteer.launch({ executablePath: '/usr/bin/google-chrome', headless: 'new', args: ['--no-sandbox', '--disable-gpu', '--disable-gpu-compositing'] });
const page = await browser.newPage();
await page.setViewport({ width: 1366, height: 768 });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
await page.goto(`http://localhost:5173/__test?stress=20x40&play=1`, { waitUntil: 'domcontentloaded' });
await page.waitForSelector('.player-stage', { timeout: 60000 });
await sleep(2500);
const cdp = await page.target().createCDPSession();
await cdp.send('Emulation.setCPUThrottlingRate', { rate: 6 });
await page.keyboard.press('ArrowRight'); await sleep(2000); // skip first (build step on slide 1)
await page.keyboard.press('ArrowRight'); await sleep(2000);
await cdp.send('Profiler.enable');
await cdp.send('Profiler.setSamplingInterval', { interval: 200 });
await cdp.send('Profiler.start');
await page.keyboard.press('ArrowRight'); await sleep(1300);
const { profile } = await cdp.send('Profiler.stop');
await browser.close();
const byId = new Map(profile.nodes.map((n) => [n.id, n]));
const parent = new Map(); for (const n of profile.nodes) for (const c of n.children || []) parent.set(c, n.id);
const self = new Map(), total = new Map(); let i = 0;
const key = (m) => `${m.callFrame.functionName || '(anon)'} ${m.callFrame.url.split('/').pop().split('?')[0]}:${m.callFrame.lineNumber}`;
for (const s of profile.samples) {
  const dt = profile.timeDeltas[i++] || 0;
  self.set(key(byId.get(s)), (self.get(key(byId.get(s))) || 0) + dt);
  const seen = new Set(); let id = s;
  while (id) { const k = key(byId.get(id)); if (!seen.has(k)) { total.set(k, (total.get(k) || 0) + dt); seen.add(k); } id = parent.get(id); }
}
console.log('--- self'); console.log([...self.entries()].sort((a, b) => b[1] - a[1]).slice(0, 15).map(([k, v]) => `${(v / 1000).toFixed(0).padStart(6)}ms ${k}`).join('\n'));
console.log('--- total app'); console.log([...total.entries()].filter(([k]) => /\.tsx?:/.test(k)).sort((a, b) => b[1] - a[1]).slice(0, 20).map(([k, v]) => `${(v / 1000).toFixed(0).padStart(6)}ms ${k}`).join('\n'));
