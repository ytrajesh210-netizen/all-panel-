import {
  collection,
  deleteDoc,
  doc,
  limit,
  onSnapshot,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  writeBatch,
} from 'firebase/firestore';
import { db, handleFirestoreError, OperationType } from '../firebase';
import { AppTier, SavedWebsite } from '../types';
import { normalizeWebsiteUrl } from '../utils/storage';

const COLLECTION_PATH = 'hub_apps';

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
  onData: (apps: SavedWebsite[]) => void,
  onError?: (err: unknown) => void
): () => void {
  const q = query(collection(db, COLLECTION_PATH), limit(100));
  return onSnapshot(
    q,
    (snapshot) => {
      const apps: SavedWebsite[] = snapshot.docs
        .map((docSnap) => {
          const data = docSnap.data();
          const name = typeof data.name === 'string' ? data.name.trim() : '';
          const rawUrl = typeof data.url === 'string' ? data.url.trim() : '';
          if (!name || !rawUrl) return null;
          return {
            id: typeof data.id === 'string' && data.id ? data.id : docSnap.id,
            name: name.slice(0, 80),
            url: normalizeWebsiteUrl(rawUrl).slice(0, 500),
            accentColor: normalizeHexColor(
              typeof data.accentColor === 'string' ? data.accentColor : '#7C3AED'
            ),
            tier: data.tier === 'paid' ? ('paid' as AppTier) : ('free' as AppTier),
            isStarter: Boolean(data.isStarter),
          };
        })
        .filter((item): item is SavedWebsite => item !== null);
      onData(apps);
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
