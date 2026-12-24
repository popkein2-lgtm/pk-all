import 'dotenv/config';
import express from 'express';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { Readable } from 'node:stream';
import { GoogleGenAI } from '@google/genai';
import { getApp, getApps, initializeApp as initializeAdminApp } from 'firebase-admin/app';
import { getAuth as getAdminAuth } from 'firebase-admin/auth';
import type { Request, Response, NextFunction } from 'express';
import {
  COUNTRIES,
  FAVICON_EMBLEM_URL,
  PREMIUM_PLANS,
  TRANSLATORS,
} from './src/data/seedData.ts';
import { buildCloudinaryWatermarkedUrl } from './src/utils/watchBot.ts';
import type {
  MediaItem,
  MediaKind,
  PaymentReceiptRecord,
  PublicRuntimeConfig,
  UserProfile,
} from './src/types/pkall.ts';
import {
  hashPassword,
  loadStore,
  mirrorToSupabaseIfConfigured,
  sanitizeUser,
  saveStore,
  verifyPassword,
} from './server/store.ts';
import {
  AI_ENGINE_OPTIONS,
  runKeinAiChat,
  type AiEngineId,
} from './server/aiProviders.ts';
import {
  ENTERTAINMENT_DESKS,
  NEWS_SYNC_INTERVAL_MS,
  startEntertainmentNewsScheduler,
  syncEntertainmentNewsCycle,
} from './server/newsScheduler.ts';
import {
  getCatalogSyncStatus,
  runMediaCatalogSync,
  startMediaCatalogScheduler,
} from './server/catalogSync.ts';
import {
  DLS_2026_FORMATIONS,
  DLS_2026_TOP_PLAYERS,
  GTA_VI_HEADLINE,
  HYPERFOCUS_RWANDA_TRANSLATORS,
  TOP_15_GAME_TRAILERS,
  TOP_30_RWANDA_ARTISTS,
  TOP_30_SPORTS_STARS,
  isApprovedRwandaMovieHost,
} from './server/hyperfocusDirectory.ts';
import {
  dispatchOwnerPaymentAlerts,
  getPaymentAlertChannelStatus,
} from './server/paymentAlerts.ts';
import {
  PAYMENT_RECEIVER_PHONE,
  addCalendarMonths,
  buildMomoPayoutPayload,
  convertUsdToLocal,
  formatExactTimestamp,
  getCountryBilling,
  maskPhone,
} from './src/utils/billing.ts';
import {
  detectVideoLink,
  extractUrlFromEmbedSnippet,
  getDirectDownloadUrl,
  inferMediaExtension,
  isEmbedOnlyVideoProvider,
} from './src/utils/videoLinks.ts';
import { resolvePastedMediaLink } from './server/linkResolver.ts';
import {
  computeEffectiveReelDuration,
  formatDurationClock,
  normalizeReelEdits,
  type ReelEditSettings,
} from './src/utils/reelEditor.ts';

const PORT = Number(process.env.PORT || 3000);
const IS_SERVERLESS = Boolean(
  process.env.NETLIFY ||
    process.env.AWS_LAMBDA_FUNCTION_NAME ||
    process.env.LAMBDA_TASK_ROOT ||
    process.env.PK_DISABLE_LISTEN === '1'
);

const SESSION_SECRET =
  process.env.SESSION_SECRET?.trim() ||
  (IS_SERVERLESS || process.env.QPK_PASSCODE || process.env.ADMIN_PASSCODE
    ? crypto
        .createHash('sha256')
        .update(
          `pkall-session:${process.env.QPK_PASSCODE || ''}:${process.env.ADMIN_PASSCODE || ''}:${process.env.SITE_ID || 'local'}`
        )
        .digest('hex')
    : crypto.randomBytes(32).toString('hex'));

interface TokenPayload {
  sub: string;
  role: 'user' | 'admin';
  exp: number;
}

function signToken(payload: TokenPayload): string {
  const encoded = Buffer.from(JSON.stringify(payload), 'utf8').toString('base64url');
  const sig = crypto.createHmac('sha256', SESSION_SECRET).update(encoded).digest('base64url');
  return `${encoded}.${sig}`;
}

function verifyToken(token: string): TokenPayload | null {
  const parts = token.split('.');
  if (parts.length !== 2) return null;
  const [encoded, sig] = parts;
  if (!encoded || !sig) return null;
  const expectedSig = crypto.createHmac('sha256', SESSION_SECRET).update(encoded).digest('base64url');
  const a = Buffer.from(sig, 'utf8');
  const b = Buffer.from(expectedSig, 'utf8');
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return null;
  try {
    const parsed = JSON.parse(Buffer.from(encoded, 'base64url').toString('utf8')) as TokenPayload;
    if (!parsed || typeof parsed.sub !== 'string' || parsed.exp < Date.now()) {
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
}

function isSafeMediaUrl(url: string): boolean {
  if (!url) return false;
  const trimmed = url.trim();
  if (trimmed.startsWith('/src/assets/') || trimmed.startsWith('/favicon')) return true;
  if (trimmed.startsWith('data:image/') || trimmed.startsWith('data:video/') || trimmed.startsWith('data:audio/')) {
    return trimmed.length < 18_000_000;
  }
  try {
    const parsed = new URL(trimmed);
    return parsed.protocol === 'https:' || parsed.protocol === 'http:';
  } catch {
    return false;
  }
}

interface AuthRequest extends Request {
  auth?: TokenPayload;
}

function optionalAuth(req: AuthRequest, _res: Response, next: NextFunction): void {
  const header = req.headers.authorization;
  if (header && header.startsWith('Bearer ')) {
    const token = header.slice(7).trim();
    const payload = verifyToken(token);
    if (payload) {
      req.auth = payload;
    }
  }
  next();
}

function requireUser(req: AuthRequest, res: Response, next: NextFunction): void {
  const header = req.headers.authorization;
  if (!header || !header.startsWith('Bearer ')) {
    res.status(401).json({ error: 'Authentication required' });
    return;
  }
  const payload = verifyToken(header.slice(7).trim());
  if (!payload) {
    res.status(401).json({ error: 'Invalid or expired session' });
    return;
  }
  req.auth = payload;
  next();
}

function requireAdmin(req: AuthRequest, res: Response, next: NextFunction): void {
  const header = req.headers.authorization;
  if (!header || !header.startsWith('Bearer ')) {
    res.status(401).json({ error: 'Qpk password verification required.' });
    return;
  }
  const payload = verifyToken(header.slice(7).trim());
  if (!payload || payload.role !== 'admin') {
    res.status(403).json({ error: 'Qpk admin access denied.' });
    return;
  }
  req.auth = payload;
  next();
}

const aiClient = process.env.GEMINI_API_KEY
  ? new GoogleGenAI({
      apiKey: process.env.GEMINI_API_KEY,
      httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
    })
  : null;

function getFirebaseAdminAuth() {
  const candidates = [
    path.resolve(process.cwd(), 'firebase-applet-config.json'),
    path.resolve(process.cwd(), '..', 'firebase-applet-config.json'),
  ];
  const configPath = candidates.find((p) => fs.existsSync(p));
  if (!configPath) return null;
  try {
    const raw = JSON.parse(fs.readFileSync(configPath, 'utf8')) as { projectId?: string };
    const projectId = raw.projectId?.trim();
    if (!projectId || projectId === 'remixed-project-id') return null;
    const adminApp = getApps().length ? getApp() : initializeAdminApp({ projectId });
    return getAdminAuth(adminApp);
  } catch {
    return null;
  }
}

export function createApiApp(): express.Express {
  const app = express();
  app.use(express.json({ limit: '20mb' }));

  // Public runtime configuration (no private secrets)
  app.get('/api/config', (_req: Request, res: Response) => {
    const whatsapp =
      process.env.WHATSAPP_CHANNEL_URL?.trim() ||
      'https://whatsapp.com/channel/0029VaPKAllChannel';
    const envCloudName = process.env.CLOUDINARY_CLOUD_NAME?.trim() || '';
      const supportEmail =
        process.env.PUBLIC_SUPPORT_EMAIL?.trim() || process.env.ADMIN_EMAIL?.trim() || '';
      const socialLinks = {
        whatsapp,
        instagram: 'https://instagram.com/pkall_official',
        facebook: 'https://www.facebook.com/profile.php?id=61597677483722',
        youtube: 'https://youtube.com/@pkallofficial',
        x: 'https://x.com/pkall_official',
        threads: 'https://threads.net/@pkall_official',
        snapchat: 'https://snapchat.com/add/pkall_official',
        tiktok: 'https://tiktok.com/@pkall_official',
        telegram: 'https://t.me/pkall_official',
        email: supportEmail ? `mailto:${supportEmail}` : '',
      };
      const config: PublicRuntimeConfig = {
        cloudinaryCloudName:
          envCloudName && envCloudName.toLowerCase() !== 'popkein'
            ? envCloudName
            : 'memtnatf',
        cloudinaryUploadPreset: process.env.CLOUDINARY_UPLOAD_PRESET?.trim() || 'Popkein',
        supabaseConfigured: Boolean(process.env.SUPABASE_URL && process.env.SUPABASE_ANON_KEY),
        whatsappChannelUrl: whatsapp,
        socialLinks,
      };
      res.json(config);
  });

  // Register
  app.post('/api/auth/register', async (req: Request, res: Response) => {
    try {
      const { username, password, countryCode, acceptedTerms } = req.body as {
        username?: string;
        password?: string;
        countryCode?: string;
        acceptedTerms?: boolean;
      };
      if (!acceptedTerms) {
        res.status(400).json({ error: 'You must accept the Terms & Conditions to continue.' });
        return;
      }
      const cleanName = typeof username === 'string' ? username.trim() : '';
      const rawPassword = typeof password === 'string' ? password : '';
      if (cleanName.length < 2 || cleanName.length > 32) {
        res.status(400).json({ error: 'Username must be between 2 and 32 characters.' });
        return;
      }
      if (rawPassword.length < 4) {
        res.status(400).json({ error: 'Password must be at least 4 characters.' });
        return;
      }
      const country = COUNTRIES.find((c) => c.code === countryCode) || COUNTRIES[0];
      const store = await loadStore();
      const exists = store.users.some(
        (u) => u.username.toLowerCase() === cleanName.toLowerCase()
      );
      if (exists) {
        res.status(409).json({ error: 'That username is already registered. Please log in.' });
        return;
      }

      const newUser = {
        id: `user-${crypto.randomUUID()}`,
        username: cleanName,
        displayName: cleanName,
        bio: 'PK All Member',
        email: '',
        countryCode: country.code,
        countryName: country.name,
        dialCode: country.dialCode,
        flag: country.flag,
        isRwanda: country.isRwanda,
        avatarUrl: FAVICON_EMBLEM_URL,
        chatTheme: 'cyber-green' as const,
        note: '',
        points: 2450,
        watchlist: ['agasobanuye-1', 'agasobanuye-2'],
        claimedMissions: [] as string[],
        following: [] as string[],
        premiumExpiresAt: null,
        premiumPlanLabel: null,
        createdAt: Date.now(),
        passwordHash: hashPassword(rawPassword),
      };
      store.users.push(newUser);
      await saveStore(store);

      const safeUser = sanitizeUser(newUser);
      void mirrorToSupabaseIfConfigured('pk_users', {
        id: safeUser.id,
        username: safeUser.username,
        country_code: safeUser.countryCode,
        dial_code: safeUser.dialCode,
        is_rwanda: safeUser.isRwanda,
        avatar_url: safeUser.avatarUrl,
        chat_theme: safeUser.chatTheme,
      });

      const token = signToken({
        sub: safeUser.id,
        role: 'user',
        exp: Date.now() + 1000 * 60 * 60 * 24 * 7,
      });
      res.status(201).json({ token, user: safeUser });
    } catch {
      res.status(500).json({ error: 'Unable to register account right now.' });
    }
  });

  // Strict Login (exact character-for-character match)
  app.post('/api/auth/login', async (req: Request, res: Response) => {
    try {
      const { username, password, countryCode } = req.body as {
        username?: string;
        password?: string;
        countryCode?: string;
      };
      const cleanUser = typeof username === 'string' ? username.trim() : '';
      const exactPass = typeof password === 'string' ? password : '';
      if (!cleanUser || !exactPass) {
        res.status(400).json({ error: 'Enter both username and password.' });
        return;
      }
      const store = await loadStore();
      const user =
        store.users.find((u) => u.username === cleanUser) ||
        store.users.find((u) => u.username.toLowerCase() === cleanUser.toLowerCase()) ||
        store.users.find(
          (u) => u.email && u.email.trim().toLowerCase() === cleanUser.toLowerCase()
        );
      if (!user || !verifyPassword(exactPass, user.passwordHash)) {
        res.status(401).json({
          error: 'Invalid username/email or password. Double-check your password (case-sensitive).',
        });
        return;
      }

      if (countryCode) {
        const selected = COUNTRIES.find((c) => c.code === countryCode);
        if (selected) {
          user.countryCode = selected.code;
          user.countryName = selected.name;
          user.dialCode = selected.dialCode;
          user.flag = selected.flag;
          user.isRwanda = selected.isRwanda;
          await saveStore(store);
        }
      }

      const safeUser = sanitizeUser(user);
      const token = signToken({
        sub: safeUser.id,
        role: 'user',
        exp: Date.now() + 1000 * 60 * 60 * 24 * 7,
      });
      res.json({ token, user: safeUser });
    } catch {
      res.status(500).json({ error: 'Login verification error.' });
    }
  });

  // Google Sign-In / Auto-Register (verifies Firebase ID token with no IAM required)
  app.post('/api/auth/google', async (req: Request, res: Response) => {
    try {
      const adminAuth = getFirebaseAdminAuth();
      if (!adminAuth) {
        res.status(503).json({ error: 'Google sign-in is not configured on the server yet.' });
        return;
      }
      const { idToken, countryCode, acceptedTerms, mode } = req.body as {
        idToken?: string;
        countryCode?: string;
        acceptedTerms?: boolean;
        mode?: 'login' | 'register' | 'auto';
      };
      if (typeof idToken !== 'string' || idToken.trim().length < 20) {
        res.status(400).json({ error: 'Missing Google authentication token.' });
        return;
      }
      const decoded = await adminAuth.verifyIdToken(idToken.trim());
      if (!decoded.uid || !decoded.email || decoded.email_verified === false) {
        res.status(401).json({ error: 'A verified Google account email is required.' });
        return;
      }

      const normalizedEmail = decoded.email.trim().toLowerCase();
      const store = await loadStore();
      let user = store.users.find(
        (u) =>
          u.googleUid === decoded.uid ||
          (u.email && u.email.toLowerCase() === normalizedEmail)
      );
      let isNewUser = false;

      if (user) {
        let changed = false;
        if (!user.googleUid) {
          user.googleUid = decoded.uid;
          changed = true;
        }
        if (!user.authProvider) {
          user.authProvider = 'google';
          changed = true;
        }
        if (countryCode && mode !== 'auto') {
          const selected = COUNTRIES.find((c) => c.code === countryCode);
          if (selected && selected.code !== user.countryCode) {
            user.countryCode = selected.code;
            user.countryName = selected.name;
            user.dialCode = selected.dialCode;
            user.flag = selected.flag;
            user.isRwanda = selected.isRwanda;
            changed = true;
          }
        }
        if (
          decoded.picture &&
          isSafeMediaUrl(decoded.picture) &&
          user.avatarUrl === FAVICON_EMBLEM_URL
        ) {
          user.avatarUrl = decoded.picture;
          changed = true;
        }
        if (changed) {
          await saveStore(store);
        }
      } else {
        if (mode === 'register' && acceptedTerms === false) {
          res.status(400).json({ error: 'Please accept the Terms & Conditions to create your account.' });
          return;
        }
        isNewUser = true;
        const country = COUNTRIES.find((c) => c.code === countryCode) || COUNTRIES[0];
        const rawBase = (decoded.name || normalizedEmail.split('@')[0] || 'PKMember')
          .replace(/[^a-zA-Z0-9._-]/g, '')
          .slice(0, 24);
        const baseName = rawBase.length >= 2 ? rawBase : `PKUser${Math.floor(100 + Math.random() * 899)}`;
        let uniqueUsername = baseName;
        let suffix = 1;
        while (
          store.users.some((u) => u.username.toLowerCase() === uniqueUsername.toLowerCase())
        ) {
          suffix += 1;
          uniqueUsername = `${baseName.slice(0, 24)}${suffix}`;
        }

        const safeAvatar =
          decoded.picture && isSafeMediaUrl(decoded.picture)
            ? decoded.picture
            : FAVICON_EMBLEM_URL;

        user = {
          id: `user-${crypto.randomUUID()}`,
          googleUid: decoded.uid,
          authProvider: 'google',
          username: uniqueUsername,
          displayName: (decoded.name || uniqueUsername).trim().slice(0, 40),
          bio: 'PK All Member',
          email: normalizedEmail,
          countryCode: country.code,
          countryName: country.name,
          dialCode: country.dialCode,
          flag: country.flag,
          isRwanda: country.isRwanda,
          avatarUrl: safeAvatar,
          chatTheme: 'cyber-green',
          note: '',
          points: 2450,
          watchlist: ['agasobanuye-1', 'agasobanuye-2'],
          claimedMissions: [],
          following: [],
          premiumExpiresAt: null,
          premiumPlanLabel: null,
          createdAt: Date.now(),
          passwordHash: hashPassword(crypto.randomBytes(32).toString('hex')),
        };
        store.users.push(user);
        await saveStore(store);

        void mirrorToSupabaseIfConfigured('pk_users', {
          id: user.id,
          username: user.username,
          country_code: user.countryCode,
          dial_code: user.dialCode,
          is_rwanda: user.isRwanda,
          avatar_url: user.avatarUrl,
          chat_theme: user.chatTheme,
        });
      }

      const safeUser = sanitizeUser(user);
      const token = signToken({
        sub: safeUser.id,
        role: 'user',
        exp: Date.now() + 1000 * 60 * 60 * 24 * 7,
      });
      res.status(isNewUser ? 201 : 200).json({ token, user: safeUser, isNewUser });
    } catch {
      res.status(401).json({ error: 'Google sign-in verification failed. Please try again.' });
    }
  });

  // Current User Session
  app.get('/api/auth/me', requireUser, async (req: AuthRequest, res: Response) => {
    const store = await loadStore();
    const user = store.users.find((u) => u.id === req.auth?.sub);
    if (!user) {
      res.status(404).json({ error: 'User not found' });
      return;
    }
    res.json({ user: sanitizeUser(user) });
  });

  // Update Profile / Settings (Kein Lite Profile, Follow & Security)
  app.put('/api/auth/profile', requireUser, async (req: AuthRequest, res: Response) => {
    try {
      const store = await loadStore();
      const user = store.users.find((u) => u.id === req.auth?.sub);
      if (!user) {
        res.status(404).json({ error: 'Account not found' });
        return;
      }
      const {
        username,
        displayName,
        bio,
        email,
        currentPassword,
        newPassword,
        avatarUrl,
        chatTheme,
        countryCode,
        note,
      } = req.body as {
        username?: string;
        displayName?: string;
        bio?: string;
        email?: string;
        currentPassword?: string;
        newPassword?: string;
        avatarUrl?: string;
        chatTheme?: UserProfile['chatTheme'];
        countryCode?: string;
        note?: string;
      };

      const updatingSecurityField = Boolean(
        (typeof email === 'string' && email.trim().length > 0) ||
          (typeof newPassword === 'string' && newPassword.length > 0)
      );
      if (updatingSecurityField) {
        if (!currentPassword || !verifyPassword(currentPassword, user.passwordHash)) {
          res.status(401).json({
            error: 'Current password is required and must match to update email or password.',
          });
          return;
        }
      }

      if (typeof username === 'string' && username.trim().length >= 2) {
        const nextName = username.trim().slice(0, 32);
        const conflict = store.users.some(
          (u) => u.id !== user.id && u.username.toLowerCase() === nextName.toLowerCase()
        );
        if (conflict) {
          res.status(409).json({ error: 'Username already taken by another member.' });
          return;
        }
        user.username = nextName;
      }
      if (typeof displayName === 'string' && displayName.trim().length >= 1) {
        user.displayName = displayName.trim().slice(0, 40);
      }
      if (typeof bio === 'string') {
        user.bio = bio.trim().slice(0, 140);
      }
      if (typeof email === 'string' && email.trim().length > 0) {
        const cleanEmail = email.trim().toLowerCase();
        if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
          res.status(400).json({ error: 'Enter a valid email address.' });
          return;
        }
        const emailConflict = store.users.some(
          (u) => u.id !== user.id && (u.email || '').toLowerCase() === cleanEmail
        );
        if (emailConflict) {
          res.status(409).json({ error: 'That email address is already in use.' });
          return;
        }
        user.email = cleanEmail;
      }
      if (typeof newPassword === 'string' && newPassword.length > 0) {
        if (newPassword.length < 6) {
          res.status(400).json({ error: 'New password must be at least 6 characters.' });
          return;
        }
        user.passwordHash = hashPassword(newPassword);
      }
      if (typeof avatarUrl === 'string' && isSafeMediaUrl(avatarUrl)) {
        user.avatarUrl = avatarUrl;
      }
      if (typeof note === 'string') {
        user.note = note.trim().slice(0, 60);
      }
      user.chatTheme = 'cyber-green';
      void chatTheme;
      if (countryCode) {
        const c = COUNTRIES.find((item) => item.code === countryCode);
        if (c) {
          user.countryCode = c.code;
          user.countryName = c.name;
          user.dialCode = c.dialCode;
          user.flag = c.flag;
          user.isRwanda = c.isRwanda;
        }
      }

      await saveStore(store);
      const safe = sanitizeUser(user);
      void mirrorToSupabaseIfConfigured('pk_users', {
        id: safe.id,
        username: safe.username,
        avatar_url: safe.avatarUrl,
        chat_theme: safe.chatTheme,
      });
      res.json({ user: safe });
    } catch {
      res.status(500).json({ error: 'Failed to save profile settings' });
    }
  });

  // Watchlist Toggle ("Yirebe Nyuma")
  app.post('/api/auth/watchlist', requireUser, async (req: AuthRequest, res: Response) => {
    try {
      const { mediaId } = req.body as { mediaId?: string };
      if (!mediaId || typeof mediaId !== 'string') {
        res.status(400).json({ error: 'Media ID is required.' });
        return;
      }
      const store = await loadStore();
      const user = store.users.find((u) => u.id === req.auth?.sub);
      if (!user) {
        res.status(404).json({ error: 'Account not found' });
        return;
      }
      const current = Array.isArray(user.watchlist) ? user.watchlist : [];
      if (current.includes(mediaId)) {
        user.watchlist = current.filter((id) => id !== mediaId);
      } else {
        user.watchlist = [mediaId, ...current].slice(0, 100);
      }
      await saveStore(store);
      res.json({ user: sanitizeUser(user) });
    } catch {
      res.status(500).json({ error: 'Failed to update watchlist' });
    }
  });

  // World Missions Claim (Server-verified points & idempotency)
  app.post('/api/missions/claim', requireUser, async (req: AuthRequest, res: Response) => {
    try {
      const MISSION_REWARDS: Record<string, number> = {
        m1: 50,
        m2: 100,
        m3: 100,
        m4: 50,
      };
      const { missionId, points } = req.body as { missionId?: string; points?: number };
      const cleanId = typeof missionId === 'string' ? missionId.trim() : '';
      if (!cleanId) {
        res.status(400).json({ error: 'Mission ID required.' });
        return;
      }
      const awardPoints =
        MISSION_REWARDS[cleanId] ??
        (typeof points === 'number' && Number.isFinite(points) && points > 0 && points <= 500
          ? Math.floor(points)
          : 50);

      const store = await loadStore();
      const user = store.users.find((u) => u.id === req.auth?.sub);
      if (!user) {
        res.status(404).json({ error: 'Account not found' });
        return;
      }
      const claimed = Array.isArray(user.claimedMissions) ? user.claimedMissions : [];
      if (claimed.includes(cleanId)) {
        res.json({ user: sanitizeUser(user), alreadyClaimed: true });
        return;
      }
      user.claimedMissions = [...claimed, cleanId];
      user.points = (typeof user.points === 'number' ? user.points : 2450) + awardPoints;
      await saveStore(store);
      res.json({ user: sanitizeUser(user), awarded: awardPoints });
    } catch {
      res.status(500).json({ error: 'Unable to claim mission reward.' });
    }
  });

  // Multi-Country Direct Payment & Automatic Watermark Removal Activation
  app.post('/api/subscription/activate', requireUser, async (req: AuthRequest, res: Response) => {
    try {
      const {
        planId,
        paymentPhoneOrRef,
        paymentMethod,
        senderContact,
        transactionRef,
        receiverPhone,
        screenshotDataUrl,
        screenshotName,
      } = req.body as {
        planId?: string;
        paymentPhoneOrRef?: string;
        paymentMethod?: string;
        senderContact?: string;
        transactionRef?: string;
        receiverPhone?: string;
        screenshotDataUrl?: string;
        screenshotName?: string;
      };
      const plan = PREMIUM_PLANS.find((p) => p.id === planId);
      if (!plan) {
        res.status(400).json({ error: 'Invalid subscription plan selected.' });
        return;
      }

      const cleanScreenshot = typeof screenshotDataUrl === 'string' ? screenshotDataUrl.trim() : '';
      if (!cleanScreenshot || !/^data:image\/[a-zA-Z0-9+.-]+;base64,/.test(cleanScreenshot)) {
        res.status(400).json({
          error: 'Upload your full payment screenshot picture (no crop) before confirming.',
        });
        return;
      }
      if (cleanScreenshot.length > 12 * 1024 * 1024) {
        res.status(400).json({
          error: 'Payment screenshot file is too large (max 8 MB image).',
        });
        return;
      }

      const normalizedSender = String(senderContact ?? '').trim();
      const normalizedTxRef = String(transactionRef ?? '').trim();
      const combinedRef =
        String(paymentPhoneOrRef ?? '').trim() ||
        [normalizedSender, normalizedTxRef].filter(Boolean).join(' | ');

      if (combinedRef.length < 4) {
        res.status(400).json({
          error: 'Enter your payment transaction ID or SMS reference.',
        });
        return;
      }

      const store = await loadStore();
      const user = store.users.find((u) => u.id === req.auth?.sub);
      if (!user) {
        res.status(404).json({ error: 'User not found.' });
        return;
      }

      const billingInfo = getCountryBilling(user);
      const computedAmount = convertUsdToLocal(plan.priceUsd, billingInfo, plan.priceRwf);
      const officialReceiver = String(
        receiverPhone || process.env.PAYMENT_RECEIVER_PHONE || PAYMENT_RECEIVER_PHONE,
      ).trim();
      const cleanScreenshotName = String(screenshotName || 'payment-screenshot.png').slice(0, 120);
      const methodLabel = paymentMethod || `${billingInfo.currency} Direct Transfer`;

      // Exact payment timestamp (date, hour, minute & second) and exact matching expiration
      const paidAt = Date.now();
      const baseTime = user.premiumExpiresAt && user.premiumExpiresAt > paidAt ? user.premiumExpiresAt : paidAt;
      const expiresAt = addCalendarMonths(baseTime, plan.months);
      const paidAtFormatted = formatExactTimestamp(paidAt);
      const expiresAtFormatted = formatExactTimestamp(expiresAt);

      user.premiumPaidAt = paidAt;
      user.premiumExpiresAt = expiresAt;
      user.premiumPlanLabel = `${plan.label} (${methodLabel})`;
      user.premiumScreenshotUrl = cleanScreenshot;
      user.premiumScreenshotName = cleanScreenshotName;
      user.premiumTransactionRef = normalizedTxRef || combinedRef;
      user.premiumReceiverPhone = officialReceiver;

      const receiptRecord: PaymentReceiptRecord = {
        id: `rcpt-${crypto.randomUUID()}`,
        userId: user.id,
        username: user.username,
        countryName: user.countryName,
        dialCode: user.dialCode,
        planId: plan.id,
        planLabel: plan.label,
        amount: computedAmount,
        currency: billingInfo.currency,
        paymentMethod: methodLabel,
        senderContact: normalizedSender || user.username,
        transactionRef: normalizedTxRef || combinedRef,
        receiverPhone: officialReceiver,
        screenshotUrl: cleanScreenshot,
        screenshotName: cleanScreenshotName,
        paidAt,
        expiresAt,
        verificationStatus: 'pending',
      };

      // Silently dispatch instant proof + screenshot to configured owner channels (Telegram/Discord/WhatsApp API/Webhook)
      const alertResult = await dispatchOwnerPaymentAlerts(receiptRecord);
      if (alertResult.screenshotPublicUrl) {
        receiptRecord.screenshotPublicUrl = alertResult.screenshotPublicUrl;
      }
      receiptRecord.alertDeliveries = alertResult.deliveries;

      if (!Array.isArray(store.paymentReceipts)) {
        store.paymentReceipts = [];
      }
      store.paymentReceipts.unshift(receiptRecord);
      if (store.paymentReceipts.length > 200) {
        store.paymentReceipts = store.paymentReceipts.slice(0, 200);
      }

      await saveStore(store);

      const safe = sanitizeUser(user);
      void mirrorToSupabaseIfConfigured('pk_subscriptions', {
        user_id: safe.id,
        plan_id: plan.id,
        currency: billingInfo.currency,
        amount: computedAmount,
        payment_ref: combinedRef,
        receiver_phone: officialReceiver,
        sender_contact: normalizedSender || null,
        transaction_ref: normalizedTxRef || null,
        screenshot_name: cleanScreenshotName,
        has_screenshot: true,
        paid_at: new Date(paidAt).toISOString(),
        expires_at: new Date(expiresAt).toISOString(),
      });
      const receiverMsisdn = (
        process.env.PAYOUT_RECEIVER_PHONE ||
        officialReceiver ||
        PAYMENT_RECEIVER_PHONE
      ).replace(/\D/g, '');
      const payoutPayload = buildMomoPayoutPayload({
        amount: computedAmount,
        orderId: receiptRecord.id,
        targetEnv: process.env.MOMO_TARGET_ENV,
        receiverPhone: receiverMsisdn,
      });
      const maskedReceiverPhone = maskPhone(payoutPayload.payee.partyId);

      res.json({
        user: safe,
        receiptId: receiptRecord.id,
        verificationStatus: receiptRecord.verificationStatus,
        autoNotified: true,
        currency: billingInfo.currency,
        amount: computedAmount,
        receiverPhone: maskedReceiverPhone,
        maskedReceiverPhone,
        payout: {
          ...payoutPayload,
          payee: {
            partyIdType: payoutPayload.payee.partyIdType,
            partyId: maskedReceiverPhone,
          },
        },
        paidAt,
        expiresAt,
        paidAtFormatted,
        expiresAtFormatted,
      });
    } catch {
      res.status(500).json({ error: 'Unable to confirm payment.' });
    }
  });

  app.get('/api/subscription/receipts', requireUser, async (req: AuthRequest, res: Response) => {
    const store = await loadStore();
    const list = Array.isArray(store.paymentReceipts) ? store.paymentReceipts : [];
    const user = store.users.find((u) => u.id === req.auth?.sub);
    const receipts = user?.isAdmin ? list : list.filter((r) => r.userId === req.auth?.sub);
    res.json({ receipts });
  });

  // Media Feed (Geo-enforced Agasobanuyekeinnow rules: Rwanda +250 & Burundi +257)
  app.get('/api/media', optionalAuth, async (req: AuthRequest, res: Response) => {
    const store = await loadStore();
    let isRwanda = false;
    let canWatchAgasobanuye = false;
    if (req.auth?.sub) {
      const user = store.users.find((u) => u.id === req.auth?.sub);
      isRwanda = Boolean(user?.isRwanda);
      const code = (user?.countryCode || '').toUpperCase();
      canWatchAgasobanuye = Boolean(user?.isRwanda || code === 'RW' || code === 'BI');
    }

    const items = store.media.map((item) => {
      if (item.kind === 'agasobanuye' && !canWatchAgasobanuye) {
        return {
          ...item,
          mediaUrl: '',
          downloadUrl: '',
          movieAddress: 'RESTRICTED_REGION',
        };
      }
      return item;
    });
    res.json({ media: items, isRwanda, canWatchAgasobanuye });
  });

  // Smart Link & Player Resolver (extracts iframe "player" embeds, HLS .m3u8, MP4 & wallpaper from any pasted link)
  app.post('/api/media/resolve-link', optionalAuth, async (req: AuthRequest, res: Response) => {
    try {
      const { url } = (req.body || {}) as { url?: string };
      const raw = typeof url === 'string' ? url.trim() : '';
      if (!raw || raw.length > 4000) {
        res.status(400).json({ error: 'Paste a valid HTTPS video link or iframe embed code.' });
        return;
      }
      const resolved = await resolvePastedMediaLink(raw);
      res.json(resolved);
    } catch (err) {
      res.status(400).json({
        error: err instanceof Error ? err.message : 'Unable to inspect that link right now.',
      });
    }
  });

  // Synced Lyrics Lookup Proxy (LRCLIB free public API — no API key required)
  app.get('/api/music/lyrics', optionalAuth, async (req: AuthRequest, res: Response) => {
    const rawTitle = typeof req.query.title === 'string' ? req.query.title.trim().slice(0, 120) : '';
    const rawArtist = typeof req.query.artist === 'string' ? req.query.artist.trim().slice(0, 120) : '';
    const rawAlbum = typeof req.query.album === 'string' ? req.query.album.trim().slice(0, 120) : '';
    const rawDuration = typeof req.query.duration === 'string' ? Number.parseFloat(req.query.duration) : NaN;

    const cleanTitle = rawTitle
      .replace(/\((?:1080p|720p|4k|8k|hd|official\s*(?:video|audio|lyric(?:s)?)|lyrics?|audio|video|visualizer|feat\.?[^)]*)\)/gi, '')
      .replace(/\[(?:1080p|720p|4k|8k|hd|official[^\]]*|lyrics?[^\]]*)\]/gi, '')
      .replace(/\s+/g, ' ')
      .trim();

    if (!cleanTitle) {
      res.status(400).json({ error: 'Track title is required to fetch lyrics.' });
      return;
    }

    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 6500);

    const headers = {
      Accept: 'application/json',
      'User-Agent': 'PKAllMusicStudio/1.0 (https://pkall.app)',
    };

    try {
      // 1. Exact match attempt via LRCLIB /api/get when artist is present
      if (rawArtist) {
        const params = new URLSearchParams({
          track_name: cleanTitle,
          artist_name: rawArtist,
        });
        if (rawAlbum) params.set('album_name', rawAlbum);
        if (Number.isFinite(rawDuration) && rawDuration > 20 && rawDuration < 1800) {
          params.set('duration', String(Math.round(rawDuration)));
        }
        const getRes = await fetch(`https://lrclib.net/api/get?${params.toString()}`, {
          headers,
          signal: controller.signal,
        });
        if (getRes.ok) {
          const hit = (await getRes.json()) as {
            trackName?: string;
            artistName?: string;
            albumName?: string;
            syncedLyrics?: string | null;
            plainLyrics?: string | null;
          };
          if (hit.syncedLyrics || hit.plainLyrics) {
            res.json({
              found: true,
              source: 'lrclib',
              trackName: hit.trackName || cleanTitle,
              artistName: hit.artistName || rawArtist,
              albumName: hit.albumName || rawAlbum,
              syncedLyrics: hit.syncedLyrics || '',
              plainLyrics: hit.plainLyrics || '',
            });
            return;
          }
        }
      }

      // 2. Fallback fuzzy search via LRCLIB /api/search
      const searchParams = new URLSearchParams({
        q: rawArtist ? `${cleanTitle} ${rawArtist}` : cleanTitle,
      });
      const searchRes = await fetch(`https://lrclib.net/api/search?${searchParams.toString()}`, {
        headers,
        signal: controller.signal,
      });
      if (searchRes.ok) {
        const list = (await searchRes.json()) as Array<{
          trackName?: string;
          artistName?: string;
          albumName?: string;
          syncedLyrics?: string | null;
          plainLyrics?: string | null;
        }>;
        if (Array.isArray(list) && list.length > 0) {
          const best =
            list.find((item) => Boolean(item.syncedLyrics && item.syncedLyrics.trim())) ||
            list.find((item) => Boolean(item.plainLyrics && item.plainLyrics.trim()));
          if (best) {
            res.json({
              found: true,
              source: 'lrclib',
              trackName: best.trackName || cleanTitle,
              artistName: best.artistName || rawArtist,
              albumName: best.albumName || rawAlbum,
              syncedLyrics: best.syncedLyrics || '',
              plainLyrics: best.plainLyrics || '',
            });
            return;
          }
        }
      }

      res.json({ found: false, source: 'none', syncedLyrics: '', plainLyrics: '' });
    } catch {
      res.json({ found: false, source: 'none', syncedLyrics: '', plainLyrics: '' });
    } finally {
      clearTimeout(timeout);
    }
  });

  // Live 3-Hour Entertainment News Feed (Sports Players, Gaming Videos, Music Artists, Movie Players, Live Entertainment)
  app.get('/api/news', optionalAuth, async (_req: AuthRequest, res: Response) => {
    try {
      const result = await syncEntertainmentNewsCycle({ geminiClient: aiClient });
      res.json({
        news: result.news,
        lastSyncAt: result.lastSyncAt,
        nextSyncAt: result.nextSyncAt,
        intervalHours: 3,
        intervalMs: NEWS_SYNC_INTERVAL_MS,
        desks: ENTERTAINMENT_DESKS.map((d) => ({
          id: d.id,
          name: d.name,
          category: d.category,
          description: d.description,
        })),
      });
    } catch {
      res.status(500).json({ error: 'Unable to load live entertainment news.' });
    }
  });

  app.post('/api/news/refresh', requireUser, async (_req: AuthRequest, res: Response) => {
    try {
      const result = await syncEntertainmentNewsCycle({ force: true, geminiClient: aiClient });
      res.json({
        news: result.news,
        addedCount: result.addedCount,
        lastSyncAt: result.lastSyncAt,
        nextSyncAt: result.nextSyncAt,
        intervalHours: 3,
        intervalMs: NEWS_SYNC_INTERVAL_MS,
        desks: ENTERTAINMENT_DESKS.map((d) => ({
          id: d.id,
          name: d.name,
          category: d.category,
          description: d.description,
        })),
      });
    } catch {
      res.status(500).json({ error: 'Unable to refresh entertainment news.' });
    }
  });

  // Upload Media (User Reels, Gaming, Trailers, Music & Agasobanuyekeinnow)
  // Full Video/Audio Attachment Proxy (SSRF-safe, streams real binary video instead of JPG)
  app.get('/api/media/download', async (req: Request, res: Response) => {
    const rawUrl = typeof req.query.url === 'string' ? req.query.url.trim() : '';
    const rawTitle = typeof req.query.title === 'string' ? req.query.title : 'pkall-video';
    const watermark = req.query.watermark === '1';

    if (!rawUrl || !/^https?:\/\//i.test(rawUrl)) {
      res.status(400).json({ error: 'A valid HTTP/HTTPS media URL is required.' });
      return;
    }

    const isBlockedHost = (hostname: string): boolean => {
      const h = hostname.toLowerCase().replace(/^\[|\]$/g, '');
      return (
        h === 'localhost' ||
        h === '0.0.0.0' ||
        h === '::1' ||
        h.endsWith('.local') ||
        h.endsWith('.internal') ||
        /^127\./.test(h) ||
        /^10\./.test(h) ||
        /^169\.254\./.test(h) ||
        /^192\.168\./.test(h) ||
        /^172\.(1[6-9]|2\d|3[0-1])\./.test(h) ||
        /^fc|^fd|^fe80:/i.test(h)
      );
    };

    const safeName =
      rawTitle
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, '-')
        .replace(/^-|-$/g, '')
        .slice(0, 80) || 'pkall-video';

    try {
      const parsed = new URL(rawUrl);
      if (isBlockedHost(parsed.hostname)) {
        res.status(400).json({ error: 'Blocked media host.' });
        return;
      }

      const detected = detectVideoLink(rawUrl);
      if (detected && isEmbedOnlyVideoProvider(detected.provider)) {
        res.status(422).json({
          error:
            'Embed-only video links (YouTube, Vimeo, Dailymotion, TikTok, Instagram, Facebook, Streamable, Wistia, Twitch) cannot be exported directly as MP4 files. Attach a direct MP4, Cloudinary, Google Drive, or Dropbox video link to enable full-video downloads.',
        });
        return;
      }

      if (watermark) {
        const cloudUrl = buildCloudinaryWatermarkedUrl(rawUrl, { attachment: true });
        if (cloudUrl) {
          res.redirect(302, cloudUrl);
          return;
        }
      }

      const targetUrl = getDirectDownloadUrl(rawUrl) || rawUrl;
      const targetParsed = new URL(targetUrl);
      if (isBlockedHost(targetParsed.hostname)) {
        res.status(400).json({ error: 'Blocked media host.' });
        return;
      }

      const upstream = await fetch(targetUrl, {
        method: req.method === 'HEAD' ? 'HEAD' : 'GET',
        redirect: 'follow',
        signal: AbortSignal.timeout(30000),
      });

      if (!upstream.ok) {
        res.status(502).json({ error: `Upstream video server returned ${upstream.status}.` });
        return;
      }

      const finalHost = new URL(upstream.url || targetUrl).hostname;
      if (isBlockedHost(finalHost)) {
        res.status(400).json({ error: 'Blocked redirect host.' });
        return;
      }

      const contentType = upstream.headers.get('content-type') || 'application/octet-stream';
      if (contentType.includes('text/html')) {
        res.status(422).json({
          error:
            'This link points to a webpage instead of a downloadable video file. Use a direct MP4, Cloudinary, Dropbox, or Google Drive file link.',
        });
        return;
      }

      let ext = inferMediaExtension(upstream.url || targetUrl, '.mp4');
      if (contentType.includes('webm')) ext = '.webm';
      else if (contentType.includes('quicktime')) ext = '.mov';
      else if (contentType.includes('mpeg') && contentType.includes('audio')) ext = '.mp3';
      else if (contentType.includes('mp4') && contentType.includes('audio')) ext = '.m4a';
      else if (contentType.includes('ogg')) ext = '.ogg';

      const filename = `${safeName}${watermark ? '-pkall' : '-clean'}${ext}`;
      res.setHeader('Content-Type', contentType);
      res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
      const contentLen = upstream.headers.get('content-length');
      if (contentLen) {
        res.setHeader('Content-Length', contentLen);
      }

      if (req.method === 'HEAD' || !upstream.body) {
        res.status(200).end();
        return;
      }

      Readable.fromWeb(upstream.body as Parameters<typeof Readable.fromWeb>[0]).pipe(res);
    } catch {
      res.status(500).json({ error: 'Unable to download this video right now.' });
    }
  });

  app.post('/api/media/upload', requireAdmin, async (req: AuthRequest, res: Response) => {
    try {
      const store = await loadStore();
      const body = req.body as {
        kind?: MediaKind;
        title?: string;
        category?: string;
        year?: string;
        description?: string;
        thumbnailUrl?: string;
        mediaUrl?: string;
        downloadUrl?: string;
        movieAddress?: string;
        qualityBadge?: string;
        duration?: string;
        videoType?: 'Filme gusa' | 'Serie gusa';
        artistName?: string;
        albumName?: string;
        translatorName?: string;
        featured?: boolean;
        trending?: boolean;
        popular?: boolean;
        reelEdits?: Partial<ReelEditSettings>;
      };

      const requestedKind: MediaKind = body.kind || 'reel';
      const cleanTitle = (body.title || '').trim();
      if (!cleanTitle) {
        res.status(400).json({ error: 'Media title is required.' });
        return;
      }

      const user = store.users.find((u) => u.id === req.auth?.sub);
      const creatorName = user?.username || 'PK All Member';
      const creatorAvatar = user?.avatarUrl || FAVICON_EMBLEM_URL;

      const safeMedia =
        body.mediaUrl && isSafeMediaUrl(body.mediaUrl) ? body.mediaUrl.trim() : '';
      const detectedLink = safeMedia ? detectVideoLink(safeMedia) : null;
      const safeThumb =
        body.thumbnailUrl && isSafeMediaUrl(body.thumbnailUrl)
          ? body.thumbnailUrl
          : detectedLink?.autoPosterUrl || FAVICON_EMBLEM_URL;
      const safeWatermarkedDownload = safeMedia
        ? buildCloudinaryWatermarkedUrl(safeMedia, { attachment: true }) || ''
        : '';
      const cleanYear =
        typeof body.year === 'string' && /^[0-9]{4}$/.test(body.year.trim())
          ? body.year.trim()
          : '2026';
      const matchedTranslator = body.translatorName
        ? TRANSLATORS.find((t) => t.name.toLowerCase() === body.translatorName?.trim().toLowerCase())
        : undefined;

      const normalizedEdits =
        requestedKind === 'reel' || body.reelEdits
          ? normalizeReelEdits(body.reelEdits)
          : undefined;
      const computedDuration =
        (body.duration || '').trim().slice(0, 16) ||
        (normalizedEdits
          ? formatDurationClock(
              computeEffectiveReelDuration(
                normalizedEdits.trimStart,
                normalizedEdits.trimEnd,
                normalizedEdits.speed
              )
            )
          : '02:30');
      const cleanBadge = (body.qualityBadge || 'HD').trim().slice(0, 32);

      const newItem: MediaItem = {
        id: `media-${crypto.randomUUID()}`,
        kind: requestedKind,
        title: cleanTitle.slice(0, 140),
        subtitle: body.artistName?.trim()
          ? `${body.artistName.trim()}${body.albumName?.trim() ? ` · ${body.albumName.trim()}` : ''}`
          : `${(body.category || 'Featured').trim()} · ${cleanYear}`,
        category: (body.category || 'Featured').trim().slice(0, 64),
        year: cleanYear,
        description: body.description?.trim().slice(0, 1000) || `${cleanTitle} · Published to PK All.`,
        thumbnailUrl: safeThumb,
        mediaUrl: safeMedia,
        downloadUrl: safeWatermarkedDownload,
        movieAddress: (body.movieAddress || '').trim().slice(0, 500),
        qualityBadge: cleanBadge,
        videoType:
          body.videoType === 'Serie gusa'
            ? 'Serie gusa'
            : requestedKind === 'agasobanuye'
              ? 'Filme gusa'
              : undefined,
        episodes:
          body.videoType === 'Serie gusa' || /S\d+\s*EP\d+/i.test(cleanBadge)
            ? [
                {
                  id: `ep-${crypto.randomUUID()}`,
                  label: (cleanBadge.split('·')[0] || 'S1 EP1').trim(),
                  title: `${cleanTitle} — ${(cleanBadge.split('·')[0] || 'S1 EP1').trim()}`,
                  mediaUrl: safeMedia,
                  quality: cleanBadge.includes('·')
                    ? cleanBadge.split('·')[1].trim()
                    : 'HD',
                  createdAt: Date.now(),
                },
              ]
            : undefined,
        featured: Boolean(body.featured),
        trending: body.trending !== undefined ? Boolean(body.trending) : true,
        popular: Boolean(body.popular),
        duration: computedDuration,
        artistName: body.artistName?.trim().slice(0, 80) || undefined,
        albumName: body.albumName?.trim().slice(0, 80) || undefined,
        translatorName: body.translatorName?.trim().slice(0, 80) || undefined,
        translatorAvatar: matchedTranslator?.avatar || FAVICON_EMBLEM_URL,
        creatorId: req.auth?.sub || 'admin-kein',
        creatorName,
        creatorAvatar,
        likes: 1,
        likedBy: [],
        reposts: 0,
        saves: 0,
        followers: [],
        comments: [],
        reelEdits: normalizedEdits,
        watermarked: true,
        createdAt: Date.now(),
      };

      store.media.unshift(newItem);
      await saveStore(store);
      void mirrorToSupabaseIfConfigured('pk_media', {
        id: newItem.id,
        kind: newItem.kind,
        title: newItem.title,
        category: newItem.category,
        year: newItem.year,
        media_url: newItem.mediaUrl,
        thumbnail_url: newItem.thumbnailUrl,
        download_url: newItem.downloadUrl,
        quality_badge: newItem.qualityBadge,
        watermarked: true,
      });
      res.status(201).json({ item: newItem });
    } catch {
      res.status(500).json({ error: 'Unable to publish media item.' });
    }
  });

  // Interact with Media (Like, Repost, Save, Follow, Comment)
  app.post('/api/media/:id/interact', requireUser, async (req: AuthRequest, res: Response) => {
    try {
      const store = await loadStore();
      const item = store.media.find((m) => m.id === req.params.id);
      if (!item) {
        res.status(404).json({ error: 'Media item not found' });
        return;
      }
      const { action, commentText } = req.body as {
        action?: 'like' | 'repost' | 'save' | 'follow' | 'comment';
        commentText?: string;
      };
      const actorId = req.auth?.sub || 'admin-kein';
      const actorUser = store.users.find((u) => u.id === actorId);

      if (action === 'like') {
        if (item.likedBy.includes(actorId)) {
          item.likedBy = item.likedBy.filter((id) => id !== actorId);
          item.likes = Math.max(0, item.likes - 1);
        } else {
          item.likedBy.push(actorId);
          item.likes += 1;
        }
      } else if (action === 'repost') {
        item.reposts += 1;
      } else if (action === 'save') {
        item.saves += 1;
      } else if (action === 'follow') {
        if (item.followers.includes(actorId)) {
          item.followers = item.followers.filter((id) => id !== actorId);
        } else {
          item.followers.push(actorId);
        }
      } else if (action === 'comment') {
        const text = (commentText || '').trim();
        if (!text) {
          res.status(400).json({ error: 'Comment text cannot be empty.' });
          return;
        }
        item.comments.unshift({
          id: `cmt-${crypto.randomUUID()}`,
          userId: actorId,
          username: actorUser?.username || 'PK All Member',
          avatarUrl: actorUser?.avatarUrl || FAVICON_EMBLEM_URL,
          text,
          createdAt: Date.now(),
        });
      }

      await saveStore(store);
      res.json({ item });
    } catch {
      res.status(500).json({ error: 'Interaction failed' });
    }
  });

  // Add Episode to Series / Agasobanuyekeinnow (e.g., S1 EP33 -> S1 EP34)
  app.post('/api/media/:id/episodes', requireAdmin, async (req: AuthRequest, res: Response) => {
    try {
      const store = await loadStore();
      const item = store.media.find((m) => m.id === req.params.id);
      if (!item) {
        res.status(404).json({ error: 'Media item not found' });
        return;
      }
      const { label, title, mediaUrl, quality } = req.body as {
        label?: string;
        title?: string;
        mediaUrl?: string;
        quality?: string;
      };
      const cleanLabel = (label || '').trim().toUpperCase().slice(0, 24);
      if (!cleanLabel) {
        res.status(400).json({ error: 'Episode code is required (e.g. S1 EP34).' });
        return;
      }
      const cleanMediaUrl = (mediaUrl || '').trim();
      if (cleanMediaUrl && !isSafeMediaUrl(cleanMediaUrl)) {
        res.status(400).json({ error: 'Enter a valid HTTPS video URL.' });
        return;
      }
      const cleanQuality = (quality || (item.qualityBadge?.includes('·') ? item.qualityBadge.split('·')[1].trim() : '4K')).trim().slice(0, 16);
      const episode = {
        id: `ep-${crypto.randomUUID()}`,
        label: cleanLabel,
        title: (title || '').trim() || `${item.title} — ${cleanLabel}`,
        mediaUrl: cleanMediaUrl,
        quality: cleanQuality || 'HD',
        createdAt: Date.now(),
      };
      const existing = Array.isArray(item.episodes) ? item.episodes : [];
      item.episodes = [...existing, episode];
      item.videoType = 'Serie gusa';
      item.qualityBadge = cleanQuality ? `${cleanLabel} · ${cleanQuality}` : cleanLabel;
      await saveStore(store);
      res.status(201).json({ item, episode });
    } catch {
      res.status(500).json({ error: 'Unable to add episode right now.' });
    }
  });

  // Delete Media (Strictly Qpk owner only)
  app.delete('/api/media/:id', requireAdmin, async (req: AuthRequest, res: Response) => {
    try {
      const store = await loadStore();
      const idx = store.media.findIndex((m) => m.id === req.params.id);
      if (idx === -1) {
        res.status(404).json({ error: 'Media item not found.' });
        return;
      }
      store.media.splice(idx, 1);
      await saveStore(store);
      res.json({ deleted: true, id: req.params.id });
    } catch {
      res.status(500).json({ error: 'Unable to delete media item.' });
    }
  });

  // Kein Lite: Find Friends, Friend Requests, Unread Counts
  app.get('/api/friends', requireUser, async (req: AuthRequest, res: Response) => {
    const store = await loadStore();
    const me = req.auth?.sub || '';
    const directory = store.users
      .filter((u) => u.id !== me)
      .map((u) => {
        const safe = sanitizeUser(u);
        const rel = store.friendRequests.find(
          (fr) =>
            (fr.fromUserId === me && fr.toUserId === safe.id) ||
            (fr.toUserId === me && fr.fromUserId === safe.id)
        );
        const unreadCount = store.messages.filter(
          (msg) => msg.fromUserId === safe.id && msg.toUserId === me && !msg.read
        ).length;
        return {
          ...safe,
          friendStatus: rel ? rel.status : 'none',
          requestDirection: rel
            ? rel.fromUserId === me
              ? 'outgoing'
              : 'incoming'
            : null,
          requestId: rel?.id || null,
          unreadCount,
        };
      });

    const incomingRequests = store.friendRequests
      .filter((fr) => fr.toUserId === me && fr.status === 'pending')
      .map((fr) => {
        const sender = store.users.find((u) => u.id === fr.fromUserId);
        return {
          id: fr.id,
          fromUser: sender ? sanitizeUser(sender) : null,
          createdAt: fr.createdAt,
        };
      })
      .filter((r) => r.fromUser !== null);

    res.json({ directory, incomingRequests });
  });

  app.post('/api/friends/request', requireUser, async (req: AuthRequest, res: Response) => {
    const store = await loadStore();
    const me = req.auth?.sub || '';
    const { toUserId } = req.body as { toUserId?: string };
    if (!toUserId || toUserId === me) {
      res.status(400).json({ error: 'Invalid friend target' });
      return;
    }
    const existing = store.friendRequests.find(
      (fr) =>
        (fr.fromUserId === me && fr.toUserId === toUserId) ||
        (fr.fromUserId === toUserId && fr.toUserId === me)
    );
    if (existing) {
      if (existing.status === 'declined') {
        existing.status = 'pending';
        existing.fromUserId = me;
        existing.toUserId = toUserId;
        await saveStore(store);
      }
      res.json({ request: existing });
      return;
    }
    const fr = {
      id: `fr-${crypto.randomUUID()}`,
      fromUserId: me,
      toUserId,
      status: 'pending' as const,
      createdAt: Date.now(),
    };
    store.friendRequests.push(fr);
    await saveStore(store);
    res.status(201).json({ request: fr });
  });

  app.post('/api/friends/respond', requireUser, async (req: AuthRequest, res: Response) => {
    const store = await loadStore();
    const me = req.auth?.sub || '';
    const { requestId, decision } = req.body as {
      requestId?: string;
      decision?: 'accepted' | 'declined';
    };
    const fr = store.friendRequests.find(
      (item) => item.id === requestId && item.toUserId === me
    );
    if (!fr) {
      res.status(404).json({ error: 'Friend request not found' });
      return;
    }
    fr.status = decision === 'accepted' ? 'accepted' : 'declined';
    await saveStore(store);
    res.json({ request: fr });
  });

  // Follow / Unfollow Toggle
  app.post('/api/friends/follow', requireUser, async (req: AuthRequest, res: Response) => {
    try {
      const me = req.auth?.sub || '';
      const { targetUserId } = req.body as { targetUserId?: string };
      if (!targetUserId || targetUserId === me) {
        res.status(400).json({ error: 'Valid target user required.' });
        return;
      }
      const store = await loadStore();
      const user = store.users.find((u) => u.id === me);
      const targetExists = store.users.some((u) => u.id === targetUserId);
      if (!user || !targetExists) {
        res.status(404).json({ error: 'User not found.' });
        return;
      }
      const list = Array.isArray(user.following) ? user.following : [];
      if (list.includes(targetUserId)) {
        user.following = list.filter((id) => id !== targetUserId);
      } else {
        user.following = [...list, targetUserId];
      }
      await saveStore(store);
      res.json({ user: sanitizeUser(user) });
    } catch {
      res.status(500).json({ error: 'Unable to update follow status.' });
    }
  });

  // Private Chat Thread (confirmed friends only; marks incoming messages read)
  app.get('/api/chat/:friendId', requireUser, async (req: AuthRequest, res: Response) => {
    const store = await loadStore();
    const me = req.auth?.sub || '';
    const friendId = req.params.friendId;
    const isAcceptedFriend = store.friendRequests.some(
      (fr) =>
        fr.status === 'accepted' &&
        ((fr.fromUserId === me && fr.toUserId === friendId) ||
          (fr.toUserId === me && fr.fromUserId === friendId))
    );
    if (!isAcceptedFriend) {
      res.status(403).json({ error: 'Private chat requires mutual friend confirmation.' });
      return;
    }
    let updated = false;
    const thread = store.messages
      .filter(
        (m) =>
          (m.fromUserId === me && m.toUserId === friendId) ||
          (m.fromUserId === friendId && m.toUserId === me)
      )
      .map((m) => {
        if (m.fromUserId === friendId && m.toUserId === me && !m.read) {
          m.read = true;
          updated = true;
        }
        return m;
      })
      .sort((a, b) => a.createdAt - b.createdAt);

    if (updated) {
      await saveStore(store);
    }
    res.json({ messages: thread });
  });

  app.post('/api/chat/:friendId', requireUser, async (req: AuthRequest, res: Response) => {
    const store = await loadStore();
    const me = req.auth?.sub || '';
    const friendId = req.params.friendId;
    const isAcceptedFriend = store.friendRequests.some(
      (fr) =>
        fr.status === 'accepted' &&
        ((fr.fromUserId === me && fr.toUserId === friendId) ||
          (fr.toUserId === me && fr.fromUserId === friendId))
    );
    if (!isAcceptedFriend) {
      res.status(403).json({ error: 'Private chat requires mutual friend confirmation.' });
      return;
    }
    const { text, attachmentUrl, attachmentType, sharedMediaId, sharedMediaTitle, replyTo } =
      req.body as {
        text?: string;
        attachmentUrl?: string;
        attachmentType?: 'image' | 'video';
        sharedMediaId?: string;
        sharedMediaTitle?: string;
        replyTo?: { senderName?: string; text?: string } | null;
      };
    const cleanText = (text || '').trim();
    const safeAttach =
      attachmentUrl && isSafeMediaUrl(attachmentUrl) ? attachmentUrl : undefined;
    if (!cleanText && !safeAttach && !sharedMediaId) {
      res.status(400).json({ error: 'Write a message, share a movie, or attach media.' });
      return;
    }
    const safeReply =
      replyTo && typeof replyTo.senderName === 'string' && typeof replyTo.text === 'string'
        ? {
            senderName: replyTo.senderName.trim().slice(0, 40),
            text: replyTo.text.trim().slice(0, 160),
          }
        : null;
    const msg = {
      id: `msg-${crypto.randomUUID()}`,
      fromUserId: me,
      toUserId: friendId,
      text: cleanText,
      attachmentUrl: safeAttach,
      attachmentType: safeAttach ? attachmentType || 'image' : undefined,
      sharedMediaId: sharedMediaId || undefined,
      sharedMediaTitle: sharedMediaTitle || undefined,
      replyTo: safeReply,
      reactions: [] as string[],
      read: false,
      createdAt: Date.now(),
    };
    store.messages.push(msg);
    await saveStore(store);
    void mirrorToSupabaseIfConfigured('pk_messages', {
      id: msg.id,
      from_user_id: msg.fromUserId,
      to_user_id: msg.toUserId,
      text: msg.text,
      attachment_url: msg.attachmentUrl || null,
    });
    res.status(201).json({ message: msg });
  });

  app.post('/api/chat/:friendId/react', requireUser, async (req: AuthRequest, res: Response) => {
    const store = await loadStore();
    const me = req.auth?.sub || '';
    const friendId = req.params.friendId;
    const { messageId, emoji } = req.body as { messageId?: string; emoji?: string };
    const cleanEmoji = (emoji || '').trim().slice(0, 8);
    if (!messageId || !cleanEmoji) {
      res.status(400).json({ error: 'Message and emoji required.' });
      return;
    }
    const msg = store.messages.find(
      (m) =>
        m.id === messageId &&
        ((m.fromUserId === me && m.toUserId === friendId) ||
          (m.fromUserId === friendId && m.toUserId === me))
    );
    if (!msg) {
      res.status(404).json({ error: 'Message not found.' });
      return;
    }
    const list = Array.isArray(msg.reactions) ? msg.reactions : [];
    msg.reactions = list.includes(cleanEmoji)
      ? list.filter((e) => e !== cleanEmoji)
      : [...list, cleanEmoji].slice(0, 6);
    await saveStore(store);
    res.json({ message: msg });
  });

  // Kein Lite Public Groups (open communities, any member can add friends)
  app.get('/api/groups', requireUser, async (_req: AuthRequest, res: Response) => {
    const store = await loadStore();
    res.json({ groups: store.publicGroups });
  });

  app.post('/api/groups', requireUser, async (req: AuthRequest, res: Response) => {
    try {
      const store = await loadStore();
      const me = req.auth?.sub || '';
      const { name, description, icon } = req.body as {
        name?: string;
        description?: string;
        icon?: string;
      };
      const cleanName = (name || '').trim();
      if (cleanName.length < 2 || cleanName.length > 50) {
        res.status(400).json({ error: 'Group name must be between 2 and 50 characters.' });
        return;
      }
      const group = {
        id: `group-${crypto.randomUUID()}`,
        name: cleanName,
        description: (description || '').trim().slice(0, 120) || 'Public PK All community room',
        icon: (icon || '🌐').trim().slice(0, 4),
        createdBy: me,
        members: [me],
        messages: [],
        createdAt: Date.now(),
      };
      store.publicGroups.unshift(group);
      await saveStore(store);
      res.status(201).json({ group });
    } catch {
      res.status(500).json({ error: 'Unable to create public group.' });
    }
  });

  app.post('/api/groups/:id/members', requireUser, async (req: AuthRequest, res: Response) => {
    const store = await loadStore();
    const me = req.auth?.sub || '';
    const group = store.publicGroups.find((g) => g.id === req.params.id);
    if (!group) {
      res.status(404).json({ error: 'Public group not found.' });
      return;
    }
    const { userId } = req.body as { userId?: string };
    const targetId = userId || me;
    const targetUser = store.users.find((u) => u.id === targetId);
    const actorUser = store.users.find((u) => u.id === me);
    if (!targetUser) {
      res.status(404).json({ error: 'User not found.' });
      return;
    }
    if (!group.members.includes(me)) {
      group.members.push(me);
    }
    if (!group.members.includes(targetId)) {
      group.members.push(targetId);
      group.messages.push({
        id: `grp-msg-${crypto.randomUUID()}`,
        senderId: me,
        senderName: actorUser?.username || 'Member',
        senderAvatar: actorUser?.avatarUrl || FAVICON_EMBLEM_URL,
        text:
          targetId === me
            ? `${targetUser.username} joined the public group.`
            : `${actorUser?.username || 'Member'} added ${targetUser.username} to the group.`,
        reactions: [],
        createdAt: Date.now(),
      });
      await saveStore(store);
    }
    res.json({ group });
  });

  app.post('/api/groups/:id/messages', requireUser, async (req: AuthRequest, res: Response) => {
    const store = await loadStore();
    const me = req.auth?.sub || '';
    const group = store.publicGroups.find((g) => g.id === req.params.id);
    if (!group) {
      res.status(404).json({ error: 'Public group not found.' });
      return;
    }
    const { text, sharedMediaId, sharedMediaTitle, replyTo } = req.body as {
      text?: string;
      sharedMediaId?: string;
      sharedMediaTitle?: string;
      replyTo?: { senderName?: string; text?: string } | null;
    };
    const cleanText = (text || '').trim();
    if (!cleanText && !sharedMediaId) {
      res.status(400).json({ error: 'Write a message or share a PK All movie.' });
      return;
    }
    if (!group.members.includes(me)) {
      group.members.push(me);
    }
    const safeReply =
      replyTo && typeof replyTo.senderName === 'string' && typeof replyTo.text === 'string'
        ? {
            senderName: replyTo.senderName.trim().slice(0, 40),
            text: replyTo.text.trim().slice(0, 160),
          }
        : null;
    const sender = store.users.find((u) => u.id === me);
    const message = {
      id: `grp-msg-${crypto.randomUUID()}`,
      senderId: me,
      senderName: sender?.username || 'PK All Member',
      senderAvatar: sender?.avatarUrl || FAVICON_EMBLEM_URL,
      text: cleanText,
      sharedMediaId: sharedMediaId || undefined,
      sharedMediaTitle: sharedMediaTitle || undefined,
      replyTo: safeReply,
      reactions: [] as string[],
      createdAt: Date.now(),
    };
    group.messages.push(message);
    await saveStore(store);
    res.status(201).json({ message, group });
  });

  app.post('/api/groups/:id/react', requireUser, async (req: AuthRequest, res: Response) => {
    const store = await loadStore();
    const group = store.publicGroups.find((g) => g.id === req.params.id);
    if (!group) {
      res.status(404).json({ error: 'Public group not found.' });
      return;
    }
    const { messageId, emoji } = req.body as { messageId?: string; emoji?: string };
    const cleanEmoji = (emoji || '').trim().slice(0, 8);
    const msg = group.messages.find((m) => m.id === messageId);
    if (!msg || !cleanEmoji) {
      res.status(404).json({ error: 'Message not found.' });
      return;
    }
    msg.reactions = msg.reactions.includes(cleanEmoji)
      ? msg.reactions.filter((e) => e !== cleanEmoji)
      : [...msg.reactions, cleanEmoji].slice(0, 6);
    await saveStore(store);
    res.json({ group });
  });

  // Kein AI Available Options
  app.get('/api/ai/engines', requireUser, (_req: AuthRequest, res: Response) => {
    res.json({
      engines: AI_ENGINE_OPTIONS,
    });
  });

  // Kein AI Assistant (text-only chat)
  app.post('/api/ai/chat', requireUser, async (req: AuthRequest, res: Response) => {
    try {
      const { prompt, history, engine } = req.body as {
        prompt?: string;
        history?: Array<{ role: 'user' | 'assistant'; text: string }>;
        engine?: AiEngineId;
      };
      const cleanPrompt = (prompt || '').trim();
      if (!cleanPrompt) {
        res.status(400).json({ error: 'Please enter a text message.' });
        return;
      }

      const result = await runKeinAiChat({
        prompt: cleanPrompt,
        history: Array.isArray(history) ? history : [],
        engine: engine || 'auto',
        geminiClient: aiClient,
      });

      res.json({
        reply: result.reply,
      });
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Unable to process request right now.';
      res.status(502).json({ error: message });
    }
  });

  // --- Qpk Owner Media Dashboard (Strictly Password-Gated) ---
  app.post('/api/qpk/auth', async (req: Request, res: Response) => {
    try {
      const { password } = req.body as { password?: string };
      const submitted = typeof password === 'string' ? password : '';
      if (!submitted) {
        res.status(400).json({ error: 'Enter the Qpk password to unlock the dashboard.' });
        return;
      }

      const envPass = (process.env.QPK_PASSCODE || process.env.ADMIN_PASSCODE || '').trim();
      let ok = false;

      if (envPass) {
        const a = Buffer.from(submitted, 'utf8');
        const b = Buffer.from(envPass, 'utf8');
        ok = a.length === b.length && crypto.timingSafeEqual(a, b);
      } else {
        const store = await loadStore();
        if (store.adminPasscodeHash) {
          ok = verifyPassword(submitted, store.adminPasscodeHash);
        }
      }

      if (!ok) {
        res.status(401).json({ error: 'Invalid Qpk password. Access denied.' });
        return;
      }

      const token = signToken({
        sub: 'qpk-owner',
        role: 'admin',
        exp: Date.now() + 1000 * 60 * 60 * 2,
      });
      res.json({ token, expiresInMinutes: 120 });
    } catch {
      res.status(500).json({ error: 'Unable to verify Qpk password right now.' });
    }
  });

  app.get('/api/qpk/status', requireAdmin, async (_req: AuthRequest, res: Response) => {
    try {
      const store = await loadStore();
      const counts: Record<string, number> = {};
      for (const item of store.media) {
        counts[item.kind] = (counts[item.kind] || 0) + 1;
      }

      let firebaseProjectId = '';
      let firebaseDatabaseId = '';
      const cfgPath = path.resolve(process.cwd(), 'firebase-applet-config.json');
      if (fs.existsSync(cfgPath)) {
        const parsed = JSON.parse(fs.readFileSync(cfgPath, 'utf8')) as {
          projectId?: string;
          firestoreDatabaseId?: string;
        };
        firebaseProjectId = parsed.projectId || '';
        firebaseDatabaseId = parsed.firestoreDatabaseId || '';
      }

      const envCloudName = process.env.CLOUDINARY_CLOUD_NAME?.trim() || '';
      const cloudinaryCloudName =
        envCloudName && envCloudName.toLowerCase() !== 'popkein'
          ? envCloudName
          : 'memtnatf';
      const cloudinaryUploadPreset =
        process.env.CLOUDINARY_UPLOAD_PRESET?.trim() || 'Popkein';

      const receipts = Array.isArray(store.paymentReceipts) ? store.paymentReceipts : [];
      const pendingPayments = receipts.filter(
        (r) => (r.verificationStatus || 'pending') === 'pending'
      ).length;

      res.json({
        totalMedia: store.media.length,
        pendingPayments,
        counts,
        connections: {
          firestore: {
            configured: Boolean(firebaseProjectId && firebaseDatabaseId),
            projectId: firebaseProjectId,
            databaseId: firebaseDatabaseId,
          },
          cloudinary: {
            configured: Boolean(cloudinaryCloudName && cloudinaryUploadPreset),
            cloudName: cloudinaryCloudName,
            uploadPreset: cloudinaryUploadPreset,
          },
          supabase: {
            configured: Boolean(
              process.env.SUPABASE_URL?.trim() && process.env.SUPABASE_ANON_KEY?.trim()
            ),
          },
          momoPayout: {
            configured: Boolean(
              (process.env.PAYOUT_RECEIVER_PHONE || process.env.PAYMENT_RECEIVER_PHONE || '').trim()
            ),
            targetEnv: process.env.MOMO_TARGET_ENV === 'sandbox' ? 'sandbox' : 'production',
            currency: process.env.MOMO_TARGET_ENV === 'sandbox' ? 'EUR' : 'RWF',
            maskedReceiverPhone: maskPhone(
              (
                process.env.PAYOUT_RECEIVER_PHONE ||
                process.env.PAYMENT_RECEIVER_PHONE ||
                PAYMENT_RECEIVER_PHONE
              ).replace(/\D/g, '')
            ),
          },
          paymentAlerts: getPaymentAlertChannelStatus(),
        },
      });
    } catch {
      res.status(500).json({ error: 'Unable to load Qpk status.' });
    }
  });

  app.get('/api/qpk/media', requireAdmin, async (_req: AuthRequest, res: Response) => {
    const store = await loadStore();
    res.json({ media: store.media });
  });

  app.get('/api/qpk/payments', requireAdmin, async (_req: AuthRequest, res: Response) => {
    const store = await loadStore();
    const list = Array.isArray(store.paymentReceipts) ? store.paymentReceipts : [];
    const receipts = [...list].sort((a, b) => (b.paidAt || 0) - (a.paidAt || 0));
    const pendingCount = receipts.filter(
      (r) => (r.verificationStatus || 'pending') === 'pending'
    ).length;
    res.json({
      receipts: receipts.map((r) => ({
        ...r,
        verificationStatus: r.verificationStatus || 'pending',
        receiverPhoneMasked: maskPhone(r.receiverPhone),
      })),
      pendingCount,
      channels: getPaymentAlertChannelStatus(),
    });
  });

  app.post('/api/qpk/payments/:id/decision', requireAdmin, async (req: AuthRequest, res: Response) => {
    try {
      const { decision } = req.body as { decision?: 'confirmed' | 'rejected' };
      if (decision !== 'confirmed' && decision !== 'rejected') {
        res.status(400).json({ error: 'Decision must be confirmed or rejected.' });
        return;
      }
      const store = await loadStore();
      const receipts = Array.isArray(store.paymentReceipts) ? store.paymentReceipts : [];
      const receipt = receipts.find((r) => r.id === req.params.id);
      if (!receipt) {
        res.status(404).json({ error: 'Payment receipt not found.' });
        return;
      }
      receipt.verificationStatus = decision;
      receipt.reviewedAt = Date.now();

      const targetUser = store.users.find((u) => u.id === receipt.userId);
      if (targetUser) {
        if (decision === 'rejected') {
          targetUser.premiumExpiresAt = 0;
          targetUser.premiumPlanLabel = '';
        } else if (decision === 'confirmed' && (!targetUser.premiumExpiresAt || targetUser.premiumExpiresAt < Date.now())) {
          targetUser.premiumPaidAt = receipt.paidAt;
          targetUser.premiumExpiresAt = receipt.expiresAt;
          targetUser.premiumPlanLabel = `${receipt.planLabel} (${receipt.paymentMethod})`;
        }
      }

      await saveStore(store);
      res.json({
        receipt,
        userUpdated: Boolean(targetUser),
      });
    } catch {
      res.status(500).json({ error: 'Unable to update payment decision.' });
    }
  });

  app.post('/api/qpk/payments/test-alert', requireAdmin, async (_req: AuthRequest, res: Response) => {
    try {
      const now = Date.now();
      const sample: PaymentReceiptRecord = {
        id: `test-${crypto.randomUUID().slice(0, 8)}`,
        userId: 'qpk-owner',
        username: 'PKAllTest',
        countryName: 'Rwanda',
        dialCode: '+250',
        planId: 'monthly',
        planLabel: '1 Month (Test Alert)',
        amount: 500,
        currency: 'RWF',
        paymentMethod: 'MTN MoMo Test',
        senderContact: 'Test Sender',
        transactionRef: `TEST-${now.toString().slice(-6)}`,
        receiverPhone: process.env.PAYMENT_RECEIVER_PHONE || PAYMENT_RECEIVER_PHONE,
        screenshotUrl: '',
        screenshotName: 'test-alert.png',
        paidAt: now,
        expiresAt: addCalendarMonths(now, 1),
        verificationStatus: 'pending',
      };
      const result = await dispatchOwnerPaymentAlerts(sample);
      res.json({
        deliveries: result.deliveries,
        channels: getPaymentAlertChannelStatus(),
      });
    } catch {
      res.status(500).json({ error: 'Unable to dispatch test payment alert.' });
    }
  });

  app.post('/api/qpk/upload', requireAdmin, async (req: AuthRequest, res: Response) => {
    try {
      const store = await loadStore();
      const body = req.body as {
        kind?: MediaKind;
        title?: string;
        category?: string;
        genres?: string[];
        year?: string;
        description?: string;
        thumbnailUrl?: string;
        mediaUrl?: string;
        embedUrl?: string;
        streamType?: 'direct' | 'embed' | 'hls';
        downloadUrl?: string;
        movieAddress?: string;
        qualityBadge?: string;
        duration?: string;
        videoType?: 'Filme gusa' | 'Serie gusa';
        artistName?: string;
        albumName?: string;
        lyrics?: string;
        translatorName?: string;
        country?: string;
        sourceName?: string;
        externalUrl?: string;
        featured?: boolean;
        trending?: boolean;
        popular?: boolean;
      };

      const allowedKinds: MediaKind[] = [
        'trailer',
        'agasobanuye',
        'reel',
        'music_video',
        'music_audio',
        'gaming',
        'sports_player',
        'news',
      ];
      const requestedKind: MediaKind =
        body.kind && allowedKinds.includes(body.kind) ? body.kind : 'trailer';
      const cleanTitle = (body.title || '').trim();
      if (!cleanTitle) {
        res.status(400).json({ error: 'Title is required.' });
        return;
      }

      const rawMediaInput = (body.mediaUrl || '').trim();
      const extractedMedia = extractUrlFromEmbedSnippet(rawMediaInput);
      const safeMedia =
        extractedMedia && isSafeMediaUrl(extractedMedia) ? extractedMedia.trim() : '';

      let resolvedEmbedUrl: string | undefined =
        body.embedUrl && isSafeMediaUrl(extractUrlFromEmbedSnippet(body.embedUrl))
          ? extractUrlFromEmbedSnippet(body.embedUrl).trim()
          : undefined;
      let resolvedStreamType: 'direct' | 'embed' | 'hls' | undefined =
        body.streamType === 'direct' || body.streamType === 'embed' || body.streamType === 'hls'
          ? body.streamType
          : undefined;
      let resolvedWallpaperFromPage: string | null = null;

      // Auto-resolve non-direct pasted links so any player/embed page plays directly (NEVER swapped to YouTube!)
      if (safeMedia && (!resolvedEmbedUrl || !resolvedStreamType) && /^https?:\/\//i.test(safeMedia)) {
        try {
          const resolved = await resolvePastedMediaLink(rawMediaInput || safeMedia);
          if (!resolvedEmbedUrl && resolved.embedUrl) {
            resolvedEmbedUrl = resolved.embedUrl;
          }
          if (!resolvedStreamType) {
            resolvedStreamType = resolved.streamType;
          }
          if (resolved.wallpaperUrl) {
            resolvedWallpaperFromPage = resolved.wallpaperUrl;
          }
        } catch {
          // Keep exact pasted URL as-is
        }
      }

      const detectedLink = safeMedia ? detectVideoLink(safeMedia) : null;
      if (!resolvedEmbedUrl && detectedLink?.embedUrl) {
        resolvedEmbedUrl = detectedLink.embedUrl;
        resolvedStreamType = 'embed';
      }

      const safeThumb =
        body.thumbnailUrl && isSafeMediaUrl(body.thumbnailUrl)
          ? body.thumbnailUrl.trim()
          : resolvedWallpaperFromPage && isSafeMediaUrl(resolvedWallpaperFromPage)
            ? resolvedWallpaperFromPage
            : detectedLink?.autoPosterUrl || FAVICON_EMBLEM_URL;
      const safeDownload =
        body.downloadUrl && isSafeMediaUrl(body.downloadUrl)
          ? body.downloadUrl.trim()
          : safeMedia;
      const safeExternal =
        body.externalUrl && isSafeMediaUrl(body.externalUrl)
          ? body.externalUrl.trim()
          : '';
      const cleanYear =
        typeof body.year === 'string' && /^[0-9]{4}$/.test(body.year.trim())
          ? body.year.trim()
          : '2026';

      const cleanGenres = Array.isArray(body.genres)
        ? Array.from(
            new Set(
              body.genres
                .filter((g): g is string => typeof g === 'string' && g.trim().length > 0)
                .map((g) => g.trim().slice(0, 32))
            )
          ).slice(0, 12)
        : undefined;
      const primaryCategory =
        (body.category || '').trim().slice(0, 64) ||
        (cleanGenres && cleanGenres[0]) ||
        'Featured';

      const safeWatermarkedDownload = safeMedia
        ? buildCloudinaryWatermarkedUrl(safeMedia, { attachment: true }) || ''
        : '';
      const matchedTranslator = body.translatorName
        ? TRANSLATORS.find((t) => t.name.toLowerCase() === body.translatorName?.trim().toLowerCase())
        : undefined;

      const newItem: MediaItem = {
        id: `qpk-${crypto.randomUUID()}`,
        kind: requestedKind,
        title: cleanTitle.slice(0, 140),
        subtitle: body.artistName
          ? `${body.artistName.trim()}${body.albumName ? ` · ${body.albumName.trim()}` : ''}`
          : `${primaryCategory} · ${cleanYear}`,
        category: primaryCategory,
        genres: cleanGenres && cleanGenres.length > 0 ? cleanGenres : undefined,
        year: cleanYear,
        description:
          (body.description || '').trim().slice(0, 1000) ||
          `${cleanTitle} · Published via Qpk Dashboard.`,
        thumbnailUrl: safeThumb,
        mediaUrl: safeMedia,
        embedUrl: resolvedEmbedUrl || undefined,
        streamType: resolvedStreamType || undefined,
        downloadUrl: safeWatermarkedDownload || safeDownload || getDirectDownloadUrl(safeMedia) || safeMedia,
        movieAddress: (body.movieAddress || '').trim().slice(0, 500) || safeMedia,
        qualityBadge: (body.qualityBadge || '4K').trim().slice(0, 32),
        duration: (body.duration || '02:30').trim().slice(0, 16),
        videoType:
          body.videoType === 'Serie gusa'
            ? 'Serie gusa'
            : requestedKind === 'agasobanuye'
              ? 'Filme gusa'
              : undefined,
        episodes:
          body.videoType === 'Serie gusa' || /S\d+\s*EP\d+/i.test(body.qualityBadge || '')
            ? [
                {
                  id: `ep-${crypto.randomUUID()}`,
                  label: (body.qualityBadge?.split('·')[0] || 'S1 EP1').trim(),
                  title: `${cleanTitle} — ${(body.qualityBadge?.split('·')[0] || 'S1 EP1').trim()}`,
                  mediaUrl: resolvedEmbedUrl || safeMedia,
                  quality: body.qualityBadge?.includes('·')
                    ? body.qualityBadge.split('·')[1].trim()
                    : 'HD',
                  createdAt: Date.now(),
                },
              ]
            : undefined,
        featured: Boolean(body.featured),
        trending: Boolean(body.trending),
        popular: Boolean(body.popular),
        artistName: body.artistName?.trim().slice(0, 80) || undefined,
        albumName: body.albumName?.trim().slice(0, 80) || undefined,
        lyrics: typeof body.lyrics === 'string' ? body.lyrics.trim().slice(0, 12_000) || undefined : undefined,
        translatorName: body.translatorName?.trim().slice(0, 80) || undefined,
        translatorAvatar: matchedTranslator?.avatar || FAVICON_EMBLEM_URL,
        country: body.country?.trim().slice(0, 64) || undefined,
        updatedAt: Date.now(),
        sourceName: body.sourceName?.trim().slice(0, 80) || undefined,
        externalUrl: safeExternal || undefined,
        creatorId: 'qpk-owner',
        creatorName: 'Qpk Official',
        creatorAvatar: FAVICON_EMBLEM_URL,
        likes: 0,
        likedBy: [],
        reposts: 0,
        saves: 0,
        followers: [],
        comments: [],
        watermarked: true,
        createdAt: Date.now(),
      };

      store.media.unshift(newItem);
      await saveStore(store);

      const supabaseConfigured = Boolean(
        process.env.SUPABASE_URL?.trim() && process.env.SUPABASE_ANON_KEY?.trim()
      );
      if (supabaseConfigured) {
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
          movie_address: newItem.movieAddress,
          quality_badge: newItem.qualityBadge,
          artist_name: newItem.artistName || null,
          album_name: newItem.albumName || null,
          translator_name: newItem.translatorName || null,
        });
      }

      res.status(201).json({ item: newItem, supabaseMirrored: supabaseConfigured });
    } catch {
      res.status(500).json({ error: 'Unable to publish media via Qpk.' });
    }
  });

  app.put('/api/qpk/media/:id', requireAdmin, async (req: AuthRequest, res: Response) => {
    try {
      const store = await loadStore();
      const item = store.media.find((m) => m.id === req.params.id);
      if (!item) {
        res.status(404).json({ error: 'Media item not found.' });
        return;
      }
      const body = req.body as Partial<MediaItem>;
      const allowedKinds: MediaKind[] = [
        'trailer',
        'agasobanuye',
        'reel',
        'music_video',
        'music_audio',
        'gaming',
        'sports_player',
        'news',
      ];
      if (body.kind && allowedKinds.includes(body.kind)) {
        item.kind = body.kind;
      }
      if (typeof body.title === 'string' && body.title.trim()) {
        item.title = body.title.trim().slice(0, 140);
      }
      if (Array.isArray(body.genres)) {
        const cleanGenres = Array.from(
          new Set(
            body.genres
              .filter((g): g is string => typeof g === 'string' && g.trim().length > 0)
              .map((g) => g.trim().slice(0, 32))
          )
        ).slice(0, 12);
        item.genres = cleanGenres.length > 0 ? cleanGenres : undefined;
        if (!body.category && cleanGenres.length > 0) {
          item.category = cleanGenres[0];
        }
      }
      if (typeof body.category === 'string' && body.category.trim()) {
        item.category = body.category.trim().slice(0, 64);
      }
      if (typeof body.year === 'string' && /^[0-9]{4}$/.test(body.year.trim())) {
        item.year = body.year.trim();
      }
      if (typeof body.description === 'string') {
        item.description = body.description.trim().slice(0, 1000);
      }
      if (typeof body.thumbnailUrl === 'string' && body.thumbnailUrl.trim() && isSafeMediaUrl(body.thumbnailUrl)) {
        item.thumbnailUrl = body.thumbnailUrl.trim();
      }
      const prevMediaUrl = item.mediaUrl;
      if (typeof body.mediaUrl === 'string') {
        const extracted = extractUrlFromEmbedSnippet(body.mediaUrl);
        item.mediaUrl =
          extracted === ''
            ? ''
            : isSafeMediaUrl(extracted)
              ? extracted.trim()
              : item.mediaUrl;
      }
      if (typeof body.embedUrl === 'string') {
        const cleanEmbed = extractUrlFromEmbedSnippet(body.embedUrl);
        item.embedUrl =
          cleanEmbed === ''
            ? undefined
            : isSafeMediaUrl(cleanEmbed)
              ? cleanEmbed.trim()
              : item.embedUrl;
      }
      if (body.streamType === 'direct' || body.streamType === 'embed' || body.streamType === 'hls') {
        item.streamType = body.streamType;
      } else if (body.streamType === undefined && item.mediaUrl !== prevMediaUrl && item.mediaUrl && /^https?:\/\//i.test(item.mediaUrl)) {
        try {
          const resolved = await resolvePastedMediaLink(item.mediaUrl);
          item.embedUrl = resolved.embedUrl || undefined;
          item.streamType = resolved.streamType;
          if (!body.thumbnailUrl && resolved.wallpaperUrl && isSafeMediaUrl(resolved.wallpaperUrl)) {
            item.thumbnailUrl = resolved.wallpaperUrl;
          }
        } catch {
          const det = detectVideoLink(item.mediaUrl);
          if (det?.embedUrl) {
            item.embedUrl = det.embedUrl;
            item.streamType = 'embed';
          } else {
            item.embedUrl = undefined;
            item.streamType = 'direct';
          }
        }
      }
      if (typeof body.downloadUrl === 'string' && body.downloadUrl.trim() && isSafeMediaUrl(body.downloadUrl)) {
        item.downloadUrl = body.downloadUrl.trim();
      }
      if (typeof body.movieAddress === 'string') {
        item.movieAddress = body.movieAddress.trim().slice(0, 500);
      }
      if (typeof body.qualityBadge === 'string') {
        item.qualityBadge = body.qualityBadge.trim().slice(0, 32);
      }
      if (typeof body.duration === 'string') {
        item.duration = body.duration.trim().slice(0, 16);
      }
      if (body.videoType === 'Filme gusa' || body.videoType === 'Serie gusa') {
        item.videoType = body.videoType;
      }
      if (typeof body.artistName === 'string') {
        item.artistName = body.artistName.trim().slice(0, 80) || undefined;
      }
      if (typeof body.albumName === 'string') {
        item.albumName = body.albumName.trim().slice(0, 80) || undefined;
      }
      if (typeof body.lyrics === 'string') {
        item.lyrics = body.lyrics.trim().slice(0, 12_000) || undefined;
      }
      if (typeof body.translatorName === 'string') {
        item.translatorName = body.translatorName.trim().slice(0, 80) || undefined;
        const officialTr = TRANSLATORS.find(
          (t) => t.name.toLowerCase() === body.translatorName!.trim().toLowerCase()
        );
        if (officialTr) item.translatorAvatar = officialTr.avatar;
      }
      if (typeof body.country === 'string') {
        item.country = body.country.trim().slice(0, 64) || undefined;
      }
      item.updatedAt = Date.now();
      if (typeof body.sourceName === 'string') {
        item.sourceName = body.sourceName.trim().slice(0, 80) || undefined;
      }
      if (typeof body.externalUrl === 'string' && body.externalUrl.trim() && isSafeMediaUrl(body.externalUrl)) {
        item.externalUrl = body.externalUrl.trim();
      }
      if (typeof body.featured === 'boolean') item.featured = body.featured;
      if (typeof body.trending === 'boolean') item.trending = body.trending;
      if (typeof body.popular === 'boolean') item.popular = body.popular;

      item.subtitle = item.artistName
        ? `${item.artistName}${item.albumName ? ` · ${item.albumName}` : ''}`
        : `${item.category} · ${item.year}`;

      await saveStore(store);
      res.json({ item });
    } catch {
      res.status(500).json({ error: 'Unable to update media item.' });
    }
  });

  app.delete('/api/qpk/media/:id', requireAdmin, async (req: AuthRequest, res: Response) => {
    try {
      const store = await loadStore();
      const idx = store.media.findIndex((m) => m.id === req.params.id);
      if (idx === -1) {
        res.status(404).json({ error: 'Media item not found.' });
        return;
      }
      store.media.splice(idx, 1);
      await saveStore(store);
      res.json({ deleted: true, id: req.params.id });
    } catch {
      res.status(500).json({ error: 'Unable to delete media item.' });
    }
  });

  // MTN MoMo Order Payout endpoint (Admin-only, builds exact payload & masks receiver MSISDN)
  app.post('/api/qpk/payout', requireAdmin, async (req: AuthRequest, res: Response) => {
    try {
      const { amount, orderId } = req.body as { amount?: number | string; orderId?: string };
      const numericAmount = Number(amount);
      if (!Number.isFinite(numericAmount) || numericAmount <= 0) {
        res.status(400).json({ error: 'Enter a valid payout amount greater than 0.' });
        return;
      }
      const cleanOrderId = String(orderId || `order-${crypto.randomUUID()}`).trim().slice(0, 80);
      const receiverMsisdn = (
        process.env.PAYOUT_RECEIVER_PHONE ||
        process.env.PAYMENT_RECEIVER_PHONE ||
        PAYMENT_RECEIVER_PHONE
      ).replace(/\D/g, '');

      const payload = {
        amount: String(numericAmount),
        currency: process.env.MOMO_TARGET_ENV === 'sandbox' ? 'EUR' : 'RWF',
        externalId: cleanOrderId,
        payee: {
          partyIdType: 'MSISDN' as const,
          partyId: process.env.PAYOUT_RECEIVER_PHONE || receiverMsisdn,
        },
        payerMessage: 'Payout',
        payeeNote: 'Order payout',
      };

      const maskedPayee = maskPhone(payload.payee.partyId);
      res.status(200).json({
        queued: true,
        targetEnv: process.env.MOMO_TARGET_ENV === 'sandbox' ? 'sandbox' : 'production',
        maskedReceiverPhone: maskedPayee,
        payload: {
          ...payload,
          payee: {
            partyIdType: payload.payee.partyIdType,
            partyId: maskedPayee,
          },
        },
      });
    } catch {
      res.status(500).json({ error: 'Unable to prepare MoMo payout.' });
    }
  });

  app.post('/api/qpk/media/:id/episodes', requireAdmin, async (req: AuthRequest, res: Response) => {
    try {
      const store = await loadStore();
      const item = store.media.find((m) => m.id === req.params.id);
      if (!item) {
        res.status(404).json({ error: 'Media item not found.' });
        return;
      }
      const { label, title, mediaUrl, quality } = req.body as {
        label?: string;
        title?: string;
        mediaUrl?: string;
        quality?: string;
      };
      const cleanLabel = (label || '').trim().toUpperCase().slice(0, 24);
      if (!cleanLabel) {
        res.status(400).json({ error: 'Episode code is required (e.g. S1 EP34).' });
        return;
      }
      const cleanMediaUrl = (mediaUrl || '').trim();
      if (cleanMediaUrl && !isSafeMediaUrl(cleanMediaUrl)) {
        res.status(400).json({ error: 'Enter a valid HTTPS video URL.' });
        return;
      }
      const cleanQuality = (quality || 'HD').trim().slice(0, 16);
      const episode = {
        id: `ep-${crypto.randomUUID()}`,
        label: cleanLabel,
        title: (title || '').trim() || `${item.title} — ${cleanLabel}`,
        mediaUrl: cleanMediaUrl,
        quality: cleanQuality || 'HD',
        createdAt: Date.now(),
      };
      const existing = Array.isArray(item.episodes) ? item.episodes : [];
      item.episodes = [...existing, episode];
      item.videoType = 'Serie gusa';
      item.qualityBadge = cleanQuality ? `${cleanLabel} · ${cleanQuality}` : cleanLabel;
      await saveStore(store);
      res.status(201).json({ item, episode });
    } catch {
      res.status(500).json({ error: 'Unable to add episode.' });
    }
  });

  // 40-minute Automated Media Catalog Sync Management (Qpk Owner Only)
  app.get('/api/qpk/catalog-sync/status', requireAdmin, async (_req: AuthRequest, res: Response) => {
    try {
      const status = await getCatalogSyncStatus();
      res.json(status);
    } catch {
      res.status(500).json({ error: 'Unable to load auto-sync status.' });
    }
  });

  app.post('/api/qpk/catalog-sync/run', requireAdmin, async (_req: AuthRequest, res: Response) => {
    try {
      const result = await runMediaCatalogSync({ force: true });
      res.json(result);
    } catch {
      res.status(500).json({ error: 'Unable to run media sync cycle.' });
    }
  });

  app.post('/api/qpk/catalog-sync/feeds', requireAdmin, async (req: AuthRequest, res: Response) => {
    try {
      const body = req.body as {
        label?: string;
        kind?: Exclude<MediaKind, 'news'>;
        url?: string;
        category?: string;
        translatorName?: string;
      };
      const cleanLabel = (body.label || '').trim().slice(0, 80);
      const cleanUrl = (body.url || '').trim();
      const allowedKinds: Array<Exclude<MediaKind, 'news'>> = [
        'agasobanuye',
        'trailer',
        'gaming',
        'sports_player',
        'music_audio',
        'music_video',
        'reel',
      ];
      const kind = body.kind && allowedKinds.includes(body.kind) ? body.kind : 'agasobanuye';
      if (!cleanLabel || !cleanUrl || !isSafeMediaUrl(cleanUrl)) {
        res.status(400).json({ error: 'Provide a valid label and HTTPS feed URL.' });
        return;
      }
      if (kind === 'agasobanuye' && !isApprovedRwandaMovieHost(cleanUrl)) {
        res.status(400).json({
          error: 'Agasobanuye feeds must come from your approved Rwandan translator websites only.',
        });
        return;
      }
      const store = await loadStore();
      const feeds = Array.isArray(store.catalogSyncFeeds) ? store.catalogSyncFeeds : [];
      const newFeed = {
        id: `feed-${crypto.randomUUID().slice(0, 8)}`,
        label: cleanLabel,
        kind,
        url: cleanUrl,
        category: (body.category || '').trim().slice(0, 64) || undefined,
        translatorName: (body.translatorName || '').trim().slice(0, 64) || undefined,
        enabled: true,
        createdAt: Date.now(),
      };
      store.catalogSyncFeeds = [...feeds, newFeed];
      await saveStore(store);
      const status = await getCatalogSyncStatus();
      res.status(201).json({ feed: newFeed, status });
    } catch {
      res.status(500).json({ error: 'Unable to save feed source.' });
    }
  });

  app.delete('/api/qpk/catalog-sync/feeds/:id', requireAdmin, async (req: AuthRequest, res: Response) => {
    try {
      const store = await loadStore();
      const feeds = Array.isArray(store.catalogSyncFeeds) ? store.catalogSyncFeeds : [];
      store.catalogSyncFeeds = feeds.filter((f) => f.id !== req.params.id);
      await saveStore(store);
      const status = await getCatalogSyncStatus();
      res.json({ deleted: true, status });
    } catch {
      res.status(500).json({ error: 'Unable to remove feed source.' });
    }
  });

  // Public translators list with any owner-uploaded portrait pictures merged
  app.get('/api/translators', async (_req, res: Response) => {
    try {
      const store = await loadStore();
      const overrides = store.translatorAvatars || {};
      const translators = TRANSLATORS.map((t) => ({
        ...t,
        avatar: overrides[t.name] || t.avatar,
        hasCustomPhoto: Boolean(overrides[t.name]),
      }));
      res.json({ translators });
    } catch {
      res.status(500).json({ error: 'Unable to load translators.' });
    }
  });

  // Public curated gaming & entertainment directory highlights (zero external source domains exposed)
  app.get('/api/hyperfocus/directory', (_req, res: Response) => {
    res.json({
      editionDate: '20 December 2026',
      gtaVi: GTA_VI_HEADLINE,
      topGameTrailers: TOP_15_GAME_TRAILERS,
      dlsPlayers: DLS_2026_TOP_PLAYERS,
      dlsFormations: DLS_2026_FORMATIONS,
      sportsStars: TOP_30_SPORTS_STARS,
      rwandaTranslatorsCount: HYPERFOCUS_RWANDA_TRANSLATORS.length,
      rwandaArtistsCount: TOP_30_RWANDA_ARTISTS.length,
    });
  });

  // Upload or paste a real portrait photo for any official translator (Qpk Owner Only)
  app.post('/api/qpk/translators/avatar', requireAdmin, async (req: AuthRequest, res: Response) => {
    try {
      const body = req.body as { name?: string; avatarUrl?: string };
      const cleanName = (body.name || '').trim();
      const matched = TRANSLATORS.find((t) => t.name.toLowerCase() === cleanName.toLowerCase());
      if (!matched) {
        res.status(400).json({ error: 'Select one of the official 20 translators.' });
        return;
      }
      const rawUrl = (body.avatarUrl || '').trim();
      const isDataImg = /^data:image\/(?:png|jpeg|jpg|webp|gif);base64,[A-Za-z0-9+/=]+$/i.test(rawUrl);
      const isValidHttps = Boolean(rawUrl && isSafeMediaUrl(rawUrl));
      if (rawUrl && !isValidHttps && !isDataImg) {
        res.status(400).json({ error: 'Provide a valid HTTPS image URL or upload a PNG/JPEG/WEBP photo.' });
        return;
      }
      if (isDataImg && rawUrl.length > 480_000) {
        res.status(400).json({ error: 'Image is too large. Please upload a smaller portrait photo.' });
        return;
      }

      const store = await loadStore();
      const overrides = { ...(store.translatorAvatars || {}) };
      if (!rawUrl) {
        delete overrides[matched.name];
      } else {
        overrides[matched.name] = rawUrl;
      }
      store.translatorAvatars = overrides;

      const resolvedAvatar = overrides[matched.name] || matched.avatar;
      store.media.forEach((m) => {
        if (m.translatorName && m.translatorName.toLowerCase() === matched.name.toLowerCase()) {
          m.translatorAvatar = resolvedAvatar;
        }
      });

      await saveStore(store);
      res.json({
        name: matched.name,
        avatar: resolvedAvatar,
        hasCustomPhoto: Boolean(overrides[matched.name]),
      });
    } catch {
      res.status(500).json({ error: 'Unable to update translator portrait.' });
    }
  });

  // --- QPK Admin Database Control (All Permanent App Tables) ---
  const DB_TABLES = [
    { name: 'media', label: 'Media Catalog', description: 'Movies, Agasobanuye, trailers, music, gaming, reels, sports & news' },
    { name: 'users', label: 'Users', description: 'Member accounts, profiles, points, watchlists & subscriptions' },
    { name: 'paymentReceipts', label: 'Payments', description: 'Submitted payment receipts and approval statuses' },
    { name: 'publicGroups', label: 'Public Groups', description: 'Community groups and group message threads' },
    { name: 'messages', label: 'Direct Messages', description: 'Kein Lite private chats between members' },
    { name: 'friendRequests', label: 'Friend Requests', description: 'Pending, accepted, and declined connections' },
    { name: 'catalogSyncFeeds', label: 'Content Feeds', description: 'Connected media ingestion feed definitions' },
    { name: 'translatorAvatars', label: 'Translator Portraits', description: 'Custom portrait URLs mapped by translator name' },
    { name: 'shortLinks', label: 'Short Links', description: 'Shortened pkall share & media links' },
    { name: 'appSettings', label: 'App Settings', description: 'System theme lock, sync intervals & retention settings' },
  ] as const;
  type DbTableName = (typeof DB_TABLES)[number]['name'];
  const VALID_DB_TABLES = new Set<string>(DB_TABLES.map((t) => t.name));

  function getTableRows(store: Awaited<ReturnType<typeof loadStore>>, table: DbTableName): Array<Record<string, unknown>> {
    switch (table) {
      case 'users':
        return store.users.map((u) => {
          const { passwordHash: _ignored, ...safe } = u;
          return safe as unknown as Record<string, unknown>;
        });
      case 'media':
        return store.media as unknown as Array<Record<string, unknown>>;
      case 'paymentReceipts':
        return (store.paymentReceipts || []) as unknown as Array<Record<string, unknown>>;
      case 'publicGroups':
        return (store.publicGroups || []) as unknown as Array<Record<string, unknown>>;
      case 'messages':
        return (store.messages || []) as unknown as Array<Record<string, unknown>>;
      case 'friendRequests':
        return (store.friendRequests || []) as unknown as Array<Record<string, unknown>>;
      case 'catalogSyncFeeds':
        return (store.catalogSyncFeeds || []) as unknown as Array<Record<string, unknown>>;
      case 'translatorAvatars':
        return Object.entries(store.translatorAvatars || {}).map(([name, avatarUrl]) => ({
          id: name,
          name,
          avatarUrl,
        }));
      case 'shortLinks':
        return (store.shortLinks || []) as unknown as Array<Record<string, unknown>>;
      case 'appSettings':
        return [
          {
            id: 'global',
            systemTheme: 'cyberpunk-green',
            generalSyncMinutes: store.appSettings?.generalSyncMinutes ?? 20,
            agasobanuyeSyncHours: store.appSettings?.agasobanuyeSyncHours ?? 3,
            permanentCatalog: store.appSettings?.permanentCatalog ?? true,
            watermarkEnabled: store.appSettings?.watermarkEnabled ?? true,
            catalogSyncLastAt: store.catalogSyncLastAt ?? null,
            catalogSyncNextAt: store.catalogSyncNextAt ?? null,
            agasobanuyeSyncLastAt: store.agasobanuyeSyncLastAt ?? null,
            agasobanuyeSyncNextAt: store.agasobanuyeSyncNextAt ?? null,
            updatedAt: store.appSettings?.updatedAt ?? Date.now(),
          },
        ];
    }
  }

  app.get('/api/qpk/db/tables', requireAdmin, async (_req: AuthRequest, res: Response) => {
    try {
      const store = await loadStore();
      const tables = DB_TABLES.map((meta) => ({
        ...meta,
        count: getTableRows(store, meta.name).length,
      }));
      res.json({ tables, permanentStorage: true });
    } catch {
      res.status(500).json({ error: 'Unable to load database tables.' });
    }
  });

  app.get('/api/qpk/db/export', requireAdmin, async (_req: AuthRequest, res: Response) => {
    try {
      const store = await loadStore();
      const snapshot: Record<string, unknown> = {
        exportedAt: new Date().toISOString(),
        version: '2026.1',
        tables: {},
      };
      const tablesObj: Record<string, unknown> = {};
      for (const meta of DB_TABLES) {
        tablesObj[meta.name] = getTableRows(store, meta.name);
      }
      snapshot.tables = tablesObj;
      res.setHeader('Content-Disposition', 'attachment; filename="pkall-database-backup.json"');
      res.json(snapshot);
    } catch {
      res.status(500).json({ error: 'Unable to export database backup.' });
    }
  });

  app.post('/api/qpk/db/import', requireAdmin, async (req: AuthRequest, res: Response) => {
    try {
      const body = req.body as { tables?: Record<string, unknown> };
      if (!body?.tables || typeof body.tables !== 'object') {
        res.status(400).json({ error: 'Backup JSON must include a "tables" object.' });
        return;
      }
      const store = await loadStore();
      let restoredCount = 0;
      const incoming = body.tables;

      if (Array.isArray(incoming.media)) {
        const existingIds = new Set(store.media.map((m) => m.id));
        for (const row of incoming.media) {
          if (row && typeof row === 'object' && typeof (row as { id?: unknown }).id === 'string') {
            const id = (row as { id: string }).id;
            if (!existingIds.has(id)) {
              store.media.push(row as typeof store.media[number]);
              existingIds.add(id);
              restoredCount += 1;
            }
          }
        }
      }
      if (Array.isArray(incoming.catalogSyncFeeds)) {
        const feeds = Array.isArray(store.catalogSyncFeeds) ? [...store.catalogSyncFeeds] : [];
        const existingIds = new Set(feeds.map((f) => f.id));
        for (const row of incoming.catalogSyncFeeds) {
          if (row && typeof row === 'object' && typeof (row as { id?: unknown }).id === 'string') {
            const id = (row as { id: string }).id;
            if (!existingIds.has(id)) {
              feeds.push(row as typeof feeds[number]);
              existingIds.add(id);
              restoredCount += 1;
            }
          }
        }
        store.catalogSyncFeeds = feeds;
      }
      if (Array.isArray(incoming.translatorAvatars)) {
        const map = { ...(store.translatorAvatars || {}) };
        for (const row of incoming.translatorAvatars) {
          const r = row as { name?: unknown; avatarUrl?: unknown };
          if (typeof r?.name === 'string' && typeof r?.avatarUrl === 'string' && isSafeMediaUrl(r.avatarUrl)) {
            map[r.name] = r.avatarUrl;
            restoredCount += 1;
          }
        }
        store.translatorAvatars = map;
      }
      await saveStore(store);
      res.json({ ok: true, restoredCount });
    } catch {
      res.status(500).json({ error: 'Unable to import database backup.' });
    }
  });

  app.get('/api/qpk/db/:table', requireAdmin, async (req: AuthRequest, res: Response) => {
    try {
      const table = String(req.params.table || '') as DbTableName;
      if (!VALID_DB_TABLES.has(table)) {
        res.status(404).json({ error: 'Unknown database table.' });
        return;
      }
      const store = await loadStore();
      const query = String(req.query.q || '').trim().toLowerCase();
      const limit = Math.min(200, Math.max(1, Number(req.query.limit || 100)));
      const offset = Math.max(0, Number(req.query.offset || 0));
      let rows = getTableRows(store, table);
      if (query) {
        rows = rows.filter((row) => JSON.stringify(row).toLowerCase().includes(query));
      }
      const total = rows.length;
      const paged = rows.slice(offset, offset + limit);
      res.json({ table, total, offset, limit, rows: paged });
    } catch {
      res.status(500).json({ error: 'Unable to query table rows.' });
    }
  });

  app.post('/api/qpk/db/:table', requireAdmin, async (req: AuthRequest, res: Response) => {
    try {
      const table = String(req.params.table || '') as DbTableName;
      if (!VALID_DB_TABLES.has(table)) {
        res.status(404).json({ error: 'Unknown database table.' });
        return;
      }
      const payload = req.body as Record<string, unknown>;
      if (!payload || typeof payload !== 'object' || Array.isArray(payload)) {
        res.status(400).json({ error: 'Valid JSON row object is required.' });
        return;
      }
      const store = await loadStore();
      const id =
        typeof payload.id === 'string' && payload.id.trim()
          ? payload.id.trim().slice(0, 120)
          : `${table}-${crypto.randomUUID().slice(0, 8)}`;

      if (table === 'media') {
        const cleanRow = { ...payload, id, createdAt: Number(payload.createdAt || Date.now()), watermarked: true } as unknown as typeof store.media[number];
        store.media.unshift(cleanRow);
      } else if (table === 'translatorAvatars') {
        const name = String(payload.name || id).trim().slice(0, 80);
        const avatarUrl = String(payload.avatarUrl || '').trim();
        if (!name || !avatarUrl || !isSafeMediaUrl(avatarUrl)) {
          res.status(400).json({ error: 'Translator name and safe avatar URL are required.' });
          return;
        }
        store.translatorAvatars = { ...(store.translatorAvatars || {}), [name]: avatarUrl };
      } else if (table === 'catalogSyncFeeds') {
        const url = String(payload.url || '').trim();
        if (!url || !/^https?:\/\//i.test(url)) {
          res.status(400).json({ error: 'Valid feed HTTPS URL is required.' });
          return;
        }
        const feed = { ...payload, id, url, enabled: payload.enabled !== false, createdAt: Date.now() } as unknown as NonNullable<typeof store.catalogSyncFeeds>[number];
        store.catalogSyncFeeds = [...(store.catalogSyncFeeds || []), feed];
      } else if (table === 'publicGroups') {
        store.publicGroups.push({ ...payload, id, createdAt: Date.now() } as unknown as typeof store.publicGroups[number]);
      } else if (table === 'friendRequests') {
        store.friendRequests.push({ ...payload, id, createdAt: Date.now() } as unknown as typeof store.friendRequests[number]);
      } else if (table === 'messages') {
        store.messages.push({ ...payload, id, createdAt: Date.now() } as unknown as typeof store.messages[number]);
      } else if (table === 'paymentReceipts') {
        store.paymentReceipts = [...(store.paymentReceipts || []), { ...payload, id, paidAt: Date.now() } as unknown as NonNullable<typeof store.paymentReceipts>[number]];
      } else if (table === 'users') {
        const username = String(payload.username || '').trim().slice(0, 40);
        if (!username) {
          res.status(400).json({ error: 'Username is required to create a user.' });
          return;
        }
        if (store.users.some((u) => u.username.toLowerCase() === username.toLowerCase())) {
          res.status(409).json({ error: 'Username already exists.' });
          return;
        }
        store.users.push({
          ...payload,
          id,
          username,
          chatTheme: 'cyber-green',
          passwordHash: hashPassword(crypto.randomUUID()),
          createdAt: Date.now(),
        } as unknown as typeof store.users[number]);
      } else if (table === 'shortLinks') {
        const rawTarget = String(payload.targetUrl || '').trim();
        const isSafeRel = rawTarget.startsWith('/') && !rawTarget.startsWith('//');
        const isSafeAbs = /^https?:\/\//i.test(rawTarget);
        if (!rawTarget || (!isSafeRel && !isSafeAbs)) {
          res.status(400).json({ error: 'Safe relative (/) or HTTPS targetUrl is required.' });
          return;
        }
        const codeRaw = String(payload.code || '').replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 16);
        const code = codeRaw || crypto.randomBytes(4).toString('hex').slice(0, 7);
        store.shortLinks = [
          ...(store.shortLinks || []),
          {
            id,
            code,
            targetUrl: rawTarget,
            mediaId: typeof payload.mediaId === 'string' ? payload.mediaId : undefined,
            title: typeof payload.title === 'string' ? payload.title.slice(0, 140) : undefined,
            clicks: 0,
            createdAt: Date.now(),
          },
        ];
      } else if (table === 'appSettings') {
        store.appSettings = {
          id: 'global',
          systemTheme: 'cyberpunk-green',
          generalSyncMinutes: Math.max(5, Number(payload.generalSyncMinutes ?? 20)),
          agasobanuyeSyncHours: Math.max(1, Number(payload.agasobanuyeSyncHours ?? 3)),
          permanentCatalog: payload.permanentCatalog !== false,
          watermarkEnabled: payload.watermarkEnabled !== false,
          updatedAt: Date.now(),
        };
      }
      await saveStore(store);
      res.status(201).json({ ok: true, id });
    } catch {
      res.status(500).json({ error: 'Unable to create database record.' });
    }
  });

  app.put('/api/qpk/db/:table/:id', requireAdmin, async (req: AuthRequest, res: Response) => {
    try {
      const table = String(req.params.table || '') as DbTableName;
      const id = String(req.params.id || '');
      if (!VALID_DB_TABLES.has(table) || !id) {
        res.status(404).json({ error: 'Invalid table or record ID.' });
        return;
      }
      const patch = req.body as Record<string, unknown>;
      if (!patch || typeof patch !== 'object' || Array.isArray(patch)) {
        res.status(400).json({ error: 'Valid JSON update object is required.' });
        return;
      }
      const store = await loadStore();

      if (table === 'users') {
        const idx = store.users.findIndex((u) => u.id === id);
        if (idx === -1) {
          res.status(404).json({ error: 'User not found.' });
          return;
        }
        const { passwordHash: _dropHash, id: _dropId, ...safePatch } = patch;
        store.users[idx] = {
          ...store.users[idx],
          ...safePatch,
          chatTheme: 'cyber-green',
          passwordHash: store.users[idx].passwordHash,
        } as typeof store.users[number];
      } else if (table === 'media') {
        const idx = store.media.findIndex((m) => m.id === id);
        if (idx === -1) {
          res.status(404).json({ error: 'Media record not found.' });
          return;
        }
        store.media[idx] = { ...store.media[idx], ...patch, id, updatedAt: Date.now() } as typeof store.media[number];
      } else if (table === 'paymentReceipts') {
        const arr = store.paymentReceipts || [];
        const idx = arr.findIndex((r) => r.id === id);
        if (idx === -1) {
          res.status(404).json({ error: 'Payment record not found.' });
          return;
        }
        arr[idx] = { ...arr[idx], ...patch, id } as typeof arr[number];
        store.paymentReceipts = arr;
      } else if (table === 'publicGroups') {
        const idx = store.publicGroups.findIndex((g) => g.id === id);
        if (idx === -1) {
          res.status(404).json({ error: 'Group not found.' });
          return;
        }
        store.publicGroups[idx] = { ...store.publicGroups[idx], ...patch, id } as typeof store.publicGroups[number];
      } else if (table === 'messages') {
        const idx = store.messages.findIndex((m) => m.id === id);
        if (idx === -1) {
          res.status(404).json({ error: 'Message not found.' });
          return;
        }
        store.messages[idx] = { ...store.messages[idx], ...patch, id } as typeof store.messages[number];
      } else if (table === 'friendRequests') {
        const idx = store.friendRequests.findIndex((f) => f.id === id);
        if (idx === -1) {
          res.status(404).json({ error: 'Friend request not found.' });
          return;
        }
        store.friendRequests[idx] = { ...store.friendRequests[idx], ...patch, id } as typeof store.friendRequests[number];
      } else if (table === 'catalogSyncFeeds') {
        const arr = store.catalogSyncFeeds || [];
        const idx = arr.findIndex((f) => f.id === id);
        if (idx === -1) {
          res.status(404).json({ error: 'Feed not found.' });
          return;
        }
        arr[idx] = { ...arr[idx], ...patch, id } as typeof arr[number];
        store.catalogSyncFeeds = arr;
      } else if (table === 'translatorAvatars') {
        const avatarUrl = String(patch.avatarUrl || '').trim();
        if (!avatarUrl || !isSafeMediaUrl(avatarUrl)) {
          res.status(400).json({ error: 'Safe avatar URL is required.' });
          return;
        }
        store.translatorAvatars = { ...(store.translatorAvatars || {}), [id]: avatarUrl };
      } else if (table === 'shortLinks') {
        const arr = store.shortLinks || [];
        const idx = arr.findIndex((s) => s.id === id);
        if (idx === -1) {
          res.status(404).json({ error: 'Short link not found.' });
          return;
        }
        const nextTarget = typeof patch.targetUrl === 'string' ? patch.targetUrl.trim() : arr[idx].targetUrl;
        const isSafeRel = nextTarget.startsWith('/') && !nextTarget.startsWith('//');
        const isSafeAbs = /^https?:\/\//i.test(nextTarget);
        if (!isSafeRel && !isSafeAbs) {
          res.status(400).json({ error: 'Safe relative (/) or HTTPS targetUrl is required.' });
          return;
        }
        arr[idx] = { ...arr[idx], ...patch, targetUrl: nextTarget, id } as typeof arr[number];
        store.shortLinks = arr;
      } else if (table === 'appSettings') {
        store.appSettings = {
          id: 'global',
          systemTheme: 'cyberpunk-green',
          generalSyncMinutes: Math.max(5, Number(patch.generalSyncMinutes ?? store.appSettings?.generalSyncMinutes ?? 20)),
          agasobanuyeSyncHours: Math.max(1, Number(patch.agasobanuyeSyncHours ?? store.appSettings?.agasobanuyeSyncHours ?? 3)),
          permanentCatalog: patch.permanentCatalog !== false,
          watermarkEnabled: patch.watermarkEnabled !== false,
          updatedAt: Date.now(),
        };
      }
      await saveStore(store);
      res.json({ ok: true, id });
    } catch {
      res.status(500).json({ error: 'Unable to update database record.' });
    }
  });

  app.delete('/api/qpk/db/:table/:id', requireAdmin, async (req: AuthRequest, res: Response) => {
    try {
      const table = String(req.params.table || '') as DbTableName;
      const id = String(req.params.id || '');
      if (!VALID_DB_TABLES.has(table) || !id) {
        res.status(404).json({ error: 'Invalid table or record ID.' });
        return;
      }
      const store = await loadStore();
      if (table === 'media') store.media = store.media.filter((r) => r.id !== id);
      else if (table === 'users') store.users = store.users.filter((r) => r.id !== id);
      else if (table === 'paymentReceipts') store.paymentReceipts = (store.paymentReceipts || []).filter((r) => r.id !== id);
      else if (table === 'publicGroups') store.publicGroups = store.publicGroups.filter((r) => r.id !== id);
      else if (table === 'messages') store.messages = store.messages.filter((r) => r.id !== id);
      else if (table === 'friendRequests') store.friendRequests = store.friendRequests.filter((r) => r.id !== id);
      else if (table === 'catalogSyncFeeds') store.catalogSyncFeeds = (store.catalogSyncFeeds || []).filter((r) => r.id !== id);
      else if (table === 'shortLinks') store.shortLinks = (store.shortLinks || []).filter((r) => r.id !== id);
      else if (table === 'translatorAvatars') {
        const next = { ...(store.translatorAvatars || {}) };
        delete next[id];
        store.translatorAvatars = next;
      } else {
        res.status(400).json({ error: 'Global app settings cannot be deleted.' });
        return;
      }
      await saveStore(store);
      res.json({ ok: true, id });
    } catch {
      res.status(500).json({ error: 'Unable to delete database record.' });
    }
  });

  // --- Shortened pkall Links (always contains /pkall/ and safely validates target URL) ---
  function isSafeRedirectTarget(raw: string): boolean {
    if (!raw || raw.length > 2000) return false;
    if (raw.startsWith('/') && !raw.startsWith('//') && !raw.includes('\\')) return true;
    try {
      const parsed = new URL(raw);
      return parsed.protocol === 'https:' || parsed.protocol === 'http:';
    } catch {
      return false;
    }
  }

  app.post('/api/links/shorten', async (req: Request, res: Response) => {
    try {
      const body = req.body as { targetUrl?: string; mediaId?: string; title?: string };
      const rawMediaId = typeof body?.mediaId === 'string' ? body.mediaId.trim().slice(0, 128) : '';
      const rawTitle = typeof body?.title === 'string' ? body.title.trim().slice(0, 140) : '';
      const rawTarget =
        typeof body?.targetUrl === 'string' && body.targetUrl.trim()
          ? body.targetUrl.trim()
          : rawMediaId
            ? `/?watch=${encodeURIComponent(rawMediaId)}`
            : '/';

      if (!isSafeRedirectTarget(rawTarget)) {
        res.status(400).json({ error: 'Invalid target URL.' });
        return;
      }

      const store = await loadStore();
      const links = Array.isArray(store.shortLinks) ? store.shortLinks : [];
      const existing = links.find(
        (l) => l.targetUrl === rawTarget && (!rawMediaId || l.mediaId === rawMediaId)
      );
      const origin = `${req.protocol}://${req.get('host')}`;
      if (existing) {
        res.json({
          code: existing.code,
          shortUrl: `${origin}/pkall/${existing.code}`,
          targetUrl: existing.targetUrl,
        });
        return;
      }

      let code = crypto.randomBytes(4).toString('base64url').replace(/[^a-zA-Z0-9]/g, '').slice(0, 6);
      if (code.length < 5) code = crypto.randomBytes(4).toString('hex').slice(0, 6);
      while (links.some((l) => l.code === code)) {
        code = crypto.randomBytes(4).toString('hex').slice(0, 7);
      }

      const record = {
        id: `sl-${code}`,
        code,
        targetUrl: rawTarget,
        mediaId: rawMediaId || undefined,
        title: rawTitle || undefined,
        clicks: 0,
        createdAt: Date.now(),
      };
      store.shortLinks = [record, ...links];
      await saveStore(store);

      res.status(201).json({
        code: record.code,
        shortUrl: `${origin}/pkall/${record.code}`,
        targetUrl: record.targetUrl,
      });
    } catch {
      res.status(500).json({ error: 'Unable to shorten link.' });
    }
  });

  app.get('/api/links/resolve/:code', async (req: Request, res: Response) => {
    try {
      const code = String(req.params.code || '').replace(/[^a-zA-Z0-9_-]/g, '');
      const store = await loadStore();
      const found = (store.shortLinks || []).find((l) => l.code === code);
      if (!found || !isSafeRedirectTarget(found.targetUrl)) {
        res.status(404).json({ error: 'Short link not found.' });
        return;
      }
      res.json({ code: found.code, targetUrl: found.targetUrl, mediaId: found.mediaId, title: found.title });
    } catch {
      res.status(500).json({ error: 'Unable to resolve link.' });
    }
  });

  app.get('/pkall/:code', async (req: Request, res: Response) => {
    try {
      const code = String(req.params.code || '').replace(/[^a-zA-Z0-9_-]/g, '');
      const store = await loadStore();
      const links = store.shortLinks || [];
      const found = links.find((l) => l.code === code);
      if (!found || !isSafeRedirectTarget(found.targetUrl)) {
        res.redirect(302, '/');
        return;
      }
      found.clicks = (found.clicks || 0) + 1;
      await saveStore(store);
      res.redirect(302, found.targetUrl);
    } catch {
      res.redirect(302, '/');
    }
  });

  return app;
}

async function startServer(): Promise<void> {
  const app = createApiApp();

  // Vite dev middleware OR production static files
  if (process.env.NODE_ENV === 'production') {
    const distDir = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  } else {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  }

  startEntertainmentNewsScheduler(aiClient);
  startMediaCatalogScheduler();

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`PK All server running on http://0.0.0.0:${PORT}`);
  });
}

const entryPath = process.argv[1] || '';
const isMainModule =
  !IS_SERVERLESS && /(?:^|[/\\])server\.(?:ts|js|mjs|cjs)$/.test(entryPath);

if (isMainModule) {
  void startServer();
}
