import {
  collection,
  deleteDoc,
  doc,
  limit,
  onSnapshot,
  orderBy,
  query,
  serverTimestamp,
  setDoc,
  Timestamp,
} from 'firebase/firestore';
import { db } from '../firebase';
import {
  CommunityFollow,
  CommunityPost,
  CommunityReaction,
  CommunityUser,
} from '../types';
import { normalizeAccessUsername } from '../utils/storage';

const USERS_COL = 'community_users';
const POSTS_COL = 'community_posts';
const FOLLOWS_COL = 'community_follows';
const LIKES_COL = 'community_likes';
const SAVES_COL = 'community_saves';

function toMillis(raw: unknown): number {
  if (raw instanceof Timestamp) return raw.toMillis();
  if (typeof raw === 'number' && Number.isFinite(raw)) return raw;
  if (
    raw &&
    typeof raw === 'object' &&
    'toMillis' in raw &&
    typeof (raw as { toMillis?: unknown }).toMillis === 'function'
  ) {
    return (raw as { toMillis: () => number }).toMillis();
  }
  return Date.now();
}

function sanitizeDocSegment(raw: string): string {
  return raw.trim().replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 120) || 'item';
}

function normalizeHex(color: string, fallback = '#1E6F2B'): string {
  const clean = color.trim();
  return /^#[0-9a-fA-F]{6}$/.test(clean) ? clean.toUpperCase() : fallback;
}

const MAX_AVATAR_URL_LEN = 150_000;
const AVATAR_RETRY_COOLDOWN_MS = 30_000;
let userAvatarRetryAfter = 0;
let postAvatarRetryAfter = 0;

const SAFE_RASTER_DATA_URL_RE = /^data:image\/(jpeg|jpg|png|webp|gif|avif);base64,/i;

function sanitizeAvatarUrl(raw: unknown): string {
  if (typeof raw !== 'string') return '';
  const clean = raw.trim();
  if (!clean || clean.length > MAX_AVATAR_URL_LEN) return '';
  if (clean.startsWith('https://') || SAFE_RASTER_DATA_URL_RE.test(clean)) {
    return clean;
  }
  return '';
}

export function prepareAvatarForCloud(raw?: string): Promise<string> {
  const clean = (raw || '').trim();
  if (!clean) return Promise.resolve('');
  if (clean.startsWith('https://')) {
    return Promise.resolve(sanitizeAvatarUrl(clean));
  }
  if (!SAFE_RASTER_DATA_URL_RE.test(clean)) {
    return Promise.resolve('');
  }
  if (clean.length <= 36_000) {
    return Promise.resolve(clean);
  }
  return new Promise((resolve) => {
    const img = new Image();
    img.onerror = () => resolve(sanitizeAvatarUrl(clean));
    img.onload = () => {
      try {
        const size = 192;
        const srcW = Math.max(1, img.width);
        const srcH = Math.max(1, img.height);
        const scale = Math.min(size / srcW, size / srcH, 1);
        const width = Math.max(1, Math.round(srcW * scale));
        const height = Math.max(1, Math.round(srcH * scale));
        const canvas = document.createElement('canvas');
        canvas.width = width;
        canvas.height = height;
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          resolve(sanitizeAvatarUrl(clean));
          return;
        }
        ctx.drawImage(img, 0, 0, width, height);
        let quality = 0.78;
        let out = canvas.toDataURL('image/jpeg', quality);
        while (out.length > 60_000 && quality > 0.4) {
          quality -= 0.12;
          out = canvas.toDataURL('image/jpeg', quality);
        }
        resolve(sanitizeAvatarUrl(out));
      } catch {
        resolve(sanitizeAvatarUrl(clean));
      }
    };
    img.src = clean;
  });
}

export function isPermissionDeniedError(err: unknown): boolean {
  const code = (err as { code?: string })?.code || '';
  const msg = err instanceof Error ? err.message.toLowerCase() : '';
  return code === 'permission-denied' || msg.includes('missing or insufficient permissions');
}

export async function upsertCommunityUserProfile(input: {
  uid: string;
  username: string;
  displayName: string;
  avatarColor: string;
  avatarUrl?: string;
  clearAvatar?: boolean;
  bio: string;
}): Promise<void> {
  const uid = sanitizeDocSegment(input.uid);
  const username = normalizeAccessUsername(input.username) || 'mexi_user';
  const displayName = (input.displayName.trim() || username).slice(0, 80);
  const avatarColor = normalizeHex(input.avatarColor);
  const avatarUrl = sanitizeAvatarUrl(input.avatarUrl);
  const bio = input.bio.trim().slice(0, 240);

  const userRef = doc(db, USERS_COL, uid);
  const basePayload = {
    uid,
    username: username.slice(0, 64),
    displayName,
    avatarColor,
    bio,
    updatedAt: serverTimestamp(),
  };

  if (avatarUrl && Date.now() >= userAvatarRetryAfter) {
    try {
      await setDoc(userRef, {
        ...basePayload,
        avatarUrl,
      });
      userAvatarRetryAfter = 0;
      return;
    } catch (err) {
      if (!isPermissionDeniedError(err)) throw err;
      userAvatarRetryAfter = Date.now() + AVATAR_RETRY_COOLDOWN_MS;
    }
  }

  if (input.clearAvatar) {
    await setDoc(userRef, basePayload);
  } else {
    await setDoc(userRef, basePayload, { merge: true });
  }
}

export function subscribeToCommunityFeed(
  onUpdate: (patch: {
    users?: CommunityUser[];
    posts?: CommunityPost[];
    follows?: CommunityFollow[];
    likes?: CommunityReaction[];
    saves?: CommunityReaction[];
    permissionError?: boolean;
  }) => void
): () => void {
  const handleError = (err: unknown) => {
    if (isPermissionDeniedError(err)) {
      onUpdate({ permissionError: true });
    }
  };

  const unsubUsers = onSnapshot(
    query(collection(db, USERS_COL), limit(500)),
    (snap) => {
      const users: CommunityUser[] = [];
      for (const docSnap of snap.docs) {
        const d = docSnap.data();
        const uid = typeof d.uid === 'string' && d.uid ? d.uid : docSnap.id;
        const username = typeof d.username === 'string' ? d.username : '';
        const displayName = typeof d.displayName === 'string' ? d.displayName : username;
        if (!uid || !username) continue;
        const avatarUrl = sanitizeAvatarUrl(d.avatarUrl);
        users.push({
          uid,
          username,
          displayName: displayName || username,
          avatarColor: normalizeHex(typeof d.avatarColor === 'string' ? d.avatarColor : '#1E6F2B'),
          avatarUrl: avatarUrl || undefined,
          bio: typeof d.bio === 'string' ? d.bio : '',
          updatedAt: toMillis(d.updatedAt),
        });
      }
      onUpdate({ users, permissionError: false });
    },
    handleError
  );

  const unsubPosts = onSnapshot(
    query(collection(db, POSTS_COL), orderBy('createdAt', 'desc'), limit(100)),
    (snap) => {
      const posts: CommunityPost[] = [];
      for (const docSnap of snap.docs) {
        const d = docSnap.data();
        const id = typeof d.id === 'string' && d.id ? d.id : docSnap.id;
        const authorUid = typeof d.authorUid === 'string' ? d.authorUid : '';
        const authorUsername = typeof d.authorUsername === 'string' ? d.authorUsername : '';
        const authorName = typeof d.authorName === 'string' ? d.authorName : authorUsername;
        const text = typeof d.text === 'string' ? d.text : '';
        const imageDataUrl = typeof d.imageDataUrl === 'string' ? d.imageDataUrl : '';
        const authorAvatarUrl = sanitizeAvatarUrl(d.authorAvatarUrl);
        if (!id || !authorUid || (!text && !imageDataUrl)) continue;
        posts.push({
          id,
          authorUid,
          authorUsername: authorUsername || 'user',
          authorName: authorName || authorUsername || 'Member',
          authorAvatarColor: normalizeHex(
            typeof d.authorAvatarColor === 'string' ? d.authorAvatarColor : '#1E6F2B'
          ),
          authorAvatarUrl: authorAvatarUrl || undefined,
          text,
          imageDataUrl: imageDataUrl || undefined,
          createdAt: toMillis(d.createdAt),
        });
      }
      onUpdate({ posts, permissionError: false });
    },
    handleError
  );

  const unsubFollows = onSnapshot(
    query(collection(db, FOLLOWS_COL), limit(400)),
    (snap) => {
      const follows: CommunityFollow[] = [];
      for (const docSnap of snap.docs) {
        const d = docSnap.data();
        const id = typeof d.id === 'string' && d.id ? d.id : docSnap.id;
        const followerUid = typeof d.followerUid === 'string' ? d.followerUid : '';
        const targetUid = typeof d.targetUid === 'string' ? d.targetUid : '';
        if (!followerUid || !targetUid || followerUid === targetUid) continue;
        follows.push({
          id,
          followerUid,
          followerUsername: typeof d.followerUsername === 'string' ? d.followerUsername : 'user',
          followerName: typeof d.followerName === 'string' ? d.followerName : 'Member',
          targetUid,
          targetUsername: typeof d.targetUsername === 'string' ? d.targetUsername : 'user',
          targetName: typeof d.targetName === 'string' ? d.targetName : 'Member',
          createdAt: toMillis(d.createdAt),
        });
      }
      onUpdate({ follows, permissionError: false });
    },
    handleError
  );

  const unsubLikes = onSnapshot(
    query(collection(db, LIKES_COL), limit(500)),
    (snap) => {
      const likes: CommunityReaction[] = [];
      for (const docSnap of snap.docs) {
        const d = docSnap.data();
        const postId = typeof d.postId === 'string' ? d.postId : '';
        const uid = typeof d.uid === 'string' ? d.uid : '';
        if (!postId || !uid) continue;
        likes.push({
          id: typeof d.id === 'string' && d.id ? d.id : docSnap.id,
          postId,
          uid,
          createdAt: toMillis(d.createdAt),
        });
      }
      onUpdate({ likes, permissionError: false });
    },
    handleError
  );

  const unsubSaves = onSnapshot(
    query(collection(db, SAVES_COL), limit(500)),
    (snap) => {
      const saves: CommunityReaction[] = [];
      for (const docSnap of snap.docs) {
        const d = docSnap.data();
        const postId = typeof d.postId === 'string' ? d.postId : '';
        const uid = typeof d.uid === 'string' ? d.uid : '';
        if (!postId || !uid) continue;
        saves.push({
          id: typeof d.id === 'string' && d.id ? d.id : docSnap.id,
          postId,
          uid,
          createdAt: toMillis(d.createdAt),
        });
      }
      onUpdate({ saves, permissionError: false });
    },
    handleError
  );

  return () => {
    unsubUsers();
    unsubPosts();
    unsubFollows();
    unsubLikes();
    unsubSaves();
  };
}

export async function publishCommunityPostInCloud(input: {
  authorUid: string;
  authorUsername: string;
  authorName: string;
  authorAvatarColor: string;
  authorAvatarUrl?: string;
  text: string;
  imageDataUrl?: string;
}): Promise<CommunityPost> {
  const cleanText = input.text.trim().slice(0, 500);
  const cleanImg = (input.imageDataUrl || '').trim();
  if (!cleanText && !cleanImg) {
    throw new Error('Add text or a photo before publishing.');
  }
  if (cleanImg.length > 220_000) {
    throw new Error('Image is too large. Please pick a smaller image.');
  }

  const authorUid = sanitizeDocSegment(input.authorUid);
  const id = `post_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
  const authorUsername = (normalizeAccessUsername(input.authorUsername) || 'user').slice(0, 64);
  const authorName = (input.authorName.trim() || authorUsername).slice(0, 80);
  const authorAvatarColor = normalizeHex(input.authorAvatarColor);
  const authorAvatarUrl = sanitizeAvatarUrl(input.authorAvatarUrl);

  const postRef = doc(db, POSTS_COL, id);
  const basePayload = {
    id,
    authorUid,
    authorUsername,
    authorName,
    authorAvatarColor,
    text: cleanText,
    imageDataUrl: cleanImg,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  };

  let wroteWithAvatar = false;
  if (authorAvatarUrl && Date.now() >= postAvatarRetryAfter) {
    try {
      await setDoc(postRef, {
        ...basePayload,
        authorAvatarUrl,
      });
      postAvatarRetryAfter = 0;
      wroteWithAvatar = true;
    } catch (err) {
      if (!isPermissionDeniedError(err)) throw err;
      postAvatarRetryAfter = Date.now() + AVATAR_RETRY_COOLDOWN_MS;
    }
  }

  if (!wroteWithAvatar) {
    await setDoc(postRef, basePayload);
  }

  return {
    id,
    authorUid,
    authorUsername,
    authorName,
    authorAvatarColor,
    authorAvatarUrl: authorAvatarUrl || undefined,
    text: cleanText,
    imageDataUrl: cleanImg || undefined,
    createdAt: Date.now(),
  };
}

export async function deleteCommunityPostFromCloud(postId: string): Promise<void> {
  const cleanId = sanitizeDocSegment(postId);
  await deleteDoc(doc(db, POSTS_COL, cleanId));
}

export async function toggleFollowUserInCloud(input: {
  followerUid: string;
  followerUsername: string;
  followerName: string;
  targetUid: string;
  targetUsername: string;
  targetName: string;
  currentlyFollowing: boolean;
  existingFollowId?: string;
}): Promise<void> {
  const followerUid = sanitizeDocSegment(input.followerUid);
  const targetUid = sanitizeDocSegment(input.targetUid);
  if (!followerUid || !targetUid || followerUid === targetUid) return;

  const followId = `${followerUid}__${targetUid}`;
  if (input.currentlyFollowing) {
    const deleteId = input.existingFollowId ? sanitizeDocSegment(input.existingFollowId) : followId;
    await deleteDoc(doc(db, FOLLOWS_COL, deleteId));
    return;
  }

  const ref = doc(db, FOLLOWS_COL, followId);
  await setDoc(ref, {
    id: followId,
    followerUid,
    followerUsername: (normalizeAccessUsername(input.followerUsername) || 'user').slice(0, 64),
    followerName: (input.followerName.trim() || input.followerUsername || 'Member').slice(0, 80),
    targetUid,
    targetUsername: (normalizeAccessUsername(input.targetUsername) || 'user').slice(0, 64),
    targetName: (input.targetName.trim() || input.targetUsername || 'Member').slice(0, 80),
    createdAt: serverTimestamp(),
  });
}

export async function toggleLikePostInCloud(input: {
  postId: string;
  uid: string;
  currentlyLiked: boolean;
}): Promise<void> {
  const postId = sanitizeDocSegment(input.postId);
  const uid = sanitizeDocSegment(input.uid);
  const likeId = `${postId}__${uid}`;
  const ref = doc(db, LIKES_COL, likeId);
  if (input.currentlyLiked) {
    await deleteDoc(ref);
    return;
  }
  await setDoc(ref, {
    id: likeId,
    postId,
    uid,
    createdAt: serverTimestamp(),
  });
}

export async function toggleSavePostInCloud(input: {
  postId: string;
  uid: string;
  currentlySaved: boolean;
}): Promise<void> {
  const postId = sanitizeDocSegment(input.postId);
  const uid = sanitizeDocSegment(input.uid);
  const saveId = `${postId}__${uid}`;
  const ref = doc(db, SAVES_COL, saveId);
  if (input.currentlySaved) {
    await deleteDoc(ref);
    return;
  }
  await setDoc(ref, {
    id: saveId,
    postId,
    uid,
    createdAt: serverTimestamp(),
  });
}

function compressLoadedImageToDataUrl(img: HTMLImageElement): string {
  const maxWidth = 720;
  const maxHeight = 720;
  let { width, height } = img;
  if (width > maxWidth || height > maxHeight) {
    const ratio = Math.min(maxWidth / width, maxHeight / height);
    width = Math.max(1, Math.round(width * ratio));
    height = Math.max(1, Math.round(height * ratio));
  }

  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    throw new Error('Image processor unavailable.');
  }
  ctx.drawImage(img, 0, 0, width, height);

  let quality = 0.76;
  let dataUrl = canvas.toDataURL('image/jpeg', quality);
  while (dataUrl.length > 180_000 && quality > 0.35) {
    quality -= 0.12;
    dataUrl = canvas.toDataURL('image/jpeg', quality);
  }
  if (dataUrl.length > 210_000) {
    throw new Error('Photo is still too large after compression.');
  }
  return dataUrl;
}

export function compressImageFileToDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error('Could not read selected image.'));
    reader.onload = () => {
      const img = new Image();
      img.onerror = () => reject(new Error('Unsupported image format.'));
      img.onload = () => {
        try {
          resolve(compressLoadedImageToDataUrl(img));
        } catch (err) {
          reject(err);
        }
      };
      img.src = typeof reader.result === 'string' ? reader.result : '';
    };
    reader.readAsDataURL(file);
  });
}

export function compressImageUrlToDataUrl(srcUrl: string): Promise<string> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onerror = () => reject(new Error('Could not prepare selected photo.'));
    img.onload = () => {
      try {
        resolve(compressLoadedImageToDataUrl(img));
      } catch (err) {
        reject(err);
      }
    };
    img.src = srcUrl;
  });
}
