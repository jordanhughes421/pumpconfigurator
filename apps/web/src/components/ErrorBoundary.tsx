import { Component, type ErrorInfo, type ReactNode } from 'react';
import { reportError } from '../lib/errorReporting';

interface Props { children: ReactNode; /** Changing this (the page address) clears the error, so moving to another screen works. */ resetKey: string }
interface State { error: Error | null }

/** Catches a screen that crashed while drawing: reports it and offers a way on, so the rest of the app stays usable. */
export class ErrorBoundary extends Component<Props, State> {
  state: State = { error: null };

  static getDerivedStateFromError(error: Error): State { return { error }; }

  componentDidCatch(error: Error, info: ErrorInfo) {
    reportError(error, info.componentStack ? `Component stack:${info.componentStack.split('\n').slice(0, 8).join('\n')}` : undefined);
  }

  componentDidUpdate(prev: Props) {
    if (this.state.error && prev.resetKey !== this.props.resetKey) this.setState({ error: null });
  }

  render() {
    if (!this.state.error) return this.props.children;
    return (
      <div role="alert" className="max-w-xl mx-auto mt-10 p-5 border border-line rounded-lg bg-white">
        <h2 className="text-lg font-semibold text-ink">This screen ran into a problem</h2>
        <p className="text-sm text-ink-muted mt-2">
          Your saved work is safe. The problem has been reported so it can be fixed. Try again, or go to another screen from the menu above.
        </p>
        <div className="mt-4 flex flex-wrap gap-2">
          <button type="button" onClick={() => this.setState({ error: null })} className="px-3 py-1.5 bg-brand text-white text-sm rounded hover:bg-brand-dark">Try again</button>
          <button type="button" onClick={() => window.location.reload()} className="px-3 py-1.5 bg-tone text-ink-soft text-sm rounded hover:bg-tone-strong">Reload the page</button>
          <a href="/" className="px-3 py-1.5 bg-tone text-ink-soft text-sm rounded hover:bg-tone-strong">Go to projects</a>
        </div>
        <details className="mt-4 text-xs text-ink-muted">
          <summary className="cursor-pointer hover:text-ink-soft">What went wrong</summary>
          <p className="mt-1 tabular-nums break-words">{this.state.error.message || 'Unknown error'}</p>
        </details>
      </div>
    );
  }
}
