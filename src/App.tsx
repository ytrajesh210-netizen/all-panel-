import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { onAuthStateChanged, User } from 'firebase/auth';
import { Bell, Code2, Gamepad2, Home, LayoutGrid, MessageSquareMore, RefreshCw, UserRound, WifiOff, X } from 'lucide-react';
import { AppHubView } from './components/AppHubView';
import { AiChatView } from './components/AiChatView';
import { AuthGateView } from './components/AuthGateView';
import { HomeView } from './components/HomeView';
import { MiniGameView } from './components/MiniGameView';
import { ProfileView } from './components/ProfileView';
import { AppUpdateModal } from './components/AppUpdateModal';
import { AndroidProjectExplorer } from './components/AndroidProjectExplorer';
import {
  auth,
  isOwnerUser,
  OptimisticGoogleUser,
  prepareNativeGoogleSignIn,
  resolveGoogleRedirectSignIn,
  signOutAccount,
  subscribeGoogleOptimisticAuth,
  testFirestoreConnection,
} from './firebase';
import {
  deleteCommunityPostFromCloud,
  prepareAvatarForCloud,
  publishCommunityPostInCloud,
  subscribeToCommunityFeed,
  toggleFollowUserInCloud,
  toggleLikePostInCloud,
  toggleSavePostInCloud,
  upsertCommunityUserProfile,
} from './services/communityFirestore';
import {
  getDeviceLockDocId,
  saveHubVisibilityInCloud,
  subscribeToHubApps,
} from './services/hubAppsFirestore';
import {
  AppTier,
  CommunityFollow,
  CommunityPost,
  CommunityReaction,
  CommunityUser,
  DeviceLockClaim,
  HubVisibilitySettings,
  MexiLiveAppContext,
  SavedWebsite,
  TabKey,
  UserAccessGrant,
  UserProfile,
} from './types';
import { loadChessWins } from './utils/chessEngine';
import {
  clearLegacySharedProfile,
  clearUserUnlockedPaidApps,
  DEFAULT_PROFILE,
  formatRemainingAccessLabel,
  getMexiDeviceId,
  getProfileAccountKey,
  getUserAvatarColor,
  isApkUpdateAvailable,
  isAppPinRevoked,
  isLifetimeGrant,
  loadAcknowledgedApkVersion,
  loadAuthHint,
  loadCloudHubSnapshotCache,
  loadCommunitySnapshotCache,
  loadHubVisibility,
  loadProfileForAccount,
  loadUnlockedPaidApps,
  loadWebsites,
  normalizeAccessUsername,
  normalizeWebsiteUrl,
  removeUnlockedPaidApp,
  resolveUserPasscodeHash,
  sanitizeApkDownloadUrl,
  saveAuthHint,
  saveCloudHubSnapshotCache,
  saveCommunitySnapshotCache,
  saveHubVisibility,
  saveProfileForAccount,
  saveWebsites,
  STARTER_WEBSITES,
  StoredAuthHint,
  WEBSITE_ACCENT_PALETTE,
} from './utils/storage';

const TABS: Array<{
  key: TabKey;
  label: string;
  Icon: React.ComponentType<{ className?: string }>;
}> = [
  { key: 'home', label: 'Home', Icon: Home },
  { key: 'mini_game', label: 'Game', Icon: Gamepad2 },
  { key: 'ai_chat', label: 'Chat', Icon: MessageSquareMore },
  { key: 'app_hub', label: 'Apps', Icon: LayoutGrid },
  { key: 'profile', label: 'Profile', Icon: UserRound },
];

export default function App() {
  const [isOnline, setIsOnline] = useState<boolean>(() =>
    typeof navigator !== 'undefined' ? navigator.onLine : true
  );
  const [activeTab, setActiveTab] = useState<TabKey>('home');
  const [initialCloudCache] = useState(() => loadCloudHubSnapshotCache());
  const [initialCommunityCache] = useState(() => loadCommunitySnapshotCache());
  const [localWebsites, setLocalWebsites] = useState<SavedWebsite[]>(() => loadWebsites());
  const [cloudApps, setCloudApps] = useState<SavedWebsite[]>(() => initialCloudCache.apps);
  const [appPinHashes, setAppPinHashes] = useState<Record<string, string>>(
    () => initialCloudCache.appPinHashes
  );
  const [userAccessGrants, setUserAccessGrants] = useState<Record<string, UserAccessGrant>>(
    () => initialCloudCache.userAccessGrants
  );
  const [deviceLocks, setDeviceLocks] = useState<Record<string, DeviceLockClaim>>({});
  const [hubVisibility, setHubVisibility] = useState<HubVisibilitySettings>(() =>
    loadHubVisibility()
  );
  const [hasCloudSnapshot, setHasCloudSnapshot] = useState(
    () => initialCloudCache.apps.length > 0
  );
  const [authHint, setAuthHint] = useState<StoredAuthHint | null>(() => loadAuthHint());
  const [profile, setProfile] = useState<UserProfile>(() => {
    const hint = loadAuthHint();
    if (!hint) return { ...DEFAULT_PROFILE };
    const key = getProfileAccountKey(hint.email, hint.uid);
    const fallback =
      hint.displayName?.trim() || (hint.email ? hint.email.split('@')[0] : '') || 'Member';
    return loadProfileForAccount(key, fallback);
  });
  const [mobileCodeOpen, setMobileCodeOpen] = useState(false);
  const [ackApkVersion] = useState(() => loadAcknowledgedApkVersion());
  const [forceApkModalOpen, setForceApkModalOpen] = useState(false);
  const [updateToast, setUpdateToast] = useState<{ version: string; message: string } | null>(null);
  const [optimisticGoogleUser, setOptimisticGoogleUser] = useState<OptimisticGoogleUser | null>(null);
  const [authGateError, setAuthGateError] = useState<string | null>(null);
  const [currentUser, setCurrentUser] = useState<User | null>(null);
  const [authReady, setAuthReady] = useState(false);
  const [nowMs, setNowMs] = useState(() => Date.now());
  const [timerEpoch, setTimerEpoch] = useState(0);
  const [sessionNotice, setSessionNotice] = useState<string | null>(null);
  const [communityUsers, setCommunityUsers] = useState<CommunityUser[]>(
    () => initialCommunityCache.users
  );
  const [communityUsersLoaded, setCommunityUsersLoaded] = useState(false);
  const [profileLoadedKey, setProfileLoadedKey] = useState('');
  const [avatarResetActive, setAvatarResetActive] = useState(false);
  const [communityPosts, setCommunityPosts] = useState<CommunityPost[]>(
    () => initialCommunityCache.posts
  );
  const [communityFollows, setCommunityFollows] = useState<CommunityFollow[]>(
    () => initialCommunityCache.follows
  );
  const [communityLikes, setCommunityLikes] = useState<CommunityReaction[]>(
    () => initialCommunityCache.likes
  );
  const [communitySaves, setCommunitySaves] = useState<CommunityReaction[]>(
    () => initialCommunityCache.saves
  );
  const [communityPermissionError, setCommunityPermissionError] = useState(false);
  const isAndroidShell = typeof window !== 'undefined' && Boolean(window.MexiNative);
  const effectiveUser: User | null =
    currentUser ||
    (optimisticGoogleUser
      ? ({
          uid: optimisticGoogleUser.uid,
          email: optimisticGoogleUser.email,
          displayName: optimisticGoogleUser.displayName,
          photoURL: optimisticGoogleUser.photoURL || null,
          emailVerified: optimisticGoogleUser.emailVerified,
        } as User)
      : !authReady && authHint
        ? ({
            uid: authHint.uid,
            email: authHint.email,
            displayName: authHint.displayName,
            photoURL: authHint.photoURL || null,
            emailVerified: authHint.emailVerified,
          } as User)
        : null);
  const isOwner = isOwnerUser(effectiveUser);
  const myDeviceId = useMemo(() => getMexiDeviceId(), []);
  const wasTimedAccessActiveRef = useRef(false);
  const prevHadUserAccessRef = useRef(false);
  const prevPinHashesRef = useRef<Record<string, string> | null>(null);
  const prevUserPinMapRef = useRef<Record<string, string> | null>(null);
  const claimedPinHashesRef = useRef<Set<string>>(new Set());

  const syncCatalogFromServer = useCallback(async () => {
    try {
      const isStaticHost = window.location.hostname.endsWith('github.io');
      let res = isStaticHost
        ? null
        : await fetch('/api/hub-apps', { cache: 'no-store' }).catch(() => null);
      if (!res || !res.ok || !(res.headers.get('content-type') || '').includes('application/json')) {
        res = await fetch('./hub-apps.json', { cache: 'no-store' });
      }
      if (!res.ok) return;
      const data = (await res.json()) as { apps?: SavedWebsite[] };
      if (!Array.isArray(data.apps) || data.apps.length === 0) return;

      const remoteStarters: SavedWebsite[] = data.apps.map((item) => ({
        id: item.id,
        name: item.name,
        url: normalizeWebsiteUrl(item.url),
        accentColor: item.accentColor || '#7C3AED',
        tier: item.tier === 'paid' ? 'paid' : 'free',
        isStarter: true,
      }));
      const remoteIds = new Set(remoteStarters.map((app) => app.id));

      setLocalWebsites((prev) => {
        const customApps = prev.filter((site) => !site.isStarter && !remoteIds.has(site.id));
        const merged = [...remoteStarters, ...customApps];
        saveWebsites(merged);
        return merged;
      });
    } catch {
      // Keep cached local apps when offline
    }
  }, []);

  useEffect(() => {
    clearLegacySharedProfile();
    void syncCatalogFromServer();
    void testFirestoreConnection();
    if (!isAndroidShell) {
      void resolveGoogleRedirectSignIn();
    }

    const unsubscribeOptimistic = subscribeGoogleOptimisticAuth(
      (optUser) => {
        setOptimisticGoogleUser(optUser);
        if (optUser) {
          setAuthGateError(null);
          const nextHint: StoredAuthHint = {
            uid: optUser.uid,
            email: optUser.email,
            displayName: optUser.displayName,
            photoURL: optUser.photoURL || '',
            emailVerified: optUser.emailVerified,
          };
          setAuthHint(nextHint);
          saveAuthHint(nextHint);
        }
      },
      (errMsg) => {
        setOptimisticGoogleUser(null);
        setAuthHint(null);
        saveAuthHint(null);
        setAuthGateError(errMsg);
      }
    );

    const unsubscribeAuth = onAuthStateChanged(auth, (user) => {
      setCurrentUser(user);
      setAuthReady(true);
      if (user) {
        setOptimisticGoogleUser(null);
        setAuthGateError(null);
        const nextHint: StoredAuthHint = {
          uid: user.uid,
          email: user.email || '',
          displayName: user.displayName || '',
          photoURL: user.photoURL || '',
          emailVerified: Boolean(user.emailVerified),
        };
        setAuthHint(nextHint);
        saveAuthHint(nextHint);
      } else {
        setAuthHint(null);
        saveAuthHint(null);
      }
    });

    return () => {
      unsubscribeOptimistic();
      unsubscribeAuth();
    };
  }, [isAndroidShell, syncCatalogFromServer]);

  useEffect(() => {
    if (!authReady) return;
    if (!currentUser) {
      if (optimisticGoogleUser) return;
      setCloudApps([]);
      setAppPinHashes({});
      setUserAccessGrants({});
      setDeviceLocks({});
      setHasCloudSnapshot(false);
      return;
    }

    const unsubscribeApps = subscribeToHubApps(
      (apps, visibility, nextPinHashes, nextAccessGrants, nextDeviceLocks) => {
        setCloudApps(apps);
        setAppPinHashes(nextPinHashes);
        setUserAccessGrants(nextAccessGrants);
        setDeviceLocks(nextDeviceLocks);
        setHubVisibility(visibility);
        saveHubVisibility(visibility);
        saveCloudHubSnapshotCache({
          apps,
          appPinHashes: nextPinHashes,
          userAccessGrants: nextAccessGrants,
        });
        setHasCloudSnapshot(true);
      },
      () => {
        setHasCloudSnapshot(true);
      }
    );

    return () => {
      unsubscribeApps();
    };
  }, [authReady, currentUser, optimisticGoogleUser]);

  const activeAccountKey = effectiveUser
    ? getProfileAccountKey(effectiveUser.email, effectiveUser.uid)
    : '';
  const activeFallbackName =
    effectiveUser?.displayName?.trim() ||
    (effectiveUser?.email ? effectiveUser.email.split('@')[0] : '') ||
    'Member';

  const hasEffectiveUser = Boolean(effectiveUser);
  useEffect(() => {
    if (!hasEffectiveUser || !activeAccountKey) {
      setProfile({ ...DEFAULT_PROFILE });
      setProfileLoadedKey('');
      setAvatarResetActive(false);
      return;
    }
    setProfile(loadProfileForAccount(activeAccountKey, activeFallbackName));
    setProfileLoadedKey(activeAccountKey);
    setAvatarResetActive(false);
  }, [activeAccountKey, activeFallbackName, hasEffectiveUser]);

  useEffect(() => {
    if (!hasEffectiveUser) {
      setUpdateToast(null);
      return;
    }

    const syncUpdateNotification = () => {
      const latestVer = (hubVisibility.latestApkVersion || '').trim();
      const latestUrl = sanitizeApkDownloadUrl(hubVisibility.latestApkUrl);
      if (!latestVer || !latestUrl || !isApkUpdateAvailable(hubVisibility, ackApkVersion)) {
        setUpdateToast(null);
        window.MexiNative?.clearAppUpdateNotification?.();
        return;
      }
      const message = 'Update the latest version for new update';
      setUpdateToast({ version: latestVer, message });
      window.MexiNative?.notifyAppUpdate?.(latestVer, message);
    };

    syncUpdateNotification();

    const handleVisibility = () => {
      if (!document.hidden) {
        syncUpdateNotification();
      }
    };
    document.addEventListener('visibilitychange', handleVisibility);
    return () => document.removeEventListener('visibilitychange', handleVisibility);
  }, [hasEffectiveUser, hubVisibility, ackApkVersion]);

  const currentUsername = normalizeAccessUsername(effectiveUser?.email || '');
  const currentUserAccess = currentUsername ? userAccessGrants[currentUsername] || null : null;
  const currentDisplayName =
    profile.name.trim() ||
    effectiveUser?.displayName ||
    (effectiveUser?.email ? effectiveUser.email.split('@')[0] : '') ||
    'Member';
  const currentAvatarColor = getUserAvatarColor(
    effectiveUser?.email || effectiveUser?.uid || currentUsername || 'mexi_user',
    isOwner
  );
  const myCloudUser = effectiveUser
    ? communityUsers.find(
        (u) =>
          u.uid === effectiveUser.uid ||
          (Boolean(currentUsername) && normalizeAccessUsername(u.username) === currentUsername)
      )
    : undefined;
  const myCloudAvatarUrl = myCloudUser?.avatarUrl || '';
  const currentAvatarUrl =
    profile.avatarDataUrl ||
    (!avatarResetActive ? myCloudAvatarUrl : '') ||
    effectiveUser?.photoURL ||
    '';

  useEffect(() => {
    if (!authReady) return;
    if (!currentUser) {
      if (optimisticGoogleUser) return;
      setCommunityUsers([]);
      setCommunityUsersLoaded(false);
      setCommunityPosts([]);
      setCommunityFollows([]);
      setCommunityLikes([]);
      setCommunitySaves([]);
      setCommunityPermissionError(false);
      return;
    }

    const unsubCommunity = subscribeToCommunityFeed((patch) => {
      if (patch.users) {
        setCommunityUsers(patch.users);
        setCommunityUsersLoaded(true);
      }
      if (patch.posts) setCommunityPosts(patch.posts);
      if (patch.follows) setCommunityFollows(patch.follows);
      if (patch.likes) setCommunityLikes(patch.likes);
      if (patch.saves) setCommunitySaves(patch.saves);
      if (typeof patch.permissionError === 'boolean') {
        setCommunityPermissionError(patch.permissionError);
      }
    });

    return () => {
      unsubCommunity();
    };
  }, [authReady, currentUser, optimisticGoogleUser]);

  useEffect(() => {
    if (!authReady || !currentUser) return;
    saveCommunitySnapshotCache({
      users: communityUsers,
      posts: communityPosts,
      follows: communityFollows,
      likes: communityLikes,
      saves: communitySaves,
    });
  }, [authReady, currentUser, communityUsers, communityPosts, communityFollows, communityLikes, communitySaves]);

  useEffect(() => {
    if (!authReady || !currentUser) return;
    if (profileLoadedKey !== activeAccountKey) return;
    if (!profile.avatarDataUrl && !communityUsersLoaded && !avatarResetActive) return;
    let cancelled = false;
    prepareAvatarForCloud(currentAvatarUrl).then((cloudAvatarUrl) => {
      if (cancelled) return;
      upsertCommunityUserProfile({
        uid: currentUser.uid,
        username: currentUsername || 'mexi_user',
        displayName: currentDisplayName,
        avatarColor: currentAvatarColor,
        avatarUrl: cloudAvatarUrl || undefined,
        clearAvatar: avatarResetActive && !cloudAvatarUrl,
        bio: profile.bio || '',
      }).catch(() => undefined);
    });
    return () => {
      cancelled = true;
    };
  }, [
    authReady,
    currentUser,
    profileLoadedKey,
    activeAccountKey,
    communityUsersLoaded,
    avatarResetActive,
    profile.avatarDataUrl,
    currentUsername,
    currentDisplayName,
    currentAvatarColor,
    currentAvatarUrl,
    profile.bio,
  ]);

  useEffect(() => {
    if (!currentUser) {
      wasTimedAccessActiveRef.current = false;
      prevHadUserAccessRef.current = false;
      prevPinHashesRef.current = null;
      prevUserPinMapRef.current = null;
      claimedPinHashesRef.current = new Set();
      return;
    }
    if (!currentUserAccess || currentUserAccess.appIds.length === 0) return;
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

    const timer =
      minRemainingMs <= 86_400_000
        ? window.setInterval(() => {
            setNowMs(Date.now());
          }, 1_000)
        : null;

    return () => {
      window.clearTimeout(exactTimeout);
      if (timer !== null) window.clearInterval(timer);
    };
  }, [currentUser, currentUserAccess, timerEpoch]);

  useEffect(() => {
    if (!currentUser || !hasCloudSnapshot || (isOwner && !currentUserAccess)) return;
    const userExistsInGrants = Boolean(currentUserAccess);
    const hasUnlockedGrants = Boolean(
      currentUserAccess &&
        currentUserAccess.appIds.length > 0 &&
        (currentUserAccess.appGrants && Object.keys(currentUserAccess.appGrants).length > 0
          ? Object.values(currentUserAccess.appGrants).some(
              (entry) => isLifetimeGrant(entry) || entry.expiresAt > nowMs
            )
          : isLifetimeGrant(currentUserAccess) || currentUserAccess.expiresAt > nowMs)
    );
    const unlockedMap = loadUnlockedPaidApps(currentUser.uid);
    let clearedAnyUnlocked = false;
    for (const appId of Object.keys(unlockedMap)) {
      const appEntry = currentUserAccess?.appGrants?.[appId];
      const allEntry = currentUserAccess?.appGrants?.['all'];
      const matchingEntry = appEntry || allEntry;
      const coveredByGrant = Boolean(
        matchingEntry
          ? isLifetimeGrant(matchingEntry) || matchingEntry.expiresAt > nowMs
          : hasUnlockedGrants &&
              currentUserAccess &&
              (currentUserAccess.appIds.includes('all') || currentUserAccess.appIds.includes(appId))
      );
      if (!coveredByGrant) {
        removeUnlockedPaidApp(currentUser.uid, appId);
        clearedAnyUnlocked = true;
      }
    }
    const userRemovedByAdmin = prevHadUserAccessRef.current && !userExistsInGrants;
    if (userRemovedByAdmin || (wasTimedAccessActiveRef.current && !hasUnlockedGrants)) {
      if (userRemovedByAdmin) {
        window.MexiNative?.logoutAllApps?.();
      } else {
        window.MexiNative?.closeExternalWebView?.();
      }
      setSessionNotice(
        userRemovedByAdmin
          ? 'Your access was removed by admin. All paid apps are now locked.'
          : 'Your access time ended or was removed by admin. Returned to Apps Hub.'
      );
      setActiveTab('app_hub');
    } else if (clearedAnyUnlocked && !hasUnlockedGrants) {
      window.MexiNative?.closeExternalWebView?.();
    }
    wasTimedAccessActiveRef.current = hasUnlockedGrants;
    prevHadUserAccessRef.current = userExistsInGrants;
  }, [currentUser, currentUserAccess, hasCloudSnapshot, isOwner, nowMs]);

  useEffect(() => {
    if (!currentUser || !hasCloudSnapshot || (isOwner && !currentUserAccess)) return;
    const nextPinMap: Record<string, string> = {
      ...(currentUserAccess?.appPinHashes || {}),
    };
    const allPinHash = currentUserAccess?.appGrants?.['all']?.pinHash || (currentUserAccess?.appIds.includes('all') ? currentUserAccess.pinHash : '');
    if (allPinHash) {
      nextPinMap.__default__ = allPinHash;
    }
    const prevPinMap = prevUserPinMapRef.current;
    if (prevPinMap === null) {
      prevUserPinMapRef.current = nextPinMap;
      return;
    }

    const unlockedMap = loadUnlockedPaidApps(currentUser.uid);
    let invalidated = false;
    for (const [appId, savedHash] of Object.entries(unlockedMap)) {
      const nextAppHash = nextPinMap[appId] || nextPinMap.__default__ || '';
      if (!nextAppHash || isAppPinRevoked(nextAppHash) || nextAppHash !== savedHash) {
        removeUnlockedPaidApp(currentUser.uid, appId);
        invalidated = true;
      }
    }

    const anyNewlyRevoked = Object.entries(nextPinMap).some(
      ([k, v]) => isAppPinRevoked(v) && prevPinMap[k] !== v
    );
    if (invalidated || anyNewlyRevoked) {
      window.MexiNative?.closeExternalWebView?.();
      setSessionNotice('Passcode deleted or updated by admin. Returned to Apps Hub.');
      setActiveTab('app_hub');
    }
    prevUserPinMapRef.current = nextPinMap;
  }, [currentUser, currentUserAccess, hasCloudSnapshot, isOwner]);

  useEffect(() => {
    if (!currentUser || !hasCloudSnapshot) return;
    const prevPins = prevPinHashesRef.current;
    const unlockedMap = loadUnlockedPaidApps(currentUser.uid);

    if (prevPins === null) {
      for (const [appId, savedHash] of Object.entries(unlockedMap)) {
        const expectedHash = resolveUserPasscodeHash(
          appId,
          isOwner,
          currentUserAccess,
          appPinHashes,
          hubVisibility
        );
        if (isAppPinRevoked(expectedHash) || expectedHash !== savedHash) {
          removeUnlockedPaidApp(currentUser.uid, appId);
        }
      }
      prevPinHashesRef.current = appPinHashes;
      return;
    }

    let revokedForUser = false;
    const allIds = new Set([...Object.keys(prevPins), ...Object.keys(appPinHashes)]);
    for (const appId of allIds) {
      const prevHash = prevPins[appId];
      const nextHash = appPinHashes[appId];
      if (prevHash !== nextHash) {
        const hasPersonalPin = Boolean(
          currentUserAccess?.appPinHashes?.[appId] || currentUserAccess?.pinHash
        );
        const appRevoked = isAppPinRevoked(nextHash);
        if (!hasPersonalPin) {
          const hadUnlocked = Boolean(unlockedMap[appId]);
          if (hadUnlocked || appRevoked) {
            removeUnlockedPaidApp(currentUser.uid, appId);
            if (!(isOwner && !currentUserAccess) && (hadUnlocked || appRevoked)) {
              revokedForUser = true;
            }
          }
        }
      }
    }
    prevPinHashesRef.current = appPinHashes;

    if (revokedForUser) {
      window.MexiNative?.closeExternalWebView?.();
      setSessionNotice('Passcode deleted or updated by admin. Returned to Apps Hub.');
      setActiveTab('app_hub');
    }
  }, [appPinHashes, currentUser, currentUserAccess, hasCloudSnapshot, hubVisibility, isOwner]);

  useEffect(() => {
    if (!currentUser || !hasCloudSnapshot || !currentUserAccess) {
      claimedPinHashesRef.current = new Set();
      return;
    }
    const pinHashesToWatch = new Set<string>();
    if (currentUserAccess.pinHash && !isAppPinRevoked(currentUserAccess.pinHash)) {
      pinHashesToWatch.add(currentUserAccess.pinHash);
    }
    if (currentUserAccess.appPinHashes) {
      for (const hash of Object.values(currentUserAccess.appPinHashes)) {
        if (hash && !isAppPinRevoked(hash)) {
          pinHashesToWatch.add(hash);
        }
      }
    }

    const nextClaimed = new Set<string>();
    const unlockedMap = loadUnlockedPaidApps(currentUser.uid);
    let kickedOtherDevice = false;
    let kickedReset = false;

    for (const pinHash of pinHashesToWatch) {
      const lockId = getDeviceLockDocId(currentUsername, pinHash);
      const claim = deviceLocks[lockId];
      if (claim && claim.deviceId !== myDeviceId) {
        for (const [appId, savedHash] of Object.entries(unlockedMap)) {
          if (savedHash === pinHash) {
            removeUnlockedPaidApp(currentUser.uid, appId);
            kickedOtherDevice = true;
          }
        }
        continue;
      }
      if (claim && claim.deviceId === myDeviceId) {
        nextClaimed.add(pinHash);
      } else if (claimedPinHashesRef.current.has(pinHash) && !claim) {
        for (const [appId, savedHash] of Object.entries(unlockedMap)) {
          if (savedHash === pinHash) {
            removeUnlockedPaidApp(currentUser.uid, appId);
          }
        }
        kickedReset = true;
      }
    }

    if (kickedOtherDevice) {
      window.MexiNative?.closeExternalWebView?.();
      setSessionNotice('This passcode is locked to another device. Returned to Apps Hub.');
      setActiveTab('app_hub');
    } else if (kickedReset) {
      window.MexiNative?.closeExternalWebView?.();
      setSessionNotice('Device lock reset by admin. Enter passcode again to unlock.');
      setActiveTab('app_hub');
    }

    claimedPinHashesRef.current = nextClaimed;
  }, [currentUser, currentUserAccess, currentUsername, deviceLocks, hasCloudSnapshot, myDeviceId]);

  const websites = useMemo(() => {
    if (!hasCloudSnapshot) {
      return isOwner ? localWebsites : [];
    }

    if (!isOwner) {
      return cloudApps;
    }

    const cloudIds = new Set(cloudApps.map((app) => app.id));
    const customLocalPart = localWebsites.filter(
      (site) => !site.isStarter && !cloudIds.has(site.id)
    );

    return [...cloudApps, ...customLocalPart];
  }, [cloudApps, hasCloudSnapshot, isOwner, localWebsites]);

  const visibleWebsites = useMemo(() => {
    return websites.filter((site) => {
      if (site.tier === 'free' && hubVisibility.hideFreeApps) return false;
      if (site.tier === 'paid' && hubVisibility.hidePaidApps) return false;
      return true;
    });
  }, [websites, hubVisibility]);

  const liveAiContext: MexiLiveAppContext = useMemo(() => {
    const myFollowerSet = new Set<string>();
    const myFollowingSet = new Set<string>();
    for (const f of communityFollows) {
      const targetMatch =
        f.targetUid === effectiveUser?.uid ||
        (currentUsername && normalizeAccessUsername(f.targetUsername) === currentUsername);
      const followerMatch =
        f.followerUid === effectiveUser?.uid ||
        (currentUsername && normalizeAccessUsername(f.followerUsername) === currentUsername);
      if (targetMatch) {
        myFollowerSet.add(normalizeAccessUsername(f.followerUsername) || f.followerUid);
      }
      if (followerMatch) {
        myFollowingSet.add(normalizeAccessUsername(f.targetUsername) || f.targetUid);
      }
    }
    let friendsCount = 0;
    myFollowingSet.forEach((key) => {
      if (myFollowerSet.has(key)) friendsCount += 1;
    });

    const memberSet = new Set<string>();
    communityUsers.forEach((u) => {
      const uname = normalizeAccessUsername(u.username) || u.uid;
      if (uname) memberSet.add(uname);
    });
    Object.values(userAccessGrants).forEach((g) => {
      const uname = normalizeAccessUsername(g.username);
      if (uname) memberSet.add(uname);
    });
    if (currentUsername) memberSet.add(currentUsername);

    const hasGrant = Boolean(currentUserAccess && currentUserAccess.appIds.length > 0);
    const accessStatus = hasGrant && currentUserAccess
      ? formatRemainingAccessLabel(currentUserAccess, nowMs)
      : null;
    const grantedAppNames = !hasGrant || !currentUserAccess
      ? []
      : currentUserAccess.appIds.includes('all')
        ? ['All Paid Apps']
        : websites
            .filter((w) => currentUserAccess.appIds.includes(w.id))
            .map((w) => w.name);

    return {
      appName: 'Mexi',
      tabs: TABS.map((t) => t.label),
      currentUsername: currentUsername || 'mexi_user',
      currentDisplayName,
      isOwner,
      freeApps: visibleWebsites.filter((w) => w.tier === 'free').map((w) => w.name),
      paidApps: visibleWebsites.filter((w) => w.tier === 'paid').map((w) => w.name),
      hideAllApps: hubVisibility.hideAllApps,
      hideFreeApps: hubVisibility.hideFreeApps,
      hidePaidApps: hubVisibility.hidePaidApps,
      userAccessActive: isOwner || Boolean(accessStatus?.active),
      userAccessLabel: isOwner
        ? 'Owner Full Access'
        : accessStatus
          ? accessStatus.active
            ? `Active · ${accessStatus.text}`
            : `Expired · ${accessStatus.text}`
          : 'Free User (No paid passcodes active)',
      grantedAppNames,
      communityPostsCount: communityPosts.length,
      communityMembersCount: memberSet.size,
      followersCount: myFollowerSet.size,
      followingCount: myFollowingSet.size,
      friendsCount,
      chessWins: loadChessWins(),
      walletPoints: 0,
      supportWhatsappNumber: hubVisibility.supportWhatsappNumber || '',
    };
  }, [
    communityFollows,
    communityPosts.length,
    communityUsers,
    currentDisplayName,
    currentUserAccess,
    currentUsername,
    effectiveUser?.uid,
    hubVisibility.hideAllApps,
    hubVisibility.hideFreeApps,
    hubVisibility.hidePaidApps,
    hubVisibility.supportWhatsappNumber,
    isOwner,
    nowMs,
    userAccessGrants,
    visibleWebsites,
    websites,
  ]);

  useEffect(() => {
    const applyTheme = () => {
      const systemDark = window.matchMedia('(prefers-color-scheme: dark)').matches;
      const shouldBeDark =
        profile.themeMode === 'dark' || (profile.themeMode === 'system' && systemDark);
      document.documentElement.classList.toggle('dark', shouldBeDark);
      const fixedBarHex = '#0A0C10';
      document.documentElement.style.backgroundColor = shouldBeDark ? '#0A0C10' : '#F6F7FB';
      if (document.body) {
        document.body.style.backgroundColor = shouldBeDark ? '#0A0C10' : '#F6F7FB';
      }
      let meta = document.querySelector('meta[name="theme-color"]');
      if (!meta) {
        meta = document.createElement('meta');
        meta.setAttribute('name', 'theme-color');
        document.head.appendChild(meta);
      }
      meta.setAttribute('content', fixedBarHex);
      window.MexiNative?.setSystemBars?.(fixedBarHex, fixedBarHex);
    };

    applyTheme();
    const media = window.matchMedia('(prefers-color-scheme: dark)');
    media.addEventListener('change', applyTheme);
    return () => media.removeEventListener('change', applyTheme);
  }, [profile.themeMode]);

  useEffect(() => {
    const syncViewportHeight = () => {
      const innerH = window.innerHeight;
      if (innerH >= 320) {
        document.documentElement.style.setProperty('--app-vh', `${innerH}px`);
      } else {
        const avail = window.screen?.availHeight || window.screen?.height || 760;
        const dpr = window.devicePixelRatio || 1;
        const cssScreenH = avail > 1000 && dpr > 1.5 ? Math.round(avail / dpr) : avail;
        const safeH = Math.max(580, Math.min(cssScreenH - 72, 920));
        document.documentElement.style.setProperty('--app-vh', `${safeH}px`);
      }
    };

    syncViewportHeight();
    window.__mexiSetImeBottom = (bottomPx: number) => {
      document.documentElement.style.setProperty(
        '--mexi-ime-bottom',
        `${Math.max(0, Math.round(bottomPx))}px`
      );
    };
    window.__mexiSyncNow = () => {
      setNowMs(Date.now());
      window.dispatchEvent(new CustomEvent('mexi:shell-resume'));
    };
    window.__mexiLockApp = (appId: string) => {
      const uid = auth.currentUser?.uid || '';
      if (uid && appId) {
        removeUnlockedPaidApp(uid, appId);
      }
      setNowMs(Date.now());
      window.dispatchEvent(new CustomEvent('mexi:lock-app', { detail: { appId } }));
    };
    const handleVisibilityOrFocus = () => {
      if (document.visibilityState === 'visible') {
        setNowMs(Date.now());
      }
    };
    const timer = window.setTimeout(syncViewportHeight, 150);
    window.addEventListener('resize', syncViewportHeight);
    window.addEventListener('focus', handleVisibilityOrFocus);
    document.addEventListener('visibilitychange', handleVisibilityOrFocus);
    window.visualViewport?.addEventListener('resize', syncViewportHeight);
    return () => {
      window.clearTimeout(timer);
      window.removeEventListener('resize', syncViewportHeight);
      window.removeEventListener('focus', handleVisibilityOrFocus);
      document.removeEventListener('visibilitychange', handleVisibilityOrFocus);
      window.visualViewport?.removeEventListener('resize', syncViewportHeight);
      delete window.__mexiSetImeBottom;
      delete window.__mexiSyncNow;
      delete window.__mexiLockApp;
    };
  }, []);

  useEffect(() => {
    const updateOnline = () => {
      setIsOnline(typeof navigator !== 'undefined' ? navigator.onLine : true);
    };
    updateOnline();
    window.addEventListener('online', updateOnline);
    window.addEventListener('offline', updateOnline);
    return () => {
      window.removeEventListener('online', updateOnline);
      window.removeEventListener('offline', updateOnline);
    };
  }, []);

  const handleAddWebsite = (name: string, rawUrl: string, tier: AppTier) => {
    const url = normalizeWebsiteUrl(rawUrl);
    const accentColor = WEBSITE_ACCENT_PALETTE[localWebsites.length % WEBSITE_ACCENT_PALETTE.length];
    const updated: SavedWebsite[] = [
      ...localWebsites,
      {
        id: `site_${Date.now()}`,
        name,
        url,
        accentColor,
        tier,
        isStarter: false,
      },
    ];
    setLocalWebsites(updated);
    saveWebsites(updated);
  };

  const handleRemoveWebsite = (id: string) => {
    const updated = localWebsites.filter((site) => site.id !== id);
    setLocalWebsites(updated);
    saveWebsites(updated);
  };

  const handleRestoreStarters = () => {
    const existingIds = new Set(localWebsites.map((w) => w.id));
    const missing = STARTER_WEBSITES.filter((s) => !existingIds.has(s.id));
    const updated = [...missing, ...localWebsites];
    setLocalWebsites(updated);
    saveWebsites(updated);
  };

  const handleUpdateProfile = (next: UserProfile) => {
    if (next.avatarDataUrl) {
      setAvatarResetActive(false);
    } else if (profile.avatarDataUrl && !next.avatarDataUrl) {
      setAvatarResetActive(true);
    }
    setProfile(next);
    if (activeAccountKey) {
      saveProfileForAccount(activeAccountKey, next);
    }
  };

  const handleAuthDisplayName = (name: string) => {
    const clean = name.trim();
    if (!clean) return;
    const targetUser = auth.currentUser || effectiveUser;
    if (!targetUser) return;
    const key = getProfileAccountKey(targetUser.email, targetUser.uid);
    const existing = loadProfileForAccount(key, clean);
    const next = { ...existing, name: clean };
    saveProfileForAccount(key, next);
    setProfile(next);
  };

  const handleSignOut = async () => {
    clearUserUnlockedPaidApps(effectiveUser?.uid);
    clearLegacySharedProfile();
    window.MexiNative?.logoutAllApps?.();
    setOptimisticGoogleUser(null);
    setAuthGateError(null);
    setAuthHint(null);
    saveAuthHint(null);
    setProfile({ ...DEFAULT_PROFILE });
    await signOutAccount();
    prepareNativeGoogleSignIn();
    setActiveTab('home');
  };

  const handlePublishCommunityPost = async (input: { text: string; imageDataUrl?: string }) => {
    if (!currentUser) return;
    const cloudAvatarUrl = await prepareAvatarForCloud(currentAvatarUrl);
    await publishCommunityPostInCloud({
      authorUid: currentUser.uid,
      authorUsername: currentUsername || 'mexi_user',
      authorName: currentDisplayName,
      authorAvatarColor: currentAvatarColor,
      authorAvatarUrl: cloudAvatarUrl || undefined,
      text: input.text,
      imageDataUrl: input.imageDataUrl,
    });
  };

  const handleDeleteCommunityPost = async (postId: string) => {
    await deleteCommunityPostFromCloud(postId);
  };

  const handleToggleFollowUser = async (target: {
    uid: string;
    username: string;
    displayName: string;
  }) => {
    if (!currentUser) return;
    const cleanTargetUsername = normalizeAccessUsername(target.username);
    const existingFollow = communityFollows.find(
      (f) =>
        (f.followerUid === currentUser.uid ||
          (currentUsername && normalizeAccessUsername(f.followerUsername) === currentUsername)) &&
        (f.targetUid === target.uid ||
          (cleanTargetUsername && normalizeAccessUsername(f.targetUsername) === cleanTargetUsername))
    );
    await toggleFollowUserInCloud({
      followerUid: currentUser.uid,
      followerUsername: currentUsername || 'mexi_user',
      followerName: currentDisplayName,
      targetUid: target.uid,
      targetUsername: target.username,
      targetName: target.displayName,
      currentlyFollowing: Boolean(existingFollow),
      existingFollowId: existingFollow?.id,
    });
  };

  const handleToggleLikePost = async (postId: string) => {
    if (!currentUser) return;
    const currentlyLiked = communityLikes.some(
      (l) => l.postId === postId && l.uid === currentUser.uid
    );
    await toggleLikePostInCloud({
      postId,
      uid: currentUser.uid,
      currentlyLiked,
    });
  };

  const handleToggleSavePost = async (postId: string) => {
    if (!currentUser) return;
    const currentlySaved = communitySaves.some(
      (s) => s.postId === postId && s.uid === currentUser.uid
    );
    await toggleSavePostInCloud({
      postId,
      uid: currentUser.uid,
      currentlySaved,
    });
  };

  const handleChangeVisibility = async (next: HubVisibilitySettings) => {
    const previous = hubVisibility;
    setHubVisibility(next);
    saveHubVisibility(next);
    try {
      await saveHubVisibilityInCloud(next);
    } catch (err) {
      setHubVisibility(previous);
      saveHubVisibility(previous);
      throw err;
    }
  };

  if (!isOnline) {
    return (
      <div
        className="w-full min-h-[var(--app-vh,100svh)] h-[var(--app-vh,100svh)] bg-[#0A0C10] text-white flex flex-col items-center justify-center px-7 text-center"
        style={{
          paddingTop: 'env(safe-area-inset-top)',
          paddingBottom: 'env(safe-area-inset-bottom)',
        }}
      >
        <div className="w-[76px] h-[76px] rounded-full bg-[#141824] flex items-center justify-center mb-5">
          <WifiOff className="w-8 h-8 text-red-400" />
        </div>
        <h1 className="text-xl font-bold tracking-tight">You&apos;re Offline</h1>
        <p className="mt-2 text-sm text-slate-400 max-w-[300px] leading-relaxed">
          No internet connection detected. Turn on Wi-Fi or mobile data to use Mexi.
        </p>
        <button
          type="button"
          onClick={() => {
            if (typeof navigator !== 'undefined' && navigator.onLine) {
              setIsOnline(true);
            }
          }}
          className="mt-6 min-h-[48px] px-6 rounded-xl bg-[#5458F7] hover:bg-[#494DE8] text-white text-sm font-semibold inline-flex items-center gap-2 transition-colors cursor-pointer"
        >
          <RefreshCw className="w-4 h-4" />
          Try Again
        </button>
      </div>
    );
  }

  if (!effectiveUser) {
    return (
      <AuthGateView
        onSuccessDisplayName={handleAuthDisplayName}
        initialError={authGateError}
      />
    );
  }

  const activeUser = effectiveUser;

  return (
    <div
      className="w-full min-h-[var(--app-vh,100svh)] h-[var(--app-vh,100svh)] bg-[#F6F7FB] dark:bg-[#0A0C10] text-slate-900 dark:text-slate-100 flex flex-col"
      style={{ paddingBottom: 'var(--mexi-ime-bottom, 0px)' }}
    >
      <div className="max-w-7xl w-full mx-auto lg:px-6 lg:py-6 flex-1 min-h-0 flex flex-col">
        <header className="hidden lg:flex items-center justify-between gap-8 pb-4 shrink-0">
          <span className="text-xl font-bold tracking-tight text-slate-900 dark:text-slate-100 whitespace-nowrap shrink-0">
            Mexi
          </span>
          <nav className="flex items-center gap-6 text-sm font-medium text-slate-600 dark:text-slate-400">
            {TABS.map((tab) => (
              <button
                key={tab.key}
                type="button"
                onClick={() => setActiveTab(tab.key)}
                className={`py-1 transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  activeTab === tab.key
                    ? 'text-violet-600 dark:text-violet-400 font-semibold'
                    : 'hover:text-slate-900 dark:hover:text-slate-200'
                }`}
              >
                {tab.label}
              </button>
            ))}
          </nav>
          {isOwner && (
            <button
              type="button"
              onClick={() => {
                void (async () => {
                  const token = await auth.currentUser?.getIdToken();
                  if (!token) return;
                  const res = await fetch('/api/download-android-zip', {
                    headers: { Authorization: `Bearer ${token}` },
                  });
                  if (!res.ok) return;
                  const blob = await res.blob();
                  const url = URL.createObjectURL(blob);
                  const a = document.createElement('a');
                  a.href = url;
                  a.download = 'Mexi-Android.zip';
                  document.body.appendChild(a);
                  a.click();
                  a.remove();
                  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
                })();
              }}
              className="px-4 py-2 rounded-xl bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-900 text-xs font-semibold hover:opacity-90 transition-opacity whitespace-nowrap shrink-0 cursor-pointer"
            >
              Export Android Project
            </button>
          )}
        </header>

        <div
          className={`flex-1 min-h-0 flex flex-col ${
            isOwner
              ? 'lg:grid lg:grid-cols-[430px_1fr] lg:grid-rows-[minmax(0,1fr)] lg:gap-6'
              : 'lg:max-w-[460px] lg:mx-auto lg:w-full'
          }`}
        >
          <section className="flex-1 flex flex-col h-full min-h-0 bg-[#F6F7FB] dark:bg-[#0A0C10] lg:rounded-3xl lg:border lg:border-slate-200/90 lg:dark:border-[#282E3D] lg:overflow-hidden lg:shadow-sm">
            {!isAndroidShell && (
              <div className="lg:hidden h-12 px-4 border-b border-slate-200/80 dark:border-[#282E3D] bg-white/90 dark:bg-[#14171F]/90 backdrop-blur-md flex items-center justify-between shrink-0">
                <span className="text-base font-bold tracking-tight text-slate-900 dark:text-slate-100">
                  Mexi
                </span>
                {isOwner && (
                  <button
                    type="button"
                    onClick={() => setMobileCodeOpen(true)}
                    className="min-h-[38px] px-3 rounded-xl bg-slate-100 dark:bg-[#1B202B] text-xs font-semibold text-slate-700 dark:text-slate-200 inline-flex items-center gap-1.5 whitespace-nowrap cursor-pointer"
                  >
                    <Code2 className="w-3.5 h-3.5" />
                    Android Code
                  </button>
                )}
              </div>
            )}

            {updateToast && (
              <div className="px-3 pt-2.5 shrink-0">
                <div className="rounded-2xl bg-[#141923] border border-violet-500/40 px-3 py-2.5 flex items-center gap-2.5 shadow-lg">
                  <div className="w-8 h-8 rounded-xl bg-violet-600/20 text-violet-400 flex items-center justify-center shrink-0">
                    <Bell className="w-4 h-4" />
                  </div>
                  <div className="min-w-0 flex-1">
                    <div className="text-[11.5px] font-bold text-white leading-tight truncate">
                      Update Available (
                      {/^v/i.test(updateToast.version) || !/^\d/.test(updateToast.version)
                        ? updateToast.version
                        : `v${updateToast.version}`}
                      )
                    </div>
                    <div className="text-[11px] text-slate-300 leading-snug">
                      {updateToast.message}
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      setUpdateToast(null);
                      setForceApkModalOpen(true);
                    }}
                    className="min-h-[32px] px-3 rounded-xl bg-violet-600 hover:bg-violet-500 text-white text-[11px] font-bold whitespace-nowrap cursor-pointer shrink-0"
                  >
                    Update
                  </button>
                  <button
                    type="button"
                    onClick={() => setUpdateToast(null)}
                    aria-label="Dismiss update notification"
                    className="w-7 h-7 rounded-lg flex items-center justify-center text-slate-400 hover:text-white hover:bg-white/10 cursor-pointer shrink-0"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>
            )}

            <main className="flex-1 min-h-0 overflow-hidden flex flex-col">
              {activeTab === 'home' && (
                <HomeView
                  currentUid={activeUser.uid}
                  currentUsername={currentUsername || 'mexi_user'}
                  currentDisplayName={currentDisplayName}
                  currentAvatarColor={currentAvatarColor}
                  currentAvatarUrl={currentAvatarUrl}
                  isOwner={isOwner}
                  users={communityUsers}
                  posts={communityPosts}
                  follows={communityFollows}
                  likes={communityLikes}
                  saves={communitySaves}
                  permissionError={communityPermissionError}
                  onPublishPost={handlePublishCommunityPost}
                  onDeletePost={handleDeleteCommunityPost}
                  onToggleFollow={handleToggleFollowUser}
                  onToggleLike={handleToggleLikePost}
                  onToggleSave={handleToggleSavePost}
                  onOpenProfileTab={() => setActiveTab('profile')}
                />
              )}
              {activeTab === 'app_hub' && (
                <AppHubView
                  websites={visibleWebsites}
                  cloudApps={cloudApps}
                  appPinHashes={appPinHashes}
                  userAccessGrants={userAccessGrants}
                  deviceLocks={deviceLocks}
                  currentUserAccess={currentUserAccess}
                  currentUsername={currentUsername}
                  myDeviceId={myDeviceId}
                  hasCloudSnapshot={hasCloudSnapshot}
                  visibility={hubVisibility}
                  sessionNotice={sessionNotice}
                  onDismissSessionNotice={() => setSessionNotice(null)}
                  onForceReturnToAppHub={() => setActiveTab('app_hub')}
                  onOpenProfileTab={() => setActiveTab('profile')}
                  onChangeVisibility={handleChangeVisibility}
                  isOwner={isOwner}
                  userId={activeUser.uid}
                  ownerEmail={activeUser.email || ''}
                  onAddWebsite={handleAddWebsite}
                  onRemoveWebsite={handleRemoveWebsite}
                  onRestoreStarters={handleRestoreStarters}
                />
              )}
              {activeTab === 'ai_chat' && <AiChatView appContext={liveAiContext} />}
              {activeTab === 'mini_game' && <MiniGameView />}
              {activeTab === 'profile' && (
                <ProfileView
                  profile={profile}
                  avatarColor={currentAvatarColor}
                  currentAvatarUrl={currentAvatarUrl}
                  supportWhatsappNumber={hubVisibility.supportWhatsappNumber || ''}
                  availableApkUpdate={(() => {
                    const latestVer = (hubVisibility.latestApkVersion || '').trim();
                    const latestUrl = sanitizeApkDownloadUrl(hubVisibility.latestApkUrl);
                    if (!latestVer || !latestUrl) return null;
                    return {
                      version: latestVer,
                      url: latestUrl,
                      notes: (hubVisibility.latestApkNotes || '').trim(),
                    };
                  })()}
                  hasNewerApkUpdate={isApkUpdateAvailable(hubVisibility, ackApkVersion)}
                  onOpenApkUpdate={() => setForceApkModalOpen(true)}
                  currentUser={activeUser}
                  isOwner={isOwner}
                  userAccessGrant={currentUserAccess}
                  users={communityUsers}
                  posts={communityPosts}
                  follows={communityFollows}
                  likes={communityLikes}
                  saves={communitySaves}
                  onSignOut={handleSignOut}
                  onUpdateProfile={handleUpdateProfile}
                  onOpenChatTab={() => setActiveTab('ai_chat')}
                  onOpenHomeTab={() => setActiveTab('home')}
                  onDeletePost={handleDeleteCommunityPost}
                  onToggleLike={handleToggleLikePost}
                  onToggleSave={handleToggleSavePost}
                  onToggleFollow={handleToggleFollowUser}
                />
              )}
            </main>

            <nav
              aria-label="Primary Navigation"
              className="h-16 px-1.5 border-t border-slate-200/80 dark:border-[#282E3D] bg-white/95 dark:bg-[#14171F]/95 backdrop-blur-md grid grid-cols-5 items-center shrink-0"
            >
              {TABS.map((tab) => {
                const isActive = activeTab === tab.key;
                const IconComp = tab.Icon;
                return (
                  <button
                    key={tab.key}
                    type="button"
                    onClick={() => setActiveTab(tab.key)}
                    className="min-h-[48px] flex flex-col items-center justify-center gap-1 cursor-pointer group"
                  >
                    <span
                      className={`px-3 py-1 rounded-full transition-colors ${
                        isActive
                          ? 'bg-violet-100 dark:bg-violet-950 text-violet-700 dark:text-violet-300'
                          : 'text-slate-500 dark:text-slate-400 group-hover:text-slate-900 dark:group-hover:text-slate-200'
                      }`}
                    >
                      <IconComp className="w-5 h-5" />
                    </span>
                    <span
                      className={`text-[10.5px] font-medium leading-none whitespace-nowrap ${
                        isActive
                          ? 'text-violet-700 dark:text-violet-300 font-semibold'
                          : 'text-slate-500 dark:text-slate-400'
                      }`}
                    >
                      {tab.label}
                    </span>
                  </button>
                );
              })}
            </nav>
          </section>

          {isOwner && (
            <aside className="hidden lg:flex flex-col min-h-0">
              <AndroidProjectExplorer />
            </aside>
          )}
        </div>
      </div>

      {isOwner && !isAndroidShell && mobileCodeOpen && (
        <div className="fixed inset-0 z-50 lg:hidden bg-[#0A0C10] flex flex-col">
          <div className="h-14 px-4 border-b border-[#282E3D] flex items-center justify-between text-slate-100 shrink-0">
            <span className="text-sm font-semibold">Mexi Android Studio Project</span>
            <button
              type="button"
              onClick={() => setMobileCodeOpen(false)}
              className="p-2 rounded-xl text-slate-300 hover:bg-slate-800 cursor-pointer"
              aria-label="Close Android Project Explorer"
            >
              <X className="w-5 h-5" />
            </button>
          </div>
          <div className="flex-1 min-h-0 p-3">
            <AndroidProjectExplorer />
          </div>
        </div>
      )}

      {(() => {
        const latestVer = (hubVisibility.latestApkVersion || '').trim();
        const latestUrl = sanitizeApkDownloadUrl(hubVisibility.latestApkUrl);
        if (!forceApkModalOpen || !latestVer || !latestUrl) return null;
        return (
          <AppUpdateModal
            version={latestVer}
            downloadUrl={latestUrl}
            notes={(hubVisibility.latestApkNotes || '').trim()}
            onDismissLater={() => {
              setForceApkModalOpen(false);
            }}
          />
        );
      })()}
    </div>
  );
}
