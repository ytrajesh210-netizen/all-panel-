import React, { useRef, useState } from 'react';
import {
  ArrowLeft,
  ExternalLink,
  Globe,
  MoreVertical,
  Plus,
  RotateCcw,
  Trash2,
  X,
} from 'lucide-react';
import { SavedWebsite } from '../types';
import { extractDomainLabel } from '../utils/storage';

interface AppHubViewProps {
  websites: SavedWebsite[];
  onAddWebsite: (name: string, url: string) => void;
  onRemoveWebsite: (id: string) => void;
  onRestoreStarters: () => void;
}

export const AppHubView: React.FC<AppHubViewProps> = ({
  websites,
  onAddWebsite,
  onRemoveWebsite,
  onRestoreStarters,
}) => {
  const [showAddDialog, setShowAddDialog] = useState(false);
  const [siteName, setSiteName] = useState('');
  const [siteUrl, setSiteUrl] = useState('');
  const [urlError, setUrlError] = useState<string | null>(null);
  const [menuOpenId, setMenuOpenId] = useState<string | null>(null);
  const [activeWebSite, setActiveWebSite] = useState<SavedWebsite | null>(null);
  const [webReloadTick, setWebReloadTick] = useState(0);
  const [iframeHistory, setIframeHistory] = useState<string[]>([]);
  const longPressTimer = useRef<number | null>(null);

  const handleOpenSite = (site: SavedWebsite) => {
    setMenuOpenId(null);
    setActiveWebSite(site);
    setIframeHistory([site.url]);
    setWebReloadTick(0);
  };

  const handleCreateWebsite = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmedUrl = siteUrl.trim();
    if (!trimmedUrl || !trimmedUrl.includes('.')) {
      setUrlError('Enter a valid website address');
      return;
    }
    onAddWebsite(siteName.trim() || extractDomainLabel(trimmedUrl), trimmedUrl);
    setSiteName('');
    setSiteUrl('');
    setUrlError(null);
    setShowAddDialog(false);
  };

  const startLongPress = (id: string) => {
    longPressTimer.current = window.setTimeout(() => {
      setMenuOpenId(id);
    }, 450);
  };

  const cancelLongPress = () => {
    if (longPressTimer.current !== null) {
      window.clearTimeout(longPressTimer.current);
      longPressTimer.current = null;
    }
  };

  return (
    <div className="flex flex-col h-full">
      <div className="flex items-center justify-between gap-3 px-4 pt-4 pb-3">
        <div>
          <h2 className="text-xl font-bold tracking-tight text-slate-900 dark:text-slate-100">
            App Hub
          </h2>
          <p className="text-xs text-slate-500 dark:text-slate-400 tabular-nums">
            {websites.length} saved mini-apps · Tap to launch, long-press to manage
          </p>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          {websites.length < 3 && (
            <button
              type="button"
              onClick={onRestoreStarters}
              className="min-h-[44px] px-3 rounded-xl text-xs font-medium text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors whitespace-nowrap shrink-0"
            >
              Restore Starters
            </button>
          )}
          <button
            type="button"
            onClick={() => setShowAddDialog(true)}
            className="min-h-[44px] px-4 py-2 rounded-2xl bg-[#1A56DB] hover:bg-[#1648B8] text-white text-xs font-semibold inline-flex items-center gap-1.5 shadow-sm transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Plus className="w-4 h-4" />
            Add Website
          </button>
        </div>
      </div>

      {websites.length === 0 ? (
        <div className="flex-1 flex flex-col items-center justify-center p-8 text-center">
          <div className="w-12 h-12 rounded-2xl bg-blue-50 dark:bg-blue-950/50 text-[#1A56DB] dark:text-[#93B4FF] flex items-center justify-center mb-3">
            <Globe className="w-6 h-6" />
          </div>
          <p className="text-base font-semibold text-slate-900 dark:text-slate-100">
            No websites saved yet
          </p>
          <p className="text-sm text-slate-500 dark:text-slate-400 mt-1 max-w-xs">
            Add any website to launch it as a mini-app card or restore the 3 starter sites.
          </p>
          <div className="flex items-center gap-3 mt-4">
            <button
              type="button"
              onClick={onRestoreStarters}
              className="min-h-[44px] px-4 py-2 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 whitespace-nowrap"
            >
              Restore Starters
            </button>
            <button
              type="button"
              onClick={() => setShowAddDialog(true)}
              className="min-h-[44px] px-4 py-2 rounded-xl bg-[#1A56DB] text-white text-xs font-semibold whitespace-nowrap"
            >
              Add Website
            </button>
          </div>
        </div>
      ) : (
        <div className="flex-1 overflow-y-auto px-4 pb-6">
          <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
            {websites.map((site) => {
              const domain = extractDomainLabel(site.url);
              const initial = site.name.trim().charAt(0).toUpperCase() || 'W';
              const isMenuOpen = menuOpenId === site.id;

              return (
                <div
                  key={site.id}
                  onPointerDown={() => startLongPress(site.id)}
                  onPointerUp={cancelLongPress}
                  onPointerLeave={cancelLongPress}
                  className="relative group rounded-2xl bg-white dark:bg-[#171E2C] border border-slate-200/80 dark:border-slate-800 p-4 flex flex-col justify-between transition-transform active:scale-[0.98] hover:border-slate-300 dark:hover:border-slate-700"
                >
                  <div className="flex items-start justify-between gap-2">
                    <button
                      type="button"
                      onClick={() => handleOpenSite(site)}
                      className="w-12 h-12 rounded-2xl flex items-center justify-center text-lg font-bold shrink-0 cursor-pointer"
                      style={{
                        backgroundColor: `${site.accentColor}22`,
                        color: site.accentColor,
                      }}
                      aria-label={`Open ${site.name}`}
                    >
                      {initial}
                    </button>

                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        setMenuOpenId(isMenuOpen ? null : site.id);
                      }}
                      className="min-w-[36px] min-h-[36px] rounded-xl flex items-center justify-center text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors cursor-pointer"
                      aria-label={`Options for ${site.name}`}
                    >
                      <MoreVertical className="w-4 h-4" />
                    </button>
                  </div>

                  <button
                    type="button"
                    onClick={() => handleOpenSite(site)}
                    className="mt-3 text-left cursor-pointer"
                  >
                    <div className="text-sm font-semibold text-slate-900 dark:text-slate-100 truncate">
                      {site.name}
                    </div>
                    <div className="text-xs text-slate-500 dark:text-slate-400 truncate mt-0.5">
                      {domain}
                    </div>
                  </button>

                  {isMenuOpen && (
                    <div className="absolute right-3 top-12 z-20 w-36 rounded-xl bg-white dark:bg-[#212B3D] border border-slate-200 dark:border-slate-700 shadow-lg py-1">
                      <button
                        type="button"
                        onClick={() => handleOpenSite(site)}
                        className="w-full px-3 py-2 text-left text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-700/60 flex items-center gap-2 cursor-pointer"
                      >
                        <ExternalLink className="w-3.5 h-3.5" />
                        Open
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setMenuOpenId(null);
                          onRemoveWebsite(site.id);
                        }}
                        className="w-full px-3 py-2 text-left text-xs font-medium text-red-600 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-950/40 flex items-center gap-2 cursor-pointer"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                        Remove
                      </button>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </div>
      )}

      {showAddDialog && (
        <div className="fixed inset-0 z-50 bg-black/50 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="w-full max-w-sm rounded-3xl bg-white dark:bg-[#171E2C] border border-slate-200 dark:border-slate-800 p-6 shadow-xl">
            <h3 className="text-lg font-bold text-slate-900 dark:text-slate-100">Add Website</h3>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
              Save a site to your App Hub launcher. https:// is added automatically if omitted.
            </p>
            <form onSubmit={handleCreateWebsite} className="mt-4 space-y-3">
              <div>
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                  Website Name
                </label>
                <input
                  type="text"
                  value={siteName}
                  onChange={(e) => setSiteName(e.target.value)}
                  placeholder="e.g. Hacker News"
                  className="w-full min-h-[44px] px-3.5 rounded-xl bg-slate-50 dark:bg-[#0F141E] border border-slate-200 dark:border-slate-700 text-sm text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-[#1A56DB]"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                  Website URL
                </label>
                <input
                  type="text"
                  value={siteUrl}
                  onChange={(e) => {
                    setSiteUrl(e.target.value);
                    setUrlError(null);
                  }}
                  placeholder="news.ycombinator.com"
                  className="w-full min-h-[44px] px-3.5 rounded-xl bg-slate-50 dark:bg-[#0F141E] border border-slate-200 dark:border-slate-700 text-sm text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-[#1A56DB]"
                />
                {urlError && (
                  <p className="text-xs text-red-600 dark:text-red-400 mt-1">{urlError}</p>
                )}
              </div>
              <div className="flex items-center justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => {
                    setShowAddDialog(false);
                    setUrlError(null);
                  }}
                  className="min-h-[44px] px-4 rounded-xl text-xs font-medium text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="min-h-[44px] px-5 rounded-xl bg-[#1A56DB] hover:bg-[#1648B8] text-white text-xs font-semibold cursor-pointer"
                >
                  Save
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {activeWebSite && (
        <div className="fixed inset-0 z-50 bg-white dark:bg-[#0F141E] flex flex-col">
          <div className="h-14 px-2 border-b border-slate-200 dark:border-slate-800 bg-white dark:bg-[#171E2C] flex items-center justify-between gap-2 shrink-0">
            <div className="flex items-center gap-1 min-w-0">
              <button
                type="button"
                onClick={() => {
                  if (iframeHistory.length > 1) {
                    setIframeHistory((prev) => prev.slice(0, -1));
                  } else {
                    setActiveWebSite(null);
                  }
                }}
                className="min-w-[44px] min-h-[44px] rounded-xl flex items-center justify-center text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                aria-label="Back"
              >
                <ArrowLeft className="w-5 h-5" />
              </button>
              <div className="min-w-0">
                <div className="text-sm font-semibold text-slate-900 dark:text-slate-100 truncate">
                  {activeWebSite.name}
                </div>
                <div className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                  {activeWebSite.url}
                </div>
              </div>
            </div>

            <div className="flex items-center gap-1 shrink-0">
              <button
                type="button"
                onClick={() => setWebReloadTick((n) => n + 1)}
                className="min-w-[44px] min-h-[44px] rounded-xl flex items-center justify-center text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                aria-label="Reload"
                title="Reload"
              >
                <RotateCcw className="w-4 h-4" />
              </button>
              <a
                href={activeWebSite.url}
                target="_blank"
                rel="noopener noreferrer"
                className="min-w-[44px] min-h-[44px] rounded-xl flex items-center justify-center text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800"
                aria-label="Open in External Browser"
                title="Open in External Browser"
              >
                <ExternalLink className="w-4 h-4" />
              </a>
              <button
                type="button"
                onClick={() => setActiveWebSite(null)}
                className="min-w-[44px] min-h-[44px] rounded-xl flex items-center justify-center text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                aria-label="Close"
                title="Close"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
          </div>

          <div className="px-4 py-2 bg-slate-50 dark:bg-[#171E2C]/60 border-b border-slate-200/70 dark:border-slate-800 flex items-center justify-between gap-3 text-xs text-slate-600 dark:text-slate-400">
            <span>
              In the native Android app this loads inside Android WebView; some sites restrict browser iframe embedding.
            </span>
            <a
              href={activeWebSite.url}
              target="_blank"
              rel="noopener noreferrer"
              className="font-semibold text-[#1A56DB] dark:text-[#93B4FF] whitespace-nowrap shrink-0 hover:underline"
            >
              Open External
            </a>
          </div>

          <iframe
            key={`${activeWebSite.id}-${webReloadTick}`}
            src={activeWebSite.url}
            title={activeWebSite.name}
            className="flex-1 w-full bg-white border-0"
            sandbox="allow-scripts allow-same-origin allow-forms allow-popups"
          />
        </div>
      )}
    </div>
  );
};
