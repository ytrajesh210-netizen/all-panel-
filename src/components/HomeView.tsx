import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  BadgeCheck,
  Bookmark,
  Check,
  Heart,
  ImagePlus,
  Loader2,
  Plus,
  RefreshCw,
  Send,
  Share2,
  Trash2,
  X,
} from 'lucide-react';
import {
  CommunityFollow,
  CommunityPost,
  CommunityReaction,
  CommunityUser,
} from '../types';
import {
  compressImageFileToDataUrl,
  compressImageUrlToDataUrl,
  isPermissionDeniedError,
} from '../services/communityFirestore';
import { normalizeAccessUsername } from '../utils/storage';
import feedCoupeImg from '../assets/images/dk_night_coupe_1797246154864.jpg';
import feedStudioImg from '../assets/images/dk_studio_glow_1797246154750.jpg';
import presetSneakerImg from '../assets/images/preset_sneaker_track_1797242418341.jpg';
import presetWorkspaceImg from '../assets/images/preset_dark_workspace_1797242419205.jpg';
import presetSkylineImg from '../assets/images/preset_city_skyline_1797242419107.jpg';

const PRESET_FEED_PHOTOS: Array<{ id: string; src: string; label: string }> = [
  { id: 'sneaker', src: presetSneakerImg, label: 'Track runner' },
  { id: 'workspace', src: presetWorkspaceImg, label: 'Studio desk' },
  { id: 'skyline', src: presetSkylineImg, label: 'Night skyline' },
];

const SHOWCASE_REACTIONS_KEY = 'mexi_showcase_reactions_v1';

interface ShowcasePost extends CommunityPost {
  isOfficialShowcase?: boolean;
  displayDateLabel?: string;
}

const OFFICIAL_SHOWCASE_POSTS: ShowcasePost[] = [
  {
    id: 'official_dk_coupe',
    authorUid: 'dk_official_showcase',
    authorUsername: 'dk_official',
    authorName: 'DK Official',
    authorAvatarColor: '#5458F7',
    text: 'Midnight city drive under neon lights. Share your photos and updates with the community.',
    imageDataUrl: feedCoupeImg,
    createdAt: Date.now() - 3 * 60 * 60 * 1000,
    isOfficialShowcase: true,
    displayDateLabel: 'DK Official',
  },
  {
    id: 'official_dk_studio',
    authorUid: 'dk_official_showcase',
    authorUsername: 'dk_official',
    authorName: 'DK Official',
    authorAvatarColor: '#059669',
    text: 'Clean desk setups & daily visual drops. Tap + Post anytime to upload a photo.',
    imageDataUrl: feedStudioImg,
    createdAt: Date.now() - 8 * 60 * 60 * 1000,
    isOfficialShowcase: true,
    displayDateLabel: 'DK Official',
  },
];

function loadLocalShowcaseReactions(): { likes: string[]; saves: string[] } {
  try {
    const raw = localStorage.getItem(SHOWCASE_REACTIONS_KEY);
    if (!raw) return { likes: [], saves: [] };
    const parsed = JSON.parse(raw) as { likes?: unknown; saves?: unknown };
    return {
      likes: Array.isArray(parsed.likes) ? parsed.likes.filter((v): v is string => typeof v === 'string') : [],
      saves: Array.isArray(parsed.saves) ? parsed.saves.filter((v): v is string => typeof v === 'string') : [],
    };
  } catch {
    return { likes: [], saves: [] };
  }
}

function saveLocalShowcaseReactions(next: { likes: string[]; saves: string[] }): void {
  try {
    localStorage.setItem(SHOWCASE_REACTIONS_KEY, JSON.stringify(next));
  } catch {
    // ignore storage quota errors
  }
}

interface HomeViewProps {
  currentUid: string;
  currentUsername: string;
  currentDisplayName: string;
  currentAvatarColor: string;
  currentAvatarUrl?: string;
  isOwner: boolean;
  users?: CommunityUser[];
  posts: CommunityPost[];
  follows: CommunityFollow[];
  likes: CommunityReaction[];
  saves: CommunityReaction[];
  permissionError: boolean;
  onPublishPost: (input: { text: string; imageDataUrl?: string }) => Promise<void>;
  onDeletePost: (postId: string) => Promise<void>;
  onToggleFollow: (target: {
    uid: string;
    username: string;
    displayName: string;
  }) => Promise<void>;
  onToggleLike: (postId: string) => Promise<void>;
  onToggleSave: (postId: string) => Promise<void>;
  onOpenProfileTab?: () => void;
}

function formatRelativeTime(ms: number): string {
  const diffSec = Math.max(0, Math.floor((Date.now() - ms) / 1000));
  if (diffSec < 60) return 'Just now';
  const diffMin = Math.floor(diffSec / 60);
  if (diffMin < 60) return `${diffMin}m ago`;
  const diffHr = Math.floor(diffMin / 60);
  if (diffHr < 24) return `${diffHr}h ago`;
  const diffDay = Math.floor(diffHr / 24);
  if (diffDay < 7) return `${diffDay}d ago`;
  return new Date(ms).toLocaleDateString();
}

export const HomeView: React.FC<HomeViewProps> = ({
  currentUid,
  currentUsername,
  currentDisplayName,
  currentAvatarColor,
  currentAvatarUrl = '',
  isOwner,
  users = [],
  posts,
  follows,
  likes,
  saves,
  permissionError,
  onPublishPost,
  onDeletePost,
  onToggleFollow,
  onToggleLike,
  onToggleSave,
  onOpenProfileTab,
}) => {
  const [composerOpen, setComposerOpen] = useState(false);
  const [postText, setPostText] = useState('');
  const [postImage, setPostImage] = useState<string | undefined>(undefined);
  const [selectedPresetId, setSelectedPresetId] = useState<string | null>(null);
  const [imageProcessing, setImageProcessing] = useState(false);
  const [publishing, setPublishing] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [previewImage, setPreviewImage] = useState<{ src: string; alt: string } | null>(null);
  const [sharedPostId, setSharedPostId] = useState<string | null>(null);
  const [showcaseReactions, setShowcaseReactions] = useState(() => loadLocalShowcaseReactions());
  const [busyFollowUid, setBusyFollowUid] = useState<string | null>(null);
  const [busyPostId, setBusyPostId] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [quickAvatarError, setQuickAvatarError] = useState(false);
  const [brokenAvatarMap, setBrokenAvatarMap] = useState<Record<string, boolean>>({});
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    setQuickAvatarError(false);
  }, [currentAvatarUrl]);

  const cleanMyUsername = normalizeAccessUsername(currentUsername);

  const userByUid = useMemo(() => {
    const map = new Map<string, CommunityUser>();
    for (const u of users) {
      map.set(u.uid, u);
    }
    return map;
  }, [users]);

  const userByUsername = useMemo(() => {
    const map = new Map<string, CommunityUser>();
    for (const u of users) {
      const key = normalizeAccessUsername(u.username);
      if (key) map.set(key, u);
    }
    return map;
  }, [users]);

  const followingUidSet = useMemo(() => {
    const set = new Set<string>();
    for (const f of follows) {
      if (f.followerUid === currentUid || (cleanMyUsername && f.followerUsername === cleanMyUsername)) {
        set.add(f.targetUid);
      }
    }
    return set;
  }, [follows, currentUid, cleanMyUsername]);

  const followingUsernameSet = useMemo(() => {
    const set = new Set<string>();
    for (const f of follows) {
      if (f.followerUid === currentUid || (cleanMyUsername && f.followerUsername === cleanMyUsername)) {
        set.add(normalizeAccessUsername(f.targetUsername));
      }
    }
    return set;
  }, [follows, currentUid, cleanMyUsername]);

  const followerUidSet = useMemo(() => {
    const set = new Set<string>();
    for (const f of follows) {
      if (f.targetUid === currentUid || (cleanMyUsername && f.targetUsername === cleanMyUsername)) {
        set.add(f.followerUid);
      }
    }
    return set;
  }, [follows, currentUid, cleanMyUsername]);

  const followerUsernameSet = useMemo(() => {
    const set = new Set<string>();
    for (const f of follows) {
      if (f.targetUid === currentUid || (cleanMyUsername && f.targetUsername === cleanMyUsername)) {
        set.add(normalizeAccessUsername(f.followerUsername));
      }
    }
    return set;
  }, [follows, currentUid, cleanMyUsername]);

  const isFollowingMember = (uid: string, username: string) => {
    const uname = normalizeAccessUsername(username);
    return followingUidSet.has(uid) || (Boolean(uname) && followingUsernameSet.has(uname));
  };

  const isFollowerMember = (uid: string, username: string) => {
    const uname = normalizeAccessUsername(username);
    return followerUidSet.has(uid) || (Boolean(uname) && followerUsernameSet.has(uname));
  };

  const likedPostIds = useMemo(() => {
    const set = new Set<string>();
    for (const l of likes) {
      if (l.uid === currentUid) set.add(l.postId);
    }
    return set;
  }, [likes, currentUid]);

  const savedPostIds = useMemo(() => {
    const set = new Set<string>();
    for (const s of saves) {
      if (s.uid === currentUid) set.add(s.postId);
    }
    return set;
  }, [saves, currentUid]);

  const likeCountMap = useMemo(() => {
    const map: Record<string, number> = {};
    for (const l of likes) {
      map[l.postId] = (map[l.postId] || 0) + 1;
    }
    return map;
  }, [likes]);

  const saveCountMap = useMemo(() => {
    const map: Record<string, number> = {};
    for (const s of saves) {
      map[s.postId] = (map[s.postId] || 0) + 1;
    }
    return map;
  }, [saves]);

  const visiblePosts: ShowcasePost[] = useMemo(
    () => [...posts, ...OFFICIAL_SHOWCASE_POSTS],
    [posts]
  );

  const handleSelectPhoto = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setImageProcessing(true);
    setErrorMsg(null);
    try {
      const compressed = await compressImageFileToDataUrl(file);
      setSelectedPresetId(null);
      setPostImage(compressed);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Could not attach image.');
    } finally {
      setImageProcessing(false);
      e.target.value = '';
    }
  };

  const handleSelectPresetPhoto = async (preset: { id: string; src: string }) => {
    setImageProcessing(true);
    setErrorMsg(null);
    try {
      const compressed = await compressImageUrlToDataUrl(preset.src);
      setSelectedPresetId(preset.id);
      setPostImage(compressed);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Could not prepare photo.');
    } finally {
      setImageProcessing(false);
    }
  };

  const handlePublish = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!postText.trim() && !postImage) return;
    setPublishing(true);
    setErrorMsg(null);
    try {
      await onPublishPost({ text: postText, imageDataUrl: postImage });
      setPostText('');
      setPostImage(undefined);
      setSelectedPresetId(null);
      setComposerOpen(false);
    } catch (err) {
      if (isPermissionDeniedError(err)) {
        setErrorMsg(
          'Publish updated firestore.rules in Firebase Console to enable posting.'
        );
      } else {
        setErrorMsg(err instanceof Error ? err.message : 'Failed to publish post.');
      }
    } finally {
      setPublishing(false);
    }
  };

  const handleFollowAction = async (target: {
    uid: string;
    username: string;
    displayName: string;
  }) => {
    setBusyFollowUid(target.uid);
    setErrorMsg(null);
    try {
      await onToggleFollow(target);
    } catch (err) {
      if (isPermissionDeniedError(err)) {
        setErrorMsg('Publish updated firestore.rules in Firebase Console to follow users.');
      }
    } finally {
      setBusyFollowUid(null);
    }
  };

  const handleLikeAction = async (postId: string) => {
    setBusyPostId(postId);
    try {
      await onToggleLike(postId);
    } catch (err) {
      if (isPermissionDeniedError(err)) {
        setErrorMsg('Publish updated firestore.rules in Firebase Console to like posts.');
      }
    } finally {
      setBusyPostId(null);
    }
  };

  const handleSaveAction = async (postId: string) => {
    setBusyPostId(postId);
    try {
      await onToggleSave(postId);
    } catch (err) {
      if (isPermissionDeniedError(err)) {
        setErrorMsg('Publish updated firestore.rules in Firebase Console to save posts.');
      }
    } finally {
      setBusyPostId(null);
    }
  };

  const handleDeleteAction = async (postId: string) => {
    setBusyPostId(postId);
    try {
      await onDeletePost(postId);
    } catch (err) {
      if (isPermissionDeniedError(err)) {
        setErrorMsg('Publish updated firestore.rules in Firebase Console to delete posts.');
      }
    } finally {
      setBusyPostId(null);
    }
  };

  const handleRefreshFeed = () => {
    setRefreshing(true);
    window.setTimeout(() => setRefreshing(false), 600);
  };

  const handleToggleShowcaseReaction = (kind: 'likes' | 'saves', postId: string) => {
    setShowcaseReactions((prev) => {
      const exists = prev[kind].includes(postId);
      const next = {
        ...prev,
        [kind]: exists ? prev[kind].filter((id) => id !== postId) : [...prev[kind], postId],
      };
      saveLocalShowcaseReactions(next);
      return next;
    });
  };

  const handleSharePost = async (post: ShowcasePost) => {
    const shareText = `${post.authorName} (@${post.authorUsername}): ${post.text || 'Photo update on DK Official Feed'}`;
    try {
      if (navigator.share) {
        await navigator.share({
          title: `${post.authorName} — DK Official Feed`,
          text: shareText,
        });
      } else if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(shareText);
      }
      setSharedPostId(post.id);
      window.setTimeout(() => {
        setSharedPostId((prev) => (prev === post.id ? null : prev));
      }, 1500);
    } catch {
      // ignore cancelled native share sheet
    }
  };

  return (
    <div className="flex flex-col h-full bg-[#F6F7FB] dark:bg-[#0A0C10]">
      {/* Header matching video layout: Title + Subtitle on left, Refresh + + Post on right */}
      <div className="px-4 pt-4 pb-2.5 flex items-center justify-between gap-2.5 shrink-0">
        <div className="min-w-0">
          <h2 className="text-lg font-bold tracking-tight text-slate-900 dark:text-white truncate">
            DK Official Feed
          </h2>
          <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
            Photos &amp; live community updates
          </p>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={handleRefreshFeed}
            aria-label="Refresh Feed"
            className="w-11 h-11 rounded-full bg-white dark:bg-[#111622] border border-slate-200/80 dark:border-[#1E2638] text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white flex items-center justify-center transition-colors cursor-pointer"
          >
            <RefreshCw className={`w-4 h-4 ${refreshing ? 'animate-spin text-[#5458F7]' : ''}`} />
          </button>

          <button
            type="button"
            onClick={() => {
              setErrorMsg(null);
              setComposerOpen(true);
            }}
            className="min-h-[44px] px-4 rounded-xl bg-[#5458F7] hover:bg-[#494DE8] text-white text-xs font-semibold inline-flex items-center gap-1.5 shrink-0 transition-colors cursor-pointer whitespace-nowrap"
          >
            <Plus className="w-4 h-4" />
            Post
          </button>
        </div>
      </div>

      {/* Scrollable Feed Body */}
      <div className="flex-1 overflow-y-auto px-4 pb-6 space-y-3.5">
        {(permissionError || errorMsg) && (
          <div className="rounded-xl bg-amber-500/10 border border-amber-500/30 px-3.5 py-2.5 text-xs text-amber-400 leading-relaxed">
            {errorMsg ||
              'Community feed sync requires publishing the updated firestore.rules in Firebase Console.'}
          </div>
        )}

        {/* Quick Post Trigger Card */}
        <div className="rounded-2xl bg-white dark:bg-[#111622] border border-slate-200/80 dark:border-[#1E2638] p-3 flex items-center gap-3">
            <button
              type="button"
              onClick={() => onOpenProfileTab?.()}
              aria-label="Open Profile"
              className="w-10 h-10 rounded-full overflow-hidden flex items-center justify-center text-white text-sm font-bold shrink-0 cursor-pointer"
              style={{ backgroundColor: currentAvatarColor }}
            >
              {currentAvatarUrl && !quickAvatarError ? (
                <img
                  src={currentAvatarUrl}
                  alt={currentDisplayName}
                  referrerPolicy="no-referrer"
                  onError={() => setQuickAvatarError(true)}
                  className="w-full h-full object-cover"
                />
              ) : (
                currentDisplayName.charAt(0).toUpperCase() || 'M'
              )}
            </button>
            <button
              type="button"
              onClick={() => {
                setErrorMsg(null);
                setComposerOpen(true);
              }}
              className="flex-1 min-h-[42px] px-3.5 rounded-xl bg-slate-100 dark:bg-[#0A0C10] border border-slate-200 dark:border-[#242B3D] text-left text-xs text-slate-500 dark:text-slate-400 hover:border-indigo-500/40 transition-colors truncate cursor-pointer"
            >
              Share a photo or update as @{currentUsername}...
            </button>
            <button
              type="button"
              onClick={() => {
                setErrorMsg(null);
                setComposerOpen(true);
              }}
              aria-label="Add Photo Post"
              className="min-w-[42px] min-h-[42px] rounded-xl bg-indigo-500/15 text-indigo-400 hover:bg-indigo-500/25 flex items-center justify-center shrink-0 transition-colors cursor-pointer"
            >
              <ImagePlus className="w-4 h-4" />
            </button>
          </div>

        {visiblePosts.length === 0 ? (
          <div className="py-12 flex flex-col items-center justify-center text-center">
            <div className="w-12 h-12 rounded-full bg-slate-200/80 dark:bg-[#171E2C] text-slate-500 dark:text-slate-400 flex items-center justify-center">
              <ImagePlus className="w-5 h-5" />
            </div>
            <div className="mt-3 text-sm font-bold text-slate-900 dark:text-white">
              No Community Posts Yet
            </div>
            <p className="mt-1 text-xs text-slate-500 dark:text-slate-400 max-w-[260px]">
              Be the first to share a photo or update to the community feed.
            </p>
            <button
              type="button"
              onClick={() => setComposerOpen(true)}
              className="mt-4 min-h-[44px] px-4 rounded-xl bg-[#5458F7] hover:bg-[#494DE8] text-white text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
            >
              <Plus className="w-4 h-4" />
              Create First Post
            </button>
          </div>
        ) : (
          <div className="space-y-3">
            {visiblePosts.map((post) => {
              const isShowcase = Boolean(post.isOfficialShowcase);
              const isMine = !isShowcase && post.authorUid === currentUid;
              const canDelete = !isShowcase && (isMine || isOwner);
              const isFollowingAuthor = !isShowcase && isFollowingMember(post.authorUid, post.authorUsername);
              const followsMe = !isShowcase && isFollowerMember(post.authorUid, post.authorUsername);
              const isFriend = isFollowingAuthor && followsMe;
              const liked = isShowcase
                ? showcaseReactions.likes.includes(post.id)
                : likedPostIds.has(post.id);
              const saved = isShowcase
                ? showcaseReactions.saves.includes(post.id)
                : savedPostIds.has(post.id);
              const likeCount = isShowcase ? (liked ? 1 : 0) : likeCountMap[post.id] || 0;
              const saveCount = isShowcase ? (saved ? 1 : 0) : saveCountMap[post.id] || 0;
              const sharedNow = sharedPostId === post.id;

              const postUsernameKey = normalizeAccessUsername(post.authorUsername);
              const isAvatarMine =
                !isShowcase &&
                (post.authorUid === currentUid ||
                  (Boolean(cleanMyUsername) && postUsernameKey === cleanMyUsername));
              const matchedAuthor = !isShowcase
                ? userByUid.get(post.authorUid) ||
                  (postUsernameKey ? userByUsername.get(postUsernameKey) : undefined)
                : undefined;
              const resolvedPostAvatarUrl =
                (isAvatarMine ? currentAvatarUrl : '') ||
                matchedAuthor?.avatarUrl ||
                post.authorAvatarUrl ||
                '';
              const resolvedPostAvatarColor =
                (isAvatarMine ? currentAvatarColor : '') ||
                matchedAuthor?.avatarColor ||
                post.authorAvatarColor ||
                '#5458F7';
              const avatarErrorKey = `${post.id}::${resolvedPostAvatarUrl}`;
              const showPostAvatarImg =
                Boolean(resolvedPostAvatarUrl) && !brokenAvatarMap[avatarErrorKey];

              return (
                <article
                  key={post.id}
                  className="rounded-2xl bg-white dark:bg-[#111622] border border-slate-200/80 dark:border-[#1E2638] p-3.5 space-y-3"
                >
                  {/* Author Header */}
                  <div className="flex items-center justify-between gap-2.5">
                    <div className="flex items-center gap-2.5 min-w-0">
                      <div
                        className="w-9 h-9 rounded-full overflow-hidden flex items-center justify-center text-xs font-bold text-white shrink-0"
                        style={{ backgroundColor: resolvedPostAvatarColor }}
                      >
                        {showPostAvatarImg ? (
                          <img
                            src={resolvedPostAvatarUrl}
                            alt={post.authorName}
                            referrerPolicy="no-referrer"
                            onError={() =>
                              setBrokenAvatarMap((prev) =>
                                prev[avatarErrorKey] ? prev : { ...prev, [avatarErrorKey]: true }
                              )
                            }
                            className="w-full h-full object-cover"
                          />
                        ) : (
                          post.authorName.charAt(0).toUpperCase() || 'M'
                        )}
                      </div>
                      <div className="min-w-0">
                        <div className="flex items-center gap-1">
                          <span className="text-xs font-bold text-slate-900 dark:text-white truncate">
                            {post.authorName}
                          </span>
                          <BadgeCheck className="w-3.5 h-3.5 text-[#38BDF8] shrink-0" />
                        </div>
                        <div className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                          @{post.authorUsername} · {post.displayDateLabel || formatRelativeTime(post.createdAt)}
                        </div>
                      </div>
                    </div>

                    <div className="flex items-center gap-1.5 shrink-0">
                      {!isMine && !isShowcase && (
                        <button
                          type="button"
                          disabled={busyFollowUid === post.authorUid}
                          onClick={() =>
                            handleFollowAction({
                              uid: post.authorUid,
                              username: post.authorUsername,
                              displayName: post.authorName,
                            })
                          }
                          className={`min-h-[36px] px-3 rounded-xl text-[11px] font-semibold inline-flex items-center gap-1 transition-colors cursor-pointer whitespace-nowrap ${
                            isFollowingAuthor
                              ? 'bg-slate-100 dark:bg-[#1B2233] text-slate-700 dark:text-slate-200'
                              : 'bg-[#5458F7]/15 text-[#6E72FF] hover:bg-[#5458F7]/25'
                          }`}
                        >
                          {isFriend
                            ? 'Friends 🤝'
                            : isFollowingAuthor
                              ? 'Following'
                              : followsMe
                                ? 'Follow Back'
                                : 'Follow'}
                        </button>
                      )}

                      {canDelete && (
                        <button
                          type="button"
                          disabled={busyPostId === post.id}
                          onClick={() => handleDeleteAction(post.id)}
                          aria-label="Delete Post"
                          className="min-w-[36px] min-h-[36px] rounded-xl text-slate-400 hover:text-red-400 hover:bg-red-500/10 flex items-center justify-center transition-colors cursor-pointer"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      )}
                    </div>
                  </div>

                  {/* Post Text */}
                  {post.text && (
                    <p className="text-[13px] text-slate-800 dark:text-slate-200 leading-relaxed whitespace-pre-wrap break-words">
                      {post.text}
                    </p>
                  )}

                  {/* Post Photo (tap to view larger) */}
                  {post.imageDataUrl && (
                    <button
                      type="button"
                      onClick={() =>
                        setPreviewImage({
                          src: post.imageDataUrl!,
                          alt: `Post by ${post.authorName}`,
                        })
                      }
                      className="w-full rounded-xl overflow-hidden bg-slate-100 dark:bg-[#0A0C10] border border-slate-200/70 dark:border-[#1E2638] block cursor-pointer"
                    >
                      <img
                        src={post.imageDataUrl}
                        alt={`Post by ${post.authorName}`}
                        referrerPolicy="no-referrer"
                        className="w-full max-h-[340px] object-cover block"
                      />
                    </button>
                  )}

                  {/* Like, Save & Share Footer */}
                  <div className="pt-1 border-t border-slate-100 dark:border-[#1B2335] flex items-center justify-between gap-2">
                    <div className="flex items-center gap-1">
                      <button
                        type="button"
                        disabled={busyPostId === post.id}
                        onClick={() =>
                          isShowcase
                            ? handleToggleShowcaseReaction('likes', post.id)
                            : handleLikeAction(post.id)
                        }
                        className={`min-h-[40px] px-3 rounded-xl inline-flex items-center gap-1.5 text-xs font-semibold transition-colors cursor-pointer ${
                          liked
                            ? 'bg-rose-500/15 text-rose-400'
                            : 'text-slate-500 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-[#171E2E]'
                        }`}
                      >
                        <Heart className={`w-4 h-4 ${liked ? 'fill-current' : ''}`} />
                        <span className="tabular-nums">{likeCount}</span>
                      </button>

                      <button
                        type="button"
                        disabled={busyPostId === post.id}
                        onClick={() =>
                          isShowcase
                            ? handleToggleShowcaseReaction('saves', post.id)
                            : handleSaveAction(post.id)
                        }
                        className={`min-h-[40px] px-3 rounded-xl inline-flex items-center gap-1.5 text-xs font-semibold transition-colors cursor-pointer ${
                          saved
                            ? 'bg-cyan-500/15 text-[#06B6D4]'
                            : 'text-slate-500 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-[#171E2E]'
                        }`}
                      >
                        <Bookmark className={`w-4 h-4 ${saved ? 'fill-current' : ''}`} />
                        <span className="tabular-nums">{saveCount}</span>
                      </button>
                    </div>

                    <button
                      type="button"
                      onClick={() => handleSharePost(post)}
                      aria-label="Share Post"
                      className={`min-h-[40px] px-3 rounded-xl inline-flex items-center gap-1.5 text-xs font-semibold transition-colors cursor-pointer ${
                        sharedNow
                          ? 'bg-emerald-500/15 text-emerald-400'
                          : 'text-slate-500 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-[#171E2E]'
                      }`}
                    >
                      {sharedNow ? (
                        <>
                          <Check className="w-4 h-4" />
                          <span>Copied</span>
                        </>
                      ) : (
                        <Share2 className="w-4 h-4" />
                      )}
                    </button>
                  </div>
                </article>
              );
            })}
          </div>
        )}
      </div>

      {/* Fullscreen Photo Preview Lightbox */}
      {previewImage && (
        <div
          className="fixed inset-0 z-50 bg-black/90 flex items-center justify-center p-4"
          onClick={() => setPreviewImage(null)}
        >
          <button
            type="button"
            onClick={() => setPreviewImage(null)}
            aria-label="Close Photo Preview"
            className="absolute top-4 right-4 w-11 h-11 rounded-full bg-white/15 text-white flex items-center justify-center cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
          <img
            src={previewImage.src}
            alt={previewImage.alt}
            onClick={(e) => e.stopPropagation()}
            className="max-w-full max-h-[85vh] rounded-2xl object-contain"
          />
        </div>
      )}

      {/* Create Post Modal matching video sheet */}
      {composerOpen && (
        <div
          className="fixed inset-0 z-50 bg-black/70 backdrop-blur-xs flex items-end sm:items-center justify-center sm:p-4"
          style={{
            paddingTop: 'env(safe-area-inset-top)',
            paddingBottom: 'env(safe-area-inset-bottom)',
          }}
        >
          <div className="w-full max-w-md max-h-[92%] overflow-y-auto rounded-t-3xl sm:rounded-3xl bg-white dark:bg-[#111622] border border-slate-200 dark:border-[#1E2638] p-5 shadow-2xl space-y-4">
            <div className="flex items-center justify-between gap-3">
              <h3 className="text-base font-bold text-slate-900 dark:text-white">
                Publish Post
              </h3>
              <button
                type="button"
                onClick={() => setComposerOpen(false)}
                className="min-w-[44px] min-h-[44px] rounded-xl flex items-center justify-center text-slate-500 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                aria-label="Close Post Composer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handlePublish} className="space-y-4">
              <textarea
                rows={4}
                maxLength={500}
                value={postText}
                onChange={(e) => setPostText(e.target.value)}
                placeholder="Share your updates, photos, or highlights..."
                className="w-full px-3.5 py-3 rounded-2xl bg-slate-50 dark:bg-[#0A0C10] border border-slate-200 dark:border-[#242B3D] text-sm text-slate-900 dark:text-slate-100 placeholder:text-slate-500 focus:outline-none focus:ring-2 focus:ring-indigo-500 resize-none"
              />

              <input
                ref={fileInputRef}
                type="file"
                accept="image/*"
                onChange={handleSelectPhoto}
                className="hidden"
              />

              {/* Photo Attachment (Images Only) row matching video */}
              <div className="space-y-2.5">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-medium text-slate-600 dark:text-slate-400">
                    Photo Attachment (Images Only)
                  </span>
                  <button
                    type="button"
                    disabled={imageProcessing}
                    onClick={() => fileInputRef.current?.click()}
                    className="min-h-[36px] px-3 rounded-xl bg-indigo-500/15 border border-indigo-400/40 hover:bg-indigo-500/25 text-xs font-semibold text-[#5458F7] dark:text-[#7C82FF] inline-flex items-center gap-1.5 transition-colors cursor-pointer shrink-0"
                  >
                    {imageProcessing ? (
                      <>
                        <Loader2 className="w-3.5 h-3.5 animate-spin" />
                        Loading...
                      </>
                    ) : (
                      <>
                        <ImagePlus className="w-3.5 h-3.5" />
                        Choose Photo
                      </>
                    )}
                  </button>
                </div>

                <div className="flex items-center gap-2 overflow-x-auto pb-0.5">
                  {PRESET_FEED_PHOTOS.map((preset) => {
                    const selected = selectedPresetId === preset.id && Boolean(postImage);
                    return (
                      <button
                        key={preset.id}
                        type="button"
                        disabled={imageProcessing}
                        onClick={() => void handleSelectPresetPhoto(preset)}
                        aria-label={`Select ${preset.label}`}
                        className={`w-14 h-14 rounded-xl overflow-hidden shrink-0 border-2 transition-all cursor-pointer ${
                          selected
                            ? 'border-[#38BDF8] ring-2 ring-[#38BDF8]/30 scale-[1.02]'
                            : 'border-slate-200 dark:border-[#242B3D] opacity-85 hover:opacity-100'
                        }`}
                      >
                        <img
                          src={preset.src}
                          alt={preset.label}
                          className="w-full h-full object-cover block"
                        />
                      </button>
                    );
                  })}

                  <button
                    type="button"
                    disabled={imageProcessing}
                    onClick={() => {
                      setSelectedPresetId(null);
                      setPostImage(undefined);
                    }}
                    aria-label="No Photo"
                    title="No Photo"
                    className={`w-14 h-14 rounded-xl shrink-0 border-2 bg-slate-100 dark:bg-[#0A0C10] transition-all cursor-pointer ${
                      !postImage
                        ? 'border-[#38BDF8] ring-2 ring-[#38BDF8]/30'
                        : 'border-slate-200 dark:border-[#242B3D] opacity-80 hover:opacity-100'
                    }`}
                  />
                </div>

                {postImage && !selectedPresetId && (
                  <div className="relative rounded-2xl overflow-hidden border border-[#38BDF8]/50">
                    <img
                      src={postImage}
                      alt="Selected preview"
                      className="w-full max-h-[180px] object-cover block"
                    />
                    <button
                      type="button"
                      onClick={() => {
                        setPostImage(undefined);
                        setSelectedPresetId(null);
                      }}
                      aria-label="Remove Photo"
                      className="absolute top-2 right-2 w-9 h-9 rounded-full bg-black/70 text-white flex items-center justify-center cursor-pointer"
                    >
                      <X className="w-4 h-4" />
                    </button>
                  </div>
                )}
              </div>

              {errorMsg && (
                <div className="rounded-xl bg-red-500/10 border border-red-500/30 px-3 py-2 text-xs text-red-400">
                  {errorMsg}
                </div>
              )}

              <button
                type="submit"
                disabled={publishing || imageProcessing || (!postText.trim() && !postImage)}
                className="w-full min-h-[48px] rounded-xl bg-gradient-to-r from-[#4F6AF5] to-[#7C5DFA] hover:opacity-95 disabled:opacity-50 text-white text-xs font-semibold inline-flex items-center justify-center gap-2 transition-opacity cursor-pointer"
              >
                {publishing ? (
                  <>
                    <Loader2 className="w-4 h-4 animate-spin" />
                    Publishing...
                  </>
                ) : (
                  <>
                    <Send className="w-4 h-4" />
                    Publish to Feed
                  </>
                )}
              </button>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
