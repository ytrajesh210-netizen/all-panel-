import React, { useEffect, useState } from 'react';
import { User } from 'firebase/auth';
import {
  BadgeCheck,
  Bookmark,
  Check,
  Compass,
  Globe,
  Grid2x2,
  LogOut,
  Palette,
  Rocket,
  ShieldCheck,
  SlidersHorizontal,
  Terminal,
  Zap,
} from 'lucide-react';
import { AvatarBadgeId, SavedWebsite, ThemeMode, UserProfile } from '../types';
import { extractDomainLabel } from '../utils/storage';

interface ProfileViewProps {
  profile: UserProfile;
  websites: SavedWebsite[];
  highScore: number;
  currentUser: User;
  isOwner: boolean;
  onSignOut: () => Promise<void>;
  onUpdateProfile: (next: UserProfile) => void;
  onSelectAppTab?: () => void;
}

type ProfileSubTab = 'apps' | 'saved' | 'settings';

const AVATAR_BADGES: Array<{
  id: AvatarBadgeId;
  label: string;
  color: string;
  Icon: React.ComponentType<{ className?: string }>;
}> = [
  { id: 'compass', label: 'Explorer', color: '#1A56DB', Icon: Compass },
  { id: 'bolt', label: 'Spark', color: '#D97706', Icon: Zap },
  { id: 'terminal', label: 'Builder', color: '#059669', Icon: Terminal },
  { id: 'palette', label: 'Creator', color: '#7C3AED', Icon: Palette },
  { id: 'globe', label: 'Voyager', color: '#0284C7', Icon: Globe },
  { id: 'rocket', label: 'Launcher', color: '#DC2626', Icon: Rocket },
];

const THEME_MODES: Array<{ value: ThemeMode; label: string }> = [
  { value: 'light', label: 'Light' },
  { value: 'dark', label: 'Dark' },
  { value: 'system', label: 'System' },
];

export const ProfileView: React.FC<ProfileViewProps> = ({
  profile,
  websites,
  highScore,
  currentUser,
  isOwner,
  onSignOut,
  onUpdateProfile,
  onSelectAppTab,
}) => {
  const [subTab, setSubTab] = useState<ProfileSubTab>('apps');
  const [nameInput, setNameInput] = useState(profile.name);
  const [bioInput, setBioInput] = useState(profile.bio);
  const [savedToast, setSavedToast] = useState(false);
  const [signingOut, setSigningOut] = useState(false);

  useEffect(() => {
    setNameInput(profile.name);
    setBioInput(profile.bio);
  }, [profile.name, profile.bio]);

  const activeBadge =
    AVATAR_BADGES.find((b) => b.id === profile.avatarBadge) || AVATAR_BADGES[0];

  const rawEmail = currentUser.email || '';
  const handleSlug = rawEmail ? `@${rawEmail.split('@')[0]}` : '@mexi_user';
  const displayName =
    nameInput.trim() || currentUser.displayName || rawEmail.split('@')[0] || profile.name;
  const initialLetter = displayName.charAt(0).toUpperCase() || 'M';

  const freeApps = websites.filter((w) => w.tier === 'free');
  const paidApps = websites.filter((w) => w.tier === 'paid');
  const personalApps = websites.filter((w) => !w.isStarter);

  const handleSaveDetails = (e: React.FormEvent) => {
    e.preventDefault();
    onUpdateProfile({
      ...profile,
      name: nameInput.trim() || 'Alex Rivera',
      bio: bioInput.trim(),
    });
    setSavedToast(true);
    window.setTimeout(() => setSavedToast(false), 2000);
  };

  const handleSignOut = async () => {
    setSigningOut(true);
    try {
      await onSignOut();
    } finally {
      setSigningOut(false);
    }
  };

  const handleOpenApp = (site: SavedWebsite) => {
    if (window.MexiNative?.openWebsite) {
      window.MexiNative.openWebsite(site.name, site.url);
      return;
    }
    onSelectAppTab?.();
  };

  return (
    <div className="flex flex-col h-full overflow-y-auto px-4 pt-4 pb-6 space-y-4 bg-[#F6F7FB] dark:bg-[#0A0C10]">
      <h2 className="text-base font-bold tracking-tight text-slate-900 dark:text-white text-center">
        Profile
      </h2>

      {/* Centered Hero Avatar + Handle + Role Pill */}
      <div className="flex flex-col items-center text-center pt-1">
        <div
          className="w-[88px] h-[88px] rounded-full flex items-center justify-center border-2 border-[#38BDF8] shadow-md"
          style={{ backgroundColor: isOwner ? '#4F46E5' : '#1E6F2B' }}
        >
          <span className="text-[34px] font-semibold text-white leading-none select-none">
            {initialLetter}
          </span>
        </div>

        <div className="mt-3 flex items-center justify-center gap-1.5">
          <span className="text-xl font-bold text-slate-900 dark:text-white tracking-tight">
            {displayName}
          </span>
          <BadgeCheck className="w-5 h-5 text-[#38BDF8] shrink-0" />
        </div>

        <div className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">{handleSlug}</div>

        <div className="mt-2.5">
          {isOwner ? (
            <span className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-full bg-[#171C28] border border-amber-500/30 text-[11px] font-bold tracking-wide text-amber-400">
              <ShieldCheck className="w-3.5 h-3.5" />
              OWNER ADMIN
            </span>
          ) : (
            <span className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-full bg-white dark:bg-[#141923] border border-slate-200 dark:border-[#242C3D] text-[11px] font-bold tracking-wide text-slate-600 dark:text-slate-300">
              <Zap className="w-3.5 h-3.5 text-amber-400" />
              FREE USER
            </span>
          )}
        </div>
      </div>

      {/* 3-Column Stats Bar */}
      <div className="rounded-2xl bg-white dark:bg-[#111622] border border-slate-200/80 dark:border-[#1E2638] grid grid-cols-3 divide-x divide-slate-200/80 dark:divide-[#1E2638] py-3.5">
        <div className="flex flex-col items-center justify-center px-2">
          <span className="text-base font-bold text-slate-900 dark:text-white tabular-nums">
            {freeApps.length}
          </span>
          <span className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">Free Apps</span>
        </div>
        <div className="flex flex-col items-center justify-center px-2">
          <span className="text-base font-bold text-slate-900 dark:text-white tabular-nums">
            {paidApps.length}
          </span>
          <span className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">Paid Apps</span>
        </div>
        <div className="flex flex-col items-center justify-center px-2">
          <span className="text-base font-bold text-emerald-500 tabular-nums">{highScore}</span>
          <span className="text-[11px] text-emerald-500 font-medium mt-0.5">2048 Best</span>
        </div>
      </div>

      {/* Wallet / Quick Action Card */}
      <div className="rounded-2xl bg-white dark:bg-[#111622] border border-slate-200/80 dark:border-[#1E2638] px-4 py-3.5 flex items-center justify-between gap-3">
        <div className="min-w-0">
          <div className="flex items-center gap-2">
            <span className="text-[10px] font-semibold tracking-wider uppercase text-slate-500 dark:text-slate-400">
              MEXI SCORE WALLET
            </span>
            <span className="px-1.5 py-[1px] rounded bg-teal-500/15 text-teal-400 text-[10px] font-semibold">
              Live
            </span>
          </div>
          <div className="text-lg font-bold text-slate-900 dark:text-white tabular-nums mt-0.5">
            {highScore} Points
          </div>
        </div>
        <button
          type="button"
          onClick={() => setSubTab(subTab === 'settings' ? 'apps' : 'settings')}
          className="px-4 py-2 rounded-xl bg-[#5458F7] hover:bg-[#494DE8] text-white text-xs font-semibold inline-flex items-center gap-1.5 shrink-0 transition-colors cursor-pointer"
        >
          <SlidersHorizontal className="w-3.5 h-3.5" />
          {subTab === 'settings' ? 'View Apps' : 'Edit Profile'}
        </button>
      </div>

      {/* 3-Tab Underline Switcher */}
      <div className="grid grid-cols-3 border-b border-slate-200 dark:border-[#1E2638]">
        <button
          type="button"
          onClick={() => setSubTab('apps')}
          className={`py-3 flex items-center justify-center gap-1.5 text-xs font-semibold border-b-2 transition-colors cursor-pointer ${
            subTab === 'apps'
              ? 'border-[#38BDF8] text-slate-900 dark:text-white'
              : 'border-transparent text-slate-500 dark:text-slate-400 hover:text-slate-300'
          }`}
        >
          <Grid2x2 className={`w-4 h-4 ${subTab === 'apps' ? 'text-[#38BDF8]' : ''}`} />
          <span>Apps ({websites.length})</span>
        </button>

        <button
          type="button"
          onClick={() => setSubTab('saved')}
          className={`py-3 flex items-center justify-center gap-1.5 text-xs font-semibold border-b-2 transition-colors cursor-pointer ${
            subTab === 'saved'
              ? 'border-[#38BDF8] text-slate-900 dark:text-white'
              : 'border-transparent text-slate-500 dark:text-slate-400 hover:text-slate-300'
          }`}
        >
          <Bookmark className={`w-4 h-4 ${subTab === 'saved' ? 'text-[#38BDF8]' : ''}`} />
          <span>Saved ({personalApps.length})</span>
        </button>

        <button
          type="button"
          onClick={() => setSubTab('settings')}
          className={`py-3 flex items-center justify-center gap-1.5 text-xs font-semibold border-b-2 transition-colors cursor-pointer ${
            subTab === 'settings'
              ? 'border-[#38BDF8] text-slate-900 dark:text-white'
              : 'border-transparent text-slate-500 dark:text-slate-400 hover:text-slate-300'
          }`}
        >
          <SlidersHorizontal
            className={`w-4 h-4 ${subTab === 'settings' ? 'text-[#38BDF8]' : ''}`}
          />
          <span>Settings</span>
        </button>
      </div>

      {/* Tab Content */}
      {subTab === 'apps' && (
        <div className="space-y-2.5 pt-1">
          {websites.length === 0 ? (
            <div className="py-10 flex flex-col items-center text-center">
              <div className="w-12 h-12 rounded-full bg-slate-200 dark:bg-[#161B26] flex items-center justify-center text-slate-400">
                <Grid2x2 className="w-5 h-5" />
              </div>
              <div className="mt-3 text-sm font-bold text-slate-900 dark:text-white">
                No Apps Available Yet
              </div>
              <div className="mt-1 text-xs text-slate-500 dark:text-slate-400 max-w-[260px]">
                Apps published to Mexi App Hub will appear here for quick access.
              </div>
            </div>
          ) : (
            <div className="space-y-2">
              {websites.slice(0, 6).map((site) => (
                <button
                  key={site.id}
                  type="button"
                  onClick={() => handleOpenApp(site)}
                  className="w-full rounded-2xl bg-white dark:bg-[#111622] border border-slate-200/80 dark:border-[#1E2638] px-3.5 py-2.5 flex items-center justify-between gap-3 hover:border-slate-300 dark:hover:border-slate-700 transition-colors cursor-pointer"
                >
                  <div className="flex items-center gap-3 min-w-0">
                    <div
                      className="w-9 h-9 rounded-xl flex items-center justify-center text-sm font-bold shrink-0"
                      style={{
                        backgroundColor: `${site.accentColor}22`,
                        color: site.accentColor,
                      }}
                    >
                      {site.name.charAt(0).toUpperCase()}
                    </div>
                    <div className="text-left min-w-0">
                      <div className="text-xs font-semibold text-slate-900 dark:text-white truncate">
                        {site.name}
                      </div>
                      <div className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                        {extractDomainLabel(site.url)}
                      </div>
                    </div>
                  </div>
                  <span
                    className={`px-2 py-0.5 rounded text-[9px] font-bold text-white shrink-0 ${
                      site.tier === 'free' ? 'bg-emerald-600' : 'bg-violet-600'
                    }`}
                  >
                    {site.tier.toUpperCase()}
                  </span>
                </button>
              ))}
            </div>
          )}
        </div>
      )}

      {subTab === 'saved' && (
        <div className="space-y-2.5 pt-1">
          {personalApps.length === 0 ? (
            <div className="py-10 flex flex-col items-center text-center">
              <div className="w-12 h-12 rounded-full bg-slate-200 dark:bg-[#161B26] flex items-center justify-center text-slate-400">
                <Bookmark className="w-5 h-5" />
              </div>
              <div className="mt-3 text-sm font-bold text-slate-900 dark:text-white">
                No Personal Bookmarks Yet
              </div>
              <div className="mt-1 text-xs text-slate-500 dark:text-slate-400 max-w-[260px]">
                Websites you add personally via + in App Hub will appear here.
              </div>
            </div>
          ) : (
            <div className="space-y-2">
              {personalApps.map((site) => (
                <button
                  key={site.id}
                  type="button"
                  onClick={() => handleOpenApp(site)}
                  className="w-full rounded-2xl bg-white dark:bg-[#111622] border border-slate-200/80 dark:border-[#1E2638] px-3.5 py-2.5 flex items-center justify-between gap-3 cursor-pointer"
                >
                  <div className="flex items-center gap-3 min-w-0">
                    <div
                      className="w-9 h-9 rounded-xl flex items-center justify-center text-sm font-bold shrink-0"
                      style={{
                        backgroundColor: `${site.accentColor}22`,
                        color: site.accentColor,
                      }}
                    >
                      {site.name.charAt(0).toUpperCase()}
                    </div>
                    <div className="text-left min-w-0">
                      <div className="text-xs font-semibold text-slate-900 dark:text-white truncate">
                        {site.name}
                      </div>
                      <div className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                        {extractDomainLabel(site.url)}
                      </div>
                    </div>
                  </div>
                  <span className="text-[11px] font-semibold text-[#38BDF8]">Open</span>
                </button>
              ))}
            </div>
          )}
        </div>
      )}

      {subTab === 'settings' && (
        <div className="space-y-4 pt-1">
          <div className="rounded-2xl bg-white dark:bg-[#111622] border border-slate-200/80 dark:border-[#1E2638] p-4 space-y-3">
            <div className="text-xs font-semibold text-slate-900 dark:text-slate-100">
              Appearance
            </div>
            <div className="grid grid-cols-3 gap-1 p-1 rounded-xl bg-slate-100 dark:bg-[#0A0C10]">
              {THEME_MODES.map((mode) => {
                const active = profile.themeMode === mode.value;
                return (
                  <button
                    key={mode.value}
                    type="button"
                    onClick={() => onUpdateProfile({ ...profile, themeMode: mode.value })}
                    className={`min-h-[38px] rounded-lg text-xs font-semibold transition-colors cursor-pointer ${
                      active
                        ? 'bg-white dark:bg-[#1B202B] text-slate-900 dark:text-slate-100 shadow-xs'
                        : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                    }`}
                  >
                    {mode.label}
                  </button>
                );
              })}
            </div>
          </div>

          <form
            onSubmit={handleSaveDetails}
            className="rounded-2xl bg-white dark:bg-[#111622] border border-slate-200/80 dark:border-[#1E2638] p-4 space-y-3"
          >
            <div className="text-xs font-semibold text-slate-900 dark:text-slate-100">
              Avatar Badge ({activeBadge.label})
            </div>
            <div className="grid grid-cols-6 gap-2">
              {AVATAR_BADGES.map((badge) => {
                const IconComp = badge.Icon;
                const selected = profile.avatarBadge === badge.id;
                return (
                  <button
                    key={badge.id}
                    type="button"
                    onClick={() => onUpdateProfile({ ...profile, avatarBadge: badge.id })}
                    title={badge.label}
                    aria-label={badge.label}
                    className={`h-11 rounded-xl flex items-center justify-center transition-colors cursor-pointer ${
                      selected
                        ? 'ring-2'
                        : 'bg-slate-100 dark:bg-[#0A0C10] text-slate-500 dark:text-slate-400'
                    }`}
                    style={
                      selected
                        ? {
                            backgroundColor: `${badge.color}22`,
                            color: badge.color,
                            boxShadow: `inset 0 0 0 2px ${badge.color}`,
                          }
                        : undefined
                    }
                  >
                    <IconComp className="w-4 h-4" />
                  </button>
                );
              })}
            </div>

            <div>
              <label className="block text-[11px] font-medium text-slate-500 dark:text-slate-400 mb-1">
                Display Name
              </label>
              <input
                type="text"
                value={nameInput}
                onChange={(e) => setNameInput(e.target.value)}
                className="w-full min-h-[42px] px-3 rounded-xl bg-slate-50 dark:bg-[#0A0C10] border border-slate-200 dark:border-[#242B3D] text-sm text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-indigo-500"
              />
            </div>

            <div>
              <label className="block text-[11px] font-medium text-slate-500 dark:text-slate-400 mb-1">
                Bio
              </label>
              <textarea
                rows={2}
                value={bioInput}
                onChange={(e) => setBioInput(e.target.value)}
                className="w-full px-3 py-2 rounded-xl bg-slate-50 dark:bg-[#0A0C10] border border-slate-200 dark:border-[#242B3D] text-sm text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-indigo-500 resize-none"
              />
            </div>

            <button
              type="submit"
              className="w-full min-h-[42px] rounded-xl bg-[#5458F7] hover:bg-[#494DE8] text-white text-xs font-semibold inline-flex items-center justify-center gap-1.5 transition-colors cursor-pointer"
            >
              {savedToast ? (
                <>
                  <Check className="w-4 h-4" />
                  Saved
                </>
              ) : (
                'Save Profile'
              )}
            </button>
          </form>

          {typeof window !== 'undefined' && window.MexiNative?.closeLiveShell && (
            <div className="rounded-2xl bg-white dark:bg-[#111622] border border-slate-200/80 dark:border-[#1E2638] p-4 flex items-center justify-between gap-3">
              <div className="min-w-0">
                <div className="text-xs font-semibold text-slate-900 dark:text-slate-100">
                  Live Cloud Mode Active
                </div>
                <div className="text-[11px] text-slate-500 dark:text-slate-400">
                  Tap to view built-in offline settings.
                </div>
              </div>
              <button
                type="button"
                onClick={() => window.MexiNative?.closeLiveShell()}
                className="min-h-[36px] px-3 rounded-xl bg-slate-100 dark:bg-[#0A0C10] text-xs font-semibold text-slate-700 dark:text-slate-200 whitespace-nowrap shrink-0 cursor-pointer"
              >
                Offline Mode
              </button>
            </div>
          )}
        </div>
      )}

      {/* Prominent Bottom Sign Out Button */}
      <div className="pt-2">
        <button
          type="button"
          disabled={signingOut}
          onClick={handleSignOut}
          className="w-full min-h-[50px] rounded-2xl bg-white dark:bg-[#111622] hover:bg-slate-50 dark:hover:bg-[#171E2E] border border-slate-200/80 dark:border-[#1E2638] text-sm font-semibold text-slate-900 dark:text-white inline-flex items-center justify-center gap-2 transition-colors cursor-pointer"
        >
          <LogOut className="w-4 h-4" />
          {signingOut ? 'Signing Out...' : 'Sign Out'}
        </button>
      </div>
    </div>
  );
};
