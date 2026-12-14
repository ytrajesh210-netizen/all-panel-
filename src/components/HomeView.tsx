import React, { useMemo, useRef, useState } from 'react';
import {
  BadgeCheck,
  Bookmark,
  Heart,
  ImagePlus,
  Loader2,
  Plus,
  Search,
  Send,
  Trash2,
  UserCheck,
  UserPlus,
  Users,
  X,
} from 'lucide-react';
import {
  CommunityFollow,
  CommunityPost,
  CommunityReaction,
  CommunityUser,
  UserAccessGrant,
} from '../types';
import {
  compressImageFileToDataUrl,
  isPermissionDeniedError,
} from '../services/communityFirestore';
import { normalizeAccessUsername } from '../utils/storage';

interface HomeViewProps {
  currentUid: string;
  currentUsername: string;
  currentDisplayName: string;
  currentAvatarColor: string;
  isOwner: boolean;
  users: CommunityUser[];
  userAccessGrants: Record<string, UserAccessGrant>;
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

type FeedFilterTab = 'all' | 'following' | 'people';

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
  isOwner,
  users,
  userAccessGrants,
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
  const [feedTab, setFeedTab] = useState<FeedFilterTab>('all');
  const [peopleSearch, setPeopleSearch] = useState('');
  const [composerOpen, setComposerOpen] = useState(false);
  const [postText, setPostText] = useState('');
  const [postImage, setPostImage] = useState<string | undefined>(undefined);
  const [imageProcessing, setImageProcessing] = useState(false);
  const [publishing, setPublishing] = useState(false);
  const [busyFollowUid, setBusyFollowUid] = useState<string | null>(null);
  const [busyPostId, setBusyPostId] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const cleanMyUsername = normalizeAccessUsername(currentUsername);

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

  const visiblePosts = useMemo(() => {
    if (feedTab === 'following') {
      return posts.filter(
        (p) =>
          p.authorUid === currentUid ||
          isFollowingMember(p.authorUid, p.authorUsername)
      );
    }
    return posts;
  }, [posts, feedTab, currentUid, followingUidSet, followingUsernameSet]);

  const allMembers = useMemo(() => {
    const byUsername = new Map<string, CommunityUser>();

    // 1. Live signed-in community profiles (authoritative Auth UIDs)
    for (const u of users) {
      const uname = normalizeAccessUsername(u.username) || u.uid;
      byUsername.set(uname, u);
    }

    // 2. Post authors not yet in community_users
    for (const p of posts) {
      const uname = normalizeAccessUsername(p.authorUsername) || p.authorUid;
      if (!byUsername.has(uname)) {
        byUsername.set(uname, {
          uid: p.authorUid,
          username: uname,
          displayName: p.authorName,
          avatarColor: p.authorAvatarColor,
          bio: '',
          updatedAt: p.createdAt,
        });
      }
    }

    // 3. All users added in Admin Panel (userAccessGrants)
    for (const grant of Object.values(userAccessGrants)) {
      const uname = normalizeAccessUsername(grant.username);
      if (!uname || byUsername.has(uname)) continue;
      const safeId = uname.replace(/[^a-zA-Z0-9_-]/g, '_');
      byUsername.set(uname, {
        uid: `u_${safeId}`,
        username: uname,
        displayName: uname,
        avatarColor: '#1E6F2B',
        bio: '',
        updatedAt: 0,
      });
    }

    // 4. Always ensure current user is included too
    if (cleanMyUsername && !byUsername.has(cleanMyUsername)) {
      byUsername.set(cleanMyUsername, {
        uid: currentUid,
        username: cleanMyUsername,
        displayName: currentDisplayName,
        avatarColor: currentAvatarColor,
        bio: '',
        updatedAt: Date.now(),
      });
    }

    const q = peopleSearch.trim().toLowerCase();
    return Array.from(byUsername.values())
      .filter((u) => {
        if (!q) return true;
        return (
          u.username.toLowerCase().includes(q) ||
          u.displayName.toLowerCase().includes(q)
        );
      })
      .sort((a, b) => {
        const aIsMe = a.uid === currentUid || a.username === cleanMyUsername;
        const bIsMe = b.uid === currentUid || b.username === cleanMyUsername;
        if (aIsMe !== bIsMe) return aIsMe ? 1 : -1;
        return a.displayName.localeCompare(b.displayName);
      });
  }, [
    users,
    posts,
    userAccessGrants,
    cleanMyUsername,
    currentUid,
    currentDisplayName,
    currentAvatarColor,
    peopleSearch,
  ]);

  const handleSelectPhoto = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setImageProcessing(true);
    setErrorMsg(null);
    try {
      const compressed = await compressImageFileToDataUrl(file);
      setPostImage(compressed);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Could not attach image.');
    } finally {
      setImageProcessing(false);
      e.target.value = '';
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
      setComposerOpen(false);
      setFeedTab('all');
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

  return (
    <div className="flex flex-col h-full bg-[#F6F7FB] dark:bg-[#0A0C10]">
      {/* Header */}
      <div className="px-4 pt-4 pb-2.5 flex items-center justify-between gap-3 shrink-0">
        <div>
          <h2 className="text-lg font-bold tracking-tight text-slate-900 dark:text-white">
            Community Feed
          </h2>
          <p className="text-[11px] text-slate-500 dark:text-slate-400">
            Share photos, updates & connect with members
          </p>
        </div>

        <button
          type="button"
          onClick={() => {
            setErrorMsg(null);
            setComposerOpen(true);
          }}
          className="min-h-[44px] px-3.5 rounded-xl bg-[#5458F7] hover:bg-[#494DE8] text-white text-xs font-semibold inline-flex items-center gap-1.5 shrink-0 transition-colors cursor-pointer whitespace-nowrap"
        >
          <Plus className="w-4 h-4" />
          New Post
        </button>
      </div>

      {/* Filter Tabs */}
      <div className="px-4 pb-3 shrink-0">
        <div className="grid grid-cols-3 gap-1 p-1 rounded-xl bg-slate-200/70 dark:bg-[#111622] border border-slate-200/70 dark:border-[#1E2638]">
          {(
            [
              { id: 'all', label: `Feed (${posts.length})` },
              { id: 'following', label: 'Following' },
              { id: 'people', label: `People (${allMembers.length})` },
            ] as Array<{ id: FeedFilterTab; label: string }>
          ).map((tab) => {
            const active = feedTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => setFeedTab(tab.id)}
                className={`min-h-[38px] px-2 rounded-lg text-xs font-semibold transition-colors whitespace-nowrap truncate cursor-pointer ${
                  active
                    ? 'bg-white dark:bg-[#1B2233] text-slate-900 dark:text-white shadow-xs'
                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                }`}
              >
                {tab.label}
              </button>
            );
          })}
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

        {/* Quick Post Trigger Card (shown on Feed tabs) */}
        {feedTab !== 'people' && (
          <div className="rounded-2xl bg-white dark:bg-[#111622] border border-slate-200/80 dark:border-[#1E2638] p-3 flex items-center gap-3">
            <button
              type="button"
              onClick={() => onOpenProfileTab?.()}
              aria-label="Open Profile"
              className="w-10 h-10 rounded-full flex items-center justify-center text-white text-sm font-bold shrink-0 cursor-pointer"
              style={{ backgroundColor: currentAvatarColor }}
            >
              {currentDisplayName.charAt(0).toUpperCase() || 'M'}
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
        )}

        {feedTab === 'people' ? (
          <div className="space-y-3">
            <div className="relative">
              <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="text"
                value={peopleSearch}
                onChange={(e) => setPeopleSearch(e.target.value)}
                placeholder="Search members by @username or name..."
                className="w-full min-h-[44px] pl-10 pr-4 rounded-xl bg-white dark:bg-[#111622] border border-slate-200/80 dark:border-[#1E2638] text-xs text-slate-900 dark:text-white placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-indigo-500"
              />
            </div>

            {allMembers.length === 0 ? (
              <div className="py-10 flex flex-col items-center justify-center text-center">
                <div className="w-12 h-12 rounded-full bg-slate-200/80 dark:bg-[#171E2C] text-slate-500 dark:text-slate-400 flex items-center justify-center">
                  <Users className="w-5 h-5" />
                </div>
                <div className="mt-3 text-sm font-bold text-slate-900 dark:text-white">
                  No Members Found
                </div>
                <p className="mt-1 text-xs text-slate-500 dark:text-slate-400 max-w-[260px]">
                  No members matched your search.
                </p>
              </div>
            ) : (
              <div className="space-y-2">
                {allMembers.map((member) => {
                  const isMe =
                    member.uid === currentUid ||
                    normalizeAccessUsername(member.username) === cleanMyUsername;
                  const isFollowing = !isMe && isFollowingMember(member.uid, member.username);
                  const followsMe = !isMe && isFollowerMember(member.uid, member.username);
                  const isFriend = isFollowing && followsMe;
                  const busy = busyFollowUid === member.uid;
                  return (
                    <div
                      key={member.uid}
                      className="rounded-2xl bg-white dark:bg-[#111622] border border-slate-200/80 dark:border-[#1E2638] px-3.5 py-3 flex items-center justify-between gap-3"
                    >
                      <div className="flex items-center gap-3 min-w-0">
                        <div
                          className="w-10 h-10 rounded-full flex items-center justify-center text-sm font-bold text-white shrink-0"
                          style={{ backgroundColor: member.avatarColor }}
                        >
                          {member.displayName.charAt(0).toUpperCase() || 'M'}
                        </div>
                        <div className="min-w-0">
                          <div className="flex items-center gap-1">
                            <span className="text-xs font-bold text-slate-900 dark:text-white truncate">
                              {member.displayName}
                            </span>
                            {isMe && (
                              <span className="text-[10.5px] font-semibold text-[#38BDF8] shrink-0">
                                (You)
                              </span>
                            )}
                            {isFriend && (
                              <span className="text-[10.5px] font-semibold text-emerald-400 shrink-0">
                                · Friend
                              </span>
                            )}
                          </div>
                          <div className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                            @{member.username}
                            {followsMe && !isFollowing ? ' · Follows you' : ''}
                          </div>
                        </div>
                      </div>

                      {isMe ? (
                        <button
                          type="button"
                          onClick={() => onOpenProfileTab?.()}
                          className="min-h-[38px] px-3 rounded-xl bg-slate-100 dark:bg-[#1B2233] text-xs font-semibold text-slate-700 dark:text-slate-300 shrink-0 cursor-pointer"
                        >
                          Profile
                        </button>
                      ) : (
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => handleFollowAction(member)}
                          className={`min-h-[40px] px-3.5 rounded-xl text-xs font-semibold inline-flex items-center gap-1.5 shrink-0 transition-colors cursor-pointer whitespace-nowrap ${
                            isFollowing
                              ? 'bg-slate-100 dark:bg-[#1B2233] text-slate-700 dark:text-slate-200 border border-slate-200 dark:border-[#2A344B]'
                              : 'bg-[#5458F7] hover:bg-[#494DE8] text-white'
                          }`}
                        >
                          {busy ? (
                            <Loader2 className="w-3.5 h-3.5 animate-spin" />
                          ) : isFollowing ? (
                            <>
                              <UserCheck className="w-3.5 h-3.5 text-emerald-400" />
                              {isFriend ? 'Friends 🤝' : 'Following'}
                            </>
                          ) : (
                            <>
                              <UserPlus className="w-3.5 h-3.5" />
                              {followsMe ? 'Follow Back' : 'Follow'}
                            </>
                          )}
                        </button>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        ) : visiblePosts.length === 0 ? (
          <div className="py-12 flex flex-col items-center justify-center text-center">
            <div className="w-12 h-12 rounded-full bg-slate-200/80 dark:bg-[#171E2C] text-slate-500 dark:text-slate-400 flex items-center justify-center">
              <ImagePlus className="w-5 h-5" />
            </div>
            <div className="mt-3 text-sm font-bold text-slate-900 dark:text-white">
              {feedTab === 'following' ? 'No Posts From Following' : 'No Community Posts Yet'}
            </div>
            <p className="mt-1 text-xs text-slate-500 dark:text-slate-400 max-w-[260px]">
              {feedTab === 'following'
                ? 'Follow members in People or Feed to see their updates here.'
                : 'Be the first to share a photo or update to the community feed.'}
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
              const isMine = post.authorUid === currentUid;
              const canDelete = isMine || isOwner;
              const isFollowingAuthor = isFollowingMember(post.authorUid, post.authorUsername);
              const followsMe = isFollowerMember(post.authorUid, post.authorUsername);
              const isFriend = isFollowingAuthor && followsMe;
              const liked = likedPostIds.has(post.id);
              const saved = savedPostIds.has(post.id);
              const likeCount = likeCountMap[post.id] || 0;
              const saveCount = saveCountMap[post.id] || 0;

              return (
                <article
                  key={post.id}
                  className="rounded-2xl bg-white dark:bg-[#111622] border border-slate-200/80 dark:border-[#1E2638] p-3.5 space-y-3"
                >
                  {/* Author Header */}
                  <div className="flex items-center justify-between gap-2.5">
                    <div className="flex items-center gap-2.5 min-w-0">
                      <div
                        className="w-9 h-9 rounded-full flex items-center justify-center text-xs font-bold text-white shrink-0"
                        style={{ backgroundColor: post.authorAvatarColor }}
                      >
                        {post.authorName.charAt(0).toUpperCase() || 'M'}
                      </div>
                      <div className="min-w-0">
                        <div className="flex items-center gap-1">
                          <span className="text-xs font-bold text-slate-900 dark:text-white truncate">
                            {post.authorName}
                          </span>
                          <BadgeCheck className="w-3.5 h-3.5 text-[#38BDF8] shrink-0" />
                        </div>
                        <div className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                          @{post.authorUsername} · {formatRelativeTime(post.createdAt)}
                        </div>
                      </div>
                    </div>

                    <div className="flex items-center gap-1.5 shrink-0">
                      {!isMine && (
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

                  {/* Post Image */}
                  {post.imageDataUrl && (
                    <div className="rounded-xl overflow-hidden bg-slate-100 dark:bg-[#0A0C10] border border-slate-200/70 dark:border-[#1E2638]">
                      <img
                        src={post.imageDataUrl}
                        alt={`Post by ${post.authorName}`}
                        referrerPolicy="no-referrer"
                        className="w-full max-h-[340px] object-cover block"
                      />
                    </div>
                  )}

                  {/* Like & Save Bar */}
                  <div className="pt-1 border-t border-slate-100 dark:border-[#1B2335] flex items-center justify-between gap-2">
                    <button
                      type="button"
                      disabled={busyPostId === post.id}
                      onClick={() => handleLikeAction(post.id)}
                      className={`min-h-[40px] px-3 rounded-xl inline-flex items-center gap-1.5 text-xs font-semibold transition-colors cursor-pointer ${
                        liked
                          ? 'bg-rose-500/15 text-rose-400'
                          : 'text-slate-500 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-[#171E2E]'
                      }`}
                    >
                      <Heart className={`w-4 h-4 ${liked ? 'fill-current' : ''}`} />
                      <span className="tabular-nums">{likeCount}</span>
                      <span>{liked ? 'Liked' : 'Like'}</span>
                    </button>

                    <button
                      type="button"
                      disabled={busyPostId === post.id}
                      onClick={() => handleSaveAction(post.id)}
                      className={`min-h-[40px] px-3 rounded-xl inline-flex items-center gap-1.5 text-xs font-semibold transition-colors cursor-pointer ${
                        saved
                          ? 'bg-cyan-500/15 text-[#06B6D4]'
                          : 'text-slate-500 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-[#171E2E]'
                      }`}
                    >
                      <Bookmark className={`w-4 h-4 ${saved ? 'fill-current' : ''}`} />
                      <span className="tabular-nums">{saveCount}</span>
                      <span>{saved ? 'Saved' : 'Save'}</span>
                    </button>
                  </div>
                </article>
              );
            })}
          </div>
        )}
      </div>

      {/* Create Post Modal */}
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
              <div>
                <h3 className="text-base font-bold text-slate-900 dark:text-white">
                  Publish to Feed
                </h3>
                <p className="text-[11px] text-slate-500 dark:text-slate-400">
                  Appears on Home Feed & your Profile Posts
                </p>
              </div>
              <button
                type="button"
                onClick={() => setComposerOpen(false)}
                className="min-w-[44px] min-h-[44px] rounded-xl flex items-center justify-center text-slate-500 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                aria-label="Close Post Composer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handlePublish} className="space-y-3.5">
              <textarea
                rows={4}
                maxLength={500}
                value={postText}
                onChange={(e) => setPostText(e.target.value)}
                placeholder="Write a status, update, or photo caption..."
                className="w-full px-3.5 py-3 rounded-2xl bg-slate-50 dark:bg-[#0A0C10] border border-slate-200 dark:border-[#242B3D] text-sm text-slate-900 dark:text-slate-100 placeholder:text-slate-500 focus:outline-none focus:ring-2 focus:ring-indigo-500 resize-none"
              />

              <input
                ref={fileInputRef}
                type="file"
                accept="image/*"
                onChange={handleSelectPhoto}
                className="hidden"
              />

              {postImage ? (
                <div className="relative rounded-2xl overflow-hidden border border-slate-200 dark:border-[#242B3D]">
                  <img
                    src={postImage}
                    alt="Selected preview"
                    className="w-full max-h-[220px] object-cover block"
                  />
                  <button
                    type="button"
                    onClick={() => setPostImage(undefined)}
                    aria-label="Remove Photo"
                    className="absolute top-2 right-2 w-9 h-9 rounded-full bg-black/70 text-white flex items-center justify-center cursor-pointer"
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>
              ) : (
                <button
                  type="button"
                  disabled={imageProcessing}
                  onClick={() => fileInputRef.current?.click()}
                  className="w-full min-h-[48px] rounded-2xl border border-dashed border-slate-300 dark:border-[#2A344B] bg-slate-50 dark:bg-[#0A0C10] hover:border-indigo-500 text-xs font-semibold text-slate-600 dark:text-slate-300 inline-flex items-center justify-center gap-2 transition-colors cursor-pointer"
                >
                  {imageProcessing ? (
                    <>
                      <Loader2 className="w-4 h-4 animate-spin" />
                      Preparing photo...
                    </>
                  ) : (
                    <>
                      <ImagePlus className="w-4 h-4 text-indigo-400" />
                      Add Photo (Optional)
                    </>
                  )}
                </button>
              )}

              {errorMsg && (
                <div className="rounded-xl bg-red-500/10 border border-red-500/30 px-3 py-2 text-xs text-red-400">
                  {errorMsg}
                </div>
              )}

              <button
                type="submit"
                disabled={publishing || imageProcessing || (!postText.trim() && !postImage)}
                className="w-full min-h-[48px] rounded-xl bg-[#5458F7] hover:bg-[#494DE8] disabled:opacity-50 text-white text-xs font-semibold inline-flex items-center justify-center gap-2 transition-colors cursor-pointer"
              >
                {publishing ? (
                  <>
                    <Loader2 className="w-4 h-4 animate-spin" />
                    Publishing...
                  </>
                ) : (
                  <>
                    <Send className="w-4 h-4" />
                    Publish Post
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
