import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  limit,
  onSnapshot,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  writeBatch,
} from 'firebase/firestore';
import { db, handleFirestoreError, OperationType } from '../firebase';
import {
  AccessDurationUnit,
  AppTier,
  DeviceLockClaim,
  HubVisibilitySettings,
  SavedWebsite,
  UserAccessGrant,
} from '../types';
import {
  calculateExpiresAt,
  DEFAULT_HUB_VISIBILITY,
  normalizeAccessUsername,
  normalizeWebsiteUrl,
} from '../utils/storage';

const COLLECTION_PATH = 'hub_apps';
export const VISIBILITY_DOC_ID = 'hub_visibility_config';
const VISIBILITY_DOC_NAME = 'SYS_VISIBILITY_CONFIG';
const APP_PIN_DOC_PREFIX = 'hub_pin_';
const APP_PIN_DOC_NAME = 'SYS_APP_PIN';
const USER_ACCESS_DOC_PREFIX = 'hub_access_';
const USER_ACCESS_DOC_NAME = 'SYS_USER_ACCESS';
const DEVICE_LOCK_DOC_PREFIX = 'hub_lock_';
const DEVICE_LOCK_DOC_NAME = 'SYS_DEVICE_LOCK';

function encodeVisibilityUrl(settings: HubVisibilitySettings): string {
  const hideAll = settings.hideAllApps ? '1' : '0';
  const hideFree = settings.hideFreeApps ? '1' : '0';
  const hidePaid = settings.hidePaidApps ? '1' : '0';
  const pinHash = settings.paidPasscodeHash ? encodeURIComponent(settings.paidPasscodeHash) : '';
  const pinnedList = Array.isArray(settings.pinnedAppIds)
    ? settings.pinnedAppIds.filter(Boolean).join(',')
    : '';
  const pinnedParam = pinnedList ? `&pinned=${encodeURIComponent(pinnedList)}` : '';
  return `https://visibility.mexi.local/?hideAll=${hideAll}&hideFree=${hideFree}&hidePaid=${hidePaid}${pinHash ? `&pinHash=${pinHash}` : ''}${pinnedParam}`;
}

function decodeVisibilityUrl(rawUrl: string): HubVisibilitySettings {
  try {
    const parsed = new URL(rawUrl);
    const rawPinned = parsed.searchParams.get('pinned') || '';
    const pinnedAppIds = rawPinned
      ? rawPinned
          .split(',')
          .map((s) => s.trim())
          .filter(Boolean)
      : [];
    return {
      hideAllApps: parsed.searchParams.get('hideAll') === '1',
      hideFreeApps: parsed.searchParams.get('hideFree') === '1',
      hidePaidApps: parsed.searchParams.get('hidePaid') === '1',
      paidPasscodeHash: parsed.searchParams.get('pinHash') || '',
      pinnedAppIds,
    };
  } catch {
    return { ...DEFAULT_HUB_VISIBILITY };
  }
}

export function getAppPinDocId(appId: string): string {
  return sanitizeHubAppId(`${APP_PIN_DOC_PREFIX}${appId}`);
}

function encodeAppPinUrl(appId: string, pinHash: string): string {
  return `https://pin.mexi.local/?appId=${encodeURIComponent(appId)}&pinHash=${encodeURIComponent(pinHash)}`;
}

function decodeAppPinUrl(rawUrl: string, fallbackDocId: string): { appId: string; pinHash: string } | null {
  try {
    const parsed = new URL(rawUrl);
    const appId =
      parsed.searchParams.get('appId') ||
      (fallbackDocId.startsWith(APP_PIN_DOC_PREFIX)
        ? fallbackDocId.slice(APP_PIN_DOC_PREFIX.length)
        : '');
    const pinHash = parsed.searchParams.get('pinHash') || '';
    if (!appId || !pinHash) return null;
    return { appId, pinHash };
  } catch {
    return null;
  }
}

export function getUserAccessDocId(username: string): string {
  const cleanUser = normalizeAccessUsername(username);
  return sanitizeHubAppId(`${USER_ACCESS_DOC_PREFIX}${cleanUser || 'user'}`);
}

function encodeUserAccessUrl(grant: UserAccessGrant): string {
  const appsParam = grant.appIds.length > 0 ? grant.appIds.join(',') : 'all';
  const pinParam = grant.pinHash ? `&pinHash=${encodeURIComponent(grant.pinHash)}` : '';
  return `https://access.mexi.local/?username=${encodeURIComponent(grant.username)}&expiresAt=${grant.expiresAt}&unit=${encodeURIComponent(grant.durationUnit)}&val=${grant.durationValue}&apps=${encodeURIComponent(appsParam)}${pinParam}`;
}

function decodeUserAccessUrl(rawUrl: string, fallbackDocId: string): UserAccessGrant | null {
  try {
    const parsed = new URL(rawUrl);
    const rawUser =
      parsed.searchParams.get('username') ||
      (fallbackDocId.startsWith(USER_ACCESS_DOC_PREFIX)
        ? fallbackDocId.slice(USER_ACCESS_DOC_PREFIX.length)
        : '');
    const username = normalizeAccessUsername(rawUser);
    const expiresAt = Number(parsed.searchParams.get('expiresAt') || '0');
    const rawUnit = parsed.searchParams.get('unit') || 'days';
    const durationUnit: AccessDurationUnit =
      rawUnit === 'minutes' || rawUnit === 'months' || rawUnit === 'lifetime'
        ? rawUnit
        : 'days';
    const rawVal = Number(
      parsed.searchParams.get('val') || parsed.searchParams.get('days') || '1'
    );
    const appsRaw = (parsed.searchParams.get('apps') || 'all').trim();
    const appIds = appsRaw
      ? appsRaw
          .split(',')
          .map((s) => s.trim())
          .filter(Boolean)
      : ['all'];
    const pinHash = (parsed.searchParams.get('pinHash') || '').trim();
    if (!username || !Number.isFinite(expiresAt) || expiresAt <= 0) return null;
    return {
      username,
      expiresAt,
      durationUnit,
      durationValue: Number.isFinite(rawVal) && rawVal > 0 ? rawVal : 1,
      appIds: appIds.length > 0 ? appIds : ['all'],
      pinHash: pinHash || undefined,
    };
  } catch {
    return null;
  }
}

export function getDeviceLockDocId(username: string, pinHash: string): string {
  const cleanUser = normalizeAccessUsername(username) || 'user';
  const prefix = pinHash.trim().toLowerCase().slice(0, 12) || 'pin';
  return sanitizeHubAppId(`${DEVICE_LOCK_DOC_PREFIX}${cleanUser}_${prefix}`);
}

function encodeDeviceLockUrl(claim: DeviceLockClaim): string {
  return `https://lock.mexi.local/?username=${encodeURIComponent(claim.username)}&pin=${encodeURIComponent(claim.pinHashPrefix)}&deviceId=${encodeURIComponent(claim.deviceId)}&lockedAt=${claim.lockedAt}`;
}

function decodeDeviceLockUrl(rawUrl: string, fallbackDocId: string): DeviceLockClaim | null {
  try {
    const parsed = new URL(rawUrl);
    const username = normalizeAccessUsername(parsed.searchParams.get('username') || '');
    const pinHashPrefix = (parsed.searchParams.get('pin') || '').trim().toLowerCase();
    const deviceId = (parsed.searchParams.get('deviceId') || '').trim();
    const lockedAt = Number(parsed.searchParams.get('lockedAt') || '0');
    if (!username || !deviceId) return null;
    return {
      lockId: fallbackDocId,
      username,
      pinHashPrefix,
      deviceId,
      lockedAt: Number.isFinite(lockedAt) && lockedAt > 0 ? lockedAt : Date.now(),
    };
  } catch {
    return null;
  }
}

export function sanitizeHubAppId(rawId?: string): string {
  const base = (rawId || `app_${Date.now()}`)
    .trim()
    .replace(/[^a-zA-Z0-9_-]/g, '_')
    .slice(0, 120);
  return base || `app_${Date.now()}`;
}

export function normalizeHexColor(color: string): string {
  const clean = color.trim();
  return /^#[0-9a-fA-F]{6}$/.test(clean) ? clean.toUpperCase() : '#7C3AED';
}

export function subscribeToHubApps(
  onData: (
    apps: SavedWebsite[],
    visibility: HubVisibilitySettings,
    appPinHashes: Record<string, string>,
    userAccessGrants: Record<string, UserAccessGrant>,
    deviceLocks: Record<string, DeviceLockClaim>
  ) => void,
  onError?: (err: unknown) => void
): () => void {
  const q = query(collection(db, COLLECTION_PATH), limit(200));
  return onSnapshot(
    q,
    (snapshot) => {
      let visibility: HubVisibilitySettings = { ...DEFAULT_HUB_VISIBILITY };
      const appPinHashes: Record<string, string> = {};
      const userAccessGrants: Record<string, UserAccessGrant> = {};
      const deviceLocks: Record<string, DeviceLockClaim> = {};
      const apps: SavedWebsite[] = [];

      for (const docSnap of snapshot.docs) {
        const data = docSnap.data();
        const id = typeof data.id === 'string' && data.id ? data.id : docSnap.id;
        const name = typeof data.name === 'string' ? data.name.trim() : '';
        const rawUrl = typeof data.url === 'string' ? data.url.trim() : '';

        if (docSnap.id === VISIBILITY_DOC_ID || id === VISIBILITY_DOC_ID || name === VISIBILITY_DOC_NAME) {
          visibility = decodeVisibilityUrl(rawUrl);
          continue;
        }

        if (
          docSnap.id.startsWith(APP_PIN_DOC_PREFIX) ||
          id.startsWith(APP_PIN_DOC_PREFIX) ||
          name === APP_PIN_DOC_NAME
        ) {
          const decoded = decodeAppPinUrl(rawUrl, id);
          if (decoded) {
            appPinHashes[decoded.appId] = decoded.pinHash;
          }
          continue;
        }

        if (
          docSnap.id.startsWith(USER_ACCESS_DOC_PREFIX) ||
          id.startsWith(USER_ACCESS_DOC_PREFIX) ||
          name === USER_ACCESS_DOC_NAME
        ) {
          const decodedGrant = decodeUserAccessUrl(rawUrl, id);
          if (decodedGrant) {
            userAccessGrants[decodedGrant.username] = decodedGrant;
          }
          continue;
        }

        if (
          docSnap.id.startsWith(DEVICE_LOCK_DOC_PREFIX) ||
          id.startsWith(DEVICE_LOCK_DOC_PREFIX) ||
          name === DEVICE_LOCK_DOC_NAME
        ) {
          const decodedClaim = decodeDeviceLockUrl(rawUrl, docSnap.id);
          if (decodedClaim) {
            deviceLocks[decodedClaim.lockId] = decodedClaim;
          }
          continue;
        }

        if (!name || !rawUrl) continue;
        apps.push({
          id,
          name: name.slice(0, 80),
          url: normalizeWebsiteUrl(rawUrl).slice(0, 500),
          accentColor: normalizeHexColor(
            typeof data.accentColor === 'string' ? data.accentColor : '#7C3AED'
          ),
          tier: data.tier === 'paid' ? ('paid' as AppTier) : ('free' as AppTier),
          isStarter: Boolean(data.isStarter),
        });
      }

      onData(apps, visibility, appPinHashes, userAccessGrants, deviceLocks);
    },
    (error) => {
      const code = (error as { code?: string })?.code || '';
      if (code !== 'permission-denied') {
        console.warn('Firestore hub_apps listener fallback:', error);
      }
      onError?.(error);
    }
  );
}

export async function saveAppPasscodeInCloud(appId: string, pinHash: string): Promise<void> {
  const cleanAppId = sanitizeHubAppId(appId);
  const pinDocId = getAppPinDocId(cleanAppId);
  const ref = doc(db, COLLECTION_PATH, pinDocId);
  const url = encodeAppPinUrl(cleanAppId, pinHash);
  try {
    const snap = await getDoc(ref);
    if (snap.exists()) {
      await updateDoc(ref, {
        url,
        updatedAt: serverTimestamp(),
      });
    } else {
      await setDoc(ref, {
        id: pinDocId,
        name: APP_PIN_DOC_NAME,
        url,
        accentColor: '#000000',
        tier: 'free',
        isStarter: true,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `${COLLECTION_PATH}/${pinDocId}`);
  }
}

export async function deleteAppPasscodeFromCloud(appId: string): Promise<string> {
  const revokedHash = `revoked_${Date.now()}`;
  await saveAppPasscodeInCloud(appId, revokedHash);
  return revokedHash;
}

export async function grantUserAccessInCloud(input: {
  username: string;
  unit: AccessDurationUnit;
  value: number;
  appIds: string[];
  pinHash?: string;
  baseTime?: number;
}): Promise<UserAccessGrant> {
  const cleanUsername = normalizeAccessUsername(input.username);
  if (!cleanUsername) {
    throw new Error('Invalid username');
  }
  const safeValue = input.unit === 'lifetime' ? 1 : Math.max(1, Math.round(input.value || 1));
  const expiresAt = calculateExpiresAt(input.unit, safeValue, input.baseTime ?? Date.now());
  const normalizedAppIds = input.appIds.length > 0 ? input.appIds : ['all'];
  const cleanPinHash = input.pinHash?.trim() || undefined;
  const grant: UserAccessGrant = {
    username: cleanUsername,
    expiresAt,
    durationUnit: input.unit,
    durationValue: safeValue,
    appIds: normalizedAppIds,
    pinHash: cleanPinHash,
  };

  const docId = getUserAccessDocId(cleanUsername);
  const ref = doc(db, COLLECTION_PATH, docId);
  const url = encodeUserAccessUrl(grant);

  try {
    const snap = await getDoc(ref);
    if (snap.exists()) {
      await updateDoc(ref, {
        url,
        updatedAt: serverTimestamp(),
      });
    } else {
      await setDoc(ref, {
        id: docId,
        name: USER_ACCESS_DOC_NAME,
        url,
        accentColor: '#10B981',
        tier: 'paid',
        isStarter: true,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }
    return grant;
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `${COLLECTION_PATH}/${docId}`);
  }
}

export async function updateUserAccessPinInCloud(
  grant: UserAccessGrant,
  nextPinHash: string
): Promise<UserAccessGrant> {
  const cleanUsername = normalizeAccessUsername(grant.username);
  const updated: UserAccessGrant = {
    ...grant,
    username: cleanUsername,
    pinHash: nextPinHash.trim() || undefined,
  };
  const docId = getUserAccessDocId(cleanUsername);
  const ref = doc(db, COLLECTION_PATH, docId);
  const url = encodeUserAccessUrl(updated);
  try {
    await updateDoc(ref, {
      url,
      updatedAt: serverTimestamp(),
    });
    return updated;
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `${COLLECTION_PATH}/${docId}`);
  }
}

export async function claimPasscodeDeviceInCloud(
  username: string,
  pinHash: string,
  deviceId: string
): Promise<{ ok: true; claim: DeviceLockClaim } | { ok: false; reason: 'other_device' | 'permission_denied' | 'error' }> {
  const cleanUser = normalizeAccessUsername(username);
  const cleanPinPrefix = pinHash.trim().toLowerCase().slice(0, 12);
  if (!cleanUser || !cleanPinPrefix || !deviceId.trim()) {
    return { ok: false, reason: 'error' };
  }
  const lockId = getDeviceLockDocId(cleanUser, pinHash);
  const ref = doc(db, COLLECTION_PATH, lockId);
  const nextClaim: DeviceLockClaim = {
    lockId,
    username: cleanUser,
    pinHashPrefix: cleanPinPrefix,
    deviceId: deviceId.trim(),
    lockedAt: Date.now(),
  };

  try {
    const snap = await getDoc(ref);
    if (snap.exists()) {
      const data = snap.data();
      const existing = decodeDeviceLockUrl(
        typeof data?.url === 'string' ? data.url : '',
        lockId
      );
      if (existing && existing.deviceId !== nextClaim.deviceId) {
        return { ok: false, reason: 'other_device' };
      }
      return { ok: true, claim: existing || nextClaim };
    }

    await setDoc(ref, {
      id: lockId,
      name: DEVICE_LOCK_DOC_NAME,
      url: encodeDeviceLockUrl(nextClaim),
      accentColor: '#EF4444',
      tier: 'paid',
      isStarter: true,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    return { ok: true, claim: nextClaim };
  } catch (error) {
    const code = (error as { code?: string })?.code || '';
    const msg = error instanceof Error ? error.message.toLowerCase() : '';
    if (code === 'permission-denied' || msg.includes('permission')) {
      return { ok: false, reason: 'permission_denied' };
    }
    return { ok: false, reason: 'error' };
  }
}

export async function resetUserDeviceLockInCloud(
  username: string,
  pinHash?: string
): Promise<void> {
  if (!pinHash || pinHash.startsWith('revoked_')) return;
  const lockId = getDeviceLockDocId(username, pinHash);
  const ref = doc(db, COLLECTION_PATH, lockId);
  try {
    await deleteDoc(ref);
  } catch {
    // Ignore if lock doc does not exist
  }
}

export async function revokeUserAccessFromCloud(username: string): Promise<void> {
  const cleanUsername = normalizeAccessUsername(username);
  if (!cleanUsername) return;
  const docId = getUserAccessDocId(cleanUsername);
  const ref = doc(db, COLLECTION_PATH, docId);
  try {
    await deleteDoc(ref);
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, `${COLLECTION_PATH}/${docId}`);
  }
}

export async function saveHubVisibilityInCloud(settings: HubVisibilitySettings): Promise<void> {
  const ref = doc(db, COLLECTION_PATH, VISIBILITY_DOC_ID);
  const url = encodeVisibilityUrl(settings);
  try {
    const snap = await getDoc(ref);
    if (snap.exists()) {
      await updateDoc(ref, {
        url,
        updatedAt: serverTimestamp(),
      });
    } else {
      await setDoc(ref, {
        id: VISIBILITY_DOC_ID,
        name: VISIBILITY_DOC_NAME,
        url,
        accentColor: '#000000',
        tier: 'free',
        isStarter: true,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `${COLLECTION_PATH}/${VISIBILITY_DOC_ID}`);
  }
}

export async function createHubAppInCloud(input: {
  id?: string;
  name: string;
  url: string;
  accentColor: string;
  tier: AppTier;
  isStarter?: boolean;
}): Promise<SavedWebsite> {
  const id = sanitizeHubAppId(input.id);
  const name = input.name.trim().slice(0, 80);
  const url = normalizeWebsiteUrl(input.url).slice(0, 500);
  const accentColor = normalizeHexColor(input.accentColor);
  const tier: AppTier = input.tier === 'paid' ? 'paid' : 'free';
  const isStarter = Boolean(input.isStarter);

  const ref = doc(db, COLLECTION_PATH, id);
  try {
    await setDoc(ref, {
      id,
      name,
      url,
      accentColor,
      tier,
      isStarter,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    return { id, name, url, accentColor, tier, isStarter };
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, `${COLLECTION_PATH}/${id}`);
  }
}

export async function updateHubAppInCloud(
  id: string,
  updates: {
    name: string;
    url: string;
    accentColor: string;
    tier: AppTier;
    isStarter?: boolean;
  }
): Promise<void> {
  const cleanId = sanitizeHubAppId(id);
  const ref = doc(db, COLLECTION_PATH, cleanId);
  try {
    await updateDoc(ref, {
      name: updates.name.trim().slice(0, 80),
      url: normalizeWebsiteUrl(updates.url).slice(0, 500),
      accentColor: normalizeHexColor(updates.accentColor),
      tier: updates.tier === 'paid' ? 'paid' : 'free',
      isStarter: Boolean(updates.isStarter),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `${COLLECTION_PATH}/${cleanId}`);
  }
}

export async function deleteHubAppFromCloud(id: string): Promise<void> {
  const cleanId = sanitizeHubAppId(id);
  const ref = doc(db, COLLECTION_PATH, cleanId);
  try {
    await deleteDoc(ref);
    const pinRef = doc(db, COLLECTION_PATH, getAppPinDocId(cleanId));
    await deleteDoc(pinRef).catch(() => undefined);
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, `${COLLECTION_PATH}/${cleanId}`);
  }
}

export async function seedStarterAppsToCloud(
  apps: SavedWebsite[],
  existingIds: Set<string> = new Set()
): Promise<number> {
  const missing = apps.filter((app) => !existingIds.has(sanitizeHubAppId(app.id)));
  if (missing.length === 0) return 0;
  const batch = writeBatch(db);
  for (const app of missing.slice(0, 20)) {
    const id = sanitizeHubAppId(app.id);
    const ref = doc(db, COLLECTION_PATH, id);
    batch.set(ref, {
      id,
      name: app.name.trim().slice(0, 80),
      url: normalizeWebsiteUrl(app.url).slice(0, 500),
      accentColor: normalizeHexColor(app.accentColor),
      tier: app.tier === 'paid' ? 'paid' : 'free',
      isStarter: true,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  }
  try {
    await batch.commit();
    return missing.length;
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, COLLECTION_PATH);
  }
}
