import React, { useEffect, useMemo, useRef, useState } from 'react';
import { User } from 'firebase/auth';
import {
  ArrowLeft,
  BadgeCheck,
  Bookmark,
  Camera,
  Check,
  Compass,
  Copy,
  Download,
  Globe,
  Heart,
  LayoutGrid,
  LogOut,
  MessageSquare,
  Palette,
  Rocket,
  ShieldAlert,
  ShieldCheck,
  SlidersHorizontal,
  Terminal,
  Trash2,
  UserCheck,
  UserPlus,
  Users,
  X,
  Zap,
} from 'lucide-react';
import {
  AvatarBadgeId,
  CommunityFollow,
  CommunityPost,
  CommunityReaction,
  CommunityUser,
  ThemeMode,
  UserAccessGrant,
  UserProfile,
} from '../types';
import {
  compressImageFileToDataUrl,
  prepareAvatarForCloud,
} from '../services/communityFirestore';
import {
  buildWhatsappUrl,
  formatRemainingAccessLabel,
  getUserAvatarColor,
  isLifetimeGrant,
  normalizeAccessUsername,
  normalizeWhatsappDigits,
} from '../utils/storage';

interface ProfileViewProps {
  profile: UserProfile;
  avatarColor?: string;
  currentAvatarUrl?: string;
  supportWhatsappNumber?: string;
  availableApkUpdate?: { version: string; url: string; notes?: string } | null;
  onOpenApkUpdate?: () => void;
  currentUser: User;
  isOwner: boolean;
  userAccessGrant: UserAccessGrant | null;
  users?: CommunityUser[];
  posts: CommunityPost[];
  follows: CommunityFollow[];
  likes: CommunityReaction[];
  saves: CommunityReaction[];
  onSignOut: () => Promise<void>;
  onUpdateProfile: (next: UserProfile) => void;
  onOpenChatTab?: () => void;
  onOpenHomeTab?: () => void;
  onDeletePost?: (postId: string) => Promise<void>;
  onToggleLike?: (postId: string) => Promise<void>;
  onToggleSave?: (postId: string) => Promise<void>;
  onToggleFollow?: (target: {
    uid: string;
    username: string;
    displayName: string;
  }) => Promise<void>;
}

type ProfileSectionTab = 'posts' | 'saved' | 'likes';
type ConnectionsSheetMode = 'followers' | 'following' | 'friends' | null;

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
  avatarColor,
  currentAvatarUrl = '',
  supportWhatsappNumber = '',
  availableApkUpdate = null,
  onOpenApkUpdate,
  currentUser,
  isOwner,
  userAccessGrant,
  users = [],
  posts,
  follows,
  likes,
  saves,
  onSignOut,
  onUpdateProfile,
  onOpenChatTab,
  onOpenHomeTab,
  onDeletePost,
  onToggleLike,
  onToggleSave,
  onToggleFollow,
}) => {
  const [editingProfile, setEditingProfile] = useState(false);
  const [topUpOpen, setTopUpOpen] = useState(false);
  const [whatsappLaunching, setWhatsappLaunching] = useState(false);
  const launchTimerRef = useRef<number | null>(null);
  const avatarFileInputRef = useRef<HTMLInputElement | null>(null);
  const [profileTab, setProfileTab] = useState<ProfileSectionTab>('posts');
  const [connectionsSheet, setConnectionsSheet] = useState<ConnectionsSheetMode>(null);
  const [nameInput, setNameInput] = useState(profile.name);
  const [bioInput, setBioInput] = useState(profile.bio);
  const [avatarImgError, setAvatarImgError] = useState(false);
  const [brokenAvatarMap, setBrokenAvatarMap] = useState<Record<string, boolean>>({});
  const [photoUpdating, setPhotoUpdating] = useState(false);
  const [savedToast, setSavedToast] = useState(false);
  const [copiedUsername, setCopiedUsername] = useState(false);
  const [signingOut, setSigningOut] = useState(false);
  const [nowMs, setNowMs] = useState(() => Date.now());

  useEffect(() => {
    setNameInput(profile.name);
    setBioInput(profile.bio);
  }, [profile.name, profile.bio]);

  useEffect(() => {
    return () => {
      if (launchTimerRef.current !== null) {
        window.clearTimeout(launchTimerRef.current);
      }
    };
  }, []);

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
  const resolvedAvatarColor =
    avatarColor || getUserAvatarColor(rawEmail || currentUser.uid || cleanUsername, isOwner);
  const effectiveAvatarUrl = (
    profile.avatarDataUrl ||
    currentAvatarUrl ||
    currentUser.photoURL ||
    ''
  ).trim();

  useEffect(() => {
    setAvatarImgError(false);
  }, [effectiveAvatarUrl]);

  const handleAvatarFileSelected = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setPhotoUpdating(true);
    try {
      const rawDataUrl = await compressImageFileToDataUrl(file);
      const compactAvatarUrl = (await prepareAvatarForCloud(rawDataUrl)) || rawDataUrl;
      onUpdateProfile({
        ...profile,
        avatarDataUrl: compactAvatarUrl,
      });
    } catch {
      // Ignore oversized or invalid photo selection
    } finally {
      setPhotoUpdating(false);
    }
  };

  const userByUid = useMemo(() => {
    const map = new Map<string, CommunityUser>();
    for (const u of users) {
      map.set(u.uid, u);
    }
    return map;
  }, [users]);

  const userByUsername = useMemo(() => {
    const map = new Map<string, CommunityUser>();
    for (const u of users) {
      const key = normalizeAccessUsername(u.username);
      if (key) map.set(key, u);
    }
    return map;
  }, [users]);

  // Followers, Following, Friends (mutual follows — matched by uid or username)
  const followerRows = useMemo(
    () =>
      follows.filter(
        (f) =>
          f.targetUid === currentUser.uid ||
          (cleanUsername && normalizeAccessUsername(f.targetUsername) === cleanUsername)
      ),
    [follows, currentUser.uid, cleanUsername]
  );
  const followingRows = useMemo(
    () =>
      follows.filter(
        (f) =>
          f.followerUid === currentUser.uid ||
          (cleanUsername && normalizeAccessUsername(f.followerUsername) === cleanUsername)
      ),
    [follows, currentUser.uid, cleanUsername]
  );

  const followerUidSet = useMemo(() => {
    const set = new Set<string>();
    for (const f of followerRows) {
      set.add(f.followerUid);
      const u = normalizeAccessUsername(f.followerUsername);
      if (u) set.add(u);
    }
    return set;
  }, [followerRows]);

  const followingUidSet = useMemo(() => {
    const set = new Set<string>();
    for (const f of followingRows) {
      set.add(f.targetUid);
      const u = normalizeAccessUsername(f.targetUsername);
      if (u) set.add(u);
    }
    return set;
  }, [followingRows]);

  const friendRows = useMemo(
    () =>
      followingRows.filter(
        (f) =>
          followerUidSet.has(f.targetUid) ||
          followerUidSet.has(normalizeAccessUsername(f.targetUsername))
      ),
    [followingRows, followerUidSet]
  );

  // Posts, Saved, Likes
  const myPosts = useMemo(
    () => posts.filter((p) => p.authorUid === currentUser.uid),
    [posts, currentUser.uid]
  );

  const mySavedPostIdSet = useMemo(
    () => new Set(saves.filter((s) => s.uid === currentUser.uid).map((s) => s.postId)),
    [saves, currentUser.uid]
  );
  const myLikedPostIdSet = useMemo(
    () => new Set(likes.filter((l) => l.uid === currentUser.uid).map((l) => l.postId)),
    [likes, currentUser.uid]
  );

  const savedPosts = useMemo(
    () => posts.filter((p) => mySavedPostIdSet.has(p.id)),
    [posts, mySavedPostIdSet]
  );
  const likedPosts = useMemo(
    () => posts.filter((p) => myLikedPostIdSet.has(p.id)),
    [posts, myLikedPostIdSet]
  );

  const likeCountsByPost = useMemo(() => {
    const map: Record<string, number> = {};
    for (const l of likes) {
      map[l.postId] = (map[l.postId] || 0) + 1;
    }
    return map;
  }, [likes]);

  const hasGrantedApps = Boolean(userAccessGrant && userAccessGrant.appIds.length > 0);
  const accessStatus =
    hasGrantedApps && userAccessGrant ? formatRemainingAccessLabel(userAccessGrant, nowMs) : null;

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

    if (!isOwner) {
      return null;
    }

    return (
      <div className="inline-flex items-center justify-center px-4 py-1.5 rounded-full bg-slate-200/70 dark:bg-[#141923] border border-slate-300/60 dark:border-[#242C3D] text-xs font-medium text-slate-600 dark:text-slate-400">
        OWNER ACCOUNT
      </div>
    );
  };

  const handleCopyUsername = () => {
    navigator.clipboard?.writeText(handleSlug);
    setCopiedUsername(true);
    window.setTimeout(() => setCopiedUsername(false), 1600);
  };

  const officialWhatsappDigits = normalizeWhatsappDigits(supportWhatsappNumber);
  const officialWhatsappUrl = buildWhatsappUrl(officialWhatsappDigits);
  const officialPhoneDisplay = officialWhatsappDigits ? `+${officialWhatsappDigits}` : '';
  const officialRepName = 'Mexi Official Support';
  const whatsappPrefillText = "Hello! I'm interested in Mexi\nI want Recharge";
  const officialWhatsappPrefillUrl = officialWhatsappUrl
    ? `${officialWhatsappUrl}?text=${encodeURIComponent(whatsappPrefillText)}`
    : null;
  const nativeWhatsappDeepLink = officialWhatsappDigits
    ? `whatsapp://send?phone=${officialWhatsappDigits}&text=${encodeURIComponent(whatsappPrefillText)}`
    : null;

  const handleChatOnWhatsApp = () => {
    if (!officialWhatsappPrefillUrl || !nativeWhatsappDeepLink) return;
    if (launchTimerRef.current !== null) {
      window.clearTimeout(launchTimerRef.current);
    }
    setWhatsappLaunching(true);

    launchTimerRef.current = window.setTimeout(() => {
      const isAndroid = typeof window !== 'undefined' && Boolean(window.MexiNative);
      if (isAndroid) {
        if (window.MexiNative?.openExternalUrl) {
          window.MexiNative.openExternalUrl(nativeWhatsappDeepLink);
        } else {
          const anchor = document.createElement('a');
          anchor.href = nativeWhatsappDeepLink;
          document.body.appendChild(anchor);
          anchor.click();
          document.body.removeChild(anchor);
        }
      } else {
        const anchor = document.createElement('a');
        anchor.href = officialWhatsappPrefillUrl;
        anchor.target = '_blank';
        anchor.rel = 'noopener noreferrer';
        document.body.appendChild(anchor);
        anchor.click();
        document.body.removeChild(anchor);
      }

      launchTimerRef.current = window.setTimeout(() => {
        setWhatsappLaunching(false);
        launchTimerRef.current = null;
      }, 350);
    }, 550);
  };

  const handleSaveDetails = (e: React.FormEvent) => {
    e.preventDefault();
    onUpdateProfile({
      ...profile,
      name:
        nameInput.trim() ||
        currentUser.displayName ||
        (rawEmail ? rawEmail.split('@')[0] : '') ||
        'Member',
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

  const activeTabPosts =
    profileTab === 'posts' ? myPosts : profileTab === 'saved' ? savedPosts : likedPosts;

  const sheetPeople = useMemo(() => {
    if (connectionsSheet === 'followers') {
      return followerRows.map((f) => ({
        uid: f.followerUid,
        username: f.followerUsername,
        displayName: f.followerName,
      }));
    }
    if (connectionsSheet === 'following') {
      return followingRows.map((f) => ({
        uid: f.targetUid,
        username: f.targetUsername,
        displayName: f.targetName,
      }));
    }
    if (connectionsSheet === 'friends') {
      return friendRows.map((f) => ({
        uid: f.targetUid,
        username: f.targetUsername,
        displayName: f.targetName,
      }));
    }
    return [];
  }, [connectionsSheet, followerRows, followingRows, friendRows]);

  if (topUpOpen) {
    return (
      <div className="flex flex-col h-full overflow-y-auto px-4 pt-4 pb-6 space-y-4 bg-[#F6F7FB] dark:bg-[#0A0C10]">
        {/* Header */}
        <div className="relative flex items-center justify-center min-h-[44px]">
          <button
            type="button"
            onClick={() => setTopUpOpen(false)}
            aria-label="Back to Profile"
            className="absolute left-0 w-11 h-11 rounded-xl flex items-center justify-center text-slate-700 dark:text-white hover:bg-slate-200/70 dark:hover:bg-[#141923] transition-colors cursor-pointer"
          >
            <ArrowLeft className="w-5 h-5" />
          </button>
          <h2 className="text-base font-bold tracking-tight text-slate-900 dark:text-white">
            Mexi Points &amp; Top-Up
          </h2>
        </div>

        {officialWhatsappUrl ? (
          <>
            {/* Official Representative WhatsApp Card */}
            <div className="rounded-2xl bg-white dark:bg-[#111622] border border-emerald-500/35 p-4 space-y-4 shadow-xs">
              <div className="flex items-start gap-3">
                <div className="w-12 h-12 rounded-full bg-emerald-500/15 border border-emerald-500/40 text-emerald-500 flex items-center justify-center shrink-0 mt-0.5">
                  <MessageSquare className="w-5 h-5" />
                </div>
                <div className="min-w-0 flex-1 space-y-0.5">
                  <div className="flex items-center gap-1.5">
                    <span className="text-sm font-bold text-slate-900 dark:text-white truncate">
                      {officialRepName}
                    </span>
                    <BadgeCheck className="w-4 h-4 text-emerald-500 shrink-0" />
                  </div>
                  <div className="text-xs font-medium text-emerald-600 dark:text-emerald-400">
                    Official Points &amp; Recharge Representative
                  </div>
                  <div className="text-[11px] text-emerald-600 dark:text-emerald-400 pt-0.5">
                    WhatsApp Link:
                  </div>
                  <button
                    type="button"
                    onClick={handleChatOnWhatsApp}
                    className="block text-left text-xs font-medium text-emerald-600 dark:text-emerald-400 hover:underline break-all cursor-pointer"
                  >
                    {officialWhatsappUrl}
                  </button>
                  <div className="text-[11px] text-slate-500 dark:text-slate-400 pt-0.5">
                    Direct Contact: {officialPhoneDisplay}
                  </div>
                </div>
              </div>

              <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
                To recharge or get access for your account ({handleSlug}), directly contact our representative on WhatsApp.
              </p>

              <button
                type="button"
                onClick={handleChatOnWhatsApp}
                disabled={whatsappLaunching}
                className="w-full min-h-[48px] px-4 rounded-xl bg-[#22C55E] hover:bg-[#16A34A] disabled:opacity-80 text-white text-sm font-bold flex items-center justify-center gap-2 transition-colors shadow-sm cursor-pointer"
              >
                <MessageSquare className="w-4 h-4" />
                Contact Us
              </button>
            </div>

            {/* Verified Official Security Card */}
            <div className="rounded-2xl bg-white dark:bg-[#111622] border border-slate-200/80 dark:border-[#1E2638] p-4 flex items-start gap-3 shadow-xs">
              <div className="w-10 h-10 rounded-full bg-sky-500/15 text-sky-500 dark:text-sky-400 flex items-center justify-center shrink-0 mt-0.5">
                <ShieldCheck className="w-5 h-5" />
              </div>
              <div className="min-w-0 space-y-1">
                <div className="text-sm font-bold text-slate-900 dark:text-white">
                  Verified Official Security
                </div>
                <p className="text-xs text-slate-500 dark:text-slate-400 leading-relaxed break-words">
                  Only send funds to our official WhatsApp contact ({officialPhoneDisplay}) via {officialWhatsappUrl}. Avoid any 3rd party impersonators.
                </p>
              </div>
            </div>
          </>
        ) : (
          <div className="rounded-2xl bg-white dark:bg-[#111622] border border-amber-500/35 p-5 space-y-4 shadow-xs text-center">
            <div className="w-12 h-12 rounded-full bg-amber-500/15 text-amber-500 flex items-center justify-center mx-auto">
              <ShieldAlert className="w-6 h-6" />
            </div>
            <div className="space-y-1.5">
              <h3 className="text-sm font-bold text-slate-900 dark:text-white">
                WhatsApp Top-Up Currently Unavailable
              </h3>
              <p className="text-xs text-slate-500 dark:text-slate-400 leading-relaxed">
                No official WhatsApp recharge number has been added by the admin yet. Please do not send funds to any third-party number—use in-app Support Chat or check back shortly.
              </p>
            </div>
            <div className="flex flex-col sm:flex-row gap-2 pt-1">
              <button
                type="button"
                onClick={() => {
                  setTopUpOpen(false);
                  onOpenChatTab?.();
                }}
                className="flex-1 min-h-[44px] px-4 rounded-xl bg-[#5458F7] hover:bg-[#494DE8] text-white text-xs font-semibold inline-flex items-center justify-center gap-1.5 transition-colors cursor-pointer"
              >
                <MessageSquare className="w-4 h-4" />
                Open Support Chat
              </button>
              <button
                type="button"
                onClick={() => setTopUpOpen(false)}
                className="flex-1 min-h-[44px] px-4 rounded-xl bg-slate-100 dark:bg-[#171E2E] hover:bg-slate-200 dark:hover:bg-[#1F293D] text-slate-800 dark:text-slate-200 text-xs font-semibold inline-flex items-center justify-center gap-1.5 transition-colors cursor-pointer"
              >
                <ArrowLeft className="w-4 h-4" />
                Back to Profile
              </button>
            </div>
          </div>
        )}

        {whatsappLaunching && (
          <div className="fixed inset-0 z-50 bg-black/50 backdrop-blur-[1px] flex items-center justify-center p-6">
            <div className="w-full max-w-[310px] rounded-xl bg-white px-5 py-4.5 flex items-center gap-4 shadow-2xl">
              <span
                className="w-8 h-8 rounded-full border-[3px] border-emerald-500/20 border-t-[#22C55E] animate-spin shrink-0"
                aria-hidden="true"
              />
              <span className="text-sm font-medium text-slate-800">
                Please wait a moment...
              </span>
            </div>
          </div>
        )}
      </div>
    );
  }

  return (
    <div className="flex flex-col h-full overflow-y-auto px-4 pt-4 pb-6 space-y-4 bg-[#F6F7FB] dark:bg-[#0A0C10]">
      <div className="relative flex items-center justify-center">
        <h2 className="text-base font-bold tracking-tight text-slate-900 dark:text-white">
          Profile
        </h2>
        <button
          type="button"
          onClick={() => setEditingProfile(true)}
          aria-label="Edit Profile"
          title="Edit Profile & Theme"
          className="absolute right-0 w-11 h-11 rounded-xl flex items-center justify-center text-slate-500 dark:text-slate-400 hover:bg-slate-200/70 dark:hover:bg-[#141923] hover:text-slate-900 dark:hover:text-white transition-colors cursor-pointer"
        >
          <SlidersHorizontal className="w-4 h-4" />
        </button>
      </div>

      {/* Centered Hero Avatar + Handle + Status */}
      <div className="flex flex-col items-center text-center pt-1">
        <div
          className="w-[88px] h-[88px] rounded-full overflow-hidden flex items-center justify-center border-2 border-[#38BDF8] shadow-md"
          style={{ backgroundColor: resolvedAvatarColor }}
        >
          {effectiveAvatarUrl && !avatarImgError ? (
            <img
              src={effectiveAvatarUrl}
              alt={displayName}
              referrerPolicy="no-referrer"
              onError={() => setAvatarImgError(true)}
              className="w-full h-full object-cover"
            />
          ) : (
            <span className="text-[34px] font-semibold text-white leading-none select-none">
              {initialLetter}
            </span>
          )}
        </div>

        <div className="mt-3 flex items-center justify-center gap-1.5">
          <span className="text-xl font-bold text-slate-900 dark:text-white tracking-tight">
            {displayName}
          </span>
          <BadgeCheck className="w-5 h-5 text-[#38BDF8] shrink-0" />
        </div>

        <div className="mt-1 flex items-center justify-center">
          <span className="text-xs text-slate-500 dark:text-slate-400">{handleSlug}</span>
        </div>

        {(() => {
          const statusPill = renderAccountStatusPill();
          return statusPill ? <div className="mt-3">{statusPill}</div> : null;
        })()}
      </div>

      {/* Top Red Circle: 3-Column Social Stats Bar (Followers | Following | Friends) */}
      <div className="rounded-2xl bg-white dark:bg-[#111622] border border-slate-200/80 dark:border-[#1E2638] grid grid-cols-3 divide-x divide-slate-200/80 dark:divide-[#1E2638] py-2">
        <button
          type="button"
          onClick={() => setConnectionsSheet('followers')}
          className="min-h-[52px] flex flex-col items-center justify-center px-2 hover:bg-slate-50 dark:hover:bg-[#161D2C] rounded-l-2xl transition-colors cursor-pointer"
        >
          <span className="text-base font-bold text-slate-900 dark:text-white tabular-nums">
            {followerRows.length}
          </span>
          <span className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">Followers</span>
        </button>
        <button
          type="button"
          onClick={() => setConnectionsSheet('following')}
          className="min-h-[52px] flex flex-col items-center justify-center px-2 hover:bg-slate-50 dark:hover:bg-[#161D2C] transition-colors cursor-pointer"
        >
          <span className="text-base font-bold text-slate-900 dark:text-white tabular-nums">
            {followingRows.length}
          </span>
          <span className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">Following</span>
        </button>
        <button
          type="button"
          onClick={() => setConnectionsSheet('friends')}
          className="min-h-[52px] flex flex-col items-center justify-center px-2 hover:bg-slate-50 dark:hover:bg-[#161D2C] rounded-r-2xl transition-colors cursor-pointer"
        >
          <span className="text-base font-bold text-emerald-500 tabular-nums">
            {friendRows.length}
          </span>
          <span className="text-[11px] text-emerald-500 font-medium mt-0.5">Friends 🤝</span>
        </button>
      </div>

      {isOwner && availableApkUpdate && onOpenApkUpdate && (
        <button
          type="button"
          onClick={onOpenApkUpdate}
          className="w-full rounded-2xl bg-violet-600/12 dark:bg-violet-500/15 border border-violet-500/35 px-4 py-3 flex items-center justify-between gap-3 text-left hover:bg-violet-600/18 dark:hover:bg-violet-500/20 transition-colors cursor-pointer"
        >
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-9 h-9 rounded-xl bg-violet-600 text-white flex items-center justify-center shrink-0">
              <Download className="w-4 h-4" />
            </div>
            <div className="min-w-0">
              <div className="text-xs font-bold text-slate-900 dark:text-white leading-tight truncate">
                Update Available ({/^v/i.test(availableApkUpdate.version) ? availableApkUpdate.version : `v${availableApkUpdate.version}`})
              </div>
              <div className="text-[11px] text-violet-600 dark:text-violet-300 truncate mt-0.5">
                Tap to download &amp; update without losing data
              </div>
            </div>
          </div>
          <span className="px-2.5 py-1.5 rounded-lg bg-violet-600 text-white text-[11px] font-bold shrink-0">
            Update
          </span>
        </button>
      )}

      {/* Middle Red Circle: Wallet Card with Top-Up Action (Unchanged) */}
      <div className="rounded-2xl bg-white dark:bg-[#111622] border border-slate-200/80 dark:border-[#1E2638] px-4 py-3.5 flex items-center justify-between gap-3">
        <div className="min-w-0">
          <div className="flex items-center gap-2">
            <span className="text-[10px] font-semibold tracking-wider uppercase text-slate-500 dark:text-slate-400">
              MEXI POINTS WALLET
            </span>
            <span className="px-1.5 py-[1px] rounded bg-teal-500/15 text-teal-400 text-[10px] font-semibold">
              Live
            </span>
          </div>
          <div className="text-lg font-bold text-slate-900 dark:text-white mt-0.5">
            DK Official
          </div>
        </div>
        <button
          type="button"
          onClick={() => setTopUpOpen(true)}
          className="min-h-[44px] px-4 py-2 rounded-xl bg-[#5458F7] hover:bg-[#494DE8] text-white text-xs font-semibold inline-flex items-center gap-1.5 shrink-0 transition-colors cursor-pointer whitespace-nowrap"
        >
          <MessageSquare className="w-3.5 h-3.5" />
          Top-Up
        </button>
      </div>

      {/* Bottom Red Circle: 3-Tab Profile Section Switcher (Posts | Saved | Likes) */}
      <div className="space-y-4">
        <div className="grid grid-cols-3 border-b border-slate-200/80 dark:border-[#1E2638]">
          {(
            [
              {
                id: 'posts',
                label: `Posts (${myPosts.length})`,
                Icon: LayoutGrid,
              },
              {
                id: 'saved',
                label: `Saved (${savedPosts.length})`,
                Icon: Bookmark,
              },
              {
                id: 'likes',
                label: `Likes (${likedPosts.length})`,
                Icon: Heart,
              },
            ] as Array<{
              id: ProfileSectionTab;
              label: string;
              Icon: React.ComponentType<{ className?: string }>;
            }>
          ).map((tab) => {
            const active = profileTab === tab.id;
            const IconComp = tab.Icon;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => setProfileTab(tab.id)}
                className={`min-h-[44px] px-1 flex items-center justify-center gap-1.5 text-xs font-semibold border-b-2 transition-colors whitespace-nowrap cursor-pointer ${
                  active
                    ? 'border-[#06B6D4] text-slate-900 dark:text-white'
                    : 'border-transparent text-slate-500 dark:text-slate-400 hover:text-slate-800 dark:hover:text-slate-200'
                }`}
              >
                <IconComp className={`w-3.5 h-3.5 shrink-0 ${active ? 'text-[#06B6D4]' : ''}`} />
                <span className="truncate">{tab.label}</span>
              </button>
            );
          })}
        </div>

        {activeTabPosts.length === 0 ? (
          <div className="py-8 flex flex-col items-center justify-center text-center">
            <div className="w-12 h-12 rounded-full bg-slate-200/80 dark:bg-[#171E2C] text-slate-500 dark:text-slate-400 flex items-center justify-center">
              {profileTab === 'posts' ? (
                <LayoutGrid className="w-5 h-5" />
              ) : profileTab === 'saved' ? (
                <Bookmark className="w-5 h-5" />
              ) : (
                <Heart className="w-5 h-5" />
              )}
            </div>
            <div className="mt-3 text-sm font-bold text-slate-900 dark:text-white">
              {profileTab === 'posts'
                ? 'No Posts Uploaded Yet'
                : profileTab === 'saved'
                  ? 'No Saved Posts Yet'
                  : 'No Liked Posts Yet'}
            </div>
            <p className="mt-1 text-xs text-slate-500 dark:text-slate-400 max-w-[260px]">
              {profileTab === 'posts'
                ? 'Photos and updates you publish to the community feed will appear here.'
                : profileTab === 'saved'
                  ? 'Tap Save on any post in the Home community feed to keep it here.'
                  : 'Tap Like on posts in the Home community feed to collect them here.'}
            </p>
          </div>
        ) : (
          <div className="space-y-2.5">
            {activeTabPosts.map((post) => {
              const liked = myLikedPostIdSet.has(post.id);
              const saved = mySavedPostIdSet.has(post.id);
              const isMine = post.authorUid === currentUser.uid;
              const likeTotal = likeCountsByPost[post.id] || 0;

              const postUsernameKey = normalizeAccessUsername(post.authorUsername);
              const isAvatarMine =
                isMine || (Boolean(cleanUsername) && postUsernameKey === cleanUsername);
              const matchedAuthor =
                userByUid.get(post.authorUid) ||
                (postUsernameKey ? userByUsername.get(postUsernameKey) : undefined);
              const resolvedPostAvatarUrl =
                (isAvatarMine ? effectiveAvatarUrl : '') ||
                matchedAuthor?.avatarUrl ||
                post.authorAvatarUrl ||
                '';
              const resolvedPostAvatarColor =
                (isAvatarMine ? resolvedAvatarColor : '') ||
                matchedAuthor?.avatarColor ||
                post.authorAvatarColor ||
                '#5458F7';
              const avatarErrorKey = `${post.id}::${resolvedPostAvatarUrl}`;
              const showPostAvatarImg =
                Boolean(resolvedPostAvatarUrl) && !brokenAvatarMap[avatarErrorKey];

              return (
                <div
                  key={post.id}
                  className="rounded-2xl bg-white dark:bg-[#111622] border border-slate-200/80 dark:border-[#1E2638] p-3 space-y-2.5"
                >
                  <div className="flex items-center justify-between gap-2">
                    <button
                      type="button"
                      onClick={() => onOpenHomeTab?.()}
                      className="flex items-center gap-2 min-w-0 text-left cursor-pointer"
                    >
                      <div
                        className="w-7 h-7 rounded-full overflow-hidden flex items-center justify-center text-[11px] font-bold text-white shrink-0"
                        style={{ backgroundColor: resolvedPostAvatarColor }}
                      >
                        {showPostAvatarImg ? (
                          <img
                            src={resolvedPostAvatarUrl}
                            alt={post.authorName}
                            referrerPolicy="no-referrer"
                            onError={() =>
                              setBrokenAvatarMap((prev) =>
                                prev[avatarErrorKey] ? prev : { ...prev, [avatarErrorKey]: true }
                              )
                            }
                            className="w-full h-full object-cover"
                          />
                        ) : (
                          post.authorName.charAt(0).toUpperCase() || 'M'
                        )}
                      </div>
                      <div className="min-w-0">
                        <div className="text-xs font-bold text-slate-900 dark:text-white truncate">
                          {post.authorName}
                        </div>
                        <div className="text-[10.5px] text-slate-500 dark:text-slate-400 truncate">
                          @{post.authorUsername}
                        </div>
                      </div>
                    </button>

                    <div className="flex items-center gap-1 shrink-0">
                      <button
                        type="button"
                        onClick={() => onToggleLike?.(post.id)}
                        aria-label="Toggle Like"
                        className={`min-h-[36px] px-2.5 rounded-lg inline-flex items-center gap-1 text-[11px] font-semibold cursor-pointer ${
                          liked
                            ? 'bg-rose-500/15 text-rose-400'
                            : 'text-slate-500 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-[#171E2E]'
                        }`}
                      >
                        <Heart className={`w-3.5 h-3.5 ${liked ? 'fill-current' : ''}`} />
                        <span className="tabular-nums">{likeTotal}</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => onToggleSave?.(post.id)}
                        aria-label="Toggle Save"
                        className={`min-h-[36px] px-2.5 rounded-lg inline-flex items-center gap-1 text-[11px] font-semibold cursor-pointer ${
                          saved
                            ? 'bg-cyan-500/15 text-[#06B6D4]'
                            : 'text-slate-500 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-[#171E2E]'
                        }`}
                      >
                        <Bookmark className={`w-3.5 h-3.5 ${saved ? 'fill-current' : ''}`} />
                      </button>
                      {(isMine || isOwner) && profileTab === 'posts' && (
                        <button
                          type="button"
                          onClick={() => onDeletePost?.(post.id)}
                          aria-label="Delete Post"
                          className="min-w-[36px] min-h-[36px] rounded-lg flex items-center justify-center text-slate-400 hover:text-red-400 hover:bg-red-500/10 cursor-pointer"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      )}
                    </div>
                  </div>

                  {post.text && (
                    <p className="text-xs text-slate-700 dark:text-slate-200 leading-relaxed whitespace-pre-wrap break-words">
                      {post.text}
                    </p>
                  )}

                  {post.imageDataUrl && (
                    <img
                      src={post.imageDataUrl}
                      alt={`Post by ${post.authorName}`}
                      referrerPolicy="no-referrer"
                      className="w-full max-h-[220px] object-cover rounded-xl bg-slate-100 dark:bg-[#0A0C10]"
                    />
                  )}
                </div>
              );
            })}
          </div>
        )}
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

      {/* Followers / Following / Friends Sheet */}
      {connectionsSheet && (
        <div
          className="fixed inset-0 z-50 bg-black/70 backdrop-blur-xs flex items-end sm:items-center justify-center sm:p-4"
          style={{
            paddingTop: 'env(safe-area-inset-top)',
            paddingBottom: 'env(safe-area-inset-bottom)',
          }}
        >
          <div className="w-full max-w-md max-h-[85%] overflow-y-auto rounded-t-3xl sm:rounded-3xl bg-white dark:bg-[#111622] border border-slate-200 dark:border-[#1E2638] p-5 shadow-2xl space-y-4">
            <div className="flex items-center justify-between gap-3">
              <div>
                <h3 className="text-base font-bold text-slate-900 dark:text-white capitalize">
                  {connectionsSheet === 'friends' ? 'Friends 🤝' : connectionsSheet}
                </h3>
                <p className="text-[11px] text-slate-500 dark:text-slate-400">
                  {connectionsSheet === 'friends'
                    ? 'Mutual followers appear here automatically'
                    : connectionsSheet === 'followers'
                      ? 'Members following your account'
                      : 'Members you follow on the Home feed'}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setConnectionsSheet(null)}
                className="min-w-[44px] min-h-[44px] rounded-xl flex items-center justify-center text-slate-500 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                aria-label="Close Connections"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {sheetPeople.length === 0 ? (
              <div className="py-8 flex flex-col items-center text-center">
                <div className="w-11 h-11 rounded-full bg-slate-100 dark:bg-[#171E2C] text-slate-400 flex items-center justify-center">
                  <Users className="w-5 h-5" />
                </div>
                <p className="mt-3 text-xs text-slate-500 dark:text-slate-400 max-w-[240px]">
                  No {connectionsSheet} yet. Discover members and follow people from the Home feed!
                </p>
                <button
                  type="button"
                  onClick={() => {
                    setConnectionsSheet(null);
                    onOpenHomeTab?.();
                  }}
                  className="mt-3 min-h-[40px] px-4 rounded-xl bg-[#5458F7] text-white text-xs font-semibold cursor-pointer"
                >
                  Open Home Feed
                </button>
              </div>
            ) : (
              <div className="space-y-2">
                {sheetPeople.map((person) => {
                  const isFollowing = followingUidSet.has(person.uid);
                  const isFriend = isFollowing && followerUidSet.has(person.uid);
                  const personUsernameKey = normalizeAccessUsername(person.username);
                  const matchedPerson =
                    userByUid.get(person.uid) ||
                    (personUsernameKey ? userByUsername.get(personUsernameKey) : undefined);
                  const personAvatarUrl = matchedPerson?.avatarUrl || '';
                  const personAvatarColor =
                    matchedPerson?.avatarColor ||
                    getUserAvatarColor(personUsernameKey || person.uid);
                  const personErrorKey = `conn_${person.uid}::${personAvatarUrl}`;
                  const showPersonAvatarImg =
                    Boolean(personAvatarUrl) && !brokenAvatarMap[personErrorKey];

                  return (
                    <div
                      key={person.uid}
                      className="rounded-2xl bg-slate-50 dark:bg-[#0D111B] border border-slate-200/80 dark:border-[#1E2638] px-3.5 py-2.5 flex items-center justify-between gap-3"
                    >
                      <div className="flex items-center gap-2.5 min-w-0">
                        <div
                          className="w-9 h-9 rounded-full overflow-hidden text-white text-xs font-bold flex items-center justify-center shrink-0"
                          style={{ backgroundColor: personAvatarColor }}
                        >
                          {showPersonAvatarImg ? (
                            <img
                              src={personAvatarUrl}
                              alt={person.displayName}
                              referrerPolicy="no-referrer"
                              onError={() =>
                                setBrokenAvatarMap((prev) =>
                                  prev[personErrorKey] ? prev : { ...prev, [personErrorKey]: true }
                                )
                              }
                              className="w-full h-full object-cover"
                            />
                          ) : (
                            person.displayName.charAt(0).toUpperCase() || 'M'
                          )}
                        </div>
                        <div className="min-w-0">
                          <div className="text-xs font-bold text-slate-900 dark:text-white truncate">
                            {person.displayName}
                          </div>
                          <div className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                            @{person.username}
                          </div>
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={() => onToggleFollow?.(person)}
                        className={`min-h-[38px] px-3 rounded-xl text-xs font-semibold inline-flex items-center gap-1.5 shrink-0 cursor-pointer ${
                          isFollowing
                            ? 'bg-slate-200 dark:bg-[#1B2233] text-slate-800 dark:text-slate-200'
                            : 'bg-[#5458F7] text-white'
                        }`}
                      >
                        {isFollowing ? (
                          <>
                            <UserCheck className="w-3.5 h-3.5 text-emerald-400" />
                            {isFriend ? 'Friends 🤝' : 'Following'}
                          </>
                        ) : (
                          <>
                            <UserPlus className="w-3.5 h-3.5" />
                            Follow Back
                          </>
                        )}
                      </button>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      )}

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
                className="min-w-[44px] min-h-[44px] rounded-xl flex items-center justify-center text-slate-500 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                aria-label="Close Edit Profile"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="rounded-2xl bg-slate-50 dark:bg-[#0D111B] border border-slate-200/80 dark:border-[#1E2638] p-4 flex flex-col items-center text-center gap-3">
              <div
                className="w-16 h-16 rounded-full overflow-hidden flex items-center justify-center border-2 border-[#38BDF8]"
                style={{ backgroundColor: resolvedAvatarColor }}
              >
                {effectiveAvatarUrl && !avatarImgError ? (
                  <img
                    src={effectiveAvatarUrl}
                    alt={displayName}
                    referrerPolicy="no-referrer"
                    onError={() => setAvatarImgError(true)}
                    className="w-full h-full object-cover"
                  />
                ) : (
                  <span className="text-2xl font-semibold text-white leading-none select-none">
                    {initialLetter}
                  </span>
                )}
              </div>
              <input
                ref={avatarFileInputRef}
                type="file"
                accept="image/*"
                onChange={handleAvatarFileSelected}
                className="hidden"
              />
              <div className="flex items-center justify-center gap-2">
                <button
                  type="button"
                  disabled={photoUpdating}
                  onClick={() => avatarFileInputRef.current?.click()}
                  className="min-h-[34px] px-3 rounded-lg bg-slate-200/80 dark:bg-[#171E2E] hover:bg-slate-300/80 dark:hover:bg-[#1F293D] text-xs font-semibold text-slate-800 dark:text-slate-200 inline-flex items-center gap-1.5 cursor-pointer"
                >
                  <Camera className="w-3.5 h-3.5" />
                  {photoUpdating ? 'Updating...' : 'Change Photo'}
                </button>
                {profile.avatarDataUrl && (
                  <button
                    type="button"
                    onClick={() => onUpdateProfile({ ...profile, avatarDataUrl: undefined })}
                    className="min-h-[34px] px-3 rounded-lg bg-red-500/10 hover:bg-red-500/20 text-xs font-semibold text-red-400 cursor-pointer"
                  >
                    Reset Photo
                  </button>
                )}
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
                        className={`min-h-[40px] rounded-lg text-xs font-semibold transition-colors cursor-pointer ${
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
                  className="w-full min-h-[44px] px-3 rounded-xl bg-slate-50 dark:bg-[#0A0C10] border border-slate-200 dark:border-[#242B3D] text-sm text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-indigo-500"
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
                    className="flex-1 min-h-[44px] px-3 rounded-xl bg-slate-100 dark:bg-[#0A0C10] border border-slate-200 dark:border-[#242B3D] text-sm text-slate-600 dark:text-slate-300 focus:outline-none"
                  />
                  <button
                    type="button"
                    onClick={handleCopyUsername}
                    className="min-h-[44px] px-3.5 rounded-xl bg-slate-200 dark:bg-[#1B202B] text-xs font-semibold text-slate-800 dark:text-slate-200 inline-flex items-center gap-1.5 cursor-pointer"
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
