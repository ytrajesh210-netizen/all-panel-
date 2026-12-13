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
}

export interface AndroidFileEntry {
  path: string;
  language: string;
  isBinary: boolean;
  size: number;
  content: string | null;
}

declare global {
  interface Window {
    MexiNative?: {
      openWebsite: (name: string, url: string) => void;
      closeLiveShell: () => void;
      startGoogleSignIn?: (webClientId: string) => void;
    };
    __mexiResolveGoogleAuth?: (idToken: string | null, errorMsg: string | null) => void;
  }
}

