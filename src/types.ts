export type TabKey = 'home' | 'app_hub' | 'ai_chat' | 'mini_game' | 'profile';

export type ThemeMode = 'system' | 'light' | 'dark';

export type AppTier = 'free' | 'paid';

export type AvatarBadgeId = 'compass' | 'bolt' | 'terminal' | 'palette' | 'globe' | 'rocket';

export interface SavedWebsite {
  id: string;
  name: string;
  url: string;
  accentColor: string;
  tier: AppTier;
  isStarter: boolean;
}

export interface HubVisibilitySettings {
  hideAllApps: boolean;
  hideFreeApps: boolean;
  hidePaidApps: boolean;
  paidPasscodeHash?: string;
  pinnedAppIds?: string[];
  supportWhatsappNumber?: string;
  latestApkVersion?: string;
  latestApkUrl?: string;
  latestApkNotes?: string;
}

export type AccessDurationUnit = 'minutes' | 'days' | 'months' | 'lifetime';

export interface UserAppAccessEntry {
  docId?: string;
  appId: string;
  expiresAt: number;
  durationUnit: AccessDurationUnit;
  durationValue: number;
  pinHash?: string;
}

export interface UserAccessGrant {
  docId?: string;
  allDocIds?: string[];
  username: string;
  expiresAt: number;
  durationUnit: AccessDurationUnit;
  durationValue: number;
  appIds: string[];
  pinHash?: string;
  appPinHashes?: Record<string, string>;
  appGrants?: Record<string, UserAppAccessEntry>;
}

export interface DeviceLockClaim {
  lockId: string;
  username: string;
  pinHashPrefix: string;
  deviceId: string;
  lockedAt: number;
}

export interface ChatMessage {
  id: string;
  role: 'user' | 'model';
  text: string;
  timestamp: number;
}

export interface UserProfile {
  name: string;
  bio: string;
  avatarBadge: AvatarBadgeId;
  themeMode: ThemeMode;
  avatarDataUrl?: string;
}

export interface AndroidFileEntry {
  path: string;
  language: string;
  isBinary: boolean;
  size: number;
  content: string | null;
}

export interface CommunityUser {
  uid: string;
  username: string;
  displayName: string;
  avatarColor: string;
  avatarUrl?: string;
  bio: string;
  updatedAt: number;
}

export interface CommunityPost {
  id: string;
  authorUid: string;
  authorUsername: string;
  authorName: string;
  authorAvatarColor: string;
  authorAvatarUrl?: string;
  text: string;
  imageDataUrl?: string;
  createdAt: number;
}

export interface CommunityFollow {
  id: string;
  followerUid: string;
  followerUsername: string;
  followerName: string;
  targetUid: string;
  targetUsername: string;
  targetName: string;
  createdAt: number;
}

export interface CommunityReaction {
  id: string;
  postId: string;
  uid: string;
  createdAt: number;
}

export interface MexiLiveAppContext {
  appName: string;
  tabs: string[];
  currentUsername: string;
  currentDisplayName: string;
  isOwner: boolean;
  freeApps: string[];
  paidApps: string[];
  hideAllApps: boolean;
  hideFreeApps: boolean;
  hidePaidApps: boolean;
  userAccessActive: boolean;
  userAccessLabel: string;
  grantedAppNames: string[];
  communityPostsCount: number;
  communityMembersCount: number;
  followersCount: number;
  followingCount: number;
  friendsCount: number;
  chessWins: number;
  walletPoints: number;
  supportWhatsappNumber?: string;
}

declare global {
  interface Window {
    MexiNative?: {
      openWebsite: (name: string, url: string) => void;
      openWebsiteWithExpiry?: (
        appId: string,
        name: string,
        url: string,
        expiresAtMs: number,
        isPaid?: boolean
      ) => void;
      closeExternalWebView?: () => void;
      logoutAllApps?: () => void;
      closeLiveShell: () => void;
      startGoogleSignIn?: (webClientId: string) => void;
      prepareGoogleSignIn?: (webClientId: string) => void;
      openExternalUrl?: (url: string) => void;
      startInAppApkUpdate?: (url: string) => void;
      installDownloadedApk?: () => void;
      cancelInAppApkUpdate?: () => void;
      notifyAppUpdate?: (version: string, message?: string) => void;
      clearAppUpdateNotification?: () => void;
      getAppVersionName?: () => string;
      getAppVersionCode?: () => number;
      setSystemBars?: (topHex: string, bottomHex?: string) => void;
    };
    __mexiResolveGoogleAuth?: (idToken: string | null, errorMsg: string | null) => void;
    __mexiSetImeBottom?: (bottomPx: number) => void;
    __mexiSyncNow?: () => void;
    __mexiLockApp?: (appId: string) => void;
    __mexiOnApkUpdateState?: (payload: {
      state:
        | 'idle'
        | 'starting'
        | 'downloading'
        | 'verifying'
        | 'permission_needed'
        | 'installing'
        | 'ready'
        | 'error';
      progress?: number;
      downloadedBytes?: number;
      totalBytes?: number;
      message?: string;
    }) => void;
  }
}

