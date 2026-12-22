import fs from 'node:fs/promises';
import path from 'node:path';
import crypto from 'node:crypto';
import type {
  CatalogSyncFeedConfig,
  ChatMessage,
  FriendRequest,
  MediaItem,
  PaymentReceiptRecord,
  PublicGroup,
  UserProfile,
} from '../src/types/pkall.ts';
import {
  COUNTRIES,
  FAVICON_EMBLEM_URL,
  HERO_TRAILER_IMG,
  INITIAL_MEDIA,
  MUSIC_ARTIST_IMG,
  SPORTS_STADIUM_IMG,
  TRANSLATORS,
} from '../src/data/seedData.ts';
import { upgradeMediaItemPoster } from '../src/utils/originalVideoCatalog.ts';

export interface StoredUser extends UserProfile {
  passwordHash: string;
  googleUid?: string;
}

export interface AppSettings {
  id: string;
  systemTheme: 'cyberpunk-green';
  generalSyncMinutes: number;
  agasobanuyeSyncHours: number;
  permanentCatalog: boolean;
  watermarkEnabled: boolean;
  updatedAt: number;
}

export interface ShortLinkRecord {
  id: string;
  code: string;
  targetUrl: string;
  mediaId?: string;
  title?: string;
  clicks: number;
  createdAt: number;
}

export interface StoreState {
  users: StoredUser[];
  media: MediaItem[];
  friendRequests: FriendRequest[];
  messages: ChatMessage[];
  publicGroups: PublicGroup[];
  paymentReceipts?: PaymentReceiptRecord[];
  shortLinks?: ShortLinkRecord[];
  adminPasscodeHash: string | null;
  newsLastSyncAt?: number;
  catalogSyncLastAt?: number;
  catalogSyncNextAt?: number;
  catalogSyncBurstCount?: number;
  catalogSyncLastAdded?: number;
  agasobanuyeSyncLastAt?: number;
  agasobanuyeSyncNextAt?: number;
  catalogSyncFeeds?: CatalogSyncFeedConfig[];
  translatorAvatars?: Record<string, string>;
  appSettings?: AppSettings;
}

const IS_SERVERLESS = Boolean(
  process.env.NETLIFY ||
    process.env.AWS_LAMBDA_FUNCTION_NAME ||
    process.env.LAMBDA_TASK_ROOT
);
const DATA_DIR = IS_SERVERLESS
  ? path.resolve('/tmp', '.data')
  : path.resolve(process.cwd(), '.data');
const DATA_FILE = path.join(DATA_DIR, 'pkall-store.json');

export function hashPassword(password: string): string {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(password, salt, 64).toString('hex');
  return `${salt}:${derived}`;
}

export function verifyPassword(password: string, storedHash: string): boolean {
  const parts = storedHash.split(':');
  if (parts.length !== 2) return false;
  const [salt, keyHex] = parts;
  if (!salt || !keyHex) return false;
  const derived = crypto.scryptSync(password, salt, 64);
  const keyBuf = Buffer.from(keyHex, 'hex');
  if (derived.length !== keyBuf.length) return false;
  return crypto.timingSafeEqual(derived, keyBuf);
}

function createInitialGroups(): PublicGroup[] {
  const now = Date.now();
  return [
    {
      id: 'group-agasobanuye-fans',
      name: 'Agasobanuyekeinnow Fans',
      description: 'Rocky Kimomo, Junior Giti, Sankara Da Premier, Gaheza Simba & Savimbi movie drops',
      icon: '🎬',
      createdBy: 'user-demo-1',
      members: ['user-demo-1', 'user-demo-2', 'user-demo-3', 'user-demo-4'],
      messages: [
        {
          id: 'grp-msg-1',
          senderId: 'user-demo-1',
          senderName: 'KigaliCinephile',
          senderAvatar: HERO_TRAILER_IMG,
          text: 'Mwaramutse! Lupin na Shadow Punisher ziri ku murongo muri Agasobanuyekeinnow 🔥',
          reactions: ['🔥'],
          createdAt: now - 3600_000 * 3,
        },
        {
          id: 'grp-msg-2',
          senderId: 'user-demo-2',
          senderName: 'NyarugengeBoy',
          senderAvatar: SPORTS_STADIUM_IMG,
          text: 'Junior Giti na Rocky Kimomo bakoze akazi gakomeye kuri Ali Baba Aur 40 Bhoot!',
          sharedMediaId: 'agasobanuye-1',
          sharedMediaTitle: 'Ali Baba Aur 40 Bhoot (Agasobanuyekeinnow)',
          reactions: ['❤️', '😂'],
          createdAt: now - 3600_000,
        },
      ],
      createdAt: now - 86400_000 * 3,
    },
    {
      id: 'group-kigali-gaming',
      name: 'Kigali Gaming & BAL Squad',
      description: 'GTA-5, Gangstar, live APR FC vs Rayon Sports & BAL scores',
      icon: '🎮',
      createdBy: 'user-demo-2',
      members: ['user-demo-1', 'user-demo-2', 'user-demo-4'],
      messages: [
        {
          id: 'grp-msg-3',
          senderId: 'user-demo-2',
          senderName: 'NyarugengeBoy',
          senderAvatar: SPORTS_STADIUM_IMG,
          text: 'APR FC 2 - 1 Rayon Sports live highlights ziri muri World Sports!',
          reactions: ['🔥'],
          createdAt: now - 1800_000,
        },
      ],
      createdAt: now - 86400_000 * 2,
    },
  ];
}

function createInitialState(): StoreState {
  const rw = COUNTRIES.find((c) => c.code === 'RW') || COUNTRIES[0];
  const ke = COUNTRIES.find((c) => c.code === 'KE') || COUNTRIES[1];
  const us = COUNTRIES.find((c) => c.code === 'US') || COUNTRIES[0];
  const demoUsers: StoredUser[] = [
    {
      id: 'user-demo-1',
      username: 'KigaliCinephile',
      displayName: 'Kigali Cinephile',
      bio: 'VIP Agasobanuyekeinnow & PK All Member',
      email: 'kigali@pkall.entertainment',
      countryCode: rw.code,
      countryName: rw.name,
      dialCode: rw.dialCode,
      flag: rw.flag,
      isRwanda: true,
      avatarUrl: HERO_TRAILER_IMG,
      chatTheme: 'cyber-green',
      note: 'Watching Lupin tonight 🍿',
      points: 2450,
      watchlist: ['agasobanuye-1', 'agasobanuye-2'],
      claimedMissions: [],
      following: ['user-demo-2', 'user-demo-4'],
      premiumExpiresAt: null,
      premiumPlanLabel: null,
      createdAt: Date.now() - 86400000 * 5,
      passwordHash: hashPassword('Kigali2026!Demo'),
    },
    {
      id: 'user-demo-2',
      username: 'NyarugengeBoy',
      displayName: 'Nyarugenge Boy',
      bio: 'APR FC & Agasobanuyekeinnow Fan',
      email: 'nyarugenge@pkall.entertainment',
      countryCode: rw.code,
      countryName: rw.name,
      dialCode: rw.dialCode,
      flag: rw.flag,
      isRwanda: true,
      avatarUrl: SPORTS_STADIUM_IMG,
      chatTheme: 'cyber-green',
      note: 'APR FC live match 🔥',
      points: 3120,
      watchlist: ['agasobanuye-3', 'agasobanuye-7'],
      claimedMissions: ['m1'],
      following: ['user-demo-1'],
      premiumExpiresAt: Date.now() + 86400000 * 25,
      premiumPlanLabel: '1 Month',
      createdAt: Date.now() - 86400000 * 4,
      passwordHash: hashPassword('Nyarugenge2026!Demo'),
    },
    {
      id: 'user-demo-3',
      username: 'NairobiBeats',
      displayName: 'Nairobi Beats',
      bio: 'Afro Drill Producer & Streamer',
      email: 'nairobi@pkall.entertainment',
      countryCode: ke.code,
      countryName: ke.name,
      dialCode: ke.dialCode,
      flag: ke.flag,
      isRwanda: false,
      avatarUrl: MUSIC_ARTIST_IMG,
      chatTheme: 'cyber-green',
      note: 'Dropping new Afro Drill track 🎧',
      points: 1890,
      watchlist: [],
      claimedMissions: [],
      following: [],
      premiumExpiresAt: null,
      premiumPlanLabel: null,
      createdAt: Date.now() - 86400000 * 3,
      passwordHash: hashPassword('Nairobi2026!Demo'),
    },
    {
      id: 'user-demo-4',
      username: 'PKAllStudio',
      displayName: 'PK All Studio',
      bio: 'Official PK All & Agasobanuyekeinnow Channel',
      email: 'studio@pkall.entertainment',
      countryCode: us.code,
      countryName: us.name,
      dialCode: us.dialCode,
      flag: us.flag,
      isRwanda: false,
      avatarUrl: FAVICON_EMBLEM_URL,
      chatTheme: 'cyber-green',
      note: 'PK All 2026 Live 🚀',
      points: 5400,
      watchlist: ['agasobanuye-1'],
      claimedMissions: [],
      following: ['user-demo-1', 'user-demo-2'],
      premiumExpiresAt: Date.now() + 86400000 * 365,
      premiumPlanLabel: '1 Year',
      createdAt: Date.now() - 86400000 * 10,
      passwordHash: hashPassword('KeinStudio2026!Demo'),
    },
  ];

  return {
    users: demoUsers,
    media: INITIAL_MEDIA,
    friendRequests: [],
    messages: [],
    publicGroups: createInitialGroups(),
    adminPasscodeHash: null,
  };
}

let cachedState: StoreState | null = null;
let writeQueue: Promise<void> = Promise.resolve();

export async function loadStore(): Promise<StoreState> {
  if (cachedState) return cachedState;
  try {
    const raw = await fs.readFile(DATA_FILE, 'utf8');
    const parsed = JSON.parse(raw) as StoreState;
    if (parsed && Array.isArray(parsed.users) && Array.isArray(parsed.media)) {
      // Normalize legacy stored users & merge any newly added seed catalog items
      parsed.users = parsed.users.map((u) => ({
        ...u,
        displayName: typeof u.displayName === 'string' && u.displayName ? u.displayName : u.username,
        bio: typeof u.bio === 'string' ? u.bio : '',
        email: typeof u.email === 'string' ? u.email : '',
        note: typeof u.note === 'string' ? u.note : '',
        points: typeof u.points === 'number' ? u.points : 2450,
        watchlist: Array.isArray(u.watchlist) ? u.watchlist : ['agasobanuye-1', 'agasobanuye-2'],
        claimedMissions: Array.isArray(u.claimedMissions) ? u.claimedMissions : [],
        following: Array.isArray(u.following) ? u.following : [],
      }));
      if (!Array.isArray(parsed.publicGroups) || parsed.publicGroups.length === 0) {
        parsed.publicGroups = createInitialGroups();
      }
      const rockyTranslator = TRANSLATORS.find((t) => t.name === 'Rocky Kimomo') || TRANSLATORS[0];
      const translatorOverrides = parsed.translatorAvatars || {};
      const seedById = new Map(INITIAL_MEDIA.map((m) => [m.id, m]));
      let migratedTranslator = false;
      parsed.media = parsed.media.map((m) => {
        const seedMatch = seedById.get(m.id);
        let nextTranslatorName = m.translatorName;
        let nextTranslatorAvatar = m.translatorAvatar;
        if (nextTranslatorName && /kein[\s_-]*now/i.test(nextTranslatorName)) {
          nextTranslatorName = rockyTranslator.name;
          nextTranslatorAvatar = translatorOverrides[rockyTranslator.name] || rockyTranslator.avatar;
          migratedTranslator = true;
        } else if (nextTranslatorName) {
          const official = TRANSLATORS.find(
            (t) => t.name.toLowerCase() === nextTranslatorName!.toLowerCase()
          );
          if (official) {
            nextTranslatorAvatar = translatorOverrides[official.name] || official.avatar;
          }
        }
        const baseItem = seedMatch
          ? {
              ...m,
              videoType: m.videoType || seedMatch.videoType,
              episodes: Array.isArray(m.episodes) && m.episodes.length > 0 ? m.episodes : seedMatch.episodes,
              featured: m.featured ?? seedMatch.featured,
              trending: m.trending ?? seedMatch.trending,
              popular: m.popular ?? seedMatch.popular,
              translatorName: nextTranslatorName,
              translatorAvatar: nextTranslatorAvatar,
            }
          : nextTranslatorName !== m.translatorName || nextTranslatorAvatar !== m.translatorAvatar
            ? { ...m, translatorName: nextTranslatorName, translatorAvatar: nextTranslatorAvatar }
            : m;
        const upgraded = upgradeMediaItemPoster(baseItem);
        if (upgraded.thumbnailUrl !== m.thumbnailUrl || upgraded.mediaUrl !== m.mediaUrl) {
          migratedTranslator = true;
        }
        return upgraded;
      });
      if (Array.isArray(parsed.publicGroups)) {
        parsed.publicGroups = parsed.publicGroups.map((g) => ({
          ...g,
          description: g.description.replace(/kein[_\s-]*now/gi, 'Rocky Kimomo'),
        }));
      }
      const existingIds = new Set(parsed.media.map((m) => m.id));
      for (const seedItem of INITIAL_MEDIA) {
        if (!existingIds.has(seedItem.id)) {
          parsed.media.push(seedItem);
        }
      }
      if (migratedTranslator) {
        void saveStore(parsed);
      }
      cachedState = parsed;
      return cachedState;
    }
  } catch {
    // First-run initialization
  }
  cachedState = createInitialState();
  await saveStore(cachedState);
  return cachedState;
}

export async function saveStore(state: StoreState): Promise<void> {
  cachedState = state;
  writeQueue = writeQueue.then(async () => {
    await fs.mkdir(DATA_DIR, { recursive: true });
    const tmpFile = `${DATA_FILE}.tmp`;
    await fs.writeFile(tmpFile, JSON.stringify(state, null, 2), 'utf8');
    await fs.rename(tmpFile, DATA_FILE);
  });
  await writeQueue;
}

export function sanitizeUser(user: StoredUser): UserProfile {
  const now = Date.now();
  const activePremium = user.premiumExpiresAt !== null && user.premiumExpiresAt > now;
  return {
    id: user.id,
    username: user.username,
    displayName: user.displayName || user.username,
    bio: user.bio || '',
    email: user.email || '',
    countryCode: user.countryCode,
    countryName: user.countryName,
    dialCode: user.dialCode,
    flag: user.flag,
    isRwanda: user.isRwanda,
    avatarUrl: user.avatarUrl,
    chatTheme: user.chatTheme,
    note: user.note || '',
    points: typeof user.points === 'number' ? user.points : 2450,
    watchlist: Array.isArray(user.watchlist) ? user.watchlist : [],
    claimedMissions: Array.isArray(user.claimedMissions) ? user.claimedMissions : [],
    following: Array.isArray(user.following) ? user.following : [],
    premiumExpiresAt: activePremium ? user.premiumExpiresAt : null,
    premiumPlanLabel: activePremium ? user.premiumPlanLabel : null,
    premiumPaidAt: activePremium ? user.premiumPaidAt ?? null : null,
    premiumScreenshotUrl: activePremium ? user.premiumScreenshotUrl ?? null : null,
    premiumScreenshotName: activePremium ? user.premiumScreenshotName ?? null : null,
    premiumTransactionRef: activePremium ? user.premiumTransactionRef ?? null : null,
    premiumReceiverPhone: activePremium ? user.premiumReceiverPhone ?? null : null,
    isAdmin: user.isAdmin,
    authProvider: user.authProvider,
    createdAt: user.createdAt,
  };
}

export async function mirrorToSupabaseIfConfigured(
  table: string,
  payload: Record<string, unknown>
): Promise<void> {
  const supabaseUrl = process.env.SUPABASE_URL?.trim();
  const supabaseKey = process.env.SUPABASE_ANON_KEY?.trim();
  if (!supabaseUrl || !supabaseKey) return;
  try {
    await fetch(`${supabaseUrl.replace(/\/$/, '')}/rest/v1/${encodeURIComponent(table)}`, {
      method: 'POST',
      headers: {
        apikey: supabaseKey,
        Authorization: `Bearer ${supabaseKey}`,
        'Content-Type': 'application/json',
        Prefer: 'resolution=merge-duplicates',
      },
      body: JSON.stringify(payload),
    });
  } catch {
    // Non-blocking mirror when Supabase credentials are optional
  }
}
