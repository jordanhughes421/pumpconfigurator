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
      <div role="alert" className="max-w-xl mx-auto mt-10 p-5 border border-zinc-800 rounded-lg bg-zinc-900">
        <h2 className="text-lg font-semibold text-zinc-100">This screen ran into a problem</h2>
        <p className="text-sm text-zinc-400 mt-2">
          Your saved work is safe. The problem has been reported so it can be fixed. Try again, or go to another screen from the menu above.
        </p>
        <div className="mt-4 flex flex-wrap gap-2">
          <button type="button" onClick={() => this.setState({ error: null })} className="px-3 py-1.5 bg-blue-600 text-white text-sm rounded hover:bg-blue-500">Try again</button>
          <button type="button" onClick={() => window.location.reload()} className="px-3 py-1.5 bg-zinc-800 text-zinc-300 text-sm rounded hover:bg-zinc-700">Reload the page</button>
          <a href="/" className="px-3 py-1.5 bg-zinc-800 text-zinc-300 text-sm rounded hover:bg-zinc-700">Go to projects</a>
        </div>
        <details className="mt-4 text-xs text-zinc-500">
          <summary className="cursor-pointer hover:text-zinc-300">What went wrong</summary>
          <p className="mt-1 font-mono break-words">{this.state.error.message || 'Unknown error'}</p>
        </details>
      </div>
    );
  }
}
