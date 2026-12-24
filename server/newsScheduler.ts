import crypto from 'node:crypto';
import type { GoogleGenAI } from '@google/genai';
import {
  AGASOBANUYE_CINEMA_IMG,
  FAVICON_EMBLEM_URL,
  GAMING_CITY_IMG,
  HERO_TRAILER_IMG,
  MUSIC_ARTIST_IMG,
  SPORTS_STADIUM_IMG,
} from '../src/data/seedData.ts';
import type { MediaItem, NewsDeskInfo } from '../src/types/pkall.ts';
import { loadStore, mirrorToSupabaseIfConfigured, saveStore } from './store.ts';

export const NEWS_SYNC_INTERVAL_MS = 5 * 60 * 1000; // Every 5 minutes daily (365 days/year)

export interface EntertainmentDeskConfig extends NewsDeskInfo {
  feedUrls: string[];
  fallbackImage: string;
  sourceLabel: string;
}

export const ENTERTAINMENT_DESKS: EntertainmentDeskConfig[] = [
  {
    id: 'sports-players',
    name: 'Sports Players Wire',
    category: 'Sports Players',
    description: 'Football, NBA, BAL, tennis athletes, transfers, and live matchday player updates.',
    feedUrls: [
      'https://feeds.bbci.co.uk/sport/rss.xml',
      'https://www.espn.com/espn/rss/news',
    ],
    fallbackImage: SPORTS_STADIUM_IMG,
    sourceLabel: 'PK All Sports Players Desk',
  },
  {
    id: 'gaming-videos',
    name: 'Gaming Videos Wire',
    category: 'Gaming Videos',
    description: 'GTA V, EA Sports FC 26, Fortnite, Call of Duty, esports & gameplay video drops.',
    feedUrls: [
      'https://www.gamespot.com/feeds/news/',
      'https://feeds.ign.com/ign/news',
    ],
    fallbackImage: GAMING_CITY_IMG,
    sourceLabel: 'PK All Gaming Desk',
  },
  {
    id: 'music-artists',
    name: 'Music & Artists Wire',
    category: 'Music & Artists',
    description: 'Afrobeats, Drill, Hip Hop, Worship, chart-topping artists, albums & live tours.',
    feedUrls: [
      'https://www.nme.com/news/music/feed',
      'https://www.billboard.com/feed/',
    ],
    fallbackImage: MUSIC_ARTIST_IMG,
    sourceLabel: 'PK All Music Artists Desk',
  },
  {
    id: 'movie-players',
    name: 'Movie Players & Cinema Wire',
    category: 'Movie Players',
    description: 'Movie actors, casting news, trailers, box office & Agasobanuyekeinnow premieres.',
    feedUrls: [
      'https://variety.com/v/film/feed/',
      'https://screenrant.com/feed/',
    ],
    fallbackImage: HERO_TRAILER_IMG,
    sourceLabel: 'PK All Cinema & Cast Desk',
  },
  {
    id: 'live-entertainment',
    name: 'Live Entertainment Wire',
    category: 'Live Entertainment',
    description: 'Awards shows, festivals, viral Reels trends, and global live entertainment.',
    feedUrls: [
      'https://feeds.bbci.co.uk/news/entertainment_and_arts/rss.xml',
      'https://variety.com/feed/',
    ],
    fallbackImage: AGASOBANUYE_CINEMA_IMG,
    sourceLabel: 'PK All Live Entertainment Desk',
  },
];

interface ParsedRssItem {
  title: string;
  description: string;
  link: string;
  imageUrl?: string;
}

function decodeHtmlEntities(input: string): string {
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

function extractTag(block: string, tagName: string): string {
  const regex = new RegExp(`<${tagName}[^>]*>([\\s\\S]*?)<\\/${tagName}>`, 'i');
  const match = block.match(regex);
  return match ? decodeHtmlEntities(match[1]) : '';
}

function extractImageFromRssBlock(block: string): string | undefined {
  const mediaMatch =
    block.match(/<media:(?:thumbnail|content)[^>]+url=["']([^"']+)["']/i) ||
    block.match(/<enclosure[^>]+url=["']([^"']+\.(?:jpg|jpeg|png|webp)[^"']*)["']/i);
  if (mediaMatch?.[1] && mediaMatch[1].startsWith('https://')) {
    return mediaMatch[1];
  }
  return undefined;
}

function parseRssItems(xml: string, limit = 3): ParsedRssItem[] {
  const items: ParsedRssItem[] = [];
  const itemMatches = xml.match(/<item[\s>][\s\S]*?<\/item>/gi) || [];
  for (const block of itemMatches) {
    const title = extractTag(block, 'title');
    if (!title || title.length < 10) continue;
    const rawDesc = extractTag(block, 'description');
    const description =
      rawDesc.length > 220 ? `${rawDesc.slice(0, 217).trim()}...` : rawDesc;
    const linkMatch = block.match(/<link[^>]*>([\s\S]*?)<\/link>/i);
    const link = linkMatch ? decodeHtmlEntities(linkMatch[1]) : '';
    const safeLink = link.startsWith('https://') ? link : '';
    const imageUrl = extractImageFromRssBlock(block);
    items.push({
      title,
      description: description || `${title} — latest entertainment desk update.`,
      link: safeLink,
      imageUrl,
    });
    if (items.length >= limit) break;
  }
  return items;
}

async function fetchDeskFromRss(desk: EntertainmentDeskConfig): Promise<ParsedRssItem[]> {
  for (const url of desk.feedUrls) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 5000);
    try {
      const res = await fetch(url, {
        headers: {
          'User-Agent': 'PKAll-Entertainment-Newsroom/2026',
          Accept: 'application/rss+xml, application/xml, text/xml',
        },
        signal: controller.signal,
      });
      if (!res.ok) continue;
      const xml = await res.text();
      const parsed = parseRssItems(xml, 2);
      if (parsed.length > 0) {
        return parsed;
      }
    } catch {
      // Try next feed URL
    } finally {
      clearTimeout(timer);
    }
  }
  return [];
}

const FALLBACK_HEADLINES: Record<string, Array<{ title: string; description: string }>> = {
  'sports-players': [
    {
      title: 'Matchday Spotlight: African & European Strikers Lead 2026 Scoring Charts',
      description:
        'Top football forwards, BAL Kigali guards, and WTA tour leaders hit peak mid-season form across weekend fixtures.',
    },
    {
      title: 'Transfer & Contract Watch: Key Wingers Attract Major Club Interest',
      description:
        'Updated scouting reports track top-flight footballers and basketball MVP contenders heading into the next match window.',
    },
  ],
  'gaming-videos': [
    {
      title: 'EA Sports FC 26 & GTA V 8K Gameplay Reels Surge in Creator Highlights',
      description:
        'New raytraced Los Santos chase clips, Fortnite Zero Build clutches, and Call of Duty squad wipes lead this cycle.',
    },
    {
      title: 'Esports Finals Recap: Free Fire & Rocket League Champions Crowned',
      description:
        'Watch crisp tournament replays, tactical loadouts, and 60fps pro-circuit breakdowns in PK All Gaming.',
    },
  ],
  'music-artists': [
    {
      title: 'Afrobeats, Drill & Worship Artists Drop Fresh 2026 Studio Visuals',
      description:
        'East and West African vocalists pair with global producers for high-res 1080P music videos and acoustic sessions.',
    },
    {
      title: 'Global Tour & Album Pulse: Sold-Out Arena Stops Announced',
      description:
        'Headlining hip hop and Afrobeats performers unveil upcoming festival dates and deluxe studio tracklists.',
    },
  ],
  'movie-players': [
    {
      title: 'Cinema Cast & Lead Actors Reveal Behind-the-Scenes Action Stunts',
      description:
        'Star actors from upcoming 2026 sci-fi thrillers and crime dramas share trailer previews and production stories.',
    },
    {
      title: 'Agasobanuyekeinnow & Global Box Office Premieres Heat Up This Week',
      description:
        'Rocky Kimomo, Sankara Da Premier, Gaheza Simba, and Junior Giti bring fresh narrated series episodes alongside major cinema releases.',
    },
  ],
  'live-entertainment': [
    {
      title: 'Live Festivals, Award Show Moments & Viral Creator Challenges',
      description:
        'Red carpet appearances, live concert streams, and trending vertical Reels sweep across global entertainment.',
    },
    {
      title: 'Streaming & Pop Culture Roundup: Top Weekend Premieres to Watch',
      description:
        'Everything happening live across music stages, esports arenas, sports stadiums, and cinema screens.',
    },
  ],
};

async function fetchDeskViaLiveSearch(
  desk: EntertainmentDeskConfig,
  geminiClient: GoogleGenAI | null
): Promise<ParsedRssItem[]> {
  if (!geminiClient) return [];
  try {
    const response = await Promise.race([
      geminiClient.interactions.create({
        model: 'gemini-4-hydrogen',
        input: `Provide 1 concise, factual, current entertainment news headline and 1-sentence summary for "${desk.category}" (${desk.description}). Return ONLY valid JSON in the exact format {"title":"...","description":"..."} with no markdown.`,
        tools: [{ type: 'google_search' }],
        store: false,
      }),
      new Promise<never>((_, reject) =>
        setTimeout(() => reject(new Error('News search timeout')), 8000)
      ),
    ]);
    const text = (response.output_text || '').trim();
    const jsonMatch = text.match(/\{[\s\S]*\}/);
    if (!jsonMatch) return [];
    const parsed = JSON.parse(jsonMatch[0]) as { title?: string; description?: string };
    if (parsed.title && parsed.description) {
      return [
        {
          title: parsed.title.trim().slice(0, 140),
          description: parsed.description.trim().slice(0, 260),
          link: '',
        },
      ];
    }
  } catch {
    // Non-blocking fallback
  }
  return [];
}

function normalizeTitleKey(title: string): string {
  return title
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

export async function syncEntertainmentNewsCycle(options?: {
  force?: boolean;
  geminiClient?: GoogleGenAI | null;
}): Promise<{
  addedCount: number;
  lastSyncAt: number;
  nextSyncAt: number;
  news: MediaItem[];
}> {
  const store = await loadStore();
  const now = Date.now();
  const lastSync = store.newsLastSyncAt || 0;
  const existingNews = store.media.filter((m) => m.kind === 'news');

  if (!options?.force && lastSync > 0 && now - lastSync < NEWS_SYNC_INTERVAL_MS && existingNews.length >= 5) {
    return {
      addedCount: 0,
      lastSyncAt: lastSync,
      nextSyncAt: lastSync + NEWS_SYNC_INTERVAL_MS,
      news: existingNews.sort((a, b) => b.createdAt - a.createdAt),
    };
  }

  const existingTitleKeys = new Set(existingNews.map((n) => normalizeTitleKey(n.title)));
  const slotHourLabel = new Date(now).toISOString().slice(11, 16) + ' UTC';
  const slotIndex = Math.floor(now / NEWS_SYNC_INTERVAL_MS);

  const deskResults = await Promise.all(
    ENTERTAINMENT_DESKS.map(async (desk, deskOffset) => {
      let items = await fetchDeskFromRss(desk);
      if (items.length === 0 && options?.geminiClient) {
        items = await fetchDeskViaLiveSearch(desk, options.geminiClient);
      }
      if (items.length === 0) {
        const pool = FALLBACK_HEADLINES[desk.id] || FALLBACK_HEADLINES['live-entertainment'];
        const chosen = pool[(slotIndex + deskOffset) % pool.length];
        items = [
          {
            title: `${chosen.title} (${slotHourLabel})`,
            description: chosen.description,
            link: '',
          },
        ];
      }
      return { desk, items };
    })
  );

  const createdItems: MediaItem[] = [];
  for (const { desk, items } of deskResults) {
    for (const raw of items.slice(0, 2)) {
      const key = normalizeTitleKey(raw.title);
      if (existingTitleKeys.has(key)) continue;
      existingTitleKeys.add(key);

      const newNewsItem: MediaItem = {
        id: `news-${desk.id}-${crypto.randomUUID().slice(0, 8)}`,
        kind: 'news',
        title: raw.title,
        subtitle: `${desk.category} · ${slotHourLabel}`,
        category: desk.category,
        year: String(new Date(now).getUTCFullYear()),
        description: raw.description,
        thumbnailUrl: raw.imageUrl || desk.fallbackImage,
        mediaUrl: '',
        downloadUrl: raw.link || `#news-${desk.id}`,
        qualityBadge: 'LIVE',
        creatorId: `desk-${desk.id}`,
        creatorName: desk.sourceLabel,
        creatorAvatar: FAVICON_EMBLEM_URL,
        sourceName: desk.name,
        externalUrl: raw.link || undefined,
        deskId: desk.id,
        likes: 120 + Math.floor(Math.random() * 280),
        likedBy: [],
        reposts: 15 + Math.floor(Math.random() * 45),
        saves: 25 + Math.floor(Math.random() * 60),
        followers: [],
        comments: [],
        createdAt: now - createdItems.length * 1000,
      };
      createdItems.push(newNewsItem);
    }
  }

  if (createdItems.length > 0) {
    const nonNews = store.media.filter((m) => m.kind !== 'news');
    const mergedNews = [...createdItems, ...existingNews]
      .sort((a, b) => b.createdAt - a.createdAt)
      .slice(0, 30);
    store.media = [...nonNews, ...mergedNews];
    for (const item of createdItems) {
      void mirrorToSupabaseIfConfigured('pk_media', {
        id: item.id,
        kind: item.kind,
        title: item.title,
        category: item.category,
        year: item.year,
        description: item.description,
        thumbnail_url: item.thumbnailUrl,
        quality_badge: item.qualityBadge,
      });
    }
  }

  store.newsLastSyncAt = now;
  await saveStore(store);

  const finalNews = store.media
    .filter((m) => m.kind === 'news')
    .sort((a, b) => b.createdAt - a.createdAt);

  return {
    addedCount: createdItems.length,
    lastSyncAt: now,
    nextSyncAt: now + NEWS_SYNC_INTERVAL_MS,
    news: finalNews,
  };
}

let schedulerStarted = false;

export function startEntertainmentNewsScheduler(geminiClient: GoogleGenAI | null): void {
  if (schedulerStarted) return;
  schedulerStarted = true;

  // Initial startup check (populates news immediately if empty or older than 5 minutes)
  void syncEntertainmentNewsCycle({ geminiClient }).catch(() => {
    // Non-blocking startup sync
  });

  // Check every 1 minute if 5 minutes have elapsed since last sync
  const CHECK_INTERVAL_MS = 60 * 1000;
  const timer = setInterval(() => {
    void syncEntertainmentNewsCycle({ geminiClient }).catch(() => {
      // Non-blocking periodic sync
    });
  }, CHECK_INTERVAL_MS);
  timer.unref();
}
