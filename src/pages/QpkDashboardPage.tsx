import { useEffect, useState } from 'react';
import {
  ArrowLeft,
  ArrowsClockwise,
  BellRinging,
  Check,
  CheckCircle,
  CloudArrowUp,
  Database,
  Eye,
  EyeSlash,
  FilmReel,
  FilmStrip,
  GameController,
  Image,
  Lock,
  LockOpen,
  MagnifyingGlass,
  MusicNotes,
  Newspaper,
  PencilSimple,
  Play,
  Plus,
  Receipt,
  ShieldWarning,
  Trash,
  Trophy,
  VideoCamera,
  X,
  XCircle,
} from '@phosphor-icons/react';
import { PkBrandLogo } from '../components/PkAiLogo.tsx';
import { QpkDatabaseTab } from '../components/QpkDatabaseTab.tsx';
import { HERO_TRAILER_IMG, TRANSLATORS } from '../data/seedData.ts';
import { signInWithGooglePopup, syncUserAccountRecord } from '../lib/firebase.ts';
import {
  addEpisodeToFirestore,
  deleteUploadFromFirestore,
  fetchMyFirestoreUploads,
  fetchPublicFirestoreUploads,
  isFirebaseSignedIn,
  saveUploadToFirestore,
  updateUploadInFirestore,
} from '../lib/firestoreUploads.ts';
import type {
  CatalogSyncStatus,
  MediaItem,
  MediaKind,
  PaymentReceiptRecord,
  PublicRuntimeConfig,
} from '../types/pkall.ts';
import { formatExactTimestamp, maskPhone } from '../utils/billing.ts';
import { stampWatermarkOnFile } from '../utils/watermark.ts';
import {
  MEDIA_COUNTRIES,
  MEDIA_GENRES,
  detectVideoLink,
  extractUrlFromEmbedSnippet,
  generateVideoWallpaperDataUrl,
} from '../utils/videoLinks.ts';
import { isUploadedMedia } from '../utils/watchBot.ts';
import { PK_TRANSPARENT_WATERMARK_SVG } from '../components/PkAiLogo.tsx';
import { WatermarkPlayer } from '../components/WatermarkPlayer.tsx';

interface QpkDashboardPageProps {
  runtimeConfig: PublicRuntimeConfig | null;
  onBack: () => void;
  onMediaChanged: () => void;
}

interface PaymentAlertChannelStatus {
  telegram: boolean;
  discord: boolean;
  whatsappCloud: boolean;
  webhook: boolean;
  inAppInbox: boolean;
  configuredCount: number;
}

interface QpkPaymentReceipt extends PaymentReceiptRecord {
  receiverPhoneMasked?: string;
}

interface QpkStatus {
  totalMedia: number;
  pendingPayments?: number;
  counts: Record<string, number>;
  connections: {
    firestore: { configured: boolean; projectId: string; databaseId: string };
    cloudinary: { configured: boolean; cloudName: string; uploadPreset: string };
    supabase: { configured: boolean };
    momoPayout?: {
      configured: boolean;
      targetEnv: string;
      currency: string;
      maskedReceiverPhone: string;
    };
    paymentAlerts?: PaymentAlertChannelStatus;
  };
}

const QPK_KINDS: Array<{
  kind: MediaKind;
  label: string;
  defaultCategory: string;
  defaultBadge: string;
  Icon: typeof FilmStrip;
}> = [
  { kind: 'trailer', label: 'Movie Trailer', defaultCategory: 'Action', defaultBadge: '4K', Icon: FilmStrip },
  { kind: 'agasobanuye', label: 'Agasobanuyekeinnow', defaultCategory: 'Trending Movies', defaultBadge: 'S1 EP1 · 4K', Icon: VideoCamera },
  { kind: 'reel', label: 'Short Reel', defaultCategory: 'Reels', defaultBadge: 'HD', Icon: FilmReel },
  { kind: 'music_video', label: 'Music Video', defaultCategory: 'Afrobeats', defaultBadge: '1080P', Icon: MusicNotes },
  { kind: 'music_audio', label: 'Music Audio', defaultCategory: 'Afrobeats', defaultBadge: 'HI-RES', Icon: MusicNotes },
  { kind: 'gaming', label: 'Gaming Video', defaultCategory: 'GTA V', defaultBadge: '8K', Icon: GameController },
  { kind: 'sports_player', label: 'Sports Highlight', defaultCategory: 'Football', defaultBadge: 'LIVE HD', Icon: Trophy },
  { kind: 'news', label: 'Entertainment News', defaultCategory: 'Live Entertainment', defaultBadge: 'NEWS', Icon: Newspaper },
];

async function qpkFetch<T>(
  path: string,
  token: string,
  options: RequestInit = {}
): Promise<T> {
  const headers = new Headers(options.headers || {});
  if (!headers.has('Content-Type') && options.body && !(options.body instanceof FormData)) {
    headers.set('Content-Type', 'application/json');
  }
  headers.set('Authorization', `Bearer ${token}`);
  const res = await fetch(path, { ...options, headers });
  const contentType = res.headers.get('content-type') || '';
  const isJson = contentType.includes('application/json');
  const data = isJson ? await res.json().catch(() => ({})) : {};
  if (!res.ok) {
    if (!isJson && contentType.includes('text/html')) {
      throw new Error('Qpk API backend is unreachable. Please ensure Netlify Functions are deployed.');
    }
    throw new Error((data as { error?: string }).error || `Request failed (${res.status})`);
  }
  if (!isJson) {
    throw new Error('Qpk API returned an invalid response. Please check your Netlify deployment.');
  }
  return data as T;
}

export function QpkDashboardPage({
  runtimeConfig,
  onBack,
  onMediaChanged,
}: QpkDashboardPageProps) {
  // Password gate state (dashboard UI is NEVER rendered while qpkToken is null)
  const [qpkToken, setQpkToken] = useState<string | null>(null);
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [authLoading, setAuthLoading] = useState(false);
  const [authError, setAuthError] = useState('');

  // Dashboard state
  const [activeTab, setActiveTab] = useState<'upload' | 'library' | 'payments' | 'connections' | 'database'>('upload');
  const [status, setStatus] = useState<QpkStatus | null>(null);
  const [mediaList, setMediaList] = useState<MediaItem[]>([]);
  const [loadingData, setLoadingData] = useState(false);
  const [firebaseConnected, setFirebaseConnected] = useState(isFirebaseSignedIn());
  const [connectingGoogle, setConnectingGoogle] = useState(false);

  // Upload form state
  const [kind, setKind] = useState<MediaKind>('agasobanuye');
  const [title, setTitle] = useState('');
  const [category, setCategory] = useState('Trending Movies');
  const [uploadGenres, setUploadGenres] = useState<string[]>([]);
  const [uploadCountry, setUploadCountry] = useState('Rwanda');
  const [uploadCustomCountry, setUploadCustomCountry] = useState('');
  const [year, setYear] = useState('2026');
  const [qualityBadge, setQualityBadge] = useState('S1 EP1 · 4K');
  const [duration, setDuration] = useState('02:30');
  const [description, setDescription] = useState('');
  const [thumbnailUrl, setThumbnailUrl] = useState('');
  const [mediaUrl, setMediaUrl] = useState('');
  const [resolvedUploadEmbed, setResolvedUploadEmbed] = useState('');
  const [resolvedUploadStreamType, setResolvedUploadStreamType] = useState<'direct' | 'embed' | 'hls' | ''>('');
  const [resolvingUploadLink, setResolvingUploadLink] = useState(false);
  const [resolverUploadNote, setResolverUploadNote] = useState('');
  const [downloadUrl, setDownloadUrl] = useState('');
  const [movieAddress, setMovieAddress] = useState('');
  const [videoType, setVideoType] = useState<'Filme gusa' | 'Serie gusa'>('Serie gusa');
  const [translatorName, setTranslatorName] = useState('Rocky Kimomo');
  const [artistName, setArtistName] = useState('');
  const [albumName, setAlbumName] = useState('');
  const [lyricsText, setLyricsText] = useState('');
  const [sourceName, setSourceName] = useState('');
  const [externalUrl, setExternalUrl] = useState('');
  const [featured, setFeatured] = useState(false);
  const [trending, setTrending] = useState(false);
  const [popular, setPopular] = useState(false);

  const [uploadingAsset, setUploadingAsset] = useState<'video' | 'image' | null>(null);
  const [showLivePreview, setShowLivePreview] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [uploadMsg, setUploadMsg] = useState('');
  const [uploadErr, setUploadErr] = useState('');

  // Library management state
  const [libFilter, setLibFilter] = useState<'all' | 'uploaded' | MediaKind>('all');
  const [libSearch, setLibSearch] = useState('');
  const [watchItem, setWatchItem] = useState<MediaItem | null>(null);
  const [editingItem, setEditingItem] = useState<MediaItem | null>(null);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editKind, setEditKind] = useState<MediaKind>('agasobanuye');
  const [editTitle, setEditTitle] = useState('');
  const [editCategory, setEditCategory] = useState('');
  const [editGenres, setEditGenres] = useState<string[]>([]);
  const [editCountry, setEditCountry] = useState('Rwanda');
  const [editCustomCountry, setEditCustomCountry] = useState('');
  const [editYear, setEditYear] = useState('2026');
  const [editDuration, setEditDuration] = useState('02:30');
  const [editBadge, setEditBadge] = useState('');
  const [editVideoType, setEditVideoType] = useState<'Filme gusa' | 'Serie gusa'>('Filme gusa');
  const [editTranslatorName, setEditTranslatorName] = useState('Rocky Kimomo');
  const [editMediaUrl, setEditMediaUrl] = useState('');
  const [editEmbedUrl, setEditEmbedUrl] = useState('');
  const [editStreamType, setEditStreamType] = useState<'direct' | 'embed' | 'hls' | ''>('');
  const [editDownloadUrl, setEditDownloadUrl] = useState('');
  const [editThumbnailUrl, setEditThumbnailUrl] = useState('');
  const [editArtistName, setEditArtistName] = useState('');
  const [editAlbumName, setEditAlbumName] = useState('');
  const [editLyrics, setEditLyrics] = useState('');
  const [editDescription, setEditDescription] = useState('');
  const [editFeatured, setEditFeatured] = useState(false);
  const [editTrending, setEditTrending] = useState(false);
  const [editPopular, setEditPopular] = useState(false);
  const [resolvingEditLink, setResolvingEditLink] = useState(false);
  const [resolverEditNote, setResolverEditNote] = useState('');
  const [uploadingEditPic, setUploadingEditPic] = useState(false);
  const [savingEdit, setSavingEdit] = useState(false);

  const [epTargetId, setEpTargetId] = useState<string | null>(null);
  const [epLabel, setEpLabel] = useState('');
  const [epTitle, setEpTitle] = useState('');
  const [epQuality, setEpQuality] = useState('4K');
  const [epUrl, setEpUrl] = useState('');
  const [savingEp, setSavingEp] = useState(false);

  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [libError, setLibError] = useState('');
  const [autoWallpaperUrl, setAutoWallpaperUrl] = useState('');
  const [generatingWallpaper, setGeneratingWallpaper] = useState(false);
  const [payoutAmount, setPayoutAmount] = useState('500');
  const [payoutStatus, setPayoutStatus] = useState('');
  const [payoutBusy, setPayoutBusy] = useState(false);

  // Instant Payment Verification Inbox state
  const [payments, setPayments] = useState<QpkPaymentReceipt[]>([]);
  const [pendingPaymentsCount, setPendingPaymentsCount] = useState(0);
  const [alertChannels, setAlertChannels] = useState<PaymentAlertChannelStatus | null>(null);
  const [paymentFilter, setPaymentFilter] = useState<'all' | 'pending' | 'confirmed' | 'rejected'>('all');
  const [paymentsLoading, setPaymentsLoading] = useState(false);
  const [paymentsError, setPaymentsError] = useState('');
  const [decisionBusyId, setDecisionBusyId] = useState<string | null>(null);
  const [testAlertBusy, setTestAlertBusy] = useState(false);
  const [testAlertResult, setTestAlertResult] = useState('');
  const [zoomScreenshot, setZoomScreenshot] = useState<{ url: string; title: string } | null>(null);

  // 40-Minute Automated Media Sync state
  const [syncStatus, setSyncStatus] = useState<CatalogSyncStatus | null>(null);
  const [syncBusy, setSyncBusy] = useState(false);
  const [syncMsg, setSyncMsg] = useState('');
  const [newFeedLabel, setNewFeedLabel] = useState('');
  const [newFeedKind, setNewFeedKind] = useState<Exclude<MediaKind, 'news'>>('agasobanuye');
  const [newFeedUrl, setNewFeedUrl] = useState('');
  const [newFeedTranslator, setNewFeedTranslator] = useState('Rocky Kimomo');
  const [savingFeed, setSavingFeed] = useState(false);

  // Official 20 Translator Portraits state
  const [translatorList, setTranslatorList] = useState<
    Array<{ id: string; name: string; specialty: string; avatar: string; hasCustomPhoto?: boolean }>
  >(TRANSLATORS.map((t) => ({ ...t, hasCustomPhoto: false })));
  const [savingTranslator, setSavingTranslator] = useState<string | null>(null);
  const [translatorMsg, setTranslatorMsg] = useState('');
  const [translatorUrlDrafts, setTranslatorUrlDrafts] = useState<Record<string, string>>({});

  const loadDashboardData = async (token: string) => {
    setLoadingData(true);
    try {
      const [statusRes, mediaRes, payRes, syncRes, translatorsRes] = await Promise.all([
        qpkFetch<QpkStatus>('/api/qpk/status', token),
        qpkFetch<{ media: MediaItem[] }>('/api/qpk/media', token),
        qpkFetch<{
          receipts: QpkPaymentReceipt[];
          pendingCount: number;
          channels: PaymentAlertChannelStatus;
        }>('/api/qpk/payments', token).catch(() => null),
        qpkFetch<CatalogSyncStatus>('/api/qpk/catalog-sync/status', token).catch(() => null),
        fetch('/api/translators')
          .then((r) => (r.ok ? r.json() : null))
          .catch(() => null) as Promise<{
          translators?: Array<{
            id: string;
            name: string;
            specialty: string;
            avatar: string;
            hasCustomPhoto?: boolean;
          }>;
        } | null>,
      ]);
      setStatus(statusRes);
      if (syncRes) {
        setSyncStatus(syncRes);
      }
      if (translatorsRes?.translators && translatorsRes.translators.length > 0) {
        setTranslatorList(translatorsRes.translators);
      }
      if (payRes) {
        setPayments(payRes.receipts);
        setPendingPaymentsCount(payRes.pendingCount);
        setAlertChannels(payRes.channels);
      } else if (typeof statusRes.pendingPayments === 'number') {
        setPendingPaymentsCount(statusRes.pendingPayments);
      }

      let combined = mediaRes.media;
      if (isFirebaseSignedIn()) {
        try {
          const [mine, pub] = await Promise.all([
            fetchMyFirestoreUploads(),
            fetchPublicFirestoreUploads(),
          ]);
          const seen = new Set(combined.map((m) => m.id));
          const extraFs = [...mine, ...pub].filter((item) => !seen.has(item.id));
          if (extraFs.length > 0) {
            combined = [...extraFs, ...combined];
          }
        } catch {
          // Keep server list if Firestore read fails transiently
        }
      }
      setMediaList(combined);
    } catch (err) {
      setUploadErr(err instanceof Error ? err.message : 'Unable to load Qpk data.');
    } finally {
      setLoadingData(false);
    }
  };

  useEffect(() => {
    if (qpkToken) {
      setFirebaseConnected(isFirebaseSignedIn());
      void loadDashboardData(qpkToken);
    }
  }, [qpkToken]);

  const detectedLink = mediaUrl.trim() ? detectVideoLink(mediaUrl.trim()) : null;

  // Automatically generate a video-style wallpaper whenever link/title/badge changes and no custom cover was picked
  useEffect(() => {
    if (!qpkToken || activeTab !== 'upload') return;
    if (thumbnailUrl) return;
    let active = true;
    const timer = window.setTimeout(() => {
      setGeneratingWallpaper(true);
      void generateVideoWallpaperDataUrl({
        title: title.trim() || 'PK All Video',
        badge: qualityBadge || 'HD',
        duration: duration || '02:30',
        providerLabel: kind === 'reel' ? 'PK Reel' : 'PK All Official',
        baseImageUrl: detectedLink?.autoPosterUrl || null,
        vertical: kind === 'reel',
      })
        .then((wp) => {
          if (active && wp) setAutoWallpaperUrl(wp);
        })
        .finally(() => {
          if (active) setGeneratingWallpaper(false);
        });
    }, 260);
    return () => {
      active = false;
      window.clearTimeout(timer);
    };
  }, [qpkToken, activeTab, thumbnailUrl, title, qualityBadge, duration, kind, detectedLink?.autoPosterUrl]);

  const handleUnlock = async (e: React.FormEvent) => {
    e.preventDefault();
    setAuthError('');
    if (!password) {
      setAuthError('Enter your Qpk password to continue.');
      return;
    }
    setAuthLoading(true);
    try {
      const res = await fetch('/api/qpk/auth', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ password }),
      });
      const contentType = res.headers.get('content-type') || '';
      const isJson = contentType.includes('application/json');
      const data = (isJson ? await res.json().catch(() => ({})) : {}) as {
        token?: string;
        error?: string;
      };
      if (!isJson) {
        setAuthError(
          'Qpk API backend is unreachable on this deployment. Please redeploy with Netlify Functions enabled.'
        );
        setQpkToken(null);
        return;
      }
      if (!res.ok || !data.token) {
        setAuthError(data.error || 'Access denied. Incorrect Qpk password.');
        setQpkToken(null);
        return;
      }
      setPassword('');
      setQpkToken(data.token);
    } catch {
      setAuthError('Unable to verify password right now.');
    } finally {
      setAuthLoading(false);
    }
  };

  const handleLockAndExit = () => {
    setQpkToken(null);
    setPassword('');
    setAuthError('');
    setMediaList([]);
    setStatus(null);
    onMediaChanged();
    onBack();
  };

  const handleConnectGoogleFirestore = async () => {
    setConnectingGoogle(true);
    setUploadErr('');
    try {
      const { user } = await signInWithGooglePopup();
      void syncUserAccountRecord(user, 'RW');
      setFirebaseConnected(true);
      setUploadMsg('Google connected — Qpk uploads will now also save directly to Cloud Firestore.');
    } catch (err) {
      setUploadErr(err instanceof Error ? err.message : 'Could not connect Google for Firestore.');
    } finally {
      setConnectingGoogle(false);
    }
  };

  const uploadToCloudinary = async (
    file: File,
    resourceType: 'video' | 'image'
  ): Promise<string> => {
    const cloudName =
      status?.connections.cloudinary.cloudName || runtimeConfig?.cloudinaryCloudName || 'memtnatf';
    const preset =
      status?.connections.cloudinary.uploadPreset || runtimeConfig?.cloudinaryUploadPreset || 'Popkein';

    const form = new FormData();
    form.append('file', file);
    form.append('upload_preset', preset);
    const res = await fetch(
      `https://api.cloudinary.com/v1_1/${encodeURIComponent(cloudName)}/${resourceType}/upload`,
      { method: 'POST', body: form }
    );
    if (!res.ok) {
      throw new Error('Cloudinary upload failed. Check preset settings or paste an HTTPS URL.');
    }
    const data = (await res.json()) as { secure_url?: string };
    if (!data.secure_url) {
      throw new Error('Cloudinary did not return a secure media URL.');
    }
    return data.secure_url;
  };

  const handleAssetPick = async (
    e: React.ChangeEvent<HTMLInputElement>,
    type: 'video' | 'image'
  ) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setUploadErr('');
    setUploadMsg('');
    setUploadingAsset(type);
    try {
      if (type === 'video') {
        const url = await uploadToCloudinary(file, type);
        setMediaUrl(url);
        if (!downloadUrl) setDownloadUrl(url);
        if (!title.trim()) setTitle(file.name.replace(/\.[^.]+$/, '').slice(0, 60));
        setUploadMsg('Media file uploaded with PK watermark protection.');
      } else {
        const { file: stampedFile } = await stampWatermarkOnFile(file);
        const url = await uploadToCloudinary(stampedFile, type);
        setThumbnailUrl(url);
        setUploadMsg('Cover image watermarked & uploaded to Cloudinary.');
      }
    } catch (err) {
      setUploadErr(err instanceof Error ? err.message : 'Upload failed.');
    } finally {
      setUploadingAsset(null);
      e.target.value = '';
    }
  };

  const handleKindSelect = (nextKind: MediaKind) => {
    setKind(nextKind);
    const meta = QPK_KINDS.find((k) => k.kind === nextKind);
    if (meta) {
      setCategory(meta.defaultCategory);
      setQualityBadge(meta.defaultBadge);
    }
    setUploadMsg('');
    setUploadErr('');
  };

  const toggleGenreTag = (
    list: string[],
    setList: React.Dispatch<React.SetStateAction<string[]>>,
    genre: string
  ) => {
    setList((prev) =>
      prev.includes(genre) ? prev.filter((g) => g !== genre) : [...prev, genre]
    );
    void list;
  };

  const resolveLinkWithServer = async (
    rawUrl: string,
    target: 'upload' | 'edit'
  ) => {
    const cleanInput = rawUrl.trim();
    if (!cleanInput) return;
    if (target === 'upload') {
      setResolvingUploadLink(true);
      setResolverUploadNote('');
    } else {
      setResolvingEditLink(true);
      setResolverEditNote('');
    }
    try {
      const res = await fetch('/api/media/resolve-link', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ url: cleanInput }),
      });
      const data = (await res.json()) as {
        normalizedUrl?: string;
        embedUrl?: string | null;
        directStreamUrl?: string | null;
        streamType?: 'direct' | 'embed' | 'hls';
        wallpaperUrl?: string | null;
        title?: string | null;
        description?: string | null;
        year?: string | null;
        message?: string;
        error?: string;
      };
      if (!res.ok) {
        if (target === 'upload') {
          setResolverUploadNote(data.error || 'Could not inspect link — exact URL preserved.');
        } else {
          setResolverEditNote(data.error || 'Could not inspect link — exact URL preserved.');
        }
        return;
      }

      if (target === 'upload') {
        if (data.embedUrl) {
          setResolvedUploadEmbed(data.embedUrl);
        } else {
          setResolvedUploadEmbed('');
        }
        setResolvedUploadStreamType(data.streamType || (data.embedUrl ? 'embed' : 'direct'));
        if (data.wallpaperUrl && !thumbnailUrl.trim()) {
          setThumbnailUrl(data.wallpaperUrl);
        }
        if (data.title && !title.trim()) {
          setTitle(data.title.slice(0, 120));
        }
        if (data.description && !description.trim()) {
          setDescription(data.description.slice(0, 500));
        }
        if (data.year && year === '2026') {
          setYear(data.year);
        }
        setResolverUploadNote(data.message || 'Playable stream ready (never swapped to YouTube).');
      } else {
        setEditEmbedUrl(data.embedUrl || '');
        setEditStreamType(data.streamType || (data.embedUrl ? 'embed' : 'direct'));
        if (data.wallpaperUrl && !editThumbnailUrl.trim()) {
          setEditThumbnailUrl(data.wallpaperUrl);
        }
        if (data.title && !editTitle.trim()) {
          setEditTitle(data.title.slice(0, 120));
        }
        if (data.description && !editDescription.trim()) {
          setEditDescription(data.description.slice(0, 500));
        }
        setResolverEditNote(data.message || 'Playable stream updated from link.');
      }
    } catch {
      if (target === 'upload') {
        setResolverUploadNote('Exact link saved — player will resolve it automatically.');
      } else {
        setResolverEditNote('Exact link saved — player will resolve it automatically.');
      }
    } finally {
      if (target === 'upload') setResolvingUploadLink(false);
      else setResolvingEditLink(false);
    }
  };

  const openFullEditModal = (item: MediaItem) => {
    setEditingItem(item);
    setEditingId(item.id);
    setEditKind(item.kind);
    setEditTitle(item.title || '');
    setEditCategory(item.category || '');
    const initialGenres =
      Array.isArray(item.genres) && item.genres.length > 0
        ? item.genres
        : MEDIA_GENRES.filter(
            (g) => g.toLowerCase() === (item.category || '').toLowerCase()
          );
    setEditGenres([...initialGenres]);
    const itemCountry = (item.country || '').trim();
    if (!itemCountry) {
      setEditCountry('Rwanda');
      setEditCustomCountry('');
    } else if ((MEDIA_COUNTRIES as readonly string[]).includes(itemCountry)) {
      setEditCountry(itemCountry);
      setEditCustomCountry('');
    } else {
      setEditCountry('Other');
      setEditCustomCountry(itemCountry);
    }
    setEditYear(item.year || '2026');
    setEditDuration(item.duration || '02:30');
    setEditBadge(item.qualityBadge || 'HD');
    setEditVideoType(
      item.videoType === 'Serie gusa' || Boolean(item.episodes?.length)
        ? 'Serie gusa'
        : 'Filme gusa'
    );
    setEditTranslatorName(item.translatorName || 'Rocky Kimomo');
    setEditMediaUrl(item.mediaUrl || '');
    setEditEmbedUrl(item.embedUrl || '');
    setEditStreamType(item.streamType || '');
    setEditDownloadUrl(item.downloadUrl || '');
    setEditThumbnailUrl(item.thumbnailUrl || '');
    setEditArtistName(item.artistName || '');
    setEditAlbumName(item.albumName || '');
    setEditLyrics(item.lyrics || '');
    setEditDescription(item.description || '');
    setEditFeatured(Boolean(item.featured));
    setEditTrending(Boolean(item.trending));
    setEditPopular(Boolean(item.popular));
    setResolverEditNote('');
    setEpTargetId(null);
    setConfirmDeleteId(null);
  };

  const handleEditPicPick = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setUploadingEditPic(true);
    try {
      const { file: stampedFile } = await stampWatermarkOnFile(file);
      const url = await uploadToCloudinary(stampedFile, 'image');
      setEditThumbnailUrl(url);
      setResolverEditNote('Wallpaper uploaded & watermarked.');
    } catch (err) {
      setResolverEditNote(err instanceof Error ? err.message : 'Wallpaper upload failed.');
    } finally {
      setUploadingEditPic(false);
      e.target.value = '';
    }
  };

  const handleUploadSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!qpkToken) return;
    if (!title.trim()) {
      setUploadErr('Enter a media title before publishing.');
      return;
    }

    setSubmitting(true);
    setUploadErr('');
    setUploadMsg('');
    try {
      const extractedInputUrl = extractUrlFromEmbedSnippet(mediaUrl.trim());
      const normalizedMediaUrl =
        detectedLink?.normalizedUrl || extractedInputUrl || mediaUrl.trim();
      const chosenCountry =
        uploadCountry === 'Other'
          ? uploadCustomCountry.trim() || 'International'
          : uploadCountry;
      const finalCategory =
        uploadGenres.length > 0 ? uploadGenres[0] : category.trim() || 'Featured';
      const finalWallpaper =
        thumbnailUrl.trim() ||
        autoWallpaperUrl ||
        (await generateVideoWallpaperDataUrl({
          title: title.trim(),
          badge: qualityBadge.trim() || 'HD',
          duration: duration.trim() || '02:30',
          providerLabel: kind === 'reel' ? 'PK Reel' : 'PK All Official',
          baseImageUrl: detectedLink?.autoPosterUrl || null,
          vertical: kind === 'reel',
        })) ||
        HERO_TRAILER_IMG;

      const res = await qpkFetch<{ item: MediaItem; supabaseMirrored: boolean }>(
        '/api/qpk/upload',
        qpkToken,
        {
          method: 'POST',
          body: JSON.stringify({
            kind,
            title: title.trim(),
            category: finalCategory,
            genres: uploadGenres,
            country: chosenCountry,
            year: year.trim() || '2026',
            qualityBadge: qualityBadge.trim() || 'HD',
            duration: duration.trim() || '02:30',
            description: description.trim(),
            thumbnailUrl: finalWallpaper,
            mediaUrl: normalizedMediaUrl,
            embedUrl: resolvedUploadEmbed.trim() || detectedLink?.embedUrl || undefined,
            streamType: resolvedUploadStreamType || undefined,
            downloadUrl: downloadUrl.trim() || normalizedMediaUrl,
            movieAddress: movieAddress.trim(),
            videoType:
              kind === 'agasobanuye'
                ? uploadGenres.includes('Series')
                  ? 'Serie gusa'
                  : videoType
                : undefined,
            translatorName: kind === 'agasobanuye' ? translatorName : undefined,
            artistName:
              kind === 'music_audio' || kind === 'music_video' ? artistName.trim() : undefined,
            albumName:
              kind === 'music_audio' || kind === 'music_video' ? albumName.trim() : undefined,
            lyrics:
              kind === 'music_audio' || kind === 'music_video' ? lyricsText.trim() : undefined,
            sourceName: kind === 'news' ? sourceName.trim() : undefined,
            externalUrl: kind === 'news' ? externalUrl.trim() : undefined,
            featured,
            trending,
            popular,
          }),
        }
      );

      let fsSaved = false;
      if (isFirebaseSignedIn()) {
        try {
          const fsRes = await saveUploadToFirestore(res.item);
          fsSaved = fsRes.saved;
        } catch {
          fsSaved = false;
        }
      }

      setMediaList((prev) => [res.item, ...prev]);
      setStatus((prev) =>
        prev
          ? {
              ...prev,
              totalMedia: prev.totalMedia + 1,
              counts: {
                ...prev.counts,
                [res.item.kind]: (prev.counts[res.item.kind] || 0) + 1,
              },
            }
          : prev
      );
      onMediaChanged();

      const savedTargets = ['App Database'];
      if (fsSaved) savedTargets.push('Firestore');
      if (res.supabaseMirrored) savedTargets.push('Supabase');
      setUploadMsg(`Published "${res.item.title}" to ${savedTargets.join(' + ')}.`);

      setTitle('');
      setUploadGenres([]);
      setDescription('');
      setMediaUrl('');
      setResolvedUploadEmbed('');
      setResolvedUploadStreamType('');
      setResolverUploadNote('');
      setThumbnailUrl('');
      setAutoWallpaperUrl('');
      setDownloadUrl('');
      setMovieAddress('');
      setArtistName('');
      setAlbumName('');
      setLyricsText('');
      setSourceName('');
      setExternalUrl('');
      setFeatured(false);
      setTrending(false);
      setPopular(false);
    } catch (err) {
      setUploadErr(err instanceof Error ? err.message : 'Unable to publish upload.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleSaveEdit = async (item: MediaItem) => {
    if (!qpkToken || !editTitle.trim()) return;
    setSavingEdit(true);
    setLibError('');
    try {
      const extractedEditMedia = extractUrlFromEmbedSnippet(editMediaUrl.trim());
      const normalizedEditUrl = extractedEditMedia
        ? detectVideoLink(extractedEditMedia)?.normalizedUrl || extractedEditMedia
        : '';
      const extractedEditEmbed = editEmbedUrl.trim()
        ? extractUrlFromEmbedSnippet(editEmbedUrl.trim())
        : '';
      const chosenCountry =
        editCountry === 'Other'
          ? editCustomCountry.trim() || 'International'
          : editCountry;
      const finalCategory =
        editCategory.trim() || editGenres[0] || item.category || 'Featured';

      const payload: Partial<MediaItem> = {
        kind: editKind,
        title: editTitle.trim(),
        category: finalCategory,
        genres: editGenres,
        country: chosenCountry,
        year: editYear.trim() || item.year || '2026',
        duration: editDuration.trim() || item.duration || '02:30',
        qualityBadge: editBadge.trim() || item.qualityBadge || 'HD',
        videoType:
          editKind === 'agasobanuye'
            ? editGenres.includes('Series')
              ? 'Serie gusa'
              : editVideoType
            : item.videoType,
        translatorName:
          editKind === 'agasobanuye' ? editTranslatorName : item.translatorName,
        mediaUrl: normalizedEditUrl,
        embedUrl: extractedEditEmbed,
        streamType: editStreamType || undefined,
        downloadUrl: editDownloadUrl.trim() || item.downloadUrl || normalizedEditUrl,
        thumbnailUrl: editThumbnailUrl.trim() || item.thumbnailUrl,
        artistName:
          editKind === 'music_audio' || editKind === 'music_video'
            ? editArtistName.trim()
            : item.artistName,
        albumName:
          editKind === 'music_audio' || editKind === 'music_video'
            ? editAlbumName.trim()
            : item.albumName,
        lyrics:
          editKind === 'music_audio' || editKind === 'music_video'
            ? editLyrics.trim()
            : item.lyrics,
        description: editDescription.trim(),
        featured: editFeatured,
        trending: editTrending,
        popular: editPopular,
      };

      const res = await qpkFetch<{ item: MediaItem }>(
        `/api/qpk/media/${encodeURIComponent(item.id)}`,
        qpkToken,
        {
          method: 'PUT',
          body: JSON.stringify(payload),
        }
      );
      if (isFirebaseSignedIn()) {
        try {
          await updateUploadInFirestore(item.id, {
            title: payload.title,
            category: payload.category,
            qualityBadge: payload.qualityBadge,
            mediaUrl: payload.mediaUrl,
            description: payload.description,
          });
        } catch {
          // Non-blocking when item is not owned in Firestore
        }
      }
      setMediaList((prev) => prev.map((m) => (m.id === item.id ? res.item : m)));
      onMediaChanged();
      setEditingId(null);
      setEditingItem(null);
    } catch (err) {
      setLibError(err instanceof Error ? err.message : 'Unable to update item.');
    } finally {
      setSavingEdit(false);
    }
  };

  const handleAddEpisode = async (item: MediaItem) => {
    if (!qpkToken || !epLabel.trim()) return;
    setSavingEp(true);
    setLibError('');
    try {
      const res = await qpkFetch<{
        item: MediaItem;
        episode: {
          id: string;
          label: string;
          title?: string;
          quality?: string;
          mediaUrl?: string;
          createdAt: number;
        };
      }>(`/api/qpk/media/${encodeURIComponent(item.id)}/episodes`, qpkToken, {
        method: 'POST',
        body: JSON.stringify({
          label: epLabel.trim(),
          title: epTitle.trim(),
          quality: epQuality.trim() || '4K',
          mediaUrl: epUrl.trim(),
        }),
      });
      if (isFirebaseSignedIn()) {
        try {
          await addEpisodeToFirestore(item.id, {
            id: res.episode.id,
            label: res.episode.label,
            title: res.episode.title,
            quality: res.episode.quality,
            mediaUrl: res.episode.mediaUrl,
            createdAt: res.episode.createdAt || Date.now(),
          });
        } catch {
          // Non-blocking when item isn't in Firestore
        }
      }
      setMediaList((prev) => prev.map((m) => (m.id === item.id ? res.item : m)));
      onMediaChanged();
      setEpTargetId(null);
      setEpLabel('');
      setEpTitle('');
      setEpUrl('');
    } catch (err) {
      setLibError(err instanceof Error ? err.message : 'Unable to add episode.');
    } finally {
      setSavingEp(false);
    }
  };

  const handleDelete = async (mediaId: string) => {
    if (!qpkToken) return;
    setDeletingId(mediaId);
    setLibError('');
    try {
      let deletedServer = false;
      try {
        await qpkFetch<{ deleted: boolean }>(
          `/api/qpk/media/${encodeURIComponent(mediaId)}`,
          qpkToken,
          { method: 'DELETE' }
        );
        deletedServer = true;
      } catch {
        // Item may live exclusively in Firestore
      }
      if (isFirebaseSignedIn()) {
        try {
          await deleteUploadFromFirestore(mediaId);
        } catch (fsErr) {
          if (!deletedServer) throw fsErr;
        }
      } else if (!deletedServer) {
        throw new Error('Could not delete item from server.');
      }
      const deletedItem = mediaList.find((m) => m.id === mediaId);
      setMediaList((prev) => prev.filter((m) => m.id !== mediaId));
      setStatus((prev) =>
        prev
          ? {
              ...prev,
              totalMedia: Math.max(0, prev.totalMedia - 1),
              counts: deletedItem
                ? {
                    ...prev.counts,
                    [deletedItem.kind]: Math.max(0, (prev.counts[deletedItem.kind] || 1) - 1),
                  }
                : prev.counts,
            }
          : prev
      );
      onMediaChanged();
      setConfirmDeleteId(null);
    } catch (err) {
      setLibError(err instanceof Error ? err.message : 'Unable to delete item.');
    } finally {
      setDeletingId(null);
    }
  };

  const handleTestPayout = async () => {
    if (!qpkToken) return;
    setPayoutBusy(true);
    setPayoutStatus('');
    try {
      const res = await qpkFetch<{
        queued: boolean;
        targetEnv: string;
        maskedReceiverPhone: string;
        payload: { amount: string; currency: string; externalId: string; payee: { partyIdType: string; partyId: string } };
      }>('/api/qpk/payout', qpkToken, {
        method: 'POST',
        body: JSON.stringify({
          amount: Number(payoutAmount) || 500,
          orderId: `pk-${Date.now()}`,
        }),
      });
      setPayoutStatus(
        `Payout ready: ${res.payload.amount} ${res.payload.currency} → ${res.payload.payee.partyId} (${res.targetEnv})`
      );
    } catch (err) {
      setPayoutStatus(err instanceof Error ? err.message : 'Payout preparation failed.');
    } finally {
      setPayoutBusy(false);
    }
  };

  const refreshPayments = async () => {
    if (!qpkToken) return;
    setPaymentsLoading(true);
    setPaymentsError('');
    try {
      const payRes = await qpkFetch<{
        receipts: QpkPaymentReceipt[];
        pendingCount: number;
        channels: PaymentAlertChannelStatus;
      }>('/api/qpk/payments', qpkToken);
      setPayments(payRes.receipts);
      setPendingPaymentsCount(payRes.pendingCount);
      setAlertChannels(payRes.channels);
    } catch (err) {
      setPaymentsError(err instanceof Error ? err.message : 'Unable to refresh payments.');
    } finally {
      setPaymentsLoading(false);
    }
  };

  const handlePaymentDecision = async (receiptId: string, decision: 'confirmed' | 'rejected') => {
    if (!qpkToken) return;
    setDecisionBusyId(receiptId);
    setPaymentsError('');
    try {
      const res = await qpkFetch<{ receipt: QpkPaymentReceipt }>(`/api/qpk/payments/${receiptId}/decision`, qpkToken, {
        method: 'POST',
        body: JSON.stringify({ decision }),
      });
      setPayments((prev) => {
        const next = prev.map((r) => (r.id === receiptId ? { ...r, ...res.receipt } : r));
        setPendingPaymentsCount(
          next.filter((r) => (r.verificationStatus || 'pending') === 'pending').length
        );
        return next;
      });
    } catch (err) {
      setPaymentsError(err instanceof Error ? err.message : 'Unable to update payment status.');
    } finally {
      setDecisionBusyId(null);
    }
  };

  const handleSendTestAlert = async () => {
    if (!qpkToken) return;
    setTestAlertBusy(true);
    setTestAlertResult('');
    try {
      const res = await qpkFetch<{
        deliveries: Array<{ channel: string; status: string; error?: string }>;
        channels: PaymentAlertChannelStatus;
      }>('/api/qpk/payments/test-alert', qpkToken, { method: 'POST' });
      setAlertChannels(res.channels);
      const summary = res.deliveries
        .map((d) => `${d.channel}: ${d.status}${d.error ? ` (${d.error})` : ''}`)
        .join(' · ');
      setTestAlertResult(summary || 'Alert sent.');
    } catch (err) {
      setTestAlertResult(err instanceof Error ? err.message : 'Test alert failed.');
    } finally {
      setTestAlertBusy(false);
    }
  };

  const handleLyricsFilePick = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const content = await file.text();
      setLyricsText(content.slice(0, 12_000));
    } catch {
      setUploadErr('Unable to read lyrics file.');
    }
    e.target.value = '';
  };

  const handleRunCatalogSyncNow = async () => {
    if (!qpkToken) return;
    setSyncBusy(true);
    setSyncMsg('');
    try {
      const res = await qpkFetch<{
        addedCount: number;
        updatedEpisodes: number;
        status: CatalogSyncStatus;
      }>('/api/qpk/catalog-sync/run', qpkToken, { method: 'POST' });
      setSyncStatus(res.status);
      setSyncMsg(
        `Sync complete · ${res.addedCount} new item(s), ${res.updatedEpisodes} episode(s) updated.`
      );
      await loadDashboardData(qpkToken);
      onMediaChanged();
    } catch (err) {
      setSyncMsg(err instanceof Error ? err.message : 'Unable to sync catalog.');
    } finally {
      setSyncBusy(false);
    }
  };

  const handleAddFeedSource = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!qpkToken || !newFeedLabel.trim() || !newFeedUrl.trim()) return;
    setSavingFeed(true);
    setSyncMsg('');
    try {
      const res = await qpkFetch<{ status: CatalogSyncStatus }>(
        '/api/qpk/catalog-sync/feeds',
        qpkToken,
        {
          method: 'POST',
          body: JSON.stringify({
            label: newFeedLabel.trim(),
            kind: newFeedKind,
            url: newFeedUrl.trim(),
            translatorName: newFeedKind === 'agasobanuye' ? newFeedTranslator : undefined,
          }),
        }
      );
      setSyncStatus(res.status);
      setNewFeedLabel('');
      setNewFeedUrl('');
      setSyncMsg('Feed source saved — all media and Agasobanuye sync automatically every 5 minutes daily all year.');
    } catch (err) {
      setSyncMsg(err instanceof Error ? err.message : 'Unable to add feed source.');
    } finally {
      setSavingFeed(false);
    }
  };

  const handleRemoveFeedSource = async (feedId: string) => {
    if (!qpkToken) return;
    try {
      const res = await qpkFetch<{ status: CatalogSyncStatus }>(
        `/api/qpk/catalog-sync/feeds/${encodeURIComponent(feedId)}`,
        qpkToken,
        { method: 'DELETE' }
      );
      setSyncStatus(res.status);
    } catch (err) {
      setSyncMsg(err instanceof Error ? err.message : 'Unable to remove feed source.');
    }
  };

  const resizePortraitToDataUrl = (file: File): Promise<string> =>
    new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onerror = () => reject(new Error('Could not read the selected image.'));
      reader.onload = () => {
        const img = new window.Image();
        img.onerror = () => reject(new Error('Invalid image file.'));
        img.onload = () => {
          const size = 256;
          const canvas = document.createElement('canvas');
          canvas.width = size;
          canvas.height = size;
          const ctx = canvas.getContext('2d');
          if (!ctx) {
            reject(new Error('Canvas unavailable.'));
            return;
          }
          const scale = Math.max(size / img.width, size / img.height);
          const sw = img.width * scale;
          const sh = img.height * scale;
          const dx = (size - sw) / 2;
          const dy = (size - sh) / 2;
          ctx.fillStyle = '#050806';
          ctx.fillRect(0, 0, size, size);
          ctx.drawImage(img, dx, dy, sw, sh);
          resolve(canvas.toDataURL('image/jpeg', 0.86));
        };
        img.src = String(reader.result || '');
      };
      reader.readAsDataURL(file);
    });

  const handleSaveTranslatorAvatar = async (name: string, avatarUrl: string) => {
    if (!qpkToken) return;
    setSavingTranslator(name);
    setTranslatorMsg('');
    try {
      const res = await qpkFetch<{ name: string; avatar: string; hasCustomPhoto: boolean }>(
        '/api/qpk/translators/avatar',
        qpkToken,
        {
          method: 'POST',
          body: JSON.stringify({ name, avatarUrl }),
        }
      );
      setTranslatorList((prev) =>
        prev.map((tr) =>
          tr.name === res.name
            ? { ...tr, avatar: res.avatar, hasCustomPhoto: res.hasCustomPhoto }
            : tr
        )
      );
      setTranslatorUrlDrafts((prev) => ({ ...prev, [name]: '' }));
      setMediaList((prev) =>
        prev.map((m) =>
          m.translatorName && m.translatorName.toLowerCase() === res.name.toLowerCase()
            ? { ...m, translatorAvatar: res.avatar }
            : m
        )
      );
      setTranslatorMsg(
        avatarUrl
          ? `Portrait saved for ${res.name} and updated across all matching movies.`
          : `Portrait reset to studio monogram for ${res.name}.`
      );
      onMediaChanged();
    } catch (err) {
      setTranslatorMsg(err instanceof Error ? err.message : 'Unable to save translator photo.');
    } finally {
      setSavingTranslator(null);
    }
  };

  const handleTranslatorFileUpload = async (
    name: string,
    e: React.ChangeEvent<HTMLInputElement>
  ) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    if (!file.type.startsWith('image/')) {
      setTranslatorMsg('Please choose a PNG, JPEG, or WEBP image file.');
      return;
    }
    setSavingTranslator(name);
    setTranslatorMsg('');
    try {
      const dataUrl = await resizePortraitToDataUrl(file);
      await handleSaveTranslatorAvatar(name, dataUrl);
    } catch (err) {
      setTranslatorMsg(err instanceof Error ? err.message : 'Unable to process image.');
      setSavingTranslator(null);
    }
  };

  // --- STRICT PASSWORD GATE: Dashboard is NOT rendered until server verifies password ---
  if (!qpkToken) {
    return (
      <div className="relative flex min-h-screen w-full items-center justify-center overflow-hidden bg-[#04140B] p-4">
        <div className="pointer-events-none absolute inset-0">
          <img
            src={HERO_TRAILER_IMG}
            alt=""
            aria-hidden="true"
            referrerPolicy="no-referrer"
            className="h-full w-full scale-110 object-cover opacity-20 blur-2xl"
          />
          <div className="absolute inset-0 bg-gradient-to-br from-[#00FF66]/15 via-[#04140B]/92 to-[#050806]" />
        </div>

        <div className="relative z-10 w-full max-w-sm rounded-3xl border border-[#00FF66]/35 bg-[#07110B]/92 p-6 shadow-2xl shadow-black/75 backdrop-blur-xl">
          <button
            type="button"
            onClick={onBack}
            className="inline-flex items-center gap-1.5 text-xs font-semibold text-neutral-400 hover:text-[#00FF66]"
          >
            <ArrowLeft size={14} weight="bold" />
            Back to Login
          </button>

          <div className="mt-4 flex flex-col items-center text-center">
            <PkBrandLogo
              className="h-16 w-16 rounded-2xl border-2 border-[#00FF66] shadow-lg shadow-[#00FF66]/20"
              svgClassName="h-12 w-12"
            />
            <div className="mt-3 flex items-center gap-1.5">
              <Lock size={16} weight="duotone" className="text-[#00FF66]" />
              <h1 className="font-display text-xl font-extrabold text-white">Qpk Access</h1>
            </div>
            <p className="mt-1 text-xs text-neutral-400">
              Enter your owner password to unlock the Qpk media dashboard.
            </p>
          </div>

          <form onSubmit={handleUnlock} className="mt-5 space-y-3.5">
            <div>
              <label htmlFor="qpk-passcode" className="block text-xs font-medium text-neutral-300">
                Qpk Password
              </label>
              <div className="relative mt-1.5">
                <input
                  id="qpk-passcode"
                  type={showPassword ? 'text' : 'password'}
                  required
                  autoFocus
                  autoComplete="current-password"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="Enter Qpk password"
                  className="w-full rounded-xl border border-[#00FF66]/30 bg-[#050806] px-3.5 py-2.5 pr-11 text-xs text-white placeholder:text-neutral-500 outline-none focus:border-[#00FF66]"
                />
                <button
                  type="button"
                  onClick={() => setShowPassword((s) => !s)}
                  aria-label={showPassword ? 'Hide password' : 'Show password'}
                  className="absolute right-2 top-1/2 flex h-8 w-8 -translate-y-1/2 items-center justify-center rounded-lg text-neutral-400 hover:text-[#00FF66]"
                >
                  {showPassword ? <EyeSlash size={16} weight="duotone" /> : <Eye size={16} weight="duotone" />}
                </button>
              </div>
            </div>

            {authError ? (
              <div className="flex items-start gap-2 rounded-xl border border-red-500/40 bg-red-500/10 p-2.5 text-xs text-red-200">
                <ShieldWarning size={15} weight="duotone" className="mt-0.5 shrink-0 text-red-400" />
                <span>{authError}</span>
              </div>
            ) : null}

            <button
              type="submit"
              disabled={authLoading}
              className="flex w-full items-center justify-center gap-2 rounded-xl bg-[#00FF66] py-2.5 text-xs font-bold text-[#050806] transition-transform hover:bg-[#00E676] active:scale-[0.99] disabled:opacity-60"
            >
              <LockOpen size={15} weight="bold" />
              {authLoading ? 'Verifying...' : 'Unlock Qpk Dashboard'}
            </button>
          </form>
        </div>
      </div>
    );
  }

  const uploadedMediaItems = mediaList.filter((item) => isUploadedMedia(item));
  const filteredLibrary = mediaList.filter((item) => {
    const matchKind =
      libFilter === 'all'
        ? true
        : libFilter === 'uploaded'
          ? isUploadedMedia(item)
          : item.kind === libFilter;
    const q = libSearch.trim().toLowerCase();
    const matchSearch =
      !q ||
      item.title.toLowerCase().includes(q) ||
      item.category.toLowerCase().includes(q) ||
      (item.translatorName || '').toLowerCase().includes(q) ||
      (item.artistName || '').toLowerCase().includes(q);
    return matchKind && matchSearch;
  });

  // --- UNLOCKED QPK DASHBOARD ---
  return (
    <div className="min-h-screen bg-[#050806] pb-12 text-[#F2F7F4]">
      <header className="sticky top-0 z-30 border-b border-[#00FF66]/25 bg-[#050806]/95 backdrop-blur-md">
        <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-3 px-4 py-3 sm:px-6">
          <div className="flex items-center gap-3">
            <PkBrandLogo
              className="h-9 w-9 rounded-xl border border-[#00FF66]/70 shadow-sm shadow-[#00FF66]/20"
              svgClassName="h-7 w-7"
            />
            <div>
              <div className="flex items-center gap-2">
                <h1 className="font-display text-base font-extrabold text-white sm:text-lg">
                  <span className="text-[#00FF66]">Qpk</span> Media Dashboard
                </h1>
                <span className="rounded-lg border border-[#00FF66]/35 bg-[#00FF66]/10 px-2 py-0.5 text-[10px] font-bold text-[#00FF66]">
                  {mediaList.length} Items
                </span>
              </div>
              <p className="text-[11px] text-neutral-400">
                Upload &amp; manage all media across PK All · Firestore, Cloudinary &amp; Supabase
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            {!firebaseConnected ? (
              <button
                type="button"
                onClick={() => void handleConnectGoogleFirestore()}
                disabled={connectingGoogle}
                className="rounded-xl border border-[#00FF66]/40 bg-[#00FF66]/10 px-3 py-1.5 text-[11px] font-bold text-[#00FF66] hover:bg-[#00FF66]/20 disabled:opacity-60"
              >
                {connectingGoogle ? 'Connecting...' : 'Connect Google (Firestore)'}
              </button>
            ) : null}
            <button
              type="button"
              onClick={handleLockAndExit}
              className="inline-flex items-center gap-1.5 rounded-xl border border-white/15 bg-[#0B110D] px-3 py-1.5 text-xs font-semibold text-neutral-200 hover:border-red-400/50 hover:text-red-300"
            >
              <Lock size={14} weight="duotone" />
              Lock &amp; Exit
            </button>
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-6xl space-y-5 px-4 pt-5 sm:px-6">
        {/* Connection Summary Chips */}
        <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-3">
          <div className="flex items-center justify-between rounded-2xl border border-white/10 bg-[#0B110D] px-4 py-3">
            <div>
              <p className="text-[11px] font-bold text-white">Firebase Firestore</p>
              <p className="text-[10px] text-neutral-400">
                {firebaseConnected
                  ? 'Google Auth active · Cloud sync ON'
                  : status?.connections.firestore.configured
                    ? 'Configured · Connect Google to write'
                    : 'Not configured'}
              </p>
            </div>
            <Database
              size={20}
              weight="duotone"
              className={firebaseConnected ? 'text-[#00FF66]' : 'text-amber-300'}
            />
          </div>

          <div className="flex items-center justify-between rounded-2xl border border-white/10 bg-[#0B110D] px-4 py-3">
            <div>
              <p className="text-[11px] font-bold text-white">Cloudinary CDN</p>
              <p className="text-[10px] text-neutral-400">
                {status?.connections.cloudinary.configured
                  ? `Cloud: ${status.connections.cloudinary.cloudName}`
                  : 'Ready to configure'}
              </p>
            </div>
            <CloudArrowUp
              size={20}
              weight="duotone"
              className={status?.connections.cloudinary.configured ? 'text-[#00FF66]' : 'text-neutral-500'}
            />
          </div>

          <div className="flex items-center justify-between rounded-2xl border border-white/10 bg-[#0B110D] px-4 py-3">
            <div>
              <p className="text-[11px] font-bold text-white">Supabase Mirror</p>
              <p className="text-[10px] text-neutral-400">
                {status?.connections.supabase.configured
                  ? 'Connected · Auto-mirroring uploads'
                  : 'Optional (set env vars to enable)'}
              </p>
            </div>
            <Database
              size={20}
              weight="duotone"
              className={status?.connections.supabase.configured ? 'text-[#00FF66]' : 'text-neutral-500'}
            />
          </div>
        </div>

        {/* Navigation Tabs */}
        <div className="grid grid-cols-2 gap-1.5 rounded-2xl border border-white/10 bg-[#0B110D] p-1 sm:grid-cols-5">
          {[
            { id: 'upload' as const, label: 'Upload All Media' },
            { id: 'library' as const, label: `Manage Library (${mediaList.length})` },
            {
              id: 'payments' as const,
              label:
                pendingPaymentsCount > 0
                  ? `Payments (${pendingPaymentsCount} New)`
                  : `Payments (${payments.length})`,
            },
            { id: 'connections' as const, label: 'Connections & Stats' },
            { id: 'database' as const, label: 'Database' },
          ].map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => {
                setActiveTab(tab.id);
                if (tab.id === 'payments') {
                  void refreshPayments();
                }
              }}
              className={`rounded-xl py-2.5 text-xs font-bold transition-colors ${
                activeTab === tab.id
                  ? 'bg-[#00FF66] text-[#050806]'
                  : tab.id === 'payments' && pendingPaymentsCount > 0
                    ? 'border border-[#FFCC00]/40 bg-[#FFCC00]/10 text-[#FFCC00] hover:bg-[#FFCC00]/20'
                    : 'text-neutral-300 hover:text-white'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>

        {/* TAB 1: UPLOAD MEDIA */}
        {activeTab === 'upload' ? (
          <div className="space-y-5">
          <form
            onSubmit={handleUploadSubmit}
            className="space-y-5 rounded-3xl border border-[#00FF66]/25 bg-[#0B110D] p-5 sm:p-6"
          >
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-[#00FF66]/30 bg-[#00FF66]/10 px-3.5 py-2.5 text-xs text-[#E8FFF0]">
              <span className="font-semibold">
                In-app view only · Export &amp; external download disabled
              </span>
              <span className="text-[11px] text-[#00FF66]">
                PK watermark locked on every upload
              </span>
            </div>

            <div>
              <p className="mb-2 text-xs font-bold text-white">1. Choose PK All Section</p>
              <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
                {QPK_KINDS.map((opt) => {
                  const Icon = opt.Icon;
                  const active = kind === opt.kind;
                  return (
                    <button
                      key={opt.kind}
                      type="button"
                      onClick={() => handleKindSelect(opt.kind)}
                      className={`flex items-center gap-2 rounded-xl border px-3 py-2.5 text-left text-xs font-semibold transition-colors ${
                        active
                          ? 'border-[#00FF66] bg-[#00FF66]/15 text-[#00FF66]'
                          : 'border-white/10 bg-[#050806] text-neutral-300 hover:border-[#00FF66]/40'
                      }`}
                    >
                      <Icon size={16} weight="duotone" className="shrink-0" />
                      <span className="truncate">{opt.label}</span>
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="grid gap-3.5 sm:grid-cols-2 lg:grid-cols-3">
              <div>
                <label className="block text-xs font-medium text-neutral-300">Title *</label>
                <input
                  type="text"
                  required
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                  placeholder="Enter exact media title"
                  className="mt-1 w-full rounded-xl border border-white/15 bg-[#050806] px-3 py-2 text-xs text-white outline-none focus:border-[#00FF66]"
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-neutral-300">Category</label>
                <input
                  type="text"
                  value={category}
                  onChange={(e) => setCategory(e.target.value)}
                  placeholder="Action, Comedy, Afrobeats..."
                  className="mt-1 w-full rounded-xl border border-white/15 bg-[#050806] px-3 py-2 text-xs text-white outline-none focus:border-[#00FF66]"
                />
              </div>

              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label className="block text-xs font-medium text-neutral-300">Year</label>
                  <input
                    type="text"
                    maxLength={4}
                    value={year}
                    onChange={(e) => setYear(e.target.value)}
                    className="mt-1 w-full rounded-xl border border-white/15 bg-[#050806] px-2.5 py-2 text-xs text-white outline-none focus:border-[#00FF66]"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-neutral-300">Badge</label>
                  <input
                    type="text"
                    value={qualityBadge}
                    onChange={(e) => setQualityBadge(e.target.value)}
                    placeholder="4K / S1 EP1"
                    className="mt-1 w-full rounded-xl border border-white/15 bg-[#050806] px-2.5 py-2 text-xs text-white outline-none focus:border-[#00FF66]"
                  />
                </div>
              </div>
            </div>

            {/* Country + Multi-Select Genres (Action, Fantasy, Drama, Musical, Comedy, Horror, Animation, Cartoon, Adventure, Series) */}
            <div className="grid gap-3.5 rounded-2xl border border-white/10 bg-[#050806] p-3.5 lg:grid-cols-12">
              <div className="space-y-1.5 lg:col-span-4">
                <label className="block text-xs font-semibold text-white">Country</label>
                <select
                  value={uploadCountry}
                  onChange={(e) => setUploadCountry(e.target.value)}
                  className="w-full rounded-xl border border-white/15 bg-[#0B110D] px-3 py-2 text-xs text-white outline-none focus:border-[#00FF66]"
                >
                  {MEDIA_COUNTRIES.map((c) => (
                    <option key={c} value={c}>
                      {c}
                    </option>
                  ))}
                  <option value="Other">Other Country...</option>
                </select>
                {uploadCountry === 'Other' ? (
                  <input
                    type="text"
                    value={uploadCustomCountry}
                    onChange={(e) => setUploadCustomCountry(e.target.value)}
                    placeholder="Type country name"
                    className="w-full rounded-xl border border-white/15 bg-[#0B110D] px-3 py-1.5 text-xs text-white outline-none focus:border-[#00FF66]"
                  />
                ) : null}
              </div>

              <div className="space-y-2 lg:col-span-8">
                <label className="block text-xs font-semibold text-white">
                  Genres (Select one or more)
                </label>
                <div className="flex flex-wrap gap-1.5">
                  {MEDIA_GENRES.map((genre) => {
                    const active = uploadGenres.includes(genre);
                    return (
                      <button
                        key={genre}
                        type="button"
                        onClick={() => {
                          toggleGenreTag(uploadGenres, setUploadGenres, genre);
                          if (!active) setCategory(genre);
                          if (genre === 'Series') setVideoType('Serie gusa');
                        }}
                        className={`rounded-lg border px-2.5 py-1 text-[11px] font-semibold transition-colors ${
                          active
                            ? 'border-[#00FF66] bg-[#00FF66] text-[#050806]'
                            : 'border-white/15 bg-[#0B110D] text-neutral-300 hover:border-[#00FF66]/45 hover:text-white'
                        }`}
                      >
                        {genre}
                      </button>
                    );
                  })}
                </div>
              </div>
            </div>

            {kind === 'agasobanuye' ? (
              <div className="space-y-3 rounded-2xl border border-[#00FF66]/20 bg-[#050806] p-3.5">
                <p className="text-[11px] font-semibold text-[#00FF66]">
                  Agasobanuyekeinnow Direct Movie &amp; Series Link — Paste your direct video link below to auto-build the PK All wallpaper and enable full downloads.
                </p>
                <div className="grid gap-3.5 sm:grid-cols-3">
                  <div>
                    <label className="block text-xs font-medium text-neutral-300">Type</label>
                    <select
                      value={videoType}
                      onChange={(e) =>
                        setVideoType(e.target.value === 'Serie gusa' ? 'Serie gusa' : 'Filme gusa')
                      }
                      className="mt-1 w-full rounded-xl border border-white/15 bg-[#0B110D] px-3 py-2 text-xs text-white outline-none focus:border-[#00FF66]"
                    >
                      <option value="Serie gusa">Serie gusa (Series)</option>
                      <option value="Filme gusa">Filme gusa (Single Movie)</option>
                    </select>
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-neutral-300">Translator / Narrator</label>
                    <select
                      value={translatorName}
                      onChange={(e) => setTranslatorName(e.target.value)}
                      className="mt-1 w-full rounded-xl border border-white/15 bg-[#0B110D] px-3 py-2 text-xs text-white outline-none focus:border-[#00FF66]"
                    >
                      {TRANSLATORS.map((t) => (
                        <option key={t.id} value={t.name}>
                          {t.name}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-neutral-300">
                      Movie Address / Download Ref
                    </label>
                    <input
                      type="text"
                      value={movieAddress}
                      onChange={(e) => setMovieAddress(e.target.value)}
                      placeholder="https://... or auto-filled from link"
                      className="mt-1 w-full rounded-xl border border-white/15 bg-[#0B110D] px-3 py-2 text-xs text-white outline-none focus:border-[#00FF66]"
                    />
                  </div>
                </div>
              </div>
            ) : null}

            {kind === 'music_audio' || kind === 'music_video' ? (
              <div className="space-y-3 rounded-2xl border border-[#00FF66]/20 bg-[#050806] p-3.5">
                <div className="grid gap-3.5 sm:grid-cols-2">
                  <div>
                    <label className="block text-xs font-medium text-neutral-300">Artist Name</label>
                    <input
                      type="text"
                      value={artistName}
                      onChange={(e) => setArtistName(e.target.value)}
                      placeholder="Artist name"
                      className="mt-1 w-full rounded-xl border border-white/15 bg-[#0B110D] px-3 py-2 text-xs text-white outline-none focus:border-[#00FF66]"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-neutral-300">Album Name</label>
                    <input
                      type="text"
                      value={albumName}
                      onChange={(e) => setAlbumName(e.target.value)}
                      placeholder="Album or EP"
                      className="mt-1 w-full rounded-xl border border-white/15 bg-[#0B110D] px-3 py-2 text-xs text-white outline-none focus:border-[#00FF66]"
                    />
                  </div>
                </div>
                <div>
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <label className="text-xs font-medium text-neutral-300">
                      Lyrics (plain or timestamped [00:12.00] LRC)
                    </label>
                    <label className="inline-flex cursor-pointer items-center gap-1 rounded-lg border border-[#00FF66]/40 bg-[#00FF66]/10 px-2.5 py-1 text-[10px] font-bold text-[#00FF66] hover:bg-[#00FF66]/20">
                      Upload .LRC / .TXT
                      <input
                        type="file"
                        accept=".lrc,.txt,text/plain"
                        onChange={(e) => void handleLyricsFilePick(e)}
                        className="hidden"
                      />
                    </label>
                  </div>
                  <textarea
                    rows={4}
                    value={lyricsText}
                    onChange={(e) => setLyricsText(e.target.value)}
                    placeholder="[00:10.00] First lyric line&#10;[00:15.50] Second lyric line..."
                    className="mt-1 w-full rounded-xl border border-white/15 bg-[#0B110D] px-3 py-2 font-mono-tabular text-[11px] text-white outline-none focus:border-[#00FF66]"
                  />
                </div>
              </div>
            ) : null}

            {kind === 'news' ? (
              <div className="grid gap-3.5 rounded-2xl border border-[#00FF66]/20 bg-[#050806] p-3.5 sm:grid-cols-2">
                <div>
                  <label className="block text-xs font-medium text-neutral-300">Source Name</label>
                  <input
                    type="text"
                    value={sourceName}
                    onChange={(e) => setSourceName(e.target.value)}
                    placeholder="e.g. PK All Sports Desk"
                    className="mt-1 w-full rounded-xl border border-white/15 bg-[#0B110D] px-3 py-2 text-xs text-white outline-none focus:border-[#00FF66]"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-neutral-300">External Story URL</label>
                  <input
                    type="url"
                    value={externalUrl}
                    onChange={(e) => setExternalUrl(e.target.value)}
                    placeholder="https://..."
                    className="mt-1 w-full rounded-xl border border-white/15 bg-[#0B110D] px-3 py-2 text-xs text-white outline-none focus:border-[#00FF66]"
                  />
                </div>
              </div>
            ) : null}

            {/* All Video/Audio Links + Automatic Video-Style Wallpaper (No Image URL Field) */}
            <div className="grid gap-3.5 sm:grid-cols-2">
              <div className="space-y-2 rounded-2xl border border-white/10 bg-[#050806] p-3.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <label className="text-xs font-semibold text-white">
                    Video / Audio Link or Upload
                  </label>
                  <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg border border-[#00FF66]/45 bg-[#00FF66]/10 px-2.5 py-1 text-[11px] font-bold text-[#00FF66] hover:bg-[#00FF66]/20">
                    <CloudArrowUp size={13} weight="bold" />
                    {uploadingAsset === 'video' ? 'Uploading...' : 'Upload Video File'}
                    <input
                      type="file"
                      accept="video/*,audio/*"
                      onChange={(e) => void handleAssetPick(e, 'video')}
                      className="hidden"
                    />
                  </label>
                </div>
                <div className="flex gap-2">
                  <input
                    type="text"
                    value={mediaUrl}
                    onChange={(e) => {
                      setMediaUrl(e.target.value);
                      setResolvedUploadEmbed('');
                      setResolvedUploadStreamType('');
                      setResolverUploadNote('');
                    }}
                    placeholder="Paste ANY video link, player URL, or <iframe> embed code..."
                    className="min-w-0 flex-1 rounded-xl border border-white/15 bg-[#0B110D] px-3 py-2 text-xs text-white outline-none focus:border-[#00FF66]"
                  />
                  <button
                    type="button"
                    disabled={resolvingUploadLink || !mediaUrl.trim()}
                    onClick={() => void resolveLinkWithServer(mediaUrl, 'upload')}
                    className="inline-flex shrink-0 items-center gap-1 rounded-xl border border-[#00FF66]/45 bg-[#00FF66]/10 px-2.5 py-2 text-[11px] font-bold text-[#00FF66] hover:bg-[#00FF66]/20 disabled:opacity-50"
                  >
                    <MagnifyingGlass size={13} weight="bold" />
                    {resolvingUploadLink ? 'Finding...' : 'Find Player'}
                  </button>
                </div>
                {resolverUploadNote ? (
                  <p className="text-[10px] font-semibold text-[#00FF66]">{resolverUploadNote}</p>
                ) : detectedLink ? (
                  <p className="text-[10px] font-semibold text-[#00FF66]">
                    {detectedLink.provider === 'player'
                      ? `Embedded player detected (${detectedLink.label}) — plays exact link inside PK All`
                      : `Link ready (${detectedLink.label}) — plays exact source (never swapped to YouTube)`}
                  </p>
                ) : (
                  <p className="text-[10px] text-neutral-400">
                    Supports any link, &quot;player&quot; URLs, &lt;iframe&gt; embed code, HLS .m3u8, MP4, Drive, Dropbox, Vimeo, Dailymotion, TikTok, etc.
                  </p>
                )}
                {resolvedUploadEmbed ? (
                  <input
                    type="text"
                    value={resolvedUploadEmbed}
                    onChange={(e) => setResolvedUploadEmbed(e.target.value)}
                    placeholder="Resolved player embed URL"
                    className="w-full rounded-xl border border-[#00FF66]/35 bg-[#0B110D] px-3 py-1.5 font-mono-tabular text-[11px] text-[#00FF66] outline-none focus:border-[#00FF66]"
                  />
                ) : null}
                <input
                  type="url"
                  value={downloadUrl}
                  onChange={(e) => setDownloadUrl(e.target.value)}
                  placeholder="Optional external download link"
                  className="w-full rounded-xl border border-white/15 bg-[#0B110D] px-3 py-2 text-xs text-white outline-none focus:border-[#00FF66]"
                />
              </div>

              <div className="space-y-2 rounded-2xl border border-white/10 bg-[#050806] p-3.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <label className="text-xs font-semibold text-white">
                    Video Wallpaper (Auto + PK Watermark)
                  </label>
                  <div className="flex items-center gap-1.5">
                    {mediaUrl.trim() ? (
                      <button
                        type="button"
                        onClick={() => setShowLivePreview((prev) => !prev)}
                        className="rounded-lg border border-[#00FF66]/45 bg-[#00FF66]/10 px-2 py-1 text-[10px] font-bold text-[#00FF66] hover:bg-[#00FF66]/20"
                      >
                        {showLivePreview ? 'Show Poster' : 'Test Live Player'}
                      </button>
                    ) : null}
                    {thumbnailUrl ? (
                      <button
                        type="button"
                        onClick={() => setThumbnailUrl('')}
                        className="rounded-lg border border-white/15 px-2 py-1 text-[10px] font-semibold text-neutral-300 hover:border-[#00FF66]/45"
                      >
                        Use Auto
                      </button>
                    ) : null}
                    <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg border border-[#00FF66]/45 bg-[#00FF66]/10 px-2.5 py-1 text-[11px] font-bold text-[#00FF66] hover:bg-[#00FF66]/20">
                      <Image size={13} weight="bold" />
                      {uploadingAsset === 'image' ? 'Stamping...' : 'Upload Pic File'}
                      <input
                        type="file"
                        accept="image/*"
                        onChange={(e) => void handleAssetPick(e, 'image')}
                        className="hidden"
                      />
                    </label>
                  </div>
                </div>

                <div className="space-y-1">
                  <label className="block text-[11px] font-semibold text-neutral-300">
                    Background / Wallpaper Link (HTTPS URL — optional)
                  </label>
                  <input
                    type="url"
                    value={thumbnailUrl}
                    onChange={(e) => setThumbnailUrl(e.target.value)}
                    placeholder="Paste background image URL or leave blank to auto-derive from video link"
                    className="w-full rounded-xl border border-white/15 bg-[#050806] px-3 py-2 text-xs text-white outline-none focus:border-[#00FF66]"
                  />
                </div>

                {showLivePreview && mediaUrl.trim() ? (
                  <WatermarkPlayer
                    mediaId="qpk-live-preview"
                    title={title.trim() || 'PK All Preview'}
                    subtitle="Exact Link In-App Preview"
                    thumbnailUrl={thumbnailUrl || autoWallpaperUrl || HERO_TRAILER_IMG}
                    mediaUrl={detectedLink?.normalizedUrl || extractUrlFromEmbedSnippet(mediaUrl.trim())}
                    embedUrlOverride={resolvedUploadEmbed || undefined}
                    streamTypeOverride={resolvedUploadStreamType || undefined}
                    qualityBadge={qualityBadge || 'HD'}
                    isPremium={false}
                    alwaysWatermark
                    autoPlay
                    compact
                    onRequestPremium={() => {}}
                  />
                ) : (
                  <div className="relative aspect-video w-full overflow-hidden rounded-xl border border-[#00FF66]/30 bg-black">
                    <img
                      src={thumbnailUrl || autoWallpaperUrl || HERO_TRAILER_IMG}
                      alt={title || 'Video wallpaper preview'}
                      referrerPolicy="no-referrer"
                      className="h-full w-full object-cover"
                    />
                    {thumbnailUrl ? (
                      <img
                        src={PK_TRANSPARENT_WATERMARK_SVG}
                        alt=""
                        className="pointer-events-none absolute right-2 top-2 h-6 w-6 opacity-95 drop-shadow-[0_2px_6px_rgba(0,0,0,0.85)]"
                      />
                    ) : null}
                    {generatingWallpaper ? (
                      <span className="absolute bottom-2 left-2 rounded bg-black/80 px-2 py-0.5 text-[10px] font-semibold text-[#00FF66]">
                        Updating video wallpaper...
                      </span>
                    ) : null}
                  </div>
                )}
                <p className="text-[10px] text-neutral-400">
                  Generated automatically with pure PK All watermark — source branding stays hidden in-app.
                </p>
              </div>
            </div>

            <div>
              <label className="block text-xs font-medium text-neutral-300">Description</label>
              <textarea
                rows={3}
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                placeholder="Write description, storyline, or #hashtags..."
                className="mt-1 w-full rounded-xl border border-white/15 bg-[#050806] px-3 py-2 text-xs text-white outline-none focus:border-[#00FF66]"
              />
            </div>

            <div className="flex flex-wrap items-center gap-4 text-xs text-neutral-200">
              <label className="flex items-center gap-2">
                <input
                  type="checkbox"
                  checked={featured}
                  onChange={(e) => setFeatured(e.target.checked)}
                  className="h-4 w-4 accent-[#00FF66]"
                />
                Featured
              </label>
              <label className="flex items-center gap-2">
                <input
                  type="checkbox"
                  checked={trending}
                  onChange={(e) => setTrending(e.target.checked)}
                  className="h-4 w-4 accent-[#00FF66]"
                />
                Trending
              </label>
              <label className="flex items-center gap-2">
                <input
                  type="checkbox"
                  checked={popular}
                  onChange={(e) => setPopular(e.target.checked)}
                  className="h-4 w-4 accent-[#00FF66]"
                />
                Popular
              </label>
            </div>

            {uploadMsg ? (
              <div className="rounded-xl border border-[#00FF66]/35 bg-[#00FF66]/10 px-3.5 py-2.5 text-xs font-semibold text-[#00FF66]">
                {uploadMsg}
              </div>
            ) : null}
            {uploadErr ? (
              <div className="rounded-xl border border-red-500/40 bg-red-500/10 px-3.5 py-2.5 text-xs text-red-200">
                {uploadErr}
              </div>
            ) : null}

            <div className="flex justify-end">
              <button
                type="submit"
                disabled={submitting || uploadingAsset !== null}
                className="inline-flex items-center gap-2 rounded-xl bg-[#00FF66] px-6 py-2.5 text-xs font-bold text-[#050806] hover:bg-[#00E676] disabled:opacity-60"
              >
                <CloudArrowUp size={16} weight="bold" />
                {submitting ? 'Publishing...' : 'Publish to PK All'}
              </button>
            </div>
          </form>

          {/* Direct Uploaded Medias Quick Delete Panel */}
          <section className="space-y-3 rounded-3xl border border-white/10 bg-[#0B110D] p-5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h2 className="font-display text-sm font-bold text-white">
                  Uploaded Medias ({uploadedMediaItems.length})
                </h2>
                <p className="text-[11px] text-neutral-400">
                  Manage or delete any uploaded video, reel, movie, or audio right here.
                </p>
              </div>
              <button
                type="button"
                onClick={() => {
                  setLibFilter('uploaded');
                  setActiveTab('library');
                }}
                className="rounded-xl border border-[#00FF66]/35 bg-[#00FF66]/10 px-3 py-1.5 text-[11px] font-bold text-[#00FF66] hover:bg-[#00FF66]/20"
              >
                Open Full Library
              </button>
            </div>

            {libError ? (
              <div className="rounded-xl border border-red-500/40 bg-red-500/10 px-3 py-2 text-xs text-red-200">
                {libError}
              </div>
            ) : null}

            {uploadedMediaItems.length === 0 ? (
              <p className="rounded-2xl border border-dashed border-white/15 bg-[#050806] px-4 py-6 text-center text-xs text-neutral-400">
                No uploaded media items yet. Publish a video or link above to see it here.
              </p>
            ) : (
              <div className="grid gap-2.5 sm:grid-cols-2 lg:grid-cols-3">
                {uploadedMediaItems.slice(0, 9).map((item) => {
                  const isConfirming = confirmDeleteId === item.id;
                  return (
                    <div
                      key={item.id}
                      className="flex items-center justify-between gap-2.5 rounded-2xl border border-white/10 bg-[#050806] p-2.5"
                    >
                      <div className="flex min-w-0 items-center gap-2.5">
                        <img
                          src={item.thumbnailUrl}
                          alt={item.title}
                          referrerPolicy="no-referrer"
                          className="h-12 w-20 shrink-0 rounded-lg object-cover"
                        />
                        <div className="min-w-0">
                          <p className="truncate text-xs font-bold text-white">{item.title}</p>
                          <p className="truncate text-[10px] text-neutral-400">
                            {item.kind.replace('_', ' ')} · {item.qualityBadge || 'HD'}
                          </p>
                        </div>
                      </div>
                      {isConfirming ? (
                        <div className="flex shrink-0 items-center gap-1">
                          <button
                            type="button"
                            onClick={() => setConfirmDeleteId(null)}
                            className="rounded-lg border border-white/15 px-2 py-1 text-[10px] font-semibold text-neutral-300"
                          >
                            No
                          </button>
                          <button
                            type="button"
                            disabled={deletingId === item.id}
                            onClick={() => void handleDelete(item.id)}
                            className="rounded-lg bg-red-600 px-2 py-1 text-[10px] font-bold text-white"
                          >
                            {deletingId === item.id ? '...' : 'Yes'}
                          </button>
                        </div>
                      ) : (
                        <button
                          type="button"
                          onClick={() => setConfirmDeleteId(item.id)}
                          aria-label={`Delete ${item.title}`}
                          className="inline-flex shrink-0 items-center gap-1 rounded-lg border border-red-500/30 bg-red-500/10 px-2 py-1.5 text-[10px] font-semibold text-red-300 hover:bg-red-500/20"
                        >
                          <Trash size={12} weight="duotone" />
                          Delete
                        </button>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </section>
          </div>
        ) : null}

        {/* TAB 2: MANAGE LIBRARY */}
        {activeTab === 'library' ? (
          <section className="space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="no-scrollbar flex items-center gap-1.5 overflow-x-auto pb-1">
                <button
                  type="button"
                  onClick={() => setLibFilter('all')}
                  className={`whitespace-nowrap rounded-xl px-3 py-1.5 text-xs font-semibold ${
                    libFilter === 'all'
                      ? 'bg-[#00FF66] text-[#050806]'
                      : 'border border-white/10 bg-[#0B110D] text-neutral-300'
                  }`}
                >
                  All ({mediaList.length})
                </button>
                <button
                  type="button"
                  onClick={() => setLibFilter('uploaded')}
                  className={`whitespace-nowrap rounded-xl px-3 py-1.5 text-xs font-semibold ${
                    libFilter === 'uploaded'
                      ? 'bg-[#00FF66] text-[#050806]'
                      : 'border border-[#00FF66]/35 bg-[#00FF66]/10 text-[#00FF66]'
                  }`}
                >
                  Uploaded ({uploadedMediaItems.length})
                </button>
                {QPK_KINDS.map((opt) => (
                  <button
                    key={opt.kind}
                    type="button"
                    onClick={() => setLibFilter(opt.kind)}
                    className={`whitespace-nowrap rounded-xl px-3 py-1.5 text-xs font-semibold ${
                      libFilter === opt.kind
                        ? 'bg-[#00FF66] text-[#050806]'
                        : 'border border-white/10 bg-[#0B110D] text-neutral-300'
                    }`}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>

              <div className="flex items-center gap-2">
                <input
                  type="search"
                  value={libSearch}
                  onChange={(e) => setLibSearch(e.target.value)}
                  placeholder="Search media..."
                  className="rounded-xl border border-white/15 bg-[#0B110D] px-3 py-1.5 text-xs text-white outline-none focus:border-[#00FF66]"
                />
                <button
                  type="button"
                  onClick={() => qpkToken && void loadDashboardData(qpkToken)}
                  className="inline-flex h-8 w-8 items-center justify-center rounded-xl border border-white/15 bg-[#0B110D] text-neutral-300 hover:border-[#00FF66]/45 hover:text-[#00FF66]"
                  aria-label="Refresh library"
                >
                  <ArrowsClockwise size={14} weight="bold" className={loadingData ? 'animate-spin' : ''} />
                </button>
              </div>
            </div>

            {libError ? (
              <div className="rounded-xl border border-red-500/40 bg-red-500/10 px-3.5 py-2 text-xs text-red-200">
                {libError}
              </div>
            ) : null}

            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
              {filteredLibrary.map((item) => {
                const isAddingEp = epTargetId === item.id;
                const isDeleting = confirmDeleteId === item.id;

                return (
                  <div
                    key={item.id}
                    className="flex flex-col gap-2.5 rounded-2xl border border-white/10 bg-[#0B110D] p-3"
                  >
                    <div className="flex items-start gap-3">
                      <img
                        src={item.thumbnailUrl}
                        alt={item.title}
                        referrerPolicy="no-referrer"
                        className="h-16 w-20 shrink-0 rounded-xl object-cover"
                      />
                      <div className="min-w-0 flex-1">
                        <span className="rounded bg-[#00FF66]/15 px-1.5 py-0.5 text-[10px] font-bold uppercase text-[#00FF66]">
                          {item.kind.replace('_', ' ')}
                        </span>
                        <h3 className="mt-1 truncate text-xs font-bold text-white">{item.title}</h3>
                        <p className="truncate text-[10px] text-neutral-400">
                          {item.category} · {item.qualityBadge || 'HD'} · {item.year}
                        </p>
                      </div>
                    </div>

                    {isAddingEp ? (
                      <div className="space-y-2 border-t border-white/10 pt-2">
                        <div className="grid grid-cols-2 gap-2">
                          <input
                            type="text"
                            value={epLabel}
                            onChange={(e) => setEpLabel(e.target.value)}
                            placeholder="S1 EP34"
                            className="rounded-lg border border-white/15 bg-[#050806] px-2.5 py-1.5 text-xs text-white outline-none focus:border-[#00FF66]"
                          />
                          <input
                            type="text"
                            value={epQuality}
                            onChange={(e) => setEpQuality(e.target.value)}
                            placeholder="4K"
                            className="rounded-lg border border-white/15 bg-[#050806] px-2.5 py-1.5 text-xs text-white outline-none focus:border-[#00FF66]"
                          />
                        </div>
                        <input
                          type="text"
                          value={epTitle}
                          onChange={(e) => setEpTitle(e.target.value)}
                          placeholder="Episode title (optional)"
                          className="w-full rounded-lg border border-white/15 bg-[#050806] px-2.5 py-1.5 text-xs text-white outline-none focus:border-[#00FF66]"
                        />
                        <input
                          type="url"
                          value={epUrl}
                          onChange={(e) => setEpUrl(e.target.value)}
                          placeholder="Episode video URL"
                          className="w-full rounded-lg border border-white/15 bg-[#050806] px-2.5 py-1.5 text-xs text-white outline-none focus:border-[#00FF66]"
                        />
                        <div className="flex justify-end gap-1.5">
                          <button
                            type="button"
                            onClick={() => setEpTargetId(null)}
                            className="rounded-lg border border-white/15 px-2.5 py-1 text-[10px] font-semibold text-neutral-300"
                          >
                            Cancel
                          </button>
                          <button
                            type="button"
                            disabled={savingEp}
                            onClick={() => void handleAddEpisode(item)}
                            className="inline-flex items-center gap-1 rounded-lg bg-[#00FF66] px-2.5 py-1 text-[10px] font-bold text-[#050806]"
                          >
                            <Plus size={11} weight="bold" />
                            {savingEp ? 'Adding...' : 'Add Episode'}
                          </button>
                        </div>
                      </div>
                    ) : (
                      <div className="flex flex-wrap items-center justify-between gap-1.5 border-t border-white/10 pt-2">
                        {isDeleting ? (
                          <div className="flex w-full items-center justify-end gap-1.5">
                            <button
                              type="button"
                              onClick={() => setConfirmDeleteId(null)}
                              className="rounded-lg border border-white/15 px-2 py-1 text-[10px] font-semibold text-neutral-300"
                            >
                              Cancel
                            </button>
                            <button
                              type="button"
                              disabled={deletingId === item.id}
                              onClick={() => void handleDelete(item.id)}
                              className="rounded-lg bg-red-600 px-2 py-1 text-[10px] font-bold text-white"
                            >
                              {deletingId === item.id ? 'Deleting...' : 'Confirm Delete'}
                            </button>
                          </div>
                        ) : (
                          <>
                            <div className="flex flex-wrap items-center gap-1.5">
                              <button
                                type="button"
                                onClick={() => setWatchItem(item)}
                                className="inline-flex items-center gap-1 rounded-lg bg-[#00FF66] px-2.5 py-1 text-[10px] font-bold text-[#050806] hover:bg-[#00E676]"
                              >
                                <Play size={10} weight="fill" />
                                Watch
                              </button>
                              <button
                                type="button"
                                onClick={() => openFullEditModal(item)}
                                className="inline-flex items-center gap-1 rounded-lg border border-white/15 px-2 py-1 text-[10px] font-semibold text-neutral-200 hover:border-[#00FF66]/45 hover:text-[#00FF66]"
                              >
                                <PencilSimple size={11} weight="duotone" />
                                Edit
                              </button>
                              {item.kind === 'agasobanuye' ? (
                                <button
                                  type="button"
                                  onClick={() => {
                                    setEpTargetId(item.id);
                                    setEpLabel(`S1 EP${(item.episodes?.length || 0) + 1}`);
                                    setEditingId(null);
                                    setConfirmDeleteId(null);
                                  }}
                                  className="inline-flex items-center gap-1 rounded-lg border border-[#00FF66]/35 bg-[#00FF66]/10 px-2 py-1 text-[10px] font-semibold text-[#00FF66]"
                                >
                                  <Plus size={11} weight="bold" />
                                  Ep
                                </button>
                              ) : null}
                            </div>
                            <button
                              type="button"
                              onClick={() => setConfirmDeleteId(item.id)}
                              className="inline-flex items-center gap-1 rounded-lg border border-red-500/30 bg-red-500/10 px-2 py-1 text-[10px] font-semibold text-red-300"
                            >
                              <Trash size={11} weight="duotone" />
                              Delete
                            </button>
                          </>
                        )}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          </section>
        ) : null}

        {/* TAB 3: INSTANT PAYMENT INBOX */}
        {activeTab === 'payments' ? (
          <section className="space-y-4">
            <div className="rounded-3xl border border-[#00FF66]/25 bg-[#0B110D] p-5">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="flex items-center gap-2.5">
                  <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-[#00FF66]/15 text-[#00FF66]">
                    <BellRinging size={19} weight="duotone" />
                  </div>
                  <div>
                    <h2 className="font-display text-sm font-bold text-white">
                      Instant Silent Payment Inbox
                    </h2>
                    <p className="text-[11px] text-neutral-400">
                      WhatsApp is hidden from payers · Proof &amp; uncropped screenshots arrive automatically here and on your configured alert channels
                    </p>
                  </div>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    disabled={testAlertBusy}
                    onClick={() => void handleSendTestAlert()}
                    className="inline-flex items-center gap-1.5 rounded-xl border border-[#FFCC00]/40 bg-[#FFCC00]/10 px-3 py-2 text-[11px] font-bold text-[#FFCC00] hover:bg-[#FFCC00]/20 disabled:opacity-60"
                  >
                    <BellRinging size={13} weight="bold" />
                    {testAlertBusy ? 'Sending...' : 'Send Test Alert'}
                  </button>
                  <button
                    type="button"
                    disabled={paymentsLoading}
                    onClick={() => void refreshPayments()}
                    className="inline-flex items-center gap-1.5 rounded-xl border border-[#00FF66]/40 bg-[#00FF66]/10 px-3 py-2 text-[11px] font-bold text-[#00FF66] hover:bg-[#00FF66]/20 disabled:opacity-60"
                  >
                    <ArrowsClockwise size={13} weight="bold" className={paymentsLoading ? 'animate-spin' : ''} />
                    Refresh
                  </button>
                </div>
              </div>

              {/* Configured Silent Alert Channels */}
              <div className="mt-4 grid grid-cols-2 gap-2 sm:grid-cols-5">
                {[
                  { label: 'In-App Inbox', active: true },
                  { label: 'Telegram Alerts', active: Boolean(alertChannels?.telegram ?? status?.connections.paymentAlerts?.telegram) },
                  { label: 'Discord Hook', active: Boolean(alertChannels?.discord ?? status?.connections.paymentAlerts?.discord) },
                  { label: 'Silent WhatsApp API', active: Boolean(alertChannels?.whatsappCloud ?? status?.connections.paymentAlerts?.whatsappCloud) },
                  { label: 'Social Webhook', active: Boolean(alertChannels?.webhook ?? status?.connections.paymentAlerts?.webhook) },
                ].map((ch) => (
                  <div
                    key={ch.label}
                    className={`rounded-xl border px-3 py-2 text-[10px] ${
                      ch.active
                        ? 'border-[#00FF66]/40 bg-[#00FF66]/10 text-[#00FF66]'
                        : 'border-white/10 bg-[#050806] text-neutral-400'
                    }`}
                  >
                    <p className="font-bold text-white">{ch.label}</p>
                    <p className="mt-0.5 font-semibold">{ch.active ? 'Auto-Alert ON' : 'Set env vars'}</p>
                  </div>
                ))}
              </div>

              {testAlertResult ? (
                <p className="mt-3 rounded-xl border border-white/10 bg-[#050806] px-3 py-2 font-mono-tabular text-[10px] text-[#00FF66]">
                  Test Result: {testAlertResult}
                </p>
              ) : null}

              {paymentsError ? (
                <p className="mt-3 rounded-xl border border-red-500/35 bg-red-500/10 px-3 py-2 text-xs text-red-300">
                  {paymentsError}
                </p>
              ) : null}
            </div>

            {/* Filter Pills */}
            <div className="flex flex-wrap items-center gap-1.5">
              {(
                [
                  { id: 'all', label: `All (${payments.length})` },
                  {
                    id: 'pending',
                    label: `Pending (${payments.filter((r) => (r.verificationStatus || 'pending') === 'pending').length})`,
                  },
                  {
                    id: 'confirmed',
                    label: `Confirmed (${payments.filter((r) => r.verificationStatus === 'confirmed').length})`,
                  },
                  {
                    id: 'rejected',
                    label: `Rejected (${payments.filter((r) => r.verificationStatus === 'rejected').length})`,
                  },
                ] as const
              ).map((pill) => (
                <button
                  key={pill.id}
                  type="button"
                  onClick={() => setPaymentFilter(pill.id)}
                  className={`rounded-xl border px-3 py-1.5 text-[11px] font-bold transition-colors ${
                    paymentFilter === pill.id
                      ? 'border-[#00FF66] bg-[#00FF66]/15 text-[#00FF66]'
                      : 'border-white/10 bg-[#0B110D] text-neutral-300 hover:border-white/25'
                  }`}
                >
                  {pill.label}
                </button>
              ))}
            </div>

            {/* Receipts List */}
            {(() => {
              const filteredPayments = payments.filter((r) => {
                const st = r.verificationStatus || 'pending';
                return paymentFilter === 'all' ? true : st === paymentFilter;
              });
              if (filteredPayments.length === 0) {
                return (
                  <div className="rounded-3xl border border-white/10 bg-[#0B110D] p-8 text-center">
                    <Receipt size={28} weight="duotone" className="mx-auto text-neutral-500" />
                    <p className="mt-2 text-xs font-semibold text-neutral-300">
                      No payment submissions in this view yet.
                    </p>
                    <p className="mt-1 text-[11px] text-neutral-500">
                      As soon as a user submits a payment screenshot, it appears here automatically in under one second.
                    </p>
                  </div>
                );
              }
              return (
                <div className="grid gap-4 md:grid-cols-2">
                  {filteredPayments.map((rcpt) => {
                    const st = rcpt.verificationStatus || 'pending';
                    const isBusy = decisionBusyId === rcpt.id;
                    const imgSrc = rcpt.screenshotPublicUrl || rcpt.screenshotUrl;
                    return (
                      <article
                        key={rcpt.id}
                        className="flex flex-col gap-3 rounded-3xl border border-white/10 bg-[#0B110D] p-4"
                      >
                        <div className="flex items-start justify-between gap-2">
                          <div className="min-w-0">
                            <p className="truncate text-sm font-bold text-white">
                              {rcpt.username}{' '}
                              <span className="text-xs font-normal text-neutral-400">
                                ({rcpt.countryName} {rcpt.dialCode})
                              </span>
                            </p>
                            <p className="font-mono-tabular text-xs font-extrabold text-[#00FF66]">
                              {rcpt.amount.toLocaleString()} {rcpt.currency} · {rcpt.planLabel}
                            </p>
                          </div>
                          <span
                            className={`shrink-0 rounded-lg border px-2 py-0.5 text-[10px] font-bold uppercase ${
                              st === 'confirmed'
                                ? 'border-[#00FF66]/40 bg-[#00FF66]/15 text-[#00FF66]'
                                : st === 'rejected'
                                  ? 'border-red-500/40 bg-red-500/15 text-red-300'
                                  : 'border-[#FFCC00]/40 bg-[#FFCC00]/15 text-[#FFCC00]'
                            }`}
                          >
                            {st}
                          </span>
                        </div>

                        <div className="space-y-1 rounded-xl border border-white/10 bg-[#050806] p-2.5 text-[11px] text-neutral-300">
                          <div className="flex justify-between gap-2">
                            <span className="text-neutral-400">Ref</span>
                            <span className="font-mono-tabular font-bold text-white">{rcpt.transactionRef}</span>
                          </div>
                          <div className="flex justify-between gap-2">
                            <span className="text-neutral-400">Method</span>
                            <span className="truncate text-right text-neutral-200">{rcpt.paymentMethod}</span>
                          </div>
                          <div className="flex justify-between gap-2">
                            <span className="text-neutral-400">Sender</span>
                            <span className="truncate text-right text-neutral-200">{rcpt.senderContact}</span>
                          </div>
                          <div className="flex justify-between gap-2">
                            <span className="text-neutral-400">Receiver</span>
                            <span className="font-mono-tabular text-neutral-200">
                              {rcpt.receiverPhoneMasked || maskPhone(rcpt.receiverPhone)}
                            </span>
                          </div>
                          <div className="flex justify-between gap-2">
                            <span className="text-neutral-400">Paid At</span>
                            <span className="font-mono-tabular text-[#00FF66]">
                              {formatExactTimestamp(rcpt.paidAt)}
                            </span>
                          </div>
                          <div className="flex justify-between gap-2">
                            <span className="text-neutral-400">Auto-Restore</span>
                            <span className="font-mono-tabular text-[#FFCC00]">
                              {formatExactTimestamp(rcpt.expiresAt)}
                            </span>
                          </div>
                        </div>

                        {imgSrc ? (
                          <button
                            type="button"
                            onClick={() =>
                              setZoomScreenshot({
                                url: imgSrc,
                                title: `${rcpt.username} · ${rcpt.amount.toLocaleString()} ${rcpt.currency} (${rcpt.transactionRef})`,
                              })
                            }
                            className="group relative overflow-hidden rounded-xl border border-white/15 bg-black p-1 text-left"
                          >
                            <img
                              src={imgSrc}
                              alt={`Payment proof from ${rcpt.username}`}
                              className="max-h-56 w-full rounded-lg bg-black object-contain"
                            />
                            <span className="absolute bottom-2 right-2 rounded-lg bg-black/80 px-2 py-0.5 text-[10px] font-bold text-[#00FF66] opacity-90 group-hover:opacity-100">
                              Tap to zoom full
                            </span>
                          </button>
                        ) : null}

                        {Array.isArray(rcpt.alertDeliveries) && rcpt.alertDeliveries.length > 0 ? (
                          <div className="flex flex-wrap gap-1">
                            {rcpt.alertDeliveries.map((d, idx) => (
                              <span
                                key={`${d.channel}-${idx}`}
                                className={`rounded-md border px-1.5 py-0.5 text-[9px] font-semibold ${
                                  d.status === 'sent'
                                    ? 'border-[#00FF66]/30 bg-[#00FF66]/10 text-[#00FF66]'
                                    : 'border-red-500/30 bg-red-500/10 text-red-300'
                                }`}
                              >
                                {d.channel}: {d.status}
                              </span>
                            ))}
                          </div>
                        ) : null}

                        <div className="grid grid-cols-2 gap-2 pt-1">
                          <button
                            type="button"
                            disabled={isBusy || st === 'confirmed'}
                            onClick={() => void handlePaymentDecision(rcpt.id, 'confirmed')}
                            className="inline-flex items-center justify-center gap-1.5 rounded-xl bg-[#00FF66] py-2 text-[11px] font-extrabold text-[#050806] hover:brightness-110 disabled:opacity-45"
                          >
                            <CheckCircle size={14} weight="fill" />
                            <span>{st === 'confirmed' ? 'Confirmed' : 'Confirm Paid'}</span>
                          </button>
                          <button
                            type="button"
                            disabled={isBusy || st === 'rejected'}
                            onClick={() => void handlePaymentDecision(rcpt.id, 'rejected')}
                            className="inline-flex items-center justify-center gap-1.5 rounded-xl border border-red-500/40 bg-red-500/10 py-2 text-[11px] font-bold text-red-300 hover:bg-red-500/20 disabled:opacity-45"
                          >
                            <XCircle size={14} weight="fill" />
                            <span>{st === 'rejected' ? 'Rejected' : 'Reject & Restore'}</span>
                          </button>
                        </div>
                      </article>
                    );
                  })}
                </div>
              );
            })()}
          </section>
        ) : null}

        {/* TAB 4: CONNECTIONS & STATS */}
        {activeTab === 'connections' ? (
          <section className="grid gap-4 sm:grid-cols-2">
            <div className="space-y-3 rounded-3xl border border-white/10 bg-[#0B110D] p-5">
              <h2 className="font-display text-sm font-bold text-white">Connected Services</h2>
              <div className="space-y-2.5 text-xs">
                <div className="rounded-xl border border-white/10 bg-[#050806] p-3">
                  <p className="font-bold text-[#00FF66]">Firebase Firestore</p>
                  <p className="mt-1 text-[11px] text-neutral-300">
                    Project: {status?.connections.firestore.projectId || 'Not set'}
                  </p>
                  <p className="break-all text-[11px] text-neutral-400">
                    Database: {status?.connections.firestore.databaseId || 'Not set'}
                  </p>
                  {!firebaseConnected ? (
                    <button
                      type="button"
                      onClick={() => void handleConnectGoogleFirestore()}
                      className="mt-2 rounded-lg bg-[#00FF66] px-3 py-1.5 text-[11px] font-bold text-[#050806]"
                    >
                      Connect Google to Sync Firestore
                    </button>
                  ) : null}
                </div>

                <div className="rounded-xl border border-white/10 bg-[#050806] p-3">
                  <p className="font-bold text-[#00FF66]">Cloudinary Media Storage</p>
                  <p className="mt-1 text-[11px] text-neutral-300">
                    Cloud Name: {status?.connections.cloudinary.cloudName || 'memtnatf'}
                  </p>
                  <p className="text-[11px] text-neutral-400">
                    Preset: {status?.connections.cloudinary.uploadPreset || 'Popkein'}
                  </p>
                </div>

                <div className="rounded-xl border border-white/10 bg-[#050806] p-3">
                  <p className="font-bold text-[#00FF66]">Supabase PostgreSQL Mirror</p>
                  <p className="mt-1 text-[11px] text-neutral-300">
                    Status:{' '}
                    {status?.connections.supabase.configured
                      ? 'Connected & auto-mirroring'
                      : 'Optional — set SUPABASE_URL and SUPABASE_ANON_KEY in environment variables'}
                  </p>
                </div>

                <div className="space-y-2 rounded-xl border border-[#00FF66]/25 bg-[#050806] p-3">
                  <p className="font-bold text-[#00FF66]">MTN MoMo Order Payout</p>
                  <p className="text-[11px] text-neutral-300">
                    Receiver:{' '}
                    <span className="font-mono-tabular font-bold text-white">
                      {status?.connections.momoPayout?.maskedReceiverPhone || '25078****045'}
                    </span>
                  </p>
                  <p className="text-[11px] text-neutral-400">
                    Environment: {status?.connections.momoPayout?.targetEnv || 'sandbox'} · Currency:{' '}
                    {status?.connections.momoPayout?.currency || 'EUR'}
                  </p>
                  <div className="flex items-center gap-2 pt-1">
                    <input
                      type="number"
                      min={1}
                      value={payoutAmount}
                      onChange={(e) => setPayoutAmount(e.target.value)}
                      aria-label="Payout amount"
                      className="w-28 rounded-lg border border-white/15 bg-[#0B110D] px-2.5 py-1.5 font-mono-tabular text-xs text-white outline-none focus:border-[#00FF66]"
                    />
                    <button
                      type="button"
                      disabled={payoutBusy}
                      onClick={() => void handleTestPayout()}
                      className="rounded-lg bg-[#00FF66] px-3 py-1.5 text-[11px] font-bold text-[#050806] disabled:opacity-60"
                    >
                      {payoutBusy ? 'Preparing...' : 'Build Payout Payload'}
                    </button>
                  </div>
                  {payoutStatus ? (
                    <p className="font-mono-tabular text-[10px] text-[#00FF66]">{payoutStatus}</p>
                  ) : null}
                </div>
              </div>
            </div>

            <div className="space-y-3 rounded-3xl border border-white/10 bg-[#0B110D] p-5">
              <h2 className="font-display text-sm font-bold text-white">Media Count by Section</h2>
              <div className="grid grid-cols-2 gap-2.5">
                {QPK_KINDS.map((opt) => (
                  <div
                    key={opt.kind}
                    className="rounded-xl border border-white/10 bg-[#050806] p-3"
                  >
                    <p className="text-[11px] text-neutral-400">{opt.label}</p>
                    <p className="font-mono-tabular mt-1 text-lg font-extrabold text-[#00FF66]">
                      {status?.counts[opt.kind] || 0}
                    </p>
                  </div>
                ))}
              </div>
            </div>

            {/* Automated 5-Minute Daily Feed Sync Manager (Owner Only) */}
            <div className="space-y-4 rounded-3xl border border-[#00FF66]/25 bg-[#0B110D] p-5 lg:col-span-2">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <h2 className="font-display text-sm font-bold text-white">
                    Auto-Sync Feed Schedule (Every 5 Minutes Daily · All Year)
                  </h2>
                  <p className="mt-0.5 text-[11px] text-neutral-400">
                    Automatically pulls only fresh direct media (no old releases) into Agasobanuyekeinnow, Trailers, Gaming, Sports Highlights, Short Reels, Global Comedy (TikTok / Instagram / Facebook), Everyday Life Tricks &amp; Tips &amp; Music — with description, year, translator portrait, country, lyrics, download links, and PK All branding.
                  </p>
                </div>
                <button
                  type="button"
                  disabled={syncBusy || Boolean(syncStatus?.isRunning)}
                  onClick={() => void handleRunCatalogSyncNow()}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-[#00FF66] px-3.5 py-2 text-xs font-bold text-[#050806] hover:bg-[#00E676] disabled:opacity-60"
                >
                  <ArrowsClockwise size={14} weight="bold" className={syncBusy ? 'animate-spin' : ''} />
                  {syncBusy ? 'Syncing...' : 'Sync Now'}
                </button>
              </div>

              <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4 text-xs">
                <div className="rounded-xl border border-white/10 bg-[#050806] p-3">
                  <p className="text-[10px] text-neutral-400">Interval</p>
                  <p className="font-mono-tabular mt-0.5 font-bold text-[#00FF66]">
                    Every 5 min · Daily
                  </p>
                  <p className="text-[10px] text-neutral-400">
                    {syncStatus?.permanentStorage ? 'Permanent storage · 365 days/yr' : 'Continuous sync · 288/day'}
                  </p>
                </div>
                <div className="rounded-xl border border-white/10 bg-[#050806] p-3">
                  <p className="text-[10px] text-neutral-400">Last Sync</p>
                  <p className="font-mono-tabular mt-0.5 font-bold text-white">
                    {syncStatus?.lastSyncAt
                      ? formatExactTimestamp(syncStatus.lastSyncAt)
                      : 'Pending boot sync'}
                  </p>
                </div>
                <div className="rounded-xl border border-white/10 bg-[#050806] p-3">
                  <p className="text-[10px] text-neutral-400">Next Sync</p>
                  <p className="font-mono-tabular mt-0.5 font-bold text-white">
                    {syncStatus?.nextSyncAt
                      ? formatExactTimestamp(syncStatus.nextSyncAt)
                      : 'Auto-scheduled'}
                  </p>
                </div>
                <div className="rounded-xl border border-white/10 bg-[#050806] p-3">
                  <p className="text-[10px] text-neutral-400">Fresh Items</p>
                  <p className="font-mono-tabular mt-0.5 font-bold text-[#00FF66]">
                    {syncStatus?.totalAutoItems ?? 0}
                  </p>
                </div>
              </div>

              {syncMsg ? (
                <p className="rounded-xl border border-[#00FF66]/30 bg-[#00FF66]/10 px-3 py-2 text-[11px] font-semibold text-[#00FF66]">
                  {syncMsg}
                </p>
              ) : null}

              <form onSubmit={handleAddFeedSource} className="grid gap-2.5 rounded-2xl border border-white/10 bg-[#050806] p-3.5 sm:grid-cols-12">
                <input
                  type="text"
                  value={newFeedLabel}
                  onChange={(e) => setNewFeedLabel(e.target.value)}
                  placeholder="Feed label (e.g. Kinyarwanda Series)"
                  className="rounded-xl border border-white/15 bg-[#0B110D] px-3 py-2 text-xs text-white outline-none focus:border-[#00FF66] sm:col-span-3"
                />
                <select
                  value={newFeedKind}
                  onChange={(e) => setNewFeedKind(e.target.value as Exclude<MediaKind, 'news'>)}
                  className="rounded-xl border border-white/15 bg-[#0B110D] px-3 py-2 text-xs text-white outline-none focus:border-[#00FF66] sm:col-span-2"
                >
                  <option value="agasobanuye">Agasobanuyekeinnow</option>
                  <option value="trailer">Movie Trailers</option>
                  <option value="gaming">Gaming Videos</option>
                  <option value="sports_player">Play Highlights</option>
                  <option value="music_audio">Music Audio</option>
                  <option value="music_video">Music Video</option>
                  <option value="reel">Reels</option>
                </select>
                <input
                  type="url"
                  value={newFeedUrl}
                  onChange={(e) => setNewFeedUrl(e.target.value)}
                  placeholder="Paste private JSON, RSS, or listing feed URL"
                  className="rounded-xl border border-white/15 bg-[#0B110D] px-3 py-2 text-xs text-white outline-none focus:border-[#00FF66] sm:col-span-4"
                />
                {newFeedKind === 'agasobanuye' ? (
                  <select
                    value={newFeedTranslator}
                    onChange={(e) => setNewFeedTranslator(e.target.value)}
                    className="rounded-xl border border-white/15 bg-[#0B110D] px-3 py-2 text-xs text-white outline-none focus:border-[#00FF66] sm:col-span-2"
                  >
                    {TRANSLATORS.map((t) => (
                      <option key={t.id} value={t.name}>
                        {t.name}
                      </option>
                    ))}
                  </select>
                ) : (
                  <div className="hidden sm:col-span-2 sm:block" />
                )}
                <button
                  type="submit"
                  disabled={savingFeed}
                  className="rounded-xl bg-[#00FF66] px-3 py-2 text-xs font-bold text-[#050806] hover:bg-[#00E676] disabled:opacity-60 sm:col-span-1"
                >
                  {savingFeed ? '...' : 'Add'}
                </button>
              </form>

              {syncStatus && syncStatus.feeds.length > 0 ? (
                <div className="space-y-2">
                  {syncStatus.feeds.map((feed) => (
                    <div
                      key={feed.id}
                      className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-white/10 bg-[#050806] px-3 py-2 text-xs"
                    >
                      <div className="min-w-0">
                        <p className="truncate font-bold text-white">
                          {feed.label}{' '}
                          <span className="text-[10px] font-semibold text-[#00FF66]">
                            · {feed.kind}
                          </span>
                          {feed.translatorName ? (
                            <span className="text-[10px] font-normal text-neutral-400">
                              {' '}
                              · {feed.translatorName}
                            </span>
                          ) : null}
                        </p>
                        <p className="truncate text-[10px] text-neutral-500">
                          Private feed connected · Fresh releases only
                        </p>
                      </div>
                      {!feed.id.startsWith('env-') ? (
                        <button
                          type="button"
                          onClick={() => void handleRemoveFeedSource(feed.id)}
                          className="rounded-lg border border-red-500/30 bg-red-500/10 px-2.5 py-1 text-[10px] font-semibold text-red-300"
                        >
                          Remove
                        </button>
                      ) : (
                        <span className="text-[10px] font-semibold text-neutral-500">Configured</span>
                      )}
                    </div>
                  ))}
                </div>
              ) : null}
            </div>

            {/* Official 20 Translator Portraits Manager */}
            <div className="space-y-4 rounded-3xl border border-[#00FF66]/25 bg-[#0B110D] p-5 lg:col-span-2">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h2 className="font-display text-sm font-bold text-white">
                    Translator Pictures ({translatorList.length})
                  </h2>
                  <p className="mt-0.5 text-[11px] text-neutral-400">
                    Upload a real photo from your device or paste an HTTPS portrait URL for each official translator. Updates immediately appear across Agasobanuyekeinnow.
                  </p>
                </div>
              </div>

              {translatorMsg ? (
                <p className="rounded-xl border border-[#00FF66]/30 bg-[#00FF66]/10 px-3 py-2 text-[11px] font-semibold text-[#00FF66]">
                  {translatorMsg}
                </p>
              ) : null}

              <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
                {translatorList.map((tr) => {
                  const busy = savingTranslator === tr.name;
                  const draft = translatorUrlDrafts[tr.name] || '';
                  return (
                    <div
                      key={tr.id}
                      className="flex flex-col gap-2.5 rounded-2xl border border-white/10 bg-[#050806] p-3"
                    >
                      <div className="flex items-center gap-3">
                        <img
                          src={tr.avatar}
                          alt={tr.name}
                          referrerPolicy="no-referrer"
                          className="h-12 w-12 shrink-0 rounded-full border border-[#00FF66]/50 object-cover"
                        />
                        <div className="min-w-0 flex-1">
                          <p className="truncate text-xs font-bold text-white">{tr.name}</p>
                          <p className="truncate text-[10px] text-neutral-400">{tr.specialty}</p>
                        </div>
                      </div>

                      <div className="flex items-center gap-1.5">
                        <input
                          type="url"
                          value={draft}
                          onChange={(e) =>
                            setTranslatorUrlDrafts((prev) => ({
                              ...prev,
                              [tr.name]: e.target.value,
                            }))
                          }
                          placeholder="Paste HTTPS photo URL..."
                          className="min-w-0 flex-1 rounded-lg border border-white/15 bg-[#0B110D] px-2.5 py-1.5 text-[11px] text-white outline-none focus:border-[#00FF66]"
                        />
                        <button
                          type="button"
                          disabled={busy || !draft.trim()}
                          onClick={() => void handleSaveTranslatorAvatar(tr.name, draft.trim())}
                          className="shrink-0 rounded-lg bg-[#00FF66] px-2.5 py-1.5 text-[10px] font-bold text-[#050806] hover:bg-[#00E676] disabled:opacity-45"
                        >
                          {busy ? '...' : 'Save'}
                        </button>
                      </div>

                      <div className="flex items-center gap-1.5">
                        <label className="inline-flex flex-1 cursor-pointer items-center justify-center gap-1.5 rounded-lg border border-[#00FF66]/35 bg-[#00FF66]/10 px-2.5 py-1.5 text-[10px] font-semibold text-[#00FF66] hover:bg-[#00FF66]/20">
                          <CloudArrowUp size={13} weight="bold" />
                          <span>{busy ? 'Uploading...' : 'Upload Photo'}</span>
                          <input
                            type="file"
                            accept="image/png,image/jpeg,image/webp"
                            disabled={busy}
                            onChange={(e) => void handleTranslatorFileUpload(tr.name, e)}
                            className="hidden"
                          />
                        </label>
                        {tr.hasCustomPhoto ? (
                          <button
                            type="button"
                            disabled={busy}
                            onClick={() => void handleSaveTranslatorAvatar(tr.name, '')}
                            className="shrink-0 rounded-lg border border-white/15 bg-white/5 px-2.5 py-1.5 text-[10px] font-semibold text-neutral-300 hover:border-red-400/50 hover:text-red-300 disabled:opacity-45"
                          >
                            Reset
                          </button>
                        ) : null}
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          </section>
        ) : null}

        {activeTab === 'database' ? (
          <QpkDatabaseTab
            qpkToken={qpkToken}
            firestoreDbId={status?.connections.firestore.databaseId}
            onSyncNow={handleRunCatalogSyncNow}
          />
        ) : null}
      </main>

      {/* Watch Uploaded Video Modal (plays exact link or embedded player inside QPK) */}
      {watchItem ? (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/90 p-4 backdrop-blur-sm"
          onClick={() => setWatchItem(null)}
        >
          <div
            className="w-full max-w-3xl space-y-3 rounded-2xl border border-[#00FF66]/40 bg-[#050806] p-4 shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between gap-2">
              <div className="min-w-0">
                <p className="truncate font-display text-sm font-bold text-white">
                  {watchItem.title}
                </p>
                <p className="truncate text-[11px] text-neutral-400">
                  {watchItem.country ? `${watchItem.country} · ` : ''}
                  {watchItem.genres?.length ? watchItem.genres.join(', ') : watchItem.category} ·{' '}
                  {watchItem.year}
                </p>
              </div>
              <div className="flex shrink-0 items-center gap-2">
                <button
                  type="button"
                  onClick={() => {
                    const target = watchItem;
                    setWatchItem(null);
                    openFullEditModal(target);
                  }}
                  className="inline-flex items-center gap-1 rounded-xl border border-[#00FF66]/40 bg-[#00FF66]/10 px-3 py-1.5 text-xs font-bold text-[#00FF66] hover:bg-[#00FF66]/20"
                >
                  <PencilSimple size={13} weight="duotone" />
                  Edit Video
                </button>
                <button
                  type="button"
                  onClick={() => setWatchItem(null)}
                  aria-label="Close watch modal"
                  className="flex h-8 w-8 items-center justify-center rounded-xl bg-white/10 text-white hover:bg-white/20"
                >
                  <X size={16} weight="bold" />
                </button>
              </div>
            </div>

            <WatermarkPlayer
              mediaId={`qpk-watch-${watchItem.id}`}
              title={watchItem.title}
              subtitle={`${watchItem.translatorName || watchItem.creatorName || 'Qpk Official'} · ${watchItem.year}`}
              thumbnailUrl={watchItem.thumbnailUrl || HERO_TRAILER_IMG}
              mediaUrl={watchItem.mediaUrl}
              embedUrlOverride={watchItem.embedUrl}
              streamTypeOverride={watchItem.streamType}
              downloadUrl={watchItem.downloadUrl}
              qualityBadge={watchItem.qualityBadge || 'HD'}
              isPremium={false}
              alwaysWatermark
              autoPlay
              onRequestPremium={() => {}}
            />
          </div>
        </div>
      ) : null}

      {/* Full Edit Video Modal (All Requirements: Country, Genres, Wallpaper URL, Player Link, Type, Translator, Lyrics, Flags) */}
      {editingItem ? (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/90 p-3 backdrop-blur-sm sm:p-5"
          onClick={() => {
            setEditingItem(null);
            setEditingId(null);
          }}
        >
          <div
            className="max-h-[92vh] w-full max-w-3xl overflow-y-auto rounded-2xl border border-[#00FF66]/40 bg-[#0B110D] p-5 shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="mb-4 flex items-center justify-between gap-2 border-b border-white/10 pb-3">
              <div>
                <h2 className="font-display text-base font-bold text-white">
                  Edit Video Details
                </h2>
                <p className="text-[11px] text-neutral-400">
                  Update link, embedded player URL, wallpaper, country, genres, and metadata.
                </p>
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => {
                    const previewTarget: MediaItem = {
                      ...editingItem,
                      title: editTitle || editingItem.title,
                      mediaUrl: extractUrlFromEmbedSnippet(editMediaUrl) || editMediaUrl,
                      embedUrl: editEmbedUrl
                        ? extractUrlFromEmbedSnippet(editEmbedUrl)
                        : undefined,
                      streamType: editStreamType || undefined,
                      thumbnailUrl: editThumbnailUrl || editingItem.thumbnailUrl,
                      qualityBadge: editBadge || editingItem.qualityBadge,
                    };
                    setWatchItem(previewTarget);
                  }}
                  className="inline-flex items-center gap-1 rounded-xl border border-[#00FF66]/40 bg-[#00FF66]/10 px-3 py-1.5 text-xs font-bold text-[#00FF66] hover:bg-[#00FF66]/20"
                >
                  <Play size={12} weight="fill" />
                  Watch
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setEditingItem(null);
                    setEditingId(null);
                  }}
                  aria-label="Close edit modal"
                  className="flex h-8 w-8 items-center justify-center rounded-xl bg-white/10 text-white hover:bg-white/20"
                >
                  <X size={16} weight="bold" />
                </button>
              </div>
            </div>

            <div className="space-y-4">
              <div className="grid gap-3 sm:grid-cols-2">
                <div>
                  <label className="block text-xs font-medium text-neutral-300">Title *</label>
                  <input
                    type="text"
                    value={editTitle}
                    onChange={(e) => setEditTitle(e.target.value)}
                    className="mt-1 w-full rounded-xl border border-white/15 bg-[#050806] px-3 py-2 text-xs text-white outline-none focus:border-[#00FF66]"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-neutral-300">Section</label>
                  <select
                    value={editKind}
                    onChange={(e) => setEditKind(e.target.value as MediaKind)}
                    className="mt-1 w-full rounded-xl border border-white/15 bg-[#050806] px-3 py-2 text-xs text-white outline-none focus:border-[#00FF66]"
                  >
                    {QPK_KINDS.map((k) => (
                      <option key={k.kind} value={k.kind}>
                        {k.label}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              {/* Country + Year + Duration + Quality Badge */}
              <div className="grid gap-3 sm:grid-cols-4">
                <div className="sm:col-span-2">
                  <label className="block text-xs font-medium text-neutral-300">Country</label>
                  <div className="mt-1 flex gap-2">
                    <select
                      value={editCountry}
                      onChange={(e) => setEditCountry(e.target.value)}
                      className="flex-1 rounded-xl border border-white/15 bg-[#050806] px-3 py-2 text-xs text-white outline-none focus:border-[#00FF66]"
                    >
                      {MEDIA_COUNTRIES.map((c) => (
                        <option key={c} value={c}>
                          {c}
                        </option>
                      ))}
                      <option value="Other">Other Country...</option>
                    </select>
                    {editCountry === 'Other' ? (
                      <input
                        type="text"
                        value={editCustomCountry}
                        onChange={(e) => setEditCustomCountry(e.target.value)}
                        placeholder="Custom country"
                        className="w-36 rounded-xl border border-white/15 bg-[#050806] px-2.5 py-2 text-xs text-white outline-none focus:border-[#00FF66]"
                      />
                    ) : null}
                  </div>
                </div>
                <div>
                  <label className="block text-xs font-medium text-neutral-300">Year</label>
                  <input
                    type="text"
                    maxLength={4}
                    value={editYear}
                    onChange={(e) => setEditYear(e.target.value)}
                    className="mt-1 w-full rounded-xl border border-white/15 bg-[#050806] px-3 py-2 text-xs text-white outline-none focus:border-[#00FF66]"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-neutral-300">Quality Badge</label>
                  <input
                    type="text"
                    value={editBadge}
                    onChange={(e) => setEditBadge(e.target.value)}
                    className="mt-1 w-full rounded-xl border border-white/15 bg-[#050806] px-3 py-2 text-xs text-white outline-none focus:border-[#00FF66]"
                  />
                </div>
              </div>

              {/* Multi-Select Genres */}
              <div className="space-y-2 rounded-2xl border border-white/10 bg-[#050806] p-3.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <label className="text-xs font-semibold text-white">
                    Genres (Action, Fantasy, Drama, Musical, Comedy, Horror, Animation, Cartoon, Adventure, Series)
                  </label>
                  <input
                    type="text"
                    value={editCategory}
                    onChange={(e) => setEditCategory(e.target.value)}
                    placeholder="Primary category"
                    className="w-40 rounded-lg border border-white/15 bg-[#0B110D] px-2.5 py-1 text-[11px] text-white outline-none focus:border-[#00FF66]"
                  />
                </div>
                <div className="flex flex-wrap gap-1.5">
                  {MEDIA_GENRES.map((genre) => {
                    const active = editGenres.includes(genre);
                    return (
                      <button
                        key={genre}
                        type="button"
                        onClick={() => {
                          toggleGenreTag(editGenres, setEditGenres, genre);
                          if (!active) setEditCategory(genre);
                          if (genre === 'Series') setEditVideoType('Serie gusa');
                        }}
                        className={`rounded-lg border px-2.5 py-1 text-[11px] font-semibold transition-colors ${
                          active
                            ? 'border-[#00FF66] bg-[#00FF66] text-[#050806]'
                            : 'border-white/15 bg-[#0B110D] text-neutral-300 hover:border-[#00FF66]/45 hover:text-white'
                        }`}
                      >
                        {genre}
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Agasobanuye Type / Translator */}
              {editKind === 'agasobanuye' ? (
                <div className="grid gap-3 sm:grid-cols-3">
                  <div>
                    <label className="block text-xs font-medium text-neutral-300">Video Type</label>
                    <select
                      value={editVideoType}
                      onChange={(e) =>
                        setEditVideoType(
                          e.target.value === 'Serie gusa' ? 'Serie gusa' : 'Filme gusa'
                        )
                      }
                      className="mt-1 w-full rounded-xl border border-white/15 bg-[#050806] px-3 py-2 text-xs text-white outline-none focus:border-[#00FF66]"
                    >
                      <option value="Filme gusa">Filme gusa (Single Movie)</option>
                      <option value="Serie gusa">Serie gusa (Series)</option>
                    </select>
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-neutral-300">Translator</label>
                    <select
                      value={editTranslatorName}
                      onChange={(e) => setEditTranslatorName(e.target.value)}
                      className="mt-1 w-full rounded-xl border border-white/15 bg-[#050806] px-3 py-2 text-xs text-white outline-none focus:border-[#00FF66]"
                    >
                      {TRANSLATORS.map((t) => (
                        <option key={t.id} value={t.name}>
                          {t.name}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-neutral-300">Duration</label>
                    <input
                      type="text"
                      value={editDuration}
                      onChange={(e) => setEditDuration(e.target.value)}
                      placeholder="01:45:00"
                      className="mt-1 w-full rounded-xl border border-white/15 bg-[#050806] px-3 py-2 text-xs text-white outline-none focus:border-[#00FF66]"
                    />
                  </div>
                </div>
              ) : null}

              {/* Video / Player Link + Embedded Player URL */}
              <div className="space-y-2.5 rounded-2xl border border-white/10 bg-[#050806] p-3.5">
                <label className="block text-xs font-semibold text-white">
                  Video / Player Link (accepts URL or &lt;iframe&gt; embed code)
                </label>
                <div className="flex gap-2">
                  <input
                    type="text"
                    value={editMediaUrl}
                    onChange={(e) => {
                      setEditMediaUrl(e.target.value);
                      setResolverEditNote('');
                    }}
                    placeholder="Paste video link, player URL, or <iframe> code..."
                    className="min-w-0 flex-1 rounded-xl border border-white/15 bg-[#0B110D] px-3 py-2 text-xs text-white outline-none focus:border-[#00FF66]"
                  />
                  <button
                    type="button"
                    disabled={resolvingEditLink || !editMediaUrl.trim()}
                    onClick={() => void resolveLinkWithServer(editMediaUrl, 'edit')}
                    className="inline-flex shrink-0 items-center gap-1 rounded-xl border border-[#00FF66]/45 bg-[#00FF66]/10 px-3 py-2 text-xs font-bold text-[#00FF66] hover:bg-[#00FF66]/20 disabled:opacity-50"
                  >
                    <MagnifyingGlass size={13} weight="bold" />
                    {resolvingEditLink ? 'Finding...' : 'Find Player'}
                  </button>
                </div>
                {resolverEditNote ? (
                  <p className="text-[11px] font-semibold text-[#00FF66]">{resolverEditNote}</p>
                ) : null}

                <div className="grid gap-2.5 sm:grid-cols-2">
                  <div>
                    <label className="block text-[11px] text-neutral-400">
                      Direct Player / Embed URL (optional override)
                    </label>
                    <input
                      type="text"
                      value={editEmbedUrl}
                      onChange={(e) => {
                        setEditEmbedUrl(e.target.value);
                        setEditStreamType(e.target.value.trim() ? 'embed' : '');
                      }}
                      placeholder="https://.../player/..."
                      className="mt-1 w-full rounded-xl border border-white/15 bg-[#0B110D] px-3 py-2 text-xs text-white outline-none focus:border-[#00FF66]"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] text-neutral-400">Download URL</label>
                    <input
                      type="url"
                      value={editDownloadUrl}
                      onChange={(e) => setEditDownloadUrl(e.target.value)}
                      placeholder="https://..."
                      className="mt-1 w-full rounded-xl border border-white/15 bg-[#0B110D] px-3 py-2 text-xs text-white outline-none focus:border-[#00FF66]"
                    />
                  </div>
                </div>
              </div>

              {/* Wallpaper URL + Upload Pic + Live Preview */}
              <div className="space-y-2 rounded-2xl border border-white/10 bg-[#050806] p-3.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <label className="text-xs font-semibold text-white">
                    Wallpaper / Poster URL
                  </label>
                  <label className="inline-flex cursor-pointer items-center gap-1 rounded-lg border border-[#00FF66]/45 bg-[#00FF66]/10 px-2.5 py-1 text-[10px] font-bold text-[#00FF66] hover:bg-[#00FF66]/20">
                    <Image size={12} weight="bold" />
                    {uploadingEditPic ? 'Uploading...' : 'Upload Pic File'}
                    <input
                      type="file"
                      accept="image/*"
                      onChange={(e) => void handleEditPicPick(e)}
                      className="hidden"
                    />
                  </label>
                </div>
                <div className="flex flex-col gap-3 sm:flex-row sm:items-center">
                  <img
                    src={editThumbnailUrl || HERO_TRAILER_IMG}
                    alt={editTitle || 'Wallpaper preview'}
                    referrerPolicy="no-referrer"
                    className="h-20 w-32 shrink-0 rounded-xl border border-white/10 bg-black object-cover"
                  />
                  <input
                    type="url"
                    value={editThumbnailUrl}
                    onChange={(e) => setEditThumbnailUrl(e.target.value)}
                    placeholder="Paste wallpaper / poster HTTPS image URL..."
                    className="min-w-0 flex-1 rounded-xl border border-white/15 bg-[#0B110D] px-3 py-2 text-xs text-white outline-none focus:border-[#00FF66]"
                  />
                </div>
              </div>

              {/* Music fields */}
              {editKind === 'music_audio' || editKind === 'music_video' ? (
                <div className="space-y-2.5 rounded-2xl border border-white/10 bg-[#050806] p-3.5">
                  <div className="grid gap-2.5 sm:grid-cols-2">
                    <input
                      type="text"
                      value={editArtistName}
                      onChange={(e) => setEditArtistName(e.target.value)}
                      placeholder="Artist name"
                      className="rounded-xl border border-white/15 bg-[#0B110D] px-3 py-2 text-xs text-white outline-none focus:border-[#00FF66]"
                    />
                    <input
                      type="text"
                      value={editAlbumName}
                      onChange={(e) => setEditAlbumName(e.target.value)}
                      placeholder="Album name"
                      className="rounded-xl border border-white/15 bg-[#0B110D] px-3 py-2 text-xs text-white outline-none focus:border-[#00FF66]"
                    />
                  </div>
                  <textarea
                    rows={3}
                    value={editLyrics}
                    onChange={(e) => setEditLyrics(e.target.value)}
                    placeholder="Lyrics (plain or timestamped LRC)"
                    className="w-full rounded-xl border border-white/15 bg-[#0B110D] px-3 py-2 font-mono-tabular text-[11px] text-white outline-none focus:border-[#00FF66]"
                  />
                </div>
              ) : null}

              <div>
                <label className="block text-xs font-medium text-neutral-300">Description</label>
                <textarea
                  rows={3}
                  value={editDescription}
                  onChange={(e) => setEditDescription(e.target.value)}
                  className="mt-1 w-full rounded-xl border border-white/15 bg-[#050806] px-3 py-2 text-xs text-white outline-none focus:border-[#00FF66]"
                />
              </div>

              <div className="flex flex-wrap items-center gap-4 text-xs text-neutral-200">
                <label className="inline-flex cursor-pointer items-center gap-1.5">
                  <input
                    type="checkbox"
                    checked={editFeatured}
                    onChange={(e) => setEditFeatured(e.target.checked)}
                    className="accent-[#00FF66]"
                  />
                  Featured
                </label>
                <label className="inline-flex cursor-pointer items-center gap-1.5">
                  <input
                    type="checkbox"
                    checked={editTrending}
                    onChange={(e) => setEditTrending(e.target.checked)}
                    className="accent-[#00FF66]"
                  />
                  Trending
                </label>
                <label className="inline-flex cursor-pointer items-center gap-1.5">
                  <input
                    type="checkbox"
                    checked={editPopular}
                    onChange={(e) => setEditPopular(e.target.checked)}
                    className="accent-[#00FF66]"
                  />
                  Popular
                </label>
              </div>

              <div className="flex items-center justify-end gap-2 border-t border-white/10 pt-3">
                <button
                  type="button"
                  onClick={() => {
                    setEditingItem(null);
                    setEditingId(null);
                  }}
                  className="rounded-xl border border-white/15 px-4 py-2 text-xs font-semibold text-neutral-300 hover:text-white"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  disabled={savingEdit || !editTitle.trim()}
                  onClick={() => void handleSaveEdit(editingItem)}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-[#00FF66] px-5 py-2 text-xs font-bold text-[#050806] hover:bg-[#00E676] disabled:opacity-60"
                >
                  <Check size={14} weight="bold" />
                  {savingEdit ? 'Saving...' : 'Save Changes'}
                </button>
              </div>
            </div>
          </div>
        </div>
      ) : null}

      {/* Fullscreen Uncropped Screenshot Zoom Modal */}
      {zoomScreenshot ? (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/92 p-4 backdrop-blur-sm"
          onClick={() => setZoomScreenshot(null)}
        >
          <div
            className="relative max-h-[94vh] w-full max-w-4xl overflow-auto rounded-2xl border border-[#00FF66]/40 bg-[#050806] p-3"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="mb-2 flex items-center justify-between gap-2">
              <p className="truncate text-xs font-bold text-white">{zoomScreenshot.title}</p>
              <button
                type="button"
                onClick={() => setZoomScreenshot(null)}
                aria-label="Close screenshot preview"
                className="flex h-8 w-8 items-center justify-center rounded-xl bg-white/10 text-white hover:bg-white/20"
              >
                <X size={16} weight="bold" />
              </button>
            </div>
            <img
              src={zoomScreenshot.url}
              alt={zoomScreenshot.title}
              className="max-h-[82vh] w-full rounded-xl bg-black object-contain"
            />
          </div>
        </div>
      ) : null}
    </div>
  );
}
