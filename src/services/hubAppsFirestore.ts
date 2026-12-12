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
import { AppTier, HubVisibilitySettings, SavedWebsite } from '../types';
import { DEFAULT_HUB_VISIBILITY, normalizeWebsiteUrl } from '../utils/storage';

const COLLECTION_PATH = 'hub_apps';
export const VISIBILITY_DOC_ID = 'hub_visibility_config';
const VISIBILITY_DOC_NAME = 'SYS_VISIBILITY_CONFIG';
const APP_PIN_DOC_PREFIX = 'hub_pin_';
const APP_PIN_DOC_NAME = 'SYS_APP_PIN';

function encodeVisibilityUrl(settings: HubVisibilitySettings): string {
  const hideAll = settings.hideAllApps ? '1' : '0';
  const hideFree = settings.hideFreeApps ? '1' : '0';
  const hidePaid = settings.hidePaidApps ? '1' : '0';
  const pinHash = settings.paidPasscodeHash ? encodeURIComponent(settings.paidPasscodeHash) : '';
  return `https://visibility.mexi.local/?hideAll=${hideAll}&hideFree=${hideFree}&hidePaid=${hidePaid}${pinHash ? `&pinHash=${pinHash}` : ''}`;
}

function decodeVisibilityUrl(rawUrl: string): HubVisibilitySettings {
  try {
    const parsed = new URL(rawUrl);
    return {
      hideAllApps: parsed.searchParams.get('hideAll') === '1',
      hideFreeApps: parsed.searchParams.get('hideFree') === '1',
      hidePaidApps: parsed.searchParams.get('hidePaid') === '1',
      paidPasscodeHash: parsed.searchParams.get('pinHash') || '',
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
    appPinHashes: Record<string, string>
  ) => void,
  onError?: (err: unknown) => void
): () => void {
  const q = query(collection(db, COLLECTION_PATH), limit(200));
  return onSnapshot(
    q,
    (snapshot) => {
      let visibility: HubVisibilitySettings = { ...DEFAULT_HUB_VISIBILITY };
      const appPinHashes: Record<string, string> = {};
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

      onData(apps, visibility, appPinHashes);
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

export async function deleteAppPasscodeFromCloud(appId: string): Promise<void> {
  const cleanAppId = sanitizeHubAppId(appId);
  const pinDocId = getAppPinDocId(cleanAppId);
  const ref = doc(db, COLLECTION_PATH, pinDocId);
  try {
    await deleteDoc(ref);
  } catch {
    // Ignore if PIN doc does not exist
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
