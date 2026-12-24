import { useEffect, useMemo, useRef, useState } from 'react';
import {
  BookmarkSimple,
  CaretRight,
  ChatCircleDots,
  Check,
  Copy,
  FacebookLogo,
  FilmStrip,
  Fire,
  House,
  Lock,
  MagnifyingGlass,
  PaperPlaneTilt,
  Play,
  Plus,
  ShareNetwork,
  Sparkle,
  TelegramLogo,
  WhatsappLogo,
  XLogo,
} from '@phosphor-icons/react';
import { I18N } from '../data/i18n.ts';
import { FAVICON_EMBLEM_URL, TRANSLATORS } from '../data/seedData.ts';
import type {
  LanguageCode,
  MediaItem,
  PageId,
  PublicRuntimeConfig,
  UserProfile,
} from '../types/pkall.ts';
import { apiFetch } from '../lib/api.ts';
import { addEpisodeToFirestore, isFirebaseSignedIn } from '../lib/firestoreUploads.ts';
import { WatermarkPlayer } from '../components/WatermarkPlayer.tsx';
import { SocialConnectBar } from '../components/SocialConnectBar.tsx';
import { PK_TRANSPARENT_WATERMARK_SVG, PkBrandLogo } from '../components/PkAiLogo.tsx';
import { canWatchAgasobanuye } from '../utils/region.ts';
import { isUploadedMedia, recordWatchSignal } from '../utils/watchBot.ts';
import { translatorNameMatches } from '../utils/translatorAvatars.ts';

interface AgasobanuyePageProps {
  user: UserProfile;
  media: MediaItem[];
  lang: LanguageCode;
  runtimeConfig: PublicRuntimeConfig | null;
  onMediaUpdated: (item: MediaItem) => void;
  onToggleWatchlist: (mediaId: string) => void;
  onSendToChat: (item: MediaItem) => void;
  onShareItem: (item: MediaItem) => void;
  onNavigate: (page: PageId) => void;
  onOpenPremium: () => void;
}

const AGA_CATEGORIES = [
  'All',
  'Trending Movies',
  'New Movies',
  'Action',
  'Fantasy',
  'Drama',
  'Musical',
  'Comedy',
  'Horror',
  'Animation',
  'Cartoon',
  'Adventure',
  'Series',
  'Romance Movies',
] as const;

const ALPHABET_FILTERS = [
  'A', 'B', 'C', 'D', 'E', 'F', 'G', 'H', 'I', 'J', 'K', 'L', 'M',
  'N', 'O', 'P', 'Q', 'R', 'S', 'T', 'U', 'V', 'W', 'X', 'Y', 'Z', '#',
] as const;

type TranslatorSortMode = 'most' | 'newest' | 'viewed' | 'az';

const CONTINUE_STORAGE_KEY = 'pkall-aga-continue-v1';

interface ContinueEntry {
  mediaId: string;
  episodeLabel?: string;
  updatedAt: number;
}

function loadContinueEntries(): ContinueEntry[] {
  try {
    const raw = window.localStorage.getItem(CONTINUE_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter(
        (e): e is ContinueEntry =>
          Boolean(e && typeof e === 'object' && typeof (e as ContinueEntry).mediaId === 'string')
      )
      .slice(0, 8);
  } catch {
    return [];
  }
}

function saveContinueEntry(mediaId: string, episodeLabel?: string): ContinueEntry[] {
  const prev = loadContinueEntries().filter((e) => e.mediaId !== mediaId);
  const next = [{ mediaId, episodeLabel, updatedAt: Date.now() }, ...prev].slice(0, 8);
  try {
    window.localStorage.setItem(CONTINUE_STORAGE_KEY, JSON.stringify(next));
  } catch {
    // Non-blocking storage failure
  }
  return next;
}

function formatRelativeUpdated(timestamp?: number): string {
  if (!timestamp) return 'Today';
  const diffSec = Math.max(0, Math.floor((Date.now() - timestamp) / 1000));
  if (diffSec < 120) return 'Just now';
  if (diffSec < 3600) return `${Math.floor(diffSec / 60)}m ago`;
  if (diffSec < 86400) return `${Math.floor(diffSec / 3600)}h ago`;
  const days = Math.floor(diffSec / 86400);
  if (days < 30) return `${days}d ago`;
  return 'This season';
}

function getTranslatorAvatar(
  name?: string,
  explicit?: string,
  overrides?: Record<string, string>
): string {
  if (name && overrides) {
    const overrideKey = Object.keys(overrides).find(
      (k) => k.toLowerCase() === name.toLowerCase()
    );
    if (overrideKey && overrides[overrideKey]) {
      return overrides[overrideKey];
    }
  }
  if (explicit && explicit.trim()) return explicit;
  if (name) {
    const matched = TRANSLATORS.find((t) => translatorNameMatches(name, t.name));
    if (matched) return matched.avatar;
  }
  return FAVICON_EMBLEM_URL;
}

function parseDurationToSeconds(duration?: string): number {
  const raw = (duration || '').trim();
  if (!raw) return 6500;
  const parts = raw.split(':').map((p) => Number.parseInt(p, 10));
  if (parts.some((n) => !Number.isFinite(n) || n < 0)) return 6500;
  if (parts.length === 3) {
    const total = parts[0] * 3600 + parts[1] * 60 + parts[2];
    return total > 0 ? total : 6500;
  }
  if (parts.length === 2) {
    const total = parts[0] * 60 + parts[1];
    return total > 0 ? total : 6500;
  }
  return 6500;
}

function parseEpisodeNumber(label: string, fallbackIdx: number): string {
  const m = label.match(/EP\s*(\d+)/i);
  if (m) return m[1];
  const trailing = label.match(/(\d+)\s*F?$/i);
  if (trailing) return trailing[1];
  return String(fallbackIdx + 1);
}

function parseQualityTag(badge?: string): string {
  if (!badge) return 'HD';
  if (badge.includes('·')) {
    return badge.split('·')[1].trim() || 'HD';
  }
  if (/4K/i.test(badge)) return '4K';
  if (/1080/i.test(badge)) return '1080P';
  return 'HD';
}

function PosterImage({
  src,
  alt,
  className = '',
}: {
  src: string;
  alt: string;
  className?: string;
}) {
  const [failed, setFailed] = useState(false);
  if (failed || !src) {
    return (
      <div
        className={`flex h-full w-full flex-col items-center justify-center bg-gradient-to-br from-[#0F2418] via-[#0B110D] to-[#050806] p-3 text-center ${className}`}
      >
        <FilmStrip size={28} weight="duotone" className="text-[#00FF66]/70" />
        <p className="mt-2 line-clamp-2 text-[11px] font-semibold text-neutral-300">{alt}</p>
      </div>
    );
  }
  return (
    <img
      src={src}
      alt={alt}
      referrerPolicy="no-referrer"
      onError={() => setFailed(true)}
      className={className}
    />
  );
}

function CinemaPosterCard({
  item,
  isActive,
  isPremium,
  saved,
  showUpdatedTag,
  translatorOverrides,
  onOpen,
  onToggleWatchlist,
  onShare,
}: {
  item: MediaItem;
  isActive?: boolean;
  isPremium: boolean;
  saved: boolean;
  showUpdatedTag?: boolean;
  translatorOverrides?: Record<string, string>;
  onOpen: () => void;
  onToggleWatchlist: () => void;
  onShare: () => void;
}) {
  const translatorImg = getTranslatorAvatar(
    item.translatorName,
    item.translatorAvatar,
    translatorOverrides
  );
  const isSeries = item.videoType === 'Serie gusa' || Boolean(item.episodes?.length);

  return (
    <article className="group flex w-36 shrink-0 flex-col sm:w-40">
      <div
        className={`relative aspect-[2/3] w-full overflow-hidden rounded-xl border bg-[#0B110D] transition-colors duration-200 ${
          isActive
            ? 'border-[#00FF66]'
            : 'border-white/10 group-hover:border-[#00FF66]/60'
        }`}
      >
        <button
          type="button"
          onClick={onOpen}
          className="block h-full w-full text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#00FF66]"
        >
          <PosterImage
            src={item.thumbnailUrl}
            alt={item.title}
            className="h-full w-full object-cover transition-transform duration-300 group-hover:scale-105"
          />
          <div className="pointer-events-none absolute inset-0 bg-gradient-to-t from-black/75 via-transparent to-black/20" />
        </button>

        {showUpdatedTag ? (
          <span className="pointer-events-none absolute right-2 top-2 rounded bg-[#E11D48] px-1.5 py-0.5 text-[9px] font-bold tracking-wide text-white">
            UPDATED
          </span>
        ) : null}

        {!isPremium || isUploadedMedia(item) ? (
          <img
            src={PK_TRANSPARENT_WATERMARK_SVG}
            alt=""
            className="pointer-events-none absolute bottom-2 right-2 h-4 w-4 object-contain drop-shadow-[0_1px_4px_rgba(0,0,0,0.9)]"
          />
        ) : null}

        <div className="absolute left-1.5 top-1.5 flex items-center gap-1 opacity-0 transition-opacity duration-200 group-hover:opacity-100 focus-within:opacity-100">
          <button
            type="button"
            onClick={onToggleWatchlist}
            aria-label={saved ? `Remove ${item.title} from watchlist` : `Save ${item.title}`}
            className={`flex h-7 w-7 items-center justify-center rounded-lg border backdrop-blur-sm ${
              saved
                ? 'border-[#00FF66] bg-[#00FF66] text-[#050806]'
                : 'border-white/25 bg-black/70 text-white hover:border-[#00FF66]'
            }`}
          >
            {saved ? <Check size={12} weight="bold" /> : <Plus size={12} weight="bold" />}
          </button>
          <button
            type="button"
            onClick={onShare}
            aria-label={`Share ${item.title}`}
            className="flex h-7 w-7 items-center justify-center rounded-lg border border-white/25 bg-black/70 text-white backdrop-blur-sm hover:border-[#00FF66]"
          >
            <ShareNetwork size={12} weight="bold" />
          </button>
        </div>
      </div>

      <button type="button" onClick={onOpen} className="mt-2 min-w-0 text-left">
        <h3 className="truncate text-xs font-semibold text-white group-hover:text-[#00FF66]">
          {item.title}
        </h3>
        <div className="mt-0.5 flex items-center gap-1 truncate text-[10px] text-neutral-400">
          <span className="tabular-nums">{item.year}</span>
          <span aria-hidden="true">·</span>
          <span className="truncate">{item.category}</span>
          {isSeries ? (
            <>
              <span aria-hidden="true">·</span>
              <span className="font-semibold text-[#E11D48]">Series</span>
            </>
          ) : null}
        </div>
        <div className="mt-1 flex items-center gap-1.5 min-w-0">
          <img
            src={translatorImg}
            alt={item.translatorName || 'Translator'}
            referrerPolicy="no-referrer"
            className="h-4 w-4 shrink-0 rounded-full border border-white/20 object-cover"
          />
          <span className="truncate text-[10px] font-medium text-neutral-300">
            {item.translatorName || 'Rocky Kimomo'}
          </span>
        </div>
      </button>
    </article>
  );
}

export function AgasobanuyePage({
  user,
  media,
  lang,
  runtimeConfig,
  onMediaUpdated,
  onToggleWatchlist,
  onSendToChat,
  onShareItem,
  onNavigate,
  onOpenPremium,
}: AgasobanuyePageProps) {
  const [category, setCategory] = useState<(typeof AGA_CATEGORIES)[number]>('All');
  const [videoTypeFilter, setVideoTypeFilter] = useState<'all' | 'Filme gusa' | 'Serie gusa'>('all');
  const [narrator, setNarrator] = useState<string>('Bose');
  const [searchQuery, setSearchQuery] = useState('');
  const [activeMovie, setActiveMovie] = useState<MediaItem | null>(null);
  const [selectedEpisodeId, setSelectedEpisodeId] = useState<string | null>(null);
  const [showPlayer, setShowPlayer] = useState(true);
  const [copiedShare, setCopiedShare] = useState(false);
  const [continueEntries, setContinueEntries] = useState<ContinueEntry[]>([]);
  const [addEpisodeOpen, setAddEpisodeOpen] = useState(false);
  const [epLabelInput, setEpLabelInput] = useState('');
  const [epTitleInput, setEpTitleInput] = useState('');
  const [epQualityInput, setEpQualityInput] = useState('4K');
  const [epUrlInput, setEpUrlInput] = useState('');
  const [epSaving, setEpSaving] = useState(false);
  const [epError, setEpError] = useState('');
  const [commentText, setCommentText] = useState('');
  const [translatorOverrides, setTranslatorOverrides] = useState<Record<string, string>>({});
  const [translatorSearch, setTranslatorSearch] = useState('');
  const [translatorSort, setTranslatorSort] = useState<TranslatorSortMode>('most');
  const [translatorLetter, setTranslatorLetter] = useState<string>('');
  const playerSectionRef = useRef<HTMLDivElement | null>(null);
  const heroSectionRef = useRef<HTMLElement | null>(null);
  const catalogSectionRef = useRef<HTMLElement | null>(null);

  const dict = I18N[lang];
  const isPremium = Boolean(user.premiumExpiresAt && user.premiumExpiresAt > Date.now());
  const movies = useMemo(() => media.filter((m) => m.kind === 'agasobanuye'), [media]);
  const watchlistSet = useMemo(() => new Set(user.watchlist || []), [user.watchlist]);
  const currentYear = new Date().getFullYear();

  useEffect(() => {
    setContinueEntries(loadContinueEntries());
    let active = true;
    fetch('/api/translators')
      .then((r) => (r.ok ? r.json() : null))
      .then((data: { translators?: Array<{ name: string; avatar: string; hasCustomPhoto?: boolean }> } | null) => {
        if (!active || !data?.translators) return;
        const next: Record<string, string> = {};
        data.translators.forEach((tr) => {
          if (tr.hasCustomPhoto && tr.avatar) {
            next[tr.name] = tr.avatar;
          }
        });
        setTranslatorOverrides(next);
      })
      .catch(() => {
        // Non-blocking fallback to built-in studio portraits
      });
    return () => {
      active = false;
    };
  }, [media.length]);

  const filteredMovies = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return movies.filter((m) => {
      const catLower = category.toLowerCase();
      const itemCatLower = (m.category || '').toLowerCase();
      const matchesGenreTag = (m.genres || []).some((g) => {
        const gLower = g.toLowerCase();
        return gLower === catLower || catLower.includes(gLower) || gLower.includes(catLower);
      });
      const matchesCategory =
        category === 'All' ||
        m.category === category ||
        matchesGenreTag ||
        (category === 'Horror' && itemCatLower.includes('horror')) ||
        (category === 'Romance Movies' && itemCatLower.includes('romance')) ||
        (category === 'Series' && (m.videoType === 'Serie gusa' || Boolean(m.episodes?.length)));
      const matchesType =
        videoTypeFilter === 'all' || (m.videoType || 'Filme gusa') === videoTypeFilter;
      const matchesNarrator =
        narrator === 'Bose' || translatorNameMatches(m.translatorName, narrator);
      const matchesSearch =
        !q ||
        m.title.toLowerCase().includes(q) ||
        (m.translatorName || '').toLowerCase().includes(q) ||
        (m.country || '').toLowerCase().includes(q) ||
        m.description.toLowerCase().includes(q);
      return matchesCategory && matchesType && matchesNarrator && matchesSearch;
    });
  }, [movies, category, videoTypeFilter, narrator, searchQuery]);

  const translatorStats = useMemo(() => {
    return TRANSLATORS.map((tr, idx) => {
      let count = 0;
      let newestAt = 0;
      let viewsScore = 0;
      for (const m of movies) {
        if (translatorNameMatches(m.translatorName, tr.name)) {
          count += 1;
          const ts = m.updatedAt || m.createdAt || 0;
          if (ts > newestAt) newestAt = ts;
          viewsScore += (m.likes || 0) + (m.saves || 0) * 2 + (m.reposts || 0) * 3;
        }
      }
      const firstChar = tr.name.trim().charAt(0).toUpperCase();
      const letterKey = /^[A-Z]$/.test(firstChar) ? firstChar : '#';
      return {
        ...tr,
        index: idx,
        count,
        newestAt,
        viewsScore,
        letterKey,
      };
    });
  }, [movies]);

  const availableTranslatorLetters = useMemo(() => {
    const set = new Set<string>();
    for (const tr of translatorStats) {
      set.add(tr.letterKey);
    }
    return set;
  }, [translatorStats]);

  const filteredTranslators = useMemo(() => {
    const q = translatorSearch.trim().toLowerCase();
    const list = translatorStats.filter((tr) => {
      if (translatorLetter && tr.letterKey !== translatorLetter) return false;
      if (q && !tr.name.toLowerCase().includes(q) && !tr.specialty.toLowerCase().includes(q)) {
        return false;
      }
      return true;
    });
    return [...list].sort((a, b) => {
      if (translatorSort === 'az') {
        return a.name.localeCompare(b.name);
      }
      if (translatorSort === 'newest') {
        if (b.newestAt !== a.newestAt) return b.newestAt - a.newestAt;
        if (b.count !== a.count) return b.count - a.count;
        return a.index - b.index;
      }
      if (translatorSort === 'viewed') {
        if (b.viewsScore !== a.viewsScore) return b.viewsScore - a.viewsScore;
        if (b.count !== a.count) return b.count - a.count;
        return a.index - b.index;
      }
      if (b.count !== a.count) return b.count - a.count;
      return a.index - b.index;
    });
  }, [translatorStats, translatorSearch, translatorLetter, translatorSort]);

  const quickNarratorPills = useMemo(() => {
    const topNames = [...translatorStats]
      .sort((a, b) => (b.count !== a.count ? b.count - a.count : a.index - b.index))
      .slice(0, 14)
      .map((t) => t.name);
    if (narrator !== 'Bose' && !topNames.includes(narrator)) {
      return ['Bose', narrator, ...topNames];
    }
    return ['Bose', ...topNames];
  }, [translatorStats, narrator]);

  const handleSelectTranslatorCard = (name: string) => {
    setNarrator((prev) => (prev === name ? 'Bose' : name));
    window.setTimeout(() => {
      catalogSectionRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }, 60);
  };

  const currentMovie = activeMovie || filteredMovies[0] || movies[0] || null;
  const movieEpisodes = currentMovie?.episodes || [];
  const activeEpisode =
    movieEpisodes.find((ep) => ep.id === selectedEpisodeId) ||
    (movieEpisodes.length > 0 ? movieEpisodes[movieEpisodes.length - 1] : null);
  const latestEpisode = movieEpisodes.length > 0 ? movieEpisodes[movieEpisodes.length - 1] : null;
  const isSeries = currentMovie
    ? currentMovie.videoType === 'Serie gusa' || movieEpisodes.length > 0
    : false;
  const inWatchlist = currentMovie ? watchlistSet.has(currentMovie.id) : false;

  const continueMovies = useMemo(() => {
    const map = new Map(movies.map((m) => [m.id, m]));
    return continueEntries
      .map((entry) => ({ entry, item: map.get(entry.mediaId) }))
      .filter((row): row is { entry: ContinueEntry; item: MediaItem } => Boolean(row.item))
      .slice(0, 6);
  }, [continueEntries, movies]);

  const trendingMovies = useMemo(
    () =>
      [...movies]
        .filter((m) => m.trending || m.popular || m.featured)
        .sort((a, b) => (b.likes || 0) - (a.likes || 0))
        .slice(0, 12),
    [movies]
  );

  const newEpisodeSeries = useMemo(
    () =>
      movies
        .filter((m) => m.videoType === 'Serie gusa' || (m.episodes && m.episodes.length > 0))
        .sort((a, b) => (b.updatedAt || b.createdAt) - (a.updatedAt || a.createdAt))
        .slice(0, 12),
    [movies]
  );

  const freshMovies = useMemo(
    () =>
      [...movies]
        .filter((m) => (Number.parseInt(m.year, 10) || 0) >= currentYear - 1 || m.featured)
        .sort((a, b) => (b.updatedAt || b.createdAt) - (a.updatedAt || a.createdAt))
        .slice(0, 12),
    [movies, currentYear]
  );

  const similarTitles = useMemo(() => {
    if (!currentMovie) return [];
    const sameCatOrTranslator = movies.filter(
      (m) =>
        m.id !== currentMovie.id &&
        (m.category === currentMovie.category ||
          (currentMovie.translatorName && m.translatorName === currentMovie.translatorName) ||
          m.videoType === currentMovie.videoType)
    );
    const pool = sameCatOrTranslator.length >= 6 ? sameCatOrTranslator : movies.filter((m) => m.id !== currentMovie.id);
    return pool.slice(0, 10);
  }, [movies, currentMovie]);

  const suggestNextEpisodeLabel = (badge?: string, count?: number): string => {
    const match = (badge || '').match(/S(\d+)\s*EP(\d+)/i);
    if (match) {
      return `S${match[1]} EP${Number(match[2]) + 1}`;
    }
    return `S1 EP${(count || 0) + 1}`;
  };

  const openMovieDetail = (m: MediaItem, focusPlayer = false) => {
    recordWatchSignal(user.id, m, 'view');
    setActiveMovie(m);
    const eps = m.episodes || [];
    const latestEp = eps.length > 0 ? eps[eps.length - 1] : null;
    setSelectedEpisodeId(latestEp?.id || null);
    setContinueEntries(saveContinueEntry(m.id, latestEp?.label));
    setAddEpisodeOpen(false);
    setEpError('');
    setShowPlayer(true);
    window.setTimeout(() => {
      if (focusPlayer) {
        playerSectionRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' });
      } else {
        heroSectionRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
      }
    }, 40);
  };

  const handlePlayEpisode = (epId: string, epLabel: string) => {
    if (!currentMovie) return;
    setSelectedEpisodeId(epId);
    setShowPlayer(true);
    setContinueEntries(saveContinueEntry(currentMovie.id, epLabel));
    window.setTimeout(() => {
      playerSectionRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' });
    }, 40);
  };

  const handleOpenAddEpisode = () => {
    if (!currentMovie) return;
    setEpLabelInput(suggestNextEpisodeLabel(currentMovie.qualityBadge, movieEpisodes.length));
    setEpTitleInput('');
    setEpQualityInput(parseQualityTag(currentMovie.qualityBadge));
    setEpUrlInput('');
    setEpError('');
    setAddEpisodeOpen((prev) => !prev);
  };

  const handleAddEpisodeSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!currentMovie) return;
    setEpError('');
    setEpSaving(true);
    try {
      const res = await apiFetch<{
        item: MediaItem;
        episode: {
          id: string;
          label: string;
          title?: string;
          quality?: string;
          mediaUrl?: string;
          createdAt: number;
        };
      }>(`/api/media/${currentMovie.id}/episodes`, {
        method: 'POST',
        body: JSON.stringify({
          label: epLabelInput,
          title: epTitleInput,
          quality: epQualityInput,
          mediaUrl: epUrlInput,
        }),
      });
      if (isFirebaseSignedIn()) {
        try {
          await addEpisodeToFirestore(currentMovie.id, {
            id: res.episode.id,
            label: res.episode.label || epLabelInput,
            title: res.episode.title || epTitleInput,
            quality: res.episode.quality || epQualityInput,
            mediaUrl: res.episode.mediaUrl || epUrlInput,
            createdAt: res.episode.createdAt || Date.now(),
          });
        } catch {
          // Non-blocking for non-owner catalog entries
        }
      }
      onMediaUpdated(res.item);
      setActiveMovie(res.item);
      setSelectedEpisodeId(res.episode.id);
      setAddEpisodeOpen(false);
      setEpUrlInput('');
    } catch (err) {
      setEpError(err instanceof Error ? err.message : 'Failed to add episode.');
    } finally {
      setEpSaving(false);
    }
  };

  const handleComment = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!currentMovie || !commentText.trim()) return;
    try {
      const res = await apiFetch<{ item: MediaItem }>(`/api/media/${currentMovie.id}/interact`, {
        method: 'POST',
        body: JSON.stringify({ action: 'comment', commentText }),
      });
      onMediaUpdated(res.item);
      setActiveMovie(res.item);
      setCommentText('');
    } catch {
      // Ignore
    }
  };

  const handleCopyShareMessage = () => {
    if (!currentMovie) return;
    const text = `Reba "${currentMovie.title}"${
      currentMovie.translatorName ? ` yasobanuye na ${currentMovie.translatorName}` : ''
    } kuri PK All`;
    void navigator.clipboard?.writeText(text).catch(() => undefined);
    setCopiedShare(true);
    window.setTimeout(() => setCopiedShare(false), 2000);
  };

  const openSocialShare = (network: 'whatsapp' | 'facebook' | 'x' | 'telegram') => {
    if (!currentMovie) return;
    onShareItem(currentMovie);
    const shareText = `Reba ${currentMovie.title} (${currentMovie.year}) kuri PK All`;
    const encoded = encodeURIComponent(shareText);
    const urls = {
      whatsapp: `https://wa.me/?text=${encoded}`,
      facebook: `https://www.facebook.com/sharer/sharer.php?quote=${encoded}`,
      x: `https://twitter.com/intent/tweet?text=${encoded}`,
      telegram: `https://t.me/share/url?text=${encoded}`,
    };
    const anchor = document.createElement('a');
    anchor.href = urls[network];
    anchor.target = '_blank';
    anchor.rel = 'noopener noreferrer';
    anchor.click();
  };

  const currentTranslatorImg = currentMovie
    ? getTranslatorAvatar(
        currentMovie.translatorName,
        currentMovie.translatorAvatar,
        translatorOverrides
      )
    : FAVICON_EMBLEM_URL;

  return (
    <div className="min-h-screen bg-[#050806] pb-24 text-white">
      <header className="sticky top-0 z-30 border-b border-white/10 bg-[#050806]/95 backdrop-blur-md">
        <div className="mx-auto flex max-w-6xl items-center justify-between gap-4 px-4 py-2.5 sm:px-6">
          <div className="flex min-w-0 items-center gap-2.5">
            <PkBrandLogo
              className="h-9 w-9 shrink-0 rounded-xl border border-[#00FF66]/60"
              svgClassName="h-7 w-7"
            />
            <span className="truncate font-display text-base font-extrabold tracking-tight text-white whitespace-nowrap shrink-0 sm:text-lg">
              <span className="text-[#00FF66]">Agasobanuye</span>keinnow
            </span>
          </div>

          <button
            type="button"
            onClick={() => onNavigate('home')}
            className="flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-lg border border-white/15 bg-[#0B110D] px-3 py-1.5 text-xs font-semibold text-white transition-colors hover:border-[#00FF66] hover:text-[#00FF66]"
          >
            <House size={14} weight="duotone" />
            <span>{dict.nav_home}</span>
          </button>
        </div>
      </header>

      <main className="mx-auto max-w-6xl space-y-8 px-4 pt-4 sm:px-6">
        {!canWatchAgasobanuye(user) ? (
          <div className="relative overflow-hidden rounded-3xl border border-amber-400/35 bg-[#0B110D] p-8 text-center">
            <div className="pointer-events-none grid grid-cols-3 gap-4 opacity-30 blur-xl">
              {movies.slice(0, 3).map((m) => (
                <PosterImage
                  key={m.id}
                  src={m.thumbnailUrl}
                  alt=""
                  className="aspect-[2/3] w-full rounded-xl object-cover"
                />
              ))}
            </div>
            <div className="relative z-10 mx-auto -mt-48 max-w-md rounded-2xl border border-white/15 bg-[#050806]/90 p-5 backdrop-blur-xl">
              <Lock size={30} weight="duotone" className="mx-auto text-amber-300" />
              <h2 className="mt-2 font-display text-base font-bold text-white">
                Agasobanuyekeinnow Locked
              </h2>
              <p className="mt-1.5 text-xs leading-relaxed text-neutral-300">
                Your country ({user.flag} {user.countryName} {user.dialCode}) sees Agasobanuyekeinnow blurred. Select Rwanda (+250) or Burundi (+257) to watch.
              </p>
              <button
                type="button"
                onClick={() => onNavigate('chat')}
                className="mt-3.5 rounded-xl bg-[#00FF66] px-4 py-2 text-xs font-bold text-[#050806]"
              >
                Switch Country in Settings
              </button>
            </div>
          </div>
        ) : (
          <>
            {/* Cinema Detail Hero (matching attached watching-page layout) */}
            {currentMovie ? (
              <section
                ref={heroSectionRef}
                className="relative overflow-hidden rounded-3xl border border-white/10 bg-[#0B110D]"
              >
                {/* Blurred backdrop image */}
                <div className="pointer-events-none absolute inset-0 overflow-hidden">
                  <PosterImage
                    src={currentMovie.thumbnailUrl}
                    alt=""
                    className="h-full w-full scale-110 object-cover opacity-30 blur-2xl"
                  />
                  <div className="absolute inset-0 bg-gradient-to-t from-[#050806] via-[#050806]/82 to-[#050806]/55" />
                  <div className="absolute inset-0 bg-gradient-to-r from-[#050806]/90 via-[#050806]/65 to-transparent" />
                </div>

                <div className="relative z-10 p-5 sm:p-7">
                  {/* Breadcrumb */}
                  <nav
                    aria-label="Breadcrumb"
                    className="mb-5 flex flex-wrap items-center gap-1.5 text-[11px] text-neutral-400"
                  >
                    <button
                      type="button"
                      onClick={() => onNavigate('home')}
                      className="hover:text-white whitespace-nowrap shrink-0"
                    >
                      Ahabanza
                    </button>
                    <CaretRight size={10} />
                    <button
                      type="button"
                      onClick={() =>
                        setVideoTypeFilter(isSeries ? 'Serie gusa' : 'Filme gusa')
                      }
                      className="hover:text-white whitespace-nowrap shrink-0"
                    >
                      {isSeries ? 'Series' : 'Filime'}
                    </button>
                    <CaretRight size={10} />
                    <span className="truncate font-medium text-white">{currentMovie.title}</span>
                  </nav>

                  {/* Poster + Metadata Split */}
                  <div className="flex flex-col gap-6 sm:flex-row sm:items-start">
                    {/* Vertical Poster */}
                    <div className="relative mx-auto w-40 shrink-0 overflow-hidden rounded-2xl border border-white/15 bg-[#050806] shadow-2xl sm:mx-0 sm:w-44 md:w-52">
                      <div className="relative aspect-[2/3] w-full">
                        <PosterImage
                          src={currentMovie.thumbnailUrl}
                          alt={currentMovie.title}
                          className="h-full w-full object-cover"
                        />
                        {!isPremium || isUploadedMedia(currentMovie) ? (
                          <img
                            src={PK_TRANSPARENT_WATERMARK_SVG}
                            alt=""
                            className="pointer-events-none absolute bottom-2.5 right-2.5 h-5 w-5 object-contain drop-shadow-[0_1px_4px_rgba(0,0,0,0.9)]"
                          />
                        ) : null}
                      </div>
                    </div>

                    {/* Right Info Column */}
                    <div className="min-w-0 flex-1 space-y-4">
                      {/* Status tags */}
                      <div className="flex flex-wrap items-center gap-2 text-[10px] font-bold tracking-wide">
                        <span className="rounded bg-[#E11D48] px-2 py-0.5 text-white">
                          {isSeries ? 'SERIES' : 'FILME'}
                        </span>
                        <span className="rounded border border-white/25 bg-black/45 px-2 py-0.5 text-white">
                          {parseQualityTag(currentMovie.qualityBadge)}
                        </span>
                        {isSeries || (Number.parseInt(currentMovie.year, 10) || 0) >= currentYear - 1 ? (
                          <span className="rounded bg-[#00FF66]/20 px-2 py-0.5 text-[#00FF66]">
                            {isSeries ? 'IGICE GISHYA' : 'NSHYA'}
                          </span>
                        ) : null}
                      </div>

                      {/* Title */}
                      <h1 className="font-display text-2xl font-extrabold tracking-tight text-white text-balance sm:text-3xl md:text-4xl">
                        {currentMovie.title}
                      </h1>

                      {/* Small Translator Avatar + Quiet Unboxed Metadata */}
                      <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-neutral-300">
                        <span className="inline-flex items-center gap-1.5 font-semibold text-white">
                          <img
                            src={currentTranslatorImg}
                            alt={currentMovie.translatorName || 'Translator'}
                            referrerPolicy="no-referrer"
                            className="h-5 w-5 rounded-full border border-[#00FF66]/60 object-cover"
                          />
                          {currentMovie.translatorName || 'Rocky Kimomo'}
                        </span>
                        <span aria-hidden="true" className="text-neutral-500">
                          ·
                        </span>
                        <span className="tabular-nums">{currentMovie.year}</span>
                        <span aria-hidden="true" className="text-neutral-500">
                          ·
                        </span>
                        <span>
                          {isSeries
                            ? `${Math.max(1, movieEpisodes.length)} ${movieEpisodes.length === 1 ? 'Episode' : 'Episodes'}`
                            : 'Single Movie'}
                        </span>
                        <span aria-hidden="true" className="text-neutral-500">
                          ·
                        </span>
                        <span className="text-[#00FF66]">{currentMovie.category}</span>
                      </div>

                      {/* Primary Action Row */}
                      <div className="flex flex-wrap items-center gap-2.5 pt-1">
                        <button
                          type="button"
                          onClick={() => {
                            setShowPlayer(true);
                            setContinueEntries(
                              saveContinueEntry(currentMovie.id, activeEpisode?.label)
                            );
                            playerSectionRef.current?.scrollIntoView({
                              behavior: 'smooth',
                              block: 'center',
                            });
                          }}
                          className="inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 rounded-lg bg-[#E11D48] px-4 py-2.5 text-xs font-bold text-white transition-colors hover:bg-[#BE123C]"
                        >
                          <Play size={14} weight="fill" />
                          <span>Reba nonaha</span>
                        </button>

                        {latestEpisode ? (
                          <button
                            type="button"
                            onClick={() =>
                              handlePlayEpisode(latestEpisode.id, latestEpisode.label)
                            }
                            className="inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 rounded-lg border border-white/20 bg-white/10 px-3.5 py-2.5 font-mono-tabular text-xs font-semibold text-white transition-colors hover:border-[#00FF66]/60 hover:text-[#00FF66]"
                          >
                            <span>{latestEpisode.label}</span>
                          </button>
                        ) : null}

                        <button
                          type="button"
                          onClick={() => onToggleWatchlist(currentMovie.id)}
                          className={`inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 rounded-lg border px-3.5 py-2.5 text-xs font-semibold transition-colors ${
                            inWatchlist
                              ? 'border-[#00FF66] bg-[#00FF66]/15 text-[#00FF66]'
                              : 'border-white/20 bg-white/5 text-white hover:border-[#00FF66]/50'
                          }`}
                        >
                          {inWatchlist ? (
                            <Check size={14} weight="bold" />
                          ) : (
                            <BookmarkSimple size={14} weight="duotone" />
                          )}
                          <span>{inWatchlist ? dict.btn_saved : 'Save'}</span>
                        </button>

                        <button
                          type="button"
                          onClick={() => onSendToChat(currentMovie)}
                          className="inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 rounded-lg border border-[#00FF66]/40 bg-[#00FF66]/10 px-3.5 py-2.5 text-xs font-semibold text-[#00FF66] transition-colors hover:bg-[#00FF66]/20"
                        >
                          <PaperPlaneTilt size={14} weight="fill" />
                          <span>Chat</span>
                        </button>
                      </div>

                      {/* Synopsis Description */}
                      <p className="max-w-2xl text-xs leading-relaxed text-neutral-200 sm:text-sm">
                        {currentMovie.description}
                      </p>

                      {/* 4-Cell Metadata Grid (matching screenshot) */}
                      <div className="grid grid-cols-2 gap-px overflow-hidden rounded-xl border border-white/10 bg-white/10 sm:grid-cols-4">
                        <div className="bg-[#0B110D]/90 px-3.5 py-2.5">
                          <p className="text-[9px] font-semibold tracking-wider text-neutral-400">
                            UMUSOBANUZI
                          </p>
                          <div className="mt-1 flex items-center gap-2 min-w-0">
                            <img
                              src={currentTranslatorImg}
                              alt={currentMovie.translatorName || 'Translator'}
                              referrerPolicy="no-referrer"
                              className="h-5 w-5 shrink-0 rounded-full border border-[#00FF66]/50 object-cover"
                            />
                            <p className="truncate text-xs font-bold text-white">
                              {currentMovie.translatorName || 'Rocky Kimomo'}
                            </p>
                          </div>
                        </div>

                        <div className="bg-[#0B110D]/90 px-3.5 py-2.5">
                          <p className="text-[9px] font-semibold tracking-wider text-neutral-400">
                            IBICE
                          </p>
                          <p className="mt-1.5 font-mono-tabular text-xs font-bold text-white">
                            {isSeries
                              ? `${movieEpisodes.length} Episodes`
                              : 'Filme gusa'}
                          </p>
                        </div>

                        <div className="bg-[#0B110D]/90 px-3.5 py-2.5">
                          <p className="text-[9px] font-semibold tracking-wider text-neutral-400">
                            IGIHUGU
                          </p>
                          <p className="mt-1.5 truncate text-xs font-bold text-white">
                            {currentMovie.country || 'Rwanda / International'}
                          </p>
                        </div>

                        <div className="bg-[#0B110D]/90 px-3.5 py-2.5">
                          <p className="text-[9px] font-semibold tracking-wider text-neutral-400">
                            BYAVUGURUWE
                          </p>
                          <p className="mt-1.5 font-mono-tabular text-xs font-bold text-[#00FF66]">
                            {formatRelativeUpdated(
                              currentMovie.updatedAt || currentMovie.createdAt
                            )}
                          </p>
                        </div>
                      </div>

                      {/* Share Icons Row (Zero raw external links shown) */}
                      <div className="flex flex-wrap items-center gap-2.5 pt-1">
                        <span className="text-[10px] font-semibold tracking-wider text-neutral-400">
                          YISANGIZE NABANDI
                        </span>
                        <div className="flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => openSocialShare('whatsapp')}
                            aria-label="Share on WhatsApp"
                            className="flex h-8 w-8 items-center justify-center rounded-full border border-white/15 bg-black/50 text-neutral-200 transition-colors hover:border-[#00FF66] hover:text-[#00FF66]"
                          >
                            <WhatsappLogo size={15} weight="duotone" />
                          </button>
                          <button
                            type="button"
                            onClick={() => openSocialShare('facebook')}
                            aria-label="Share on Facebook"
                            className="flex h-8 w-8 items-center justify-center rounded-full border border-white/15 bg-black/50 text-neutral-200 transition-colors hover:border-[#00FF66] hover:text-[#00FF66]"
                          >
                            <FacebookLogo size={15} weight="duotone" />
                          </button>
                          <button
                            type="button"
                            onClick={() => openSocialShare('x')}
                            aria-label="Share on X"
                            className="flex h-8 w-8 items-center justify-center rounded-full border border-white/15 bg-black/50 text-neutral-200 transition-colors hover:border-[#00FF66] hover:text-[#00FF66]"
                          >
                            <XLogo size={14} weight="bold" />
                          </button>
                          <button
                            type="button"
                            onClick={() => openSocialShare('telegram')}
                            aria-label="Share on Telegram"
                            className="flex h-8 w-8 items-center justify-center rounded-full border border-white/15 bg-black/50 text-neutral-200 transition-colors hover:border-[#00FF66] hover:text-[#00FF66]"
                          >
                            <TelegramLogo size={15} weight="duotone" />
                          </button>
                          <button
                            type="button"
                            onClick={handleCopyShareMessage}
                            aria-label="Copy title"
                            className="inline-flex h-8 items-center gap-1 rounded-full border border-white/15 bg-black/50 px-2.5 text-[10px] font-semibold text-neutral-200 transition-colors hover:border-[#00FF66] hover:text-[#00FF66]"
                          >
                            {copiedShare ? (
                              <>
                                <Check size={12} weight="bold" className="text-[#00FF66]" />
                                <span className="text-[#00FF66]">Copied</span>
                              </>
                            ) : (
                              <>
                                <Copy size={12} />
                                <span>Copy</span>
                              </>
                            )}
                          </button>
                        </div>
                      </div>
                    </div>
                  </div>
                </div>
              </section>
            ) : null}

            {/* Dedicated Normal-Size Cinema Player Stage (no third-party source watermarks or raw links) */}
            {currentMovie && showPlayer ? (
              <section ref={playerSectionRef} className="mx-auto max-w-2xl space-y-4">
                <WatermarkPlayer
                  mediaId={
                    activeEpisode ? `${currentMovie.id}-${activeEpisode.id}` : currentMovie.id
                  }
                  title={
                    activeEpisode
                      ? `${currentMovie.title} — ${activeEpisode.label}`
                      : currentMovie.title
                  }
                  subtitle={`${currentMovie.translatorName || 'Rocky Kimomo'} · ${currentMovie.year}${
                    activeEpisode?.title ? ` · ${activeEpisode.title}` : ''
                  }`}
                  thumbnailUrl={currentMovie.thumbnailUrl}
                  mediaUrl={activeEpisode?.mediaUrl || currentMovie.mediaUrl}
                  embedUrlOverride={activeEpisode?.mediaUrl ? undefined : currentMovie.embedUrl}
                  streamTypeOverride={activeEpisode?.mediaUrl ? undefined : currentMovie.streamType}
                  downloadUrl={currentMovie.downloadUrl}
                  qualityBadge={
                    activeEpisode
                      ? `${activeEpisode.label}${
                          activeEpisode.quality ? ` · ${activeEpisode.quality}` : ''
                        }`
                      : currentMovie.qualityBadge || 'HD'
                  }
                  durationSec={parseDurationToSeconds(currentMovie.duration)}
                  isPremium={isPremium}
                  alwaysWatermark={isUploadedMedia(currentMovie)}
                  onRequestPremium={onOpenPremium}
                  onShare={() => onShareItem(currentMovie)}
                  onPlayTracked={() => recordWatchSignal(user.id, currentMovie, 'view')}
                  onDownloadTracked={() => recordWatchSignal(user.id, currentMovie, 'download')}
                />
              </section>
            ) : null}

            {/* Ibice Byose (All Episodes Grid matching screenshots) */}
            {currentMovie ? (
              <section className="space-y-3.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h2 className="font-display text-base font-bold text-white sm:text-lg">
                    Ibice Byose{' '}
                    {movieEpisodes.length > 0 ? (
                      <span className="font-mono-tabular text-xs font-normal text-neutral-400">
                        ({movieEpisodes.length})
                      </span>
                    ) : null}
                  </h2>
                </div>

                {movieEpisodes.length > 0 ? (
                  <div className="grid grid-cols-4 gap-2 sm:grid-cols-6 md:grid-cols-8 lg:grid-cols-10">
                    {movieEpisodes.map((ep, idx) => {
                      const isSelected = activeEpisode?.id === ep.id;
                      const isLatest = idx === movieEpisodes.length - 1;
                      return (
                        <button
                          key={ep.id}
                          type="button"
                          onClick={() => handlePlayEpisode(ep.id, ep.label)}
                          className={`group flex items-center justify-between rounded-xl border px-3 py-2.5 text-left transition-colors ${
                            isSelected
                              ? 'border-[#00FF66] bg-[#00FF66]/15 text-white'
                              : isLatest
                                ? 'border-[#00FF66]/45 bg-[#071A10] text-white hover:border-[#00FF66]'
                                : 'border-white/10 bg-[#0B110D] text-neutral-200 hover:border-[#00FF66]/45'
                          }`}
                        >
                          <div className="min-w-0">
                            <span
                              className={`block text-[9px] font-bold tracking-wider ${
                                isLatest ? 'text-[#00FF66]' : 'text-neutral-400'
                              }`}
                            >
                              {isLatest ? 'GISHYA' : 'EP'}
                            </span>
                            <span className="block font-mono-tabular text-sm font-extrabold leading-tight">
                              {parseEpisodeNumber(ep.label, idx)}
                            </span>
                          </div>
                          <Play
                            size={11}
                            weight="fill"
                            className={`shrink-0 ${
                              isSelected || isLatest
                                ? 'text-[#00FF66]'
                                : 'text-neutral-500 group-hover:text-white'
                            }`}
                          />
                        </button>
                      );
                    })}
                  </div>
                ) : (
                  <p className="text-xs text-neutral-400">
                    Single feature movie ({currentMovie.qualityBadge || 'HD'}). Click &ldquo;Add Episode&rdquo; to attach parts or series episodes.
                  </p>
                )}

                {addEpisodeOpen ? (
                  <form
                    onSubmit={handleAddEpisodeSubmit}
                    className="space-y-2.5 rounded-2xl border border-white/10 bg-[#0B110D] p-4"
                  >
                    <div className="grid gap-2 sm:grid-cols-3">
                      <input
                        type="text"
                        required
                        value={epLabelInput}
                        onChange={(e) => setEpLabelInput(e.target.value)}
                        placeholder="e.g. S1 EP34"
                        className="rounded-xl border border-white/15 bg-[#050806] px-3 py-2 font-mono-tabular text-xs font-bold text-white outline-none focus:border-[#00FF66]"
                      />
                      <input
                        type="text"
                        value={epTitleInput}
                        onChange={(e) => setEpTitleInput(e.target.value)}
                        placeholder="Episode title (optional)"
                        className="rounded-xl border border-white/15 bg-[#050806] px-3 py-2 text-xs text-white outline-none focus:border-[#00FF66]"
                      />
                      <select
                        value={epQualityInput}
                        onChange={(e) => setEpQualityInput(e.target.value)}
                        className="rounded-xl border border-white/15 bg-[#050806] px-3 py-2 text-xs font-semibold text-white outline-none focus:border-[#00FF66]"
                      >
                        <option value="4K">4K</option>
                        <option value="HD">HD</option>
                        <option value="1080P">1080P</option>
                        <option value="Dual Audio">Dual Audio</option>
                      </select>
                    </div>
                    <div className="flex flex-wrap items-center gap-2">
                      <input
                        type="url"
                        value={epUrlInput}
                        onChange={(e) => setEpUrlInput(e.target.value)}
                        placeholder="Paste direct HTTPS video link for this episode"
                        className="min-w-[200px] flex-1 rounded-xl border border-white/15 bg-[#050806] px-3 py-2 text-xs text-white outline-none focus:border-[#00FF66]"
                      />
                      <button
                        type="submit"
                        disabled={epSaving}
                        className="rounded-xl bg-[#00FF66] px-4 py-2 text-xs font-extrabold text-[#050806] hover:bg-[#00E676] disabled:opacity-50"
                      >
                        {epSaving ? 'Saving...' : 'Save Episode'}
                      </button>
                    </div>
                    {epError ? <p className="text-[11px] text-red-400">{epError}</p> : null}
                  </form>
                ) : null}
              </section>
            ) : null}

            {/* Similar Titles Row (Series zisa nayo) */}
            {similarTitles.length > 0 ? (
              <section className="space-y-3">
                <div className="flex items-center justify-between">
                  <h2 className="font-display text-base font-bold text-white sm:text-lg">
                    {isSeries ? 'Series zisa nayo' : 'Filime zisa nayo'}
                  </h2>
                  <button
                    type="button"
                    onClick={() => {
                      setCategory('All');
                      setVideoTypeFilter('all');
                      setNarrator('Bose');
                    }}
                    className="whitespace-nowrap shrink-0 text-xs font-semibold text-[#E11D48] hover:text-white"
                  >
                    Reba zose →
                  </button>
                </div>
                <div className="no-scrollbar flex items-stretch gap-3.5 overflow-x-auto pb-2">
                  {similarTitles.map((m) => (
                    <CinemaPosterCard
                      key={`sim-${m.id}`}
                      item={m}
                      isActive={currentMovie?.id === m.id}
                      isPremium={isPremium}
                      saved={watchlistSet.has(m.id)}
                      showUpdatedTag={Boolean(m.episodes && m.episodes.length > 0)}
                      translatorOverrides={translatorOverrides}
                      onOpen={() => openMovieDetail(m, false)}
                      onToggleWatchlist={() => onToggleWatchlist(m.id)}
                      onShare={() => onShareItem(m)}
                    />
                  ))}
                </div>
              </section>
            ) : null}

            {/* Continue Watching (Komeza urebe) */}
            {continueMovies.length > 0 ? (
              <section className="space-y-3 border-t border-white/10 pt-6">
                <h2 className="font-display text-base font-bold text-white">Komeza urebe</h2>
                <div className="no-scrollbar flex items-stretch gap-3.5 overflow-x-auto pb-2">
                  {continueMovies.map(({ entry, item }) => (
                    <CinemaPosterCard
                      key={`cont-${entry.mediaId}`}
                      item={item}
                      isActive={currentMovie?.id === item.id}
                      isPremium={isPremium}
                      saved={watchlistSet.has(item.id)}
                      translatorOverrides={translatorOverrides}
                      onOpen={() => openMovieDetail(item, true)}
                      onToggleWatchlist={() => onToggleWatchlist(item.id)}
                      onShare={() => onShareItem(item)}
                    />
                  ))}
                </div>
              </section>
            ) : null}

            {/* Izikunzwe uyu munsi (Trending / Popular Today) */}
            {trendingMovies.length > 0 ? (
              <section className="space-y-3">
                <div className="flex items-center justify-between">
                  <h2 className="flex items-center gap-2 font-display text-base font-bold text-white">
                    <Fire size={17} weight="duotone" className="text-[#E11D48]" />
                    <span>Izikunzwe uyu munsi</span>
                  </h2>
                </div>
                <div className="no-scrollbar flex items-stretch gap-3.5 overflow-x-auto pb-2">
                  {trendingMovies.map((m) => (
                    <CinemaPosterCard
                      key={`trend-${m.id}`}
                      item={m}
                      isActive={currentMovie?.id === m.id}
                      isPremium={isPremium}
                      saved={watchlistSet.has(m.id)}
                      translatorOverrides={translatorOverrides}
                      onOpen={() => openMovieDetail(m, false)}
                      onToggleWatchlist={() => onToggleWatchlist(m.id)}
                      onShare={() => onShareItem(m)}
                    />
                  ))}
                </div>
              </section>
            ) : null}

            {/* Episode nshya (Updated Series) */}
            {newEpisodeSeries.length > 0 ? (
              <section className="space-y-3">
                <h2 className="font-display text-base font-bold text-white">Episode nshya</h2>
                <div className="no-scrollbar flex items-stretch gap-3.5 overflow-x-auto pb-2">
                  {newEpisodeSeries.map((m) => (
                    <CinemaPosterCard
                      key={`epnew-${m.id}`}
                      item={m}
                      isActive={currentMovie?.id === m.id}
                      isPremium={isPremium}
                      saved={watchlistSet.has(m.id)}
                      showUpdatedTag
                      translatorOverrides={translatorOverrides}
                      onOpen={() => openMovieDetail(m, false)}
                      onToggleWatchlist={() => onToggleWatchlist(m.id)}
                      onShare={() => onShareItem(m)}
                    />
                  ))}
                </div>
              </section>
            ) : null}

            {/* Filime nshya (Fresh Releases) */}
            {freshMovies.length > 0 ? (
              <section className="space-y-3">
                <h2 className="flex items-center gap-2 font-display text-base font-bold text-white">
                  <Sparkle size={16} weight="duotone" className="text-[#00FF66]" />
                  <span>Filime nshya</span>
                </h2>
                <div className="no-scrollbar flex items-stretch gap-3.5 overflow-x-auto pb-2">
                  {freshMovies.map((m) => (
                    <CinemaPosterCard
                      key={`fresh-${m.id}`}
                      item={m}
                      isActive={currentMovie?.id === m.id}
                      isPremium={isPremium}
                      saved={watchlistSet.has(m.id)}
                      translatorOverrides={translatorOverrides}
                      onOpen={() => openMovieDetail(m, false)}
                      onToggleWatchlist={() => onToggleWatchlist(m.id)}
                      onShare={() => onShareItem(m)}
                    />
                  ))}
                </div>
              </section>
            ) : null}

            {/* Search & Filters + Full Catalog Grid */}
            <section ref={catalogSectionRef} className="space-y-4 border-t border-white/10 pt-6 scroll-mt-20">
              <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
                <div className="relative flex-1">
                  <MagnifyingGlass
                    size={15}
                    weight="duotone"
                    className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 text-[#00FF66]"
                  />
                  <input
                    type="search"
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                    placeholder="Shakisha filime, umusobanuzi, cyangwa igihugu..."
                    className="w-full rounded-xl border border-white/15 bg-[#0B110D] py-2 pl-10 pr-4 text-xs text-white placeholder:text-neutral-500 outline-none focus:border-[#00FF66]"
                  />
                </div>
                <div className="flex items-center gap-1 rounded-xl bg-[#0B110D] p-1">
                  {(
                    [
                      { id: 'all', label: dict.filter_all },
                      { id: 'Filme gusa', label: dict.filter_movies },
                      { id: 'Serie gusa', label: dict.filter_series },
                    ] as const
                  ).map((t) => (
                    <button
                      key={t.id}
                      type="button"
                      onClick={() => setVideoTypeFilter(t.id)}
                      className={`whitespace-nowrap shrink-0 rounded-lg px-3 py-1.5 text-xs font-semibold transition-colors ${
                        videoTypeFilter === t.id
                          ? 'bg-[#00FF66] text-[#050806]'
                          : 'text-neutral-300 hover:text-white'
                      }`}
                    >
                      {t.label}
                    </button>
                  ))}
                </div>
              </div>

              <div className="no-scrollbar flex items-center gap-1.5 overflow-x-auto pb-1">
                {AGA_CATEGORIES.map((cat) => (
                  <button
                    key={cat}
                    type="button"
                    onClick={() => setCategory(cat)}
                    className={`whitespace-nowrap shrink-0 rounded-lg px-3 py-1.5 text-xs font-semibold transition-colors ${
                      category === cat
                        ? 'bg-[#00FF66] text-[#050806]'
                        : 'bg-[#0B110D] text-neutral-300 hover:text-white'
                    }`}
                  >
                    {cat}
                  </button>
                ))}
              </div>

              <div className="no-scrollbar flex items-center gap-1.5 overflow-x-auto pb-1">
                <span className="shrink-0 pr-1 text-[11px] font-semibold text-neutral-400">
                  {dict.sec_narrators}:
                </span>
                {quickNarratorPills.map((n) => (
                  <button
                    key={n}
                    type="button"
                    onClick={() => setNarrator(n)}
                    className={`whitespace-nowrap shrink-0 rounded-lg px-2.5 py-1 text-xs font-medium transition-colors ${
                      narrator === n
                        ? 'bg-[#00FF66]/20 text-[#00FF66]'
                        : 'text-neutral-400 hover:text-white'
                    }`}
                  >
                    {n}
                  </button>
                ))}
              </div>

              <div className="flex items-center justify-between">
                <h2 className="font-display text-base font-bold text-white">
                  {dict.sec_all_movies} ({filteredMovies.length})
                </h2>
              </div>

              {filteredMovies.length > 0 ? (
                <div className="grid grid-cols-2 gap-4 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-6">
                  {filteredMovies.map((m) => (
                    <div key={`grid-${m.id}`} className="flex justify-center">
                      <CinemaPosterCard
                        item={m}
                        isActive={currentMovie?.id === m.id}
                        isPremium={isPremium}
                        saved={watchlistSet.has(m.id)}
                        showUpdatedTag={Boolean(m.episodes && m.episodes.length > 0)}
                        translatorOverrides={translatorOverrides}
                        onOpen={() => openMovieDetail(m, false)}
                        onToggleWatchlist={() => onToggleWatchlist(m.id)}
                        onShare={() => onShareItem(m)}
                      />
                    </div>
                  ))}
                </div>
              ) : (
                <div className="rounded-2xl border border-white/10 bg-[#0B110D] p-7 text-center text-xs text-neutral-400">
                  No Agasobanuyekeinnow movies match this filter yet. Try choosing &ldquo;Bose&rdquo; or &ldquo;All&rdquo;.
                </div>
              )}
            </section>

            {/* Viewer Thoughts (Comments) */}
            {currentMovie ? (
              <section className="space-y-3 rounded-2xl border border-white/10 bg-[#0B110D] p-4 sm:p-5">
                <div className="flex items-center gap-2 text-sm font-semibold text-white">
                  <ChatCircleDots size={16} weight="duotone" className="text-[#00FF66]" />
                  <span>Viewer Thoughts ({currentMovie.comments.length})</span>
                </div>
                <form onSubmit={handleComment} className="flex items-center gap-2">
                  <img
                    src={user.avatarUrl}
                    alt={user.username}
                    referrerPolicy="no-referrer"
                    className="h-8 w-8 shrink-0 rounded-full object-cover"
                  />
                  <input
                    type="text"
                    value={commentText}
                    onChange={(e) => setCommentText(e.target.value)}
                    placeholder="Andika igitekerezo cyawe..."
                    className="min-w-0 flex-1 rounded-xl border border-white/10 bg-[#050806] px-3 py-2 text-xs text-white outline-none focus:border-[#00FF66]"
                  />
                  <button
                    type="submit"
                    className="flex shrink-0 items-center gap-1 rounded-xl bg-[#00FF66] px-3.5 py-2 text-xs font-bold text-[#050806] hover:bg-[#00E676]"
                  >
                    <PaperPlaneTilt size={14} weight="fill" />
                    Post
                  </button>
                </form>
                <div className="space-y-2.5 pt-1">
                  {currentMovie.comments.map((c) => (
                    <div key={c.id} className="flex items-start gap-2.5 text-xs">
                      <img
                        src={c.avatarUrl}
                        alt={c.username}
                        referrerPolicy="no-referrer"
                        className="h-7 w-7 shrink-0 rounded-full object-cover"
                      />
                      <div>
                        <span className="font-semibold text-[#00FF66]">{c.username}: </span>
                        <span className="text-neutral-200">{c.text}</span>
                      </div>
                    </div>
                  ))}
                </div>
              </section>
            ) : null}

            {/* Abasobanuzi bose (Full 70-Translator Directory Grid) */}
            <section className="space-y-4 border-t border-white/10 pt-7">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2.5">
                  <span className="h-5 w-1 rounded-full bg-[#00FF66]" aria-hidden="true" />
                  <h2 className="font-display text-lg font-bold tracking-tight text-white">
                    Abasobanuzi bose
                  </h2>
                  <span className="font-mono-tabular text-xs font-medium text-neutral-400">
                    {TRANSLATORS.length}
                  </span>
                </div>
                {narrator !== 'Bose' || translatorLetter || translatorSearch ? (
                  <button
                    type="button"
                    onClick={() => {
                      setNarrator('Bose');
                      setTranslatorLetter('');
                      setTranslatorSearch('');
                    }}
                    className="rounded-lg border border-white/15 bg-[#0B110D] px-2.5 py-1 text-[11px] font-semibold text-neutral-300 transition-colors hover:border-[#00FF66] hover:text-[#00FF66]"
                  >
                    Reba bose
                  </button>
                ) : null}
              </div>

              {/* Search + Sort Row */}
              <div className="flex flex-col gap-3 sm:flex-row sm:items-center">
                <div className="relative w-full sm:w-64">
                  <MagnifyingGlass
                    size={15}
                    weight="bold"
                    className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-neutral-400"
                  />
                  <input
                    type="search"
                    value={translatorSearch}
                    onChange={(e) => setTranslatorSearch(e.target.value)}
                    placeholder="Shakisha umusobanuzi..."
                    className="w-full rounded-lg border border-white/15 bg-[#050806] py-2 pl-9 pr-3 text-xs text-white placeholder:text-neutral-500 outline-none transition-colors focus:border-[#00FF66]"
                  />
                </div>

                <div className="inline-flex w-fit max-w-full items-center gap-1 overflow-x-auto rounded-lg border border-white/10 bg-[#0B110D] p-1">
                  {(
                    [
                      { id: 'most', label: 'Filime nyinshi' },
                      { id: 'newest', label: 'Nshya' },
                      { id: 'viewed', label: 'Barebwa cyane' },
                      { id: 'az', label: 'A-Z' },
                    ] as const
                  ).map((opt) => (
                    <button
                      key={opt.id}
                      type="button"
                      onClick={() => setTranslatorSort(opt.id)}
                      className={`whitespace-nowrap shrink-0 rounded-md px-3 py-1.5 text-[11px] font-bold transition-colors ${
                        translatorSort === opt.id
                          ? 'bg-[#00FF66] text-[#050806]'
                          : 'text-neutral-300 hover:text-white'
                      }`}
                    >
                      {opt.label}
                    </button>
                  ))}
                </div>
              </div>

              {/* Alphabet Quick-Filter Row */}
              <div className="flex flex-wrap items-center gap-1.5">
                {ALPHABET_FILTERS.map((letter) => {
                  const hasAny = availableTranslatorLetters.has(letter);
                  const isActive = translatorLetter === letter;
                  return (
                    <button
                      key={letter}
                      type="button"
                      disabled={!hasAny}
                      onClick={() => setTranslatorLetter((prev) => (prev === letter ? '' : letter))}
                      className={`flex h-7 w-7 items-center justify-center rounded-md text-[11px] font-bold transition-colors ${
                        isActive
                          ? 'border border-[#00FF66] bg-[#00FF66] text-[#050806]'
                          : hasAny
                          ? 'border border-white/15 bg-[#0B110D] text-neutral-200 hover:border-[#00FF66] hover:text-[#00FF66]'
                          : 'cursor-default text-neutral-600/70'
                      }`}
                    >
                      {letter}
                    </button>
                  );
                })}
              </div>

              {/* Dense 5-Column Translators Grid */}
              {filteredTranslators.length > 0 ? (
                <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5">
                  {filteredTranslators.map((tr) => {
                    const isSelected = narrator === tr.name;
                    const avatarSrc = getTranslatorAvatar(tr.name, tr.avatar, translatorOverrides);
                    return (
                      <button
                        key={tr.id}
                        type="button"
                        onClick={() => handleSelectTranslatorCard(tr.name)}
                        className={`group flex min-w-0 items-center gap-3 rounded-xl border px-3 py-2.5 text-left transition-colors ${
                          isSelected
                            ? 'border-[#00FF66] bg-[#00FF66]/10'
                            : 'border-white/10 bg-[#0B110D] hover:border-[#00FF66]/55 hover:bg-[#0E1711]'
                        }`}
                      >
                        <img
                          src={avatarSrc}
                          alt={tr.name}
                          referrerPolicy="no-referrer"
                          className="h-10 w-10 shrink-0 rounded-full object-cover ring-1 ring-white/10"
                        />
                        <div className="min-w-0 flex-1">
                          <p
                            className={`truncate text-[13px] font-bold transition-colors ${
                              isSelected ? 'text-[#00FF66]' : 'text-white group-hover:text-[#00FF66]'
                            }`}
                          >
                            {tr.name}
                          </p>
                          <p className="truncate font-mono-tabular text-[11px] text-neutral-400">
                            {tr.count} filime na series
                          </p>
                        </div>
                      </button>
                    );
                  })}
                </div>
              ) : (
                <div className="rounded-xl border border-white/10 bg-[#0B110D] p-6 text-center text-xs text-neutral-400">
                  Nta musobanuzi ubonetse kuri uku gushakisha.
                </div>
              )}
            </section>
          </>
        )}

        <SocialConnectBar runtimeConfig={runtimeConfig} />
      </main>
    </div>
  );
}
