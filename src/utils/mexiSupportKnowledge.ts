import { MexiLiveAppContext } from '../types';

function hasAnyKeyword(q: string, keywords: string[]): boolean {
  return keywords.some((kw) => q.includes(kw));
}

function formatAppsSummary(ctx: MexiLiveAppContext): string {
  if (ctx.hideAllApps) {
    return 'All apps in Apps Hub are currently hidden by the admin.';
  }

  const freePart = ctx.hideFreeApps
    ? 'Free apps are currently hidden.'
    : ctx.freeApps.length > 0
      ? `${ctx.freeApps.length} Free: ${ctx.freeApps.join(', ')}`
      : 'No Free apps are listed right now.';

  const paidPart = ctx.hidePaidApps
    ? 'Paid apps are currently hidden.'
    : ctx.paidApps.length > 0
      ? `${ctx.paidApps.length} Paid: ${ctx.paidApps.join(', ')}`
      : 'No Paid apps are listed right now.';

  return `Live Apps Hub catalog:\n• ${freePart}\n• ${paidPart}\n\nFree apps open immediately on tap, while Paid apps unlock with an active passcode or user access grant.`;
}

export function tryBuildInstantAppReply(
  rawPrompt: string,
  ctx?: MexiLiveAppContext
): string | null {
  if (!ctx) return null;
  const q = rawPrompt.trim().toLowerCase();
  if (!q) return null;

  // 1. Access / Passcode / Top-Up / Expiry
  if (
    hasAnyKeyword(q, [
      'passcode',
      'pin',
      'unlock',
      'access',
      'expire',
      'expiry',
      'validity',
      'top-up',
      'topup',
      'top up',
      'recharge',
      'lock',
      'device lock',
      'grant',
    ])
  ) {
    const grantedLine = ctx.isOwner
      ? 'Owner Full Access (Admin)'
      : ctx.grantedAppNames.length > 0
        ? ctx.grantedAppNames.join(', ')
        : 'No paid apps granted yet';

    const waLine =
      ctx.supportWhatsappNumber && ctx.supportWhatsappNumber.length >= 7
        ? `For a Top-Up or points recharge, open Profile and tap "Top-Up" to contact our official WhatsApp (+${ctx.supportWhatsappNumber} · https://wa.me/${ctx.supportWhatsappNumber}).`
        : 'No official WhatsApp recharge number is configured in the Admin Panel right now—please ask here in Support Chat or check back later.';

    return `Your current access (@${ctx.currentUsername}):\n• Status: ${ctx.userAccessLabel}\n• Granted Apps: ${grantedLine}\n\nOpen the Apps tab and tap any Paid app to unlock it with your passcode. ${waLine}`;
  }

  // 2. Apps Hub / Free & Paid apps
  if (
    hasAnyKeyword(q, [
      'apps hub',
      'app hub',
      'free app',
      'paid app',
      'kitne app',
      'kitna app',
      'apps',
      'utilities',
      'utility',
      'pinned',
    ])
  ) {
    return formatAppsSummary(ctx);
  }

  // 3. Chess strategy game
  if (
    hasAnyKeyword(q, [
      'chess',
      'checkmate',
      'king',
      'queen',
      'knight',
      'castle',
      'castling',
      'stalemate',
      'game',
      'hard',
      'brain',
      'strategy',
      'khel',
    ])
  ) {
    return `Master Chess (Game tab):\n• Saved Wins: ${ctx.chessWins}\n• Difficulties: Medium, Hard (default), and Master\n• Rules: You play White against our Alpha-Beta strategy AI. Includes full castling, en passant, pawn promotion, check detection, and move undo. Focus on center control, early castling, and piece safety to win!`;
  }

  // 4. Home / DK Official Feed / Photos / Social / Follow / Friends
  if (
    hasAnyKeyword(q, [
      'feed',
      'dk official',
      'dk',
      'post',
      'photo',
      'pic',
      'image',
      'upload',
      'follow',
      'follower',
      'following',
      'friend',
      'people',
      'like',
      'save',
      'saved',
      'share',
    ])
  ) {
    return `DK Official Feed (Home tab) live summary:\n• Community posts: ${ctx.communityPostsCount} (plus DK Official photo highlights)\n• Total members: ${ctx.communityMembersCount}\n• Your stats: ${ctx.followersCount} Followers · ${ctx.followingCount} Following · ${ctx.friendsCount} Friends 🤝\n\nTap "+ Post" on Home to publish a photo or caption, and open the People tab to follow members.`;
  }

  // 5. Profile / Wallet / Points / Theme / Sign out
  if (
    hasAnyKeyword(q, [
      'profile',
      'wallet',
      'point',
      'points',
      'username',
      'handle',
      'theme',
      'dark',
      'light',
      'badge',
      'logout',
      'sign out',
    ])
  ) {
    return `Your Profile (@${ctx.currentUsername}):\n• Display Name: ${ctx.currentDisplayName}\n• MEXI POINTS WALLET: DK Official (tap Top-Up for support)\n• Social: ${ctx.followersCount} Followers · ${ctx.followingCount} Following · ${ctx.friendsCount} Friends 🤝\n• Sections: Posts | Saved | Likes\n\nTap the top-right settings icon on Profile to edit your Display Name, Bio, Avatar Badge, or Dark/Light theme.`;
  }

  // 6. Account / Cloud Sync / Admin / Rules
  if (
    hasAnyKeyword(q, [
      'account',
      'cloud',
      'sync',
      'admin',
      'owner',
      'firestore',
      'rules',
      'login',
      'gmail',
      'google',
    ])
  ) {
    return `Account & Cloud Sync:\n• Signed in as: @${ctx.currentUsername} (${ctx.isOwner ? 'Owner / Admin' : 'Member'})\n• Access status: ${ctx.userAccessLabel}\n• Cloud Sync: Apps Hub, Passcode locks, User Grants, and DK Official Feed stay synced in real time.\n• Admin controls are restricted exclusively to the Owner account.`;
  }

  // 7. General "What's inside Mexi app?" overview
  if (
    hasAnyKeyword(q, [
      'mexi',
      'this app',
      'app me',
      'features',
      'feature',
      'tabs',
      'what can',
      'help',
      'kya kya',
      'about app',
      'guide',
    ])
  ) {
    const visibleAppCount = ctx.hideAllApps
      ? 0
      : (ctx.hideFreeApps ? 0 : ctx.freeApps.length) +
        (ctx.hidePaidApps ? 0 : ctx.paidApps.length);

    return `Mexi App live overview (${ctx.tabs.join(' · ')}):\n• Home (DK Official Feed): ${ctx.communityPostsCount} community posts, photo sharing, Like/Save/Share & ${ctx.communityMembersCount} members\n• Game: Master Chess vs Strategy AI in Medium/Hard/Master (Wins: ${ctx.chessWins})\n• Chat: Mexi Official Support with instant live app sync\n• Apps: ${visibleAppCount} live apps (${ctx.freeApps.length} Free, ${ctx.paidApps.length} Paid)\n• Profile: @${ctx.currentUsername}, Followers/Friends, Wallet (DK Official) & Posts/Saved/Likes\n\nAsk about any feature or live app anytime!`;
  }

  return null;
}
