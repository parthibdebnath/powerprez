import { Component, type ReactNode } from 'react';

// Contains a failure to one region of the UI. The document is autosaved, so
// "Try Again" simply remounts the region from the current state.
export class ErrorBoundary extends Component<{ children: ReactNode; label?: string; compact?: boolean }, { error: Error | null; n: number }> {
  state = { error: null as Error | null, n: 0 };
  static getDerivedStateFromError(error: Error) { return { error }; }
  componentDidCatch(error: Error) { console.error(`[${this.props.label || 'ui'}]`, error); }
  render() {
    if (!this.state.error) return <div key={this.state.n} style={{ display: 'contents' }}>{this.props.children}</div>;
    return (
      <div className={'error-box' + (this.props.compact ? ' compact' : '')}>
        <div className="error-title">Something went wrong{this.props.label ? ` in the ${this.props.label}` : ''}.</div>
        <div className="error-msg">Your work is saved. {this.state.error.message}</div>
        <button className="btn" onClick={() => this.setState((s) => ({ error: null, n: s.n + 1 }))}>Try Again</button>
      </div>
    );
  }
}
