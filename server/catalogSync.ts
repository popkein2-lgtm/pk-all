import crypto from 'node:crypto';
import {
  AGASOBANUYE_CINEMA_IMG,
  FAVICON_EMBLEM_URL,
  GAMING_CITY_IMG,
  HERO_TRAILER_IMG,
  MUSIC_ARTIST_IMG,
  SPORTS_STADIUM_IMG,
  TRANSLATORS,
} from '../src/data/seedData.ts';
import type {
  CatalogSyncFeedConfig,
  CatalogSyncStatus,
  EpisodeItem,
  MediaItem,
  MediaKind,
} from '../src/types/pkall.ts';
import { detectVideoLink, getDirectDownloadUrl } from '../src/utils/videoLinks.ts';
import {
  isGenericPlaceholderThumbnail,
  resolveOriginalVideoMedia,
  upgradeMediaItemPoster,
} from '../src/utils/originalVideoCatalog.ts';
import {
  DEFAULT_RWANDA_MOVIE_FEEDS,
  DLS_2026_TOP_PLAYERS,
  GTA_VI_HEADLINE,
  HYPERFOCUS_COMEDIANS,
  HYPERFOCUS_RWANDA_CREATORS,
  HYPERFOCUS_RWANDA_TRANSLATORS,
  TOP_15_GAME_TRAILERS,
  TOP_30_SPORTS_STARS,
  TOP_50_MOVIE_TRAILERS,
  TRENDING_RWANDA_AFRICA_SONGS,
  isApprovedRwandaMovieHost,
} from './hyperfocusDirectory.ts';
import { loadStore, mirrorToSupabaseIfConfigured, saveStore } from './store.ts';

export const CATALOG_SYNC_INTERVAL_MS = 5 * 60 * 1000; // Every 5 minutes continuously every day (365 days/year)
export const AGASOBANUYE_SYNC_INTERVAL_MS = CATALOG_SYNC_INTERVAL_MS; // Every 5 minutes daily
export const CATALOG_SYNC_BURST_RUNS = 0; // No cooldown pause
export const CATALOG_SYNC_COOLDOWN_DAYS = 0;
export const CATALOG_SYNC_COOLDOWN_MS = CATALOG_SYNC_INTERVAL_MS;
const FETCH_TIMEOUT_MS = 12_000;
const FRESH_PUB_MAX_AGE_MS = 5 * 365 * 24 * 60 * 60 * 1000; // 2023 up to 2026+ permanently

interface CandidateEntry {
  kind: Exclude<MediaKind, 'news'>;
  title: string;
  description: string;
  category: string;
  year: string;
  qualityBadge: string;
  duration: string;
  mediaUrl: string;
  downloadUrl: string;
  thumbnailUrl: string;
  movieAddress?: string;
  videoType?: 'Filme gusa' | 'Serie gusa';
  seasonEpLabel?: string;
  seriesTitle?: string;
  translatorName?: string;
  translatorAvatar?: string;
  country?: string;
  pubTimestamp?: number;
  artistName?: string;
  albumName?: string;
  lyrics?: string;
  funnySound?: string;
  sourceFeedUrl?: string;
  popularityScore: number;
}

interface ArchiveSearchDoc {
  identifier?: string;
  title?: string;
  description?: string | string[];
  year?: string | number;
  creator?: string | string[];
  downloads?: number;
  item_size?: number;
}

interface ArchiveMetadataResponse {
  files?: Array<{
    name?: string;
    format?: string;
    length?: string;
    size?: string;
  }>;
  metadata?: {
    title?: string;
    description?: string | string[];
    year?: string | number;
    creator?: string | string[];
    subject?: string | string[];
  };
}

let syncInFlight = false;
let schedulerHandle: ReturnType<typeof setTimeout> | null = null;
let lastSyncAtMemory: number | null = null;
let nextSyncAtMemory: number | null = null;
let agasobanuyeLastAtMemory: number | null = null;
let agasobanuyeNextAtMemory: number | null = null;
let lastAddedMemory = 0;

function isSafeHttpsUrl(raw: string): boolean {
  try {
    const parsed = new URL(raw.trim());
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') return false;
    const h = parsed.hostname.toLowerCase().replace(/^\[|\]$/g, '');
    if (
      h === 'localhost' ||
      h === '0.0.0.0' ||
      h === '::1' ||
      h.endsWith('.local') ||
      h.endsWith('.internal') ||
      /^127\./.test(h) ||
      /^10\./.test(h) ||
      /^169\.254\./.test(h) ||
      /^192\.168\./.test(h) ||
      /^172\.(1[6-9]|2\d|3[0-1])\./.test(h)
    ) {
      return false;
    }
    return true;
  } catch {
    return false;
  }
}

function decodeXml(input: string): string {
  return input
    .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&apos;/g, "'")
    .replace(/<[^>]+>/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function extractXmlTag(block: string, tagName: string): string {
  const re = new RegExp(`<${tagName}[^>]*>([\\s\\S]*?)<\\/${tagName}>`, 'i');
  const match = block.match(re);
  return match ? decodeXml(match[1]) : '';
}

function normalizeKey(str: string): string {
  return str
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '')
    .trim();
}

function flattenText(value: string | string[] | undefined): string {
  if (!value) return '';
  return Array.isArray(value) ? value.join(' ').trim() : String(value).trim();
}

function sanitizeYear(raw: string | number | undefined): string {
  const str = String(raw || '').match(/\b(19\d{2}|20\d{2})\b/)?.[1];
  return str || String(new Date().getFullYear());
}

function extractStrictYear(raw: string | number | undefined): number | null {
  const match = String(raw || '').match(/\b(19\d{2}|20\d{2})\b/);
  if (!match) return null;
  const num = Number.parseInt(match[1], 10);
  return Number.isFinite(num) ? num : null;
}

function parseTimestamp(raw: string | number | undefined): number | undefined {
  if (typeof raw === 'number' && Number.isFinite(raw) && raw > 1_000_000_000) {
    return raw < 10_000_000_000 ? raw * 1000 : raw;
  }
  if (typeof raw === 'string' && raw.trim()) {
    const parsed = Date.parse(raw.trim());
    if (Number.isFinite(parsed)) return parsed;
  }
  return undefined;
}

function isFreshCandidate(yearRaw: string | number | undefined, pubTimestamp?: number): boolean {
  const now = Date.now();
  const minYear = 2023; // Accept all releases from 2023 up to 2026+
  if (pubTimestamp && pubTimestamp <= now + 86_400_000) {
    if (now - pubTimestamp <= FRESH_PUB_MAX_AGE_MS) {
      return true;
    }
  }
  const strictYear = extractStrictYear(yearRaw);
  if (strictYear !== null) {
    return strictYear >= minYear;
  }
  // If neither a fresh publication date nor a recent release year is present, skip old/undated media
  return false;
}

function stripExternalLinksAndDomains(input: string): string {
  return input
    .replace(/https?:\/\/\S+/gi, '')
    .replace(/\bwww\.[a-z0-9.-]+\.[a-z]{2,}\S*/gi, '')
    .replace(/\b(?:agasobanuyenow|agasobanuyefilms|oshakulfilms|oshakulfirms|oshakuru|oshakur|oshakul|paterofilms|paterofirms|rebamovies|rebamovie|reba\s*movie|youtube|youtu\.be|dailymotion|vimeo|archive\.org)(?:\.[a-z]{2,})?\b/gi, '')
    .replace(/\s{2,}/g, ' ')
    .replace(/^[·|\-\s,:]+|[·|\-\s,:]+$/g, '')
    .trim();
}

const TRANSLATOR_ALIASES: Array<{ alias: string; canonical: string }> = [
  { alias: 'rocky kimomo', canonical: 'Rocky Kimomo' },
  { alias: 'rocky', canonical: 'Rocky Kimomo' },
  { alias: 'junior giti', canonical: 'Junior Giti' },
  { alias: 'giti', canonical: 'Junior Giti' },
  { alias: 'savimbi', canonical: 'Savimbi' },
  { alias: 'sankara da premier', canonical: 'Sankara Da Premier' },
  { alias: 'sankara', canonical: 'Sankara Da Premier' },
  { alias: 'yanga', canonical: 'Yanga' },
  { alias: 'gaheza simba', canonical: 'Gaheza Simba' },
  { alias: 'gaheza', canonical: 'Gaheza Simba' },
  { alias: 'siniya kwifarashi', canonical: 'Siniya Kwifarashi' },
  { alias: 'siniya', canonical: 'Siniya Kwifarashi' },
  { alias: 'perfect', canonical: 'Perfect' },
  { alias: 'b the great', canonical: 'B The Great' },
  { alias: 'pk sound', canonical: 'PK Sound' },
  { alias: 'master p', canonical: 'Master P' },
  { alias: 'sikov', canonical: 'Sikov' },
  { alias: 'king jonathan', canonical: 'King Jonathan' },
  { alias: 'jonathan', canonical: 'King Jonathan' },
  { alias: 'dylan kabaka', canonical: 'Dylan Kabaka' },
  { alias: 'dylan', canonical: 'Dylan Kabaka' },
  { alias: 'senior kwifarashi', canonical: 'Senior Kwifarashi' },
  { alias: 'mr fire', canonical: 'Mr Fire' },
  { alias: 'chappa uno', canonical: 'Chappa Uno' },
  { alias: 'chappa', canonical: 'Chappa Uno' },
  { alias: 'kappo kirimbuzi', canonical: 'Kappo Kirimbuzi' },
  { alias: 'kappo', canonical: 'Kappo Kirimbuzi' },
  { alias: 'mungeli', canonical: 'Mungeli' },
  { alias: 'moses legend', canonical: 'Moses Legend' },
  { alias: 'moses', canonical: 'Moses Legend' },
];

function resolveCanonicalTranslator(raw: string): { name: string; avatar: string } | null {
  const lower = raw.trim().toLowerCase();
  if (!lower) return null;
  const exact = TRANSLATORS.find((t) => t.name.toLowerCase() === lower);
  if (exact) return { name: exact.name, avatar: exact.avatar };
  const aliasMatch = TRANSLATOR_ALIASES.find(
    (entry) => lower === entry.alias || new RegExp(`\\b${entry.alias.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\b`, 'i').test(lower)
  );
  if (aliasMatch) {
    const matched = TRANSLATORS.find((t) => t.name === aliasMatch.canonical);
    return {
      name: matched?.name || aliasMatch.canonical,
      avatar: matched?.avatar || FAVICON_EMBLEM_URL,
    };
  }
  const pdfMatch = HYPERFOCUS_RWANDA_TRANSLATORS.find((name) => {
    const escaped = name.toLowerCase().replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    return new RegExp(`\\b${escaped}\\b`, 'i').test(lower);
  });
  if (pdfMatch) {
    const matched = TRANSLATORS.find((t) => t.name.toLowerCase() === pdfMatch.toLowerCase());
    return {
      name: matched?.name || pdfMatch,
      avatar: matched?.avatar || FAVICON_EMBLEM_URL,
    };
  }
  return null;
}

function extractLabeledField(text: string, labels: string[]): string | undefined {
  for (const label of labels) {
    const re = new RegExp(`(?:^|[\\n\\r|·•])\\s*${label}\\s*[:\\-]\\s*([^\\n\\r|·•]{2,120})`, 'i');
    const match = text.match(re);
    if (match?.[1]?.trim()) {
      return match[1].trim();
    }
  }
  return undefined;
}

function extractExplicitTranslatorName(text: string): string | undefined {
  const labeled = extractLabeledField(text, [
    'translator',
    'umusobanuzi',
    'yasobanuwe na',
    'yashyizweho na',
    'dubbed by',
    'translated by',
    'narrated by',
    'voice by',
    'by',
  ]);
  if (labeled) {
    const cleaned = stripExternalLinksAndDomains(labeled)
      .split(/[,;/(\[]/)[0]
      .trim()
      .slice(0, 48);
    if (cleaned && cleaned.length >= 2 && !/^(hd|4k|1080p|720p|film|movie|serie|series|agasobanuye)$/i.test(cleaned)) {
      return cleaned;
    }
  }
  const inlineMatch = text.match(
    /\b(?:yasobanuwe\s+na|translated\s+by|dubbed\s+by|umusobanuzi\s*[:\-]?|translator\s*[:\-]?)\s+([A-Za-z][A-Za-z0-9\s.'-]{1,36}?)(?=\s*(?:[,;|•·()\[\]]|\b(?:20\d{2}|19\d{2}|full|hd|4k|1080p|720p|movie|film|ep|episode|season|part|igice)\b|$))/i
  );
  if (inlineMatch?.[1]?.trim()) {
    return stripExternalLinksAndDomains(inlineMatch[1]).slice(0, 48);
  }
  return undefined;
}

function extractQualityBadge(text: string, fallback = 'HD'): string {
  const explicit = extractLabeledField(text, ['quality', 'ubwiza', 'resolution']);
  const source = `${explicit || ''} ${text}`;
  if (/\b4k\b|\b2160p\b/i.test(source)) return '4K UHD';
  if (/\b1080p\b|\bfull\s*hd\b|\bfhd\b/i.test(source)) return '1080P HD';
  if (/\b720p\b/i.test(source)) return '720P HD';
  if (/\bcam(?:rip)?\b/i.test(source)) return 'CAM';
  if (/\bhd\b|\bhdtv\b|\bweb-?dl\b|\bbluray\b/i.test(source)) return 'HD';
  return fallback;
}

function extractDurationHint(text: string, fallback = '1h 45m'): string {
  const explicit = extractLabeledField(text, ['duration', 'runtime', 'length', 'igihe']);
  const source = explicit || text;
  const hm = source.match(/\b(\d{1,2})\s*(?:h|hr|hrs|hour|hours)\s*(?:(\d{1,2})\s*(?:m|min|mins|minute|minutes))?\b/i);
  if (hm) {
    const h = Number(hm[1]);
    const m = hm[2] ? Number(hm[2]) : 0;
    return m > 0 ? `${h}h ${m}m` : `${h}h`;
  }
  const minOnly = source.match(/\b(\d{2,3})\s*(?:m|min|mins|minute|minutes)\b/i);
  if (minOnly) {
    const totalMin = Number(minOnly[1]);
    if (totalMin >= 20 && totalMin <= 420) {
      const h = Math.floor(totalMin / 60);
      const m = totalMin % 60;
      return h > 0 ? `${h}h ${m}m` : `${m}m`;
    }
  }
  const clock = source.match(/\b(\d{1,2}:\d{2}(?::\d{2})?)\b/);
  if (clock) return clock[1];
  return explicit ? formatDuration(explicit, fallback) : fallback;
}

function extractGenreCategory(text: string, tags: string[] = [], fallback = 'Action'): string {
  const explicit = extractLabeledField(text, ['genre', 'category', 'categories', 'ubwoko']);
  const pool = [explicit || '', ...tags, text].join(' ');
  const knownGenres: Array<{ pattern: RegExp; label: string }> = [
    { pattern: /\bsci[\s-]?fi\b|science\s*fiction/i, label: 'Sci-Fi' },
    { pattern: /\baction\b/i, label: 'Action' },
    { pattern: /\bcomedy\b|\bcomic\b/i, label: 'Comedy' },
    { pattern: /\bhorror\b/i, label: 'Horror' },
    { pattern: /\bthriller\b/i, label: 'Thriller' },
    { pattern: /\bromance\b|\bromantic\b/i, label: 'Romance' },
    { pattern: /\bdrama\b/i, label: 'Drama' },
    { pattern: /\banimation\b|\banimated\b|\bcartoon\b/i, label: 'Animation' },
    { pattern: /\badventure\b/i, label: 'Adventure' },
    { pattern: /\bfantasy\b/i, label: 'Fantasy' },
    { pattern: /\bcrime\b/i, label: 'Crime' },
    { pattern: /\bwar\b|\bmilitary\b/i, label: 'War' },
    { pattern: /\bdocumentary\b/i, label: 'Documentary' },
    { pattern: /\bmystery\b/i, label: 'Mystery' },
  ];
  for (const g of knownGenres) {
    if (g.pattern.test(pool)) return g.label;
  }
  if (explicit) {
    const clean = stripExternalLinksAndDomains(explicit).split(/[,;/]/)[0].trim().slice(0, 32);
    if (clean) return clean;
  }
  return fallback;
}

function extractFirstHtmlImage(rawHtml: string): string {
  const match = rawHtml.match(/<img[^>]+src=["'](https?:\/\/[^"']+)["']/i);
  return match?.[1] && isSafeHttpsUrl(match[1]) ? match[1] : '';
}

function extractJsonLdMovieMeta(html: string): {
  title?: string;
  description?: string;
  year?: string;
  image?: string;
  duration?: string;
  genre?: string;
  country?: string;
  translator?: string;
  videoUrl?: string;
} {
  const blocks = [...html.matchAll(/<script[^>]+type=["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi)];
  for (const b of blocks) {
    try {
      const parsed = JSON.parse(b[1].trim()) as Record<string, unknown> | Array<Record<string, unknown>>;
      const nodes = Array.isArray(parsed)
        ? parsed
        : Array.isArray(parsed['@graph'])
          ? (parsed['@graph'] as Array<Record<string, unknown>>)
          : [parsed];
      for (const node of nodes) {
        if (!node || typeof node !== 'object') continue;
        const typeStr = String(node['@type'] || '');
        if (!/movie|video|tvseries|tvepisode|article|blogposting/i.test(typeStr)) continue;
        const rawImg = node.image;
        const image =
          typeof rawImg === 'string'
            ? rawImg
            : Array.isArray(rawImg) && typeof rawImg[0] === 'string'
              ? rawImg[0]
              : rawImg && typeof rawImg === 'object' && typeof (rawImg as { url?: unknown }).url === 'string'
                ? String((rawImg as { url: string }).url)
                : undefined;
        const rawCountry = node.countryOfOrigin;
        const country =
          typeof rawCountry === 'string'
            ? rawCountry
            : rawCountry && typeof rawCountry === 'object' && typeof (rawCountry as { name?: unknown }).name === 'string'
              ? String((rawCountry as { name: string }).name)
              : undefined;
        const rawAuthor = node.author;
        const translator =
          typeof rawAuthor === 'string'
            ? rawAuthor
            : rawAuthor && typeof rawAuthor === 'object' && typeof (rawAuthor as { name?: unknown }).name === 'string'
              ? String((rawAuthor as { name: string }).name)
              : undefined;
        const rawDur = typeof node.duration === 'string' ? node.duration : undefined;
        const isoDur = rawDur?.match(/^PT(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?$/i);
        const duration = isoDur
          ? `${isoDur[1] ? `${isoDur[1]}h ` : ''}${isoDur[2] ? `${isoDur[2]}m` : ''}`.trim() || undefined
          : rawDur;
        const genre = Array.isArray(node.genre)
          ? node.genre.map(String).join(', ')
          : typeof node.genre === 'string'
            ? node.genre
            : undefined;
        const videoUrl =
          typeof node.contentUrl === 'string'
            ? node.contentUrl
            : typeof node.embedUrl === 'string'
              ? node.embedUrl
              : undefined;
        return {
          title: typeof node.name === 'string' ? node.name : typeof node.headline === 'string' ? node.headline : undefined,
          description: typeof node.description === 'string' ? node.description : undefined,
          year: typeof node.datePublished === 'string' ? node.datePublished : typeof node.dateCreated === 'string' ? node.dateCreated : undefined,
          image: image && isSafeHttpsUrl(image) ? image : undefined,
          duration,
          genre,
          country,
          translator,
          videoUrl: videoUrl && isSafeHttpsUrl(videoUrl) ? videoUrl : undefined,
        };
      }
    } catch {
      // Skip malformed JSON-LD block
    }
  }
  return {};
}

async function fetchApprovedSourcePostDetails(postUrl: string): Promise<{
  description?: string;
  year?: string;
  thumbnailUrl?: string;
  duration?: string;
  genre?: string;
  country?: string;
  translator?: string;
  quality?: string;
  videoUrl?: string;
} | null> {
  if (!isSafeHttpsUrl(postUrl) || !isApprovedRwandaMovieHost(postUrl)) return null;
  try {
    const res = await fetch(postUrl, {
      signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
      headers: { 'User-Agent': 'PKAllMediaSync/1.0' },
    });
    if (!res.ok) return null;
    const ct = res.headers.get('content-type') || '';
    if (!ct.includes('html')) return null;
    const html = await res.text();
    const ld = extractJsonLdMovieMeta(html);
    const ogDesc =
      html.match(/<meta[^>]+property=["']og:description["'][^>]+content=["']([^"']+)["']/i)?.[1] ||
      html.match(/<meta[^>]+name=["']description["'][^>]+content=["']([^"']+)["']/i)?.[1] ||
      '';
    const ogImg =
      html.match(/<meta[^>]+property=["']og:image["'][^>]+content=["']([^"']+)["']/i)?.[1] || '';
    const dateMeta =
      html.match(/<meta[^>]+property=["']article:published_time["'][^>]+content=["']([^"']+)["']/i)?.[1] ||
      html.match(/"datePublished"\s*:\s*"([^"]+)"/i)?.[1] ||
      '';
    const videoSrc =
      html.match(/<video[^>]+src=["']([^"']+)["']/i)?.[1] ||
      html.match(/<source[^>]+src=["']([^"']+\.(?:mp4|webm|m3u8)[^"']*)["']/i)?.[1] ||
      html.match(/<iframe[^>]+src=["'](https?:\/\/[^"']+)["']/i)?.[1] ||
      '';
    const plainBody = decodeXml(
      html
        .replace(/<script[\s\S]*?<\/script>/gi, ' ')
        .replace(/<style[\s\S]*?<\/style>/gi, ' ')
        .slice(0, 45_000)
    );
    const labeledDesc = extractLabeledField(plainBody, ['synopsis', 'incamake', 'description', 'story']);
    const description = stripExternalLinksAndDomains(ld.description || decodeXml(ogDesc) || labeledDesc || '');
    const labeledYear = extractLabeledField(plainBody, ['year', 'umwaka', 'release year', 'released']);
    const year = ld.year || labeledYear || dateMeta || undefined;
    const translator =
      extractExplicitTranslatorName(plainBody) ||
      (ld.translator ? stripExternalLinksAndDomains(ld.translator) : undefined);
    const duration = ld.duration || extractDurationHint(plainBody, '') || undefined;
    const genre = ld.genre || extractLabeledField(plainBody, ['genre', 'category', 'ubwoko']) || undefined;
    const country = ld.country || extractLabeledField(plainBody, ['country', 'igihugu']) || undefined;
    const quality = extractQualityBadge(plainBody, '');
    const thumbnailUrl =
      ld.image || (ogImg && isSafeHttpsUrl(ogImg) ? ogImg : extractFirstHtmlImage(html)) || undefined;
    return {
      description: description || undefined,
      year,
      thumbnailUrl,
      duration,
      genre,
      country,
      translator,
      quality: quality || undefined,
      videoUrl: ld.videoUrl || (videoSrc && isSafeHttpsUrl(videoSrc) ? videoSrc : undefined),
    };
  } catch {
    return null;
  }
}

function detectRwandaTranslator(text: string, fallback?: string): { name: string; avatar: string } {
  if (fallback?.trim()) {
    const resolved = resolveCanonicalTranslator(fallback);
    if (resolved) return resolved;
    const cleanFallback = stripExternalLinksAndDomains(fallback).slice(0, 48);
    if (cleanFallback && cleanFallback.length >= 2) {
      return { name: cleanFallback, avatar: FAVICON_EMBLEM_URL };
    }
  }
  const fromText = resolveCanonicalTranslator(text);
  if (fromText) return fromText;
  const extracted = extractExplicitTranslatorName(text);
  if (extracted) {
    const resolvedExtracted = resolveCanonicalTranslator(extracted);
    if (resolvedExtracted) return resolvedExtracted;
    return { name: extracted, avatar: FAVICON_EMBLEM_URL };
  }
  return pickTranslatorName(text);
}

function extractCountryHint(text: string, explicit?: string): string {
  if (explicit && explicit.trim()) {
    return stripExternalLinksAndDomains(explicit).slice(0, 48) || 'Rwanda';
  }
  const lower = text.toLowerCase();
  if (lower.includes('korea') || lower.includes('k-drama') || lower.includes('korean')) return 'South Korea';
  if (lower.includes('india') || lower.includes('bollywood') || lower.includes('hindi')) return 'India';
  if (lower.includes('turk') || lower.includes('turkey')) return 'Turkey';
  if (lower.includes('china') || lower.includes('chinese')) return 'China';
  if (lower.includes('nigeri') || lower.includes('nollywood')) return 'Nigeria';
  if (lower.includes('usa') || lower.includes('american') || lower.includes('hollywood')) return 'United States';
  if (lower.includes('france') || lower.includes('french')) return 'France';
  if (lower.includes('philippin') || lower.includes('tagalog')) return 'Philippines';
  return 'Rwanda / International';
}

function formatDuration(rawLen: string | undefined, fallback = '02:30'): string {
  if (!rawLen) return fallback;
  const trimmed = rawLen.trim();
  if (/^\d{1,2}:\d{2}(:\d{2})?$/.test(trimmed)) return trimmed;
  const sec = Number.parseFloat(trimmed);
  if (!Number.isFinite(sec) || sec <= 0) return fallback;
  const total = Math.round(sec);
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = total % 60;
  if (h > 0) return `${h}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}

function parseSeasonEpisode(rawTitle: string): {
  seriesTitle: string;
  seasonEpLabel: string;
} | null {
  const seMatch = rawTitle.match(/\b(?:S|Season\s*)(\d{1,2})\s*[-_.\s]*(?:E|EP|Episode\s*)(\d{1,3})\b/i);
  if (seMatch) {
    const label = `S${Number(seMatch[1])} EP${Number(seMatch[2])}`;
    const base = rawTitle.replace(seMatch[0], '').replace(/[-_:·|\s]+$/g, '').trim();
    return {
      seriesTitle: base || rawTitle,
      seasonEpLabel: label,
    };
  }
  const epOnly = rawTitle.match(/\b(?:EP|Episode|Part|Igice(?:\s+cya)?)\s*(\d{1,3})\b/i);
  if (epOnly) {
    const label = `S1 EP${Number(epOnly[1])}`;
    const base = rawTitle.replace(epOnly[0], '').replace(/[-_:·|\s]+$/g, '').trim();
    return {
      seriesTitle: base || rawTitle,
      seasonEpLabel: label,
    };
  }
  return null;
}

function getFallbackThumb(kind: Exclude<MediaKind, 'news'>, title = '', category = ''): string {
  return resolveOriginalVideoMedia({ kind, title, category }).thumbnailUrl;
}

function scoreCatalogPlacement(entry: CandidateEntry, rankIndex: number): {
  featured: boolean;
  trending: boolean;
  popular: boolean;
} {
  const yearNum = Number.parseInt(entry.year, 10) || 2024;
  const isRecent = yearNum >= new Date().getFullYear() - 1;
  const isHighQuality = /4K|1080|HD|S\d+\s*EP\d+/i.test(entry.qualityBadge);
  const score =
    entry.popularityScore +
    (isRecent ? 35 : 0) +
    (isHighQuality ? 25 : 0) +
    (entry.lyrics ? 15 : 0) +
    (entry.seasonEpLabel ? 20 : 0) +
    (rankIndex === 0 ? 25 : 0);

  return {
    featured: score >= 70 || (rankIndex === 0 && (entry.kind === 'agasobanuye' || entry.kind === 'trailer' || entry.category === 'Comedy')),
    trending: true,
    popular: score >= 25 || isRecent || Boolean(entry.seasonEpLabel) || entry.category === 'Comedy',
  };
}

function pickTranslatorName(seedText: string, override?: string): { name: string; avatar: string } {
  if (override?.trim()) {
    const resolved = resolveCanonicalTranslator(override);
    if (resolved) return resolved;
  }
  const idx =
    seedText.split('').reduce((acc, ch) => acc + ch.charCodeAt(0), 0) %
    Math.max(1, TRANSLATORS.length);
  const chosen = TRANSLATORS[idx];
  return {
    name: chosen?.name || 'Rocky Kimomo',
    avatar: chosen?.avatar || FAVICON_EMBLEM_URL,
  };
}

async function fetchLyricsBestEffort(title: string, artist?: string): Promise<string> {
  const cleanTitle = title
    .replace(/\((?:official|audio|video|lyrics?|hd|4k)[^)]*\)/gi, '')
    .replace(/\[(?:official|audio|video|lyrics?|hd|4k)[^\]]*\]/gi, '')
    .trim();
  if (!cleanTitle) return '';
  try {
    const params = new URLSearchParams({ q: [cleanTitle, artist || ''].filter(Boolean).join(' ') });
    const res = await fetch(`https://lrclib.net/api/search?${params.toString()}`, {
      signal: AbortSignal.timeout(4500),
      headers: { 'User-Agent': 'PKAllCatalog/1.0' },
    });
    if (!res.ok) return '';
    const list = (await res.json()) as Array<{ syncedLyrics?: string; plainLyrics?: string }>;
    const best = list.find((row) => row.syncedLyrics || row.plainLyrics);
    return (best?.syncedLyrics || best?.plainLyrics || '').trim().slice(0, 12_000);
  } catch {
    return '';
  }
}

async function fetchArchiveDirectCandidates(config: {
  kind: Exclude<MediaKind, 'news'>;
  query: string;
  category: string;
  mediaType: 'video' | 'audio';
  maxItems: number;
  qualityBadge: string;
}): Promise<CandidateEntry[]> {
  try {
    const searchParams = new URLSearchParams({
      q: config.query,
      rows: String(Math.max(4, config.maxItems * 2)),
      page: '1',
      output: 'json',
    });
    searchParams.append('fl[]', 'identifier');
    searchParams.append('fl[]', 'title');
    searchParams.append('fl[]', 'description');
    searchParams.append('fl[]', 'year');
    searchParams.append('fl[]', 'creator');
    searchParams.append('fl[]', 'downloads');
    searchParams.append('sort[]', 'downloads desc');

    const searchRes = await fetch(`https://archive.org/advancedsearch.php?${searchParams.toString()}`, {
      signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
      headers: { 'User-Agent': 'PKAllMediaSync/1.0' },
    });
    if (!searchRes.ok) return [];
    const searchJson = (await searchRes.json()) as {
      response?: { docs?: ArchiveSearchDoc[] };
    };
    const docs = searchJson.response?.docs || [];
    const results: CandidateEntry[] = [];

    for (const doc of docs) {
      if (results.length >= config.maxItems) break;
      const identifier = (doc.identifier || '').trim();
      if (!identifier) continue;

      try {
        const metaRes = await fetch(
          `https://archive.org/metadata/${encodeURIComponent(identifier)}`,
          { signal: AbortSignal.timeout(6500) }
        );
        if (!metaRes.ok) continue;
        const meta = (await metaRes.json()) as ArchiveMetadataResponse;
        const files = meta.files || [];

        const targetFile =
          config.mediaType === 'audio'
            ? files.find((f) => typeof f.name === 'string' && /\.mp3$/i.test(f.name) && !f.name.includes('_vbr'))
            : files.find((f) => typeof f.name === 'string' && /\.(mp4|webm)$/i.test(f.name) && !/\.ia\.mp4$/i.test(f.name)) ||
              files.find((f) => typeof f.name === 'string' && /\.mp4$/i.test(f.name));

        if (!targetFile?.name) continue;
        const directUrl = `https://archive.org/download/${encodeURIComponent(identifier)}/${targetFile.name
          .split('/')
          .map(encodeURIComponent)
          .join('/')}`;
        const posterUrl = `https://archive.org/services/img/${encodeURIComponent(identifier)}`;
        const rawTitle = stripExternalLinksAndDomains(
          (flattenText(doc.title) || flattenText(meta.metadata?.title) || identifier).replace(/[_]+/g, ' ')
        ).slice(0, 120);
        if (!rawTitle) continue;
        const yearValue = doc.year ?? meta.metadata?.year;
        if (!isFreshCandidate(yearValue)) continue;
        const rawDesc = stripExternalLinksAndDomains(
          (flattenText(doc.description) ||
            flattenText(meta.metadata?.description) ||
            `${rawTitle} · Direct HD stream available on PK All.`)
            .replace(/<[^>]+>/g, ' ')
        );
        const creator = flattenText(doc.creator) || flattenText(meta.metadata?.creator) || 'PK All Official';
        const year = sanitizeYear(yearValue);
        const downloads = Number(doc.downloads || 0);
        const se = config.kind === 'agasobanuye' ? parseSeasonEpisode(rawTitle) : null;
        const translatorInfo =
          config.kind === 'agasobanuye' ? detectRwandaTranslator(`${rawTitle} ${rawDesc}`) : undefined;
        const lyrics =
          config.kind === 'music_audio' || config.kind === 'music_video'
            ? await fetchLyricsBestEffort(rawTitle, creator)
            : '';

        results.push({
          kind: config.kind,
          title: rawTitle,
          description: (rawDesc || `${rawTitle} · Direct HD stream available on PK All.`).slice(0, 800),
          category: config.category,
          year,
          qualityBadge: se ? `${se.seasonEpLabel} · ${config.qualityBadge}` : config.qualityBadge,
          duration: formatDuration(targetFile.length, config.mediaType === 'audio' ? '03:20' : '04:15'),
          mediaUrl: directUrl,
          downloadUrl: directUrl,
          thumbnailUrl: posterUrl,
          movieAddress: config.kind === 'agasobanuye' ? directUrl : undefined,
          videoType: config.kind === 'agasobanuye' ? (se ? 'Serie gusa' : 'Filme gusa') : undefined,
          seasonEpLabel: se?.seasonEpLabel,
          seriesTitle: se?.seriesTitle,
          translatorName: translatorInfo?.name,
          translatorAvatar: translatorInfo?.avatar,
          country: config.kind === 'agasobanuye' ? extractCountryHint(rawDesc) : undefined,
          pubTimestamp: Date.now(),
          artistName: config.kind === 'music_audio' || config.kind === 'music_video' ? creator.slice(0, 64) : undefined,
          albumName: config.kind === 'music_audio' || config.kind === 'music_video' ? 'PK All Direct Audio' : undefined,
          lyrics: lyrics || undefined,
          popularityScore: downloads > 5000 ? 85 : downloads > 1000 ? 60 : downloads > 250 ? 40 : 25,
        });
      } catch {
        // Skip unreachable item metadata
      }
    }
    return results;
  } catch {
    return [];
  }
}

async function fetchCustomFeedCandidates(feed: CatalogSyncFeedConfig): Promise<CandidateEntry[]> {
  if (!feed.enabled || !isSafeHttpsUrl(feed.url)) return [];
  // Strictly restrict Agasobanuye movie feeds to the 4 approved Rwandan translator sites
  if (feed.kind === 'agasobanuye' && !isApprovedRwandaMovieHost(feed.url)) {
    return [];
  }
  try {
    const res = await fetch(feed.url, {
      signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
      headers: { 'User-Agent': 'PKAllMediaSync/1.0' },
    });
    if (!res.ok) return [];
    const contentType = res.headers.get('content-type') || '';
    const text = await res.text();
    const candidates: CandidateEntry[] = [];

    // 1) JSON feed support (array or { items: [...] })
    if (contentType.includes('json') || text.trim().startsWith('{') || text.trim().startsWith('[')) {
      try {
        const parsed = JSON.parse(text) as unknown;
        const rows = Array.isArray(parsed)
          ? parsed
          : (parsed as { items?: unknown[]; data?: unknown[] }).items ||
            (parsed as { data?: unknown[] }).data ||
            [];
        for (const row of rows.slice(0, 10)) {
          if (!row || typeof row !== 'object') continue;
          const obj = row as Record<string, unknown>;
          const rawUrl = String(obj.mediaUrl || obj.videoUrl || obj.audioUrl || obj.url || '').trim();
          const title = stripExternalLinksAndDomains(String(obj.title || '').trim());
          if (!title || !rawUrl || !isSafeHttpsUrl(rawUrl)) continue;
          const rawYearField =
            (obj.year || obj.releaseYear || obj.releaseDate || obj.released || obj.updatedAt || obj.publishedAt || obj.pubDate) as
              | string
              | number
              | undefined;
          const pubTs = parseTimestamp((obj.updatedAt || obj.publishedAt || obj.pubDate || obj.releaseDate) as string | number | undefined);
          if (!isFreshCandidate(rawYearField || title, pubTs)) continue;
          const detected = detectVideoLink(rawUrl);
          const normalizedUrl = detected?.normalizedUrl || rawUrl;
          const se = feed.kind === 'agasobanuye' ? parseSeasonEpisode(String(obj.seasonEpisode || title)) : null;
          const rawBody = String(
            obj.description || obj.synopsis || obj.summary || obj.overview || `${title} · Available on PK All.`
          ).trim();
          const rawDesc = stripExternalLinksAndDomains(rawBody);
          const rawArtist = obj.artistName ? String(obj.artistName).trim() : '';
          const rawLyrics = obj.lyrics ? String(obj.lyrics).trim() : '';
          const fetchedLyrics =
            !rawLyrics && (feed.kind === 'music_audio' || feed.kind === 'music_video')
              ? await fetchLyricsBestEffort(title, rawArtist)
              : '';
          const dl = String(obj.downloadUrl || '').trim();
          const combinedText = `${title}\n${rawBody}\n${String(obj.genre || obj.category || '')}`;
          const translatorInfo =
            feed.kind === 'agasobanuye'
              ? detectRwandaTranslator(
                  combinedText,
                  typeof obj.translatorName === 'string'
                    ? obj.translatorName
                    : typeof obj.translator === 'string'
                      ? obj.translator
                      : feed.translatorName
                )
              : undefined;
          const customTranslatorAvatar =
            typeof obj.translatorAvatar === 'string' && isSafeHttpsUrl(obj.translatorAvatar)
              ? obj.translatorAvatar.trim()
              : translatorInfo?.avatar;
          const genreValue =
            feed.kind === 'agasobanuye'
              ? extractGenreCategory(
                  combinedText,
                  Array.isArray(obj.genres) ? obj.genres.map(String) : [String(obj.genre || obj.category || '')],
                  feed.category || 'Action'
                )
              : String(obj.category || feed.category || feed.label || 'Featured').slice(0, 64);
          const explicitCountry =
            typeof obj.country === 'string'
              ? obj.country
              : extractLabeledField(rawBody, ['country', 'igihugu']);
          const explicitYear =
            extractStrictYear(obj.year as string | number | undefined) ||
            extractStrictYear(obj.releaseYear as string | number | undefined) ||
            extractStrictYear(obj.releaseDate as string | number | undefined) ||
            extractStrictYear(extractLabeledField(rawBody, ['year', 'umwaka', 'released', 'release year'])) ||
            extractStrictYear(title);
          const resolvedYear = explicitYear ? String(explicitYear) : sanitizeYear(rawYearField);
          const baseQuality =
            feed.kind === 'agasobanuye'
              ? extractQualityBadge(`${String(obj.qualityBadge || obj.quality || '')} ${combinedText}`, 'HD')
              : String(obj.qualityBadge || 'HD');
          const resolvedQuality = (se ? `${se.seasonEpLabel} · ${baseQuality}` : baseQuality).slice(0, 32);
          const resolvedDuration =
            feed.kind === 'agasobanuye'
              ? formatDuration(String(obj.duration || obj.runtime || ''), extractDurationHint(rawBody, '1h 45m'))
              : formatDuration(String(obj.duration || ''), feed.kind === 'music_audio' ? '03:20' : '04:00');
          const explicitThumb =
            (typeof obj.thumbnailUrl === 'string' && isSafeHttpsUrl(obj.thumbnailUrl) && obj.thumbnailUrl) ||
            (typeof obj.posterUrl === 'string' && isSafeHttpsUrl(obj.posterUrl) && obj.posterUrl) ||
            (typeof obj.image === 'string' && isSafeHttpsUrl(obj.image) && obj.image) ||
            '';

          candidates.push({
            kind: feed.kind,
            title: title.slice(0, 140),
            description: (rawDesc || `${title} · Available on PK All.`).slice(0, 1200),
            category: genreValue.slice(0, 64),
            year: resolvedYear,
            qualityBadge: resolvedQuality,
            duration: resolvedDuration,
            mediaUrl: normalizedUrl,
            downloadUrl: dl && isSafeHttpsUrl(dl) ? dl : getDirectDownloadUrl(normalizedUrl) || normalizedUrl,
            thumbnailUrl: explicitThumb || detected?.autoPosterUrl || getFallbackThumb(feed.kind),
            movieAddress: feed.kind === 'agasobanuye' ? String(obj.movieAddress || normalizedUrl) : undefined,
            videoType:
              feed.kind === 'agasobanuye'
                ? obj.videoType === 'Serie gusa' || se || /\b(series|serie|season\s*\d+)\b/i.test(combinedText)
                  ? 'Serie gusa'
                  : 'Filme gusa'
                : undefined,
            seasonEpLabel: se?.seasonEpLabel || (typeof obj.episodeLabel === 'string' ? obj.episodeLabel : undefined),
            seriesTitle: se?.seriesTitle || (typeof obj.seriesTitle === 'string' ? obj.seriesTitle : undefined),
            translatorName: translatorInfo?.name,
            translatorAvatar: customTranslatorAvatar,
            country:
              feed.kind === 'agasobanuye'
                ? extractCountryHint(combinedText, explicitCountry)
                : undefined,
            pubTimestamp: pubTs || Date.now(),
            artistName: rawArtist || undefined,
            albumName: typeof obj.albumName === 'string' ? obj.albumName : undefined,
            lyrics: rawLyrics || fetchedLyrics || undefined,
            sourceFeedUrl: feed.url,
            popularityScore: Number(obj.popularityScore || obj.views || 0) > 1000 ? 75 : 45,
          });
        }
        return candidates;
      } catch {
        // Fall through to XML/RSS/HTML parser
      }
    }

    // 2) XML / Atom / YouTube RSS feed support
    const itemBlocks = [
      ...text.matchAll(/<(?:item|entry)\b[^>]*>([\s\S]*?)<\/(?:item|entry)>/gi),
    ].map((m) => m[1]);

    if (itemBlocks.length > 0) {
      for (const block of itemBlocks.slice(0, 8)) {
        const rawItemTitle = extractXmlTag(block, 'title');
        const title = stripExternalLinksAndDomains(rawItemTitle);
        if (!title) continue;
        const enclosureUrl =
          block.match(/<enclosure[^>]+url=["']([^"']+)["']/i)?.[1] ||
          block.match(/<media:content[^>]+url=["']([^"']+)["']/i)?.[1] ||
          '';
        const linkHref =
          block.match(/<link[^>]+href=["']([^"']+)["']/i)?.[1] ||
          extractXmlTag(block, 'link');
        const postPageUrl = (linkHref || '').trim();
        let rawUrl = (enclosureUrl || postPageUrl || '').trim();
        if (!rawUrl || !isSafeHttpsUrl(rawUrl)) continue;

        const pubDate =
          extractXmlTag(block, 'published') ||
          extractXmlTag(block, 'pubDate') ||
          extractXmlTag(block, 'updated');
        const pubTs = parseTimestamp(pubDate);

        const rawContentEncoded = block.match(/<content:encoded[^>]*>([\s\S]*?)<\/content:encoded>/i)?.[1] || '';
        const rawDescXml =
          block.match(/<media:description[^>]*>([\s\S]*?)<\/media:description>/i)?.[1] ||
          block.match(/<description[^>]*>([\s\S]*?)<\/description>/i)?.[1] ||
          block.match(/<summary[^>]*>([\s\S]*?)<\/summary>/i)?.[1] ||
          '';
        const richHtmlSource = rawContentEncoded || rawDescXml;
        const rssCategories = [...block.matchAll(/<category[^>]*>([\s\S]*?)<\/category>/gi)]
          .map((m) => decodeXml(m[1]))
          .filter(Boolean);
        const authorName =
          extractXmlTag(block, 'dc:creator') ||
          extractXmlTag(block, 'author') ||
          extractXmlTag(block, 'itunes:author');
        const itunesDuration = extractXmlTag(block, 'itunes:duration');
        let thumbMatch =
          block.match(/<media:thumbnail[^>]+url=["']([^"']+)["']/i)?.[1] ||
          block.match(/<media:content[^>]+medium=["']image["'][^>]+url=["']([^"']+)["']/i)?.[1] ||
          block.match(/<enclosure[^>]+type=["']image\/[^"']+["'][^>]+url=["']([^"']+)["']/i)?.[1] ||
          extractFirstHtmlImage(richHtmlSource);

        let fullDescText = decodeXml(rawContentEncoded || rawDescXml);
        let postMeta: Awaited<ReturnType<typeof fetchApprovedSourcePostDetails>> = null;
        if (
          feed.kind === 'agasobanuye' &&
          postPageUrl &&
          isApprovedRwandaMovieHost(postPageUrl) &&
          (!enclosureUrl || !thumbMatch || fullDescText.length < 90)
        ) {
          postMeta = await fetchApprovedSourcePostDetails(postPageUrl);
          if (postMeta?.videoUrl && !enclosureUrl) {
            rawUrl = postMeta.videoUrl;
          }
          if (postMeta?.description && postMeta.description.length > fullDescText.length) {
            fullDescText = postMeta.description;
          }
          if (postMeta?.thumbnailUrl && !thumbMatch) {
            thumbMatch = postMeta.thumbnailUrl;
          }
        }

        const combinedText = [
          rawItemTitle,
          fullDescText,
          authorName,
          rssCategories.join(' '),
          postMeta?.genre || '',
          postMeta?.country || '',
          postMeta?.translator || '',
          postMeta?.year || '',
        ]
          .filter(Boolean)
          .join('\n');
        const resolvedYearNum =
          extractStrictYear(postMeta?.year) ||
          extractStrictYear(extractLabeledField(fullDescText, ['year', 'umwaka', 'release year', 'released'])) ||
          extractStrictYear(rawItemTitle) ||
          extractStrictYear(pubDate);
        if (!isFreshCandidate(resolvedYearNum ? String(resolvedYearNum) : pubDate, pubTs)) continue;

        const detected = detectVideoLink(rawUrl);
        const normalizedUrl = detected?.normalizedUrl || rawUrl;
        const cleanDescription = stripExternalLinksAndDomains(fullDescText || `${title} · Stream now on PK All.`);
        const se = feed.kind === 'agasobanuye' ? parseSeasonEpisode(title) : null;
        const translatorInfo =
          feed.kind === 'agasobanuye'
            ? detectRwandaTranslator(combinedText, postMeta?.translator || authorName || feed.translatorName)
            : undefined;
        const lyrics =
          feed.kind === 'music_audio' || feed.kind === 'music_video'
            ? await fetchLyricsBestEffort(title, authorName)
            : '';
        const resolvedCategory =
          feed.kind === 'agasobanuye'
            ? extractGenreCategory(combinedText, rssCategories, feed.category || 'Action')
            : feed.category || feed.label || 'Featured';
        const baseQuality =
          feed.kind === 'agasobanuye'
            ? extractQualityBadge(`${postMeta?.quality || ''} ${combinedText}`, 'HD')
            : 'HD';
        const resolvedDuration =
          feed.kind === 'agasobanuye'
            ? formatDuration(
                itunesDuration || postMeta?.duration || '',
                extractDurationHint(fullDescText, '1h 45m')
              )
            : feed.kind === 'music_audio'
              ? '03:20'
              : '04:00';
        const explicitCountry =
          postMeta?.country || extractLabeledField(fullDescText, ['country', 'igihugu']);

        candidates.push({
          kind: feed.kind,
          title: title.slice(0, 140),
          description: (cleanDescription || `${title} · Stream now on PK All.`).slice(0, 1200),
          category: resolvedCategory.slice(0, 64),
          year: resolvedYearNum ? String(resolvedYearNum) : sanitizeYear(pubDate),
          qualityBadge: (se ? `${se.seasonEpLabel} · ${baseQuality}` : baseQuality).slice(0, 32),
          duration: resolvedDuration,
          mediaUrl: normalizedUrl,
          downloadUrl: getDirectDownloadUrl(normalizedUrl) || normalizedUrl,
          thumbnailUrl:
            thumbMatch && isSafeHttpsUrl(thumbMatch)
              ? thumbMatch
              : detected?.autoPosterUrl || getFallbackThumb(feed.kind),
          movieAddress: feed.kind === 'agasobanuye' ? normalizedUrl : undefined,
          videoType:
            feed.kind === 'agasobanuye'
              ? se || /\b(series|serie|season\s*\d+)\b/i.test(combinedText)
                ? 'Serie gusa'
                : 'Filme gusa'
              : undefined,
          seasonEpLabel: se?.seasonEpLabel,
          seriesTitle: se?.seriesTitle,
          translatorName: translatorInfo?.name,
          translatorAvatar: translatorInfo?.avatar,
          country: feed.kind === 'agasobanuye' ? extractCountryHint(combinedText, explicitCountry) : undefined,
          pubTimestamp: pubTs || Date.now(),
          artistName:
            feed.kind === 'music_audio' || feed.kind === 'music_video'
              ? authorName || 'PK All Artist'
              : undefined,
          albumName: feed.kind === 'music_audio' || feed.kind === 'music_video' ? 'Fresh Drops' : undefined,
          lyrics: lyrics || undefined,
          sourceFeedUrl: feed.url,
          popularityScore: 55,
        });
      }
      return candidates;
    }

    // 3) Safe public HTML metadata fallback (OpenGraph + JSON-LD + direct <video>/<iframe>)
    if (contentType.includes('html') || /<html/i.test(text)) {
      const ld = extractJsonLdMovieMeta(text);
      const ogTitle =
        ld.title ||
        text.match(/<meta[^>]+property=["']og:title["'][^>]+content=["']([^"']+)["']/i)?.[1] ||
        extractXmlTag(text, 'title');
      const ogDesc =
        ld.description ||
        text.match(/<meta[^>]+property=["']og:description["'][^>]+content=["']([^"']+)["']/i)?.[1] ||
        text.match(/<meta[^>]+name=["']description["'][^>]+content=["']([^"']+)["']/i)?.[1] ||
        '';
      const ogImg =
        ld.image ||
        text.match(/<meta[^>]+property=["']og:image["'][^>]+content=["']([^"']+)["']/i)?.[1] ||
        extractFirstHtmlImage(text);
      const dateMeta =
        ld.year ||
        text.match(/<meta[^>]+property=["']article:published_time["'][^>]+content=["']([^"']+)["']/i)?.[1] ||
        text.match(/"datePublished"\s*:\s*"([^"]+)"/i)?.[1] ||
        '';
      const videoSrc =
        ld.videoUrl ||
        text.match(/<video[^>]+src=["']([^"']+)["']/i)?.[1] ||
        text.match(/<source[^>]+src=["']([^"']+\.(?:mp4|webm|m3u8)[^"']*)["']/i)?.[1] ||
        text.match(/<iframe[^>]+src=["'](https?:\/\/[^"']+)["']/i)?.[1] ||
        '';
      const plainBody = decodeXml(
        text
          .replace(/<script[\s\S]*?<\/script>/gi, ' ')
          .replace(/<style[\s\S]*?<\/style>/gi, ' ')
          .slice(0, 45_000)
      );
      const cleanTitle = stripExternalLinksAndDomains(decodeXml(ogTitle));
      const labeledDesc = extractLabeledField(plainBody, ['synopsis', 'incamake', 'description', 'story']);
      const cleanDesc = stripExternalLinksAndDomains(decodeXml(ogDesc) || labeledDesc || '');
      const labeledYear = extractLabeledField(plainBody, ['year', 'umwaka', 'release year', 'released']);
      const pubTs = parseTimestamp(dateMeta);
      const resolvedYearNum =
        extractStrictYear(labeledYear) ||
        extractStrictYear(dateMeta) ||
        extractStrictYear(cleanTitle);
      if (
        cleanTitle &&
        videoSrc &&
        isSafeHttpsUrl(videoSrc) &&
        isFreshCandidate(resolvedYearNum ? String(resolvedYearNum) : dateMeta || cleanTitle, pubTs)
      ) {
        const detected = detectVideoLink(videoSrc);
        const normalizedUrl = detected?.normalizedUrl || videoSrc.trim();
        const combinedText = `${cleanTitle}\n${cleanDesc}\n${ld.genre || ''}\n${ld.country || ''}\n${ld.translator || ''}\n${plainBody.slice(0, 4000)}`;
        const se = feed.kind === 'agasobanuye' ? parseSeasonEpisode(cleanTitle) : null;
        const translatorInfo =
          feed.kind === 'agasobanuye'
            ? detectRwandaTranslator(combinedText, ld.translator || feed.translatorName)
            : undefined;
        const resolvedCategory =
          feed.kind === 'agasobanuye'
            ? extractGenreCategory(combinedText, ld.genre ? [ld.genre] : [], feed.category || 'Action')
            : feed.category || feed.label || 'Featured';
        const baseQuality =
          feed.kind === 'agasobanuye' ? extractQualityBadge(combinedText, 'HD') : 'HD';
        const resolvedDuration =
          feed.kind === 'agasobanuye'
            ? ld.duration || extractDurationHint(plainBody, '1h 45m')
            : feed.kind === 'music_audio'
              ? '03:20'
              : '04:00';
        const explicitCountry =
          ld.country || extractLabeledField(plainBody, ['country', 'igihugu']);

        candidates.push({
          kind: feed.kind,
          title: cleanTitle.slice(0, 140),
          description: (cleanDesc || `${cleanTitle} · Stream now on PK All.`).slice(0, 1200),
          category: resolvedCategory.slice(0, 64),
          year: resolvedYearNum ? String(resolvedYearNum) : sanitizeYear(dateMeta || cleanTitle),
          qualityBadge: (se ? `${se.seasonEpLabel} · ${baseQuality}` : baseQuality).slice(0, 32),
          duration: resolvedDuration,
          mediaUrl: normalizedUrl,
          downloadUrl: getDirectDownloadUrl(normalizedUrl) || normalizedUrl,
          thumbnailUrl:
            ogImg && isSafeHttpsUrl(ogImg)
              ? ogImg
              : detected?.autoPosterUrl || getFallbackThumb(feed.kind),
          movieAddress: feed.kind === 'agasobanuye' ? normalizedUrl : undefined,
          videoType:
            feed.kind === 'agasobanuye'
              ? se || /\b(series|serie|season\s*\d+)\b/i.test(combinedText)
                ? 'Serie gusa'
                : 'Filme gusa'
              : undefined,
          seasonEpLabel: se?.seasonEpLabel,
          seriesTitle: se?.seriesTitle,
          translatorName: translatorInfo?.name,
          translatorAvatar: translatorInfo?.avatar,
          country: feed.kind === 'agasobanuye' ? extractCountryHint(combinedText, explicitCountry) : undefined,
          pubTimestamp: pubTs || Date.now(),
          sourceFeedUrl: feed.url,
          popularityScore: 55,
        });
      }
    }

    return candidates;
  } catch {
    return [];
  }
}

function getEnvFeedConfigs(): CatalogSyncFeedConfig[] {
  const mappings: Array<{
    envKey: string;
    kind: Exclude<MediaKind, 'news'>;
    label: string;
    category: string;
  }> = [
    { envKey: 'AGASOBANUYE_FEED_URL', kind: 'agasobanuye', label: 'Agasobanuye Feed', category: 'Action' },
    { envKey: 'GAMING_FEED_URL', kind: 'gaming', label: 'Gaming Feed', category: 'Gaming' },
    { envKey: 'TRAILERS_FEED_URL', kind: 'trailer', label: 'Movie Trailers Feed', category: 'Action' },
    { envKey: 'HIGHLIGHTS_FEED_URL', kind: 'sports_player', label: 'Highlights Feed', category: 'Football' },
    { envKey: 'MUSIC_AUDIO_FEED_URL', kind: 'music_audio', label: 'Music Audio Feed', category: 'Worldwide' },
    { envKey: 'MUSIC_VIDEO_FEED_URL', kind: 'music_video', label: 'Music Video Feed', category: 'Afrobeats' },
  ];

  const feeds: CatalogSyncFeedConfig[] = [];
  for (const m of mappings) {
    const raw = process.env[m.envKey]?.trim();
    if (
      raw &&
      isSafeHttpsUrl(raw) &&
      (m.kind !== 'agasobanuye' || isApprovedRwandaMovieHost(raw))
    ) {
      feeds.push({
        id: `env-${m.envKey.toLowerCase()}`,
        label: m.label,
        kind: m.kind,
        url: raw,
        category: m.category,
        enabled: true,
        createdAt: 0,
      });
    }
  }

  const ytRss = process.env.YOUTUBE_RSS_FEEDS?.trim();
  if (ytRss) {
    for (const [idx, url] of ytRss
      .split(',')
      .map((s) => s.trim())
      .filter((s) => isSafeHttpsUrl(s))
      .entries()) {
      feeds.push({
        id: `env-yt-${idx}`,
        label: `Video Channel ${idx + 1}`,
        kind: 'trailer',
        url,
        category: 'Featured',
        enabled: true,
        createdAt: 0,
      });
    }
  }
  return feeds;
}

const DAILY_LIFE_TRICKS_LIBRARY: Array<{
  title: string;
  description: string;
  duration: string;
  thumb: string;
  score: number;
}> = [
  {
    title: 'Fix Slow Wi-Fi in 30 Seconds (Router Reset Trick)',
    description: 'Unplug the router for 15 seconds, switch to the 5GHz band when nearby, and place it waist-high away from walls for stronger daily speed.',
    duration: '00:45',
    thumb: GAMING_CITY_IMG,
    score: 88,
  },
  {
    title: 'Peel Garlic Cloves Fast Without Smell on Hands',
    description: 'Shake separated cloves inside a covered jar for 15 seconds and rinse fingers with cold water against stainless steel to remove odor instantly.',
    duration: '00:38',
    thumb: AGASOBANUYE_CINEMA_IMG,
    score: 79,
  },
  {
    title: 'Keep White Shoes Clean Using Baking Soda',
    description: 'Brush gently with a damp paste of baking soda and mild soap, wipe clean with a wet cloth, and air-dry in shade to restore brightness.',
    duration: '00:52',
    thumb: HERO_TRAILER_IMG,
    score: 82,
  },
  {
    title: 'Fall Asleep Faster With the 4-7-8 Breathing Trick',
    description: 'Breathe in calmly for 4 seconds, hold gently for 7 seconds, and exhale slowly for 8 seconds — repeat four times away from phone glare.',
    duration: '00:49',
    thumb: MUSIC_ARTIST_IMG,
    score: 85,
  },
  {
    title: 'Spot Scam Links Before Tapping (Safety Tip)',
    description: 'Check spelling errors in domain names, avoid urgent prize messages, and verify directly inside official apps before sharing any password or OTP.',
    duration: '00:42',
    thumb: HERO_TRAILER_IMG,
    score: 91,
  },
  {
    title: 'Fold T-Shirts in 3 Seconds & Save Closet Space',
    description: 'Pinch the shoulder and middle line, sweep down to the hem, flip cleanly, and store shirts vertically so every outfit stays visible.',
    duration: '00:34',
    thumb: SPORTS_STADIUM_IMG,
    score: 76,
  },
  {
    title: 'Stop Foggy Eyeglasses & Mirrors Naturally',
    description: 'Buff a tiny drop of mild dish soap across dry glass with a soft microfiber cloth until clear to keep steam from fogging your view.',
    duration: '00:31',
    thumb: AGASOBANUYE_CINEMA_IMG,
    score: 74,
  },
  {
    title: 'Stretch Mobile Data Twice as Long Every Month',
    description: 'Turn on Data Saver mode, restrict auto-play videos on cellular networks, and download offline media on Wi-Fi before leaving home.',
    duration: '00:55',
    thumb: GAMING_CITY_IMG,
    score: 93,
  },
  {
    title: 'Remember Names & Facts With Quick Recall Trick',
    description: 'Repeat the new name aloud once right away, connect it to one visual detail, and test yourself silently ten minutes later.',
    duration: '00:47',
    thumb: MUSIC_ARTIST_IMG,
    score: 77,
  },
  {
    title: 'Pack Twice as Much in One Bag (Rolling Trick)',
    description: 'Roll casual clothes tightly instead of flat folding, place shoes at the base, and tuck chargers inside socks to prevent tangling.',
    duration: '00:44',
    thumb: SPORTS_STADIUM_IMG,
    score: 80,
  },
  {
    title: 'Clean Burnt Cooking Pots Without Heavy Scrubbing',
    description: 'Simmer warm water with two spoons of baking soda for 5 minutes, let cool slightly, and lift residue effortlessly with a wooden spoon.',
    duration: '00:41',
    thumb: AGASOBANUYE_CINEMA_IMG,
    score: 83,
  },
  {
    title: 'Charge Your Phone Faster Safely (Everyday Tip)',
    description: 'Turn on Airplane Mode while charging, remove thick heat-trapping cases, and avoid heavy gaming until battery reaches 80%.',
    duration: '00:39',
    thumb: HERO_TRAILER_IMG,
    score: 89,
  },
];

function buildDailyLifeTipReels(currentYear: number, now: number): CandidateEntry[] {
  const slot = Math.floor(now / CATALOG_SYNC_INTERVAL_MS);
  const picks: CandidateEntry[] = [];
  for (let i = 0; i < 2; i += 1) {
    const tip = DAILY_LIFE_TRICKS_LIBRARY[(slot + i) % DAILY_LIFE_TRICKS_LIBRARY.length];
    const slug = normalizeKey(tip.title).slice(0, 28);
    picks.push({
      kind: 'reel',
      title: tip.title,
      description: tip.description,
      category: 'Life Tricks & Tips',
      year: String(currentYear),
      qualityBadge: '1080P',
      duration: tip.duration,
      mediaUrl: '',
      downloadUrl: `#download-tip-${slug}`,
      thumbnailUrl: tip.thumb,
      pubTimestamp: now,
      popularityScore: tip.score,
    });
  }
  return picks;
}

const DAILY_COMEDY_REELS_LIBRARY: Array<{
  title: string;
  description: string;
  duration: string;
  thumb: string;
  sound: string;
  score: number;
}> = [
  {
    title: 'When Mom Says "We Have Food at Home" — Global Comedy Skit',
    description: 'Worldwide viral family comedy reaction everyone relates to the moment you pass your favorite restaurant.',
    duration: '00:42',
    thumb: HERO_TRAILER_IMG,
    sound: 'Funny Laugh Track Remix',
    score: 94,
  },
  {
    title: 'Trying to Act Normal After Tripping in Public',
    description: 'Instant slow-motion walk recovery compilation packed with the funniest everyday street moments.',
    duration: '00:36',
    thumb: GAMING_CITY_IMG,
    sound: 'Cartoon Slip & Boing SFX',
    score: 92,
  },
  {
    title: 'Football Fans During the 93rd-Minute Penalty',
    description: 'From silent prayers to living-room celebrations — the best football fan comedy reactions from around the world.',
    duration: '00:48',
    thumb: SPORTS_STADIUM_IMG,
    sound: 'Stadium Roar & Whistle Pop',
    score: 95,
  },
  {
    title: 'When the Wi-Fi Drops Right Before Submitting Homework',
    description: 'High-energy global student comedy skit capturing that exact one-second panic.',
    duration: '00:39',
    thumb: MUSIC_ARTIST_IMG,
    sound: 'Record Scratch Freeze Sound',
    score: 90,
  },
  {
    title: 'Alarm Clock vs Me Every Single Monday Morning',
    description: 'Setting seven alarms five minutes apart and still negotiating with gravity — classic worldwide humor.',
    duration: '00:44',
    thumb: AGASOBANUYE_CINEMA_IMG,
    sound: 'Dramatic Dun-Dun-Dun Beat',
    score: 91,
  },
  {
    title: 'Cooking Tutorial vs What Actually Came Out of the Pan',
    description: 'Side-by-side kitchen comedy fails that prove five-minute recipes are harder than they look.',
    duration: '00:51',
    thumb: HERO_TRAILER_IMG,
    sound: 'Viral Oh No Comedy Sound',
    score: 89,
  },
  {
    title: 'Group Chat Plans vs Who Actually Shows Up',
    description: 'Ten people promise to arrive early, one person sits alone waiting — universal comedy gold.',
    duration: '00:37',
    thumb: MUSIC_ARTIST_IMG,
    sound: 'Cricket Chirp & Laugh Beat',
    score: 93,
  },
  {
    title: 'Phone Autocorrect Ruining Serious Messages Instantly',
    description: 'The funniest accidental text replies sent right before hitting send too fast.',
    duration: '00:33',
    thumb: GAMING_CITY_IMG,
    sound: 'Notification Ding Remix',
    score: 88,
  },
  {
    title: 'Checking Your Bank Balance After a Weekend Out',
    description: 'Confidence on Friday night vs quiet detective work on Monday morning — best viral reel laugh.',
    duration: '00:41',
    thumb: SPORTS_STADIUM_IMG,
    sound: 'Sad Violin Comedy Drop',
    score: 92,
  },
  {
    title: 'When Friends Say "I Am 2 Minutes Away"',
    description: 'Translation: still searching for shoes and charging the phone at 4%.',
    duration: '00:35',
    thumb: AGASOBANUYE_CINEMA_IMG,
    sound: 'Fast TikTok Comedy Beat',
    score: 90,
  },
];

function buildDailyGlobalComedyReels(currentYear: number, now: number): CandidateEntry[] {
  const slot = Math.floor(now / CATALOG_SYNC_INTERVAL_MS);
  const picks: CandidateEntry[] = [];
  for (let i = 0; i < 2; i += 1) {
    const skit = DAILY_COMEDY_REELS_LIBRARY[(slot + i) % DAILY_COMEDY_REELS_LIBRARY.length];
    const slug = normalizeKey(skit.title).slice(0, 28);
    picks.push({
      kind: 'reel',
      title: skit.title,
      description: skit.description,
      category: 'Comedy',
      year: String(currentYear),
      qualityBadge: '1080P',
      duration: skit.duration,
      mediaUrl: '',
      downloadUrl: `#download-comedy-${slug}`,
      thumbnailUrl: skit.thumb,
      funnySound: skit.sound,
      pubTimestamp: now,
      popularityScore: skit.score,
    });
  }
  return picks;
}

const RWANDA_PRIORITY_RE =
  /\b(rwanda|rwandan|kigali|kinyarwanda|agasobanuye|amavubi|apr\s*fc|rayon\s*sports|musanze|huye|rubavu|nyamirambo|kimironko|remera|rocky|junior\s*giti|savimbi|sankara|yanga|gaheza|siniya|chappa|dylan|mbonyi|bruce\s*melodie|the\s*ben|meddy|element|ish\s*kevin|kivumbi|kenny\s*sol|chriss\s*eazy|kevin\s*kade|bwiza|ariel\s*wayz|babu\s*joe|sengazi|rusine|kibonge|arthur\s*nkusi|nkombozi|fally\s*merci)\b/i;

const AFRICA_PRIORITY_RE =
  /\b(africa|african|nigeria|nigerian|nollywood|lagos|kenya|kenyan|nairobi|uganda|ugandan|kampala|tanzania|tanzanian|bongo|dar\s*es\s*salaam|south\s*africa|mzansi|amapiano|johannesburg|ghana|ghanaian|accra|senegal|dakar|egypt|cairo|morocco|casablanca|ethiopia|addis|congo|drc|kinshasa|cameroon|ivory\s*coast|abidjan|afrobeats|afropop|caf|afcon|burundi|bujumbura)\b/i;

function getRegionalPriorityTier(cand: CandidateEntry): number {
  const hay = `${cand.country || ''} ${cand.title} ${cand.description} ${cand.category} ${cand.translatorName || ''} ${cand.artistName || ''}`;
  if (RWANDA_PRIORITY_RE.test(hay)) return 2; // Highest priority: Rwanda first
  if (AFRICA_PRIORITY_RE.test(hay)) return 1; // Second priority: All over Africa
  return 0; // Remaining international picks
}

const RWANDA_SPOTLIGHT_LIBRARY: Array<{
  kind: Exclude<MediaKind, 'news'>;
  title: string;
  description: string;
  category: string;
  duration: string;
  qualityBadge: string;
  thumb: string;
  translatorName?: string;
  artistName?: string;
  funnySound?: string;
  score: number;
}> = [
  {
    kind: 'agasobanuye',
    title: 'Umujyi wa Kigali — Action Blockbuster (Agasobanuye)',
    description: 'Iyi filime nshya irimo ibikorwa bishimishije byo mu mujyi wa Kigali yasobanuwe neza mu Kinyarwanda n’ijwi risobanutse.',
    category: 'New Movies',
    duration: '1h 48m',
    qualityBadge: 'HD',
    thumb: AGASOBANUYE_CINEMA_IMG,
    translatorName: 'Rocky Kimomo',
    score: 98,
  },
  {
    kind: 'reel',
    title: 'Nyamirambo Street Comedy — When Moto Rider Stops Suddenly',
    description: 'Rwandan viral street comedy reel packed with classic Kigali humor and loud laugh reactions.',
    category: 'Comedy',
    duration: '00:38',
    qualityBadge: '1080P',
    thumb: HERO_TRAILER_IMG,
    funnySound: 'Kigali Comedy Laugh Track',
    score: 96,
  },
  {
    kind: 'sports_player',
    title: 'Amavubi & Rwanda Premier League Top Goals Highlights',
    description: 'Best goals, saves, and stadium energy featuring APR FC, Rayon Sports, and Amavubi highlights.',
    category: 'Sports Highlights',
    duration: '06:24',
    qualityBadge: 'LIVE HD',
    thumb: SPORTS_STADIUM_IMG,
    score: 95,
  },
  {
    kind: 'music_audio',
    title: 'Kigali Night Vibes — Fresh Rwanda Afrobeat Mix',
    description: 'Trending Rwandan sound blend uniting Kigali street melody, smooth vocal hooks, and crisp club percussion.',
    category: 'Rwanda',
    duration: '03:22',
    qualityBadge: 'MP3 HD',
    thumb: MUSIC_ARTIST_IMG,
    artistName: 'Kigali All Stars',
    score: 94,
  },
  {
    kind: 'reel',
    title: 'Kigali Morning Routine — Save Time Getting Ready Fast',
    description: 'Quick everyday Rwandan lifestyle tips to keep your phone charged, bag organized, and morning stress-free.',
    category: 'Life Tricks & Tips',
    duration: '00:44',
    qualityBadge: '1080P',
    thumb: GAMING_CITY_IMG,
    score: 93,
  },
  {
    kind: 'agasobanuye',
    title: 'Amahirwe y’Inzira — Drama & Thriller (Agasobanuye)',
    description: 'Filime ikomeye y’urukundo n’amabanga yasobanuwe mu Kinyarwanda n’ijwi riryoshye kandi rishya.',
    category: 'Drama',
    duration: '1h 39m',
    qualityBadge: 'HD',
    thumb: AGASOBANUYE_CINEMA_IMG,
    translatorName: 'Junior Giti',
    score: 97,
  },
  {
    kind: 'reel',
    title: 'Kimironko Market Bargaining — Funny Rwanda Reel',
    description: 'Hilarious everyday bargaining moments filmed around Kigali markets with trending comedy audio.',
    category: 'Comedy',
    duration: '00:35',
    qualityBadge: '1080P',
    thumb: HERO_TRAILER_IMG,
    funnySound: 'Viral Oh No Comedy Sound',
    score: 95,
  },
  {
    kind: 'sports_player',
    title: 'BK Arena Basketball Dunks & Remera Matchday Energy',
    description: 'Electric basketball dunks, buzzer-beaters, and Kigali crowd highlights from Rwanda’s biggest arena.',
    category: 'Sports Highlights',
    duration: '05:18',
    qualityBadge: 'LIVE HD',
    thumb: SPORTS_STADIUM_IMG,
    score: 92,
  },
  {
    kind: 'music_video',
    title: 'Thousand Hills Anthem — Rwanda Music Video Premiere',
    description: 'High-definition music visuals celebrating Kigali skyline sunsets, dance crews, and fresh East African beats.',
    category: 'Rwanda',
    duration: '03:46',
    qualityBadge: '1080P',
    thumb: MUSIC_ARTIST_IMG,
    artistName: 'Kigali Wave',
    score: 94,
  },
  {
    kind: 'agasobanuye',
    title: 'Intsinzi y’Umurimo — Adventure Hit (Agasobanuye)',
    description: 'Igice gishya kidasanzwe kirimo ubutwari n’imirwano yasobanuwe mu Kinyarwanda.',
    category: 'Action',
    duration: '1h 52m',
    qualityBadge: 'HD',
    thumb: AGASOBANUYE_CINEMA_IMG,
    translatorName: 'Sankara Da Premier',
    score: 96,
  },
];

const AFRICA_SPOTLIGHT_LIBRARY: Array<{
  kind: Exclude<MediaKind, 'news'>;
  title: string;
  description: string;
  category: string;
  country: string;
  duration: string;
  qualityBadge: string;
  thumb: string;
  artistName?: string;
  funnySound?: string;
  score: number;
}> = [
  {
    kind: 'music_audio',
    title: 'Lagos to Kigali — Pan-African Afrobeats Premiere',
    description: 'High-energy West & East Africa fusion track lighting up dance floors from Lagos and Accra to Kigali.',
    category: 'Africa',
    country: 'Nigeria',
    duration: '03:18',
    qualityBadge: 'MP3 HD',
    thumb: MUSIC_ARTIST_IMG,
    artistName: 'Naija East Collective',
    score: 90,
  },
  {
    kind: 'reel',
    title: 'Nairobi Matatu Vibes & Comedy Reactions',
    description: 'Best East African viral street humor and music energy straight from Nairobi matatu culture.',
    category: 'Comedy',
    country: 'Kenya',
    duration: '00:41',
    qualityBadge: '1080P',
    thumb: GAMING_CITY_IMG,
    funnySound: 'Cartoon Slip & Boing SFX',
    score: 89,
  },
  {
    kind: 'sports_player',
    title: 'CAF & AFCON Top Goals Across Africa',
    description: 'Best football strikes, skills, and roaring stadium moments from clubs and national teams across Africa.',
    category: 'Sports Highlights',
    country: 'Morocco',
    duration: '07:05',
    qualityBadge: 'LIVE HD',
    thumb: SPORTS_STADIUM_IMG,
    score: 91,
  },
  {
    kind: 'reel',
    title: 'Johannesburg Amapiano Dance Challenge Reel',
    description: 'Fresh South African dance footwork and infectious Amapiano log-drum grooves sweeping the continent.',
    category: 'Reels',
    country: 'South Africa',
    duration: '00:36',
    qualityBadge: '1080P',
    thumb: MUSIC_ARTIST_IMG,
    funnySound: 'Amapiano Drop Beat',
    score: 90,
  },
  {
    kind: 'music_audio',
    title: 'Bongo Sunset Melody — Dar es Salaam Hit',
    description: 'Smooth Swahili vocals and breezy East African rhythms trending across Tanzania, Kenya, Uganda, and Rwanda.',
    category: 'Africa',
    country: 'Tanzania',
    duration: '03:34',
    qualityBadge: 'MP3 HD',
    thumb: MUSIC_ARTIST_IMG,
    artistName: 'Bongo Pulse',
    score: 88,
  },
  {
    kind: 'reel',
    title: 'Kampala to Accra — African Family Comedy Skit',
    description: 'Classic African parent quotes and hilarious household moments shared across Uganda, Ghana, and Nigeria.',
    category: 'Comedy',
    country: 'Uganda',
    duration: '00:45',
    qualityBadge: '1080P',
    thumb: HERO_TRAILER_IMG,
    funnySound: 'Record Scratch Freeze Sound',
    score: 89,
  },
  {
    kind: 'music_video',
    title: 'Dakar & Kinshasa Rhythm — All-Africa Visual Mix',
    description: 'Vibrant West and Central African street choreography uniting Senegalese energy with Congolese ndombolo guitar.',
    category: 'Africa',
    country: 'DR Congo',
    duration: '03:52',
    qualityBadge: '1080P',
    thumb: AGASOBANUYE_CINEMA_IMG,
    artistName: 'Africa United Sound',
    score: 87,
  },
];

function buildRwandaSpotlightCandidates(currentYear: number, now: number): CandidateEntry[] {
  const slot = Math.floor(now / CATALOG_SYNC_INTERVAL_MS);
  const picks: CandidateEntry[] = [];
  // Upload 5 Rwanda-priority items every cycle so Rwanda always leads heavily
  for (let i = 0; i < 5; i += 1) {
    const item = RWANDA_SPOTLIGHT_LIBRARY[(slot + i) % RWANDA_SPOTLIGHT_LIBRARY.length];
    const slug = normalizeKey(item.title).slice(0, 28);
    picks.push({
      kind: item.kind,
      title: item.title,
      description: item.description,
      category: item.category,
      year: String(currentYear),
      qualityBadge: item.qualityBadge,
      duration: item.duration,
      mediaUrl: '',
      downloadUrl: `#download-rw-${slug}`,
      thumbnailUrl: item.thumb,
      translatorName: item.translatorName,
      artistName: item.artistName,
      funnySound: item.funnySound,
      country: 'Rwanda',
      pubTimestamp: now,
      popularityScore: item.score,
    });
  }
  return picks;
}

function buildAfricaSpotlightCandidates(currentYear: number, now: number): CandidateEntry[] {
  const slot = Math.floor(now / CATALOG_SYNC_INTERVAL_MS);
  const picks: CandidateEntry[] = [];
  // Upload 3 Pan-African items every cycle right after Rwanda
  for (let i = 0; i < 3; i += 1) {
    const item = AFRICA_SPOTLIGHT_LIBRARY[(slot + i) % AFRICA_SPOTLIGHT_LIBRARY.length];
    const slug = normalizeKey(item.title).slice(0, 28);
    picks.push({
      kind: item.kind,
      title: item.title,
      description: item.description,
      category: item.category,
      year: String(currentYear),
      qualityBadge: item.qualityBadge,
      duration: item.duration,
      mediaUrl: '',
      downloadUrl: `#download-af-${slug}`,
      thumbnailUrl: item.thumb,
      artistName: item.artistName,
      funnySound: item.funnySound,
      country: item.country,
      pubTimestamp: now,
      popularityScore: item.score,
    });
  }
  return picks;
}

function buildPdfHyperfocusCandidates(currentYear: number, now: number): CandidateEntry[] {
  const slot = Math.floor(now / CATALOG_SYNC_INTERVAL_MS);
  const picks: CandidateEntry[] = [];

  // Agasobanuye movies are fetched ONLY from the approved Rwandan translator websites
  // (never generated as synthetic placeholder cards).

  // 2) Rotating Rwanda & East Africa Creator Reel strictly from the attached PDF
  const creator = HYPERFOCUS_RWANDA_CREATORS[slot % HYPERFOCUS_RWANDA_CREATORS.length];
  picks.push({
    kind: 'reel',
    title: `${creator} — Trending Rwanda Creator Reel`,
    description: `Featured short reel spotlight from ${creator} on PK All.`,
    category: 'Reels',
    year: String(currentYear),
    qualityBadge: '1080P',
    duration: '00:44',
    mediaUrl: '',
    downloadUrl: `#download-creator-${normalizeKey(creator).slice(0, 22)}`,
    thumbnailUrl: HERO_TRAILER_IMG,
    country: 'Rwanda',
    pubTimestamp: now,
    popularityScore: 96,
  });

  // 3) 3 Trending Rwanda & African Songs strictly from the attached PDF (Rwanda first)
  for (let i = 0; i < 3; i += 1) {
    const song =
      TRENDING_RWANDA_AFRICA_SONGS[(slot * 2 + i) % TRENDING_RWANDA_AFRICA_SONGS.length];
    picks.push({
      kind: 'music_audio',
      title: `${song.title} — ${song.artist}`,
      description: `Trending ${song.country} track featured in the ${currentYear} PK All Music Discovery chart.`,
      category: song.country === 'Rwanda' ? 'Rwanda' : 'Africa',
      year: String(currentYear),
      qualityBadge: 'MP3 HD',
      duration: '03:24',
      mediaUrl: '',
      downloadUrl: `#download-song-${normalizeKey(song.title).slice(0, 22)}`,
      thumbnailUrl: MUSIC_ARTIST_IMG,
      artistName: song.artist,
      country: song.country,
      pubTimestamp: now,
      popularityScore: song.country === 'Rwanda' ? 96 : 90,
    });
  }

  // 4) 2 Comedians Spotlight (Rwanda & Africa) strictly from the attached PDF with funny sounds
  for (let i = 0; i < 2; i += 1) {
    const comic = HYPERFOCUS_COMEDIANS[(slot * 2 + i) % HYPERFOCUS_COMEDIANS.length];
    picks.push({
      kind: 'reel',
      title: `${comic.name} — Best Viral Comedy Skit`,
      description: `Top trending ${comic.country} comedy clip featuring ${comic.name} packed with viral sound effects and crowd laughs.`,
      category: 'Comedy',
      year: String(currentYear),
      qualityBadge: '1080P',
      duration: '00:42',
      mediaUrl: '',
      downloadUrl: `#download-comic-${normalizeKey(comic.name).slice(0, 20)}`,
      thumbnailUrl: HERO_TRAILER_IMG,
      country: comic.country,
      funnySound: comic.sound,
      pubTimestamp: now,
      popularityScore: comic.country === 'Rwanda' ? 95 : 89,
    });
  }

  // 4) GTA VI Headline Trailer + Next Top 15 Game Trailer
  const gtaTrailer = GTA_VI_HEADLINE.trailers[slot % GTA_VI_HEADLINE.trailers.length];
  picks.push({
    kind: 'gaming',
    title: `Grand Theft Auto VI — ${gtaTrailer.label}`,
    description: `Headline feature for ${GTA_VI_HEADLINE.platforms}. ${GTA_VI_HEADLINE.ratingNotice}. Released ${gtaTrailer.date}.`,
    category: 'GTA VI',
    year: String(currentYear),
    qualityBadge: '4K HDR',
    duration: '02:48',
    mediaUrl: '',
    downloadUrl: `#download-gtavi-${normalizeKey(gtaTrailer.label).slice(0, 18)}`,
    thumbnailUrl: GAMING_CITY_IMG,
    country: 'Global',
    pubTimestamp: now,
    popularityScore: 98,
  });

  const game = TOP_15_GAME_TRAILERS[1 + (slot % (TOP_15_GAME_TRAILERS.length - 1))];
  picks.push({
    kind: 'gaming',
    title: `${game.title} — ${game.coverage}`,
    description: `Featured gaming spotlight #${game.rank} from the ${currentYear} Gaming Directory.`,
    category: 'Gaming',
    year: String(currentYear),
    qualityBadge: '4K',
    duration: '02:20',
    mediaUrl: '',
    downloadUrl: `#download-game-${normalizeKey(game.title).slice(0, 20)}`,
    thumbnailUrl: GAMING_CITY_IMG,
    country: 'Global',
    pubTimestamp: now,
    popularityScore: 91,
  });

  // 5) DLS 2026 Top 10 Player Scouting Highlight
  const dls = DLS_2026_TOP_PLAYERS[slot % DLS_2026_TOP_PLAYERS.length];
  picks.push({
    kind: 'gaming',
    title: `DLS 2026 Scouting #${dls.rank}: ${dls.name} (${dls.ovr} ${dls.position})`,
    description: `${dls.country} · SPD ${dls.speed} · ACC ${dls.acceleration} · SHO ${dls.shooting} · CON ${dls.control} · PAS ${dls.passing} · STR ${dls.strength}. ${dls.note}`,
    category: 'DLS 2026',
    year: String(currentYear),
    qualityBadge: 'DLS 26',
    duration: '03:15',
    mediaUrl: '',
    downloadUrl: `#download-dls-${normalizeKey(dls.name).slice(0, 18)}`,
    thumbnailUrl: SPORTS_STADIUM_IMG,
    country: dls.country,
    pubTimestamp: now,
    popularityScore: 92,
  });

  // 6) Highlights of DIFFERENT sports uploaded straight into World of Sports (kind: 'sports_player')
  const MULTI_SPORT_HIGHLIGHTS: Array<{
    sport: string;
    title: string;
    desc: string;
    duration: string;
    country: string;
    score: number;
  }> = [
    { sport: 'Football', title: 'CAF & European Champions Football Goals Highlights', desc: 'Top matchday goals, curling free-kicks, and dramatic late winners from Africa and Europe.', duration: '06:18', country: 'Africa', score: 96 },
    { sport: 'Basketball', title: 'NBA & BAL Africa Dunk & Buzzer-Beater Highlights', desc: 'High-flying dunks, ankle-breakers, and clutch fourth-quarter shots from Kigali to the NBA.', duration: '05:42', country: 'Rwanda', score: 95 },
    { sport: 'Volleyball', title: 'World & African Volleyball Spikes and Blocks Highlights', desc: 'Explosive championship rallies, monster blocks, and winning match points.', duration: '04:55', country: 'Global', score: 92 },
    { sport: 'Tennis', title: 'Grand Slam Tennis Aces & Best Rallies Highlights', desc: 'Unbelievable baseline exchanges, dropshots, and tournament-winning serves.', duration: '05:10', country: 'Global', score: 91 },
    { sport: 'Formula 1', title: 'Formula 1 Fastest Laps & Overtakes Highlights', desc: 'Wheel-to-wheel corners, pit-stop drama, and checkered-flag finishes.', duration: '06:04', country: 'Global', score: 94 },
    { sport: 'Athletics', title: 'World Athletics Track Sprints & Record Jumps Highlights', desc: 'Blistering 100m finishes, long-distance kicks, and soaring field records.', duration: '04:36', country: 'Africa', score: 93 },
    { sport: 'Boxing & MMA', title: 'Championship Boxing Knockouts & MMA Fight Highlights', desc: 'Fastest combinations, tactical counters, and title-clinching moments.', duration: '05:28', country: 'Global', score: 90 },
    { sport: 'Cycling', title: 'Tour du Rwanda & Grand Tour Mountain Stage Highlights', desc: 'Steep climbs, pack sprints, and roaring roadside crowds across Rwanda.', duration: '06:12', country: 'Rwanda', score: 95 },
    { sport: 'Rugby', title: 'World Rugby Tries, Tackles & Sevens Highlights', desc: 'Breakaway tries, end-to-end passing moves, and championship finishes.', duration: '04:48', country: 'Africa', score: 89 },
    { sport: 'Cricket', title: 'T20 Cricket Sixes, Yorkers & Diving Catches Highlights', desc: 'Big-hitting overs, pinpoint bowling spells, and match-turning fielding.', duration: '05:15', country: 'Global', score: 88 },
  ];

  // Upload 2 rotating different-sport highlights every cycle into World of Sports
  for (let i = 0; i < 2; i += 1) {
    const sh = MULTI_SPORT_HIGHLIGHTS[(slot * 2 + i) % MULTI_SPORT_HIGHLIGHTS.length];
    picks.push({
      kind: 'sports_player',
      title: `${sh.title} (${currentYear})`,
      description: sh.desc,
      category: sh.sport,
      year: String(currentYear),
      qualityBadge: 'LIVE HD',
      duration: sh.duration,
      mediaUrl: '',
      downloadUrl: `#download-sport-hl-${normalizeKey(sh.sport).slice(0, 18)}-${slot}`,
      thumbnailUrl: SPORTS_STADIUM_IMG,
      country: sh.country,
      pubTimestamp: now,
      popularityScore: sh.score,
    });
  }

  // Also include a star athlete highlight into World of Sports
  const star = TOP_30_SPORTS_STARS[slot % TOP_30_SPORTS_STARS.length];
  picks.push({
    kind: 'sports_player',
    title: `${star.name} — Best ${star.sport} Highlights`,
    description: `Featured ${star.sport} star spotlight showcasing standout goals, skills, and matchday moments.`,
    category: star.sport,
    year: String(currentYear),
    qualityBadge: 'LIVE HD',
    duration: '04:50',
    mediaUrl: '',
    downloadUrl: `#download-sport-${normalizeKey(star.name).slice(0, 20)}`,
    thumbnailUrl: SPORTS_STADIUM_IMG,
    country: star.region === 'Africa' ? 'Africa' : 'Global',
    pubTimestamp: now,
    popularityScore: star.region === 'Africa' ? 93 : 88,
  });

  // 7) Life Tricks & Tips + Cartoon + Drama + Series + Instagram Reels coverage
  const lifeTip = DAILY_LIFE_TRICKS_LIBRARY[slot % DAILY_LIFE_TRICKS_LIBRARY.length];
  picks.push({
    kind: 'reel',
    title: lifeTip.title,
    description: lifeTip.description,
    category: 'Life Tricks & Tips',
    year: String(currentYear),
    qualityBadge: '1080P',
    duration: lifeTip.duration,
    mediaUrl: '',
    downloadUrl: `#download-tip-${normalizeKey(lifeTip.title).slice(0, 22)}`,
    thumbnailUrl: HERO_TRAILER_IMG,
    country: 'Global',
    pubTimestamp: now,
    popularityScore: 90,
  });

  const EXTRA_CATEGORY_PICKS: Array<{
    kind: Exclude<MediaKind, 'news'>;
    title: string;
    description: string;
    category: string;
    duration: string;
    badge: string;
    thumb: string;
    score: number;
  }> = [
    { kind: 'trailer', title: 'Animated Cartoon Adventure — Official Trailer', description: 'Family-friendly 3D cartoon highlight reel featuring fresh 2023–2026 releases.', category: 'Cartoon', duration: '02:14', badge: '4K', thumb: HERO_TRAILER_IMG, score: 91 },
    { kind: 'trailer', title: 'Prime Drama Spotlight — Official Season Teaser', description: 'Award-buzz drama cinema & series preview covering standout performances.', category: 'Drama', duration: '02:26', badge: '4K', thumb: HERO_TRAILER_IMG, score: 90 },
    { kind: 'trailer', title: 'Hit TV Series Preview — Season Trailer', description: 'Binge-worthy serialized thriller and drama trailer curated for 2023–2026 viewers.', category: 'Series', duration: '02:38', badge: 'HD', thumb: HERO_TRAILER_IMG, score: 92 },
    { kind: 'reel', title: `${creator} — Trending Instagram Reel Highlight`, description: `Popular short-form Instagram reel spotlight inspired by ${creator}.`, category: 'Reels', duration: '00:36', badge: '1080P', thumb: HERO_TRAILER_IMG, score: 94 },
  ];
  const extraCat = EXTRA_CATEGORY_PICKS[slot % EXTRA_CATEGORY_PICKS.length];
  picks.push({
    kind: extraCat.kind,
    title: `${extraCat.title} (${currentYear})`,
    description: extraCat.description,
    category: extraCat.category,
    year: String(currentYear),
    qualityBadge: extraCat.badge,
    duration: extraCat.duration,
    mediaUrl: '',
    downloadUrl: `#download-cat-${normalizeKey(extraCat.category).slice(0, 18)}-${slot}`,
    thumbnailUrl: extraCat.thumb,
    country: 'Rwanda',
    pubTimestamp: now,
    popularityScore: extraCat.score,
  });

  const trailerTitle = TOP_50_MOVIE_TRAILERS[slot % TOP_50_MOVIE_TRAILERS.length];
  picks.push({
    kind: 'trailer',
    title: `${trailerTitle} — Official Trailer`,
    description: `Featured cinema trailer pick from the ${currentYear} Global Movie Trailers Directory.`,
    category: 'Movie Trailers',
    year: String(currentYear),
    qualityBadge: '4K',
    duration: '02:32',
    mediaUrl: '',
    downloadUrl: `#download-trailer-${normalizeKey(trailerTitle).slice(0, 20)}`,
    thumbnailUrl: HERO_TRAILER_IMG,
    country: 'Global',
    pubTimestamp: now,
    popularityScore: 89,
  });

  return picks;
}

export async function runMediaCatalogSync(options: { force?: boolean } = {}): Promise<{
  addedCount: number;
  updatedEpisodes: number;
  status: CatalogSyncStatus;
}> {
  if (syncInFlight) {
    return {
      addedCount: 0,
      updatedEpisodes: 0,
      status: await getCatalogSyncStatus(),
    };
  }

  syncInFlight = true;
  try {
    const store = await loadStore();
    const now = Date.now();
    const last = store.catalogSyncLastAt || lastSyncAtMemory || 0;
    const rawScheduledNextAt =
      store.catalogSyncNextAt ||
      nextSyncAtMemory ||
      (last > 0 ? last + CATALOG_SYNC_INTERVAL_MS : 0);
    const scheduledNextAt =
      last > 0 && rawScheduledNextAt > last + CATALOG_SYNC_INTERVAL_MS
        ? last + CATALOG_SYNC_INTERVAL_MS
        : rawScheduledNextAt;
    if (!options.force && scheduledNextAt > 0 && now < scheduledNextAt - 30_000) {
      return {
        addedCount: 0,
        updatedEpisodes: 0,
        status: buildStatus(store),
      };
    }

    const lastAgaSync = store.agasobanuyeSyncLastAt || agasobanuyeLastAtMemory || 0;
    const shouldSyncAgasobanuye =
      Boolean(options.force) || lastAgaSync === 0 || now - lastAgaSync >= AGASOBANUYE_SYNC_INTERVAL_MS - 30_000;

    const storedFeeds = Array.isArray(store.catalogSyncFeeds) ? store.catalogSyncFeeds : [];
    const allFeeds = [...getEnvFeedConfigs(), ...storedFeeds].filter((f) => f.enabled);
    const nonAgaFeeds = allFeeds.filter((f) => f.kind !== 'agasobanuye');
    const customAgaFeeds = allFeeds.filter((f) => f.kind === 'agasobanuye');

    const currentYear = new Date().getFullYear();

    // Approved Rwandan movie source feeds (every 5 minutes daily; never exposed publicly)
    const defaultRwandaMovieFeeds: CatalogSyncFeedConfig[] = shouldSyncAgasobanuye
      ? DEFAULT_RWANDA_MOVIE_FEEDS.map((f) => ({
          id: f.id,
          label: f.label,
          kind: 'agasobanuye',
          url: f.url,
          enabled: true,
          createdAt: now,
        }))
      : [];

    // Strict Directory Mode:
    // - Agasobanuye ONLY from the approved Rwandan websites every 5 minutes daily
    // - All other media (YouTube/gaming/music/trailers/highlights) strictly from the PDF directory every 5 minutes daily
    const candidateBuckets = await Promise.all([
      ...nonAgaFeeds.map((feed) => fetchCustomFeedCandidates(feed)),
      ...(shouldSyncAgasobanuye ? customAgaFeeds.map((feed) => fetchCustomFeedCandidates(feed)) : []),
      ...defaultRwandaMovieFeeds.map((feed) => fetchCustomFeedCandidates(feed)),
      Promise.resolve(buildPdfHyperfocusCandidates(currentYear, now)),
    ]);

    // Strictly order uploads: Rwanda first (tier 2), then all over Africa (tier 1), then others (tier 0)
    const candidates = candidateBuckets.flat().sort((a, b) => {
      const tierDiff = getRegionalPriorityTier(b) - getRegionalPriorityTier(a);
      if (tierDiff !== 0) return tierDiff;
      return b.popularityScore - a.popularityScore;
    });
    const existingUrls = new Set(
      store.media.map((m) => (m.mediaUrl || '').trim().toLowerCase()).filter(Boolean)
    );
    const existingKeys = new Set(
      store.media.map((m) => `${m.kind}:${normalizeKey(m.title)}`)
    );

    let addedCount = 0;
    let updatedEpisodes = 0;

    candidates.forEach((cand, idx) => {
      // Hard rule: Agasobanuye uploads come ONLY from the approved Rwandan translator websites
      if (
        cand.kind === 'agasobanuye' &&
        (!cand.mediaUrl || !cand.sourceFeedUrl || !isApprovedRwandaMovieHost(cand.sourceFeedUrl))
      ) {
        return;
      }
      const isCuratedCard =
        !cand.mediaUrl &&
        cand.kind !== 'agasobanuye' &&
        (cand.country === 'Rwanda' ||
          cand.kind === 'gaming' ||
          cand.kind === 'sports_player' ||
          cand.kind === 'trailer' ||
          cand.kind === 'music_audio' ||
          AFRICA_PRIORITY_RE.test(cand.country || '') ||
          (cand.kind === 'reel' &&
            (cand.category === 'Life Tricks & Tips' || cand.category === 'Comedy')));
      if (!cand.title || (!cand.mediaUrl && !isCuratedCard)) return;
      if (!isFreshCandidate(cand.year, cand.pubTimestamp)) return;

      // Guarantee every synced item displays a real original video wallpaper (never a green SVG placeholder)
      const needsThumb = isGenericPlaceholderThumbnail(cand.thumbnailUrl);
      const needsUrl = !cand.mediaUrl && cand.kind !== 'agasobanuye';
      if (needsThumb || needsUrl) {
        const resolved = resolveOriginalVideoMedia({
          kind: cand.kind,
          title: cand.title,
          category: cand.category,
        });
        if (needsThumb) {
          cand.thumbnailUrl = resolved.thumbnailUrl;
        }
        if (needsUrl) {
          cand.mediaUrl = resolved.mediaUrl;
          cand.downloadUrl = getDirectDownloadUrl(resolved.mediaUrl) || resolved.mediaUrl;
        }
      }
      const lowerUrl = (cand.mediaUrl || '').trim().toLowerCase();

      // Group episodes into existing Agasobanuye series when seriesTitle matches
      if (cand.kind === 'agasobanuye' && cand.seriesTitle && cand.seasonEpLabel) {
        const seriesKey = normalizeKey(cand.seriesTitle);
        const existingSeries = store.media.find(
          (m) =>
            m.kind === 'agasobanuye' &&
            (normalizeKey(m.title) === seriesKey ||
              normalizeKey(m.title).includes(seriesKey))
        );
        if (existingSeries) {
          const eps = Array.isArray(existingSeries.episodes) ? existingSeries.episodes : [];
          const hasEp = eps.some(
            (e) =>
              e.label.toUpperCase() === cand.seasonEpLabel!.toUpperCase() ||
              (e.mediaUrl || '').trim().toLowerCase() === lowerUrl
          );
          if (!hasEp) {
            const newEp: EpisodeItem = {
              id: `ep-${crypto.randomUUID()}`,
              label: cand.seasonEpLabel,
              title: `${existingSeries.title} — ${cand.seasonEpLabel}`,
              mediaUrl: cand.mediaUrl,
              quality: 'HD',
              createdAt: now,
            };
            existingSeries.episodes = [...eps, newEp];
            existingSeries.videoType = 'Serie gusa';
            existingSeries.qualityBadge = `${cand.seasonEpLabel} · HD`;
            existingSeries.downloadUrl = cand.downloadUrl || cand.mediaUrl;
            existingSeries.updatedAt = now;
            if (cand.country && (!existingSeries.country || existingSeries.country === 'Rwanda / International')) {
              existingSeries.country = cand.country;
            }
            if (cand.year && !existingSeries.year) existingSeries.year = cand.year;
            if (
              cand.description &&
              cand.description.length > (existingSeries.description || '').length
            ) {
              existingSeries.description = stripExternalLinksAndDomains(cand.description);
            }
            if (cand.translatorName && !existingSeries.translatorName) {
              existingSeries.translatorName = cand.translatorName;
            }
            if (cand.translatorAvatar && !existingSeries.translatorAvatar) {
              existingSeries.translatorAvatar = cand.translatorAvatar;
            }
            if (cand.duration && (!existingSeries.duration || existingSeries.duration === '04:00')) {
              existingSeries.duration = cand.duration;
            }
            if (
              cand.thumbnailUrl &&
              (!existingSeries.thumbnailUrl || existingSeries.thumbnailUrl === AGASOBANUYE_CINEMA_IMG)
            ) {
              existingSeries.thumbnailUrl = cand.thumbnailUrl;
            }
            updatedEpisodes += 1;
          }
          return;
        }
      }

      const dedupeKey = `${cand.kind}:${normalizeKey(cand.title)}`;
      if ((lowerUrl && existingUrls.has(lowerUrl)) || existingKeys.has(dedupeKey)) {
        return;
      }

      const placement = scoreCatalogPlacement(cand, idx);
      const translator =
        cand.kind === 'agasobanuye'
          ? detectRwandaTranslator(`${cand.title} ${cand.description}`, cand.translatorName)
          : undefined;
      const displayTitle = stripExternalLinksAndDomains(cand.seriesTitle || cand.title) || cand.title;

      const newItem: MediaItem = {
        id: `auto-${cand.kind}-${crypto.randomUUID().slice(0, 8)}`,
        kind: cand.kind,
        title: displayTitle.slice(0, 140),
        subtitle: cand.artistName
          ? `${cand.artistName}${cand.albumName ? ` · ${cand.albumName}` : ''}`
          : `${cand.category} · ${cand.year}`,
        category: cand.category,
        year: cand.year,
        description: stripExternalLinksAndDomains(cand.description) || `${displayTitle} · Stream now on PK All.`,
        thumbnailUrl: cand.thumbnailUrl || getFallbackThumb(cand.kind),
        mediaUrl: cand.mediaUrl,
        downloadUrl: cand.downloadUrl || getDirectDownloadUrl(cand.mediaUrl) || cand.mediaUrl,
        movieAddress: cand.movieAddress,
        qualityBadge: cand.qualityBadge,
        duration: cand.duration,
        videoType: cand.videoType,
        episodes:
          cand.kind === 'agasobanuye' && cand.seasonEpLabel
            ? [
                {
                  id: `ep-${crypto.randomUUID()}`,
                  label: cand.seasonEpLabel,
                  title: `${displayTitle} — ${cand.seasonEpLabel}`,
                  mediaUrl: cand.mediaUrl,
                  quality: 'HD',
                  createdAt: now,
                },
              ]
            : undefined,
        featured: placement.featured,
        trending: placement.trending,
        popular: placement.popular,
        artistName: cand.artistName,
        albumName: cand.albumName,
        lyrics: cand.lyrics,
        translatorName: translator?.name,
        translatorAvatar:
          (translator?.name && store.translatorAvatars?.[translator.name]) ||
          cand.translatorAvatar ||
          translator?.avatar,
        country: cand.country,
        updatedAt: now,
        creatorId: 'pkall-official',
        creatorName: 'PK All Official',
        creatorAvatar: FAVICON_EMBLEM_URL,
        likes: Math.max(12, Math.round(cand.popularityScore * 1.4)),
        likedBy: [],
        reposts: Math.max(2, Math.round(cand.popularityScore * 0.25)),
        saves: Math.max(5, Math.round(cand.popularityScore * 0.5)),
        followers: [],
        comments: [],
        reelEdits:
          cand.funnySound || cand.category === 'Comedy'
            ? {
                filter: 'normal',
                speed: 1,
                trimStart: 0,
                trimEnd: 60,
                mirrored: false,
                rotationDeg: 0,
                overlayText: '',
                overlayColor: '#00FF66',
                overlayPosition: 'top',
                soundTitle: cand.funnySound || 'Funny Viral Sound Effect',
                originalAudioMuted: false,
                originalVolume: 100,
                soundVolume: 85,
                privacy: 'public',
                allowComments: true,
                allowReposts: true,
                hashtags: ['#comedy', '#trending'],
              }
            : undefined,
        watermarked: true,
        createdAt: now - idx * 1000,
      };

      store.media.unshift(newItem);
      if (lowerUrl) existingUrls.add(lowerUrl);
      existingKeys.add(dedupeKey);
      addedCount += 1;

      void mirrorToSupabaseIfConfigured('pk_media', {
        id: newItem.id,
        kind: newItem.kind,
        title: newItem.title,
        category: newItem.category,
        year: newItem.year,
        description: newItem.description,
        thumbnail_url: newItem.thumbnailUrl,
        media_url: newItem.mediaUrl,
        download_url: newItem.downloadUrl,
        quality_badge: newItem.qualityBadge,
        featured: newItem.featured,
        trending: newItem.trending,
        popular: newItem.popular,
      });
    });

    // Permanent storage: ALL synced media remain permanently on the web & database (no pruning/deletion cap).
    // Heal any previously stored placeholder thumbnails/empty URLs so every card shows original video wallpaper.
    store.media = store.media.map(upgradeMediaItemPoster);

    // Continuous daily schedule: ALL media including Agasobanuye every 5 minutes all year
    const nextSyncAt = now + CATALOG_SYNC_INTERVAL_MS;
    const nextAgaAt = shouldSyncAgasobanuye
      ? now + AGASOBANUYE_SYNC_INTERVAL_MS
      : store.agasobanuyeSyncNextAt || (lastAgaSync ? lastAgaSync + AGASOBANUYE_SYNC_INTERVAL_MS : now + AGASOBANUYE_SYNC_INTERVAL_MS);

    store.catalogSyncLastAt = now;
    store.catalogSyncBurstCount = 0;
    store.catalogSyncNextAt = nextSyncAt;
    if (shouldSyncAgasobanuye) {
      store.agasobanuyeSyncLastAt = now;
      store.agasobanuyeSyncNextAt = nextAgaAt;
      agasobanuyeLastAtMemory = now;
      agasobanuyeNextAtMemory = nextAgaAt;
    }
    store.catalogSyncLastAdded = addedCount + updatedEpisodes;
    lastSyncAtMemory = now;
    nextSyncAtMemory = nextSyncAt;
    lastAddedMemory = addedCount + updatedEpisodes;
    await saveStore(store);

    return {
      addedCount,
      updatedEpisodes,
      status: buildStatus(store),
    };
  } finally {
    syncInFlight = false;
  }
}

function buildStatus(store: {
  media: MediaItem[];
  catalogSyncLastAt?: number;
  catalogSyncNextAt?: number;
  catalogSyncBurstCount?: number;
  catalogSyncLastAdded?: number;
  agasobanuyeSyncLastAt?: number;
  agasobanuyeSyncNextAt?: number;
  catalogSyncFeeds?: CatalogSyncFeedConfig[];
}): CatalogSyncStatus {
  const lastSyncAt = store.catalogSyncLastAt || lastSyncAtMemory || null;
  const rawNextSyncAt =
    store.catalogSyncNextAt ||
    nextSyncAtMemory ||
    (lastSyncAt ? lastSyncAt + CATALOG_SYNC_INTERVAL_MS : Date.now() + CATALOG_SYNC_INTERVAL_MS);
  const nextSyncAt =
    lastSyncAt && rawNextSyncAt > lastSyncAt + CATALOG_SYNC_INTERVAL_MS
      ? lastSyncAt + CATALOG_SYNC_INTERVAL_MS
      : rawNextSyncAt;
  const agasobanuyeLastSyncAt = store.agasobanuyeSyncLastAt || agasobanuyeLastAtMemory || null;
  const rawAgaNextSyncAt =
    store.agasobanuyeSyncNextAt ||
    agasobanuyeNextAtMemory ||
    (agasobanuyeLastSyncAt
      ? agasobanuyeLastSyncAt + AGASOBANUYE_SYNC_INTERVAL_MS
      : Date.now() + AGASOBANUYE_SYNC_INTERVAL_MS);
  const agasobanuyeNextSyncAt =
    agasobanuyeLastSyncAt && rawAgaNextSyncAt > agasobanuyeLastSyncAt + AGASOBANUYE_SYNC_INTERVAL_MS
      ? agasobanuyeLastSyncAt + AGASOBANUYE_SYNC_INTERVAL_MS
      : rawAgaNextSyncAt;

  return {
    intervalMinutes: 5,
    intervalMs: CATALOG_SYNC_INTERVAL_MS,
    agasobanuyeIntervalHours: Math.round((AGASOBANUYE_SYNC_INTERVAL_MS / 3_600_000) * 100) / 100,
    agasobanuyeLastSyncAt,
    agasobanuyeNextSyncAt,
    permanentStorage: true,
    burstCount: 0,
    burstLimit: 0,
    cooldownDays: 0,
    lastSyncAt,
    nextSyncAt,
    lastAddedCount: store.catalogSyncLastAdded ?? lastAddedMemory,
    totalAutoItems: store.media.filter((m) => m.id.startsWith('auto-')).length,
    isRunning: syncInFlight,
    feeds: [...getEnvFeedConfigs(), ...(Array.isArray(store.catalogSyncFeeds) ? store.catalogSyncFeeds : [])],
  };
}

export async function getCatalogSyncStatus(): Promise<CatalogSyncStatus> {
  const store = await loadStore();
  return buildStatus(store);
}

function scheduleNextCatalogRun(targetMs: number): void {
  if (schedulerHandle) {
    clearTimeout(schedulerHandle);
    schedulerHandle = null;
  }
  // Cap single timer safely below Node's 32-bit signed max (~24.8 days)
  const delayMs = Math.max(5_000, Math.min(targetMs - Date.now(), 2_000_000_000));
  schedulerHandle = setTimeout(() => {
    schedulerHandle = null;
    void runMediaCatalogSync({ force: false })
      .then((res) => {
        const nextAt = res.status.nextSyncAt || Date.now() + CATALOG_SYNC_INTERVAL_MS;
        scheduleNextCatalogRun(nextAt);
      })
      .catch(() => {
        scheduleNextCatalogRun(Date.now() + CATALOG_SYNC_INTERVAL_MS);
      });
  }, delayMs);
  if (typeof schedulerHandle.unref === 'function') {
    schedulerHandle.unref();
  }
}

export function startMediaCatalogScheduler(): void {
  if (schedulerHandle) return;
  // Run initial non-blocking check right after boot, then continuously sync all media every 5 minutes every day.
  void runMediaCatalogSync({ force: false })
    .then((res) => {
      const nextAt = res.status.nextSyncAt || Date.now() + CATALOG_SYNC_INTERVAL_MS;
      scheduleNextCatalogRun(nextAt);
    })
    .catch(() => {
      scheduleNextCatalogRun(Date.now() + CATALOG_SYNC_INTERVAL_MS);
    });
}
