import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  Check,
  ChevronLeft,
  Copy,
  ExternalLink,
  Eye,
  EyeOff,
  Lock,
  Plus,
  Search,
  ShieldCheck,
  Trash2,
  X,
} from 'lucide-react';
import { createHubAppInCloud, updateHubAppInCloud } from '../services/hubAppsFirestore';
import { AppTier, HubVisibilitySettings, SavedWebsite } from '../types';
import {
  extractDomainLabel,
  verifyPaidPasscode,
  WEBSITE_ACCENT_PALETTE,
} from '../utils/storage';
import { AdminPanelModal } from './AdminPanelModal';

const OWNER_FIRESTORE_RULES = `rules_version = '2';
service cloud.firestore {
  match /databases/{database}/documents {
    match /{document=**} { allow read, write: if false; }
    function isOwner() {
      return request.auth != null
        && request.auth.token.email == 'ytrajesh210@gmail.com'
        && request.auth.token.email_verified == true;
    }
    match /test/connection {
      allow get: if true;
      allow list, write: if false;
    }
    match /hub_apps/{appId} {
      allow get, list: if true;
      allow create, update, delete: if isOwner();
    }
  }
}`;

interface AppHubViewProps {
  websites: SavedWebsite[];
  cloudApps: SavedWebsite[];
  visibility: HubVisibilitySettings;
  onChangeVisibility: (next: HubVisibilitySettings) => Promise<void>;
  isOwner: boolean;
  ownerEmail: string;
  onAddWebsite: (name: string, url: string, tier: AppTier) => void;
  onRemoveWebsite: (id: string) => void;
  onRestoreStarters: () => void;
}

export const AppHubView: React.FC<AppHubViewProps> = ({
  websites,
  cloudApps,
  visibility,
  onChangeVisibility,
  isOwner,
  ownerEmail,
  onRemoveWebsite,
}) => {
  const [searchQuery, setSearchQuery] = useState('');
  const [showAddDialog, setShowAddDialog] = useState(false);
  const [showAdminPanel, setShowAdminPanel] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [siteName, setSiteName] = useState('');
  const [siteUrl, setSiteUrl] = useState('');
  const [siteTier, setSiteTier] = useState<AppTier>('free');
  const [accentColor, setAccentColor] = useState<string>(WEBSITE_ACCENT_PALETTE[1]);
  const [submitting, setSubmitting] = useState(false);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const [urlError, setUrlError] = useState<string | null>(null);
  const [menuOpenId, setMenuOpenId] = useState<string | null>(null);
  const [activeWebSite, setActiveWebSite] = useState<SavedWebsite | null>(null);
  const [unlockTargetSite, setUnlockTargetSite] = useState<SavedWebsite | null>(null);
  const [unlockPin, setUnlockPin] = useState('');
  const [unlockError, setUnlockError] = useState<string | null>(null);
  const [showUnlockPin, setShowUnlockPin] = useState(false);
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
  const isFreeHidden = visibility.hideFreeApps;
  const isPaidHidden = visibility.hidePaidApps;
  const hiddenStatusLabel =
    visibility.hideFreeApps && visibility.hidePaidApps
      ? 'Free & Paid hidden'
      : visibility.hideFreeApps
        ? 'Free apps hidden'
        : visibility.hidePaidApps
          ? 'Paid apps hidden'
          : null;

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

  const resetPublishForm = (defaultTier: AppTier = 'free') => {
    setEditingId(null);
    setSiteName('');
    setSiteUrl('');
    setSiteTier(defaultTier);
    setAccentColor(WEBSITE_ACCENT_PALETTE[1]);
    setUrlError(null);
    setStatusMessage(null);
  };

  const openAddModal = (defaultTier: AppTier = 'free') => {
    resetPublishForm(defaultTier);
    setShowAddDialog(true);
  };

  const openEditModal = (app: SavedWebsite) => {
    setEditingId(app.id);
    setSiteName(app.name);
    setSiteUrl(app.url);
    setSiteTier(app.tier);
    setAccentColor(app.accentColor || WEBSITE_ACCENT_PALETTE[1]);
    setUrlError(null);
    setStatusMessage(null);
    setShowAdminPanel(false);
    setShowAddDialog(true);
  };

  const launchSiteDirect = (site: SavedWebsite) => {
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

  const handleOpenSite = (site: SavedWebsite) => {
    setMenuOpenId(null);
    if (site.tier === 'paid') {
      setUnlockTargetSite(site);
      setUnlockPin('');
      setUnlockError(null);
      setShowUnlockPin(false);
      return;
    }
    launchSiteDirect(site);
  };

  const handleUnlockPaidApp = (e: React.FormEvent) => {
    e.preventDefault();
    if (!unlockTargetSite) return;
    if (!verifyPaidPasscode(unlockPin, visibility.paidPasscodeHash)) {
      setUnlockError('Incorrect passcode. Please try again.');
      return;
    }
    const siteToOpen = unlockTargetSite;
    setUnlockTargetSite(null);
    setUnlockPin('');
    setUnlockError(null);
    setShowUnlockPin(false);
    launchSiteDirect(siteToOpen);
  };

  const handlePublishWebsite = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleanUrl = siteUrl.trim();
    if (!cleanUrl || !cleanUrl.includes('.')) {
      setUrlError('Enter a valid website address (e.g. tradingview.com)');
      return;
    }

    const cleanName = siteName.trim() || extractDomainLabel(cleanUrl);
    setSubmitting(true);
    setUrlError(null);
    setStatusMessage(null);

    try {
      if (editingId) {
        const existing = cloudApps.find((a) => a.id === editingId);
        await updateHubAppInCloud(editingId, {
          name: cleanName,
          url: cleanUrl,
          accentColor,
          tier: siteTier,
          isStarter: existing?.isStarter ?? false,
        });
        setShowAddDialog(false);
        resetPublishForm();
      } else {
        await createHubAppInCloud({
          name: cleanName,
          url: cleanUrl,
          accentColor,
          tier: siteTier,
          isStarter: false,
        });
        setShowAddDialog(false);
        resetPublishForm();
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      if (msg.toLowerCase().includes('permission')) {
        setUrlError(
          'Firestore Rules blocked write. Publish the Firestore Rules in Firebase Console first.'
        );
      } else {
        setUrlError('Failed to save app to cloud. Check connection and try again.');
      }
    } finally {
      setSubmitting(false);
    }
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
                  openEditModal(site);
                }}
                className="w-full px-3 py-2 text-left text-xs font-medium text-amber-400 hover:bg-amber-500/10 flex items-center gap-2 cursor-pointer"
              >
                <ShieldCheck className="w-3.5 h-3.5" />
                Edit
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
        {isOwner && (
          <div className="absolute right-3 flex items-center gap-1">
            <button
              type="button"
              onClick={() => openAddModal('free')}
              className="min-w-[40px] min-h-[40px] rounded-xl flex items-center justify-center text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
              aria-label="Add Website for All Users"
              title="Add Website for All Users"
            >
              <Plus className="w-5 h-5" />
            </button>
          </div>
        )}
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
                  {hiddenStatusLabel
                    ? `${hiddenStatusLabel} • Manage (${cloudApps.length})`
                    : `Manage or delete published apps (${cloudApps.length})`}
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
              <span>
                {isFreeHidden
                  ? isOwner
                    ? 'Free apps are hidden.'
                    : 'No free apps available.'
                  : 'No free apps added yet.'}
              </span>
              {isOwner && !isFreeHidden && (
                <button
                  type="button"
                  onClick={() => openAddModal('free')}
                  className="font-semibold text-violet-500 cursor-pointer"
                >
                  Add
                </button>
              )}
            </div>
          ) : (
            <div className="grid grid-cols-4 gap-x-2.5 gap-y-4">
              {freeApps.map(renderTile)}
            </div>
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
              <span>
                {isPaidHidden
                  ? isOwner
                    ? 'Paid apps are hidden.'
                    : 'No paid apps available.'
                  : 'No paid apps added yet.'}
              </span>
              {isOwner && !isPaidHidden && (
                <button
                  type="button"
                  onClick={() => openAddModal('paid')}
                  className="font-semibold text-violet-500 cursor-pointer"
                >
                  Add
                </button>
              )}
            </div>
          ) : (
            <div className="grid grid-cols-4 gap-x-2.5 gap-y-4">
              {paidApps.map(renderTile)}
            </div>
          )}
        </section>
      </div>

      {isOwner && showAddDialog && (
        <div
          className="fixed inset-0 z-50 bg-black/70 backdrop-blur-xs flex items-end sm:items-center justify-center sm:p-4"
          style={{ paddingTop: 'env(safe-area-inset-top)', paddingBottom: 'env(safe-area-inset-bottom)' }}
        >
          <div className="w-full max-w-md rounded-t-3xl sm:rounded-3xl bg-white dark:bg-[#14171F] border border-slate-200 dark:border-[#282E3D] p-5 shadow-2xl space-y-4">
            <div className="flex items-center justify-between gap-3">
              <div>
                <h3 className="text-base font-bold text-slate-900 dark:text-slate-100">
                  {editingId ? 'Edit Published Website' : 'Add Website for All Users'}
                </h3>
                <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
                  Publishes live to Apps Hub for everyone.
                </p>
              </div>
              <button
                type="button"
                onClick={() => {
                  setShowAddDialog(false);
                  resetPublishForm();
                }}
                className="min-w-[38px] min-h-[38px] rounded-xl flex items-center justify-center text-slate-500 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                aria-label="Close"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handlePublishWebsite} className="space-y-3">
              <div>
                <label className="block text-[11px] font-medium text-slate-500 dark:text-slate-400 mb-1">
                  Website Name
                </label>
                <input
                  type="text"
                  value={siteName}
                  onChange={(e) => setSiteName(e.target.value)}
                  placeholder="e.g. TradingView"
                  maxLength={80}
                  className="w-full min-h-[42px] px-3 rounded-xl bg-slate-50 dark:bg-[#0A0C10] border border-slate-200 dark:border-[#282E3D] text-sm text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-violet-600"
                />
              </div>

              <div>
                <label className="block text-[11px] font-medium text-slate-500 dark:text-slate-400 mb-1">
                  Website URL
                </label>
                <input
                  type="text"
                  value={siteUrl}
                  onChange={(e) => {
                    setSiteUrl(e.target.value);
                    setUrlError(null);
                  }}
                  placeholder="tradingview.com"
                  maxLength={500}
                  className="w-full min-h-[42px] px-3 rounded-xl bg-slate-50 dark:bg-[#0A0C10] border border-slate-200 dark:border-[#282E3D] text-sm text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-violet-600"
                />
              </div>

              <div className="grid grid-cols-2 gap-1 p-1 rounded-xl bg-slate-100 dark:bg-[#0A0C10]">
                {(['free', 'paid'] as AppTier[]).map((tier) => (
                  <button
                    key={tier}
                    type="button"
                    onClick={() => setSiteTier(tier)}
                    className={`min-h-[36px] rounded-lg text-xs font-semibold transition-colors cursor-pointer ${
                      siteTier === tier
                        ? 'bg-white dark:bg-[#1B202B] text-slate-900 dark:text-white shadow-xs'
                        : 'text-slate-500 dark:text-slate-400'
                    }`}
                  >
                    {tier === 'free' ? 'Free App' : 'Paid App'}
                  </button>
                ))}
              </div>

              {siteTier === 'paid' && (
                <div className="rounded-xl bg-violet-500/10 border border-violet-500/30 px-3 py-2 flex items-center gap-2 text-[11px] text-violet-300">
                  <Lock className="w-3.5 h-3.5 shrink-0" />
                  <span>Protected by Paid Apps Passcode before opening.</span>
                </div>
              )}

              <div className="flex items-center justify-between gap-2 pt-1">
                <span className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
                  Badge Color
                </span>
                <div className="flex items-center gap-1.5">
                  {WEBSITE_ACCENT_PALETTE.map((hex) => (
                    <button
                      key={hex}
                      type="button"
                      onClick={() => setAccentColor(hex)}
                      className={`w-6 h-6 rounded-full flex items-center justify-center transition-transform cursor-pointer ${
                        accentColor.toUpperCase() === hex.toUpperCase()
                          ? 'scale-110 ring-2 ring-white'
                          : 'opacity-75 hover:opacity-100'
                      }`}
                      style={{ backgroundColor: hex }}
                      aria-label={`Select color ${hex}`}
                    >
                      {accentColor.toUpperCase() === hex.toUpperCase() && (
                        <Check className="w-3.5 h-3.5 text-white" />
                      )}
                    </button>
                  ))}
                </div>
              </div>

              {urlError && (
                <div className="rounded-xl bg-red-500/10 border border-red-500/30 px-3 py-2 space-y-2 text-xs text-red-400">
                  <div>{urlError}</div>
                  {urlError.toLowerCase().includes('firestore') && (
                    <button
                      type="button"
                      onClick={() => {
                        navigator.clipboard?.writeText(OWNER_FIRESTORE_RULES);
                        setStatusMessage('Copied Firestore Rules! Paste & Publish in Firebase Console.');
                      }}
                      className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-red-500/20 hover:bg-red-500/30 text-[11px] font-semibold text-red-200 cursor-pointer"
                    >
                      <Copy className="w-3 h-3" />
                      Copy Firestore Rules
                    </button>
                  )}
                </div>
              )}

              {statusMessage && (
                <div className="rounded-xl bg-emerald-500/10 border border-emerald-500/30 px-3 py-2 text-xs text-emerald-400">
                  {statusMessage}
                </div>
              )}

              <button
                type="submit"
                disabled={submitting}
                className="w-full min-h-[44px] rounded-xl bg-violet-600 hover:bg-violet-500 disabled:opacity-50 text-white text-xs font-semibold inline-flex items-center justify-center gap-1.5 transition-colors cursor-pointer"
              >
                <Plus className="w-4 h-4" />
                {submitting
                  ? 'Publishing...'
                  : editingId
                    ? 'Save Changes Live'
                    : 'Publish Website to App Hub'}
              </button>
            </form>
          </div>
        </div>
      )}

      {unlockTargetSite && (
        <div
          className="fixed inset-0 z-50 bg-black/75 backdrop-blur-xs flex items-end sm:items-center justify-center sm:p-4"
          style={{ paddingTop: 'env(safe-area-inset-top)', paddingBottom: 'env(safe-area-inset-bottom)' }}
        >
          <div className="w-full max-w-sm rounded-t-3xl sm:rounded-3xl bg-white dark:bg-[#14171F] border border-slate-200 dark:border-[#282E3D] p-5 shadow-2xl space-y-4">
            <div className="flex items-start justify-between gap-3">
              <div className="flex items-center gap-3 min-w-0">
                <div className="w-11 h-11 rounded-2xl bg-violet-600/15 text-violet-400 flex items-center justify-center shrink-0">
                  <Lock className="w-5 h-5" />
                </div>
                <div className="min-w-0">
                  <h3 className="text-base font-bold text-slate-900 dark:text-slate-100 truncate">
                    {unlockTargetSite.name}
                  </h3>
                  <p className="text-[11px] text-slate-500 dark:text-slate-400">
                    Enter passcode to open Paid app
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => {
                  setUnlockTargetSite(null);
                  setUnlockPin('');
                  setUnlockError(null);
                }}
                className="min-w-[38px] min-h-[38px] rounded-xl flex items-center justify-center text-slate-500 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                aria-label="Close passcode modal"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleUnlockPaidApp} className="space-y-3">
              <div className="relative">
                <input
                  type={showUnlockPin ? 'text' : 'password'}
                  inputMode="numeric"
                  autoFocus
                  value={unlockPin}
                  onChange={(e) => {
                    setUnlockPin(e.target.value);
                    setUnlockError(null);
                  }}
                  placeholder="Enter passcode"
                  maxLength={20}
                  className="w-full min-h-[48px] px-11 rounded-2xl bg-slate-50 dark:bg-[#0A0C10] border border-slate-200 dark:border-[#282E3D] text-center text-lg font-bold tracking-[0.25em] text-slate-900 dark:text-slate-100 placeholder:text-sm placeholder:font-normal placeholder:tracking-normal placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-violet-600"
                />
                <button
                  type="button"
                  onClick={() => setShowUnlockPin((prev) => !prev)}
                  className="absolute right-3 top-1/2 -translate-y-1/2 p-1.5 text-slate-400 hover:text-slate-200 cursor-pointer"
                  aria-label={showUnlockPin ? 'Hide passcode' : 'Show passcode'}
                >
                  {showUnlockPin ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                </button>
              </div>

              {unlockError && (
                <div className="rounded-xl bg-red-500/10 border border-red-500/30 px-3 py-2 text-xs text-red-400 text-center">
                  {unlockError}
                </div>
              )}

              <div className="grid grid-cols-2 gap-2 pt-1">
                <button
                  type="button"
                  onClick={() => {
                    setUnlockTargetSite(null);
                    setUnlockPin('');
                    setUnlockError(null);
                  }}
                  className="min-h-[44px] rounded-xl bg-slate-100 dark:bg-[#1B202B] text-xs font-semibold text-slate-700 dark:text-slate-300 cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={!unlockPin.trim()}
                  className="min-h-[44px] rounded-xl bg-violet-600 hover:bg-violet-500 disabled:opacity-50 text-xs font-semibold text-white cursor-pointer"
                >
                  Unlock &amp; Open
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
              title="Swipe from side edge to return to Apps Hub"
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
              title="Swipe from right edge to return to Apps Hub"
              className="absolute inset-y-0 right-0 w-7 z-10 cursor-e-resize"
            />
          </div>
        </div>
      )}

      {isOwner && showAdminPanel && (
        <AdminPanelModal
          ownerEmail={ownerEmail}
          cloudApps={cloudApps}
          visibility={visibility}
          onChangeVisibility={onChangeVisibility}
          onEditApp={openEditModal}
          onClose={() => setShowAdminPanel(false)}
        />
      )}
    </div>
  );
};
