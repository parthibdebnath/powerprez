import { Component, type ReactNode } from 'react';

// Keeps a slideshow going if something in it fails: instead of ending the show with an error, the
// player is started again on the slide it was showing. If that slide keeps failing, the show moves
// on to the next one. If it still can't run, a plain safe-mode show takes over (finished slides, no
// animation) so the talk can carry on. The audience sees at most a brief re-draw.

interface Props {
  /** Slide to start on. */
  start: number;
  /** Number of slides, to keep the resume point in range. */
  total: number;
  /** Renders the player starting at `start`; call `track` with each slide index it shows. */
  children: (start: number, key: number, track: (index: number) => void) => ReactNode;
  /** Safe-mode show, starting at `start`. */
  safe?: (start: number) => ReactNode;
}
interface State { key: number; start: number; error: boolean; safe: boolean; dead?: boolean }

export class ShowGuard extends Component<Props, State> {
  state: State = { key: 0, start: this.props.start, error: false, safe: false };
  private at = this.props.start;
  private recent: { t: number; at: number }[] = [];
  private track = (i: number) => { this.at = i; };

  static getDerivedStateFromError(): Partial<State> { return { error: true }; }

  componentDidCatch(error: Error) {
    console.error('[slideshow] recovered from', error);
    if (this.state.safe) { this.setState({ dead: true, error: false }); return; }
    const now = Date.now();
    this.recent = this.recent.filter((r) => now - r.t < 10000);
    this.recent.push({ t: now, at: this.at });
    // the same slide failing again and again: skip it; failing everywhere (or on the last slide): safe mode
    const again = this.recent.filter((r) => r.at === this.at).length >= 3;
    const last = this.at >= this.props.total - 1;
    if ((again && last) || this.recent.length >= 8) {
      console.error('[slideshow] switching to safe mode');
      this.setState({ safe: true, start: this.at, error: false });
      return;
    }
    const next = Math.max(0, Math.min(this.props.total - 1, again ? this.at + 1 : this.at));
    this.at = next;
    this.setState((s) => ({ key: s.key + 1, start: next, error: false }));
  }

  render() {
    if (this.state.error) return null;
    if (this.state.dead) return <div className="player-end">The slideshow couldn't continue. Press Esc to exit.</div>;
    if (this.state.safe) return this.props.safe ? this.props.safe(this.state.start) : null;
    return this.props.children(this.state.start, this.state.key, this.track);
  }
}
