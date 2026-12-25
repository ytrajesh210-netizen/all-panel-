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

const AUTO_UPDATE_KEY = 'mexi_auto_upd_ver_v1';

function extractEntryScriptFileFromDoc(): string | null {
  const scripts = Array.from(document.querySelectorAll('script[type="module"][src]'));
  for (const script of scripts) {
    const src = script.getAttribute('src') || '';
    const match = src.match(/\/assets\/([A-Za-z0-9._-]+\.js)(?:[?#]|$)/);
    if (match?.[1]) return match[1];
  }
  return null;
}

function extractEntryScriptFileFromHtml(html: string): string | null {
  const matches = html.matchAll(/<script\b[^>]*>/gi);
  for (const m of matches) {
    const tag = m[0];
    if (!/\btype\s*=\s*["']?module["']?/i.test(tag)) continue;
    const srcMatch = tag.match(/\bsrc\s*=\s*["']([^"']+)["']/i);
    const src = srcMatch?.[1] || '';
    const fileMatch = src.match(/\/assets\/([A-Za-z0-9._-]+\.js)(?:[?#]|$)/);
    if (fileMatch?.[1]) return fileMatch[1];
  }
  return null;
}

// Clean temporary cache-busting query param added during automatic update reloads
try {
  const url = new URL(window.location.href);
  if (url.searchParams.has('__v')) {
    url.searchParams.delete('__v');
    const clean = `${url.pathname}${url.search}${url.hash}`;
    window.history.replaceState(null, '', clean);
  }
} catch {
  // Ignore URL manipulation failures
}

if (import.meta.env.PROD) {
  const currentEntryFile = extractEntryScriptFileFromDoc();
  if (currentEntryFile) {
    try {
      const rawGuard = sessionStorage.getItem(AUTO_UPDATE_KEY) || '';
      if (rawGuard.split('|')[0] === currentEntryFile) {
        sessionStorage.removeItem(AUTO_UPDATE_KEY);
      }
    } catch {
      // Ignore sessionStorage access issues
    }
  }

  let swReg: ServiceWorkerRegistration | null = null;
  let lastCheckMs = 0;
  let checkInFlight = false;
  let hasReloaded = false;
  const hadController = 'serviceWorker' in navigator && Boolean(navigator.serviceWorker.controller);

  const clearHtmlCaches = async () => {
    if (!('caches' in window)) return;
    try {
      const keys = await caches.keys();
      await Promise.all(
        keys.map(async (k) => {
          const cache = await caches.open(k);
          const reqs = await cache.keys();
          await Promise.all(
            reqs
              .filter((r) => {
                try {
                  const p = new URL(r.url).pathname;
                  return p.endsWith('/') || p.endsWith('.html');
                } catch {
                  return false;
                }
              })
              .map((r) => cache.delete(r))
          );
        })
      );
    } catch {
      // Ignore cache cleanup failure
    }
  };

  const reloadToLatest = (bustCache: boolean) => {
    if (hasReloaded) return;
    hasReloaded = true;
    if (!bustCache) {
      window.location.reload();
      return;
    }
    try {
      const nextUrl = new URL(window.location.href);
      nextUrl.searchParams.set('__v', String(Date.now()));
      window.location.replace(nextUrl.toString());
    } catch {
      window.location.reload();
    }
  };

  const triggerVersionReload = async (latestEntryFile: string) => {
    if (hasReloaded || !latestEntryFile || latestEntryFile === currentEntryFile) return;
    const now = Date.now();
    try {
      const rawGuard = sessionStorage.getItem(AUTO_UPDATE_KEY) || '';
      const [prevTarget, prevTsStr] = rawGuard.split('|');
      const prevTs = Number(prevTsStr || 0);
      if (prevTarget === latestEntryFile && now - prevTs < 25000) return;
      sessionStorage.setItem(AUTO_UPDATE_KEY, `${latestEntryFile}|${now}`);
    } catch {
      // Ignore sessionStorage access issues
    }
    await clearHtmlCaches();
    reloadToLatest(true);
  };

  const checkForUpdates = async (force = false) => {
    if (hasReloaded || checkInFlight || !navigator.onLine) return;
    const now = Date.now();
    if (!force && now - lastCheckMs < 5000) return;
    lastCheckMs = now;
    checkInFlight = true;
    try {
      if (swReg) {
        swReg.update().catch(() => {
          // Ignore update check failure
        });
      }
      if (!currentEntryFile) return;
      const res = await fetch(`./index.html?__upd=${now}`, { cache: 'no-store' });
      if (!res.ok || res.redirected) return;
      const html = await res.text();
      const latestEntryFile = extractEntryScriptFileFromHtml(html);
      if (!latestEntryFile || latestEntryFile === currentEntryFile) return;
      await triggerVersionReload(latestEntryFile);
    } catch {
      // Offline or transient network error
    } finally {
      checkInFlight = false;
    }
  };

  if ('serviceWorker' in navigator) {
    navigator.serviceWorker.addEventListener('controllerchange', () => {
      if (hadController) {
        reloadToLatest(true);
      }
    });

    navigator.serviceWorker.addEventListener('message', (event) => {
      const data = event.data as { type?: string; entryFile?: string } | null;
      if (data?.type === 'MEXI_HTML_UPDATED' && data.entryFile) {
        void triggerVersionReload(data.entryFile);
      }
    });

    window.addEventListener('load', () => {
      navigator.serviceWorker
        .register('./sw.js', { updateViaCache: 'none' })
        .then((reg) => {
          swReg = reg;
          reg.update().catch(() => {
            // Ignore update check failure
          });
        })
        .catch(() => {
          // Ignore registration failure on unsupported WebView contexts
        });

      window.setTimeout(() => {
        void checkForUpdates(true);
      }, 600);
    });
  } else {
    window.addEventListener('load', () => {
      window.setTimeout(() => {
        void checkForUpdates(true);
      }, 600);
    });
  }

  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') {
      void checkForUpdates(true);
    }
  });
  window.addEventListener('online', () => {
    void checkForUpdates(true);
  });
  window.addEventListener('mexi:shell-resume', () => {
    void checkForUpdates(true);
  });
}

createRoot(document.getElementById('root')!).render(
  <AppErrorBoundary>
    <App />
  </AppErrorBoundary>
);
