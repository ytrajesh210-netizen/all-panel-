import { HubVisibilitySettings, SavedWebsite, UserProfile } from '../types';

const KEYS = {
  WEBSITES: 'mexi_websites_v3',
  HIGH_SCORE: 'pocketdeck_2048_high_score_v1',
  PROFILE: 'mexi_profile_v2',
  VISIBILITY: 'mexi_hub_visibility_v1',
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

export const STARTER_WEBSITES: SavedWebsite[] = [];

export const DEFAULT_HUB_VISIBILITY: HubVisibilitySettings = {
  hideAllApps: false,
  hideFreeApps: false,
  hidePaidApps: false,
};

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

export function loadHubVisibility(): HubVisibilitySettings {
  try {
    const raw = localStorage.getItem(KEYS.VISIBILITY);
    if (!raw) return { ...DEFAULT_HUB_VISIBILITY };
    const parsed = JSON.parse(raw) as Partial<HubVisibilitySettings>;
    return {
      hideAllApps: Boolean(parsed.hideAllApps),
      hideFreeApps: Boolean(parsed.hideFreeApps),
      hidePaidApps: Boolean(parsed.hidePaidApps),
    };
  } catch {
    return { ...DEFAULT_HUB_VISIBILITY };
  }
}

export function saveHubVisibility(settings: HubVisibilitySettings): void {
  localStorage.setItem(KEYS.VISIBILITY, JSON.stringify(settings));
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
