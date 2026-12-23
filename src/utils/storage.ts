import {
  AccessDurationUnit,
  HubVisibilitySettings,
  SavedWebsite,
  UserAccessGrant,
  UserProfile,
} from '../types';

const KEYS = {
  WEBSITES: 'mexi_websites_v3',
  HIGH_SCORE: 'pocketdeck_2048_high_score_v1',
  PROFILE: 'mexi_profile_v2',
  PROFILES_BY_ACCOUNT: 'mexi_profiles_by_account_v1',
  VISIBILITY: 'mexi_hub_visibility_v1',
  OWNER_PIN_HINT: 'mexi_owner_pin_hint_v1',
  OWNER_APP_PINS: 'mexi_owner_app_pins_v1',
  OWNER_USER_PINS: 'mexi_owner_user_pins_v1',
  UNLOCKED_PAID_APPS: 'mexi_unlocked_paid_apps_v1',
  PINNED_APPS: 'mexi_pinned_apps_v1',
  DEVICE_ID: 'mexi_device_id_v1',
};

export function getMexiDeviceId(): string {
  try {
    const existing = localStorage.getItem(KEYS.DEVICE_ID);
    if (existing && /^[a-zA-Z0-9_-]{8,64}$/.test(existing)) {
      return existing;
    }
    const rand =
      typeof window !== 'undefined' && window.crypto?.getRandomValues
        ? Array.from(window.crypto.getRandomValues(new Uint8Array(8)))
            .map((b) => b.toString(16).padStart(2, '0'))
            .join('')
        : `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 10)}`;
    const nextId = `dev_${rand}`.slice(0, 48);
    localStorage.setItem(KEYS.DEVICE_ID, nextId);
    return nextId;
  } catch {
    return 'dev_browser_fallback';
  }
}

export const WEBSITE_ACCENT_PALETTE = [
  '#10B981',
  '#7C3AED',
  '#3B82F6',
  '#F59E0B',
  '#06B6D4',
  '#EF4444',
  '#14B8A6',
];

export const STARTER_WEBSITES: SavedWebsite[] = [];

export const DEFAULT_PAID_PASSCODE = '123456';

export const DEFAULT_HUB_VISIBILITY: HubVisibilitySettings = {
  hideAllApps: false,
  hideFreeApps: false,
  hidePaidApps: false,
  paidPasscodeHash: '',
  pinnedAppIds: [],
  supportWhatsappNumber: '',
  latestApkVersion: '',
  latestApkUrl: '',
  latestApkNotes: '',
};

export function normalizeWhatsappDigits(raw?: string): string {
  return (raw || '').replace(/[^\d]/g, '').replace(/^00+/, '').slice(0, 18);
}

export function buildWhatsappUrl(raw?: string): string | null {
  const digits = normalizeWhatsappDigits(raw);
  if (digits.length < 7) return null;
  return `https://wa.me/${digits}`;
}

export const DEFAULT_PROFILE: UserProfile = {
  name: 'Alex Rivera',
  bio: 'Exploring quick web apps, crisp puzzles, and fast answers on mobile.',
  avatarBadge: 'compass',
  themeMode: 'dark',
};

export function normalizeWebsiteUrl(rawUrl: string): string {
  const trimmed = rawUrl.trim();
  if (/^https?:\/\//i.test(trimmed)) {
    return trimmed;
  }
  return `https://${trimmed}`;
}

export function extractDomainLabel(url: string): string {
  return (
    url
      .replace(/^https?:\/\//i, '')
      .replace(/^www\./i, '')
      .split('/')[0] || url
  );
}

export function normalizeAccessUsername(raw: string): string {
  const trimmed = raw.trim().toLowerCase().replace(/^@+/, '');
  const withoutDomain = trimmed.includes('@') ? trimmed.split('@')[0] : trimmed;
  return withoutDomain.replace(/[^a-z0-9._-]/g, '');
}

export const LIFETIME_ACCESS_TIMESTAMP = 9_999_999_999_999;

export function getRemainingAccessDays(expiresAt: number, now: number = Date.now()): number {
  if (!Number.isFinite(expiresAt) || expiresAt <= now) return 0;
  return Math.max(1, Math.ceil((expiresAt - now) / 86_400_000));
}

export function isLifetimeGrant(
  grant: Pick<UserAccessGrant, 'expiresAt' | 'durationUnit'>
): boolean {
  return grant.durationUnit === 'lifetime' || grant.expiresAt >= LIFETIME_ACCESS_TIMESTAMP;
}

export function calculateExpiresAt(
  unit: AccessDurationUnit,
  value: number,
  baseTime: number = Date.now()
): number {
  if (unit === 'lifetime') return LIFETIME_ACCESS_TIMESTAMP;
  const safeVal = Math.max(1, Math.round(value || 1));
  if (unit === 'minutes') {
    return baseTime + Math.min(525_600, safeVal) * 60_000;
  }
  if (unit === 'months') {
    return baseTime + Math.min(120, safeVal) * 30 * 86_400_000;
  }
  return baseTime + Math.min(3650, safeVal) * 86_400_000;
}

export function formatRemainingAccessLabel(
  grant: UserAccessGrant,
  now: number = Date.now()
): { active: boolean; text: string; shortText: string } {
  if (isLifetimeGrant(grant)) {
    return { active: true, text: 'Lifetime', shortText: 'Lifetime' };
  }
  const diffMs = grant.expiresAt - now;
  if (!Number.isFinite(diffMs) || diffMs <= 0) {
    return { active: false, text: '0 minutes remaining', shortText: 'Expired' };
  }
  if (diffMs < 3_600_000) {
    const mins = Math.max(1, Math.ceil(diffMs / 60_000));
    return {
      active: true,
      text: `${mins} ${mins === 1 ? 'minute' : 'minutes'} remaining`,
      shortText: `${mins}m left`,
    };
  }
  if (diffMs < 86_400_000) {
    const hrs = Math.max(1, Math.ceil(diffMs / 3_600_000));
    return {
      active: true,
      text: `${hrs} ${hrs === 1 ? 'hour' : 'hours'} remaining`,
      shortText: `${hrs}h left`,
    };
  }
  if (grant.durationUnit === 'months' && diffMs >= 28 * 86_400_000) {
    const months = Math.max(1, Math.ceil(diffMs / (30 * 86_400_000)));
    return {
      active: true,
      text: `${months} ${months === 1 ? 'month' : 'months'} remaining`,
      shortText: `${months}mo left`,
    };
  }
  const days = Math.max(1, Math.ceil(diffMs / 86_400_000));
  return {
    active: true,
    text: `${days} ${days === 1 ? 'day' : 'days'} remaining`,
    shortText: `${days}d left`,
  };
}

export function loadWebsites(): SavedWebsite[] {
  try {
    const raw = localStorage.getItem(KEYS.WEBSITES);
    if (!raw) return STARTER_WEBSITES;
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : STARTER_WEBSITES;
  } catch {
    return STARTER_WEBSITES;
  }
}

export function saveWebsites(websites: SavedWebsite[]): void {
  localStorage.setItem(KEYS.WEBSITES, JSON.stringify(websites));
}

export function hashPaidPasscode(rawPasscode: string): string {
  const input = `mexi_paid_v1:${rawPasscode.trim()}`;
  const bytes = new TextEncoder().encode(input);
  const K = [
    0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5,
    0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174,
    0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da,
    0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967,
    0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13, 0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85,
    0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070,
    0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3,
    0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208, 0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2,
  ];
  const H = [
    0x6a09e667, 0xbb67ae85, 0x3c6ef372, 0xa54ff53a,
    0x510e527f, 0x9b05688c, 0x1f83d9ab, 0x5be0cd19,
  ];

  const bitLen = bytes.length * 8;
  const padLen = (((bytes.length + 8) >> 6) + 1) << 6;
  const padded = new Uint8Array(padLen);
  padded.set(bytes);
  padded[bytes.length] = 0x80;
  const view = new DataView(padded.buffer);
  view.setUint32(padLen - 4, bitLen >>> 0, false);
  view.setUint32(padLen - 8, Math.floor(bitLen / 0x100000000) >>> 0, false);

  const w = new Uint32Array(64);
  const rotr = (x: number, n: number) => (x >>> n) | (x << (32 - n));

  for (let offset = 0; offset < padLen; offset += 64) {
    for (let i = 0; i < 16; i++) {
      w[i] = view.getUint32(offset + i * 4, false);
    }
    for (let i = 16; i < 64; i++) {
      const s0 = rotr(w[i - 15], 7) ^ rotr(w[i - 15], 18) ^ (w[i - 15] >>> 3);
      const s1 = rotr(w[i - 2], 17) ^ rotr(w[i - 2], 19) ^ (w[i - 2] >>> 10);
      w[i] = (w[i - 16] + s0 + w[i - 7] + s1) >>> 0;
    }

    let [a, b, c, d, e, f, g, h] = H;
    for (let i = 0; i < 64; i++) {
      const S1 = rotr(e, 6) ^ rotr(e, 11) ^ rotr(e, 25);
      const ch = (e & f) ^ (~e & g);
      const temp1 = (h + S1 + ch + K[i] + w[i]) >>> 0;
      const S0 = rotr(a, 2) ^ rotr(a, 13) ^ rotr(a, 22);
      const maj = (a & b) ^ (a & c) ^ (b & c);
      const temp2 = (S0 + maj) >>> 0;

      h = g;
      g = f;
      f = e;
      e = (d + temp1) >>> 0;
      d = c;
      c = b;
      b = a;
      a = (temp1 + temp2) >>> 0;
    }

    H[0] = (H[0] + a) >>> 0;
    H[1] = (H[1] + b) >>> 0;
    H[2] = (H[2] + c) >>> 0;
    H[3] = (H[3] + d) >>> 0;
    H[4] = (H[4] + e) >>> 0;
    H[5] = (H[5] + f) >>> 0;
    H[6] = (H[6] + g) >>> 0;
    H[7] = (H[7] + h) >>> 0;
  }

  return H.map((val) => val.toString(16).padStart(8, '0')).join('');
}

export function generateRandomSixDigitPin(): string {
  if (typeof window !== 'undefined' && window.crypto?.getRandomValues) {
    const arr = new Uint32Array(1);
    window.crypto.getRandomValues(arr);
    return String(100000 + (arr[0] % 900000));
  }
  return String(Math.floor(100000 + Math.random() * 900000));
}

export function isAppPinRevoked(pinHash?: string): boolean {
  return Boolean(pinHash && pinHash.startsWith('revoked_'));
}

export function resolvePaidPasscodeHash(
  appId: string,
  appPinHashes: Record<string, string>,
  visibility: HubVisibilitySettings
): string {
  const perApp = appPinHashes[appId];
  if (perApp && isAppPinRevoked(perApp)) {
    return perApp;
  }
  const candidate = perApp || visibility.paidPasscodeHash;
  if (candidate && /^[0-9a-f]{64}$/i.test(candidate)) {
    return candidate.toLowerCase();
  }
  return hashPaidPasscode(DEFAULT_PAID_PASSCODE);
}

export function resolveUserPasscodeHash(
  appId: string,
  isOwner: boolean,
  currentUserAccess: UserAccessGrant | null,
  appPinHashes: Record<string, string>,
  visibility: HubVisibilitySettings
): string {
  if (!isOwner || currentUserAccess) {
    if (!currentUserAccess) return '';
    const perAppPin = currentUserAccess.appPinHashes?.[appId];
    if (perAppPin) return perAppPin;
    if (currentUserAccess.appIds.includes('all') || currentUserAccess.appGrants?.['all']) {
      return currentUserAccess.appGrants?.['all']?.pinHash || currentUserAccess.pinHash || '';
    }
    return currentUserAccess.appIds.includes(appId) ? currentUserAccess.pinHash || '' : '';
  }
  return resolvePaidPasscodeHash(appId, appPinHashes, visibility);
}

export function verifyPaidPasscode(entered: string, storedHash?: string): boolean {
  if (!storedHash || isAppPinRevoked(storedHash) || !/^[0-9a-f]{64}$/i.test(storedHash)) {
    return false;
  }
  const clean = entered.trim();
  if (!clean) return false;
  return hashPaidPasscode(clean) === storedHash.toLowerCase();
}

export function loadUnlockedPaidApps(userId: string): Record<string, string> {
  const cleanUid = userId.trim() || 'guest';
  try {
    const raw = localStorage.getItem(KEYS.UNLOCKED_PAID_APPS);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as Record<string, unknown>;
    const clean: Record<string, string> = {};

    const userMap = parsed[cleanUid];
    if (userMap && typeof userMap === 'object') {
      for (const [appId, pinHash] of Object.entries(userMap as Record<string, unknown>)) {
        if (typeof pinHash === 'string' && pinHash.trim()) {
          clean[appId] = pinHash.trim().toLowerCase();
        }
      }
    }

    return clean;
  } catch {
    return {};
  }
}

export function saveUnlockedPaidApp(
  userId: string,
  appId: string,
  pinHash: string
): Record<string, string> {
  const cleanUid = userId.trim() || 'guest';
  const normalizedHash = pinHash.trim().toLowerCase();
  let allMaps: Record<string, Record<string, string>> = {};
  try {
    const raw = localStorage.getItem(KEYS.UNLOCKED_PAID_APPS);
    if (raw) {
      const parsed = JSON.parse(raw) as Record<string, unknown>;
      if (parsed && typeof parsed === 'object') {
        allMaps = parsed as Record<string, Record<string, string>>;
      }
    }
  } catch {
    allMaps = {};
  }

  const nextUserMap: Record<string, string> = {
    ...(allMaps[cleanUid] && typeof allMaps[cleanUid] === 'object' ? allMaps[cleanUid] : {}),
    [appId]: normalizedHash,
  };
  delete allMaps.__device__;
  allMaps[cleanUid] = nextUserMap;

  try {
    localStorage.setItem(KEYS.UNLOCKED_PAID_APPS, JSON.stringify(allMaps));
  } catch {
    // Ignore storage errors
  }
  return nextUserMap;
}

export function removeUnlockedPaidApp(userId: string, appId: string): Record<string, string> {
  const cleanUid = userId.trim() || 'guest';
  try {
    const raw = localStorage.getItem(KEYS.UNLOCKED_PAID_APPS);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as Record<string, Record<string, string>>;
    if (!parsed || typeof parsed !== 'object') return {};

    for (const bucketKey of Object.keys(parsed)) {
      if (parsed[bucketKey] && typeof parsed[bucketKey] === 'object') {
        delete parsed[bucketKey][appId];
      }
    }
    localStorage.setItem(KEYS.UNLOCKED_PAID_APPS, JSON.stringify(parsed));
    return loadUnlockedPaidApps(cleanUid);
  } catch {
    return {};
  }
}

export function clearUserUnlockedPaidApps(userId?: string): void {
  try {
    if (!userId) {
      localStorage.removeItem(KEYS.UNLOCKED_PAID_APPS);
      return;
    }
    const cleanUid = userId.trim();
    const raw = localStorage.getItem(KEYS.UNLOCKED_PAID_APPS);
    if (!raw) return;
    const parsed = JSON.parse(raw) as Record<string, Record<string, string>>;
    if (!parsed || typeof parsed !== 'object') return;
    if (cleanUid) {
      delete parsed[cleanUid];
    }
    delete parsed.__device__;
    localStorage.setItem(KEYS.UNLOCKED_PAID_APPS, JSON.stringify(parsed));
  } catch {
    // Ignore storage errors
  }
}

export function loadUserPinnedApps(userId: string): string[] {
  const cleanUid = userId.trim() || 'guest';
  try {
    const raw = localStorage.getItem(KEYS.PINNED_APPS);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as Record<string, unknown>;
    const list = parsed[cleanUid];
    if (!Array.isArray(list)) return [];
    return list.filter((item): item is string => typeof item === 'string' && item.trim().length > 0);
  } catch {
    return [];
  }
}

export function saveUserPinnedApps(userId: string, appIds: string[]): string[] {
  const cleanUid = userId.trim() || 'guest';
  const uniqueIds = Array.from(new Set(appIds.filter((id) => typeof id === 'string' && id.trim())));
  let allPins: Record<string, string[]> = {};
  try {
    const raw = localStorage.getItem(KEYS.PINNED_APPS);
    if (raw) {
      const parsed = JSON.parse(raw) as Record<string, unknown>;
      if (parsed && typeof parsed === 'object') {
        allPins = parsed as Record<string, string[]>;
      }
    }
  } catch {
    allPins = {};
  }
  allPins[cleanUid] = uniqueIds;
  try {
    localStorage.setItem(KEYS.PINNED_APPS, JSON.stringify(allPins));
  } catch {
    // Ignore storage errors
  }
  return uniqueIds;
}

export function loadOwnerAppPins(): Record<string, string> {
  try {
    const raw = localStorage.getItem(KEYS.OWNER_APP_PINS);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as Record<string, unknown>;
    const clean: Record<string, string> = {};
    for (const [k, v] of Object.entries(parsed)) {
      if (typeof v === 'string' && v.trim()) {
        clean[k] = v.trim();
      }
    }
    return clean;
  } catch {
    return {};
  }
}

export function saveOwnerAppPinHint(appId: string, pin: string): Record<string, string> {
  const current = loadOwnerAppPins();
  if (pin.trim()) {
    current[appId] = pin.trim();
  } else {
    delete current[appId];
  }
  try {
    localStorage.setItem(KEYS.OWNER_APP_PINS, JSON.stringify(current));
  } catch {
    // Ignore storage errors
  }
  return current;
}

export function getOwnerUserPinHintKey(username: string, appId?: string): string {
  const cleanUser = normalizeAccessUsername(username);
  if (!cleanUser) return '';
  if (!appId || appId === 'all') return cleanUser;
  return `${cleanUser}__${appId.trim()}`;
}

export function loadOwnerUserPins(): Record<string, string> {
  try {
    const raw = localStorage.getItem(KEYS.OWNER_USER_PINS);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as Record<string, unknown>;
    const clean: Record<string, string> = {};
    for (const [k, v] of Object.entries(parsed)) {
      if (typeof v === 'string' && v.trim()) {
        const sepIdx = k.indexOf('__');
        if (sepIdx > 0) {
          const userPart = normalizeAccessUsername(k.slice(0, sepIdx));
          const appPart = k.slice(sepIdx + 2).trim();
          if (userPart && appPart) {
            clean[`${userPart}__${appPart}`] = v.trim();
          }
        } else {
          const userPart = normalizeAccessUsername(k);
          if (userPart) {
            clean[userPart] = v.trim();
          }
        }
      }
    }
    return clean;
  } catch {
    return {};
  }
}

export function saveOwnerUserPinHint(
  username: string,
  pin: string,
  appId?: string
): Record<string, string> {
  const key = getOwnerUserPinHintKey(username, appId);
  const current = loadOwnerUserPins();
  if (key) {
    if (pin.trim()) {
      current[key] = pin.trim();
    } else {
      delete current[key];
    }
  }
  if (!appId) {
    const cleanUser = normalizeAccessUsername(username);
    if (cleanUser && !pin.trim()) {
      for (const existingKey of Object.keys(current)) {
        if (existingKey === cleanUser || existingKey.startsWith(`${cleanUser}__`)) {
          delete current[existingKey];
        }
      }
    }
  }
  try {
    localStorage.setItem(KEYS.OWNER_USER_PINS, JSON.stringify(current));
  } catch {
    // Ignore storage errors
  }
  return current;
}

export function loadOwnerPinHint(): string {
  try {
    return localStorage.getItem(KEYS.OWNER_PIN_HINT) || '';
  } catch {
    return '';
  }
}

export function saveOwnerPinHint(pin: string): void {
  try {
    if (pin) {
      localStorage.setItem(KEYS.OWNER_PIN_HINT, pin);
    } else {
      localStorage.removeItem(KEYS.OWNER_PIN_HINT);
    }
  } catch {
    // Ignore storage errors
  }
}

export function loadHubVisibility(): HubVisibilitySettings {
  try {
    const raw = localStorage.getItem(KEYS.VISIBILITY);
    if (!raw) return { ...DEFAULT_HUB_VISIBILITY };
    const parsed = JSON.parse(raw) as Partial<HubVisibilitySettings>;
    return {
      hideAllApps: Boolean(parsed.hideAllApps),
      hideFreeApps: Boolean(parsed.hideFreeApps),
      hidePaidApps: Boolean(parsed.hidePaidApps),
      paidPasscodeHash: typeof parsed.paidPasscodeHash === 'string' ? parsed.paidPasscodeHash : '',
      pinnedAppIds: Array.isArray(parsed.pinnedAppIds)
        ? parsed.pinnedAppIds.filter((id): id is string => typeof id === 'string' && id.trim().length > 0)
        : [],
      supportWhatsappNumber: normalizeWhatsappDigits(
        typeof parsed.supportWhatsappNumber === 'string' ? parsed.supportWhatsappNumber : ''
      ),
      latestApkVersion:
        typeof parsed.latestApkVersion === 'string' ? parsed.latestApkVersion.trim().slice(0, 32) : '',
      latestApkUrl:
        typeof parsed.latestApkUrl === 'string' ? sanitizeApkDownloadUrl(parsed.latestApkUrl) : '',
      latestApkNotes:
        typeof parsed.latestApkNotes === 'string' ? parsed.latestApkNotes.trim().slice(0, 220) : '',
    };
  } catch {
    return { ...DEFAULT_HUB_VISIBILITY };
  }
}

export function saveHubVisibility(settings: HubVisibilitySettings): void {
  localStorage.setItem(KEYS.VISIBILITY, JSON.stringify(settings));
}

const APK_ACK_VERSION_KEY = 'mexi_apk_ack_ver_v1';

export function sanitizeApkDownloadUrl(raw?: string): string {
  const trimmed = (raw || '').trim();
  if (!trimmed || trimmed.length > 500) return '';
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') return '';
    if (!parsed.hostname) return '';
    return parsed.toString();
  } catch {
    return '';
  }
}

export function getInstalledNativeAppVersion(): { versionName: string; versionCode: number } | null {
  if (typeof window === 'undefined' || !window.MexiNative) return null;
  try {
    const rawName =
      typeof window.MexiNative.getAppVersionName === 'function'
        ? String(window.MexiNative.getAppVersionName() || '').trim()
        : '';
    const rawCode =
      typeof window.MexiNative.getAppVersionCode === 'function'
        ? Number(window.MexiNative.getAppVersionCode())
        : 0;
    if (!rawName && (!Number.isFinite(rawCode) || rawCode <= 0)) return null;
    return {
      versionName: rawName,
      versionCode: Number.isFinite(rawCode) && rawCode > 0 ? Math.floor(rawCode) : 0,
    };
  } catch {
    return null;
  }
}

export function compareVersionStrings(a: string, b: string): number {
  const cleanA = a.trim().replace(/^v/i, '');
  const cleanB = b.trim().replace(/^v/i, '');
  if (!cleanA && !cleanB) return 0;
  const partsA = cleanA.split('.').map((p) => Number.parseInt(p.replace(/[^\d]/g, ''), 10) || 0);
  const partsB = cleanB.split('.').map((p) => Number.parseInt(p.replace(/[^\d]/g, ''), 10) || 0);
  const len = Math.max(partsA.length, partsB.length);
  for (let i = 0; i < len; i++) {
    const av = partsA[i] || 0;
    const bv = partsB[i] || 0;
    if (av > bv) return 1;
    if (av < bv) return -1;
  }
  return 0;
}

export function loadAcknowledgedApkVersion(): string {
  try {
    return (localStorage.getItem(APK_ACK_VERSION_KEY) || '').trim();
  } catch {
    return '';
  }
}

export function saveAcknowledgedApkVersion(version: string): void {
  try {
    const clean = version.trim();
    if (clean) {
      localStorage.setItem(APK_ACK_VERSION_KEY, clean);
    } else {
      localStorage.removeItem(APK_ACK_VERSION_KEY);
    }
  } catch {
    // Ignore storage errors
  }
}

export function isApkUpdateAvailable(
  visibility: HubVisibilitySettings,
  acknowledgedVersion?: string
): boolean {
  const latestVer = (visibility.latestApkVersion || '').trim();
  const latestUrl = sanitizeApkDownloadUrl(visibility.latestApkUrl);
  if (!latestVer || !latestUrl) return false;

  const installed = getInstalledNativeAppVersion();
  if (installed) {
    if (/^\d+$/.test(latestVer) && installed.versionCode > 0) {
      return Number.parseInt(latestVer, 10) > installed.versionCode;
    }
    if (installed.versionName) {
      return compareVersionStrings(latestVer, installed.versionName) > 0;
    }
  }

  const ack = (acknowledgedVersion ?? loadAcknowledgedApkVersion()).trim();
  return ack !== latestVer;
}

export function loadHighScore(): number {
  try {
    const raw = localStorage.getItem(KEYS.HIGH_SCORE);
    const val = raw ? Number.parseInt(raw, 10) : 0;
    return Number.isFinite(val) && val > 0 ? val : 0;
  } catch {
    return 0;
  }
}

export function saveHighScore(score: number): void {
  localStorage.setItem(KEYS.HIGH_SCORE, String(score));
}

const USER_AVATAR_COLORS = [
  '#059669',
  '#2563EB',
  '#7C3AED',
  '#DB2777',
  '#D97706',
  '#0891B2',
  '#DC2626',
  '#0D9488',
  '#9333EA',
];

export function getUserAvatarColor(seed: string, isOwner = false): string {
  if (isOwner) return '#4F46E5';
  const clean = seed.trim().toLowerCase() || 'mexi_user';
  let hash = 0;
  for (let i = 0; i < clean.length; i++) {
    hash = (hash * 31 + clean.charCodeAt(i)) >>> 0;
  }
  return USER_AVATAR_COLORS[hash % USER_AVATAR_COLORS.length];
}

export function getProfileAccountKey(email?: string | null, uid?: string | null): string {
  const cleanEmail = (email || '').trim().toLowerCase();
  if (cleanEmail) return cleanEmail;
  const cleanUid = (uid || '').trim();
  return cleanUid || 'guest';
}

export function loadProfile(): UserProfile {
  try {
    const raw = localStorage.getItem(KEYS.PROFILE);
    if (!raw) return DEFAULT_PROFILE;
    const parsed = JSON.parse(raw) as Partial<UserProfile>;
    return {
      name: parsed.name || DEFAULT_PROFILE.name,
      bio: parsed.bio ?? DEFAULT_PROFILE.bio,
      avatarBadge: parsed.avatarBadge || DEFAULT_PROFILE.avatarBadge,
      themeMode: parsed.themeMode || DEFAULT_PROFILE.themeMode,
      avatarDataUrl: typeof parsed.avatarDataUrl === 'string' ? parsed.avatarDataUrl : undefined,
    };
  } catch {
    return DEFAULT_PROFILE;
  }
}

export function saveProfile(profile: UserProfile): void {
  localStorage.setItem(KEYS.PROFILE, JSON.stringify(profile));
}

export function loadProfileForAccount(
  accountKey: string,
  fallbackDisplayName?: string
): UserProfile {
  const cleanKey = accountKey.trim().toLowerCase() || 'guest';
  const cleanFallback = (fallbackDisplayName || '').trim() || 'Member';
  try {
    const raw = localStorage.getItem(KEYS.PROFILES_BY_ACCOUNT);
    if (raw) {
      const parsed = JSON.parse(raw) as Record<string, Partial<UserProfile>>;
      const entry = parsed?.[cleanKey];
      if (entry && typeof entry === 'object') {
        const savedName = typeof entry.name === 'string' ? entry.name.trim() : '';
        return {
          name: savedName && savedName !== 'Alex Rivera' ? savedName : cleanFallback,
          bio: typeof entry.bio === 'string' ? entry.bio : DEFAULT_PROFILE.bio,
          avatarBadge: entry.avatarBadge || DEFAULT_PROFILE.avatarBadge,
          themeMode: entry.themeMode || DEFAULT_PROFILE.themeMode,
          avatarDataUrl:
            typeof entry.avatarDataUrl === 'string' && entry.avatarDataUrl
              ? entry.avatarDataUrl
              : undefined,
        };
      }
    }
  } catch {
    // Ignore parse errors and return account-specific defaults
  }

  return {
    name: cleanFallback,
    bio: DEFAULT_PROFILE.bio,
    avatarBadge: DEFAULT_PROFILE.avatarBadge,
    themeMode: DEFAULT_PROFILE.themeMode,
  };
}

export function saveProfileForAccount(accountKey: string, profile: UserProfile): void {
  const cleanKey = accountKey.trim().toLowerCase() || 'guest';
  let map: Record<string, UserProfile> = {};
  try {
    const raw = localStorage.getItem(KEYS.PROFILES_BY_ACCOUNT);
    if (raw) {
      const parsed = JSON.parse(raw) as Record<string, UserProfile>;
      if (parsed && typeof parsed === 'object') {
        map = parsed;
      }
    }
  } catch {
    map = {};
  }
  map[cleanKey] = profile;
  try {
    localStorage.setItem(KEYS.PROFILES_BY_ACCOUNT, JSON.stringify(map));
  } catch {
    // Retry without custom avatar image if storage quota exceeded
    try {
      map[cleanKey] = { ...profile, avatarDataUrl: undefined };
      localStorage.setItem(KEYS.PROFILES_BY_ACCOUNT, JSON.stringify(map));
    } catch {
      // Ignore storage errors
    }
  }
}

export function clearLegacySharedProfile(): void {
  try {
    localStorage.removeItem(KEYS.PROFILE);
  } catch {
    // Ignore storage errors
  }
}

export interface StoredAuthHint {
  uid: string;
  email: string;
  displayName: string;
  photoURL?: string;
  emailVerified: boolean;
}

const INSTANT_KEYS = {
  AUTH_HINT: 'mexi_auth_hint_v1',
  CLOUD_HUB: 'mexi_cloud_hub_cache_v1',
  COMMUNITY: 'mexi_community_cache_v1',
};

export function loadAuthHint(): StoredAuthHint | null {
  try {
    const raw = localStorage.getItem(INSTANT_KEYS.AUTH_HINT);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<StoredAuthHint>;
    if (!parsed || typeof parsed.uid !== 'string' || !parsed.uid) return null;
    return {
      uid: parsed.uid,
      email: typeof parsed.email === 'string' ? parsed.email : '',
      displayName: typeof parsed.displayName === 'string' ? parsed.displayName : '',
      photoURL: typeof parsed.photoURL === 'string' ? parsed.photoURL : '',
      emailVerified: Boolean(parsed.emailVerified),
    };
  } catch {
    return null;
  }
}

export function saveAuthHint(hint: StoredAuthHint | null): void {
  try {
    if (!hint) {
      localStorage.removeItem(INSTANT_KEYS.AUTH_HINT);
      return;
    }
    localStorage.setItem(INSTANT_KEYS.AUTH_HINT, JSON.stringify(hint));
  } catch {
    // Ignore storage errors
  }
}

export interface CachedCloudHubSnapshot {
  apps: SavedWebsite[];
  appPinHashes: Record<string, string>;
  userAccessGrants: Record<string, UserAccessGrant>;
}

export function loadCloudHubSnapshotCache(): CachedCloudHubSnapshot {
  try {
    const raw = localStorage.getItem(INSTANT_KEYS.CLOUD_HUB);
    if (!raw) return { apps: [], appPinHashes: {}, userAccessGrants: {} };
    const parsed = JSON.parse(raw) as Partial<CachedCloudHubSnapshot>;
    return {
      apps: Array.isArray(parsed.apps) ? parsed.apps : [],
      appPinHashes:
        parsed.appPinHashes && typeof parsed.appPinHashes === 'object' ? parsed.appPinHashes : {},
      userAccessGrants:
        parsed.userAccessGrants && typeof parsed.userAccessGrants === 'object'
          ? parsed.userAccessGrants
          : {},
    };
  } catch {
    return { apps: [], appPinHashes: {}, userAccessGrants: {} };
  }
}

export function saveCloudHubSnapshotCache(snapshot: CachedCloudHubSnapshot): void {
  try {
    localStorage.setItem(INSTANT_KEYS.CLOUD_HUB, JSON.stringify(snapshot));
  } catch {
    // Ignore storage quota errors
  }
}

export interface CachedCommunitySnapshot {
  users: import('../types').CommunityUser[];
  posts: import('../types').CommunityPost[];
  follows: import('../types').CommunityFollow[];
  likes: import('../types').CommunityReaction[];
  saves: import('../types').CommunityReaction[];
}

export function loadCommunitySnapshotCache(): CachedCommunitySnapshot {
  try {
    const raw = localStorage.getItem(INSTANT_KEYS.COMMUNITY);
    if (!raw) return { users: [], posts: [], follows: [], likes: [], saves: [] };
    const parsed = JSON.parse(raw) as Partial<CachedCommunitySnapshot>;
    return {
      users: Array.isArray(parsed.users) ? parsed.users : [],
      posts: Array.isArray(parsed.posts) ? parsed.posts : [],
      follows: Array.isArray(parsed.follows) ? parsed.follows : [],
      likes: Array.isArray(parsed.likes) ? parsed.likes : [],
      saves: Array.isArray(parsed.saves) ? parsed.saves : [],
    };
  } catch {
    return { users: [], posts: [], follows: [], likes: [], saves: [] };
  }
}

export function saveCommunitySnapshotCache(snapshot: CachedCommunitySnapshot): void {
  try {
    localStorage.setItem(INSTANT_KEYS.COMMUNITY, JSON.stringify(snapshot));
  } catch {
    // If base64 post images exceed localStorage quota, cache text/metadata only
    try {
      const compactPosts = snapshot.posts.slice(0, 30).map((p) => ({
        ...p,
        imageDataUrl: undefined,
      }));
      localStorage.setItem(
        INSTANT_KEYS.COMMUNITY,
        JSON.stringify({ ...snapshot, posts: compactPosts })
      );
    } catch {
      // Ignore storage quota errors
    }
  }
}

