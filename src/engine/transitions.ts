import type { Direction, TransitionType } from '../model/types';
import { CSS_EASINGS } from './easing';

// Slide transitions as compositor-friendly WAAPI keyframes on two layers.
// `direction` is the side the new slide comes FROM (PowerPoint semantics).

export const TRANSITIONS: { id: TransitionType; label: string; dir?: boolean; group: 'Subtle' | 'Exciting' | 'Dynamic' }[] = [
  { id: 'none', label: 'None', group: 'Subtle' },
  { id: 'morph', label: 'Morph', group: 'Subtle' },
  { id: 'fade', label: 'Fade', group: 'Subtle' },
  { id: 'fadeBlack', label: 'Fade Through Black', group: 'Subtle' },
  { id: 'push', label: 'Push', dir: true, group: 'Subtle' },
  { id: 'wipe', label: 'Wipe', dir: true, group: 'Subtle' },
  { id: 'split', label: 'Split', dir: true, group: 'Subtle' },
  { id: 'reveal', label: 'Reveal', dir: true, group: 'Subtle' },
  { id: 'cover', label: 'Cover', dir: true, group: 'Subtle' },
  { id: 'uncover', label: 'Uncover', dir: true, group: 'Subtle' },
  { id: 'zoom', label: 'Zoom', group: 'Exciting' },
  { id: 'shape', label: 'Circle', group: 'Exciting' },
  { id: 'dissolve', label: 'Dissolve', group: 'Exciting' },
  { id: 'blinds', label: 'Blinds', dir: true, group: 'Exciting' },
  { id: 'flip', label: 'Flip', dir: true, group: 'Dynamic' },
  { id: 'cube', label: 'Cube', dir: true, group: 'Dynamic' },
  { id: 'swap', label: 'Swap', dir: true, group: 'Dynamic' },
  { id: 'slide', label: 'Slide', dir: true, group: 'Dynamic' },
];

export interface TransitionSpec {
  out: Keyframe[] | null;
  in: Keyframe[] | null;
  easing: string;
  /** Draw the incoming slide below the outgoing one. */
  inBelow?: boolean;
  perspective?: boolean;
  /** Paint black behind both layers. */
  black?: boolean;
}

const vec = (d: Direction): [number, number] => (d === 'left' ? [-1, 0] : d === 'right' ? [1, 0] : d === 'up' ? [0, -1] : [0, 1]);
const pct = (x: number, y: number) => `${x * 100}% ${y * 100}%`;

function blindsPolygon(t: number, horizontal: boolean, bands = 8): string {
  const pts: string[] = [];
  for (let i = 0; i < bands; i++) {
    const a = (i / bands) * 100, b = a + (t * 100) / bands;
    if (horizontal) pts.push(`0% ${a}%`, `100% ${a}%`, `100% ${b}%`, `0% ${b}%`);
    else pts.push(`${a}% 0%`, `${a}% 100%`, `${b}% 100%`, `${b}% 0%`);
  }
  return `polygon(${pts.join(',')})`;
}

export function transitionSpec(type: TransitionType, dir: Direction, easingName = 'smooth'): TransitionSpec {
  const ease = CSS_EASINGS[easingName] || CSS_EASINGS.smooth;
  const [fx, fy] = vec(dir); // incoming comes from this side
  switch (type) {
    case 'fade': return { out: null, in: [{ opacity: 0 }, { opacity: 1 }], easing: 'ease-in-out' };
    case 'fadeBlack': return {
      black: true, easing: 'linear',
      out: [{ opacity: 1 }, { opacity: 0, offset: 0.45 }, { opacity: 0 }],
      in: [{ opacity: 0 }, { opacity: 0, offset: 0.55 }, { opacity: 1 }],
    };
    case 'push': return { easing: ease, out: [{ translate: '0 0' }, { translate: pct(-fx, -fy) }], in: [{ translate: pct(fx, fy) }, { translate: '0 0' }] };
    case 'cover': return { easing: ease, out: [{ opacity: 1 }, { opacity: 0.6 }], in: [{ translate: pct(fx, fy), boxShadow: '0 0 80px rgba(0,0,0,.4)' }, { translate: '0 0', boxShadow: '0 0 80px rgba(0,0,0,0)' }] };
    case 'uncover': return { easing: ease, inBelow: true, out: [{ translate: '0 0' }, { translate: pct(-fx, -fy) }], in: null };
    case 'reveal': return { easing: ease, inBelow: true, black: true, out: [{ translate: '0 0', opacity: 1 }, { translate: pct(-fx * 0.25, -fy * 0.25), opacity: 0 }], in: [{ opacity: 0, translate: pct(fx * 0.12, fy * 0.12) }, { opacity: 1, translate: '0 0' }] };
    case 'wipe': {
      const from = fx < 0 ? 'inset(0 100% 0 0)' : fx > 0 ? 'inset(0 0 0 100%)' : fy < 0 ? 'inset(0 0 100% 0)' : 'inset(100% 0 0 0)';
      return { easing: 'ease-in-out', out: null, in: [{ clipPath: from }, { clipPath: 'inset(0 0 0 0)' }] };
    }
    case 'split': {
      const from = fx !== 0 ? 'inset(0 50% 0 50%)' : 'inset(50% 0 50% 0)';
      return { easing: ease, out: null, in: [{ clipPath: from }, { clipPath: 'inset(0 0 0 0)' }] };
    }
    case 'zoom': return { easing: ease, out: [{ scale: '1', opacity: 1 }, { scale: '1.25', opacity: 0 }], in: [{ scale: '0.72', opacity: 0 }, { scale: '1', opacity: 1 }], black: true };
    case 'shape': return { easing: 'ease-in-out', out: null, in: [{ clipPath: 'circle(0% at 50% 50%)' }, { clipPath: 'circle(71% at 50% 50%)' }] };
    case 'dissolve': return { easing: 'steps(14, end)', out: null, in: [{ opacity: 0 }, { opacity: 1 }] };
    case 'blinds': {
      const h = fy !== 0;
      const frames: Keyframe[] = [0, 0.25, 0.5, 0.75, 1].map((t) => ({ clipPath: blindsPolygon(t, h), offset: t }));
      return { easing: 'ease-in-out', out: null, in: frames };
    }
    case 'flip': {
      const axis = fx !== 0 ? 'y' : 'x';
      const sgn = fx !== 0 ? -fx : fy;
      return {
        perspective: true, black: true, easing: 'linear',
        out: [{ rotate: `${axis} 0deg`, scale: '1' }, { rotate: `${axis} ${90 * sgn}deg`, scale: '0.9', offset: 0.5 }, { rotate: `${axis} ${90 * sgn}deg`, scale: '0.9' }],
        in: [{ rotate: `${axis} ${-90 * sgn}deg`, scale: '0.9' }, { rotate: `${axis} ${-90 * sgn}deg`, scale: '0.9', offset: 0.5 }, { rotate: `${axis} 0deg`, scale: '1' }],
      };
    }
    case 'cube': {
      const axis = fx !== 0 ? 'y' : 'x';
      const s = fx !== 0 ? -fx : fy;
      return {
        perspective: true, black: true, easing: ease,
        out: [{ transformOrigin: originFor(-fx, -fy), rotate: `${axis} 0deg`, translate: '0 0' }, { transformOrigin: originFor(-fx, -fy), rotate: `${axis} ${90 * s}deg`, translate: pct(-fx, -fy) }],
        in: [{ transformOrigin: originFor(fx, fy), rotate: `${axis} ${-90 * s}deg`, translate: pct(fx, fy) }, { transformOrigin: originFor(fx, fy), rotate: `${axis} 0deg`, translate: '0 0' }],
      };
    }
    case 'swap': return {
      easing: ease, black: true,
      out: [{ translate: '0 0', scale: '1', zIndex: 2 }, { translate: pct(-fx * 0.55, -fy * 0.55), scale: '0.78', offset: 0.5, zIndex: 2 }, { translate: '0 0', scale: '0.7', opacity: 0, zIndex: 0 }],
      in: [{ translate: '0 0', scale: '0.7', opacity: 0.3, zIndex: 0 }, { translate: pct(fx * 0.55, fy * 0.55), scale: '0.78', offset: 0.5, zIndex: 3, opacity: 1 }, { translate: '0 0', scale: '1', zIndex: 3 }],
    };
    case 'slide': return { easing: 'cubic-bezier(0.16, 1, 0.3, 1)', out: [{ opacity: 1 }, { opacity: 0.4 }], in: [{ translate: pct(fx, fy) }, { translate: '0 0' }] };
    default: return { out: null, in: null, easing: 'linear' };
  }
}

function originFor(x: number, y: number) {
  if (x < 0) return '0% 50%';
  if (x > 0) return '100% 50%';
  if (y < 0) return '50% 0%';
  return '50% 100%';
}
