import React, { useEffect, useState } from 'react';
import { User } from 'firebase/auth';
import {
  BadgeCheck,
  Check,
  Compass,
  Copy,
  Globe,
  LogOut,
  Palette,
  Rocket,
  SlidersHorizontal,
  Terminal,
  X,
  Zap,
} from 'lucide-react';
import { AvatarBadgeId, SavedWebsite, ThemeMode, UserAccessGrant, UserProfile } from '../types';
import {
  formatRemainingAccessLabel,
  isLifetimeGrant,
  normalizeAccessUsername,
} from '../utils/storage';

interface ProfileViewProps {
  profile: UserProfile;
  websites: SavedWebsite[];
  highScore: number;
  currentUser: User;
  isOwner: boolean;
  userAccessGrant: UserAccessGrant | null;
  onSignOut: () => Promise<void>;
  onUpdateProfile: (next: UserProfile) => void;
  onSelectAppTab?: () => void;
}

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
  userAccessGrant,
  onSignOut,
  onUpdateProfile,
}) => {
  const [editingProfile, setEditingProfile] = useState(false);
  const [nameInput, setNameInput] = useState(profile.name);
  const [bioInput, setBioInput] = useState(profile.bio);
  const [savedToast, setSavedToast] = useState(false);
  const [copiedUsername, setCopiedUsername] = useState(false);
  const [signingOut, setSigningOut] = useState(false);
  const [nowMs, setNowMs] = useState(() => Date.now());

  useEffect(() => {
    setNameInput(profile.name);
    setBioInput(profile.bio);
  }, [profile.name, profile.bio]);

  useEffect(() => {
    if (!userAccessGrant || isLifetimeGrant(userAccessGrant)) return;
    if (userAccessGrant.expiresAt - Date.now() > 86_400_000) return;
    const timer = window.setInterval(() => {
      setNowMs(Date.now());
    }, 15_000);
    return () => window.clearInterval(timer);
  }, [userAccessGrant]);

  const activeBadge =
    AVATAR_BADGES.find((b) => b.id === profile.avatarBadge) || AVATAR_BADGES[0];

  const rawEmail = currentUser.email || '';
  const cleanUsername = normalizeAccessUsername(rawEmail) || 'mexi_user';
  const handleSlug = `@${cleanUsername}`;
  const displayName =
    nameInput.trim() || currentUser.displayName || rawEmail.split('@')[0] || profile.name;
  const initialLetter = displayName.charAt(0).toUpperCase() || 'M';

  const freeApps = websites.filter((w) => w.tier === 'free');
  const paidApps = websites.filter((w) => w.tier === 'paid');

  const accessStatus = userAccessGrant ? formatRemainingAccessLabel(userAccessGrant, nowMs) : null;

  const renderAccountStatusPill = () => {
    if (accessStatus) {
      if (accessStatus.active) {
        return (
          <div className="inline-flex items-center justify-center px-4 py-1.5 rounded-full bg-emerald-500/15 border border-emerald-500/35 text-xs font-semibold text-emerald-400 tabular-nums">
            Account Active · {accessStatus.text}
          </div>
        );
      }
      return (
        <div className="inline-flex items-center justify-center px-4 py-1.5 rounded-full bg-red-500/15 border border-red-500/35 text-xs font-semibold text-red-400">
          Access Expired · {accessStatus.text}
        </div>
      );
    }

    if (isOwner) {
      return (
        <div className="inline-flex items-center justify-center px-4 py-1.5 rounded-full bg-emerald-500/15 border border-emerald-500/35 text-xs font-semibold text-emerald-400">
          Account Active · Lifetime
        </div>
      );
    }

    return (
      <div className="inline-flex items-center justify-center px-4 py-1.5 rounded-full bg-slate-200/70 dark:bg-[#141923] border border-slate-300/60 dark:border-[#242C3D] text-xs font-medium text-slate-600 dark:text-slate-400">
        No Active Plan · Share {handleSlug}
      </div>
    );
  };

  const handleCopyUsername = () => {
    navigator.clipboard?.writeText(handleSlug);
    setCopiedUsername(true);
    window.setTimeout(() => setCopiedUsername(false), 1600);
  };

  const handleSaveDetails = (e: React.FormEvent) => {
    e.preventDefault();
    onUpdateProfile({
      ...profile,
      name: nameInput.trim() || 'Alex Rivera',
      bio: bioInput.trim(),
    });
    setSavedToast(true);
    window.setTimeout(() => {
      setSavedToast(false);
      setEditingProfile(false);
    }, 800);
  };

  const handleSignOut = async () => {
    setSigningOut(true);
    try {
      await onSignOut();
    } finally {
      setSigningOut(false);
    }
  };

  return (
    <div className="flex flex-col h-full overflow-y-auto px-4 pt-4 pb-6 space-y-4 bg-[#F6F7FB] dark:bg-[#0A0C10]">
      <h2 className="text-base font-bold tracking-tight text-slate-900 dark:text-white text-center">
        Profile
      </h2>

      {/* Centered Hero Avatar + Handle + Account Active Status */}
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

        <div className="mt-1 flex items-center justify-center gap-1.5">
          <span className="text-xs text-slate-500 dark:text-slate-400">{handleSlug}</span>
          <button
            type="button"
            onClick={handleCopyUsername}
            aria-label={`Copy username ${handleSlug}`}
            className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-slate-200/70 dark:bg-[#171E2E] hover:bg-slate-300/70 dark:hover:bg-[#1F293D] text-[10.5px] font-semibold text-slate-700 dark:text-slate-300 transition-colors cursor-pointer"
          >
            {copiedUsername ? (
              <>
                <Check className="w-3 h-3 text-emerald-400" />
                Copied
              </>
            ) : (
              <>
                <Copy className="w-3 h-3" />
                Copy
              </>
            )}
          </button>
        </div>

        <div className="mt-3">{renderAccountStatusPill()}</div>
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
          onClick={() => setEditingProfile(true)}
          className="min-h-[40px] px-4 py-2 rounded-xl bg-[#5458F7] hover:bg-[#494DE8] text-white text-xs font-semibold inline-flex items-center gap-1.5 shrink-0 transition-colors cursor-pointer"
        >
          <SlidersHorizontal className="w-3.5 h-3.5" />
          Edit Profile
        </button>
      </div>

      {/* Prominent Sign Out Button */}
      <div className="pt-1">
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

      {/* Edit Profile Modal Sheet */}
      {editingProfile && (
        <div
          className="fixed inset-0 z-50 bg-black/70 backdrop-blur-xs flex items-end sm:items-center justify-center sm:p-4"
          style={{
            paddingTop: 'env(safe-area-inset-top)',
            paddingBottom: 'env(safe-area-inset-bottom)',
          }}
        >
          <div className="w-full max-w-md max-h-[92%] overflow-y-auto rounded-t-3xl sm:rounded-3xl bg-white dark:bg-[#111622] border border-slate-200 dark:border-[#1E2638] p-5 shadow-2xl space-y-4">
            <div className="flex items-center justify-between gap-3">
              <div>
                <h3 className="text-base font-bold text-slate-900 dark:text-white">Edit Profile</h3>
                <p className="text-[11px] text-slate-500 dark:text-slate-400">
                  Manage your profile details and settings
                </p>
              </div>
              <button
                type="button"
                onClick={() => setEditingProfile(false)}
                className="min-w-[38px] min-h-[38px] rounded-xl flex items-center justify-center text-slate-500 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                aria-label="Close Edit Profile"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="rounded-2xl bg-slate-50 dark:bg-[#0D111B] border border-slate-200/80 dark:border-[#1E2638] p-4 flex flex-col items-center text-center gap-3">
              <div
                className="w-16 h-16 rounded-full flex items-center justify-center border-2 border-[#38BDF8]"
                style={{ backgroundColor: isOwner ? '#4F46E5' : '#1E6F2B' }}
              >
                <span className="text-2xl font-semibold text-white leading-none select-none">
                  {initialLetter}
                </span>
              </div>
              {renderAccountStatusPill()}
            </div>

            <form onSubmit={handleSaveDetails} className="space-y-3.5">
              <div>
                <div className="text-xs font-semibold text-slate-900 dark:text-slate-100 mb-2">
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

              <div>
                <div className="text-xs font-semibold text-slate-900 dark:text-slate-100 mb-2">
                  Avatar Badge · {activeBadge.label}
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
                  Username (@handle)
                </label>
                <div className="flex items-center gap-2">
                  <input
                    type="text"
                    readOnly
                    value={handleSlug}
                    className="flex-1 min-h-[42px] px-3 rounded-xl bg-slate-100 dark:bg-[#0A0C10] border border-slate-200 dark:border-[#242B3D] text-sm text-slate-600 dark:text-slate-300 focus:outline-none"
                  />
                  <button
                    type="button"
                    onClick={handleCopyUsername}
                    className="min-h-[42px] px-3.5 rounded-xl bg-slate-200 dark:bg-[#1B202B] text-xs font-semibold text-slate-800 dark:text-slate-200 inline-flex items-center gap-1.5 cursor-pointer"
                  >
                    {copiedUsername ? (
                      <>
                        <Check className="w-3.5 h-3.5 text-emerald-400" />
                        Copied
                      </>
                    ) : (
                      <>
                        <Copy className="w-3.5 h-3.5" />
                        Copy
                      </>
                    )}
                  </button>
                </div>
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
                className="w-full min-h-[44px] rounded-xl bg-[#5458F7] hover:bg-[#494DE8] text-white text-xs font-semibold inline-flex items-center justify-center gap-1.5 transition-colors cursor-pointer"
              >
                {savedToast ? (
                  <>
                    <Check className="w-4 h-4" />
                    Saved
                  </>
                ) : (
                  'Save Changes'
                )}
              </button>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
