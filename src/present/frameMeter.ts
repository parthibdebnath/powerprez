import type { Deck, Slide, SlideElement } from '../model/types';
import type { MotionRow, Report } from '../engine/screenChart';

// Counts the frames the browser really draws while a slide is in motion, for the report chart
// (a slide with screenChart: 'report'). Still moments aren't counted: they'd hide a choppy Morph
// behind seconds of nothing happening. On charts, which don't move, it learns the display's own rate.

/** The test a slide belongs to: its title's text. Slides with the same title count together. */
export function testName(s: Slide): string | null {
  if (s.screenChart || s.hidden) return null;
  const t = s.elements.find((e) => e.placeholder === 'title' && (e.type === 'text' || e.type === 'shape'));
  const html = t && (t.type === 'text' || t.type === 'shape') ? t.text?.html : '';
  return html ? html.replace(/<[^>]+>/g, ' ').replace(/&amp;/g, '&').replace(/\s+/g, ' ').trim() || null : null;
}
const hasVideo = (els: SlideElement[]): boolean => els.some((e) => (e.type === 'media' && e.kind === 'video' && e.autoplay) || (e.type === 'group' && hasVideo(e.children)));
/** Keeps moving by itself once shown. */
export const alwaysMoving = (s: Slide) => s.animations.some((a) => a.loop) || hasVideo(s.elements);

export class FrameMeter {
  private tests = new Map<string, { frames: number; time: number; worst: number }>();
  private idle: number[] = [];
  private test: string | null = null;
  private still = false;
  private last = 0;
  private raf = 0;

  start() {
    document.addEventListener('visibilitychange', this.onVis);
    this.raf = requestAnimationFrame(this.tick);
  }
  stop() {
    document.removeEventListener('visibilitychange', this.onVis);
    cancelAnimationFrame(this.raf);
    this.last = 0;
  }
  /** What's on screen now: a test in motion, a still chart, or neither. */
  watch(test: string | null, still: boolean) {
    if (test !== this.test || still !== this.still) this.last = 0;
    this.test = test;
    this.still = still;
  }
  private onVis = () => { this.last = 0; }; // a hidden tab draws nothing: not the computer's fault
  private tick = (t: number) => {
    this.raf = requestAnimationFrame(this.tick);
    if (this.last) this.add(t - this.last);
    this.last = t;
  };
  add(dt: number) {
    if (dt <= 0) return;
    if (this.test) {
      const r = this.tests.get(this.test) || { frames: 0, time: 0, worst: 0 };
      r.frames++; r.time += dt; r.worst = Math.max(r.worst, dt);
      this.tests.set(this.test, r);
    } else if (this.still && this.idle.length < 600) this.idle.push(dt);
  }
  report(deck: Deck): Report {
    const names = [...new Set(deck.slides.map(testName).filter((n): n is string => !!n))];
    const rows: MotionRow[] = [];
    for (const name of names) {
      const r = this.tests.get(name);
      if (r && r.time > 250) rows.push({ name, fps: (r.frames * 1000) / r.time, worst: r.worst });
    }
    const s = [...this.idle].sort((a, b) => a - b);
    return { rows, total: names.filter((n) => deck.slides.some((x) => testName(x) === n && (x.animations.length || x.transition.type !== 'none'))).length, refresh: s.length >= 60 ? Math.round(1000 / s[s.length >> 1]) : null, device: describeDevice() };
  }
}

let device: string | null = null;
function describeDevice(): string {
  if (device != null) return device;
  const n = navigator as Navigator & { deviceMemory?: number };
  const out = [`${n.hardwareConcurrency || '?'} processor threads`];
  if (n.deviceMemory) out.push(n.deviceMemory >= 8 ? '8 GB memory or more' : `about ${n.deviceMemory} GB memory`);
  try {
    const gl = document.createElement('canvas').getContext('webgl');
    const ext = gl?.getExtension('WEBGL_debug_renderer_info');
    const name = gl ? String(gl.getParameter(ext ? ext.UNMASKED_RENDERER_WEBGL : gl.RENDERER)) : '';
    out.push(!gl || /swiftshader|llvmpipe|basic render|software/i.test(name) ? 'no graphics acceleration in this browser' : `graphics: ${(name.match(/ANGLE \([^,]*, ([^,(]+)/)?.[1] || name).trim().slice(0, 60)}`);
    gl?.getExtension('WEBGL_lose_context')?.loseContext();
  } catch { /* unknown */ }
  return (device = out.join(' · '));
}
