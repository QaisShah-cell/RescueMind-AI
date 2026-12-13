import React from 'react';
import { AlertTriangle, RefreshCw, Home } from 'lucide-react';

export default class ErrorBoundary extends React.Component {
  constructor(props) {
    super(props);
    this.state = { hasError: false, message: '' };
  }

  static getDerivedStateFromError(error) {
    return {
      hasError: true,
      message: error?.message || 'An unexpected rendering error occurred.',
    };
  }

  componentDidCatch(error, info) {
    console.error('RescueMind UI ErrorBoundary:', error, info);
  }

  render() {
    if (!this.state.hasError) return this.props.children;
    return (
      <div className="min-h-screen flex items-center justify-center p-6 bg-slate-50 dark:bg-[#05070c] text-slate-900 dark:text-slate-100">
        <div className="max-w-md w-full rm-surface rounded-2xl p-7 space-y-5 text-center">
          <div className="w-12 h-12 mx-auto rounded-2xl bg-rose-500/15 border border-rose-500/30 flex items-center justify-center text-rose-500 dark:text-rose-400">
            <AlertTriangle className="w-6 h-6" />
          </div>
          <div className="space-y-1.5">
            <h1 className="text-lg font-bold">View failed to render</h1>
            <p className="text-xs text-slate-600 dark:text-slate-400 leading-relaxed">
              {this.state.message}
            </p>
          </div>
          <div className="flex items-center justify-center gap-2.5 pt-1">
            <button
              onClick={() => window.location.reload()}
              className="px-4 py-2.5 rounded-xl bg-slate-900 dark:bg-white text-white dark:text-slate-950 text-xs font-semibold flex items-center gap-1.5 hover:opacity-90 transition"
            >
              <RefreshCw className="w-3.5 h-3.5" /> Reload Page
            </button>
            <a
              href="/"
              className="px-4 py-2.5 rounded-xl border border-slate-300 dark:border-white/15 text-xs font-semibold flex items-center gap-1.5 hover:bg-slate-100 dark:hover:bg-white/5 transition"
            >
              <Home className="w-3.5 h-3.5" /> Home
            </a>
          </div>
        </div>
      </div>
    );
  }
}
