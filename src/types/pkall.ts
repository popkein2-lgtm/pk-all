import type { ReelEditSettings } from '../utils/reelEditor.ts';

export type PageId =
  | 'home'
  | 'video'
  | 'music'
  | 'chat'
  | 'ai'
  | 'agasobanuye'
  | 'sports'
  | 'gaming'
  | 'market';

export type LanguageCode = 'rw' | 'fr' | 'en';

export type ChatThemeId = 'cyber-green';

export interface CountryOption {
  code: string;
  name: string;
  dialCode: string;
  flag: string;
  isRwanda: boolean;
}

export interface UserProfile {
  id: string;
  username: string;
  displayName?: string;
  bio?: string;
  email?: string;
  countryCode: string;
  countryName: string;
  dialCode: string;
  flag: string;
  isRwanda: boolean;
  avatarUrl: string;
  chatTheme: ChatThemeId;
  note?: string;
  points: number;
  watchlist: string[];
  claimedMissions: string[];
  following?: string[];
  premiumExpiresAt: number | null;
  premiumPlanLabel: string | null;
  premiumPaidAt?: number | null;
  premiumScreenshotUrl?: string | null;
  premiumScreenshotName?: string | null;
  premiumTransactionRef?: string | null;
  premiumReceiverPhone?: string | null;
  isAdmin?: boolean;
  authProvider?: 'local' | 'google';
  createdAt: number;
}

export interface PaymentAlertDelivery {
  channel: 'in_app_inbox' | 'telegram' | 'discord' | 'whatsapp_cloud' | 'webhook';
  status: 'sent' | 'failed';
  error?: string;
  sentAt: number;
}

export interface PaymentReceiptRecord {
  id: string;
  userId: string;
  username: string;
  countryName: string;
  dialCode: string;
  planId: string;
  planLabel: string;
  amount: number;
  currency: string;
  paymentMethod: string;
  senderContact: string;
  transactionRef: string;
  receiverPhone: string;
  screenshotUrl: string;
  screenshotPublicUrl?: string;
  screenshotName: string;
  paidAt: number;
  expiresAt: number;
  verificationStatus?: 'pending' | 'confirmed' | 'rejected';
  reviewedAt?: number;
  alertDeliveries?: PaymentAlertDelivery[];
}

export interface CommentItem {
  id: string;
  userId: string;
  username: string;
  avatarUrl: string;
  text: string;
  createdAt: number;
}

export type MediaKind =
  | 'trailer'
  | 'agasobanuye'
  | 'reel'
  | 'music_video'
  | 'music_audio'
  | 'gaming'
  | 'sports_player'
  | 'news';

export interface EpisodeItem {
  id: string;
  label: string;
  title?: string;
  mediaUrl?: string;
  quality?: string;
  createdAt: number;
}

export interface MediaItem {
  id: string;
  kind: MediaKind;
  title: string;
  subtitle?: string;
  category: string;
  genres?: string[];
  year: string;
  description: string;
  thumbnailUrl: string;
  mediaUrl: string;
  embedUrl?: string;
  streamType?: 'direct' | 'embed' | 'hls';
  downloadUrl: string;
  movieAddress?: string;
  qualityBadge?: string;
  videoType?: 'Filme gusa' | 'Serie gusa';
  episodes?: EpisodeItem[];
  featured?: boolean;
  trending?: boolean;
  popular?: boolean;
  duration?: string;
  artistName?: string;
  albumName?: string;
  lyrics?: string;
  translatorName?: string;
  translatorAvatar?: string;
  country?: string;
  updatedAt?: number;
  creatorId: string;
  creatorName: string;
  creatorAvatar: string;
  likes: number;
  likedBy: string[];
  reposts: number;
  saves: number;
  followers: string[];
  comments: CommentItem[];
  reelEdits?: ReelEditSettings;
  watermarked?: boolean;
  sourceName?: string;
  externalUrl?: string;
  deskId?: string;
  createdAt: number;
}

export interface NewsDeskInfo {
  id: string;
  name: string;
  category: string;
  description: string;
}

export interface CatalogSyncFeedConfig {
  id: string;
  label: string;
  kind: Exclude<MediaKind, 'news'>;
  url: string;
  translatorName?: string;
  category?: string;
  enabled: boolean;
  createdAt: number;
}

export interface CatalogSyncStatus {
  intervalMinutes: number;
  intervalMs: number;
  agasobanuyeIntervalHours?: number;
  agasobanuyeLastSyncAt?: number | null;
  agasobanuyeNextSyncAt?: number | null;
  permanentStorage?: boolean;
  burstCount?: number;
  burstLimit?: number;
  cooldownDays?: number;
  lastSyncAt: number | null;
  nextSyncAt: number | null;
  lastAddedCount: number;
  totalAutoItems: number;
  isRunning: boolean;
  feeds: CatalogSyncFeedConfig[];
}

export interface FriendRequest {
  id: string;
  fromUserId: string;
  toUserId: string;
  status: 'pending' | 'accepted' | 'declined';
  createdAt: number;
}

export interface MessageReplyRef {
  senderName: string;
  text: string;
}

export interface ChatMessage {
  id: string;
  fromUserId: string;
  toUserId: string;
  text: string;
  attachmentUrl?: string;
  attachmentType?: 'image' | 'video';
  sharedMediaId?: string;
  sharedMediaTitle?: string;
  replyTo?: MessageReplyRef | null;
  reactions?: string[];
  read: boolean;
  createdAt: number;
}

export interface PublicGroupMessage {
  id: string;
  senderId: string;
  senderName: string;
  senderAvatar: string;
  text: string;
  sharedMediaId?: string;
  sharedMediaTitle?: string;
  replyTo?: MessageReplyRef | null;
  reactions: string[];
  createdAt: number;
}

export interface PublicGroup {
  id: string;
  name: string;
  description: string;
  icon: string;
  createdBy: string;
  members: string[];
  messages: PublicGroupMessage[];
  createdAt: number;
}

export interface PublicRuntimeConfig {
  cloudinaryCloudName: string;
  cloudinaryUploadPreset: string;
  supabaseConfigured: boolean;
  whatsappChannelUrl: string;
  socialLinks: {
    whatsapp: string;
    instagram: string;
    facebook: string;
    youtube: string;
    x: string;
    threads: string;
    snapchat: string;
    tiktok: string;
    telegram: string;
    email: string;
  };
}

export interface PremiumPlanOption {
  id: string;
  label: string;
  months: number;
  priceRwf: number;
  priceUsd: number;
}
