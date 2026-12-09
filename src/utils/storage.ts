import { SavedWebsite, UserProfile } from '../types';

const KEYS = {
  WEBSITES: 'pocketdeck_websites_v1',
  HIGH_SCORE: 'pocketdeck_2048_high_score_v1',
  PROFILE: 'pocketdeck_profile_v1',
};

export const WEBSITE_ACCENT_PALETTE = [
  '#2563EB',
  '#059669',
  '#D97706',
  '#7C3AED',
  '#0284C7',
  '#DC2626',
  '#0D9488',
];

export const STARTER_WEBSITES: SavedWebsite[] = [
  {
    id: 'starter_wikipedia',
    name: 'Wikipedia',
    url: 'https://en.m.wikipedia.org',
    accentColor: '#2563EB',
    isStarter: true,
  },
  {
    id: 'starter_bbc',
    name: 'BBC News',
    url: 'https://www.bbc.com/news',
    accentColor: '#DC2626',
    isStarter: true,
  },
  {
    id: 'starter_mdn',
    name: 'MDN Docs',
    url: 'https://developer.mozilla.org',
    accentColor: '#059669',
    isStarter: true,
  },
];

export const DEFAULT_PROFILE: UserProfile = {
  name: 'Alex Rivera',
  bio: 'Exploring quick web apps, crisp puzzles, and fast answers on mobile.',
  avatarBadge: 'compass',
  themeMode: 'system',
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
