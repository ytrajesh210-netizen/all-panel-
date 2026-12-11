import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  ChevronLeft,
  ExternalLink,
  Plus,
  RotateCcw,
  Search,
  ShieldCheck,
  Trash2,
  X,
} from 'lucide-react';
import { AppTier, SavedWebsite } from '../types';
import { extractDomainLabel } from '../utils/storage';
import { AdminPanelModal } from './AdminPanelModal';

interface AppHubViewProps {
  websites: SavedWebsite[];
  cloudApps: SavedWebsite[];
  isOwner: boolean;
  ownerEmail: string;
  onAddWebsite: (name: string, url: string, tier: AppTier) => void;
  onRemoveWebsite: (id: string) => void;
  onRestoreStarters: () => void;
}

export const AppHubView: React.FC<AppHubViewProps> = ({
  websites,
  cloudApps,
  isOwner,
  ownerEmail,
  onAddWebsite,
  onRemoveWebsite,
  onRestoreStarters,
}) => {
  const [searchQuery, setSearchQuery] = useState('');
  const [showAddDialog, setShowAddDialog] = useState(false);
  const [showAdminPanel, setShowAdminPanel] = useState(false);
  const [siteName, setSiteName] = useState('');
  const [siteUrl, setSiteUrl] = useState('');
  const [siteTier, setSiteTier] = useState<AppTier>('free');
  const [urlError, setUrlError] = useState<string | null>(null);
  const [menuOpenId, setMenuOpenId] = useState<string | null>(null);
  const [activeWebSite, setActiveWebSite] = useState<SavedWebsite | null>(null);
  const [webLoading, setWebLoading] = useState(false);
  const [edgeSwipePull, setEdgeSwipePull] = useState(0);
  const pushedHistoryRef = useRef(false);
  const edgeSwipeStart = useRef<{ x: number; side: 'left' | 'right' } | null>(null);
  const longPressTimer = useRef<number | null>(null);

  const normalizedQuery = searchQuery.trim().toLowerCase();
  const filteredWebsites = normalizedQuery
    ? websites.filter(
        (site) =>
          site.name.toLowerCase().includes(normalizedQuery) ||
          extractDomainLabel(site.url).toLowerCase().includes(normalizedQuery)
      )
    : websites;

  const freeApps = filteredWebsites.filter((site) => site.tier === 'free');
  const paidApps = filteredWebsites.filter((site) => site.tier === 'paid');

  const closeWebView = useCallback(() => {
    setActiveWebSite(null);
    if (pushedHistoryRef.current) {
      pushedHistoryRef.current = false;
      window.history.back();
    }
  }, []);

  useEffect(() => {
    if (!activeWebSite) return;

    const handlePopState = () => {
      pushedHistoryRef.current = false;
      setActiveWebSite(null);
    };
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        closeWebView();
      }
    };

    window.addEventListener('popstate', handlePopState);
    window.addEventListener('keydown', handleKeyDown);
    return () => {
      window.removeEventListener('popstate', handlePopState);
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [activeWebSite, closeWebView]);

  const handleOpenSite = (site: SavedWebsite) => {
    setMenuOpenId(null);
    if (window.MexiNative?.openWebsite) {
      window.MexiNative.openWebsite(site.name, site.url);
      return;
    }
    setWebLoading(true);
    if (!pushedHistoryRef.current) {
      window.history.pushState({ mexiWebView: site.id }, '');
      pushedHistoryRef.current = true;
    }
    setActiveWebSite(site);
  };

  const handleCreateWebsite = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmedUrl = siteUrl.trim();
    if (!trimmedUrl || !trimmedUrl.includes('.')) {
      setUrlError('Enter a valid website address');
      return;
    }
    onAddWebsite(siteName.trim() || extractDomainLabel(trimmedUrl), trimmedUrl, siteTier);
    setSiteName('');
    setSiteUrl('');
    setSiteTier('free');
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

  const renderTile = (site: SavedWebsite) => {
    const isFree = site.tier === 'free';
    const initial = site.name.trim().charAt(0).toUpperCase() || 'W';
    const isMenuOpen = menuOpenId === site.id;

    return (
      <div
        key={site.id}
        onPointerDown={() => startLongPress(site.id)}
        onPointerUp={cancelLongPress}
        onPointerLeave={cancelLongPress}
        onContextMenu={(e) => {
          e.preventDefault();
          setMenuOpenId(isMenuOpen ? null : site.id);
        }}
        className="relative flex flex-col items-center"
      >
        <button
          type="button"
          onClick={() => handleOpenSite(site)}
          className="relative w-14 h-14 rounded-2xl bg-white dark:bg-[#14171F] border border-slate-200 dark:border-[#282E3D] flex items-center justify-center transition-transform active:scale-95 hover:border-slate-300 dark:hover:border-slate-600 cursor-pointer"
          aria-label={`Open ${site.name}`}
        >
          <div
            className="w-full h-full rounded-2xl flex items-center justify-center text-lg font-bold"
            style={{
              backgroundColor: `${site.accentColor}22`,
              color: site.accentColor,
            }}
          >
            {initial}
          </div>

          <span
            className={`absolute -top-1 -right-1 px-1.5 py-[1px] rounded-md text-[8px] font-bold tracking-wide text-white ${
              isFree ? 'bg-emerald-500' : 'bg-violet-600'
            }`}
          >
            {isFree ? 'FREE' : 'PAID'}
          </span>
        </button>

        <button
          type="button"
          onClick={() => handleOpenSite(site)}
          className="mt-1.5 text-[11px] font-medium text-slate-800 dark:text-slate-200 text-center leading-tight line-clamp-2 w-full px-0.5 cursor-pointer"
        >
          {site.name}
        </button>

        {isMenuOpen && (
          <div className="absolute right-0 top-14 z-20 w-32 rounded-xl bg-white dark:bg-[#1B202B] border border-slate-200 dark:border-[#282E3D] shadow-lg py-1">
            <button
              type="button"
              onClick={() => handleOpenSite(site)}
              className="w-full px-3 py-2 text-left text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 flex items-center gap-2 cursor-pointer"
            >
              <ExternalLink className="w-3.5 h-3.5" />
              Open
            </button>
            {!cloudApps.some((c) => c.id === site.id) && (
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
            )}
            {isOwner && cloudApps.some((c) => c.id === site.id) && (
              <button
                type="button"
                onClick={() => {
                  setMenuOpenId(null);
                  setShowAdminPanel(true);
                }}
                className="w-full px-3 py-2 text-left text-xs font-medium text-amber-400 hover:bg-amber-500/10 flex items-center gap-2 cursor-pointer"
              >
                <ShieldCheck className="w-3.5 h-3.5" />
                Manage
              </button>
            )}
          </div>
        )}
      </div>
    );
  };

  return (
    <div className="flex flex-col h-full">
      <div className="relative flex items-center justify-center px-4 pt-4 pb-2 shrink-0">
        <h2 className="text-lg font-semibold tracking-tight text-slate-900 dark:text-slate-100">
          Apps Hub
        </h2>
        <div className="absolute right-3 flex items-center gap-1">
          {websites.length < 4 && (
            <button
              type="button"
              onClick={onRestoreStarters}
              className="min-w-[40px] min-h-[40px] rounded-xl flex items-center justify-center text-slate-500 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
              aria-label="Restore starter apps"
              title="Restore starter apps"
            >
              <RotateCcw className="w-4 h-4" />
            </button>
          )}
          <button
            type="button"
            onClick={() => setShowAddDialog(true)}
            className="min-w-[40px] min-h-[40px] rounded-xl flex items-center justify-center text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
            aria-label="Add Website"
            title="Add Website"
          >
            <Plus className="w-5 h-5" />
          </button>
        </div>
      </div>

      <div className="flex-1 overflow-y-auto px-4 pb-6 space-y-5">
        <div className="relative">
          <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Search apps & utilities..."
            className="w-full min-h-[44px] pl-10 pr-9 rounded-2xl bg-white dark:bg-[#14171F] border border-slate-200 dark:border-[#282E3D] text-sm text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-violet-600"
          />
          {searchQuery && (
            <button
              type="button"
              onClick={() => setSearchQuery('')}
              className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 text-slate-400 hover:text-slate-200 cursor-pointer"
              aria-label="Clear search"
            >
              <X className="w-4 h-4" />
            </button>
          )}
        </div>

        {isOwner && (
          <button
            type="button"
            onClick={() => setShowAdminPanel(true)}
            className="w-full rounded-2xl bg-amber-500/10 hover:bg-amber-500/15 border border-amber-500/30 px-4 py-3 flex items-center justify-between gap-3 transition-colors cursor-pointer"
          >
            <div className="flex items-center gap-3 min-w-0">
              <div className="w-10 h-10 rounded-xl bg-amber-500/20 text-amber-400 flex items-center justify-center shrink-0">
                <ShieldCheck className="w-5 h-5" />
              </div>
              <div className="text-left min-w-0">
                <div className="flex items-center gap-1.5">
                  <span className="text-sm font-bold text-slate-900 dark:text-slate-100">
                    Admin Panel
                  </span>
                  <span className="px-1.5 py-[1px] rounded bg-amber-500 text-[9px] font-bold text-black">
                    OWNER
                  </span>
                </div>
                <div className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                  Add or manage websites for all users
                </div>
              </div>
            </div>
            <span className="text-xs font-semibold text-amber-400 shrink-0">Open</span>
          </button>
        )}

        <section className="space-y-3">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2">
              <span className="px-1.5 py-0.5 rounded-md bg-emerald-950 text-emerald-400 text-[10px] font-bold">
                FREE
              </span>
              <span className="text-xs font-semibold tracking-wider text-slate-500 dark:text-slate-400">
                FREE APPS
              </span>
            </div>
            <span className="text-xs font-medium text-emerald-500 tabular-nums">
              {freeApps.length} Apps
            </span>
          </div>

          {freeApps.length === 0 ? (
            <div className="rounded-2xl bg-white dark:bg-[#14171F] border border-slate-200 dark:border-[#282E3D] px-4 py-3 flex items-center justify-between text-xs text-slate-500 dark:text-slate-400">
              <span>No free apps match.</span>
              <button
                type="button"
                onClick={() => {
                  setSiteTier('free');
                  setShowAddDialog(true);
                }}
                className="font-semibold text-violet-500 cursor-pointer"
              >
                Add
              </button>
            </div>
          ) : (
            <div className="grid grid-cols-4 gap-x-2.5 gap-y-4">{freeApps.map(renderTile)}</div>
          )}
        </section>

        <section className="space-y-3 pt-1">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2">
              <span className="px-1.5 py-0.5 rounded-md bg-violet-950 text-violet-300 text-[10px] font-bold">
                PAID APPS
              </span>
              <span className="text-xs font-semibold tracking-wider text-slate-500 dark:text-slate-400">
                PREMIUM UTILITIES
              </span>
            </div>
            <span className="text-xs font-medium text-emerald-500 tabular-nums">
              {paidApps.length} Apps
            </span>
          </div>

          {paidApps.length === 0 ? (
            <div className="rounded-2xl bg-white dark:bg-[#14171F] border border-slate-200 dark:border-[#282E3D] px-4 py-3 flex items-center justify-between text-xs text-slate-500 dark:text-slate-400">
              <span>No paid apps added yet.</span>
              <button
                type="button"
                onClick={() => {
                  setSiteTier('paid');
                  setShowAddDialog(true);
                }}
                className="font-semibold text-violet-500 cursor-pointer"
              >
                Add
              </button>
            </div>
          ) : (
            <div className="grid grid-cols-4 gap-x-2.5 gap-y-4">{paidApps.map(renderTile)}</div>
          )}
        </section>
      </div>

      {showAddDialog && (
        <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="w-full max-w-sm rounded-3xl bg-white dark:bg-[#14171F] border border-slate-200 dark:border-[#282E3D] p-6 shadow-xl">
            <h3 className="text-lg font-bold text-slate-900 dark:text-slate-100">Add Website</h3>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
              Save a site to Free Apps or Paid Apps. https:// is added automatically.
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
                  className="w-full min-h-[44px] px-3.5 rounded-xl bg-slate-50 dark:bg-[#0A0C10] border border-slate-200 dark:border-[#282E3D] text-sm text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-violet-600"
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
                  className="w-full min-h-[44px] px-3.5 rounded-xl bg-slate-50 dark:bg-[#0A0C10] border border-slate-200 dark:border-[#282E3D] text-sm text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-violet-600"
                />
                {urlError && (
                  <p className="text-xs text-red-600 dark:text-red-400 mt-1">{urlError}</p>
                )}
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                  App Section
                </label>
                <div className="grid grid-cols-2 gap-1 p-1 rounded-xl bg-slate-100 dark:bg-[#0A0C10]">
                  {(['free', 'paid'] as AppTier[]).map((tier) => (
                    <button
                      key={tier}
                      type="button"
                      onClick={() => setSiteTier(tier)}
                      className={`min-h-[38px] rounded-lg text-xs font-semibold transition-colors cursor-pointer ${
                        siteTier === tier
                          ? 'bg-white dark:bg-[#1B202B] text-slate-900 dark:text-white shadow-xs'
                          : 'text-slate-500 dark:text-slate-400'
                      }`}
                    >
                      {tier === 'free' ? 'Free App' : 'Paid App'}
                    </button>
                  ))}
                </div>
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
                  className="min-h-[44px] px-5 rounded-xl bg-violet-600 hover:bg-violet-500 text-white text-xs font-semibold cursor-pointer"
                >
                  Save
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {activeWebSite && (
        <div
          className="fixed inset-0 z-50 bg-[#0A0C10] flex flex-col"
          style={{ paddingTop: 'env(safe-area-inset-top)', paddingBottom: 'env(safe-area-inset-bottom)' }}
        >
          {webLoading && (
            <div className="h-[2px] w-full bg-slate-800 overflow-hidden shrink-0">
              <div className="h-full w-1/2 bg-violet-500 animate-pulse" />
            </div>
          )}

          <div className="relative flex-1 min-h-0">
            <iframe
              key={activeWebSite.id}
              src={activeWebSite.url}
              title={activeWebSite.name}
              onLoad={() => setWebLoading(false)}
              className="w-full h-full bg-white border-0"
              sandbox="allow-scripts allow-same-origin allow-forms allow-popups"
            />

            <div
              onPointerDown={(e) => {
                edgeSwipeStart.current = { x: e.clientX, side: 'left' };
                e.currentTarget.setPointerCapture(e.pointerId);
              }}
              onPointerMove={(e) => {
                if (edgeSwipeStart.current?.side === 'left') {
                  const pull = Math.max(0, e.clientX - edgeSwipeStart.current.x);
                  setEdgeSwipePull(pull);
                }
              }}
              onPointerUp={() => {
                if (edgeSwipePull > 40) {
                  closeWebView();
                }
                edgeSwipeStart.current = null;
                setEdgeSwipePull(0);
              }}
              onClick={closeWebView}
              title="Swipe from side edge to return to App Hub"
              className="absolute inset-y-0 left-0 w-7 z-10 cursor-w-resize flex items-center"
            >
              {edgeSwipePull > 8 && (
                <div
                  className="ml-1 w-8 h-12 rounded-r-full bg-slate-900/80 text-white flex items-center justify-center shadow-lg transition-transform"
                  style={{ transform: `translateX(${Math.min(edgeSwipePull * 0.25, 20)}px)` }}
                >
                  <ChevronLeft className="w-5 h-5" />
                </div>
              )}
            </div>

            <div
              onPointerDown={(e) => {
                edgeSwipeStart.current = { x: e.clientX, side: 'right' };
                e.currentTarget.setPointerCapture(e.pointerId);
              }}
              onPointerMove={(e) => {
                if (edgeSwipeStart.current?.side === 'right') {
                  const pull = Math.max(0, edgeSwipeStart.current.x - e.clientX);
                  setEdgeSwipePull(pull);
                }
              }}
              onPointerUp={() => {
                if (edgeSwipePull > 40) {
                  closeWebView();
                }
                edgeSwipeStart.current = null;
                setEdgeSwipePull(0);
              }}
              title="Swipe from right edge to return to App Hub"
              className="absolute inset-y-0 right-0 w-7 z-10 cursor-e-resize"
            />
          </div>
        </div>
      )}

      {isOwner && showAdminPanel && (
        <AdminPanelModal
          ownerEmail={ownerEmail}
          cloudApps={cloudApps}
          onClose={() => setShowAdminPanel(false)}
        />
      )}
    </div>
  );
};
