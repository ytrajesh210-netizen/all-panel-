import { SavedWebsite, UserProfile } from '../types';

const KEYS = {
  WEBSITES: 'mexi_websites_v2',
  HIGH_SCORE: 'pocketdeck_2048_high_score_v1',
  PROFILE: 'mexi_profile_v2',
};

export const WEBSITE_ACCENT_PALETTE = [
  '#10B981',
  '#7C3AED',
  '#3B82F6',
  '#F59E0B',
  '#06B6D4',
  '#EF4444',
  '#14B8A6',
];

export const STARTER_WEBSITES: SavedWebsite[] = [
  {
    id: 'starter_wikipedia',
    name: 'Wikipedia',
    url: 'https://en.m.wikipedia.org',
    accentColor: '#10B981',
    tier: 'free',
    isStarter: true,
  },
  {
    id: 'starter_bbc',
    name: 'BBC News',
    url: 'https://www.bbc.com/news',
    accentColor: '#EF4444',
    tier: 'free',
    isStarter: true,
  },
  {
    id: 'starter_mdn',
    name: 'MDN Docs',
    url: 'https://developer.mozilla.org',
    accentColor: '#3B82F6',
    tier: 'free',
    isStarter: true,
  },
  {
    id: 'starter_wolfram',
    name: 'WolframAlpha',
    url: 'https://www.wolframalpha.com',
    accentColor: '#8B5CF6',
    tier: 'paid',
    isStarter: true,
  },
  {
    id: 'starter_github',
    name: 'GitHub',
    url: 'https://github.com',
    accentColor: '#6366F1',
    tier: 'paid',
    isStarter: true,
  },
  {
    id: 'starter_devdocs',
    name: 'DevDocs',
    url: 'https://devdocs.io',
    accentColor: '#14B8A6',
    tier: 'paid',
    isStarter: true,
  },
  {
    id: 'starter_figma',
    name: 'Figma',
    url: 'https://www.figma.com',
    accentColor: '#F59E0B',
    tier: 'paid',
    isStarter: true,
  },
];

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
    };
  } catch {
    return DEFAULT_PROFILE;
  }
}

export function saveProfile(profile: UserProfile): void {
  localStorage.setItem(KEYS.PROFILE, JSON.stringify(profile));
}
