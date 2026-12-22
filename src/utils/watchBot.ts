import type { MediaItem, UserProfile } from '../types/pkall.ts';
import { canWatchAgasobanuye } from './region.ts';

export type WatchSignal = 'view' | 'like' | 'share' | 'download' | 'watchlist';

const SIGNAL_WEIGHTS: Record<WatchSignal, number> = {
  view: 2,
  share: 3,
  like: 4,
  download: 4,
  watchlist: 5,
};

const SEEDED_ID_PATTERN =
  /^(trailer|agasobanuye|reel|music|music-audio|music-video|gaming|sports|news)-\d+$/i;

/**
 * Identifies media uploaded by users or the Qpk dashboard (as opposed to static starter catalog items).
 * All uploaded media must always display and export the PK watermark on watch and download.
 */
export function isUploadedMedia(item: Pick<MediaItem, 'id' | 'creatorId'> | null | undefined): boolean {
  if (!item) return false;
  if (item.creatorId === 'qpk-owner') return true;
  if (item.id.startsWith('qpk-') || item.id.startsWith('media-')) return true;
  return !SEEDED_ID_PATTERN.test(item.id);
}

/**
 * Injects a safe Cloudinary overlay transformation so downloaded Cloudinary videos/images
 * always carry the visible PK ALL watermark without needing a pre-uploaded asset ID.
 */
export function buildCloudinaryWatermarkedUrl(
  rawUrl: string,
  options: { attachment?: boolean } = {}
): string | null {
  try {
    const parsed = new URL(rawUrl);
    if (!parsed.hostname.includes('res.cloudinary.com')) return null;
    if (!parsed.pathname.includes('/upload/')) return null;

    const parts = parsed.pathname.split('/upload/');
    if (parts.length !== 2) return null;

    const watermarkTransform =
      'l_text:Arial_42_bold:PK%20ALL,co_rgb:00FF66,bo_2px_solid_rgb:050806/g_north_east,x_24,y_24,o_92';
    const attach = options.attachment ? '/fl_attachment' : '';
    const remainder = parts[1].replace(/^\/+/, '');
    if (remainder.includes('l_text:Arial_42_bold:PK%20ALL')) {
      return rawUrl;
    }
    parsed.pathname = `${parts[0]}/upload/${watermarkTransform}${attach}/${remainder}`;
    return parsed.toString();
  } catch {
    return null;
  }
}

/**
 * Rewrites a Cloudinary video URL to request a real target resolution variant
 * when the user changes playback quality (Auto, 4K, 1080p, 720p, 480p, 360p).
 */
export function buildCloudinaryQualityUrl(
  rawUrl: string,
  quality: 'Auto' | '4K' | '1080p' | '720p' | '480p' | '360p'
): string | null {
  try {
    if (!rawUrl || quality === 'Auto') return rawUrl;
    const parsed = new URL(rawUrl);
    if (!parsed.hostname.includes('res.cloudinary.com')) return null;
    if (!parsed.pathname.includes('/upload/')) return null;

    const transformMap: Record<string, string> = {
      '4K': 'q_auto:best,c_limit,h_2160',
      '1080p': 'q_auto:good,c_limit,h_1080',
      '720p': 'q_auto:good,c_limit,h_720',
      '480p': 'q_auto:eco,c_limit,h_480',
      '360p': 'q_auto:low,c_limit,h_360',
    };
    const transform = transformMap[quality];
    if (!transform) return rawUrl;

    const parts = parsed.pathname.split('/upload/');
    if (parts.length !== 2) return null;
    const cleaned = parts[1].replace(/^q_auto[^/]*\/?/, '').replace(/^\/+/, '');
    parsed.pathname = `${parts[0]}/upload/${transform}/${cleaned}`;
    return parsed.toString();
  } catch {
    return null;
  }
}

export interface WatchTasteProfile {
  categories: Record<string, number>;
  kinds: Record<string, number>;
  creators: Record<string, number>;
  mediaScores: Record<string, number>;
  recentIds: string[];
  totalSignals: number;
  updatedAt: number;
}

export interface RecommendedPick {
  item: MediaItem;
  score: number;
  reason: string;
}

const EMPTY_PROFILE = (): WatchTasteProfile => ({
  categories: {},
  kinds: {},
  creators: {},
  mediaScores: {},
  recentIds: [],
  totalSignals: 0,
  updatedAt: Date.now(),
});

function storageKey(userId: string): string {
  return `pkall-smart-feed-${userId || 'guest'}`;
}

export function loadWatchProfile(userId: string): WatchTasteProfile {
  if (typeof window === 'undefined') return EMPTY_PROFILE();
  try {
    const raw = window.localStorage.getItem(storageKey(userId));
    if (!raw) return EMPTY_PROFILE();
    const parsed = JSON.parse(raw) as Partial<WatchTasteProfile>;
    return {
      categories: parsed.categories && typeof parsed.categories === 'object' ? parsed.categories : {},
      kinds: parsed.kinds && typeof parsed.kinds === 'object' ? parsed.kinds : {},
      creators: parsed.creators && typeof parsed.creators === 'object' ? parsed.creators : {},
      mediaScores: parsed.mediaScores && typeof parsed.mediaScores === 'object' ? parsed.mediaScores : {},
      recentIds: Array.isArray(parsed.recentIds) ? parsed.recentIds.slice(0, 20) : [],
      totalSignals: typeof parsed.totalSignals === 'number' ? parsed.totalSignals : 0,
      updatedAt: typeof parsed.updatedAt === 'number' ? parsed.updatedAt : Date.now(),
    };
  } catch {
    return EMPTY_PROFILE();
  }
}

function saveWatchProfile(userId: string, profile: WatchTasteProfile): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(storageKey(userId), JSON.stringify(profile));
  } catch {
    // Ignore storage quota errors
  }
}

function bump(map: Record<string, number>, key: string | undefined, delta: number): void {
  const clean = (key || '').trim();
  if (!clean) return;
  map[clean] = (map[clean] || 0) + delta;
}

/**
 * Records a user interaction signal so the Smart Feed continuously refines
 * personalized recommendations per user.
 */
export function recordWatchSignal(
  userId: string,
  item: Pick<MediaItem, 'id' | 'category' | 'kind' | 'translatorName' | 'artistName' | 'creatorName'>,
  signal: WatchSignal
): WatchTasteProfile {
  const profile = loadWatchProfile(userId);
  const weight = SIGNAL_WEIGHTS[signal];

  bump(profile.categories, item.category, weight);
  bump(profile.kinds, item.kind, Math.max(1, weight - 1));
  const talent = item.translatorName || item.artistName || item.creatorName;
  bump(profile.creators, talent, weight);
  bump(profile.mediaScores, item.id, weight);

  profile.recentIds = [item.id, ...profile.recentIds.filter((id) => id !== item.id)].slice(0, 20);
  profile.totalSignals += 1;
  profile.updatedAt = Date.now();

  saveWatchProfile(userId, profile);
  return profile;
}

/**
 * Merges persisted per-user taste scores with live watchlist and like data
 * so recommendations feel smart immediately even on a new device.
 */
function buildEffectiveProfile(user: UserProfile, media: MediaItem[]): WatchTasteProfile {
  const base = loadWatchProfile(user.id);
  const effective: WatchTasteProfile = {
    categories: { ...base.categories },
    kinds: { ...base.kinds },
    creators: { ...base.creators },
    mediaScores: { ...base.mediaScores },
    recentIds: [...base.recentIds],
    totalSignals: base.totalSignals,
    updatedAt: base.updatedAt,
  };

  const watchlistSet = new Set(user.watchlist || []);
  for (const item of media) {
    if (watchlistSet.has(item.id)) {
      bump(effective.categories, item.category, 3);
      bump(effective.kinds, item.kind, 2);
      bump(effective.creators, item.translatorName || item.artistName || item.creatorName, 3);
      effective.totalSignals += 1;
    }
    if (item.likedBy?.includes(user.id)) {
      bump(effective.categories, item.category, 2);
      bump(effective.kinds, item.kind, 2);
      bump(effective.creators, item.translatorName || item.artistName || item.creatorName, 2);
      effective.totalSignals += 1;
    }
  }

  return effective;
}

export function getTopPreferences(
  user: UserProfile,
  media: MediaItem[],
  limit = 4
): Array<{ label: string; weight: number }> {
  const profile = buildEffectiveProfile(user, media);
  const combined = new Map<string, number>();

  for (const [k, v] of Object.entries(profile.categories)) {
    combined.set(k, (combined.get(k) || 0) + v);
  }
  for (const [k, v] of Object.entries(profile.creators)) {
    if (k === 'Kein Cinema' || k === 'PK All') continue;
    combined.set(k, (combined.get(k) || 0) + v);
  }

  return Array.from(combined.entries())
    .sort((a, b) => b[1] - a[1])
    .slice(0, limit)
    .map(([label, weight]) => ({ label, weight }));
}

export function formatKindLabel(kind: MediaItem['kind']): string {
  switch (kind) {
    case 'agasobanuye':
      return 'Agasobanuye';
    case 'music_audio':
      return 'Audio';
    case 'music_video':
      return 'Music Video';
    case 'sports_player':
      return 'Sports';
    case 'gaming':
      return 'Gaming';
    case 'reel':
      return 'Reel';
    case 'trailer':
      return 'Trailer';
    case 'news':
      return 'News';
    default:
      return 'Media';
  }
}

export function getRecommendedMedia(
  user: UserProfile,
  media: MediaItem[],
  limit = 6
): RecommendedPick[] {
  const profile = buildEffectiveProfile(user, media);
  const eligible = media.filter((item) => {
    if (item.kind === 'news') return false;
    if (item.kind === 'agasobanuye' && !canWatchAgasobanuye(user)) return false;
    return true;
  });

  const scored: RecommendedPick[] = eligible.map((item) => {
    const catScore = (profile.categories[item.category] || 0) * 2.2;
    const kindScore = (profile.kinds[item.kind] || 0) * 1.4;
    const talent = item.translatorName || item.artistName || item.creatorName;
    const creatorScore = (profile.creators[talent] || 0) * 1.8;
    const uploadBonus = isUploadedMedia(item) ? 4.5 : 0;
    const popBonus =
      (item.trending ? 3 : 0) +
      (item.popular ? 2 : 0) +
      (item.featured ? 2.5 : 0) +
      Math.min(4, (item.likes || 0) / 800);
    const repeatPenalty = profile.recentIds.includes(item.id) ? -1.5 : 0;

    const total = catScore + kindScore + creatorScore + uploadBonus + popBonus + repeatPenalty;

    let reason = `Popular ${formatKindLabel(item.kind)} pick`;
    if (creatorScore >= catScore && creatorScore >= 3) {
      reason = `Matches your ${talent} taste`;
    } else if (catScore >= 3) {
      reason = `Because you like ${item.category}`;
    } else if (kindScore >= 3) {
      reason = `More ${formatKindLabel(item.kind)} for you`;
    } else if (isUploadedMedia(item)) {
      reason = 'Fresh PK upload';
    } else if (item.trending) {
      reason = 'Trending right now';
    }

    return { item, score: total, reason };
  });

  // Sort highest score first while diversifying kinds slightly in the top slice
  scored.sort((a, b) => b.score - a.score);
  const picks: RecommendedPick[] = [];
  const kindCounts = new Map<string, number>();

  for (const candidate of scored) {
    if (picks.length >= limit) break;
    const seen = kindCounts.get(candidate.item.kind) || 0;
    if (seen >= 2 && scored.length > limit * 2) continue;
    picks.push(candidate);
    kindCounts.set(candidate.item.kind, seen + 1);
  }

  // Backfill if diversity cap left empty slots
  if (picks.length < limit) {
    const pickedIds = new Set(picks.map((p) => p.item.id));
    for (const candidate of scored) {
      if (picks.length >= limit) break;
      if (!pickedIds.has(candidate.item.id)) {
        picks.push(candidate);
      }
    }
  }

  return picks;
}
