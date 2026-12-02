// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { SoundBoard, slideSounds } from '../engine/sounds';
import { sanitizeDeck } from '../render/sanitize';
import type { Slide, Sound } from '../model/types';

// Media can't really play here: record play/pause calls instead.
let plays: { src: string; volume: number; loop: boolean }[] = [];
let pauses = 0;
beforeEach(() => {
  plays = []; pauses = 0;
  vi.useFakeTimers();
  vi.spyOn(HTMLMediaElement.prototype, 'play').mockImplementation(function (this: HTMLMediaElement) { plays.push({ src: this.src, volume: this.volume, loop: this.loop }); return Promise.resolve(); });
  vi.spyOn(HTMLMediaElement.prototype, 'pause').mockImplementation(() => { pauses++; });
});
afterEach(() => { vi.useRealTimers(); vi.restoreAllMocks(); });

const board = () => new SoundBoard((id) => `blob:test/${id}`, async () => null);
const snd = (p: Partial<Sound> = {}): Sound => ({ assetId: 'a1', name: 'Ding', ...p });

describe('SoundBoard', () => {
  it('plays a clip at its moment, with its volume and delay', () => {
    const b = board();
    b.play(snd({ volume: 0.4, delay: 200 }), 's1', 300);
    vi.advanceTimersByTime(499);
    expect(plays).toHaveLength(0);
    vi.advanceTimersByTime(1);
    expect(plays).toHaveLength(1);
    expect(plays[0].src).toBe('blob:test/a1');
    expect(plays[0].volume).toBeCloseTo(0.4);
    expect(plays[0].loop).toBe(false);
  });
  it('the same clip can play twice at once (overlapping builds)', () => {
    const b = board();
    b.play(snd(), 's1', 0);
    vi.advanceTimersByTime(0);
    b.play(snd(), 's1', 0);
    vi.advanceTimersByTime(0);
    expect(plays).toHaveLength(2);
  });
  it('leaving a slide cancels its clips that have not started and stops its loops; others play on', () => {
    const b = board();
    b.play(snd({ assetId: 'loop', loop: true }), 's1', 0);
    b.play(snd({ assetId: 'once' }), 's1', 0);
    b.play(snd({ assetId: 'later' }), 's1', 5000);
    b.play(snd({ assetId: 'other' }), 's2', 5000);
    vi.advanceTimersByTime(10);
    expect(b.active).toEqual({ playing: 2, pending: 2 });
    b.leave('s1');
    expect(pauses).toBe(1); // only the loop
    expect(b.active).toEqual({ playing: 1, pending: 1 });
    vi.advanceTimersByTime(6000);
    expect(plays.map((p) => p.src.split('/').pop())).toEqual(['loop', 'once', 'other']);
  });
  it('dispose (end of the show) stops everything', () => {
    const b = board();
    b.play(snd(), 's1', 0);
    b.play(snd({ assetId: 'b' }), 's1', 1000);
    vi.advanceTimersByTime(10);
    b.dispose();
    vi.advanceTimersByTime(2000);
    expect(plays).toHaveLength(1);
    expect(pauses).toBe(1);
    expect(b.active).toEqual({ playing: 0, pending: 0 });
  });
  it('a clip that is not loaded yet is loaded and then played', async () => {
    let ready = false;
    const b = new SoundBoard((id) => (ready ? `blob:test/${id}` : null), async (id) => { ready = true; return `blob:test/${id}`; });
    b.play(snd(), 's1', 0);
    vi.advanceTimersByTime(0);
    await vi.runAllTimersAsync();
    expect(plays).toHaveLength(1);
  });
});

describe('sounds in the deck', () => {
  it('slideSounds lists the transition and build clips', () => {
    const s = { transition: { sound: snd({ assetId: 't' }) }, animations: [{ sound: snd({ assetId: 'x' }) }, { sound: null }, {}] } as unknown as Slide;
    expect(slideSounds(s).map((x) => x.assetId)).toEqual(['t', 'x']);
  });
  it('published decks keep only well-formed sound settings', () => {
    const d = sanitizeDeck({ slides: [{ transition: { sound: { assetId: 'abc', volume: 7, when: 'weird', delay: -5, loop: 'yes', onplay: 'x' } }, animations: [{ sound: { volume: 1 } }, { sound: 'bad' }] }] }) as unknown as { slides: { transition: { sound: unknown }; animations: { sound: unknown }[] }[] };
    expect(d.slides[0].transition.sound).toEqual({ assetId: 'abc', name: undefined, volume: 1, when: 'with', delay: 0, loop: false });
    expect(d.slides[0].animations[0].sound).toBeNull();
    expect(d.slides[0].animations[1].sound).toBeNull();
  });
});
