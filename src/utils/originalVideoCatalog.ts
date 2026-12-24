import type { MediaItem, MediaKind } from '../types/pkall.ts';

export interface OriginalVideoRef {
  youtubeId: string;
  label: string;
}

export function getYouTubeThumbUrl(youtubeId: string): string {
  return `https://i.ytimg.com/vi/${youtubeId}/hqdefault.jpg`;
}

export function getYouTubeWatchUrl(youtubeId: string): string {
  return `https://www.youtube.com/watch?v=${youtubeId}`;
}

export function isGenericPlaceholderThumbnail(url?: string | null): boolean {
  if (!url || !url.trim()) return true;
  const trimmed = url.trim().toLowerCase();
  return (
    trimmed.startsWith('data:image/svg+xml') ||
    trimmed.startsWith('/src/assets/images/') ||
    trimmed.includes('pk_neon_fallback') ||
    trimmed.includes('pk-placeholder') ||
    trimmed.includes('placeholder')
  );
}

// Verified real YouTube video IDs mapped by exact title/franchise keywords
const EXACT_MATCH_CATALOG: Array<{ pattern: RegExp; youtubeId: string; label: string }> = [
  // GTA VI
  { pattern: /gta\s*(vi|6).*trailer\s*2|grand\s*theft\s*auto\s*(vi|6).*trailer\s*2/i, youtubeId: 'VQRLujxTm3c', label: 'GTA VI Trailer 2' },
  { pattern: /gta\s*(vi|6)|grand\s*theft\s*auto\s*(vi|6)/i, youtubeId: 'QdBZY2fkU-0', label: 'GTA VI Trailer 1' },

  // Top 15 Game Trailers & DLS 2026
  { pattern: /witcher\s*4/i, youtubeId: 'AxxRHyg0G9E', label: 'The Witcher 4' },
  { pattern: /ghost\s*of\s*y[oō]tei/i, youtubeId: '7z7kqwuf0a8', label: 'Ghost of Yotei' },
  { pattern: /death\s*stranding\s*2.*story/i, youtubeId: 'fC_XdbXJq1A', label: 'Death Stranding 2 Story' },
  { pattern: /death\s*stranding\s*2/i, youtubeId: 'F79oEkMXElU', label: 'Death Stranding 2' },
  { pattern: /monster\s*hunter\s*wilds/i, youtubeId: 'ObEmhIJ8H3s', label: 'Monster Hunter Wilds' },
  { pattern: /dls\s*2026.*(#1|mbapp)|dls\s*26.*noob/i, youtubeId: 'zg0HtExFPyc', label: 'DLS 26 Gameplay' },
  { pattern: /dls\s*2026.*(#2|haaland)|road\s*to\s*glory/i, youtubeId: 'ImTZQjUPvcA', label: 'DLS 26 Road to Glory' },
  { pattern: /dls\s*2026.*(#3|demb)|division\s*3/i, youtubeId: 'rOaQJzNLIx0', label: 'DLS 26 Division 3' },
  { pattern: /dls\s*2026.*(#4|kane)|tier\s*3/i, youtubeId: 'bJ-DbrkJkoQ', label: 'DLS 26 Online Match' },
  { pattern: /dls\s*2026.*(#5|bellingham)|cult\s*heroes/i, youtubeId: 'xTqeXimUjv4', label: 'DLS 26 Tournament' },
  { pattern: /dls\s*2026|dls\s*26|dream\s*league/i, youtubeId: 'TEPdxbaS9QY', label: 'DLS 26 Update' },

  // Movie Trailers (2024–2026)
  { pattern: /how\s*to\s*train\s*your\s*dragon/i, youtubeId: '22w7z_lT6YM', label: 'How to Train Your Dragon' },
  { pattern: /dune.*part\s*two|dune.*2/i, youtubeId: 'Way9Dexny3w', label: 'Dune: Part Two' },
  { pattern: /deadpool.*wolverine/i, youtubeId: '73_1biulkYk', label: 'Deadpool & Wolverine' },
  { pattern: /minecraft/i, youtubeId: 'PE2YZhcC4NY', label: 'A Minecraft Movie' },
  { pattern: /gladiator\s*ii|gladiator\s*2/i, youtubeId: 'vgzyTqYzsPU', label: 'Gladiator II' },
  { pattern: /inside\s*out\s*2/i, youtubeId: 'LEjhY15eCx0', label: 'Inside Out 2' },
  { pattern: /mufasa/i, youtubeId: 'lMXh6vjiZrI', label: 'Mufasa: The Lion King' },
  { pattern: /lilo\s*&?\s*stitch/i, youtubeId: '50HqVCT-8aM', label: 'Lilo & Stitch' },
  { pattern: /zootopia\s*2/i, youtubeId: 'BjkIOU5PhyQ', label: 'Zootopia 2' },
  { pattern: /avatar.*fire\s*and\s*ash|avatar\s*3/i, youtubeId: 'nb_fFj_0rq8', label: 'Avatar: Fire and Ash' },

  // Sports Highlights
  { pattern: /abu\s*dhabi.*qualifying/i, youtubeId: 'slwwnfLeQyM', label: 'F1 Abu Dhabi Qualifying' },
  { pattern: /abu\s*dhabi|formula\s*1|f1\s*/i, youtubeId: 'gYVEQWkpIMA', label: 'F1 Abu Dhabi Highlights' },
  { pattern: /qatar.*gp|verstappen/i, youtubeId: 'G_FfByX4QBI', label: 'F1 Qatar Highlights' },
  { pattern: /s[aã]o\s*paulo|lewis\s*hamilton/i, youtubeId: 'lkb5kqDJYXk', label: 'F1 Sao Paulo Highlights' },
  { pattern: /wimbledon|tennis|djokovic|alcaraz|gauff|swiatek|sabalenka|rybakina/i, youtubeId: '85a_qagCUNE', label: 'Wimbledon Best Rallies' },
  { pattern: /wembanyama|nba.*top\s*10|basketball.*highlights|bal\s*africa/i, youtubeId: 'OqcEIMYFOLc', label: 'NBA Top 10 Plays' },
  { pattern: /lebron|curry|don[cč]i[cć]|joki[cć]|giannis|dunk/i, youtubeId: 'KgXFwz9v5GI', label: 'NBA Top Dunks' },

  // Rwanda & Africa Music
  { pattern: /bruce\s*melodie/i, youtubeId: 'sqM4HJeqv7c', label: 'Bruce Melodie' },
  { pattern: /the\s*ben.*ni\s*forever/i, youtubeId: 'BtSHzIz340o', label: 'The Ben Ni Forever' },
  { pattern: /the\s*ben/i, youtubeId: 'AQUl-PCo0gY', label: 'The Ben Inshallah' },
  { pattern: /tyla.*water|\bwater\b.*tyla/i, youtubeId: 'XoiOOiuH8iI', label: 'Tyla Water' },
  { pattern: /davido.*unavailable|\bunavailable\b.*davido/i, youtubeId: 'OSBan_sH_b8', label: 'Davido Unavailable' },
  { pattern: /rema.*ozeba|\bozeba\b/i, youtubeId: 'CAyD5xr1yGY', label: 'Rema Ozeba' },
  { pattern: /tems.*love\s*me\s*jeje|\blove\s*me\s*jeje\b/i, youtubeId: 'cwAmIrk6ri8', label: 'Tems Love Me JeJe' },
  { pattern: /diamond.*komasava|\bkomasava\b/i, youtubeId: 'RpZRtX2mQdc', label: 'Diamond Platnumz Komasava' },
];

// Category-specific pools of verified original YouTube video IDs (no duplicate green SVGs!)
const KIND_POOLS: Record<Exclude<MediaKind, 'news'>, OriginalVideoRef[]> = {
  gaming: [
    { youtubeId: 'QdBZY2fkU-0', label: 'GTA VI Trailer 1' },
    { youtubeId: 'VQRLujxTm3c', label: 'GTA VI Trailer 2' },
    { youtubeId: 'AxxRHyg0G9E', label: 'The Witcher 4' },
    { youtubeId: '7z7kqwuf0a8', label: 'Ghost of Yotei' },
    { youtubeId: 'F79oEkMXElU', label: 'Death Stranding 2' },
    { youtubeId: 'ObEmhIJ8H3s', label: 'Monster Hunter Wilds' },
    { youtubeId: 'zg0HtExFPyc', label: 'DLS 26 Gameplay' },
    { youtubeId: 'ImTZQjUPvcA', label: 'DLS 26 Road to Glory' },
    { youtubeId: 'rOaQJzNLIx0', label: 'DLS 26 Division 3' },
    { youtubeId: 'bJ-DbrkJkoQ', label: 'DLS 26 Online Match' },
    { youtubeId: 'xTqeXimUjv4', label: 'DLS 26 Tournament' },
    { youtubeId: 'TEPdxbaS9QY', label: 'DLS 26 Update' },
  ],
  trailer: [
    { youtubeId: 'nb_fFj_0rq8', label: 'Avatar: Fire and Ash' },
    { youtubeId: 'Way9Dexny3w', label: 'Dune: Part Two' },
    { youtubeId: '73_1biulkYk', label: 'Deadpool & Wolverine' },
    { youtubeId: '22w7z_lT6YM', label: 'How to Train Your Dragon' },
    { youtubeId: 'vgzyTqYzsPU', label: 'Gladiator II' },
    { youtubeId: 'PE2YZhcC4NY', label: 'A Minecraft Movie' },
    { youtubeId: 'lMXh6vjiZrI', label: 'Mufasa: The Lion King' },
    { youtubeId: '50HqVCT-8aM', label: 'Lilo & Stitch' },
    { youtubeId: 'BjkIOU5PhyQ', label: 'Zootopia 2' },
    { youtubeId: 'LEjhY15eCx0', label: 'Inside Out 2' },
    { youtubeId: '1e30d-XxMnY', label: 'Avatar: Fire and Ash 2' },
    { youtubeId: '_YUzQa_1RCE', label: 'Dune: Part Two Trailer 2' },
  ],
  sports_player: [
    { youtubeId: 'OqcEIMYFOLc', label: 'NBA Top 10 Plays' },
    { youtubeId: 'gYVEQWkpIMA', label: 'F1 Abu Dhabi Highlights' },
    { youtubeId: '85a_qagCUNE', label: 'Wimbledon Best Rallies' },
    { youtubeId: 'KgXFwz9v5GI', label: 'NBA Top Dunks' },
    { youtubeId: 'G_FfByX4QBI', label: 'F1 Qatar Highlights' },
    { youtubeId: 'n5Ao_6YVjQk', label: 'NBA Best Jams' },
    { youtubeId: 'lkb5kqDJYXk', label: 'F1 Sao Paulo Highlights' },
    { youtubeId: 'lMQ2dJ3E-nY', label: 'Wimbledon Tournament Rallies' },
    { youtubeId: 'vEg5tEG0kSw', label: 'F1 Season Highlights' },
    { youtubeId: 'slwwnfLeQyM', label: 'F1 Qualifying Highlights' },
  ],
  music_audio: [
    { youtubeId: 'sqM4HJeqv7c', label: 'Bruce Melodie' },
    { youtubeId: 'AQUl-PCo0gY', label: 'The Ben Inshallah' },
    { youtubeId: 'BtSHzIz340o', label: 'The Ben Ni Forever' },
    { youtubeId: 'XoiOOiuH8iI', label: 'Tyla Water' },
    { youtubeId: 'OSBan_sH_b8', label: 'Davido Unavailable' },
    { youtubeId: 'CAyD5xr1yGY', label: 'Rema Ozeba' },
    { youtubeId: 'cwAmIrk6ri8', label: 'Tems Love Me JeJe' },
    { youtubeId: 'RpZRtX2mQdc', label: 'Diamond Platnumz Komasava' },
    { youtubeId: 'M32dPqjXcmA', label: 'Komasava Audio' },
  ],
  music_video: [
    { youtubeId: 'XoiOOiuH8iI', label: 'Tyla Water' },
    { youtubeId: 'OSBan_sH_b8', label: 'Davido Unavailable' },
    { youtubeId: 'sqM4HJeqv7c', label: 'Bruce Melodie' },
    { youtubeId: 'CAyD5xr1yGY', label: 'Rema Ozeba' },
    { youtubeId: 'cwAmIrk6ri8', label: 'Tems Love Me JeJe' },
    { youtubeId: 'RpZRtX2mQdc', label: 'Diamond Platnumz Komasava' },
    { youtubeId: 'BtSHzIz340o', label: 'The Ben Ni Forever' },
    { youtubeId: 'AQUl-PCo0gY', label: 'The Ben Inshallah' },
  ],
  reel: [
    { youtubeId: 'KgXFwz9v5GI', label: 'Viral Dunks Reel' },
    { youtubeId: 'XoiOOiuH8iI', label: 'Trending Music Reel' },
    { youtubeId: 'PE2YZhcC4NY', label: 'Funny Minecraft Reel' },
    { youtubeId: 'BjkIOU5PhyQ', label: 'Zootopia 2 Reel' },
    { youtubeId: '50HqVCT-8aM', label: 'Lilo & Stitch Reel' },
    { youtubeId: 'LEjhY15eCx0', label: 'Inside Out 2 Reel' },
    { youtubeId: 'QdBZY2fkU-0', label: 'GTA VI Reel' },
    { youtubeId: 'OqcEIMYFOLc', label: 'Top Plays Reel' },
    { youtubeId: 'RpZRtX2mQdc', label: 'Africa Dance Reel' },
  ],
  agasobanuye: [
    { youtubeId: 'vgzyTqYzsPU', label: 'Action Cinema Poster' },
    { youtubeId: 'Way9Dexny3w', label: 'Sci-Fi Cinema Poster' },
    { youtubeId: 'nb_fFj_0rq8', label: 'Epic Adventure Poster' },
    { youtubeId: '73_1biulkYk', label: 'Action Comedy Poster' },
    { youtubeId: '22w7z_lT6YM', label: 'Fantasy Cinema Poster' },
    { youtubeId: 'lMXh6vjiZrI', label: 'Drama Cinema Poster' },
    { youtubeId: 'U2Qp5pL3ovA', label: 'Thriller Cinema Poster' },
    { youtubeId: 'LEjhY15eCx0', label: 'Cartoon Cinema Poster' },
  ],
};

function stableHash(input: string): number {
  let h = 2166136261;
  for (let i = 0; i < input.length; i += 1) {
    h ^= input.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return Math.abs(h);
}

export function resolveOriginalVideoMedia(input: {
  kind: MediaKind;
  title?: string;
  category?: string;
  id?: string;
}): { youtubeId: string; mediaUrl: string; thumbnailUrl: string } {
  const safeKind: Exclude<MediaKind, 'news'> =
    input.kind === 'news' ? 'trailer' : input.kind;
  const hay = `${input.title || ''} ${input.category || ''}`.trim();

  // 1) Exact title/franchise match first
  for (const row of EXACT_MATCH_CATALOG) {
    if (row.pattern.test(hay)) {
      return {
        youtubeId: row.youtubeId,
        mediaUrl: getYouTubeWatchUrl(row.youtubeId),
        thumbnailUrl: getYouTubeThumbUrl(row.youtubeId),
      };
    }
  }

  // 2) Deterministic variety from verified category pool
  const pool = KIND_POOLS[safeKind] || KIND_POOLS.trailer;
  const idx = stableHash(`${safeKind}:${input.title || ''}:${input.category || ''}:${input.id || ''}`) % pool.length;
  const chosen = pool[idx];
  return {
    youtubeId: chosen.youtubeId,
    mediaUrl: getYouTubeWatchUrl(chosen.youtubeId),
    thumbnailUrl: getYouTubeThumbUrl(chosen.youtubeId),
  };
}

/**
 * Ensures any media item loaded from storage/Firestore displays a real, original video wallpaper
 * instead of a generic placeholder SVG — while preserving real source URLs and Agasobanuye host rules.
 */
export function upgradeMediaItemPoster(item: MediaItem): MediaItem {
  const isOwnerOrUserUpload =
    item.id.startsWith('qpk-') ||
    item.id.startsWith('user-') ||
    item.creatorId === 'qpk-owner';
  const hasRealThumb = Boolean(item.thumbnailUrl?.trim() && !isGenericPlaceholderThumbnail(item.thumbnailUrl));
  const needsThumb = !hasRealThumb;
  const hasAnyLink = Boolean(
    item.mediaUrl?.trim() || item.embedUrl?.trim() || item.externalUrl?.trim()
  );
  // NEVER inject a YouTube fallback video URL onto user/QPK uploads or items that already carry any link
  const needsUrl =
    !isOwnerOrUserUpload &&
    !hasAnyLink &&
    item.kind !== 'agasobanuye' &&
    item.kind !== 'news';
  if (!needsThumb && !needsUrl) return item;

  const resolved = resolveOriginalVideoMedia({
    kind: item.kind,
    title: item.title,
    category: item.category,
    id: item.id,
  });

  return {
    ...item,
    thumbnailUrl: needsThumb ? resolved.thumbnailUrl : item.thumbnailUrl,
    mediaUrl: needsUrl ? resolved.mediaUrl : item.mediaUrl,
  };
}
