import React, { useEffect, useState } from 'react';
import {
  Check,
  ChevronDown,
  Copy,
  Download,
  ExternalLink,
  Eye,
  EyeOff,
  KeyRound,
  Lock,
  LockOpen,
  MessageSquare,
  Pencil,
  Phone,
  Pin,
  PinOff,
  RefreshCw,
  Search,
  ShieldCheck,
  Smartphone,
  Trash2,
  UserCheck,
  UserPlus,
  Users,
  X,
  Zap,
} from 'lucide-react';
import {
  AccessDurationUnit,
  DeviceLockClaim,
  HubVisibilitySettings,
  SavedWebsite,
  UserAccessGrant,
  UserAppAccessEntry,
} from '../types';
import {
  deleteHubAppFromCloud,
  getDeviceLockDocId,
  grantUserAccessInCloud,
  resetUserDeviceLockInCloud,
  revokeUserAccessFromCloud,
  updateUserAccessPinInCloud,
} from '../services/hubAppsFirestore';
import {
  compareVersionStrings,
  extractDomainLabel,
  formatRemainingAccessLabel,
  generateRandomSixDigitPin,
  getInstalledNativeAppVersion,
  getOwnerUserPinHintKey,
  hashPaidPasscode,
  isAppPinRevoked,
  isLifetimeGrant,
  loadOwnerUserPins,
  normalizeAccessUsername,
  normalizeWhatsappDigits,
  sanitizeApkDownloadUrl,
  saveOwnerUserPinHint,
} from '../utils/storage';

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

type AdminTab = 'add_user' | 'users' | 'apps' | 'visibility' | 'whatsapp' | 'update';

const GITHUB_ACTIONS_URL = 'https://github.com/ytrajesh210-netizen/all-panel-/actions';
const GITHUB_RELEASES_NEW_URL = 'https://github.com/ytrajesh210-netizen/all-panel-/releases/new';
const GITHUB_LATEST_APK_URL =
  'https://github.com/ytrajesh210-netizen/all-panel-/releases/latest/download/app-debug.apk';
const GITHUB_LATEST_RELEASE_API_URL =
  'https://api.github.com/repos/ytrajesh210-netizen/all-panel-/releases/latest';
const GITHUB_RELEASES_LIST_API_URL =
  'https://api.github.com/repos/ytrajesh210-netizen/all-panel-/releases?per_page=1';

function openExternalShortcut(url: string): void {
  if (typeof window !== 'undefined' && typeof window.MexiNative?.openExternalUrl === 'function') {
    window.MexiNative.openExternalUrl(url);
    return;
  }
  const link = document.createElement('a');
  link.href = url;
  link.target = '_blank';
  link.rel = 'noopener noreferrer';
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
}

interface AdminPanelModalProps {
  ownerEmail: string;
  cloudApps: SavedWebsite[];
  allWebsites?: SavedWebsite[];
  userAccessGrants: Record<string, UserAccessGrant>;
  deviceLocks: Record<string, DeviceLockClaim>;
  visibility: HubVisibilitySettings;
  onChangeVisibility: (next: HubVisibilitySettings) => Promise<void>;
  onEditApp: (app: SavedWebsite) => void;
  onClose: () => void;
}

export const AdminPanelModal: React.FC<AdminPanelModalProps> = ({
  ownerEmail,
  cloudApps,
  allWebsites = [],
  userAccessGrants,
  deviceLocks,
  visibility,
  onChangeVisibility,
  onEditApp,
  onClose,
}) => {
  const [adminTab, setAdminTab] = useState<AdminTab>(() =>
    Object.keys(userAccessGrants).length === 0 ? 'add_user' : 'users'
  );
  const [submitting, setSubmitting] = useState(false);
  const [savingVisibilityKey, setSavingVisibilityKey] = useState<keyof HubVisibilitySettings | null>(
    null
  );
  const [ownerUserPins, setOwnerUserPins] = useState<Record<string, string>>(() =>
    loadOwnerUserPins()
  );
  const [copiedUserPin, setCopiedUserPin] = useState<string | null>(null);
  const [userSearchQuery, setUserSearchQuery] = useState('');
  const [grantUsernameInput, setGrantUsernameInput] = useState('');
  const [expandedUsername, setExpandedUsername] = useState<string | null>(null);
  const [inlineUnlockKey, setInlineUnlockKey] = useState<string | null>(null);
  const [inlineUnit, setInlineUnit] = useState<AccessDurationUnit>('days');
  const [inlineValue, setInlineValue] = useState('7');
  const [inlinePinInput, setInlinePinInput] = useState('');
  const [recentlyUnlockedKeys, setRecentlyUnlockedKeys] = useState<Record<string, boolean>>({});
  const [recentlyLockedKeys, setRecentlyLockedKeys] = useState<Record<string, boolean>>({});
  const [savingAccessUser, setSavingAccessUser] = useState<string | null>(null);
  const [togglingPinId, setTogglingPinId] = useState<string | null>(null);
  const [nowMs, setNowMs] = useState(() => Date.now());
  const [timerEpoch, setTimerEpoch] = useState(0);
  const [whatsappInput, setWhatsappInput] = useState(
    () => visibility.supportWhatsappNumber || ''
  );
  const [savingWhatsapp, setSavingWhatsapp] = useState(false);
  const [apkVersionInput, setApkVersionInput] = useState(
    () => visibility.latestApkVersion || ''
  );
  const [apkUrlInput, setApkUrlInput] = useState(() => visibility.latestApkUrl || '');
  const [apkNotesInput, setApkNotesInput] = useState(() => visibility.latestApkNotes || '');
  const [savingApkUpdate, setSavingApkUpdate] = useState(false);
  const [fetchingGithubRelease, setFetchingGithubRelease] = useState(false);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  useEffect(() => {
    setWhatsappInput(visibility.supportWhatsappNumber || '');
  }, [visibility.supportWhatsappNumber]);

  useEffect(() => {
    setApkVersionInput(visibility.latestApkVersion || '');
    setApkUrlInput(visibility.latestApkUrl || '');
    setApkNotesInput(visibility.latestApkNotes || '');
  }, [visibility.latestApkVersion, visibility.latestApkUrl, visibility.latestApkNotes]);

  const triggerRowFlash = (keys: string[], mode: 'unlock' | 'lock') => {
    const setter = mode === 'unlock' ? setRecentlyUnlockedKeys : setRecentlyLockedKeys;
    setter((prev) => {
      const next = { ...prev };
      for (const k of keys) next[k] = true;
      return next;
    });
    window.setTimeout(() => {
      setter((prev) => {
        const next = { ...prev };
        for (const k of keys) delete next[k];
        return next;
      });
    }, 1_400);
  };

  useEffect(() => {
    setOwnerUserPins(loadOwnerUserPins());
  }, [userAccessGrants]);

  useEffect(() => {
    const now = Date.now();
    const activeExpiries: number[] = [];
    for (const g of Object.values(userAccessGrants)) {
      const entries = g.appGrants ? Object.values(g.appGrants) : [g];
      for (const entry of entries) {
        if (!isLifetimeGrant(entry) && entry.expiresAt > now) {
          activeExpiries.push(entry.expiresAt);
        }
      }
    }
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
  }, [userAccessGrants, timerEpoch]);

  const handleToggleVisibility = async (
    key: 'hideFreeApps' | 'hidePaidApps',
    label: string
  ) => {
    const nextValue = !visibility[key];
    const nextSettings: HubVisibilitySettings = {
      ...visibility,
      hideAllApps: false,
      [key]: nextValue,
    };

    setSavingVisibilityKey(key);
    setErrorMessage(null);
    setStatusMessage(null);

    try {
      await onChangeVisibility(nextSettings);
      setStatusMessage(`${label}: ${nextValue ? 'Hidden' : 'Visible'} live for all users`);
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      if (msg.toLowerCase().includes('permission')) {
        setErrorMessage(
          'Firestore Rules blocked update. Publish the Firestore Rules in Firebase Console first.'
        );
      } else {
        setErrorMessage('Unable to update visibility right now. Check connection and try again.');
      }
    } finally {
      setSavingVisibilityKey(null);
    }
  };

  const handleSaveWhatsappNumber = async (e: React.FormEvent) => {
    e.preventDefault();
    const digits = normalizeWhatsappDigits(whatsappInput);
    if (digits.length > 0 && digits.length < 7) {
      setErrorMessage('Enter a valid WhatsApp number with country code (at least 7 digits).');
      return;
    }
    setSavingWhatsapp(true);
    setErrorMessage(null);
    setStatusMessage(null);
    try {
      await onChangeVisibility({
        ...visibility,
        supportWhatsappNumber: digits,
      });
      setStatusMessage(
        digits
          ? `Saved Top-Up WhatsApp number (+${digits}) live for all users.`
          : 'Cleared Top-Up WhatsApp number. Users will see that WhatsApp Top-Up is unavailable.'
      );
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      if (msg.toLowerCase().includes('permission')) {
        setErrorMessage(
          'Firestore Rules blocked update. Publish the Firestore Rules in Firebase Console first.'
        );
      } else {
        setErrorMessage('Unable to save WhatsApp number right now. Check connection and try again.');
      }
    } finally {
      setSavingWhatsapp(false);
    }
  };

  const handleClearWhatsappNumber = async () => {
    setSavingWhatsapp(true);
    setErrorMessage(null);
    setStatusMessage(null);
    try {
      await onChangeVisibility({
        ...visibility,
        supportWhatsappNumber: '',
      });
      setWhatsappInput('');
      setStatusMessage('Removed Top-Up WhatsApp number. Users will see a notice instead of any third-party WhatsApp.');
    } catch {
      setErrorMessage('Unable to remove WhatsApp number right now. Check connection and try again.');
    } finally {
      setSavingWhatsapp(false);
    }
  };

  const handleSaveApkUpdate = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleanVersion = apkVersionInput.trim().slice(0, 32);
    const cleanUrl = sanitizeApkDownloadUrl(apkUrlInput);
    const cleanNotes = apkNotesInput.trim().slice(0, 220);

    if (!cleanVersion) {
      setErrorMessage('Enter the new APK version (for example: 1.1.0).');
      return;
    }
    if (!cleanUrl) {
      setErrorMessage('Enter a valid APK download link starting with https://');
      return;
    }

    setSavingApkUpdate(true);
    setErrorMessage(null);
    setStatusMessage(null);
    try {
      await onChangeVisibility({
        ...visibility,
        latestApkVersion: cleanVersion,
        latestApkUrl: cleanUrl,
        latestApkNotes: cleanNotes,
      });
      const installed = getInstalledNativeAppVersion();
      const labelVer = /^\d/.test(cleanVersion) ? `v${cleanVersion}` : cleanVersion;
      const isNumericVer = /^v?\d+(?:\.\d+)*$/i.test(cleanVersion);
      const isNotNewer =
        isNumericVer &&
        installed &&
        installed.versionName &&
        compareVersionStrings(cleanVersion, installed.versionName) <= 0;
      if (isNotNewer) {
        setStatusMessage(
          `Published ${labelVer}. Note: this device is on v${installed.versionName}, so the violet update dot only highlights for versions higher than v${installed.versionName}.`
        );
      } else {
        setStatusMessage(`Published APK update (${labelVer}) live for all users.`);
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      if (msg.toLowerCase().includes('permission')) {
        setErrorMessage(
          'Firestore Rules blocked update. Publish the Firestore Rules in Firebase Console first.'
        );
      } else {
        setErrorMessage('Unable to publish APK update right now. Check connection and try again.');
      }
    } finally {
      setSavingApkUpdate(false);
    }
  };

  const handleAutoFillLatestGitHubRelease = async () => {
    setFetchingGithubRelease(true);
    setErrorMessage(null);
    setStatusMessage(null);
    try {
      let release: {
        tag_name?: string;
        name?: string;
        body?: string;
        assets?: Array<{ name?: string; browser_download_url?: string }>;
      } | null = null;

      const latestRes = await fetch(GITHUB_LATEST_RELEASE_API_URL, {
        cache: 'no-store',
        headers: { Accept: 'application/vnd.github+json' },
      });

      if (latestRes.ok) {
        release = await latestRes.json();
      } else {
        const listRes = await fetch(GITHUB_RELEASES_LIST_API_URL, {
          cache: 'no-store',
          headers: { Accept: 'application/vnd.github+json' },
        });
        if (listRes.ok) {
          const list = await listRes.json();
          if (Array.isArray(list) && list.length > 0) {
            release = list[0];
          }
        }
      }

      if (!release) {
        setApkUrlInput(GITHUB_LATEST_APK_URL);
        setErrorMessage('No published GitHub Release found yet. Upload a release first or enter version manually.');
        return;
      }

      const rawTag = String(release.tag_name || release.name || '').trim();
      const cleanVersion = rawTag.replace(/^v(?=\d)/i, '').slice(0, 32);
      const assets = Array.isArray(release.assets) ? release.assets : [];
      const apkAsset =
        assets.find((a) => typeof a?.name === 'string' && /\.apk$/i.test(a.name)) ||
        assets.find(
          (a) =>
            typeof a?.browser_download_url === 'string' &&
            /\.apk(?:[?#]|$)/i.test(a.browser_download_url)
        );
      const zipAsset = assets.find((a) => typeof a?.name === 'string' && /\.zip$/i.test(a.name));
      const resolvedUrl = apkAsset
        ? sanitizeApkDownloadUrl(apkAsset.browser_download_url || '') || GITHUB_LATEST_APK_URL
        : '';
      const rawBody = String(release.body || '')
        .replace(/[#*_`>]+/g, ' ')
        .replace(/\s+/g, ' ')
        .trim();
      const cleanNotes = (rawBody || String(release.name || '').trim() || `Mexi ${rawTag || cleanVersion} release`).slice(0, 220);

      if (cleanVersion) {
        setApkVersionInput(cleanVersion);
      }
      setApkUrlInput(resolvedUrl || GITHUB_LATEST_APK_URL);
      setApkNotesInput(cleanNotes);

      const labelVer = cleanVersion
        ? /^\d/.test(cleanVersion)
          ? `v${cleanVersion}`
          : cleanVersion
        : 'latest release';
      const isNumericVer = /^v?\d+(?:\.\d+)*$/i.test(cleanVersion);
      const installed = getInstalledNativeAppVersion();
      const isNotNewer =
        isNumericVer &&
        installed &&
        installed.versionName &&
        compareVersionStrings(cleanVersion, installed.versionName) <= 0;
      const versionNote = !isNumericVer && cleanVersion
        ? ` Also, use a numeric tag like v1.1.10 instead of "${cleanVersion}" so phones can compare versions automatically.`
        : isNotNewer
          ? ` Also, ${labelVer} is not higher than this device's v${installed.versionName} — use a higher tag (e.g. next version).`
          : '';

      if (!apkAsset) {
        if (zipAsset?.name) {
          setErrorMessage(
            `Release ${labelVer} has "${zipAsset.name}" instead of an .apk file. Unzip it and upload app-debug.apk on GitHub Releases so the download link doesn't 404.${versionNote}`
          );
        } else {
          setErrorMessage(
            `Release ${labelVer} has no .apk file attached yet. Upload app-debug.apk on GitHub Releases so the download link works.${versionNote}`
          );
        }
        return;
      }

      if (isNotNewer) {
        setErrorMessage(
          `Auto-filled ${labelVer} (${apkAsset.name}), but this device already has v${installed.versionName}.${versionNote}`
        );
        return;
      }

      if (!isNumericVer && cleanVersion) {
        setErrorMessage(
          `Auto-filled ${labelVer} (${apkAsset.name}), but "${cleanVersion}" is not a numeric version.${versionNote}`
        );
        return;
      }

      setStatusMessage(`Auto-filled GitHub Release ${labelVer} (${apkAsset.name}). Tap Publish Update to push it live.`);
    } catch {
      setApkUrlInput(GITHUB_LATEST_APK_URL);
      setErrorMessage('Could not fetch GitHub Release right now. Check internet connection and try again.');
    } finally {
      setFetchingGithubRelease(false);
    }
  };

  const handleClearApkUpdate = async () => {
    setSavingApkUpdate(true);
    setErrorMessage(null);
    setStatusMessage(null);
    try {
      await onChangeVisibility({
        ...visibility,
        latestApkVersion: '',
        latestApkUrl: '',
        latestApkNotes: '',
      });
      setApkVersionInput('');
      setApkUrlInput('');
      setApkNotesInput('');
      setStatusMessage('Removed live APK update prompt for all users.');
    } catch {
      setErrorMessage('Unable to remove APK update right now. Check connection and try again.');
    } finally {
      setSavingApkUpdate(false);
    }
  };

  const handleDelete = async (app: SavedWebsite) => {
    setSubmitting(true);
    setErrorMessage(null);
    setStatusMessage(null);
    try {
      await deleteHubAppFromCloud(app.id);
      setStatusMessage(`Removed "${app.name}" from Apps Hub`);
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      if (msg.toLowerCase().includes('permission')) {
        setErrorMessage(
          'Firestore Rules blocked delete. Publish the Firestore Rules in Firebase Console first.'
        );
      } else {
        setErrorMessage('Unable to delete app. Check Firestore rules and connection.');
      }
    } finally {
      setSubmitting(false);
    }
  };

  const cloudPinnedIds = visibility.pinnedAppIds || [];

  const handleToggleCloudPin = async (app: SavedWebsite) => {
    const currentlyPinned = cloudPinnedIds.includes(app.id);
    const nextPinned = currentlyPinned
      ? cloudPinnedIds.filter((id) => id !== app.id)
      : [...cloudPinnedIds, app.id];

    setTogglingPinId(app.id);
    setErrorMessage(null);
    setStatusMessage(null);
    try {
      await onChangeVisibility({
        ...visibility,
        pinnedAppIds: nextPinned,
      });
      setStatusMessage(
        currentlyPinned
          ? `Unpinned "${app.name}" for all users`
          : `Pinned "${app.name}" to top of Apps Hub`
      );
    } catch {
      setErrorMessage(`Unable to update pin status for "${app.name}".`);
    } finally {
      setTogglingPinId(null);
    }
  };

  const mergedApps = React.useMemo(() => {
    const byId = new Map<string, SavedWebsite>();
    for (const app of cloudApps) {
      byId.set(app.id, app);
    }
    for (const app of allWebsites) {
      if (!byId.has(app.id)) {
        byId.set(app.id, app);
      }
    }
    return Array.from(byId.values());
  }, [allWebsites, cloudApps]);

  const paidAppsList = mergedApps.filter((a) => a.tier === 'paid');
  const accessGrantsList = Object.values(userAccessGrants).sort((a, b) => b.expiresAt - a.expiresAt);
  const normalizedUserSearch = userSearchQuery.trim().toLowerCase().replace(/^@+/, '');
  const filteredGrants = normalizedUserSearch
    ? accessGrantsList.filter((g) => g.username.includes(normalizedUserSearch))
    : accessGrantsList;

  const generateUniqueSixDigitPin = (excludePins: Set<string>) => {
    for (let i = 0; i < 30; i += 1) {
      const candidate = generateRandomSixDigitPin();
      if (!excludePins.has(candidate)) {
        return candidate;
      }
    }
    return generateRandomSixDigitPin();
  };

  const handleGrantUsernameAccess = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleanUser = normalizeAccessUsername(grantUsernameInput);
    if (!cleanUser) {
      setErrorMessage('Paste a valid user @username (e.g. @rahul123).');
      return;
    }

    const existingGrant = userAccessGrants[cleanUser];
    if (existingGrant) {
      setGrantUsernameInput('');
      setExpandedUsername(cleanUser);
      setAdminTab('users');
      setErrorMessage(null);
      setStatusMessage(`@${cleanUser} is already added — tap any app below to unlock & set a passcode.`);
      return;
    }

    setSavingAccessUser(cleanUser);
    setErrorMessage(null);
    setStatusMessage(null);
    try {
      await grantUserAccessInCloud({
        username: cleanUser,
        unit: 'days',
        value: 7,
        appIds: [],
      });
      setGrantUsernameInput('');
      setExpandedUsername(null);
      setStatusMessage(
        `Added @${cleanUser} (all apps locked). Open Users tab & tap @${cleanUser} to give access.`
      );
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      if (msg.toLowerCase().includes('permission')) {
        setErrorMessage(
          'Firestore Rules blocked update. Publish the Firestore Rules in Firebase Console first.'
        );
      } else {
        setErrorMessage(`Unable to add @${cleanUser}. Check connection.`);
      }
    } finally {
      setSavingAccessUser(null);
    }
  };

  const handleOpenInlineUnlock = (grant: UserAccessGrant, appId: string, existingEntry?: UserAppAccessEntry) => {
    const key = `${grant.username}__${appId}`;
    if (inlineUnlockKey === key) {
      setInlineUnlockKey(null);
      return;
    }
    setInlineUnlockKey(key);
    setInlineUnit(existingEntry?.durationUnit || grant.durationUnit || 'days');
    setInlineValue(String(existingEntry?.durationValue || grant.durationValue || 7));
    const hintKey = getOwnerUserPinHintKey(grant.username, appId);
    const existingHint =
      existingEntry && !isAppPinRevoked(existingEntry.pinHash)
        ? ownerUserPins[hintKey] ||
          (appId === 'all' ? ownerUserPins[grant.username] : '') ||
          ''
        : '';
    const usedPins = new Set(
      Object.entries(ownerUserPins)
        .filter(([k]) => k === grant.username || k.startsWith(`${grant.username}__`))
        .map(([, v]) => v)
    );
    setInlinePinInput(existingHint || generateUniqueSixDigitPin(usedPins));
    setErrorMessage(null);
  };

  const handleSaveInlineUnlock = async (grant: UserAccessGrant, appId: string) => {
    const cleanPin = inlinePinInput.trim();
    if (!/^\d{6}$/.test(cleanPin)) {
      setErrorMessage('Enter a 6-digit passcode (0-9) or tap New to generate one.');
      return;
    }
    const parsedVal = inlineUnit === 'lifetime' ? 1 : Number.parseInt(inlineValue, 10);
    if (inlineUnit !== 'lifetime' && (!Number.isFinite(parsedVal) || parsedVal <= 0)) {
      setErrorMessage(`Enter valid ${inlineUnit} (at least 1).`);
      return;
    }

    const nextPinHash = hashPaidPasscode(cleanPin);
    const existingEntry = grant.appGrants?.[appId];
    const oldPinHash = existingEntry?.pinHash;

    setSavingAccessUser(grant.username);
    setErrorMessage(null);
    setStatusMessage(null);
    try {
      if (oldPinHash && oldPinHash !== nextPinHash) {
        const sharedElsewhere = Object.values(grant.appGrants || {}).some(
          (e) => e.appId !== appId && e.pinHash === oldPinHash
        );
        if (!sharedElsewhere) {
          await resetUserDeviceLockInCloud(grant.username, oldPinHash);
        }
      }
      await grantUserAccessInCloud({
        username: grant.username,
        unit: inlineUnit,
        value: parsedVal,
        appIds: [appId],
        pinHash: nextPinHash,
      });
      setOwnerUserPins(saveOwnerUserPinHint(grant.username, cleanPin, appId));
      setInlineUnlockKey(null);
      triggerRowFlash([`${grant.username}__${appId}`], 'unlock');
      const appTitle =
        appId === 'all'
          ? 'All Paid Apps'
          : mergedApps.find((a) => a.id === appId)?.name || appId;
      setStatusMessage(`Unlocked "${appTitle}" for @${grant.username} • PIN: ${cleanPin}`);
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      if (msg.toLowerCase().includes('permission')) {
        setErrorMessage(
          'Firestore Rules blocked update. Publish the Firestore Rules in Firebase Console first.'
        );
      } else {
        setErrorMessage(`Unable to unlock app for @${grant.username}.`);
      }
    } finally {
      setSavingAccessUser(null);
    }
  };

  const handleExtendUserAccess = async (grant: UserAccessGrant, entry: UserAppAccessEntry) => {
    if (isLifetimeGrant(entry)) return;
    const now = Date.now();
    const baseTime = Math.max(now, entry.expiresAt);
    const addUnit: AccessDurationUnit =
      entry.durationUnit === 'minutes'
        ? 'minutes'
        : entry.durationUnit === 'months'
          ? 'months'
          : 'days';
    const addVal = addUnit === 'minutes' ? 30 : addUnit === 'months' ? 1 : 7;

    setSavingAccessUser(grant.username);
    setErrorMessage(null);
    setStatusMessage(null);
    try {
      await grantUserAccessInCloud({
        username: grant.username,
        unit: addUnit,
        value: addVal,
        appIds: [entry.appId],
        pinHash: entry.pinHash || grant.pinHash,
        baseTime,
        docId: entry.appId === 'all' ? undefined : entry.docId,
      });
      const appName =
        entry.appId === 'all'
          ? 'All Paid'
          : mergedApps.find((a) => a.id === entry.appId)?.name || entry.appId;
      setStatusMessage(`Extended @${grant.username} (${appName}) by +${addVal} ${addUnit}`);
    } catch {
      setErrorMessage(`Unable to extend access for @${grant.username}.`);
    } finally {
      setSavingAccessUser(null);
    }
  };

  const handleResetUserDevice = async (grant: UserAccessGrant, targetPinHash?: string) => {
    const hash = targetPinHash || grant.pinHash;
    if (!hash) return;
    setSavingAccessUser(grant.username);
    setErrorMessage(null);
    setStatusMessage(null);
    try {
      await resetUserDeviceLockInCloud(grant.username, hash);
      setStatusMessage(`Device lock reset for @${grant.username}. Next login binds 1 new device.`);
    } catch {
      setErrorMessage(`Unable to reset device lock for @${grant.username}.`);
    } finally {
      setSavingAccessUser(null);
    }
  };

  const handleDeleteUserPasscode = async (
    grant: UserAccessGrant,
    appId?: string,
    targetPinHash?: string
  ) => {
    const hash = targetPinHash || grant.pinHash;
    setSavingAccessUser(grant.username);
    setErrorMessage(null);
    setStatusMessage(null);
    try {
      if (hash) {
        const usedElsewhere = Object.values(grant.appGrants || {}).some(
          (e) => e.appId !== appId && e.pinHash === hash
        );
        if (!usedElsewhere) {
          await resetUserDeviceLockInCloud(grant.username, hash);
        }
      }
      await updateUserAccessPinInCloud(grant, `revoked_${Date.now()}`, appId);
      setOwnerUserPins(saveOwnerUserPinHint(grant.username, '', appId || 'all'));
      triggerRowFlash([`${grant.username}__${appId || 'all'}`], 'lock');
      const appLabel =
        appId && appId !== 'all'
          ? ` (${mergedApps.find((a) => a.id === appId)?.name || appId})`
          : '';
      setStatusMessage(`Deleted passcode for @${grant.username}${appLabel}. App locked.`);
    } catch {
      setErrorMessage(`Unable to delete passcode for @${grant.username}.`);
    } finally {
      setSavingAccessUser(null);
    }
  };

  const handleRevokeUserAccess = async (grant: UserAccessGrant, appId?: string) => {
    setSavingAccessUser(grant.username);
    setErrorMessage(null);
    setStatusMessage(null);
    try {
      if (appId) {
        const entry = grant.appGrants?.[appId];
        const targetHash =
          entry?.pinHash ||
          (appId === 'all' ? grant.pinHash : grant.appPinHashes?.[appId] || grant.pinHash);
        if (targetHash) {
          const usedElsewhere = Object.values(grant.appGrants || {}).some(
            (e) => e.appId !== appId && e.pinHash === targetHash
          );
          if (!usedElsewhere) {
            await resetUserDeviceLockInCloud(grant.username, targetHash);
          }
        }
        const otherUnlockedApps = grant.appIds.filter((id) => id && id !== 'none' && id !== appId);
        await revokeUserAccessFromCloud(grant.username, grant, appId);
        if (otherUnlockedApps.length === 0) {
          await grantUserAccessInCloud({
            username: grant.username,
            unit: grant.durationUnit || 'days',
            value: grant.durationValue || 7,
            appIds: [],
          });
        }
        setOwnerUserPins(saveOwnerUserPinHint(grant.username, '', appId));
        triggerRowFlash([`${grant.username}__${appId}`], 'lock');
        const appLabel =
          appId === 'all'
            ? 'All Paid Apps'
            : mergedApps.find((a) => a.id === appId)?.name || appId;
        setStatusMessage(`Locked "${appLabel}" for @${grant.username}`);
      } else {
        const hashes = new Set<string>();
        if (grant.pinHash) hashes.add(grant.pinHash);
        if (grant.appPinHashes) {
          for (const h of Object.values(grant.appPinHashes)) {
            if (h) hashes.add(h);
          }
        }
        if (grant.appGrants) {
          for (const e of Object.values(grant.appGrants)) {
            if (e.pinHash) hashes.add(e.pinHash);
          }
        }
        await Promise.all(
          Array.from(hashes).map((h) => resetUserDeviceLockInCloud(grant.username, h))
        );
        await revokeUserAccessFromCloud(grant.username, grant);
        setOwnerUserPins(saveOwnerUserPinHint(grant.username, ''));
        if (expandedUsername === grant.username) {
          setExpandedUsername(null);
        }
        setStatusMessage(`Removed user @${grant.username}`);
      }
    } catch {
      setErrorMessage(`Unable to remove access for @${grant.username}.`);
    } finally {
      setSavingAccessUser(null);
    }
  };

  const freeCount = cloudApps.filter((a) => a.tier === 'free').length;
  const paidCount = cloudApps.filter((a) => a.tier === 'paid').length;

  const visibilityControls: Array<{
    key: 'hideFreeApps' | 'hidePaidApps';
    title: string;
    subtitle: string;
    badge: string;
    badgeClass: string;
    active: boolean;
  }> = [
    {
      key: 'hideFreeApps',
      title: 'Hide Free Apps',
      subtitle: `Hide Free Apps (${freeCount} apps)`,
      badge: 'FREE',
      badgeClass: 'bg-emerald-600/20 text-emerald-400',
      active: visibility.hideFreeApps,
    },
    {
      key: 'hidePaidApps',
      title: 'Hide Paid Apps',
      subtitle: `Hide Paid Apps (${paidCount} apps)`,
      badge: 'PAID',
      badgeClass: 'bg-violet-600/20 text-violet-300',
      active: visibility.hidePaidApps,
    },
  ];

  return (
    <div
      className="fixed inset-0 z-50 bg-black/70 backdrop-blur-xs flex items-end sm:items-center justify-center sm:p-4"
      style={{ paddingTop: 'env(safe-area-inset-top)', paddingBottom: 'env(safe-area-inset-bottom)' }}
    >
      <div className="w-full max-w-md max-h-[92%] rounded-t-3xl sm:rounded-3xl bg-white dark:bg-[#14171F] border border-slate-200 dark:border-[#282E3D] flex flex-col overflow-hidden shadow-2xl">
        <div className="px-5 py-4 border-b border-slate-200 dark:border-[#282E3D] flex items-center justify-between gap-3 shrink-0">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-9 h-9 rounded-xl bg-amber-500/15 text-amber-400 flex items-center justify-center shrink-0">
              <ShieldCheck className="w-5 h-5" />
            </div>
            <div className="min-w-0">
              <h3 className="text-base font-bold text-slate-900 dark:text-slate-100 leading-tight">
                Admin Panel
              </h3>
              <p className="text-[11px] text-emerald-500 font-medium truncate">
                Owner: {ownerEmail}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="min-w-[38px] min-h-[38px] rounded-xl flex items-center justify-center text-slate-500 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
            aria-label="Close Admin Panel"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Dedicated Admin Sections Switcher */}
        <div className="px-5 pt-3 pb-2 border-b border-slate-200 dark:border-[#282E3D] shrink-0">
          <div className="flex items-center gap-1 p-1 rounded-xl bg-slate-100 dark:bg-[#0A0C10] overflow-x-auto">
            {(
              [
                { id: 'add_user', label: 'Add Username' },
                { id: 'users', label: `Users (${accessGrantsList.length})` },
                { id: 'apps', label: `Apps (${cloudApps.length})` },
                { id: 'visibility', label: 'Visibility' },
                { id: 'whatsapp', label: 'WhatsApp' },
                { id: 'update', label: 'App Update' },
              ] as Array<{ id: AdminTab; label: string }>
            ).map((tab) => (
              <button
                key={tab.id}
                type="button"
                onClick={() => {
                  setAdminTab(tab.id);
                  setErrorMessage(null);
                }}
                className={`flex-1 min-w-fit min-h-[36px] px-2 rounded-lg text-[11px] sm:text-xs font-semibold transition-colors whitespace-nowrap cursor-pointer ${
                  adminTab === tab.id
                    ? 'bg-white dark:bg-[#1B202B] text-slate-900 dark:text-white shadow-xs'
                    : 'text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>
        </div>

        <div className="flex-1 overflow-y-auto p-5 space-y-5">
          {errorMessage && (
            <div className="rounded-xl bg-red-500/10 border border-red-500/30 px-3 py-2 space-y-2 text-xs text-red-400">
              <div>{errorMessage}</div>
              {errorMessage.toLowerCase().includes('firestore') && (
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

          {/* Add Username Section */}
          {adminTab === 'add_user' && (
            <div className="space-y-4">
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400 inline-flex items-center gap-1.5">
                  <UserPlus className="w-3.5 h-3.5 text-emerald-400" />
                  Add Username
                </span>
                <span className="text-[10.5px] font-medium text-amber-400 shrink-0">
                  Apps start Locked
                </span>
              </div>

              <form
                onSubmit={handleGrantUsernameAccess}
                className="rounded-2xl bg-slate-50 dark:bg-[#0A0C10] border border-emerald-500/35 p-4 space-y-3"
              >
                <div className="space-y-1.5">
                  <label className="text-[11px] font-semibold text-slate-700 dark:text-slate-200 block">
                    User @username
                  </label>
                  <div className="relative">
                    <UserCheck className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                    <input
                      type="text"
                      value={grantUsernameInput}
                      onChange={(e) => setGrantUsernameInput(e.target.value)}
                      placeholder="Paste @username (e.g. @rahul123)"
                      className="w-full min-h-[42px] pl-9 pr-3 rounded-xl bg-white dark:bg-[#14171F] border border-slate-200 dark:border-[#282E3D] text-xs text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-emerald-500"
                    />
                  </div>
                </div>

                <button
                  type="submit"
                  disabled={Boolean(savingAccessUser)}
                  className="w-full min-h-[42px] rounded-xl bg-emerald-600 hover:bg-emerald-500 disabled:opacity-50 text-white text-xs font-semibold inline-flex items-center justify-center gap-1.5 cursor-pointer transition-colors"
                >
                  <UserPlus className="w-4 h-4" />
                  {savingAccessUser ? 'Adding User...' : 'Add Username'}
                </button>
              </form>

              <div className="rounded-2xl bg-slate-50 dark:bg-[#0A0C10] border border-slate-200 dark:border-[#282E3D] p-3.5 space-y-2.5">
                <div className="text-[11px] font-medium text-slate-600 dark:text-slate-300 leading-relaxed">
                  Add any user&apos;s <span className="font-semibold text-emerald-400">@username</span> here, then open{' '}
                  <span className="font-semibold text-slate-900 dark:text-white">Users ({accessGrantsList.length})</span>{' '}
                  and tap that username to unlock apps &amp; create 6-digit passcodes.
                </div>
                {accessGrantsList.length > 0 && (
                  <button
                    type="button"
                    onClick={() => {
                      setAdminTab('users');
                      setErrorMessage(null);
                    }}
                    className="w-full min-h-[38px] rounded-xl bg-white dark:bg-[#14171F] border border-slate-200 dark:border-[#282E3D] hover:border-emerald-500/40 text-xs font-semibold text-emerald-400 inline-flex items-center justify-center gap-1.5 cursor-pointer transition-colors"
                  >
                    <Users className="w-3.5 h-3.5" />
                    Go to Users ({accessGrantsList.length})
                  </button>
                )}
              </div>
            </div>
          )}

          {/* Dedicated Per-User Access Section */}
          {adminTab === 'users' && (
            <div className="space-y-4">
              <div className="space-y-2.5">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400 inline-flex items-center gap-1.5">
                    <Users className="w-3.5 h-3.5 text-emerald-400" />
                    Users ({accessGrantsList.length})
                  </span>
                  <span className="text-[10.5px] font-medium text-emerald-400 shrink-0">
                    1 Device · Multi-App
                  </span>
                </div>

                {accessGrantsList.length > 2 && (
                  <div className="relative">
                    <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                    <input
                      type="text"
                      value={userSearchQuery}
                      onChange={(e) => setUserSearchQuery(e.target.value)}
                      placeholder="Filter by @username..."
                      className="w-full min-h-[38px] pl-8 pr-3 rounded-xl bg-slate-50 dark:bg-[#0A0C10] border border-slate-200 dark:border-[#282E3D] text-xs text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-emerald-500"
                    />
                  </div>
                )}

                {filteredGrants.length === 0 ? (
                  <div className="rounded-2xl bg-slate-50 dark:bg-[#0A0C10] border border-slate-200 dark:border-[#282E3D] p-4 text-xs text-slate-500 dark:text-slate-400 text-center">
                    {accessGrantsList.length === 0
                      ? 'No users added yet. Open Add Username tab on the left to add a @username — then tap the user here to unlock apps & set passcodes.'
                      : 'No matching username found.'}
                  </div>
                ) : (
                  <div className="space-y-2.5">
                    {filteredGrants.map((grant) => {
                      const isExpanded = expandedUsername === grant.username;
                      const existingEntriesMap = grant.appGrants || {};
                      const allPaidEntry = existingEntriesMap['all'];

                      const orderedAppIds = Array.from(
                        new Set([
                          'all',
                          ...paidAppsList.map((a) => a.id),
                          ...grant.appIds.filter((id) => id && id !== 'none' && id !== 'all'),
                        ])
                      );

                      const unlockedCount = paidAppsList.filter((app) => {
                        const specific = existingEntriesMap[app.id];
                        const entry = specific || allPaidEntry;
                        if (!entry) return false;
                        const pHash = entry.pinHash || grant.appPinHashes?.[app.id] || grant.pinHash;
                        const activeTime = isLifetimeGrant(entry) || entry.expiresAt > nowMs;
                        return activeTime && Boolean(pHash) && !isAppPinRevoked(pHash);
                      }).length;

                      const hasAllPaidUnlocked = Boolean(
                        allPaidEntry &&
                          (isLifetimeGrant(allPaidEntry) || allPaidEntry.expiresAt > nowMs) &&
                          allPaidEntry.pinHash &&
                          !isAppPinRevoked(allPaidEntry.pinHash)
                      );

                      const scopeSummary = hasAllPaidUnlocked
                        ? 'All Paid Unlocked (Current + Future)'
                        : unlockedCount === 0
                          ? `All Apps Locked (${paidAppsList.length}) · Tap to unlock`
                          : `${unlockedCount} / ${Math.max(paidAppsList.length, unlockedCount)} Unlocked · Separate PINs`;

                      return (
                        <div
                          key={grant.username}
                          className={`rounded-2xl border transition-colors overflow-hidden ${
                            isExpanded
                              ? 'bg-slate-50 dark:bg-[#0A0C10] border-emerald-500/40'
                              : 'bg-slate-50 dark:bg-[#0A0C10] border-slate-200 dark:border-[#282E3D]'
                          }`}
                        >
                          <button
                            type="button"
                            onClick={() => {
                              setExpandedUsername((prev) =>
                                prev === grant.username ? null : grant.username
                              );
                              setInlineUnlockKey(null);
                            }}
                            aria-expanded={isExpanded}
                            className="w-full p-3.5 flex items-center justify-between gap-2 text-left hover:bg-slate-100/70 dark:hover:bg-[#121620] transition-colors cursor-pointer"
                          >
                            <div className="flex items-center gap-2.5 min-w-0">
                              <div
                                className={`w-9 h-9 rounded-full flex items-center justify-center text-xs font-bold shrink-0 ${
                                  unlockedCount > 0 || hasAllPaidUnlocked
                                    ? 'bg-emerald-500/15 text-emerald-400'
                                    : 'bg-amber-500/15 text-amber-400'
                                }`}
                              >
                                {grant.username.charAt(0).toUpperCase()}
                              </div>
                              <div className="min-w-0">
                                <div className="text-xs font-bold text-slate-900 dark:text-slate-100 truncate">
                                  @{grant.username}
                                </div>
                                <div
                                  className={`text-[11px] truncate ${
                                    unlockedCount === 0 && !hasAllPaidUnlocked
                                      ? 'text-amber-400 font-medium'
                                      : 'text-slate-500 dark:text-slate-400'
                                  }`}
                                >
                                  {scopeSummary}
                                </div>
                              </div>
                            </div>

                            <div className="flex items-center gap-2 shrink-0">
                              <span
                                className={`px-2 py-0.5 rounded-full text-[10px] font-semibold ${
                                  unlockedCount > 0 || hasAllPaidUnlocked
                                    ? 'bg-emerald-500/15 text-emerald-400'
                                    : 'bg-amber-500/15 text-amber-400'
                                }`}
                              >
                                {hasAllPaidUnlocked
                                  ? 'All Paid'
                                  : unlockedCount > 0
                                    ? `${unlockedCount} Open`
                                    : 'Locked'}
                              </span>
                              <ChevronDown
                                className={`w-4 h-4 text-slate-400 transition-transform duration-200 ${
                                  isExpanded ? 'rotate-180 text-emerald-400' : ''
                                }`}
                              />
                            </div>
                          </button>

                          {isExpanded && (
                            <div className="px-3.5 pb-3.5 pt-2 border-t border-slate-200 dark:border-[#282E3D] space-y-2.5 animate-mexi-sheet">
                              <div className="flex items-center justify-between gap-2">
                                <span className="text-[10.5px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                                  Paid Apps ({paidAppsList.length}) · Current & Future
                                </span>
                                <button
                                  type="button"
                                  disabled={savingAccessUser === grant.username}
                                  onClick={() => handleRevokeUserAccess(grant)}
                                  className="px-2 py-1 rounded-lg bg-red-500/10 hover:bg-red-500/20 text-[10px] font-semibold text-red-400 inline-flex items-center gap-1 cursor-pointer shrink-0"
                                  title={`Delete user @${grant.username}`}
                                >
                                  <Trash2 className="w-3 h-3" />
                                  Remove User
                                </button>
                              </div>

                              <div className="space-y-2">
                                {orderedAppIds.map((appId) => {
                                  const isAllRow = appId === 'all';
                                  const appItem = isAllRow
                                    ? null
                                    : mergedApps.find((a) => a.id === appId);
                                  const appTitle = isAllRow
                                    ? 'All Paid Apps (Current + Future)'
                                    : appItem?.name || appId;

                                  const entry = existingEntriesMap[appId];
                                  const entryPinHash = entry
                                    ? entry.pinHash ||
                                      (isAllRow
                                        ? grant.pinHash
                                        : grant.appPinHashes?.[appId] || grant.pinHash)
                                    : undefined;
                                  const entryPinRevoked = isAppPinRevoked(entryPinHash);
                                  const entryStatus = entry
                                    ? formatRemainingAccessLabel(
                                        {
                                          ...grant,
                                          expiresAt: entry.expiresAt,
                                          durationUnit: entry.durationUnit,
                                          durationValue: entry.durationValue,
                                        },
                                        nowMs
                                      )
                                    : null;
                                  const isUnlocked = Boolean(
                                    entry &&
                                      entryStatus?.active &&
                                      entryPinHash &&
                                      !entryPinRevoked
                                  );

                                  const unlockedViaAll =
                                    !isAllRow && !isUnlocked && hasAllPaidUnlocked;

                                  const hintKey = getOwnerUserPinHintKey(grant.username, appId);
                                  const fallbackHint =
                                    isAllRow || grant.appIds.length === 1
                                      ? ownerUserPins[grant.username]
                                      : undefined;
                                  const entryPinHint =
                                    entry && !entryPinRevoked
                                      ? ownerUserPins[hintKey] || fallbackHint || ''
                                      : '';
                                  const copyKey = `${grant.username}__${appId}`;
                                  const isInlineOpen = inlineUnlockKey === copyKey;
                                  const isJustUnlocked = Boolean(recentlyUnlockedKeys[copyKey]);
                                  const isJustLocked = Boolean(recentlyLockedKeys[copyKey]);
                                  const lockId =
                                    entryPinHash && !entryPinRevoked
                                      ? getDeviceLockDocId(grant.username, entryPinHash)
                                      : '';
                                  const deviceClaim = lockId ? deviceLocks[lockId] : undefined;
                                  const entryLifetime = entry ? isLifetimeGrant(entry) : false;
                                  const entryExtendLabel = entry
                                    ? entry.durationUnit === 'minutes'
                                      ? '+30m'
                                      : entry.durationUnit === 'months'
                                        ? '+1mo'
                                        : '+7d'
                                    : '+7d';

                                  return (
                                    <div
                                      key={appId}
                                      className={`rounded-xl border px-2.5 py-2 space-y-2 transition-colors ${
                                        isJustUnlocked
                                          ? 'bg-emerald-500/5 border-emerald-400 animate-mexi-card-unlock'
                                          : isJustLocked
                                            ? 'bg-amber-500/5 border-amber-400/60'
                                            : isUnlocked
                                              ? 'bg-white dark:bg-[#14171F] border-emerald-500/35'
                                              : 'bg-white dark:bg-[#14171F] border-slate-200 dark:border-[#282E3D]'
                                      }`}
                                    >
                                      <div className="flex items-center justify-between gap-2">
                                        <div className="flex items-center gap-2.5 min-w-0">
                                          <div className="relative w-9 h-9 rounded-xl bg-white dark:bg-[#14171F] border border-slate-200 dark:border-[#282E3D] flex items-center justify-center shrink-0">
                                            {isJustUnlocked && (
                                              <span className="absolute inset-0 rounded-xl border-2 border-emerald-400 animate-mexi-ring pointer-events-none" />
                                            )}
                                            {isJustLocked && (
                                              <span className="absolute inset-0 rounded-xl border-2 border-amber-400 animate-mexi-ring pointer-events-none" />
                                            )}
                                            <div
                                              className="w-full h-full rounded-xl flex items-center justify-center text-xs font-bold"
                                              style={{
                                                backgroundColor: isAllRow
                                                  ? '#10B98122'
                                                  : `${appItem?.accentColor || '#7C3AED'}22`,
                                                color: isAllRow
                                                  ? '#10B981'
                                                  : appItem?.accentColor || '#A78BFA',
                                              }}
                                            >
                                              {isAllRow ? (
                                                <ShieldCheck className="w-4 h-4" />
                                              ) : (
                                                appTitle.charAt(0).toUpperCase()
                                              )}
                                            </div>
                                            <span
                                              key={
                                                isJustUnlocked
                                                  ? 'u-anim'
                                                  : isJustLocked
                                                    ? 'l-anim'
                                                    : isUnlocked || unlockedViaAll
                                                      ? 'open'
                                                      : 'locked'
                                              }
                                              className={`absolute -bottom-1 -right-1 w-4 h-4 rounded-full border border-white dark:border-[#0A0C10] flex items-center justify-center shadow-xs ${
                                                isUnlocked || unlockedViaAll
                                                  ? 'bg-emerald-500 text-white animate-mexi-unlock'
                                                  : 'bg-[#1B202B] text-amber-300 animate-mexi-lock'
                                              }`}
                                            >
                                              {isUnlocked || unlockedViaAll ? (
                                                <LockOpen className="w-2.5 h-2.5" />
                                              ) : (
                                                <Lock className="w-2.5 h-2.5" />
                                              )}
                                            </span>
                                          </div>
                                          <div className="min-w-0">
                                            <div className="text-[11.5px] font-semibold text-slate-900 dark:text-slate-100 truncate">
                                              {appTitle}
                                            </div>
                                            {isAllRow && (
                                              <div className="text-[10px] text-slate-500 dark:text-slate-400 truncate">
                                                Optional 1 master PIN for all Paid apps
                                              </div>
                                            )}
                                          </div>
                                        </div>

                                        {isUnlocked && entryStatus ? (
                                          <span
                                            className={`px-2 py-0.5 rounded-full text-[10px] font-semibold tabular-nums shrink-0 ${
                                              isJustUnlocked
                                                ? 'bg-emerald-500 text-black animate-mexi-unlock'
                                                : 'bg-emerald-500/15 text-emerald-400'
                                            }`}
                                          >
                                            {isJustUnlocked ? 'Unlocked!' : entryStatus.shortText}
                                          </span>
                                        ) : unlockedViaAll ? (
                                          <div className="flex items-center gap-1.5 shrink-0">
                                            <span className="px-2 py-0.5 rounded-full text-[10px] font-semibold bg-emerald-500/10 text-emerald-400">
                                              Via All Paid
                                            </span>
                                            <button
                                              type="button"
                                              onClick={() => handleOpenInlineUnlock(grant, appId)}
                                              className="px-2 py-1 rounded-lg bg-violet-600/20 hover:bg-violet-600/30 text-[10px] font-semibold text-violet-300 cursor-pointer"
                                            >
                                              {isInlineOpen ? 'Close' : 'Own PIN'}
                                            </button>
                                          </div>
                                        ) : (
                                          <button
                                            type="button"
                                            onClick={() => handleOpenInlineUnlock(grant, appId, entry)}
                                            className={`px-2.5 py-1 rounded-lg text-[10.5px] font-semibold inline-flex items-center gap-1 cursor-pointer shrink-0 ${
                                              isInlineOpen
                                                ? 'bg-slate-700 text-slate-200'
                                                : 'bg-emerald-600 hover:bg-emerald-500 text-white'
                                            }`}
                                          >
                                            {isInlineOpen ? (
                                              'Cancel'
                                            ) : entryPinRevoked ? (
                                              <>
                                                <KeyRound className="w-3 h-3" />
                                                Make PIN
                                              </>
                                            ) : entry && !entryStatus?.active ? (
                                              <>
                                                <LockOpen className="w-3 h-3" />
                                                Re-Unlock
                                              </>
                                            ) : (
                                              <>
                                                <LockOpen className="w-3 h-3" />
                                                Unlock
                                              </>
                                            )}
                                          </button>
                                        )}
                                      </div>

                                      {isInlineOpen && (
                                        <div className="rounded-xl bg-slate-50 dark:bg-[#0A0C10] border border-violet-500/35 p-2.5 space-y-2.5 animate-mexi-sheet">
                                          <div className="flex items-center justify-between gap-2">
                                            <span className="text-[10.5px] font-semibold text-violet-300">
                                              Unlock & Create 6-Digit Passcode
                                            </span>
                                            {inlineUnit !== 'lifetime' && (
                                              <input
                                                type="number"
                                                min={1}
                                                max={
                                                  inlineUnit === 'minutes'
                                                    ? 525600
                                                    : inlineUnit === 'months'
                                                      ? 120
                                                      : 3650
                                                }
                                                value={inlineValue}
                                                onChange={(e) => setInlineValue(e.target.value)}
                                                aria-label="Unlock duration value"
                                                className="w-16 min-h-[28px] px-2 rounded-lg bg-white dark:bg-[#14171F] border border-slate-200 dark:border-[#282E3D] text-xs font-semibold text-slate-900 dark:text-slate-100 text-center tabular-nums"
                                              />
                                            )}
                                          </div>

                                          <div className="grid grid-cols-4 gap-1 p-0.5 rounded-lg bg-white dark:bg-[#14171F] border border-slate-200 dark:border-[#282E3D]">
                                            {(
                                              [
                                                { id: 'minutes', label: 'Min' },
                                                { id: 'days', label: 'Days' },
                                                { id: 'months', label: 'Mo' },
                                                { id: 'lifetime', label: 'Life' },
                                              ] as Array<{ id: AccessDurationUnit; label: string }>
                                            ).map((u) => (
                                              <button
                                                key={u.id}
                                                type="button"
                                                onClick={() => {
                                                  setInlineUnit(u.id);
                                                  if (u.id === 'minutes') setInlineValue('30');
                                                  else if (u.id === 'days') setInlineValue('7');
                                                  else if (u.id === 'months') setInlineValue('1');
                                                }}
                                                className={`min-h-[28px] rounded-md text-[10.5px] font-semibold cursor-pointer ${
                                                  inlineUnit === u.id
                                                    ? 'bg-emerald-500 text-black'
                                                    : 'text-slate-500 dark:text-slate-300'
                                                }`}
                                              >
                                                {u.label}
                                              </button>
                                            ))}
                                          </div>

                                          <div className="flex items-center gap-1.5">
                                            <div className="relative flex-1">
                                              <KeyRound className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                                              <input
                                                type="text"
                                                inputMode="numeric"
                                                value={inlinePinInput}
                                                onChange={(e) =>
                                                  setInlinePinInput(
                                                    e.target.value.replace(/\D/g, '').slice(0, 6)
                                                  )
                                                }
                                                placeholder="6-digit PIN"
                                                maxLength={6}
                                                className="w-full min-h-[34px] pl-8 pr-2 rounded-lg bg-white dark:bg-[#14171F] border border-slate-200 dark:border-[#282E3D] text-xs font-semibold tracking-widest text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-violet-600"
                                              />
                                            </div>
                                            <button
                                              type="button"
                                              onClick={() => {
                                                const used = new Set(
                                                  Object.entries(ownerUserPins)
                                                    .filter(
                                                      ([k]) =>
                                                        k === grant.username ||
                                                        k.startsWith(`${grant.username}__`)
                                                    )
                                                    .map(([, v]) => v)
                                                );
                                                setInlinePinInput(generateUniqueSixDigitPin(used));
                                              }}
                                              className="min-h-[34px] px-2.5 rounded-lg bg-white dark:bg-[#14171F] border border-slate-200 dark:border-[#282E3D] text-[11px] font-medium text-slate-600 dark:text-slate-300 hover:text-violet-400 inline-flex items-center gap-1 cursor-pointer"
                                            >
                                              <RefreshCw className="w-3 h-3" />
                                              New
                                            </button>
                                          </div>

                                          <button
                                            type="button"
                                            disabled={savingAccessUser === grant.username}
                                            onClick={() => handleSaveInlineUnlock(grant, appId)}
                                            className="w-full min-h-[34px] rounded-lg bg-emerald-600 hover:bg-emerald-500 disabled:opacity-50 text-white text-[11px] font-semibold cursor-pointer"
                                          >
                                            {savingAccessUser === grant.username
                                              ? 'Saving...'
                                              : isUnlocked
                                                ? 'Save New Passcode'
                                                : 'Unlock & Create Passcode'}
                                          </button>
                                        </div>
                                      )}

                                      {isUnlocked && entry && (
                                        <>
                                          <div className="flex items-center justify-between gap-2">
                                            <div className="flex items-center gap-1.5 min-w-0">
                                              <KeyRound className="w-3.5 h-3.5 shrink-0 text-violet-400" />
                                              <span className="text-[11px] font-medium truncate text-slate-700 dark:text-slate-200">
                                                {entryPinHint ? `PIN: ${entryPinHint}` : 'Unique PIN active'}
                                              </span>
                                            </div>

                                            <div className="flex items-center gap-1 shrink-0">
                                              {entryPinHint && (
                                                <button
                                                  type="button"
                                                  onClick={() => {
                                                    navigator.clipboard?.writeText(entryPinHint);
                                                    setCopiedUserPin(copyKey);
                                                    window.setTimeout(() => setCopiedUserPin(null), 1500);
                                                  }}
                                                  className="px-2 py-1 rounded-lg bg-violet-500/15 hover:bg-violet-500/25 text-[10px] font-semibold text-violet-300 inline-flex items-center gap-1 cursor-pointer"
                                                >
                                                  {copiedUserPin === copyKey ? (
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
                                              )}
                                              <button
                                                type="button"
                                                onClick={() => handleOpenInlineUnlock(grant, appId, entry)}
                                                className="px-2 py-1 rounded-lg bg-slate-100 dark:bg-[#0A0C10] border border-slate-200 dark:border-[#282E3D] text-[10px] font-semibold text-slate-600 dark:text-slate-300 hover:text-white cursor-pointer"
                                              >
                                                {isInlineOpen ? 'Close' : 'New PIN'}
                                              </button>
                                              <button
                                                type="button"
                                                disabled={savingAccessUser === grant.username}
                                                onClick={() =>
                                                  handleDeleteUserPasscode(grant, appId, entryPinHash)
                                                }
                                                title={`Delete passcode for ${appTitle}`}
                                                className="px-2 py-1 rounded-lg bg-red-500/15 hover:bg-red-500/25 disabled:opacity-50 text-[10px] font-semibold text-red-400 inline-flex items-center gap-1 cursor-pointer"
                                              >
                                                <Trash2 className="w-3 h-3" />
                                                Del PIN
                                              </button>
                                            </div>
                                          </div>

                                          <div className="flex items-center justify-between gap-2 pt-1.5 border-t border-slate-200/70 dark:border-[#1E2433]">
                                            <div className="flex items-center gap-1.5 min-w-0">
                                              <Smartphone
                                                className={`w-3.5 h-3.5 shrink-0 ${
                                                  deviceClaim ? 'text-sky-400' : 'text-slate-400'
                                                }`}
                                              />
                                              <span
                                                className={`text-[10.5px] font-medium truncate ${
                                                  deviceClaim ? 'text-sky-400' : 'text-slate-400'
                                                }`}
                                              >
                                                {deviceClaim
                                                  ? 'Locked to 1 Device'
                                                  : 'Waiting for 1st device'}
                                              </span>
                                            </div>
                                            {deviceClaim && (
                                              <button
                                                type="button"
                                                disabled={savingAccessUser === grant.username}
                                                onClick={() =>
                                                  handleResetUserDevice(grant, entryPinHash)
                                                }
                                                className="px-2 py-0.5 rounded-lg bg-sky-500/15 hover:bg-sky-500/25 disabled:opacity-50 text-[10px] font-semibold text-sky-300 cursor-pointer shrink-0"
                                              >
                                                Reset Device
                                              </button>
                                            )}
                                          </div>

                                          <div className="flex items-center justify-between gap-2 pt-1.5 border-t border-slate-200/70 dark:border-[#1E2433]">
                                            <span className="text-[10.5px] text-slate-500 dark:text-slate-400 truncate">
                                              {entryStatus?.text}
                                            </span>

                                            <div className="flex items-center gap-1.5 shrink-0">
                                              {!entryLifetime && (
                                                <button
                                                  type="button"
                                                  disabled={savingAccessUser === grant.username}
                                                  onClick={() => handleExtendUserAccess(grant, entry)}
                                                  className="px-2 py-1 rounded-lg bg-emerald-500/15 hover:bg-emerald-500/25 text-[10.5px] font-semibold text-emerald-400 cursor-pointer"
                                                >
                                                  {entryExtendLabel}
                                                </button>
                                              )}
                                              <button
                                                type="button"
                                                disabled={savingAccessUser === grant.username}
                                                onClick={() => handleRevokeUserAccess(grant, appId)}
                                                className="px-2 py-1 rounded-lg bg-amber-500/15 hover:bg-amber-500/25 text-[10.5px] font-semibold text-amber-400 inline-flex items-center gap-1 cursor-pointer"
                                                title={`Lock ${appTitle} for @${grant.username}`}
                                              >
                                                <Lock className="w-3 h-3" />
                                                Lock
                                              </button>
                                            </div>
                                          </div>
                                        </>
                                      )}
                                    </div>
                                  );
                                })}
                              </div>
                            </div>
                          )}
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>

              <div className="rounded-2xl bg-slate-50 dark:bg-[#0A0C10] border border-slate-200 dark:border-[#282E3D] px-3.5 py-2.5 flex items-center justify-between gap-2">
                <div className="min-w-0">
                  <div className="text-[11px] font-semibold text-slate-800 dark:text-slate-200">
                    1-Device Lock Firestore Rules
                  </div>
                  <div className="text-[10px] text-slate-500 dark:text-slate-400 truncate">
                    Paste & Publish in Firebase Console → Firestore → Rules
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    navigator.clipboard?.writeText(OWNER_FIRESTORE_RULES);
                    setStatusMessage('Copied Firestore Rules! Paste & Publish in Firebase Console.');
                  }}
                  className="px-2.5 py-1.5 rounded-xl bg-violet-600/20 hover:bg-violet-600/30 border border-violet-500/30 text-[11px] font-semibold text-violet-300 inline-flex items-center gap-1.5 shrink-0 cursor-pointer"
                >
                  <Copy className="w-3 h-3" />
                  Copy Rules
                </button>
              </div>
            </div>
          )}

          {/* Apps Tab (Live Cloud Websites only; passcodes live in Users tab) */}
          {adminTab === 'apps' && (
            <div className="space-y-5">
              <div className="space-y-2.5">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                    Live Cloud Websites ({cloudApps.length})
                  </span>
                </div>

                {cloudApps.length === 0 ? (
                  <div className="rounded-2xl bg-slate-50 dark:bg-[#0A0C10] border border-slate-200 dark:border-[#282E3D] p-5 text-xs text-slate-500 dark:text-slate-400 text-center">
                    No websites published yet. Use the + button in Apps Hub to add websites for
                    all users.
                  </div>
                ) : (
                  <div className="space-y-2">
                    {cloudApps.map((app) => (
                      <div
                        key={app.id}
                        className="rounded-2xl bg-slate-50 dark:bg-[#0A0C10] border border-slate-200 dark:border-[#282E3D] px-3.5 py-2.5 flex items-center justify-between gap-3"
                      >
                        <div className="flex items-center gap-3 min-w-0">
                          <div className="relative w-9 h-9 rounded-xl shrink-0">
                            <div
                              className="w-full h-full rounded-xl flex items-center justify-center text-sm font-bold"
                              style={{
                                backgroundColor: `${app.accentColor}22`,
                                color: app.accentColor,
                              }}
                            >
                              {app.name.charAt(0).toUpperCase()}
                            </div>
                            {app.tier === 'paid' && (
                              <span
                                className="absolute -bottom-1 -right-1 w-4 h-4 rounded-full border border-white dark:border-[#0A0C10] bg-emerald-500 text-white flex items-center justify-center shadow-xs"
                                title="Unlocked for Owner"
                              >
                                <LockOpen className="w-2.5 h-2.5" />
                              </span>
                            )}
                          </div>
                          <div className="min-w-0">
                            <div className="flex items-center gap-1.5">
                              <span className="text-xs font-semibold text-slate-900 dark:text-slate-100 truncate">
                                {app.name}
                              </span>
                              <span
                                className={`px-1.5 py-[1px] rounded text-[9px] font-bold text-white ${
                                  app.tier === 'free' ? 'bg-emerald-600' : 'bg-violet-600'
                                }`}
                              >
                                {app.tier.toUpperCase()}
                              </span>
                            </div>
                            <div className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                              {extractDomainLabel(app.url)}
                            </div>
                          </div>
                        </div>

                        <div className="flex items-center gap-1 shrink-0">
                          <button
                            type="button"
                            disabled={togglingPinId === app.id}
                            onClick={() => handleToggleCloudPin(app)}
                            className={`p-2 rounded-lg transition-colors cursor-pointer ${
                              cloudPinnedIds.includes(app.id)
                                ? 'text-amber-400 bg-amber-500/15 hover:bg-amber-500/25'
                                : 'text-slate-400 hover:text-amber-400 hover:bg-slate-800'
                            }`}
                            title={
                              cloudPinnedIds.includes(app.id)
                                ? `Unpin ${app.name} from top`
                                : `Pin ${app.name} to top`
                            }
                            aria-label={
                              cloudPinnedIds.includes(app.id)
                                ? `Unpin ${app.name}`
                                : `Pin ${app.name}`
                            }
                          >
                            {cloudPinnedIds.includes(app.id) ? (
                              <PinOff className="w-3.5 h-3.5" />
                            ) : (
                              <Pin className="w-3.5 h-3.5" />
                            )}
                          </button>
                          <button
                            type="button"
                            disabled={submitting}
                            onClick={() => onEditApp(app)}
                            className="p-2 rounded-lg text-slate-400 hover:text-slate-200 hover:bg-slate-800 cursor-pointer"
                            aria-label={`Edit ${app.name}`}
                          >
                            <Pencil className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            disabled={submitting}
                            onClick={() => handleDelete(app)}
                            className="p-2 rounded-lg text-red-400 hover:text-red-300 hover:bg-red-950/40 cursor-pointer"
                            aria-label={`Delete ${app.name}`}
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          )}

          {/* Visibility Section */}
          {adminTab === 'visibility' && (
            <div className="space-y-2.5">
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                  App Visibility Control
                </span>
                <span className="text-[11px] font-medium text-slate-400">
                  Live for all users
                </span>
              </div>

              <div className="rounded-2xl bg-slate-50 dark:bg-[#0A0C10] border border-slate-200 dark:border-[#282E3D] divide-y divide-slate-200 dark:divide-[#282E3D] overflow-hidden">
                {visibilityControls.map((item) => {
                  const isSaving = savingVisibilityKey === item.key;
                  const effectivelyHidden = item.active;
                  return (
                    <div
                      key={item.key}
                      className="px-3.5 py-3 flex items-center justify-between gap-3"
                    >
                      <div className="flex items-center gap-3 min-w-0">
                        <div
                          className={`w-9 h-9 rounded-xl flex items-center justify-center shrink-0 ${
                            effectivelyHidden
                              ? 'bg-amber-500/15 text-amber-400'
                              : 'bg-emerald-500/15 text-emerald-400'
                          }`}
                        >
                          {effectivelyHidden ? (
                            <EyeOff className="w-4 h-4" />
                          ) : (
                            <Eye className="w-4 h-4" />
                          )}
                        </div>
                        <div className="min-w-0">
                          <div className="flex items-center gap-1.5">
                            <span className="text-xs font-semibold text-slate-900 dark:text-slate-100">
                              {item.title}
                            </span>
                            <span
                              className={`px-1.5 py-[1px] rounded text-[9px] font-bold ${item.badgeClass}`}
                            >
                              {item.badge}
                            </span>
                          </div>
                          <div className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                            {item.subtitle}
                          </div>
                        </div>
                      </div>

                      <button
                        type="button"
                        role="switch"
                        aria-checked={item.active}
                        aria-label={item.title}
                        disabled={isSaving}
                        onClick={() => handleToggleVisibility(item.key, item.title)}
                        className={`relative inline-flex h-6 w-11 shrink-0 items-center rounded-full transition-colors cursor-pointer disabled:opacity-60 ${
                          item.active ? 'bg-amber-500' : 'bg-slate-300 dark:bg-slate-700'
                        }`}
                      >
                        <span
                          className={`inline-block h-4 w-4 transform rounded-full bg-white shadow-xs transition-transform ${
                            item.active ? 'translate-x-6' : 'translate-x-1'
                          }`}
                        />
                      </button>
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          {/* Top-Up WhatsApp Number Section */}
          {adminTab === 'whatsapp' && (() => {
            const savedDigits = normalizeWhatsappDigits(visibility.supportWhatsappNumber);
            const draftDigits = normalizeWhatsappDigits(whatsappInput);
            const previewUrl = draftDigits.length >= 7 ? `https://wa.me/${draftDigits}` : '';
            return (
              <div className="space-y-4">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400 inline-flex items-center gap-1.5">
                    <MessageSquare className="w-3.5 h-3.5 text-emerald-400" />
                    Top-Up WhatsApp Number
                  </span>
                  <span
                    className={`px-2 py-0.5 rounded-full text-[10px] font-semibold ${
                      savedDigits
                        ? 'bg-emerald-500/15 text-emerald-400'
                        : 'bg-amber-500/15 text-amber-400'
                    }`}
                  >
                    {savedDigits ? 'Active' : 'Not Set'}
                  </span>
                </div>

                <form
                  onSubmit={handleSaveWhatsappNumber}
                  className="rounded-2xl bg-slate-50 dark:bg-[#0A0C10] border border-emerald-500/35 p-4 space-y-3"
                >
                  <div className="space-y-1.5">
                    <div className="flex items-center justify-between gap-2">
                      <label className="text-[11px] font-semibold text-slate-700 dark:text-slate-200">
                        WhatsApp Number (with country code)
                      </label>
                      <div className="flex items-center gap-1">
                        {(['977', '91'] as const).map((code) => (
                          <button
                            key={code}
                            type="button"
                            onClick={() => {
                              const clean = normalizeWhatsappDigits(whatsappInput);
                              if (!clean.startsWith(code)) {
                                setWhatsappInput(`+${code}${clean}`);
                              }
                            }}
                            className="px-1.5 py-0.5 rounded bg-slate-200 dark:bg-[#1B202B] text-[10px] font-semibold text-slate-700 dark:text-slate-300 hover:bg-emerald-500/20 hover:text-emerald-400 cursor-pointer"
                          >
                            +{code}
                          </button>
                        ))}
                      </div>
                    </div>
                    <div className="relative">
                      <Phone className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                      <input
                        type="tel"
                        inputMode="tel"
                        value={whatsappInput}
                        onChange={(e) => setWhatsappInput(e.target.value)}
                        placeholder="e.g. +977 9800000000"
                        className="w-full min-h-[42px] pl-9 pr-3 rounded-xl bg-white dark:bg-[#14171F] border border-slate-200 dark:border-[#282E3D] text-xs text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-emerald-500"
                      />
                    </div>
                  </div>

                  {previewUrl && (
                    <div className="rounded-xl bg-white dark:bg-[#14171F] border border-slate-200 dark:border-[#282E3D] px-3 py-2 space-y-0.5">
                      <div className="text-[10px] uppercase tracking-wider text-slate-400 font-semibold">
                        Direct WhatsApp Route
                      </div>
                      <div className="text-xs font-medium text-emerald-500 break-all">
                        {previewUrl}
                      </div>
                      {draftDigits.length === 10 && (
                        <div className="text-[10.5px] text-amber-400">
                          Tip: Tap +977 or +91 above to include your country code so WhatsApp opens directly.
                        </div>
                      )}
                    </div>
                  )}

                  <div className="flex items-center gap-2">
                    <button
                      type="submit"
                      disabled={savingWhatsapp}
                      className="flex-1 min-h-[42px] rounded-xl bg-emerald-600 hover:bg-emerald-500 disabled:opacity-50 text-white text-xs font-semibold inline-flex items-center justify-center gap-1.5 cursor-pointer transition-colors"
                    >
                      <Check className="w-4 h-4" />
                      {savingWhatsapp ? 'Saving...' : 'Save Number'}
                    </button>

                    {savedDigits && (
                      <button
                        type="button"
                        disabled={savingWhatsapp}
                        onClick={handleClearWhatsappNumber}
                        className="min-h-[42px] px-3.5 rounded-xl bg-red-500/15 hover:bg-red-500/25 disabled:opacity-50 text-xs font-semibold text-red-400 inline-flex items-center justify-center gap-1.5 cursor-pointer transition-colors"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                        Remove
                      </button>
                    )}
                  </div>
                </form>

                <div className="rounded-2xl bg-slate-50 dark:bg-[#0A0C10] border border-slate-200 dark:border-[#282E3D] p-3.5 text-[11px] text-slate-600 dark:text-slate-300 leading-relaxed space-y-1.5">
                  <div className="font-semibold text-slate-900 dark:text-white">
                    How Top-Up Routing Works
                  </div>
                  <p>
                    • When a number is saved here, tapping <span className="font-semibold text-emerald-400">Top-Up → Chat on WhatsApp</span> sends users directly to your saved number.
                  </p>
                  <p>
                    • When no number is saved, users are <span className="font-semibold text-amber-400">never</span> routed to any third party—they see a clear notice that WhatsApp Top-Up is not configured yet.
                  </p>
                </div>
              </div>
            );
          })()}

          {/* Live APK App Update Section */}
          {adminTab === 'update' && (() => {
            const liveVer = (visibility.latestApkVersion || '').trim();
            const liveUrl = sanitizeApkDownloadUrl(visibility.latestApkUrl);
            const hasLiveUpdate = Boolean(liveVer && liveUrl);
            return (
              <div className="space-y-4">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400 inline-flex items-center gap-1.5">
                    <Download className="w-3.5 h-3.5 text-violet-400" />
                    APK App Update Prompt
                  </span>
                  <span
                    className={`px-2 py-0.5 rounded-full text-[10px] font-semibold ${
                      hasLiveUpdate
                        ? 'bg-emerald-500/15 text-emerald-400'
                        : 'bg-amber-500/15 text-amber-400'
                    }`}
                  >
                    {hasLiveUpdate ? `Live (${/^v/i.test(liveVer) ? liveVer : `v${liveVer}`})` : 'Not Set'}
                  </span>
                </div>

                <div className="rounded-2xl bg-slate-50 dark:bg-[#0A0C10] border border-slate-200 dark:border-[#282E3D] p-3 space-y-2">
                  <div className="text-[10.5px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                    Quick Shortcuts
                  </div>
                  <div className="grid grid-cols-2 gap-2">
                    <button
                      type="button"
                      onClick={() => openExternalShortcut(GITHUB_ACTIONS_URL)}
                      className="min-h-[38px] px-2.5 rounded-xl bg-white dark:bg-[#14171F] border border-slate-200 dark:border-[#282E3D] hover:border-violet-500/50 text-[11px] font-semibold text-slate-700 dark:text-slate-200 inline-flex items-center justify-center gap-1.5 cursor-pointer transition-colors"
                    >
                      <ExternalLink className="w-3.5 h-3.5 text-cyan-400 shrink-0" />
                      1. Open Actions
                    </button>
                    <button
                      type="button"
                      onClick={() => openExternalShortcut(GITHUB_RELEASES_NEW_URL)}
                      className="min-h-[38px] px-2.5 rounded-xl bg-white dark:bg-[#14171F] border border-slate-200 dark:border-[#282E3D] hover:border-violet-500/50 text-[11px] font-semibold text-slate-700 dark:text-slate-200 inline-flex items-center justify-center gap-1.5 cursor-pointer transition-colors"
                    >
                      <ExternalLink className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
                      2. Upload Release
                    </button>
                  </div>
                  <button
                    type="button"
                    disabled={fetchingGithubRelease}
                    onClick={() => void handleAutoFillLatestGitHubRelease()}
                    className="w-full min-h-[38px] px-3 rounded-xl bg-violet-600/15 hover:bg-violet-600/25 disabled:opacity-60 border border-violet-500/35 text-[11.5px] font-semibold text-violet-600 dark:text-violet-300 inline-flex items-center justify-center gap-1.5 cursor-pointer transition-colors"
                  >
                    <Zap className="w-3.5 h-3.5 shrink-0" />
                    {fetchingGithubRelease ? 'Fetching GitHub Release...' : '3. Auto-Fill Latest GitHub Link'}
                  </button>
                </div>

                <form
                  onSubmit={handleSaveApkUpdate}
                  className="rounded-2xl bg-slate-50 dark:bg-[#0A0C10] border border-violet-500/35 p-4 space-y-3"
                >
                  <div className="space-y-1.5">
                    <label className="text-[11px] font-semibold text-slate-700 dark:text-slate-200">
                      New Version
                    </label>
                    <input
                      type="text"
                      value={apkVersionInput}
                      onChange={(e) => setApkVersionInput(e.target.value)}
                      placeholder="e.g. 1.1.0"
                      className="w-full min-h-[42px] px-3 rounded-xl bg-white dark:bg-[#14171F] border border-slate-200 dark:border-[#282E3D] text-xs text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-violet-500"
                    />
                  </div>

                  <div className="space-y-1.5">
                    <label className="text-[11px] font-semibold text-slate-700 dark:text-slate-200">
                      APK Download Link (HTTPS)
                    </label>
                    <input
                      type="url"
                      value={apkUrlInput}
                      onChange={(e) => setApkUrlInput(e.target.value)}
                      placeholder="https://github.com/.../releases/latest/download/app-debug.apk"
                      className="w-full min-h-[42px] px-3 rounded-xl bg-white dark:bg-[#14171F] border border-slate-200 dark:border-[#282E3D] text-xs text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-violet-500"
                    />
                  </div>

                  <div className="space-y-1.5">
                    <label className="text-[11px] font-semibold text-slate-700 dark:text-slate-200">
                      Short Update Note (optional)
                    </label>
                    <input
                      type="text"
                      value={apkNotesInput}
                      onChange={(e) => setApkNotesInput(e.target.value)}
                      placeholder="e.g. Camera, Mic, Location & Auto-Update added"
                      className="w-full min-h-[42px] px-3 rounded-xl bg-white dark:bg-[#14171F] border border-slate-200 dark:border-[#282E3D] text-xs text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-violet-500"
                    />
                  </div>

                  <div className="flex items-center gap-2 pt-1">
                    <button
                      type="submit"
                      disabled={savingApkUpdate}
                      className="flex-1 min-h-[42px] rounded-xl bg-violet-600 hover:bg-violet-500 disabled:opacity-50 text-white text-xs font-semibold inline-flex items-center justify-center gap-1.5 cursor-pointer transition-colors"
                    >
                      <Download className="w-4 h-4" />
                      {savingApkUpdate ? 'Publishing...' : 'Publish Update'}
                    </button>

                    {hasLiveUpdate && (
                      <button
                        type="button"
                        disabled={savingApkUpdate}
                        onClick={handleClearApkUpdate}
                        className="min-h-[42px] px-3.5 rounded-xl bg-red-500/15 hover:bg-red-500/25 disabled:opacity-50 text-xs font-semibold text-red-400 inline-flex items-center justify-center gap-1.5 cursor-pointer transition-colors"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                        Remove
                      </button>
                    )}
                  </div>
                </form>

                <div className="rounded-2xl bg-slate-50 dark:bg-[#0A0C10] border border-slate-200 dark:border-[#282E3D] p-3.5 text-[11px] text-slate-600 dark:text-slate-300 leading-relaxed space-y-1.5">
                  <div className="font-semibold text-slate-900 dark:text-white">
                    How Update App Works
                  </div>
                  <p>
                    • Upload your new APK to GitHub Releases, Google Drive, or any direct download link and paste it above.
                  </p>
                  <p>
                    • Tapping <span className="font-semibold text-violet-400">Publish Update</span> shows an <span className="font-semibold text-slate-900 dark:text-white">Update App</span> popup inside every user&apos;s app right away.
                  </p>
                  <p>
                    • Users tap <span className="font-semibold text-slate-900 dark:text-white">Update App</span> to download and update right over the old app — no data is lost.
                  </p>
                </div>
              </div>
            );
          })()}
        </div>
      </div>
    </div>
  );
};
