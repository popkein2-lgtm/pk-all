import { useEffect, useRef, useState } from 'react';
import {
  ArrowSquareOut,
  BookmarkSimple,
  ChatCircleDots,
  DownloadSimple,
  FastForward,
  Heart,
  Lock,
  MusicNotes,
  PaperPlaneTilt,
  Play,
  Plus,
  Repeat,
  ShareNetwork,
  Sparkle,
  SpeakerHigh,
  SpeakerSlash,
  UserCheck,
  UserPlus,
} from '@phosphor-icons/react';
import { Check } from '@phosphor-icons/react';
import { I18N } from '../data/i18n.ts';
import type { LanguageCode, MediaItem, PageId, UserProfile } from '../types/pkall.ts';
import { apiFetch } from '../lib/api.ts';
import { WatermarkPlayer } from '../components/WatermarkPlayer.tsx';
import { PK_TRANSPARENT_WATERMARK_SVG, PkBrandLogo } from '../components/PkAiLogo.tsx';
import { PK_OUTRO_WATERMARK_VIDEO } from '../utils/brandAssets.ts';
import { resolveOriginalVideoMedia } from '../utils/originalVideoCatalog.ts';
import { getTranslatorMonogramAvatar } from '../utils/translatorAvatars.ts';
import { downloadWatermarkedMedia } from '../utils/watermark.ts';
import { getReelFilterCss } from '../utils/reelEditor.ts';
import { canWatchAgasobanuye } from '../utils/region.ts';
import { isUploadedMedia, recordWatchSignal } from '../utils/watchBot.ts';
import {
  detectVideoLink,
  getEmbedCropScaleClass,
} from '../utils/videoLinks.ts';

interface VideoPageProps {
  user: UserProfile;
  media: MediaItem[];
  lang: LanguageCode;
  initialCategory?: 'All' | 'Reels';
  onMediaUpdated: (item: MediaItem) => void;
  onToggleWatchlist: (mediaId: string) => void;
  onSendToChat: (item: MediaItem) => void;
  onOpenUpload: () => void;
  onOpenPremium: () => void;
  onShareItem: (item: MediaItem) => void;
  onNavigate: (page: PageId) => void;
}

const VIDEO_CATEGORIES = [
  'All',
  'Movie Trailers',
  'Agasobanuyekeinnow',
  'Reels',
  'Life Tricks & Tips',
  'Comedy',
  'Cartoon',
  'Drama',
] as const;

const REEL_SPEEDS = [1, 1.25, 1.5, 2] as const;

const DISTINCT_REEL_PROFILES = [
  'KigaliPulse',
  'NeonFrames',
  'AfroVibesRW',
  'CinemaRush',
  'DrillZone',
  'StreetLens',
  'PixelArena',
  'BeatCraft',
  'ClipVault',
  'NightReel',
  'EchoStudio',
  'VeloVision',
  'GlowMedia',
  'TurboCuts',
  'MetroWave',
  'SolarBeats',
  'NovaStream',
  'PeakMoments',
  'RiftGamer',
  'StarlightRW',
] as const;

function getDistinctReelProfile(reel: MediaItem, index: number): { name: string; avatar: string } {
  const cleanOriginal = (reel.creatorName || '').trim();
  const isGeneric =
    !cleanOriginal ||
    cleanOriginal.toLowerCase() === 'pk all studio' ||
    cleanOriginal.toLowerCase() === 'pkallstudio' ||
    cleanOriginal.toLowerCase() === 'pk all';
  const assignedName = isGeneric
    ? DISTINCT_REEL_PROFILES[index % DISTINCT_REEL_PROFILES.length]
    : `${cleanOriginal}`;
  const avatar = getTranslatorMonogramAvatar(`${assignedName}-${index}`);
  return { name: assignedName, avatar };
}

function formatReelClock(sec: number): string {
  const safe = Math.max(0, Math.floor(sec));
  const h = Math.floor(safe / 3600);
  const m = Math.floor((safe % 3600) / 60);
  const s = safe % 60;
  if (h > 0) return `${h}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}

function parseDurationSec(raw?: string): number {
  const str = (raw || '').trim();
  if (!str) return 45;
  const parts = str.split(':').map((p) => Number.parseInt(p, 10));
  if (parts.some((n) => !Number.isFinite(n) || n < 0)) return 45;
  if (parts.length === 3) return Math.max(1, parts[0] * 3600 + parts[1] * 60 + parts[2]);
  if (parts.length === 2) return Math.max(1, parts[0] * 60 + parts[1]);
  return 45;
}

export function VideoPage({
  user,
  media,
  lang,
  initialCategory = 'All',
  onMediaUpdated,
  onToggleWatchlist,
  onSendToChat,
  onOpenUpload,
  onOpenPremium,
  onShareItem,
  onNavigate,
}: VideoPageProps) {
  const [selectedCategory, setSelectedCategory] = useState<(typeof VIDEO_CATEGORIES)[number]>(initialCategory);
  const [selectedVideo, setSelectedVideo] = useState<MediaItem | null>(null);
  const [activeReelId, setActiveReelId] = useState<string | null>(null);
  const [reelMuted, setReelMuted] = useState(true);
  const [reelSpeedMap, setReelSpeedMap] = useState<Record<string, number>>({});
  const [reelTimeMap, setReelTimeMap] = useState<Record<string, { cur: number; dur: number }>>({});
  const [reelNoticeMap, setReelNoticeMap] = useState<Record<string, string>>({});
  const [pausedReelMap, setPausedReelMap] = useState<Record<string, boolean>>({});
  const [outroReelMap, setOutroReelMap] = useState<Record<string, boolean>>({});
  const [commentDraft, setCommentDraft] = useState('');
  const [postingComment, setPostingComment] = useState(false);
  const reelsContainerRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    setSelectedCategory(initialCategory);
  }, [initialCategory]);

  const dict = I18N[lang];
  const isPremium = Boolean(user.premiumExpiresAt && user.premiumExpiresAt > Date.now());
  const watchlistSet = new Set(user.watchlist || []);

  const videoFeed = media.filter((item) => {
    if (selectedCategory === 'All') {
      return (
        item.kind === 'trailer' ||
        item.kind === 'reel' ||
        item.kind === 'gaming' ||
        item.kind === 'agasobanuye'
      );
    }
    if (selectedCategory === 'Movie Trailers') return item.kind === 'trailer' || item.kind === 'gaming';
    if (selectedCategory === 'Agasobanuyekeinnow') return item.kind === 'agasobanuye';
    if (selectedCategory === 'Reels') return item.kind === 'reel';
    if (selectedCategory === 'Life Tricks & Tips') {
      return (
        item.kind === 'reel' &&
        (item.category.toLowerCase().includes('trick') ||
          item.category.toLowerCase().includes('tip') ||
          item.title.toLowerCase().includes('trick') ||
          item.title.toLowerCase().includes('tip'))
      );
    }
    return item.category.toLowerCase().includes(selectedCategory.toLowerCase());
  });

  const activeWatch =
    selectedVideo && videoFeed.some((v) => v.id === selectedVideo.id)
      ? selectedVideo
      : videoFeed[0] || null;

  const isReelsMode = selectedCategory === 'Reels' || selectedCategory === 'Life Tricks & Tips';

  // Auto-select first Reel immediately when opening Reels feed
  useEffect(() => {
    if (!isReelsMode) return;
    if (videoFeed.length > 0 && (!activeReelId || !videoFeed.some((v) => v.id === activeReelId))) {
      setActiveReelId(videoFeed[0].id);
    }
  }, [isReelsMode, videoFeed, activeReelId]);

  // Instagram Reels / TikTok style IntersectionObserver: automatically play the Reel in view & pause others
  useEffect(() => {
    if (!isReelsMode) return;
    const container = reelsContainerRef.current;
    if (!container || typeof IntersectionObserver === 'undefined') return;

    const cards = container.querySelectorAll<HTMLElement>('[data-reel-id]');
    if (cards.length === 0) return;

    const observer = new IntersectionObserver(
      (entries) => {
        let best: { id: string; ratio: number } | null = null;
        for (const entry of entries) {
          const id = (entry.target as HTMLElement).dataset.reelId;
          if (!id) continue;
          if (entry.isIntersecting && entry.intersectionRatio >= 0.58) {
            if (!best || entry.intersectionRatio > best.ratio) {
              best = { id, ratio: entry.intersectionRatio };
            }
          }
        }
        if (best) {
          setActiveReelId((prev) => (prev === best.id ? prev : best.id));
        }
      },
      {
        root: container,
        threshold: [0.35, 0.58, 0.75, 0.9],
      }
    );

    cards.forEach((card) => observer.observe(card));
    return () => observer.disconnect();
  }, [isReelsMode, videoFeed.length]);

  // Auto-play active direct <video> Reel & pause all others on scroll
  useEffect(() => {
    if (!isReelsMode) return;
    videoFeed.forEach((item) => {
      const vid = document.getElementById(`reel-vid-${item.id}`) as HTMLVideoElement | null;
      if (!vid) return;
      if (item.id === activeReelId) {
        vid.muted = reelMuted || Boolean(item.reelEdits?.originalAudioMuted);
        vid.play().catch(() => {
          // If browser blocks unmuted autoplay, fallback silently to muted autoplay
          vid.muted = true;
          vid.play().catch(() => {});
        });
      } else {
        vid.pause();
      }
    });
  }, [isReelsMode, activeReelId, reelMuted, videoFeed]);

  const handleInteract = async (
    itemId: string,
    action: 'like' | 'repost' | 'save' | 'follow'
  ) => {
    const targetItem = media.find((m) => m.id === itemId);
    if (targetItem && (action === 'like' || action === 'save')) {
      recordWatchSignal(user.id, targetItem, action === 'like' ? 'like' : 'watchlist');
    }
    try {
      const res = await apiFetch<{ item: MediaItem }>(`/api/media/${itemId}/interact`, {
        method: 'POST',
        body: JSON.stringify({ action }),
      });
      onMediaUpdated(res.item);
      if (selectedVideo?.id === itemId) setSelectedVideo(res.item);
    } catch {
      // Ignore transient errors
    }
  };

  const handlePostComment = async (e: React.FormEvent, itemId: string) => {
    e.preventDefault();
    if (!commentDraft.trim()) return;
    setPostingComment(true);
    try {
      const res = await apiFetch<{ item: MediaItem }>(`/api/media/${itemId}/interact`, {
        method: 'POST',
        body: JSON.stringify({ action: 'comment', commentText: commentDraft }),
      });
      onMediaUpdated(res.item);
      setSelectedVideo(res.item);
      setCommentDraft('');
    } finally {
      setPostingComment(false);
    }
  };

  return (
    <div className="min-h-screen bg-[#050806] pb-24">
      {/* Header + Category Filter + [+] Upload Icon */}
      <header className="sticky top-0 z-30 border-b border-[#00FF66]/20 bg-[#050806]/92 backdrop-blur-md">
        <div className="mx-auto flex max-w-6xl items-center justify-between gap-3 px-4 py-2.5 sm:px-6">
          <div className="flex items-center gap-2.5 min-w-0">
            <PkBrandLogo
              className="animate-ring-beat h-9 w-9 rounded-xl border-2 border-[#00FF66] shadow-lg shadow-[#00FF66]/20"
              svgClassName="h-7 w-7"
            />
            <div className="min-w-0">
              <h1 className="font-display truncate text-base font-bold text-white sm:text-lg">
                <span className="pk-keyword-gradient">PK All</span> · Videos &amp; <span className="pk-accent-2">Reels</span>
              </h1>
              <p className="truncate text-[11px] text-neutral-400">
                Trailers, Reels, Comedy, Cartoon, Drama &amp; Agasobanuyekeinnow
              </p>
            </div>
          </div>
          <div className="flex shrink-0 items-center gap-2">
            <button
              type="button"
              onClick={() => onNavigate('agasobanuye')}
              className="hidden items-center gap-1.5 rounded-xl border border-[#00FF66]/35 bg-[#00FF66]/10 px-3 py-1.5 text-xs font-semibold text-[#00FF66] hover:bg-[#00FF66]/20 sm:inline-flex"
            >
              Agasobanuyekeinnow
              <ArrowSquareOut size={14} weight="bold" />
            </button>
          </div>
        </div>

        <div className="no-scrollbar mx-auto flex max-w-6xl items-center gap-1.5 overflow-x-auto px-4 pb-2.5 sm:px-6">
          {VIDEO_CATEGORIES.map((cat) => (
            <button
              key={cat}
              type="button"
              onClick={() => {
                setSelectedCategory(cat);
                setSelectedVideo(null);
              }}
              className={`whitespace-nowrap shrink-0 rounded-xl px-3 py-1.5 text-xs font-semibold transition-colors ${
                selectedCategory === cat
                  ? 'bg-[#00FF66] text-[#050806]'
                  : 'border border-white/10 bg-[#0B110D] text-neutral-300 hover:border-[#00FF66]/40 hover:text-white'
              }`}
            >
              {cat}
            </button>
          ))}
        </div>
      </header>

      <main className="mx-auto max-w-6xl px-4 pt-5 sm:px-6">
        {/* Geo-restriction guard when user outside Rwanda & Burundi selects Agasobanuyekeinnow */}
        {selectedCategory === 'Agasobanuyekeinnow' && !canWatchAgasobanuye(user) ? (
          <div className="relative overflow-hidden rounded-2xl border border-amber-400/35 bg-[#0B110D] p-7 text-center">
            <div className="pointer-events-none absolute inset-0 blur-xl opacity-35">
              <div className="h-full w-full bg-gradient-to-br from-[#00FF66]/20 to-black" />
            </div>
            <div className="relative z-10 mx-auto max-w-md space-y-3">
              <div className="mx-auto flex h-11 w-11 items-center justify-center rounded-2xl bg-amber-400/15 text-amber-300">
                <Lock size={22} weight="duotone" />
              </div>
              <h2 className="font-display text-base font-bold text-white">
                Agasobanuyekeinnow Blurred Outside Rwanda &amp; Burundi
              </h2>
              <p className="text-xs leading-relaxed text-neutral-300">
                Your profile is currently set to {user.flag} {user.countryName} ({user.dialCode}). Agasobanuyekeinnow is unlocked for Rwanda (+250) and Burundi (+257) users.
              </p>
              <button
                type="button"
                onClick={() => onNavigate('chat')}
                className="rounded-xl bg-[#00FF66] px-4 py-2 text-xs font-bold text-[#050806]"
              >
                Update Country in Kein Lite Settings
              </button>
            </div>
          </div>
        ) : selectedCategory === 'Reels' || selectedCategory === 'Life Tricks & Tips' ? (
          /* Vertical Instagram/TikTok-style Auto-Play Snap Scroll Reels View */
          <div className="mx-auto max-w-md space-y-3 pb-4">
            <div className="flex items-center justify-between text-xs text-neutral-400">
              <span>
                {selectedCategory === 'Life Tricks & Tips'
                  ? `${videoFeed.length} everyday life tricks & tips`
                  : `Scroll down for ${videoFeed.length} auto-play Reels`}
              </span>
              <span className="pk-keyword-gradient font-semibold">Auto-Play · Kwihutisha</span>
            </div>
            <div
              ref={reelsContainerRef}
              className="no-scrollbar h-[calc(100vh-220px)] min-h-[455px] max-h-[600px] snap-y snap-mandatory space-y-5 overflow-y-auto overscroll-y-contain scroll-smooth pb-12"
            >
              {videoFeed.map((reel, reelIndex) => {
                const isLiked = reel.likedBy.includes(user.id);
                const isFollowed = reel.followers.includes(user.id);
                const reelProfile = getDistinctReelProfile(reel, reelIndex);
                const edits = reel.reelEdits;
                const reelLink = reel.mediaUrl ? detectVideoLink(reel.mediaUrl) : null;
                const isEmbeddedReel = Boolean(reelLink?.embedUrl);
                const isReelPlaying = activeReelId === reel.id;
                const autoplayEmbedUrl = (() => {
                  if (!reelLink?.embedUrl) return '';
                  try {
                    const u = new URL(reelLink.embedUrl);
                    u.searchParams.set('autoplay', '1');
                    if (reelLink.provider === 'youtube') {
                      u.searchParams.set('mute', reelMuted ? '1' : '0');
                      u.searchParams.set('playsinline', '1');
                    }
                    return u.toString();
                  } catch {
                    return reelLink.embedUrl;
                  }
                })();
                const visualStyle = edits
                  ? {
                      filter: getReelFilterCss(edits.filter),
                      transform: `scaleX(${edits.mirrored ? -1 : 1}) rotate(${edits.rotationDeg}deg)`,
                    }
                  : undefined;
                return (
                  <article
                    key={reel.id}
                    data-reel-id={reel.id}
                    className="relative mx-auto w-full max-w-[300px] snap-center overflow-hidden rounded-3xl border border-[#00FF66]/25 bg-[#0B110D] shadow-2xl"
                  >
                    <div className="relative h-[425px] sm:h-[455px] w-full overflow-hidden bg-black">
                      <div className="h-full w-full" style={visualStyle}>
                        {isEmbeddedReel && reelLink?.embedUrl ? (
                          isReelPlaying ? (
                            <div className="relative h-full w-full overflow-hidden bg-black">
                              <iframe
                                key={`${reel.id}-${reelMuted ? 'm' : 'u'}`}
                                src={autoplayEmbedUrl}
                                title={reel.title}
                                allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share; fullscreen"
                                referrerPolicy="strict-origin-when-cross-origin"
                                allowFullScreen
                                className={`h-full w-full border-0 bg-black ${getEmbedCropScaleClass(reelLink.provider)}`}
                              />
                              <div className="pointer-events-none absolute inset-x-0 top-0 h-14 bg-gradient-to-b from-black/95 via-black/65 to-transparent" />
                              <div className="pointer-events-none absolute inset-x-0 bottom-0 h-16 bg-gradient-to-t from-black/95 via-black/60 to-transparent" />
                              <div className="pointer-events-none absolute bottom-0 right-0 h-14 w-28 bg-gradient-to-tl from-black/90 via-black/65 to-transparent" />
                              <div className="pointer-events-none absolute left-0 top-0 h-12 w-28 bg-gradient-to-br from-black/85 via-black/55 to-transparent" />
                            </div>
                          ) : (
                            <button
                              type="button"
                              onClick={() => {
                                setActiveReelId(reel.id);
                                recordWatchSignal(user.id, reel, 'view');
                              }}
                              aria-label={`Play ${reel.title}`}
                              className="group relative h-full w-full overflow-hidden bg-black"
                            >
                              <img
                                src={reel.thumbnailUrl || resolveOriginalVideoMedia({ kind: reel.kind, title: reel.title, category: reel.category, id: reel.id }).thumbnailUrl}
                                alt={reel.title}
                                referrerPolicy="no-referrer"
                                draggable={false}
                                onError={(e) => {
                                  const fb = resolveOriginalVideoMedia({ kind: reel.kind, title: reel.title, category: reel.category, id: reel.id }).thumbnailUrl;
                                  if (e.currentTarget.src !== fb) {
                                    e.currentTarget.src = fb;
                                  }
                                }}
                                className="h-full w-full object-cover brightness-85 transition-transform duration-500 group-hover:scale-105"
                              />
                              <div className="absolute inset-0 flex items-center justify-center bg-black/25">
                                <div className="flex h-12 w-12 items-center justify-center rounded-full border border-[#00FF66]/65 bg-[#050806]/80 shadow-xl backdrop-blur-md">
                                  <Play size={22} weight="fill" className="translate-x-0.5 text-[#00FF66]" />
                                </div>
                              </div>
                            </button>
                          )
                        ) : reel.mediaUrl ? (
                          <video
                            id={`reel-vid-${reel.id}`}
                            src={reel.mediaUrl}
                            poster={reel.thumbnailUrl}
                            autoPlay={isReelPlaying && !pausedReelMap[reel.id]}
                            controls={false}
                            disablePictureInPicture
                            disableRemotePlayback
                            draggable={false}
                            onContextMenu={(e) => e.preventDefault()}
                            playsInline
                            muted={reelMuted || Boolean(edits?.originalAudioMuted)}
                            onEnded={() => {
                              setOutroReelMap((prev) => ({ ...prev, [reel.id]: true }));
                            }}
                            onLoadedMetadata={(e) => {
                              const targetSpeed = reelSpeedMap[reel.id] || edits?.speed || 1;
                              e.currentTarget.playbackRate = targetSpeed;
                              setReelTimeMap((prev) => ({
                                ...prev,
                                [reel.id]: {
                                  cur: 0,
                                  dur: Number.isFinite(e.currentTarget.duration)
                                    ? e.currentTarget.duration
                                    : parseDurationSec(reel.duration),
                                },
                              }));
                            }}
                            onTimeUpdate={(e) => {
                              const vid = e.currentTarget;
                              if (edits && (vid.currentTime < edits.trimStart || vid.currentTime >= edits.trimEnd)) {
                                vid.currentTime = edits.trimStart;
                              }
                              setReelTimeMap((prev) => ({
                                ...prev,
                                [reel.id]: {
                                  cur: vid.currentTime,
                                  dur: Number.isFinite(vid.duration)
                                    ? vid.duration
                                    : parseDurationSec(reel.duration),
                                },
                              }));
                            }}
                            className="h-full w-full object-cover"
                          />
                        ) : (
                          <img
                            src={reel.thumbnailUrl || resolveOriginalVideoMedia({ kind: reel.kind, title: reel.title, category: reel.category, id: reel.id }).thumbnailUrl}
                            alt={reel.title}
                            referrerPolicy="no-referrer"
                            draggable={false}
                            onContextMenu={(e) => e.preventDefault()}
                            onError={(e) => {
                              const fb = resolveOriginalVideoMedia({ kind: reel.kind, title: reel.title, category: reel.category, id: reel.id }).thumbnailUrl;
                              if (e.currentTarget.src !== fb) {
                                e.currentTarget.src = fb;
                              }
                            }}
                            className="h-full w-full object-cover"
                          />
                        )}
                      </div>

                      {/* Invisible center tap area: pauses/resumes video WITHOUT showing any pause icon */}
                      {reel.mediaUrl && !isEmbeddedReel && !outroReelMap[reel.id] ? (
                        <button
                          type="button"
                          aria-label="Toggle reel playback"
                          onClick={() => {
                            const vid = document.getElementById(`reel-vid-${reel.id}`) as HTMLVideoElement | null;
                            if (!vid) return;
                            if (vid.paused) {
                              void vid.play().catch(() => {});
                              setPausedReelMap((prev) => ({ ...prev, [reel.id]: false }));
                            } else {
                              vid.pause();
                              setPausedReelMap((prev) => ({ ...prev, [reel.id]: true }));
                            }
                          }}
                          className="absolute inset-x-10 inset-y-20 z-[6] cursor-pointer bg-transparent focus:outline-none"
                        />
                      ) : null}

                      {/* Attached Futuristic PK Logo Animation Outro Watermark Video */}
                      {outroReelMap[reel.id] ? (
                        <div className="absolute inset-0 z-30 flex items-center justify-center bg-black">
                          <video
                            src={PK_OUTRO_WATERMARK_VIDEO}
                            autoPlay
                            playsInline
                            muted={reelMuted}
                            onEnded={() => {
                              setOutroReelMap((prev) => ({ ...prev, [reel.id]: false }));
                              const vid = document.getElementById(`reel-vid-${reel.id}`) as HTMLVideoElement | null;
                              if (vid) {
                                vid.currentTime = 0;
                                if (!pausedReelMap[reel.id]) {
                                  void vid.play().catch(() => {});
                                }
                              }
                            }}
                            onError={() => {
                              setOutroReelMap((prev) => ({ ...prev, [reel.id]: false }));
                            }}
                            className="h-full w-full object-contain bg-black"
                          />
                        </div>
                      ) : null}

                      <div className="pointer-events-none absolute inset-0 bg-gradient-to-t from-black/90 via-transparent to-black/30" />

                      {/* TikTok Text Overlay Sticker */}
                      {edits?.overlayText ? (
                        <div
                          className={`pointer-events-none absolute left-4 right-16 z-10 text-center ${
                            edits.overlayPosition === 'top'
                              ? 'top-12'
                              : edits.overlayPosition === 'bottom'
                                ? 'bottom-28'
                                : 'top-1/2 -translate-y-1/2'
                          }`}
                        >
                          <span
                            className="inline-block rounded-xl bg-black/65 px-3 py-1.5 font-display text-sm font-extrabold shadow-lg backdrop-blur-sm"
                            style={{ color: edits.overlayColor }}
                          >
                            {edits.overlayText}
                          </span>
                        </div>
                      ) : null}

                      {/* Top-Right Transparent PK All Watermark (preserved on watermarked Reels) */}
                      {!isPremium || isUploadedMedia(reel) ? (
                        isUploadedMedia(reel) ? (
                          <div
                            title="PK All Official Watermark"
                            className="pointer-events-none absolute right-3 top-3 z-20 drop-shadow-[0_2px_6px_rgba(0,0,0,0.85)]"
                          >
                            <img
                              src={PK_TRANSPARENT_WATERMARK_SVG}
                              alt="PK All Watermark"
                              className="h-6 w-6 object-contain"
                            />
                          </div>
                        ) : (
                          <button
                            type="button"
                            onClick={onOpenPremium}
                            title="PK All Watermark — Tap to remove with Premium"
                            className="absolute right-3 top-3 z-20 drop-shadow-[0_2px_6px_rgba(0,0,0,0.85)]"
                          >
                            <img
                              src={PK_TRANSPARENT_WATERMARK_SVG}
                              alt="PK All Watermark"
                              className="h-6 w-6 object-contain"
                            />
                          </button>
                        )
                      ) : null}

                      {/* Top-Left Sound Toggle (Auto-Play Reels) */}
                      <button
                        type="button"
                        onClick={() => setReelMuted((prev) => !prev)}
                        aria-label={reelMuted ? 'Unmute Reels' : 'Mute Reels'}
                        title={reelMuted ? 'Tap to unmute' : 'Sound on'}
                        className="absolute left-3 top-3 z-20 flex items-center gap-1 rounded-full border border-white/20 bg-black/65 px-2.5 py-1.5 text-[10px] font-bold text-white backdrop-blur-sm hover:border-[#00FF66]/60"
                      >
                        {reelMuted ? (
                          <SpeakerSlash size={13} weight="fill" className="text-neutral-300" />
                        ) : (
                          <SpeakerHigh size={13} weight="fill" className="text-[#00FF66]" />
                        )}
                        <span>{isReelPlaying ? 'PLAYING' : 'AUTO'}</span>
                      </button>

                      {/* Right Action Rail (Follow, Like, Comment, Repost, Save, Share) */}
                      <div className="absolute bottom-20 right-3 flex flex-col items-center gap-3">
                        <button
                          type="button"
                          onClick={() => handleInteract(reel.id, 'follow')}
                          className="flex flex-col items-center gap-0.5 text-white"
                        >
                          <span className="flex h-11 w-11 items-center justify-center rounded-full bg-black/65 border border-white/20">
                            {isFollowed ? (
                              <UserCheck size={20} weight="fill" className="text-[#00FF66]" />
                            ) : (
                              <UserPlus size={20} weight="duotone" />
                            )}
                          </span>
                          <span className="text-[10px] font-medium">
                            {isFollowed ? 'Following' : 'Follow'}
                          </span>
                        </button>

                        <button
                          type="button"
                          onClick={() => handleInteract(reel.id, 'like')}
                          className="flex flex-col items-center gap-0.5 text-white"
                        >
                          <span className="flex h-11 w-11 items-center justify-center rounded-full bg-black/65 border border-white/20">
                            <Heart
                              size={20}
                              weight={isLiked ? 'fill' : 'duotone'}
                              className={isLiked ? 'text-[#00FF66]' : ''}
                            />
                          </span>
                          <span className="font-mono-tabular text-[10px]">{reel.likes}</span>
                        </button>

                        <button
                          type="button"
                          onClick={() => handleInteract(reel.id, 'repost')}
                          className="flex flex-col items-center gap-0.5 text-white"
                        >
                          <span className="flex h-11 w-11 items-center justify-center rounded-full bg-black/65 border border-white/20">
                            <Repeat size={20} weight="duotone" />
                          </span>
                          <span className="font-mono-tabular text-[10px]">{reel.reposts}</span>
                        </button>

                        <button
                          type="button"
                          onClick={() => handleInteract(reel.id, 'save')}
                          className="flex flex-col items-center gap-0.5 text-white"
                        >
                          <span className="flex h-11 w-11 items-center justify-center rounded-full bg-black/65 border border-white/20">
                            <BookmarkSimple size={20} weight="duotone" />
                          </span>
                          <span className="font-mono-tabular text-[10px]">{reel.saves}</span>
                        </button>

                        <button
                          type="button"
                          onClick={() => onShareItem(reel)}
                          className="flex flex-col items-center gap-0.5 text-white"
                        >
                          <span className="flex h-11 w-11 items-center justify-center rounded-full bg-black/65 border border-white/20">
                            <ShareNetwork size={20} weight="duotone" className="text-[#00FF66]" />
                          </span>
                          <span className="text-[10px] font-medium">Share</span>
                        </button>
                      </div>

                      {/* Bottom Creator + Caption + Sound Track */}
                      <div className="absolute bottom-4 left-4 right-16 space-y-1.5">
                        <div className="flex items-center gap-2">
                          <img
                            src={reelProfile.avatar}
                            alt={reelProfile.name}
                            referrerPolicy="no-referrer"
                            onError={(e) => {
                              e.currentTarget.src = getTranslatorMonogramAvatar(reelProfile.name);
                            }}
                            className="h-8 w-8 rounded-full border border-[#00FF66]/60 object-cover"
                          />
                          <span className="text-sm font-bold text-white">{reelProfile.name}</span>
                          <span className="text-xs text-[#00FF66]">· {reel.category}</span>
                          {edits && edits.speed !== 1 ? (
                            <span className="font-mono-tabular text-[11px] text-amber-300">
                              · {edits.speed}x
                            </span>
                          ) : null}
                        </div>
                        <p className="text-sm font-semibold text-white flex items-center gap-1.5">
                          {reel.category === 'Life Tricks & Tips' ? (
                            <Sparkle size={14} weight="fill" className="shrink-0 text-[#00FF66]" />
                          ) : null}
                          <span>{reel.title}</span>
                        </p>
                        <p className="line-clamp-3 text-xs text-neutral-200">{reel.description}</p>
                        {edits?.soundTitle ? (
                          <div className="flex items-center gap-1.5 text-[11px] font-medium text-[#00FF66]">
                            <MusicNotes size={13} weight="fill" />
                            <span className="truncate">{edits.soundTitle}</span>
                          </div>
                        ) : null}

                        {/* Kwihutisha + Time + Download Bar on every Reel */}
                        <div className="flex flex-wrap items-center gap-1.5 pt-1">
                          <button
                            type="button"
                            onClick={() => {
                              const current = reelSpeedMap[reel.id] || edits?.speed || 1;
                              const nextIdx = (REEL_SPEEDS.indexOf(current as (typeof REEL_SPEEDS)[number]) + 1) % REEL_SPEEDS.length;
                              const nextSpeed = REEL_SPEEDS[nextIdx];
                              setReelSpeedMap((prev) => ({ ...prev, [reel.id]: nextSpeed }));
                              const el = document.getElementById(`reel-vid-${reel.id}`) as HTMLVideoElement | null;
                              if (el) el.playbackRate = nextSpeed;
                            }}
                            aria-label="Kwihutisha speed"
                            title="Kwihutisha video (speed)"
                            className="font-mono-tabular inline-flex items-center gap-1 rounded-lg border border-[#00FF66]/45 bg-black/75 px-2 py-1 text-[10px] font-bold text-[#00FF66]"
                          >
                            <FastForward size={11} weight="fill" />
                            <span>{reelSpeedMap[reel.id] || edits?.speed || 1}x</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              const el = document.getElementById(`reel-vid-${reel.id}`) as HTMLVideoElement | null;
                              const fallbackDur = parseDurationSec(reel.duration);
                              if (el && Number.isFinite(el.duration)) {
                                el.currentTime = Math.min(el.duration, el.currentTime + 10);
                              } else {
                                setReelTimeMap((prev) => {
                                  const existing = prev[reel.id] || { cur: 0, dur: fallbackDur };
                                  return {
                                    ...prev,
                                    [reel.id]: {
                                      cur: Math.min(existing.dur, existing.cur + 10),
                                      dur: existing.dur,
                                    },
                                  };
                                });
                              }
                            }}
                            aria-label="Kwihutisha +10s"
                            className="font-mono-tabular rounded-lg border border-white/20 bg-black/75 px-2 py-1 text-[10px] font-bold text-white hover:border-[#00FF66]/50"
                          >
                            +10s
                          </button>
                          <span className="font-mono-tabular rounded-lg bg-black/65 px-2 py-1 text-[10px] text-neutral-300">
                            {formatReelClock(reelTimeMap[reel.id]?.cur || 0)} /{' '}
                            {formatReelClock(reelTimeMap[reel.id]?.dur || parseDurationSec(reel.duration))}
                          </span>
                          <button
                            type="button"
                            onClick={() => {
                              void (async () => {
                                setReelNoticeMap((prev) => ({ ...prev, [reel.id]: 'Saving...' }));
                                try {
                                  const mode = await downloadWatermarkedMedia({
                                    title: reel.title,
                                    subtitle: `${reel.creatorName} · PK All`,
                                    thumbnailUrl: reel.thumbnailUrl,
                                    mediaUrl: reel.mediaUrl,
                                    downloadUrl: reel.downloadUrl,
                                    mustWatermark: true,
                                  });
                                  recordWatchSignal(user.id, reel, 'download');
                                  setReelNoticeMap((prev) => ({
                                    ...prev,
                                    [reel.id]:
                                      mode === 'embed_only'
                                        ? 'Stream only'
                                        : 'Saved PK',
                                  }));
                                } catch {
                                  setReelNoticeMap((prev) => ({ ...prev, [reel.id]: 'Retry' }));
                                }
                                window.setTimeout(() => {
                                  setReelNoticeMap((prev) => ({ ...prev, [reel.id]: '' }));
                                }, 2000);
                              })();
                            }}
                            aria-label={`Download ${reel.title} with PK watermark`}
                            className="inline-flex items-center gap-1 rounded-lg border border-white/20 bg-black/75 px-2 py-1 text-[10px] font-semibold text-white hover:border-[#00FF66]/50 hover:text-[#00FF66]"
                          >
                            <DownloadSimple size={11} weight="bold" />
                            <span>{reelNoticeMap[reel.id] || 'Save'}</span>
                          </button>
                        </div>
                      </div>

                      {/* Interactive Phoenix-style bottom rectangular autoplay & scrub bar */}
                      <div
                        role="slider"
                        aria-label="Drag or tap to seek video"
                        aria-valuemin={0}
                        aria-valuemax={100}
                        aria-valuenow={Math.round(
                          Math.min(
                            100,
                            ((reelTimeMap[reel.id]?.cur || 0) /
                              Math.max(1, reelTimeMap[reel.id]?.dur || parseDurationSec(reel.duration))) *
                              100
                          )
                        )}
                        tabIndex={0}
                        onPointerDown={(e) => {
                          const track = e.currentTarget;
                          track.setPointerCapture(e.pointerId);
                          const scrubTo = (clientX: number) => {
                            const rect = track.getBoundingClientRect();
                            const ratio = Math.max(0, Math.min(1, (clientX - rect.left) / Math.max(1, rect.width)));
                            const el = document.getElementById(`reel-vid-${reel.id}`) as HTMLVideoElement | null;
                            const dur =
                              el && Number.isFinite(el.duration) && el.duration > 0
                                ? el.duration
                                : reelTimeMap[reel.id]?.dur || parseDurationSec(reel.duration);
                            const target = ratio * dur;
                            if (el && Number.isFinite(el.duration) && el.duration > 0) {
                              el.currentTime = target;
                            }
                            setReelTimeMap((prev) => ({ ...prev, [reel.id]: { cur: target, dur } }));
                          };
                          scrubTo(e.clientX);
                          const onMove = (ev: PointerEvent) => scrubTo(ev.clientX);
                          const onUp = () => {
                            window.removeEventListener('pointermove', onMove);
                            window.removeEventListener('pointerup', onUp);
                          };
                          window.addEventListener('pointermove', onMove);
                          window.addEventListener('pointerup', onUp);
                        }}
                        className="group absolute inset-x-0 bottom-0 z-20 flex h-3.5 cursor-pointer touch-none items-end bg-transparent"
                      >
                        <div className="relative h-2 w-full bg-black/75 transition-all group-hover:h-2.5">
                          <div
                            className="h-full bg-[#00FF66] shadow-[0_0_8px_rgba(0,255,102,0.85)]"
                            style={{
                              width: `${Math.min(
                                100,
                                Math.max(
                                  isReelPlaying && !pausedReelMap[reel.id] ? 2 : 0,
                                  ((reelTimeMap[reel.id]?.cur || 0) /
                                    Math.max(
                                      1,
                                      reelTimeMap[reel.id]?.dur || parseDurationSec(reel.duration)
                                    )) *
                                    100
                                )
                              )}%`,
                            }}
                          />
                        </div>
                      </div>
                    </div>
                  </article>
                );
              })}
            </div>
          </div>
        ) : (
          /* Standard Mixed / Trailers / Agasobanuyekeinnow Watch + Comment Workspace */
          <div className="grid gap-6 lg:grid-cols-12">
            <div className="space-y-5 lg:col-span-8">
              {activeWatch ? (
                <>
                  {activeWatch.kind === 'agasobanuye' && !canWatchAgasobanuye(user) ? (
                    <div className="rounded-2xl border border-amber-400/35 bg-[#0B110D] p-8 text-center">
                      <Lock size={28} weight="duotone" className="mx-auto text-amber-300" />
                      <p className="mt-2 font-display text-sm font-bold text-white">
                        Rwanda (+250) or Burundi (+257) Required for Agasobanuyekeinnow
                      </p>
                    </div>
                  ) : (
                    <WatermarkPlayer
                      mediaId={activeWatch.id}
                      title={activeWatch.title}
                      subtitle={activeWatch.subtitle}
                      thumbnailUrl={activeWatch.thumbnailUrl}
                      mediaUrl={activeWatch.mediaUrl}
                      embedUrlOverride={activeWatch.embedUrl}
                      streamTypeOverride={activeWatch.streamType}
                      qualityBadge={activeWatch.qualityBadge || 'HD'}
                      isPremium={isPremium}
                      alwaysWatermark={isUploadedMedia(activeWatch)}
                      onRequestPremium={onOpenPremium}
                      onShare={() => onShareItem(activeWatch)}
                      onPlayTracked={() => recordWatchSignal(user.id, activeWatch, 'view')}
                      onDownloadTracked={() => recordWatchSignal(user.id, activeWatch, 'download')}
                    />
                  )}

                  {/* Engagement Bar */}
                  <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-white/10 bg-[#0B110D] p-4">
                    <div className="flex items-center gap-3">
                      <img
                        src={activeWatch.creatorAvatar}
                        alt={activeWatch.creatorName}
                        referrerPolicy="no-referrer"
                        className="h-10 w-10 rounded-full border border-[#00FF66]/40 object-cover"
                      />
                      <div>
                        <p className="text-sm font-bold text-white">{activeWatch.creatorName}</p>
                        <p className="text-xs text-neutral-400">
                          {activeWatch.category} · {activeWatch.year}
                        </p>
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center gap-2">
                      <button
                        type="button"
                        onClick={() => handleInteract(activeWatch.id, 'like')}
                        className="flex items-center gap-1.5 rounded-xl border border-white/10 bg-[#050806] px-3 py-2 text-xs font-medium text-white hover:border-[#00FF66]/40"
                      >
                        <Heart
                          size={16}
                          weight={activeWatch.likedBy.includes(user.id) ? 'fill' : 'duotone'}
                          className={
                            activeWatch.likedBy.includes(user.id)
                              ? 'text-[#00FF66]'
                              : ''
                          }
                        />
                        <span className="font-mono-tabular">{activeWatch.likes}</span>
                      </button>

                      <button
                        type="button"
                        onClick={() => handleInteract(activeWatch.id, 'repost')}
                        className="flex items-center gap-1.5 rounded-xl border border-white/10 bg-[#050806] px-3 py-2 text-xs font-medium text-white hover:border-[#00FF66]/40"
                      >
                        <Repeat size={16} weight="duotone" />
                        <span className="font-mono-tabular">{activeWatch.reposts}</span>
                      </button>

                      <button
                        type="button"
                        onClick={() => onToggleWatchlist(activeWatch.id)}
                        className={`flex items-center gap-1.5 rounded-xl border px-3 py-2 text-xs font-medium ${
                          watchlistSet.has(activeWatch.id)
                            ? 'border-[#00FF66] bg-[#00FF66]/15 text-[#00FF66]'
                            : 'border-white/10 bg-[#050806] text-white hover:border-[#00FF66]/40'
                        }`}
                      >
                        {watchlistSet.has(activeWatch.id) ? (
                          <Check size={16} weight="bold" />
                        ) : (
                          <BookmarkSimple size={16} weight="duotone" />
                        )}
                        <span>
                          {watchlistSet.has(activeWatch.id)
                            ? dict.btn_saved
                            : dict.btn_watch_later}
                        </span>
                      </button>

                      <button
                        type="button"
                        onClick={() => onSendToChat(activeWatch)}
                        className="flex items-center gap-1.5 rounded-xl border border-[#00FF66]/35 bg-[#00FF66]/10 px-3 py-2 text-xs font-semibold text-[#00FF66] hover:bg-[#00FF66]/20"
                      >
                        <PaperPlaneTilt size={15} weight="duotone" />
                        <span>{dict.btn_send_chat}</span>
                      </button>

                      <button
                        type="button"
                        onClick={() => onShareItem(activeWatch)}
                        className="flex items-center gap-1.5 rounded-xl bg-[#00FF66] px-3.5 py-2 text-xs font-bold text-[#050806]"
                      >
                        <ShareNetwork size={16} weight="bold" />
                        Share
                      </button>
                    </div>
                  </div>

                  {/* Comments Section: [profile pic] [username] / [Write your thoughts... | Post] */}
                  <div className="rounded-2xl border border-white/10 bg-[#0B110D] p-4 space-y-4">
                    <div className="flex items-center gap-2 text-sm font-semibold text-white">
                      <ChatCircleDots size={16} weight="duotone" className="text-[#00FF66]" />
                      <span>Comments ({activeWatch.comments.length})</span>
                    </div>

                    <form
                      onSubmit={(e) => handlePostComment(e, activeWatch.id)}
                      className="space-y-2.5 rounded-xl border border-white/10 bg-[#050806] p-3"
                    >
                      <div className="flex items-center gap-2.5">
                        <img
                          src={user.avatarUrl}
                          alt={user.username}
                          referrerPolicy="no-referrer"
                          className="h-7 w-7 rounded-full border border-[#00FF66]/40 object-cover"
                        />
                        <span className="text-xs font-semibold text-white">{user.username}</span>
                      </div>
                      <div className="flex items-center gap-2">
                        <input
                          type="text"
                          value={commentDraft}
                          onChange={(e) => setCommentDraft(e.target.value)}
                          placeholder="Write your thoughts..."
                          className="min-w-0 flex-1 rounded-xl border border-white/10 bg-[#0B110D] px-3 py-2 text-xs text-white placeholder:text-neutral-500 outline-none focus:border-[#00FF66]"
                        />
                        <button
                          type="submit"
                          disabled={postingComment || !commentDraft.trim()}
                          className="flex items-center gap-1 rounded-xl bg-[#00FF66] px-3.5 py-2 text-xs font-bold text-[#050806] disabled:opacity-50"
                        >
                          <PaperPlaneTilt size={14} weight="fill" />
                          Post
                        </button>
                      </div>
                    </form>

                    <div className="space-y-3">
                      {activeWatch.comments.map((cmt) => (
                        <div
                          key={cmt.id}
                          className="flex items-start gap-3 border-b border-white/5 pb-3 last:border-b-0 last:pb-0"
                        >
                          <img
                            src={cmt.avatarUrl}
                            alt={cmt.username}
                            referrerPolicy="no-referrer"
                            className="h-8 w-8 rounded-full object-cover"
                          />
                          <div>
                            <p className="text-xs font-semibold text-[#00FF66]">{cmt.username}</p>
                            <p className="mt-0.5 text-xs text-neutral-200">{cmt.text}</p>
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>
                </>
              ) : null}
            </div>

            {/* Right Queue Column */}
            <aside className="space-y-3 lg:col-span-4">
              <h2 className="font-display text-sm font-bold uppercase tracking-wider text-neutral-400">
                Up Next ({videoFeed.length})
              </h2>
              <div className="space-y-2.5 max-h-[75vh] overflow-y-auto pr-1">
                {videoFeed.map((item) => {
                  const locked = item.kind === 'agasobanuye' && !canWatchAgasobanuye(user);
                  const showWm = !isPremium || isUploadedMedia(item);
                  return (
                    <div
                      key={item.id}
                      className={`flex w-full items-center gap-2 rounded-xl border p-2 transition-colors ${
                        activeWatch?.id === item.id
                          ? 'border-[#00FF66]/50 bg-[#00FF66]/10'
                          : 'border-white/10 bg-[#0B110D] hover:border-white/25'
                      }`}
                    >
                      <button
                        type="button"
                        onClick={() => {
                          setSelectedVideo(item);
                          recordWatchSignal(user.id, item, 'view');
                        }}
                        className="flex min-w-0 flex-1 items-center gap-3 text-left"
                      >
                        <div className="relative h-16 w-24 shrink-0 overflow-hidden rounded-lg">
                          <img
                            src={item.thumbnailUrl}
                            alt={item.title}
                            referrerPolicy="no-referrer"
                            className={`h-full w-full object-cover ${locked ? 'blur-md' : ''}`}
                          />
                          {showWm ? (
                            <img
                              src={PK_TRANSPARENT_WATERMARK_SVG}
                              alt=""
                              className="pointer-events-none absolute right-1 top-1 h-4 w-4 object-contain drop-shadow-[0_1px_3px_rgba(0,0,0,0.85)]"
                            />
                          ) : null}
                        </div>
                        <div className="min-w-0 flex-1">
                          <p className="truncate text-xs font-semibold text-white">{item.title}</p>
                          <p className="mt-0.5 text-[11px] text-neutral-400">
                            {item.category} · {item.duration}
                          </p>
                        </div>
                      </button>
                      <button
                        type="button"
                        onClick={() => onShareItem(item)}
                        aria-label={`Share ${item.title}`}
                        title={`Share ${item.title}`}
                        className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-white/10 bg-[#050806] text-neutral-300 hover:border-[#00FF66]/45 hover:text-[#00FF66]"
                      >
                        <ShareNetwork size={14} weight="duotone" />
                      </button>
                    </div>
                  );
                })}
              </div>
            </aside>
          </div>
        )}
      </main>
    </div>
  );
}
