import { create } from 'zustand';

export interface UIState {
  share: boolean;
  printing: boolean;
  shortcuts: boolean;
  playing: { start: number; presenter: boolean } | null;
  appearance: 'system' | 'light' | 'dark';
  addSlideMenu: boolean;
  find: boolean;
  grid: boolean;
  snapGrid: boolean;
  /** Show objects that sit (partly) off the slide, dimmed, on the canvas around it. */
  offSlide: boolean;
}

const saved = (localStorage.getItem('pp.appearance') as UIState['appearance']) || 'system';

export const useUI = create<UIState>(() => ({
  share: false, printing: false, shortcuts: false, playing: null, appearance: saved, addSlideMenu: false, find: false,
  grid: localStorage.getItem('pp.grid') === '1', snapGrid: localStorage.getItem('pp.snapGrid') === '1',
  offSlide: localStorage.getItem('pp.offSlide') !== '0',
}));

export function setAppearance(a: UIState['appearance']) {
  localStorage.setItem('pp.appearance', a);
  useUI.setState({ appearance: a });
  applyAppearance(a);
}

export function setGrid(k: 'grid' | 'snapGrid' | 'offSlide', v: boolean) {
  localStorage.setItem('pp.' + k, v ? '1' : '0');
  useUI.setState({ [k]: v } as Partial<UIState>);
}

export const GRID = 40;

export function applyAppearance(a: UIState['appearance']) {
  const r = document.documentElement.classList;
  r.toggle('theme-dark', a === 'dark');
  r.toggle('theme-light', a === 'light');
}
applyAppearance(saved);
