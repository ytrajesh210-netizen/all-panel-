import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  ArrowLeft,
  ArrowRight,
  Check,
  ChevronLeft,
  Copy,
  Delete,
  ExternalLink,
  Lock,
  LockOpen,
  Pin,
  PinOff,
  Plus,
  Search,
  Shield,
  ShieldCheck,
  Trash2,
  X,
} from 'lucide-react';
import {
  claimPasscodeDeviceInCloud,
  createHubAppInCloud,
  getDeviceLockDocId,
  updateHubAppInCloud,
} from '../services/hubAppsFirestore';
import {
  AppTier,
  DeviceLockClaim,
  HubVisibilitySettings,
  SavedWebsite,
  UserAccessGrant,
} from '../types';
import {
  extractDomainLabel,
  isAppPinRevoked,
  isLifetimeGrant,
  loadUnlockedPaidApps,
  loadUserPinnedApps,
  removeUnlockedPaidApp,
  resolveUserPasscodeHash,
  saveUnlockedPaidApp,
  saveUserPinnedApps,
  verifyPaidPasscode,
  WEBSITE_ACCENT_PALETTE,
} from '../utils/storage';
import { AdminPanelModal } from './AdminPanelModal';

const OWNER_FIRESTORE_RULES = `rules_version = '2';
service cloud.firestore {
  match /databases/{database}/documents {
    match /{document=**} {
      allow read, write: if false;
    }

    function incoming() {
      return request.resource.data;
    }

    function existing() {
      return resource.data;
    }

    function isSignedIn() {
      return request.auth != null;
    }

    function isOwner() {
      return isSignedIn()
        && request.auth.token.email == 'ytrajesh210@gmail.com'
        && request.auth.token.email_verified == true;
    }

    function isValidId(id) {
      return id is string
        && id.size() >= 1
        && id.size() <= 128
        && id.matches('^[a-zA-Z0-9_-]+$');
    }

    function isValidPairId(id) {
      return id is string
        && id.size() >= 3
        && id.size() <= 260
        && id.matches('^[a-zA-Z0-9_-]+$');
    }

    function isValidHubApp(data) {
      return data.keys().hasAll(['id', 'name', 'url', 'accentColor', 'tier', 'isStarter', 'updatedAt'])
        && data.keys().hasOnly(['id', 'name', 'url', 'accentColor', 'tier', 'isStarter', 'createdAt', 'updatedAt'])
        && isValidId(data.id)
        && data.name is string && data.name.size() >= 1 && data.name.size() <= 80
        && data.url is string && data.url.size() >= 4 && data.url.size() <= 500 && data.url.matches('^https?://.+')
        && data.accentColor is string && data.accentColor.size() == 7 && data.accentColor.matches('^#[0-9a-fA-F]{6}$')
        && data.tier in ['free', 'paid']
        && data.isStarter is bool;
    }

    function isDeviceLockDocId(id) {
      return id is string && id.matches('^hub_lock_[a-zA-Z0-9_-]+$');
    }

    function isDeviceLockUrl(url) {
      return url is string && url.matches('^https://lock\\\\.mexi\\\\.local/\\\\?.+');
    }

    function isSafeImageUrl(url, maxLen) {
      return url is string
        && url.size() <= maxLen
        && (
          url == ''
          || url.matches('^https://.+')
          || url.matches('^data:image/(jpeg|jpg|png|webp|gif|avif);base64,.+')
        );
    }

    function isValidCommunityUser(data) {
      return data.keys().hasAll(['uid', 'username', 'displayName', 'avatarColor', 'bio', 'updatedAt'])
        && data.keys().hasOnly(['uid', 'username', 'displayName', 'avatarColor', 'avatarUrl', 'bio', 'updatedAt'])
        && isValidId(data.uid)
        && data.username is string && data.username.size() >= 1 && data.username.size() <= 64
        && data.displayName is string && data.displayName.size() >= 1 && data.displayName.size() <= 80
        && data.avatarColor is string && data.avatarColor.size() == 7 && data.avatarColor.matches('^#[0-9a-fA-F]{6}$')
        && (!('avatarUrl' in data) || isSafeImageUrl(data.avatarUrl, 150000))
        && data.bio is string && data.bio.size() <= 240;
    }

    function isValidCommunityPost(data) {
      return data.keys().hasAll([
          'id', 'authorUid', 'authorUsername', 'authorName', 'authorAvatarColor',
          'text', 'imageDataUrl', 'createdAt', 'updatedAt'
        ])
        && data.keys().hasOnly([
          'id', 'authorUid', 'authorUsername', 'authorName', 'authorAvatarColor',
          'authorAvatarUrl', 'text', 'imageDataUrl', 'createdAt', 'updatedAt'
        ])
        && isValidId(data.id)
        && isValidId(data.authorUid)
        && data.authorUsername is string && data.authorUsername.size() >= 1 && data.authorUsername.size() <= 64
        && data.authorName is string && data.authorName.size() >= 1 && data.authorName.size() <= 80
        && data.authorAvatarColor is string && data.authorAvatarColor.size() == 7 && data.authorAvatarColor.matches('^#[0-9a-fA-F]{6}$')
        && (!('authorAvatarUrl' in data) || isSafeImageUrl(data.authorAvatarUrl, 150000))
        && data.text is string && data.text.size() <= 500
        && isSafeImageUrl(data.imageDataUrl, 220000)
        && (data.text.size() > 0 || data.imageDataUrl.size() > 0);
    }

    function isValidCommunityFollow(data) {
      return data.keys().hasAll([
          'id', 'followerUid', 'followerUsername', 'followerName',
          'targetUid', 'targetUsername', 'targetName', 'createdAt'
        ])
        && data.keys().hasOnly([
          'id', 'followerUid', 'followerUsername', 'followerName',
          'targetUid', 'targetUsername', 'targetName', 'createdAt'
        ])
        && isValidPairId(data.id)
        && isValidId(data.followerUid)
        && isValidId(data.targetUid)
        && data.followerUid != data.targetUid
        && data.followerUsername is string && data.followerUsername.size() >= 1 && data.followerUsername.size() <= 64
        && data.followerName is string && data.followerName.size() >= 1 && data.followerName.size() <= 80
        && data.targetUsername is string && data.targetUsername.size() >= 1 && data.targetUsername.size() <= 64
        && data.targetName is string && data.targetName.size() >= 1 && data.targetName.size() <= 80;
    }

    function isValidCommunityReaction(data) {
      return data.keys().hasAll(['id', 'postId', 'uid', 'createdAt'])
        && data.keys().hasOnly(['id', 'postId', 'uid', 'createdAt'])
        && isValidPairId(data.id)
        && isValidId(data.postId)
        && isValidId(data.uid);
    }

    match /test/connection {
      allow get: if true;
      allow list, write: if false;
    }

    match /hub_apps/{appId} {
      allow get: if isValidId(appId);
      allow list: if true;

      allow create: if isValidId(appId)
        && isValidHubApp(incoming())
        && incoming().id == appId
        && incoming().createdAt == request.time
        && incoming().updatedAt == request.time
        && (isOwner() || (isSignedIn() && isDeviceLockDocId(appId) && incoming().name == 'SYS_DEVICE_LOCK' && isDeviceLockUrl(incoming().url)));

      allow update: if isOwner()
        && isValidId(appId)
        && isValidHubApp(incoming())
        && incoming().id == appId
        && incoming().createdAt == existing().createdAt
        && incoming().updatedAt == request.time
        && incoming().diff(existing()).affectedKeys().hasOnly(['name', 'url', 'accentColor', 'tier', 'isStarter', 'updatedAt']);

      allow delete: if isOwner() && isValidId(appId);
    }

    match /community_users/{userId} {
      allow get: if isSignedIn() && isValidId(userId);
      allow list: if isSignedIn();

      allow create, update: if isSignedIn()
        && isValidId(userId)
        && request.auth.uid == userId
        && isValidCommunityUser(incoming())
        && incoming().uid == userId
        && incoming().updatedAt == request.time;

      allow delete: if isOwner() && isValidId(userId);
    }

    match /community_posts/{postId} {
      allow get: if isSignedIn() && isValidId(postId);
      allow list: if isSignedIn();

      allow create: if isSignedIn()
        && isValidId(postId)
        && isValidCommunityPost(incoming())
        && incoming().id == postId
        && incoming().authorUid == request.auth.uid
        && incoming().createdAt == request.time
        && incoming().updatedAt == request.time;

      allow update: if isSignedIn()
        && isValidId(postId)
        && existing().authorUid == request.auth.uid
        && isValidCommunityPost(incoming())
        && incoming().id == postId
        && incoming().authorUid == existing().authorUid
        && incoming().createdAt == existing().createdAt
        && incoming().updatedAt == request.time
        && incoming().diff(existing()).affectedKeys().hasOnly(['text', 'updatedAt']);

      allow delete: if isSignedIn()
        && isValidId(postId)
        && (existing().authorUid == request.auth.uid || isOwner());
    }

    match /community_follows/{followId} {
      allow get: if isSignedIn() && isValidPairId(followId);
      allow list: if isSignedIn();

      allow create: if isSignedIn()
        && isValidPairId(followId)
        && isValidCommunityFollow(incoming())
        && incoming().id == followId
        && incoming().followerUid == request.auth.uid
        && followId == incoming().followerUid + '__' + incoming().targetUid
        && incoming().createdAt == request.time;

      allow delete: if isSignedIn()
        && isValidPairId(followId)
        && (existing().followerUid == request.auth.uid || isOwner());
    }

    match /community_likes/{likeId} {
      allow get: if isSignedIn() && isValidPairId(likeId);
      allow list: if isSignedIn();

      allow create: if isSignedIn()
        && isValidPairId(likeId)
        && isValidCommunityReaction(incoming())
        && incoming().id == likeId
        && incoming().uid == request.auth.uid
        && likeId == incoming().postId + '__' + incoming().uid
        && exists(/databases/$(database)/documents/community_posts/$(incoming().postId))
        && incoming().createdAt == request.time;

      allow delete: if isSignedIn()
        && isValidPairId(likeId)
        && (existing().uid == request.auth.uid || isOwner());
    }

    match /community_saves/{saveId} {
      allow get: if isSignedIn() && isValidPairId(saveId);
      allow list: if isSignedIn();

      allow create: if isSignedIn()
        && isValidPairId(saveId)
        && isValidCommunityReaction(incoming())
        && incoming().id == saveId
        && incoming().uid == request.auth.uid
        && saveId == incoming().postId + '__' + incoming().uid
        && exists(/databases/$(database)/documents/community_posts/$(incoming().postId))
        && incoming().createdAt == request.time;

      allow delete: if isSignedIn()
        && isValidPairId(saveId)
        && (existing().uid == request.auth.uid || isOwner());
    }
  }
}`;

interface AppHubViewProps {
  websites: SavedWebsite[];
  cloudApps: SavedWebsite[];
  appPinHashes: Record<string, string>;
  userAccessGrants: Record<string, UserAccessGrant>;
  currentUserAccess: UserAccessGrant | null;
  deviceLocks: Record<string, DeviceLockClaim>;
  currentUsername: string;
  myDeviceId: string;
  hasCloudSnapshot: boolean;
  visibility: HubVisibilitySettings;
  sessionNotice: string | null;
  onDismissSessionNotice: () => void;
  onForceReturnToAppHub: () => void;
  onOpenProfileTab?: () => void;
  onChangeVisibility: (next: HubVisibilitySettings) => Promise<void>;
  isOwner: boolean;
  userId: string;
  ownerEmail: string;
  onAddWebsite: (name: string, url: string, tier: AppTier) => void;
  onRemoveWebsite: (id: string) => void;
  onRestoreStarters: () => void;
}

export const AppHubView: React.FC<AppHubViewProps> = ({
  websites,
  cloudApps,
  appPinHashes,
  userAccessGrants,
  currentUserAccess,
  deviceLocks,
  currentUsername,
  myDeviceId,
  hasCloudSnapshot,
  visibility,
  sessionNotice,
  onDismissSessionNotice,
  onForceReturnToAppHub,
  onOpenProfileTab,
  onChangeVisibility,
  isOwner,
  userId,
  ownerEmail,
  onRemoveWebsite,
}) => {
  const [searchQuery, setSearchQuery] = useState('');
  const [showAddDialog, setShowAddDialog] = useState(false);
  const [showAdminPanel, setShowAdminPanel] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [siteName, setSiteName] = useState('');
  const [siteUrl, setSiteUrl] = useState('');
  const [siteTier, setSiteTier] = useState<AppTier>('paid');
  const [accentColor, setAccentColor] = useState<string>(WEBSITE_ACCENT_PALETTE[1]);
  const [submitting, setSubmitting] = useState(false);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const [urlError, setUrlError] = useState<string | null>(null);
  const [menuOpenId, setMenuOpenId] = useState<string | null>(null);
  const [activeWebSite, setActiveWebSite] = useState<SavedWebsite | null>(null);
  const [accessRequiredSite, setAccessRequiredSite] = useState<SavedWebsite | null>(null);
  const [lockingNoticeName, setLockingNoticeName] = useState<string | null>(null);
  const [unlockTargetSite, setUnlockTargetSite] = useState<SavedWebsite | null>(null);
  const [unlockPin, setUnlockPin] = useState('');
  const [unlockError, setUnlockError] = useState<string | null>(null);
  const [unlockSuccessAnim, setUnlockSuccessAnim] = useState(false);
  const [claimingDevice, setClaimingDevice] = useState(false);
  const [pinShakeAnim, setPinShakeAnim] = useState(false);
  const [localAlert, setLocalAlert] = useState<string | null>(null);
  const [nowMs, setNowMs] = useState(() => Date.now());
  const [timerEpoch, setTimerEpoch] = useState(0);
  const [activeExternalSite, setActiveExternalSite] = useState<SavedWebsite | null>(null);
  const [userPinnedIds, setUserPinnedIds] = useState<string[]>(() => loadUserPinnedApps(userId));
  const [userUnpinnedCloudIds, setUserUnpinnedCloudIds] = useState<string[]>(() =>
    loadUserPinnedApps(`${userId}_unpinned`)
  );
  const [unlockedApps, setUnlockedApps] = useState<Record<string, string>>(() =>
    loadUnlockedPaidApps(userId)
  );
  const [recentlyUnlockedTileIds, setRecentlyUnlockedTileIds] = useState<Record<string, boolean>>({});
  const [webLoading, setWebLoading] = useState(false);
  const [edgeSwipePull, setEdgeSwipePull] = useState(0);
  const pushedHistoryRef = useRef(false);
  const edgeSwipeStart = useRef<{ x: number; side: 'left' | 'right' } | null>(null);
  const longPressTimer = useRef<number | null>(null);
  const unlockLaunchTimerRef = useRef<number | null>(null);
  const prevReadyAppIdsRef = useRef<Set<string> | null>(null);

  useEffect(() => {
    return () => {
      if (unlockLaunchTimerRef.current !== null) {
        window.clearTimeout(unlockLaunchTimerRef.current);
      }
      if (longPressTimer.current !== null) {
        window.clearTimeout(longPressTimer.current);
      }
    };
  }, []);

  useEffect(() => {
    setUnlockedApps(loadUnlockedPaidApps(userId));
    setUserPinnedIds(loadUserPinnedApps(userId));
    setUserUnpinnedCloudIds(loadUserPinnedApps(`${userId}_unpinned`));
  }, [userId]);

  useEffect(() => {
    if (!hasCloudSnapshot) return;
    if (isOwner && !currentUserAccess) return;
    const nextUnlocked = loadUnlockedPaidApps(userId);
    let changed = false;
    const grantActive = Boolean(
      currentUserAccess &&
        (isLifetimeGrant(currentUserAccess) || currentUserAccess.expiresAt > nowMs)
    );
    for (const [appId, savedHash] of Object.entries(nextUnlocked)) {
      const expectedHash = resolveUserPasscodeHash(
        appId,
        isOwner,
        currentUserAccess,
        appPinHashes,
        visibility
      );
      const lockClaim =
        expectedHash && !isAppPinRevoked(expectedHash)
          ? deviceLocks[getDeviceLockDocId(currentUsername, expectedHash)]
          : undefined;
      const lockedElsewhere = Boolean(lockClaim && lockClaim.deviceId !== myDeviceId);
      const matchingEntry =
        currentUserAccess?.appGrants?.[appId] || currentUserAccess?.appGrants?.['all'];
      const entryActive = matchingEntry
        ? isLifetimeGrant(matchingEntry) || matchingEntry.expiresAt > nowMs
        : grantActive &&
          Boolean(
            currentUserAccess &&
              (currentUserAccess.appIds.includes('all') || currentUserAccess.appIds.includes(appId))
          );
      const lostAccess = hasCloudSnapshot && !entryActive;
      if (!expectedHash || isAppPinRevoked(expectedHash) || expectedHash !== savedHash || lostAccess || lockedElsewhere) {
        delete nextUnlocked[appId];
        removeUnlockedPaidApp(userId, appId);
        changed = true;
      }
    }
    if (changed) {
      setUnlockedApps({ ...nextUnlocked });
    }
  }, [
    appPinHashes,
    currentUserAccess,
    currentUsername,
    deviceLocks,
    hasCloudSnapshot,
    isOwner,
    myDeviceId,
    nowMs,
    userId,
    visibility,
  ]);

  useEffect(() => {
    const syncNow = () => setNowMs(Date.now());
    const handleVisibility = () => {
      if (document.visibilityState === 'visible') {
        syncNow();
      }
    };
    const handleResumeFromShell = () => {
      syncNow();
      setActiveExternalSite(null);
    };
    window.addEventListener('focus', syncNow);
    window.addEventListener('mexi:shell-resume', handleResumeFromShell);
    document.addEventListener('visibilitychange', handleVisibility);
    return () => {
      window.removeEventListener('focus', syncNow);
      window.removeEventListener('mexi:shell-resume', handleResumeFromShell);
      document.removeEventListener('visibilitychange', handleVisibility);
    };
  }, []);

  useEffect(() => {
    if (!currentUserAccess) return;
    const now = Date.now();
    const entries = currentUserAccess.appGrants
      ? Object.values(currentUserAccess.appGrants)
      : [currentUserAccess];
    const activeExpiries = entries
      .filter((entry) => !isLifetimeGrant(entry) && entry.expiresAt > now)
      .map((entry) => entry.expiresAt);
    if (activeExpiries.length === 0) return;

    const minRemainingMs = Math.max(0, Math.min(...activeExpiries) - now);
    const exactTimeout = window.setTimeout(() => {
      setNowMs(Date.now());
      setTimerEpoch((n) => n + 1);
    }, Math.min(minRemainingMs + 40, 2_147_483_000));

    const interval =
      minRemainingMs <= 86_400_000
        ? window.setInterval(() => {
            setNowMs(Date.now());
          }, 1_000)
        : null;

    return () => {
      window.clearTimeout(exactTimeout);
      if (interval !== null) window.clearInterval(interval);
    };
  }, [currentUserAccess, timerEpoch]);

  const normalizedQuery = searchQuery.trim().toLowerCase();
  const filteredWebsites = normalizedQuery
    ? websites.filter(
        (site) =>
          site.name.toLowerCase().includes(normalizedQuery) ||
          extractDomainLabel(site.url).toLowerCase().includes(normalizedQuery)
      )
    : websites;

  const cloudPinnedIds = visibility.pinnedAppIds || [];
  const isSitePinned = useCallback(
    (appId: string) => {
      if (!isOwner) return cloudPinnedIds.includes(appId);
      if (userPinnedIds.includes(appId)) return true;
      return cloudPinnedIds.includes(appId) && !userUnpinnedCloudIds.includes(appId);
    },
    [cloudPinnedIds, isOwner, userPinnedIds, userUnpinnedCloudIds]
  );

  const getPinSortIndex = (appId: string) => {
    if (!isSitePinned(appId)) return Number.POSITIVE_INFINITY;
    const localIdx = userPinnedIds.indexOf(appId);
    if (localIdx !== -1) return localIdx;
    const cloudIdx = cloudPinnedIds.indexOf(appId);
    return cloudIdx !== -1 ? 1000 + cloudIdx : 2000;
  };

  const sortPinnedFirst = (list: SavedWebsite[]) =>
    [...list].sort((a, b) => getPinSortIndex(a.id) - getPinSortIndex(b.id));

  const freeApps = sortPinnedFirst(filteredWebsites.filter((site) => site.tier === 'free'));
  const paidApps = sortPinnedFirst(filteredWebsites.filter((site) => site.tier === 'paid'));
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

  const isAppProtected = useCallback((site: SavedWebsite) => site.tier === 'paid', []);

  const hasTimedAccessForApp = useCallback(
    (site: SavedWebsite, timestamp: number = nowMs) => {
      if (!currentUserAccess) return false;
      const appEntry = currentUserAccess.appGrants?.[site.id];
      if (appEntry) {
        return isLifetimeGrant(appEntry) || appEntry.expiresAt > timestamp;
      }
      const allEntry = currentUserAccess.appGrants?.['all'];
      if (allEntry) {
        return isLifetimeGrant(allEntry) || allEntry.expiresAt > timestamp;
      }
      const active = isLifetimeGrant(currentUserAccess) || currentUserAccess.expiresAt > timestamp;
      if (!active) return false;
      return currentUserAccess.appIds.includes('all') || currentUserAccess.appIds.includes(site.id);
    },
    [currentUserAccess, nowMs]
  );

  const isAppBadgeUnlockedForUser = useCallback(
    (site: SavedWebsite, timestamp: number = nowMs) => {
      if (!isAppProtected(site)) return true;
      if (isOwner && !currentUserAccess) return true;
      if (!hasTimedAccessForApp(site, timestamp)) return false;
      const expectedHash = resolveUserPasscodeHash(
        site.id,
        isOwner,
        currentUserAccess,
        appPinHashes,
        visibility
      );
      if (!expectedHash || isAppPinRevoked(expectedHash)) return false;
      const claim = deviceLocks[getDeviceLockDocId(currentUsername, expectedHash)];
      if (claim && claim.deviceId !== myDeviceId) return false;
      return true;
    },
    [
      appPinHashes,
      currentUserAccess,
      currentUsername,
      deviceLocks,
      hasTimedAccessForApp,
      isAppProtected,
      isOwner,
      myDeviceId,
      nowMs,
      visibility,
    ]
  );

  const isAppUnlockedForUser = useCallback(
    (site: SavedWebsite, timestamp: number = nowMs) => {
      if (!isAppBadgeUnlockedForUser(site, timestamp)) return false;
      if (!isAppProtected(site)) return true;
      if (isOwner && !currentUserAccess) return true;
      const expectedHash = resolveUserPasscodeHash(
        site.id,
        isOwner,
        currentUserAccess,
        appPinHashes,
        visibility
      );
      return unlockedApps[site.id] === expectedHash;
    },
    [
      appPinHashes,
      currentUserAccess,
      isAppBadgeUnlockedForUser,
      isAppProtected,
      isOwner,
      nowMs,
      unlockedApps,
      visibility,
    ]
  );

  const closeWebView = useCallback(() => {
    setActiveWebSite(null);
    if (pushedHistoryRef.current) {
      pushedHistoryRef.current = false;
      window.history.back();
    }
  }, []);

  useEffect(() => {
    const runningSite = activeWebSite || activeExternalSite;
    if (!runningSite) return;
    if (!isAppProtected(runningSite)) return;
    if (!hasCloudSnapshot) return;

    const latestSite = websites.find((w) => w.id === runningSite.id) || runningSite;
    const expectedHash = resolveUserPasscodeHash(
      latestSite.id,
      isOwner,
      currentUserAccess,
      appPinHashes,
      visibility
    );
    const pinRevoked = isAppPinRevoked(expectedHash);
    const stillAuthorized = !pinRevoked && isAppUnlockedForUser(latestSite, nowMs);

    if (!stillAuthorized) {
      if (unlockedApps[latestSite.id]) {
        const cleaned = removeUnlockedPaidApp(userId, latestSite.id);
        setUnlockedApps(cleaned);
      }
      if (activeExternalSite) {
        window.MexiNative?.closeExternalWebView?.();
        setActiveExternalSite(null);
      }
      if (activeWebSite) {
        closeWebView();
      }
      onForceReturnToAppHub();
      setLockingNoticeName(latestSite.name);
      window.setTimeout(() => {
        setLockingNoticeName(null);
      }, 650);
      setLocalAlert(
        pinRevoked
          ? `Passcode removed for ${latestSite.name} — locked automatically.`
          : `Access ended or removed for ${latestSite.name} — locked automatically.`
      );
    }
  }, [
    activeExternalSite,
    activeWebSite,
    appPinHashes,
    closeWebView,
    currentUserAccess,
    hasCloudSnapshot,
    isAppProtected,
    isAppUnlockedForUser,
    isOwner,
    nowMs,
    onForceReturnToAppHub,
    unlockedApps,
    userId,
    visibility,
    websites,
  ]);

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

  const resetPublishForm = (defaultTier: AppTier = 'paid') => {
    setEditingId(null);
    setSiteName('');
    setSiteUrl('');
    setSiteTier(defaultTier);
    setAccentColor(WEBSITE_ACCENT_PALETTE[1]);
    setUrlError(null);
    setStatusMessage(null);
  };

  const openAddModal = (defaultTier: AppTier = 'paid') => {
    if (!isOwner) return;
    resetPublishForm(defaultTier);
    setShowAddDialog(true);
  };

  const openEditModal = (app: SavedWebsite) => {
    if (!isOwner) return;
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

  const handleTogglePinSite = useCallback(
    async (site: SavedWebsite) => {
      if (!isOwner) return;
      setMenuOpenId(null);
      const currentlyPinned = isSitePinned(site.id);

      if (currentlyPinned) {
        const nextUserPins = saveUserPinnedApps(
          userId,
          userPinnedIds.filter((id) => id !== site.id)
        );
        setUserPinnedIds(nextUserPins);
        if (cloudPinnedIds.includes(site.id)) {
          if (isOwner) {
            await onChangeVisibility({
              ...visibility,
              pinnedAppIds: cloudPinnedIds.filter((id) => id !== site.id),
            }).catch(() => undefined);
          } else {
            const nextUnpinned = saveUserPinnedApps(`${userId}_unpinned`, [
              ...userUnpinnedCloudIds,
              site.id,
            ]);
            setUserUnpinnedCloudIds(nextUnpinned);
          }
        }
      } else {
        const nextUserPins = saveUserPinnedApps(userId, [...userPinnedIds, site.id]);
        setUserPinnedIds(nextUserPins);
        if (userUnpinnedCloudIds.includes(site.id)) {
          const nextUnpinned = saveUserPinnedApps(
            `${userId}_unpinned`,
            userUnpinnedCloudIds.filter((id) => id !== site.id)
          );
          setUserUnpinnedCloudIds(nextUnpinned);
        }
        if (isOwner && !cloudPinnedIds.includes(site.id) && cloudApps.some((c) => c.id === site.id)) {
          await onChangeVisibility({
            ...visibility,
            pinnedAppIds: [...cloudPinnedIds, site.id],
          }).catch(() => undefined);
        }
      }
    },
    [
      cloudApps,
      cloudPinnedIds,
      isOwner,
      isSitePinned,
      onChangeVisibility,
      userId,
      userPinnedIds,
      userUnpinnedCloudIds,
      visibility,
    ]
  );

  const getAppAccessExpiresAtMs = useCallback(
    (site: SavedWebsite): number => {
      if (!isAppProtected(site)) return -1;
      if (isOwner && !currentUserAccess) return -1;
      if (!currentUserAccess) return 0;
      const entry = currentUserAccess.appGrants?.[site.id] || currentUserAccess.appGrants?.['all'];
      if (entry) {
        return isLifetimeGrant(entry) ? -1 : entry.expiresAt;
      }
      return isLifetimeGrant(currentUserAccess) ? -1 : currentUserAccess.expiresAt;
    },
    [currentUserAccess, isAppProtected, isOwner]
  );

  const launchSiteDirect = useCallback(
    (site: SavedWebsite) => {
      setMenuOpenId(null);
      if (window.MexiNative?.openWebsite) {
        const expiresAtMs = getAppAccessExpiresAtMs(site);
        const isPaid = site.tier === 'paid';
        setActiveExternalSite(site);
        if (typeof window.MexiNative.openWebsiteWithExpiry === 'function') {
          window.MexiNative.openWebsiteWithExpiry(site.id, site.name, site.url, expiresAtMs, isPaid);
        } else {
          window.MexiNative.openWebsite(site.name, site.url);
        }
        return;
      }
      setWebLoading(true);
      if (!pushedHistoryRef.current) {
        window.history.pushState({ mexiWebView: site.id }, '');
        pushedHistoryRef.current = true;
      }
      setActiveWebSite(site);
    },
    [getAppAccessExpiresAtMs]
  );

  const closeUnlockScreen = useCallback(() => {
    if (unlockLaunchTimerRef.current !== null) {
      window.clearTimeout(unlockLaunchTimerRef.current);
      unlockLaunchTimerRef.current = null;
    }
    setUnlockTargetSite(null);
    setUnlockPin('');
    setUnlockError(null);
    setUnlockSuccessAnim(false);
    setClaimingDevice(false);
    setPinShakeAnim(false);
  }, []);

  useEffect(() => {
    if (!unlockTargetSite || !hasCloudSnapshot || unlockSuccessAnim) return;
    if (!isAppBadgeUnlockedForUser(unlockTargetSite, nowMs)) {
      const targetName = unlockTargetSite.name;
      closeUnlockScreen();
      setLocalAlert(`Access expired or removed for ${targetName} — app locked.`);
    }
  }, [
    closeUnlockScreen,
    hasCloudSnapshot,
    isAppBadgeUnlockedForUser,
    nowMs,
    unlockSuccessAnim,
    unlockTargetSite,
  ]);

  useEffect(() => {
    const handleAppLockEvent = (event: Event) => {
      const appId = (event as CustomEvent<{ appId?: string }>)?.detail?.appId?.trim();
      const now = Date.now();
      setNowMs(now);
      setActiveExternalSite(null);
      if (!appId) return;
      const cleaned = removeUnlockedPaidApp(userId, appId);
      setUnlockedApps(cleaned);
      const targetSite = websites.find((w) => w.id === appId);
      if (
        targetSite &&
        isAppProtected(targetSite) &&
        isAppBadgeUnlockedForUser(targetSite, now) &&
        !(isOwner && !currentUserAccess)
      ) {
        setLocalAlert(null);
        setUnlockTargetSite(targetSite);
        setUnlockPin('');
        setUnlockError(null);
        setUnlockSuccessAnim(false);
        setClaimingDevice(false);
        setPinShakeAnim(false);
        return;
      }
      const siteName = targetSite?.name || 'Paid App';
      setLocalAlert(
        targetSite && isAppProtected(targetSite) && !isAppBadgeUnlockedForUser(targetSite, now)
          ? `Access expired or removed for ${siteName} — app locked.`
          : `Logged out of ${siteName}.`
      );
    };
    window.addEventListener('mexi:lock-app', handleAppLockEvent);
    return () => {
      window.removeEventListener('mexi:lock-app', handleAppLockEvent);
    };
  }, [currentUserAccess, isAppBadgeUnlockedForUser, isAppProtected, isOwner, userId, websites]);

  const handleOpenSite = (site: SavedWebsite) => {
    setMenuOpenId(null);
    if (isAppProtected(site)) {
      if (isOwner && !currentUserAccess) {
        launchSiteDirect(site);
        return;
      }
      if (!hasTimedAccessForApp(site)) {
        setAccessRequiredSite(site);
        return;
      }
      const expectedHash = resolveUserPasscodeHash(
        site.id,
        isOwner,
        currentUserAccess,
        appPinHashes,
        visibility
      );
      const claim =
        expectedHash && !isAppPinRevoked(expectedHash)
          ? deviceLocks[getDeviceLockDocId(currentUsername, expectedHash)]
          : undefined;
      const lockedElsewhere = Boolean(claim && claim.deviceId !== myDeviceId);

      if (
        !lockedElsewhere &&
        expectedHash &&
        !isAppPinRevoked(expectedHash) &&
        unlockedApps[site.id] === expectedHash
      ) {
        launchSiteDirect(site);
        return;
      }
      setUnlockTargetSite(site);
      setUnlockPin('');
      setUnlockError(
        lockedElsewhere ? 'Passcode already locked to another device.' : null
      );
      setUnlockSuccessAnim(false);
      setClaimingDevice(false);
      setPinShakeAnim(false);
      return;
    }
    launchSiteDirect(site);
  };

  const handleDigitInput = useCallback(
    async (digit: string) => {
      if (!unlockTargetSite || unlockSuccessAnim || claimingDevice || unlockPin.length >= 6) return;
      const nextPin = `${unlockPin}${digit}`;
      setUnlockPin(nextPin);
      setUnlockError(null);
      setPinShakeAnim(false);

      if (nextPin.length === 6) {
        const siteToOpen = unlockTargetSite;
        const expectedHash = resolveUserPasscodeHash(
          siteToOpen.id,
          isOwner,
          currentUserAccess,
          appPinHashes,
          visibility
        );
        if (!expectedHash || isAppPinRevoked(expectedHash)) {
          setPinShakeAnim(true);
          setUnlockError('Passcode removed by admin. Contact admin for a new PIN.');
          window.setTimeout(() => {
            setUnlockPin('');
            setPinShakeAnim(false);
          }, 420);
          return;
        }
        if (!verifyPaidPasscode(nextPin, expectedHash)) {
          setPinShakeAnim(true);
          setUnlockError(`Incorrect passcode for ${siteToOpen.name}.`);
          window.setTimeout(() => {
            setUnlockPin('');
            setPinShakeAnim(false);
          }, 400);
          return;
        }

        const lockId = getDeviceLockDocId(currentUsername, expectedHash);
        const existingClaim = deviceLocks[lockId];
        if (existingClaim && existingClaim.deviceId !== myDeviceId) {
          setPinShakeAnim(true);
          setUnlockError('Passcode already locked to another device.');
          window.setTimeout(() => {
            setUnlockPin('');
            setPinShakeAnim(false);
          }, 420);
          return;
        }

        setClaimingDevice(true);
        const claimRes = await claimPasscodeDeviceInCloud(
          currentUsername,
          expectedHash,
          myDeviceId
        );
        setClaimingDevice(false);

        if (!claimRes.ok) {
          setPinShakeAnim(true);
          if (claimRes.reason === 'other_device') {
            setUnlockError('Passcode already locked to another device.');
          } else if (claimRes.reason === 'permission_denied') {
            setUnlockError('Publish 1-Device Lock Rules in Admin Panel first.');
          } else {
            setUnlockError('Connection error verifying 1-device lock. Try again.');
          }
          window.setTimeout(() => {
            setUnlockPin('');
            setPinShakeAnim(false);
          }, 420);
          return;
        }

        const nextUnlocked = saveUnlockedPaidApp(userId, siteToOpen.id, expectedHash);
        setUnlockedApps(nextUnlocked);
        setRecentlyUnlockedTileIds((prev) => ({ ...prev, [siteToOpen.id]: true }));
        window.setTimeout(() => {
          setRecentlyUnlockedTileIds((prev) => {
            const copy = { ...prev };
            delete copy[siteToOpen.id];
            return copy;
          });
        }, 1_400);
        setUnlockSuccessAnim(true);
        if (unlockLaunchTimerRef.current !== null) {
          window.clearTimeout(unlockLaunchTimerRef.current);
        }
        unlockLaunchTimerRef.current = window.setTimeout(() => {
          unlockLaunchTimerRef.current = null;
          closeUnlockScreen();
          launchSiteDirect(siteToOpen);
        }, 760);
      }
    },
    [
      appPinHashes,
      claimingDevice,
      closeUnlockScreen,
      currentUserAccess,
      currentUsername,
      deviceLocks,
      isOwner,
      launchSiteDirect,
      myDeviceId,
      unlockPin,
      unlockSuccessAnim,
      unlockTargetSite,
      userId,
      visibility,
    ]
  );

  const handleBackspaceDigit = useCallback(() => {
    setUnlockError(null);
    setUnlockPin((prev) => prev.slice(0, -1));
  }, []);

  useEffect(() => {
    if (!unlockTargetSite) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (/^\d$/.test(e.key)) {
        e.preventDefault();
        handleDigitInput(e.key);
      } else if (e.key === 'Backspace') {
        e.preventDefault();
        handleBackspaceDigit();
      } else if (e.key === 'Escape') {
        e.preventDefault();
        closeUnlockScreen();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [closeUnlockScreen, handleBackspaceDigit, handleDigitInput, unlockTargetSite]);

  const handlePublishWebsite = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!isOwner) return;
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

  useEffect(() => {
    if (!hasCloudSnapshot) {
      prevReadyAppIdsRef.current = null;
      return;
    }
    const readyNow = new Set<string>();
    for (const site of websites) {
      if (site.tier !== 'paid') continue;
      if (isAppBadgeUnlockedForUser(site, nowMs)) {
        readyNow.add(site.id);
      }
    }
    const prev = prevReadyAppIdsRef.current;
    if (prev !== null) {
      const newlyReady = Array.from(readyNow).filter((id) => !prev.has(id));
      if (newlyReady.length > 0) {
        setRecentlyUnlockedTileIds((curr) => {
          const next = { ...curr };
          for (const id of newlyReady) next[id] = true;
          return next;
        });
        window.setTimeout(() => {
          setRecentlyUnlockedTileIds((curr) => {
            const next = { ...curr };
            for (const id of newlyReady) delete next[id];
            return next;
          });
        }, 1_400);
      }
    }
    prevReadyAppIdsRef.current = readyNow;
  }, [hasCloudSnapshot, isAppBadgeUnlockedForUser, nowMs, websites]);

  const renderTile = (site: SavedWebsite, keyPrefix: string = 'grid') => {
    const isFree = site.tier === 'free';
    const initial = site.name.trim().charAt(0).toUpperCase() || 'W';
    const isMenuOpen = menuOpenId === `${keyPrefix}_${site.id}`;
    const pinned = isSitePinned(site.id);
    const protectedApp = isAppProtected(site);
    const unlockedForUser = isAppBadgeUnlockedForUser(site);
    const justUnlockedTile = Boolean(recentlyUnlockedTileIds[site.id]);

    return (
      <div
        key={`${keyPrefix}_${site.id}`}
        onPointerDown={isOwner ? () => startLongPress(`${keyPrefix}_${site.id}`) : undefined}
        onPointerUp={isOwner ? cancelLongPress : undefined}
        onPointerLeave={isOwner ? cancelLongPress : undefined}
        onContextMenu={
          isOwner
            ? (e) => {
                e.preventDefault();
                setMenuOpenId(isMenuOpen ? null : `${keyPrefix}_${site.id}`);
              }
            : undefined
        }
        className="relative flex flex-col items-center"
      >
        <button
          type="button"
          onClick={() => handleOpenSite(site)}
          className={`relative w-14 h-14 rounded-2xl bg-white dark:bg-[#14171F] flex items-center justify-center transition-transform active:scale-95 cursor-pointer ${
            justUnlockedTile
              ? 'border border-emerald-400 animate-mexi-card-unlock'
              : pinned
                ? 'border-[1.5px] border-[#06B6D4]'
                : 'border border-slate-200 dark:border-[#282E3D] hover:border-slate-300 dark:hover:border-slate-600'
          }`}
          aria-label={`Open ${site.name}`}
        >
          {justUnlockedTile && (
            <span className="absolute inset-0 rounded-2xl border-2 border-emerald-400 animate-mexi-ring pointer-events-none" />
          )}
          <div
            className={`w-full h-full flex items-center justify-center text-lg font-bold ${
              pinned ? 'rounded-[14px]' : 'rounded-2xl'
            }`}
            style={{
              backgroundColor: `${site.accentColor}22`,
              color: site.accentColor,
            }}
          >
            {initial}
          </div>

          {pinned && (
            <span
              className="absolute top-[3px] left-[3px] w-[18px] h-[18px] rounded-full bg-[#06B6D4] text-[#0A0C10] flex items-center justify-center shadow-xs animate-mexi-unlock pointer-events-none"
              title="Pinned"
            >
              <Pin className="w-2.5 h-2.5 fill-current stroke-[2.2]" />
            </span>
          )}

          <span
            className={`absolute -top-1 -right-1 px-1.5 py-[1px] rounded-md text-[8px] font-bold tracking-wide text-white ${
              isFree ? 'bg-emerald-500' : 'bg-violet-600'
            }`}
          >
            {isFree ? 'FREE' : 'PAID'}
          </span>

          {protectedApp && (
            <span
              key={unlockedForUser ? 'open' : 'locked'}
              className={`absolute -bottom-1 -right-1 w-5 h-5 rounded-full border border-white dark:border-[#0A0C10] flex items-center justify-center shadow-xs ${
                unlockedForUser
                  ? 'bg-emerald-500 text-white animate-mexi-unlock'
                  : 'bg-[#1B202B] text-amber-300 animate-mexi-lock'
              }`}
              title={unlockedForUser ? 'Unlocked' : 'Locked with passcode'}
            >
              {unlockedForUser ? (
                <LockOpen className="w-2.5 h-2.5" />
              ) : (
                <Lock className="w-2.5 h-2.5" />
              )}
            </span>
          )}
        </button>

        <button
          type="button"
          onClick={() => handleOpenSite(site)}
          className="mt-1.5 text-[11px] font-medium text-slate-800 dark:text-slate-200 text-center leading-tight line-clamp-2 w-full px-0.5 cursor-pointer"
        >
          {site.name}
        </button>

        {isOwner && isMenuOpen && (
          <div className="absolute right-0 top-14 z-20 w-36 rounded-xl bg-white dark:bg-[#1B202B] border border-slate-200 dark:border-[#282E3D] shadow-lg py-1">
            <button
              type="button"
              onClick={() => handleOpenSite(site)}
              className="w-full px-3 py-2 text-left text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 flex items-center gap-2 cursor-pointer"
            >
              <ExternalLink className="w-3.5 h-3.5" />
              Open
            </button>
            <button
              type="button"
              onClick={() => handleTogglePinSite(site)}
              className="w-full px-3 py-2 text-left text-xs font-medium text-[#06B6D4] hover:bg-cyan-500/10 flex items-center gap-2 cursor-pointer"
            >
              {pinned ? <PinOff className="w-3.5 h-3.5" /> : <Pin className="w-3.5 h-3.5" />}
              {pinned ? 'Unpin' : 'Pin to Top'}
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
            {cloudApps.some((c) => c.id === site.id) && (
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

  const activeAlertBanner = localAlert || sessionNotice;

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
              onClick={() => openAddModal('paid')}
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
        {activeAlertBanner && (
          <div className="rounded-2xl bg-red-500/15 border border-red-500/35 px-3.5 py-2.5 flex items-center justify-between gap-2 text-xs text-red-300 animate-mexi-sheet">
            <span className="leading-snug">{activeAlertBanner}</span>
            <button
              type="button"
              onClick={() => {
                setLocalAlert(null);
                onDismissSessionNotice();
              }}
              className="p-1 text-red-300 hover:text-white cursor-pointer shrink-0"
              aria-label="Dismiss notification"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        )}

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
              {freeApps.map((site) => renderTile(site, 'free'))}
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
              {paidApps.map((site) => renderTile(site, 'paid'))}
            </div>
          )}
        </section>
      </div>

      {isOwner && showAddDialog && (
        <div
          className="fixed inset-0 z-50 bg-black/70 backdrop-blur-xs flex items-end sm:items-center justify-center sm:p-4"
          style={{ paddingTop: 'env(safe-area-inset-top)', paddingBottom: 'env(safe-area-inset-bottom)' }}
        >
          <div className="w-full max-w-md max-h-[92%] overflow-y-auto rounded-t-3xl sm:rounded-3xl bg-white dark:bg-[#14171F] border border-slate-200 dark:border-[#282E3D] p-5 shadow-2xl space-y-4">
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
                    onClick={() => {
                      setSiteTier(tier);
                      setUrlError(null);
                    }}
                    className={`min-h-[36px] rounded-lg text-xs font-semibold transition-colors cursor-pointer ${
                      siteTier === tier
                        ? 'bg-white dark:bg-[#1B202B] text-slate-900 dark:text-white shadow-xs'
                        : 'text-slate-500 dark:text-slate-400'
                    }`}
                  >
                    {tier === 'free' ? 'Free (Open)' : 'Paid (Locked)'}
                  </button>
                ))}
              </div>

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
          className="fixed inset-0 z-50 bg-gradient-to-b from-[#070B16] via-[#050811] to-[#020307] text-white flex flex-col justify-between px-6 py-4 select-none animate-mexi-sheet"
          style={{
            paddingTop: 'max(16px, env(safe-area-inset-top))',
            paddingBottom: 'max(20px, env(safe-area-inset-bottom))',
          }}
        >
          <div className="flex items-center justify-between shrink-0">
            <button
              type="button"
              onClick={closeUnlockScreen}
              className="min-w-[44px] min-h-[44px] -ml-2 rounded-full flex items-center justify-center text-slate-400 hover:text-white hover:bg-white/5 transition-colors cursor-pointer"
              aria-label="Back to Apps Hub"
            >
              <ChevronLeft className="w-6 h-6" />
            </button>
            <div className="w-10" />
          </div>

          <div className="flex flex-col items-center text-center">
            <div className="relative flex items-center justify-center">
              <span
                key={unlockSuccessAnim ? 'ring-unlock' : 'ring-lock'}
                className={`absolute inset-0 rounded-2xl border-2 animate-mexi-ring pointer-events-none ${
                  unlockSuccessAnim ? 'border-emerald-400' : 'border-violet-400'
                }`}
              />
              {unlockSuccessAnim && (
                <span
                  className="absolute -inset-2 rounded-3xl border-2 border-emerald-300/70 animate-mexi-ring pointer-events-none"
                  style={{ animationDelay: '120ms' }}
                />
              )}
              <div
                key={unlockSuccessAnim ? 'card-unlock' : pinShakeAnim ? 'card-relock' : 'card-lock'}
                className={`relative w-14 h-14 rounded-2xl shadow-lg flex items-center justify-center text-2xl font-extrabold transition-colors ${
                  unlockSuccessAnim
                    ? 'bg-emerald-500 text-white shadow-emerald-500/40 animate-mexi-unlock'
                    : 'bg-white text-[#0A0C10] animate-mexi-lock'
                }`}
              >
                {unlockSuccessAnim ? (
                  <LockOpen className="w-7 h-7" />
                ) : (
                  unlockTargetSite.name.trim().charAt(0).toUpperCase() || 'M'
                )}
                {unlockSuccessAnim ? (
                  <span className="absolute -bottom-1.5 -right-1.5 w-6 h-6 rounded-full bg-white text-emerald-600 border-2 border-[#050811] flex items-center justify-center animate-mexi-unlock">
                    <Check className="w-3.5 h-3.5 stroke-[3]" />
                  </span>
                ) : (
                  <span className="absolute -bottom-1.5 -right-1.5 w-6 h-6 rounded-full bg-violet-600 border-2 border-[#050811] flex items-center justify-center text-white animate-mexi-lock">
                    <Lock className="w-3 h-3" />
                  </span>
                )}
              </div>
            </div>

            <h3
              key={unlockSuccessAnim ? 'title-unlocked' : 'title-locked'}
              className={`mt-6 text-[22px] font-bold tracking-tight ${
                unlockSuccessAnim ? 'text-emerald-300 animate-mexi-sheet' : 'text-white'
              }`}
            >
              {unlockSuccessAnim ? `${unlockTargetSite.name} Unlocked!` : 'Enter access passcode'}
            </h3>
            <p className="mt-2 text-xs text-slate-400 leading-relaxed max-w-[270px]">
              {unlockSuccessAnim
                ? 'Passcode verified — launching app now...'
                : claimingDevice
                  ? 'Verifying 1-device lock...'
                  : `Enter your 6-digit passcode to unlock ${unlockTargetSite.name}.`}
            </p>

            <div className={`mt-7 flex items-center justify-center gap-4 ${pinShakeAnim ? 'animate-mexi-shake' : ''}`}>
              {[0, 1, 2, 3, 4, 5].map((index) => {
                const filled = index < unlockPin.length;
                return (
                  <span
                    key={index}
                    style={unlockSuccessAnim ? { animationDelay: `${index * 45}ms` } : undefined}
                    className={`w-3.5 h-3.5 rounded-full transition-all duration-150 ${
                      unlockSuccessAnim
                        ? 'border-2 border-emerald-400 bg-emerald-400 animate-mexi-dot-wave'
                        : unlockError
                          ? 'border-2 border-red-500 bg-red-500/25'
                          : filled
                            ? 'border-2 border-white bg-white scale-110'
                            : 'border-2 border-slate-600/80 bg-transparent'
                    }`}
                  />
                );
              })}
            </div>

            <div className="h-6 mt-3 flex items-center justify-center">
              {unlockError && (
                <span className="text-xs font-medium text-red-400">{unlockError}</span>
              )}
              {unlockSuccessAnim && (
                <span className="px-3 py-0.5 rounded-full bg-emerald-500/15 border border-emerald-500/35 text-xs font-semibold text-emerald-300 animate-mexi-unlock">
                  Access Granted
                </span>
              )}
            </div>
          </div>

          <div className="w-full max-w-[290px] mx-auto my-2">
            <div className="grid grid-cols-3 gap-x-6 gap-y-3.5">
              {['1', '2', '3', '4', '5', '6', '7', '8', '9'].map((digit) => (
                <button
                  key={digit}
                  type="button"
                  disabled={unlockSuccessAnim || claimingDevice}
                  onClick={() => handleDigitInput(digit)}
                  className="h-14 rounded-full text-2xl font-medium text-white hover:bg-white/5 active:bg-white/15 active:scale-95 transition-all flex items-center justify-center tabular-nums cursor-pointer disabled:opacity-50"
                >
                  {digit}
                </button>
              ))}

              <div aria-hidden="true" />

              <button
                type="button"
                disabled={unlockSuccessAnim || claimingDevice}
                onClick={() => handleDigitInput('0')}
                className="h-14 rounded-full text-2xl font-medium text-white hover:bg-white/5 active:bg-white/15 active:scale-95 transition-all flex items-center justify-center tabular-nums cursor-pointer disabled:opacity-50"
              >
                0
              </button>

              <button
                type="button"
                onClick={handleBackspaceDigit}
                disabled={unlockPin.length === 0 || unlockSuccessAnim}
                className="h-14 rounded-full text-slate-300 hover:text-white hover:bg-white/5 active:bg-white/15 active:scale-95 disabled:opacity-40 transition-all flex items-center justify-center cursor-pointer disabled:cursor-default"
                aria-label="Delete digit"
              >
                <Delete className="w-6 h-6" />
              </button>
            </div>
          </div>

          <div className="w-full max-w-[300px] mx-auto pt-3 border-t border-white/10 flex items-center justify-center shrink-0">
            {isOwner ? (
              <button
                type="button"
                onClick={() => {
                  closeUnlockScreen();
                  setShowAdminPanel(true);
                }}
                className="min-h-[40px] px-3 inline-flex items-center gap-2 text-xs font-medium text-slate-400 hover:text-white transition-colors cursor-pointer"
              >
                <Shield className="w-4 h-4 text-[#38BDF8]" />
                <span>Administrator Console</span>
                <ArrowRight className="w-3.5 h-3.5" />
              </button>
            ) : (
              <button
                type="button"
                onClick={closeUnlockScreen}
                className="min-h-[40px] px-3 inline-flex items-center gap-2 text-xs font-medium text-slate-400 hover:text-white transition-colors cursor-pointer"
              >
                <ArrowLeft className="w-3.5 h-3.5" />
                <span>Back to Apps Hub</span>
              </button>
            )}
          </div>
        </div>
      )}

      {activeWebSite && (
        <div
          className="fixed inset-0 z-50 bg-[#0A0C10] flex flex-col animate-mexi-reveal"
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

      {accessRequiredSite && (
        <div className="fixed inset-0 z-40 bg-black/75 backdrop-blur-xs flex items-center justify-center p-5 animate-mexi-reveal">
          <div className="w-full max-w-sm rounded-3xl bg-[#111520] border border-[#282E3D] p-6 text-center shadow-2xl">
            <div className="w-14 h-14 mx-auto rounded-2xl bg-violet-500/15 border border-violet-500/30 text-violet-300 flex items-center justify-center animate-mexi-lock">
              <Lock className="w-7 h-7" />
            </div>
            <h3 className="mt-4 text-lg font-bold text-white">Access Required</h3>
            <p className="mt-2 text-xs text-slate-300 leading-relaxed">
              Copy your <span className="font-semibold text-white">@username</span> from Profile and{' '}
              <span className="font-semibold text-white">click Top-Up</span> to get access for{' '}
              <span className="font-semibold text-white">{accessRequiredSite.name}</span>. Once
              granted, enter the 6-digit passcode to open.
            </p>
            <div className="mt-5 flex flex-col gap-2.5">
              {onOpenProfileTab && (
                <button
                  type="button"
                  onClick={() => {
                    setAccessRequiredSite(null);
                    onOpenProfileTab();
                  }}
                  className="w-full min-h-[44px] rounded-xl bg-violet-600 hover:bg-violet-500 text-white text-xs font-semibold flex items-center justify-center gap-2 cursor-pointer"
                >
                  <span>Go to Profile</span>
                  <ArrowRight className="w-4 h-4" />
                </button>
              )}
              <button
                type="button"
                onClick={() => setAccessRequiredSite(null)}
                className="w-full min-h-[42px] rounded-xl bg-white/5 hover:bg-white/10 text-slate-300 text-xs font-medium cursor-pointer"
              >
                Close
              </button>
            </div>
          </div>
        </div>
      )}

      {lockingNoticeName && (
        <div className="fixed inset-0 z-50 bg-black/75 backdrop-blur-xs flex items-center justify-center px-6 pointer-events-none">
          <div className="flex flex-col items-center text-center gap-3">
            <div className="relative flex items-center justify-center">
              <span className="absolute inset-0 rounded-2xl border-2 border-red-400 animate-mexi-ring" />
              <div className="w-14 h-14 rounded-2xl bg-red-500 text-white flex items-center justify-center shadow-lg animate-mexi-lock">
                <Lock className="w-7 h-7" />
              </div>
            </div>
            <div className="text-sm font-bold text-white">{lockingNoticeName} Locked</div>
            <div className="text-xs text-slate-300">Returning to Apps Hub...</div>
          </div>
        </div>
      )}

      {isOwner && showAdminPanel && (
        <AdminPanelModal
          ownerEmail={ownerEmail}
          cloudApps={cloudApps}
          allWebsites={websites}
          userAccessGrants={userAccessGrants}
          deviceLocks={deviceLocks}
          visibility={visibility}
          onChangeVisibility={onChangeVisibility}
          onEditApp={openEditModal}
          onClose={() => setShowAdminPanel(false)}
        />
      )}
    </div>
  );
};
