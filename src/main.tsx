import React from 'react';
import {createRoot} from 'react-dom/client';
import App from './App.tsx';
import './index.css';

interface ErrorBoundaryState {
  errorMessage: string | null;
}

class AppErrorBoundary extends React.Component<
  {children: React.ReactNode},
  ErrorBoundaryState
> {
  state: ErrorBoundaryState = {errorMessage: null};

  static getDerivedStateFromError(error: unknown): ErrorBoundaryState {
    const msg = error instanceof Error ? error.message : String(error || 'Unexpected error');
    return {errorMessage: msg};
  }

  private handleResetAndReload = async () => {
    try {
      if ('serviceWorker' in navigator) {
        const regs = await navigator.serviceWorker.getRegistrations();
        await Promise.all(regs.map((r) => r.unregister()));
      }
      if ('caches' in window) {
        const keys = await caches.keys();
        await Promise.all(keys.map((k) => caches.delete(k)));
      }
    } catch {
      // Ignore cleanup failures
    }
    window.location.replace(`${window.location.pathname}?v=${Date.now()}`);
  };

  render() {
    if (this.state.errorMessage) {
      return (
        <div className="min-h-screen bg-[#0A0C10] text-slate-100 flex items-center justify-center p-6">
          <div className="w-full max-w-sm rounded-2xl bg-[#14171F] border border-[#282E3D] p-5 text-center space-y-3">
            <h2 className="text-base font-bold text-white">Mexi hit a display error</h2>
            <p className="text-xs text-slate-400 break-words">{this.state.errorMessage}</p>
            <button
              type="button"
              onClick={this.handleResetAndReload}
              className="w-full min-h-[42px] rounded-xl bg-violet-600 hover:bg-violet-500 text-white text-xs font-semibold cursor-pointer"
            >
              Reload Mexi
            </button>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}

try {
  sessionStorage.removeItem('mexi_sw_recover_v1');
} catch {
  // Ignore sessionStorage access issues
}

if ('serviceWorker' in navigator && import.meta.env.PROD) {
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('./sw.js').catch(() => {
      // Ignore registration failure on unsupported WebView contexts
    });
  });
}

createRoot(document.getElementById('root')!).render(
  <AppErrorBoundary>
    <App />
  </AppErrorBoundary>
);
