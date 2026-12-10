import React, { useEffect, useState } from 'react';
import { Check, Compass, Globe, Palette, Rocket, Terminal, Zap } from 'lucide-react';
import { AvatarBadgeId, ThemeMode, UserProfile } from '../types';

interface ProfileViewProps {
  profile: UserProfile;
  savedAppsCount: number;
  highScore: number;
  onUpdateProfile: (next: UserProfile) => void;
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
  savedAppsCount,
  highScore,
  onUpdateProfile,
}) => {
  const [nameInput, setNameInput] = useState(profile.name);
  const [bioInput, setBioInput] = useState(profile.bio);
  const [savedToast, setSavedToast] = useState(false);

  useEffect(() => {
    setNameInput(profile.name);
    setBioInput(profile.bio);
  }, [profile.name, profile.bio]);

  const activeBadge =
    AVATAR_BADGES.find((b) => b.id === profile.avatarBadge) || AVATAR_BADGES[0];
  const ActiveIcon = activeBadge.Icon;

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

  return (
    <div className="flex flex-col h-full overflow-y-auto px-4 pt-4 pb-6 space-y-4">
      <h2 className="text-xl font-bold tracking-tight text-slate-900 dark:text-slate-100">
        Profile
      </h2>

      <div className="rounded-3xl bg-white dark:bg-[#171E2C] border border-slate-200/80 dark:border-slate-800 p-4 flex items-center gap-4">
        <div
          className="w-16 h-16 rounded-full flex items-center justify-center shrink-0"
          style={{
            backgroundColor: `${activeBadge.color}22`,
            color: activeBadge.color,
          }}
        >
          <ActiveIcon className="w-8 h-8" />
        </div>
        <div className="min-w-0">
          <div className="text-lg font-bold text-slate-900 dark:text-slate-100 truncate">
            {nameInput.trim() || profile.name}
          </div>
          <div className="text-xs text-slate-500 dark:text-slate-400 line-clamp-2 mt-0.5">
            {bioInput.trim() || 'No bio added yet.'}
          </div>
        </div>
      </div>

      <div className="grid grid-cols-2 gap-3">
        <div className="rounded-2xl bg-white dark:bg-[#171E2C] border border-slate-200/80 dark:border-slate-800 p-4">
          <div className="text-xs font-medium text-slate-500 dark:text-slate-400">
            Saved Apps
          </div>
          <div className="text-2xl font-bold text-slate-900 dark:text-slate-100 tabular-nums mt-1">
            {savedAppsCount}
          </div>
        </div>
        <div className="rounded-2xl bg-white dark:bg-[#171E2C] border border-slate-200/80 dark:border-slate-800 p-4">
          <div className="text-xs font-medium text-slate-500 dark:text-slate-400">
            2048 High Score
          </div>
          <div className="text-2xl font-bold text-slate-900 dark:text-slate-100 tabular-nums mt-1">
            {highScore}
          </div>
        </div>
      </div>

      <div className="rounded-3xl bg-white dark:bg-[#171E2C] border border-slate-200/80 dark:border-slate-800 p-4 space-y-3">
        <div className="text-sm font-semibold text-slate-900 dark:text-slate-100">
          Appearance
        </div>
        <div className="grid grid-cols-3 gap-1 p-1 rounded-2xl bg-slate-100 dark:bg-[#0F141E]">
          {THEME_MODES.map((mode) => {
            const active = profile.themeMode === mode.value;
            return (
              <button
                key={mode.value}
                type="button"
                onClick={() => onUpdateProfile({ ...profile, themeMode: mode.value })}
                className={`min-h-[40px] rounded-xl text-xs font-semibold transition-colors cursor-pointer ${
                  active
                    ? 'bg-white dark:bg-[#171E2C] text-slate-900 dark:text-slate-100 shadow-xs'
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
        className="rounded-3xl bg-white dark:bg-[#171E2C] border border-slate-200/80 dark:border-slate-800 p-4 space-y-4"
      >
        <div className="space-y-2.5">
          <div className="text-sm font-semibold text-slate-900 dark:text-slate-100">
            Avatar Badge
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
                  className={`h-12 rounded-2xl flex items-center justify-center transition-colors cursor-pointer ${
                    selected
                      ? 'ring-2'
                      : 'bg-slate-100 dark:bg-[#0F141E] text-slate-500 dark:text-slate-400 hover:bg-slate-200/70 dark:hover:bg-slate-800'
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
                  <IconComp className="w-5 h-5" />
                </button>
              );
            })}
          </div>
        </div>

        <div className="space-y-3 pt-1">
          <div className="text-sm font-semibold text-slate-900 dark:text-slate-100">
            Profile Details
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
              Display Name
            </label>
            <input
              type="text"
              value={nameInput}
              onChange={(e) => setNameInput(e.target.value)}
              className="w-full min-h-[44px] px-3.5 rounded-xl bg-slate-50 dark:bg-[#0F141E] border border-slate-200 dark:border-slate-700 text-sm text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-[#1A56DB]"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
              Bio
            </label>
            <textarea
              rows={2}
              value={bioInput}
              onChange={(e) => setBioInput(e.target.value)}
              className="w-full px-3.5 py-2.5 rounded-xl bg-slate-50 dark:bg-[#0F141E] border border-slate-200 dark:border-slate-700 text-sm text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-[#1A56DB] resize-none"
            />
          </div>
          <button
            type="submit"
            className="w-full min-h-[44px] rounded-2xl bg-[#1A56DB] hover:bg-[#1648B8] text-white text-xs font-semibold inline-flex items-center justify-center gap-1.5 transition-colors cursor-pointer"
          >
            {savedToast ? (
              <>
                <Check className="w-4 h-4" />
                Profile Saved Locally
              </>
            ) : (
              'Save Profile'
            )}
          </button>
        </div>
      </form>

      {typeof window !== 'undefined' && window.MexiNative?.closeLiveShell && (
        <div className="rounded-3xl bg-white dark:bg-[#171E2C] border border-slate-200/80 dark:border-slate-800 p-4 flex items-center justify-between gap-3">
          <div className="min-w-0">
            <div className="text-xs font-semibold text-slate-900 dark:text-slate-100">
              Live Cloud Mode Active
            </div>
            <div className="text-[11px] text-slate-500 dark:text-slate-400">
              Updates sync automatically. Tap to view built-in offline settings.
            </div>
          </div>
          <button
            type="button"
            onClick={() => window.MexiNative?.closeLiveShell()}
            className="min-h-[38px] px-3 rounded-xl bg-slate-100 dark:bg-[#0F141E] text-xs font-semibold text-slate-700 dark:text-slate-200 whitespace-nowrap shrink-0 cursor-pointer"
          >
            Offline Mode
          </button>
        </div>
      )}
    </div>
  );
};
