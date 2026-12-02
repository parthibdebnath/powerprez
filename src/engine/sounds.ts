// Sound clips on builds and transitions, played by the slideshow.
//
// Each Player owns one SoundBoard. A clip is scheduled for a moment relative to "now" (the start
// of its build or transition, or its end for "after") and belongs to a slide: leaving that slide
// cancels clips that haven't started yet and stops looping ones; other clips play to their end,
// like a sound effect would. Ending the slideshow stops everything.
//
// Audio is decoded ahead: when a slide comes up, the clips it (and the next slide) can play are
// warmed up, so a click plays its sound without a loading delay.
import type { Slide, Sound } from '../model/types';
import { assetUrlSync, loadAssetUrl } from '../io/db';

interface Playing { el: HTMLAudioElement; slideId: string; loop: boolean }
interface Pending { timer: ReturnType<typeof setTimeout>; slideId: string }

/** Every clip a slide can play (its transition's and its builds'). */
export function slideSounds(slide: Slide): Sound[] {
  const out: Sound[] = [];
  if (slide.transition.sound?.assetId) out.push(slide.transition.sound);
  for (const a of slide.animations) if (a.sound?.assetId) out.push(a.sound);
  return out;
}

export const soundVolume = (s: Sound) => Math.max(0, Math.min(1, s.volume ?? 1));

export class SoundBoard {
  private playing: Playing[] = [];
  private pending: Pending[] = [];
  /** One idle, loaded element per clip, ready to play at once. */
  private warm = new Map<string, HTMLAudioElement>();
  private disposed = false;

  constructor(
    private readonly url: (assetId: string) => string | null = assetUrlSync,
    private readonly load: (assetId: string) => Promise<string | null> = loadAssetUrl,
  ) {}

  /** Load the clips these slides can play, so they start without delay. */
  prepare(slides: (Slide | null | undefined)[]) {
    if (this.disposed) return;
    for (const s of slides) if (s) for (const snd of slideSounds(s)) this.warmUp(snd.assetId);
  }

  private warmUp(assetId: string): HTMLAudioElement | null {
    const hit = this.warm.get(assetId);
    if (hit) return hit;
    const src = this.url(assetId);
    if (typeof Audio === 'undefined') return null;
    // Not loaded from storage yet: load it (the next play, or this one once loaded, uses it).
    if (!src) { void this.load(assetId).then((u) => { if (u && !this.disposed) this.warmUp(assetId); }); return null; }
    const el = new Audio();
    el.preload = 'auto';
    el.src = src;
    this.warm.set(assetId, el);
    return el;
  }

  /** Play `sound` for `slideId`, `offset` ms from now (before its own delay). */
  play(sound: Sound | null | undefined, slideId: string, offset = 0) {
    if (this.disposed || !sound?.assetId) return;
    const wait = Math.max(0, offset + Math.max(0, sound.delay ?? 0));
    const go = () => {
      this.pending = this.pending.filter((p) => p.timer !== timer);
      this.start(sound, slideId);
    };
    const timer = setTimeout(go, wait);
    this.pending.push({ timer, slideId });
  }

  private start(sound: Sound, slideId: string) {
    if (this.disposed) return;
    let el = this.warm.get(sound.assetId) ?? this.warmUp(sound.assetId);
    if (!el) {
      void this.load(sound.assetId).then((u) => { if (u && !this.disposed && this.warmUp(sound.assetId)) this.start(sound, slideId); });
      return;
    }
    // The warm element is handed over; a fresh one is warmed for the next time.
    this.warm.delete(sound.assetId);
    if (!el.paused && !el.ended) el = el.cloneNode(true) as HTMLAudioElement;
    el.volume = soundVolume(sound);
    el.loop = !!sound.loop;
    try { el.currentTime = 0; } catch { /* not loaded yet */ }
    const rec: Playing = { el, slideId, loop: !!sound.loop };
    this.playing.push(rec);
    el.onended = () => { this.playing = this.playing.filter((p) => p !== rec); };
    el.play().catch(() => { this.playing = this.playing.filter((p) => p !== rec); });
    this.warmUp(sound.assetId);
  }

  /** The slideshow moved off `slideId` (or to a different slide than it): cancel its clips that
   *  haven't started and stop its loops. */
  leave(slideId: string) {
    for (const p of this.pending) if (p.slideId === slideId) clearTimeout(p.timer);
    this.pending = this.pending.filter((p) => p.slideId !== slideId);
    for (const p of this.playing) if (p.slideId === slideId && p.loop) p.el.pause();
    this.playing = this.playing.filter((p) => !(p.slideId === slideId && p.loop));
  }

  /** Everything that is or will be playing, for tests. */
  get active() { return { playing: this.playing.length, pending: this.pending.length }; }

  dispose() {
    this.disposed = true;
    for (const p of this.pending) clearTimeout(p.timer);
    for (const p of this.playing) p.el.pause();
    this.pending = []; this.playing = [];
    for (const el of this.warm.values()) el.removeAttribute('src');
    this.warm.clear();
  }
}
