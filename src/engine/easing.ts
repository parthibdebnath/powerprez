// Cubic-bezier easing identical to CSS timing functions (Newton + bisection).
export function bezier(x1: number, y1: number, x2: number, y2: number): (t: number) => number {
  const cx = 3 * x1, bx = 3 * (x2 - x1) - cx, ax = 1 - cx - bx;
  const cy = 3 * y1, by = 3 * (y2 - y1) - cy, ay = 1 - cy - by;
  const sx = (t: number) => ((ax * t + bx) * t + cx) * t;
  const sy = (t: number) => ((ay * t + by) * t + cy) * t;
  const dx = (t: number) => (3 * ax * t + 2 * bx) * t + cx;
  const solve = (x: number) => {
    let t = x;
    for (let i = 0; i < 8; i++) {
      const e = sx(t) - x;
      if (Math.abs(e) < 1e-6) return t;
      const d = dx(t);
      if (Math.abs(d) < 1e-6) break;
      t -= e / d;
    }
    let lo = 0, hi = 1; t = x;
    for (let i = 0; i < 30; i++) {
      const v = sx(t);
      if (Math.abs(v - x) < 1e-6) break;
      if (x > v) lo = t; else hi = t;
      t = (lo + hi) / 2;
    }
    return t;
  };
  return (t: number) => (t <= 0 ? 0 : t >= 1 ? 1 : sy(solve(t)));
}

// Damped spring settling at t=1 (slight overshoot).
const spring = (t: number) => (t >= 1 ? 1 : 1 - Math.exp(-6.5 * t) * Math.cos(9 * t * 1.1));

const bounceOut = (t: number) => {
  const n = 7.5625, d = 2.75;
  if (t < 1 / d) return n * t * t;
  if (t < 2 / d) return n * (t -= 1.5 / d) * t + 0.75;
  if (t < 2.5 / d) return n * (t -= 2.25 / d) * t + 0.9375;
  return n * (t -= 2.625 / d) * t + 0.984375;
};

export const EASINGS: Record<string, (t: number) => number> = {
  // PowerPoint's morph uses a gentle symmetric ease-in-out.
  smooth: bezier(0.45, 0, 0.25, 1),
  linear: (t) => t,
  easeIn: bezier(0.42, 0, 1, 1),
  easeOut: bezier(0, 0, 0.2, 1),
  // Halves of "smooth" for transitions chained through in-between slides: speed up and arrive
  // still moving (slope 1), or set off already moving and settle. Joined, they read as one motion.
  flowOut: bezier(0.45, 0, 0.7, 0.7),
  flowIn: bezier(0.3, 0.3, 0.25, 1),
  spring,
  bounce: bounceOut,
};

export const CSS_EASINGS: Record<string, string> = {
  smooth: 'cubic-bezier(0.45, 0, 0.25, 1)',
  linear: 'linear',
  easeIn: 'cubic-bezier(0.42, 0, 1, 1)',
  easeOut: 'cubic-bezier(0, 0, 0.2, 1)',
  flowOut: 'cubic-bezier(0.45, 0, 0.7, 0.7)',
  flowIn: 'cubic-bezier(0.3, 0.3, 0.25, 1)',
  spring: 'linear(0, 0.2 6%, 0.58 14%, 0.86 22%, 1.03 31%, 1.07 38%, 1.05 46%, 1.0 60%, 0.99 72%, 1)',
  bounce: 'linear(0, 0.06, 0.25 18%, 1 36%, 0.81, 0.76, 0.81, 1, 0.94, 0.92, 0.94, 1 82%, 0.98, 1)',
  elastic: 'linear(0, 0.45 7%, 0.88 13%, 1.13 19%, 1.2 24%, 1.12 31%, 0.97 39%, 0.94 45%, 0.98 55%, 1.02 66%, 1 80%, 1)',
};

export const easing = (name: string | undefined) => EASINGS[name || 'smooth'] || EASINGS.smooth;
