import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  Crown,
  DownloadSimple,
  FastForward,
  FilmReel,
  ListPlus,
  MicrophoneStage,
  MusicNotes,
  Pause,
  Play,
  Playlist,
  Plus,
  Repeat,
  RepeatOnce,
  Rewind,
  ShareNetwork,
  Shuffle,
  SkipBack,
  SkipForward,
  SpeakerHigh,
  SpeakerSlash,
  Trash,
  X,
} from '@phosphor-icons/react';
import type { MediaItem, PageId, UserProfile } from '../types/pkall.ts';
import { LyricsPanel } from '../components/LyricsPanel.tsx';
import { PlaylistSaveModal } from '../components/PlaylistSaveModal.tsx';
import { WatermarkPlayer } from '../components/WatermarkPlayer.tsx';
import { PK_TRANSPARENT_WATERMARK_SVG, PkBrandLogo } from '../components/PkAiLogo.tsx';
import {
  type MusicPlaylist,
  PLAYBACK_SPEEDS,
  formatClock,
  loadPlaylists,
  parseDurationToSec,
  savePlaylists,
} from '../utils/musicPlaylists.ts';
import { formatLocalPrice } from '../utils/billing.ts';
import { isUploadedMedia, recordWatchSignal } from '../utils/watchBot.ts';
import { downloadWatermarkedMedia } from '../utils/watermark.ts';

interface MusicPageProps {
  user: UserProfile;
  media: MediaItem[];
  onOpenPremium: () => void;
  onShareItem: (item: MediaItem) => void;
  onNavigate: (page: PageId) => void;
}

const MUSIC_CATEGORIES = ['All', 'Worldwide', 'Hip Hop', 'Worship', 'Drill', 'Afrobeats'] as const;
type RepeatMode = 'off' | 'all' | 'one';

export function MusicPage({ user, media, onOpenPremium, onShareItem, onNavigate }: MusicPageProps) {
  const [category, setCategory] = useState<(typeof MUSIC_CATEGORIES)[number]>('All');
  const [selectedVideo, setSelectedVideo] = useState<MediaItem | null>(null);

  // Audio playback state (supports real audio URLs & synced studio clock)
  const [activeAudioTrackId, setActiveAudioTrackId] = useState<string | null>(null);
  const [isAudioPlaying, setIsAudioPlaying] = useState(false);
  const [elapsedSec, setElapsedSec] = useState(0);
  const [audioDurationSec, setAudioDurationSec] = useState(200);
  const [playbackSpeed, setPlaybackSpeed] = useState<number>(1);
  const [repeatMode, setRepeatMode] = useState<RepeatMode>('all');
  const [shuffleOn, setShuffleOn] = useState(false);
  const [muted, setMuted] = useState(false);
  const [volume, setVolume] = useState(0.85);

  // Synced video lyrics state
  const [showVideoLyrics, setShowVideoLyrics] = useState(false);
  const [videoTime, setVideoTime] = useState({ elapsed: 0, total: 180, playing: false });
  const [videoSeekReq, setVideoSeekReq] = useState<{ timeSec: number; id: number } | null>(null);

  // Synced audio lyrics drawer
  const [showAudioLyrics, setShowAudioLyrics] = useState(true);

  // Playlists state
  const [playlists, setPlaylists] = useState<MusicPlaylist[]>(() => loadPlaylists(user.id));
  const [activePlaylistId, setActivePlaylistId] = useState<string | null>(null);
  const [playlistModalTrack, setPlaylistModalTrack] = useState<MediaItem | null>(null);
  const [newPlaylistName, setNewPlaylistName] = useState('');
  const [creatingInlinePlaylist, setCreatingInlinePlaylist] = useState(false);
  const [toastMsg, setToastMsg] = useState('');

  const htmlAudioRef = useRef<HTMLAudioElement | null>(null);
  const audioCtxRef = useRef<AudioContext | null>(null);
  const oscRef = useRef<OscillatorNode | null>(null);
  const gainRef = useRef<GainNode | null>(null);
  const toastTimerRef = useRef<number | null>(null);

  const isPremium = Boolean(user.premiumExpiresAt && user.premiumExpiresAt > Date.now());

  const showToast = useCallback((msg: string) => {
    setToastMsg(msg);
    if (toastTimerRef.current) window.clearTimeout(toastTimerRef.current);
    toastTimerRef.current = window.setTimeout(() => setToastMsg(''), 2600);
  }, []);

  useEffect(() => {
    setPlaylists(loadPlaylists(user.id));
  }, [user.id]);

  const persistPlaylists = (next: MusicPlaylist[]) => {
    setPlaylists(next);
    savePlaylists(user.id, next);
  };

  const allSongs = useMemo(
    () => media.filter((m) => m.kind === 'music_audio' || m.kind === 'music_video'),
    [media]
  );

  const activePlaylist = useMemo(
    () => playlists.find((p) => p.id === activePlaylistId) || null,
    [playlists, activePlaylistId]
  );

  const filteredSongs = useMemo(() => {
    if (activePlaylist) {
      const idSet = new Set(activePlaylist.trackIds);
      return allSongs.filter((s) => idSet.has(s.id));
    }
    return allSongs.filter(
      (m) => category === 'All' || m.category.toLowerCase() === category.toLowerCase()
    );
  }, [allSongs, category, activePlaylist]);

  const audioList = filteredSongs.filter((m) => m.kind === 'music_audio');
  const videoList = filteredSongs.filter((m) => m.kind === 'music_video');
  const playableQueue = useMemo(
    () => (audioList.length > 0 ? audioList : filteredSongs.length > 0 ? filteredSongs : allSongs),
    [audioList, filteredSongs, allSongs]
  );

  const activeVideo = selectedVideo || videoList[0] || filteredSongs[0] || null;
  const activeAudioTrack =
    allSongs.find((t) => t.id === activeAudioTrackId) || null;

  const hasDirectAudio = Boolean(activeAudioTrack?.mediaUrl);

  const stopEngines = useCallback(() => {
    if (oscRef.current) {
      try {
        oscRef.current.stop();
        oscRef.current.disconnect();
      } catch {
        // ignore
      }
      oscRef.current = null;
    }
    if (gainRef.current) {
      try {
        gainRef.current.disconnect();
      } catch {
        // ignore
      }
      gainRef.current = null;
    }
    if (htmlAudioRef.current) {
      htmlAudioRef.current.pause();
    }
  }, []);

  const startSynthTone = useCallback(() => {
    try {
      const AudioCtx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      const ctx = audioCtxRef.current || new AudioCtx();
      audioCtxRef.current = ctx;
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(220, ctx.currentTime);
      gain.gain.setValueAtTime(muted ? 0 : Math.min(0.025, volume * 0.025), ctx.currentTime);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start();
      oscRef.current = osc;
      gainRef.current = gain;
    } catch {
      // Blocked before user gesture
    }
  }, [muted, volume]);

  const startTrack = useCallback(
    (track: MediaItem, startAtSec = 0) => {
      stopEngines();
      const fallbackDur = parseDurationToSec(track.duration);
      setActiveAudioTrackId(track.id);
      setAudioDurationSec(fallbackDur);
      setElapsedSec(startAtSec);
      setIsAudioPlaying(true);
      recordWatchSignal(user.id, track, 'view');

      if (track.mediaUrl) {
        const audio = htmlAudioRef.current || new Audio();
        htmlAudioRef.current = audio;
        audio.src = track.mediaUrl;
        audio.playbackRate = playbackSpeed;
        audio.volume = muted ? 0 : volume;
        audio.currentTime = startAtSec;
        audio.onloadedmetadata = () => {
          if (Number.isFinite(audio.duration) && audio.duration > 0) {
            setAudioDurationSec(audio.duration);
          }
          audio.playbackRate = playbackSpeed;
        };
        audio.ontimeupdate = () => {
          setElapsedSec(audio.currentTime);
        };
        void audio.play().catch(() => {});
      } else {
        startSynthTone();
      }
    },
    [muted, playbackSpeed, startSynthTone, stopEngines, user.id, volume]
  );

  const togglePlayPause = useCallback(
    (track?: MediaItem) => {
      const target = track || activeAudioTrack;
      if (!target) return;

      if (activeAudioTrackId === target.id) {
        if (isAudioPlaying) {
          stopEngines();
          setIsAudioPlaying(false);
        } else {
          setIsAudioPlaying(true);
          if (target.mediaUrl && htmlAudioRef.current) {
            htmlAudioRef.current.playbackRate = playbackSpeed;
            htmlAudioRef.current.volume = muted ? 0 : volume;
            void htmlAudioRef.current.play().catch(() => {});
          } else {
            startSynthTone();
          }
        }
        return;
      }

      startTrack(target, 0);
    },
    [
      activeAudioTrack,
      activeAudioTrackId,
      isAudioPlaying,
      muted,
      playbackSpeed,
      startSynthTone,
      startTrack,
      stopEngines,
      volume,
    ]
  );

  const playNextTrack = useCallback(
    (autoTriggered = false) => {
      if (playableQueue.length === 0) return;
      if (autoTriggered && repeatMode === 'one' && activeAudioTrack) {
        startTrack(activeAudioTrack, 0);
        return;
      }
      const currentIdx = playableQueue.findIndex((t) => t.id === activeAudioTrackId);
      if (shuffleOn && playableQueue.length > 1) {
        let nextIdx = currentIdx;
        while (nextIdx === currentIdx) {
          nextIdx = Math.floor(Math.random() * playableQueue.length);
        }
        startTrack(playableQueue[nextIdx], 0);
        return;
      }
      if (currentIdx === playableQueue.length - 1 && autoTriggered && repeatMode === 'off') {
        stopEngines();
        setIsAudioPlaying(false);
        setElapsedSec(0);
        return;
      }
      const nextIdx = currentIdx < 0 ? 0 : (currentIdx + 1) % playableQueue.length;
      startTrack(playableQueue[nextIdx], 0);
    },
    [activeAudioTrack, activeAudioTrackId, playableQueue, repeatMode, shuffleOn, startTrack, stopEngines]
  );

  const playPrevTrack = useCallback(() => {
    if (playableQueue.length === 0) return;
    if (elapsedSec > 4 && activeAudioTrack) {
      startTrack(activeAudioTrack, 0);
      return;
    }
    const currentIdx = playableQueue.findIndex((t) => t.id === activeAudioTrackId);
    const prevIdx =
      currentIdx <= 0 ? playableQueue.length - 1 : currentIdx - 1;
    startTrack(playableQueue[prevIdx], 0);
  }, [activeAudioTrack, activeAudioTrackId, elapsedSec, playableQueue, startTrack]);

  // Wire ended handler for real <audio>
  useEffect(() => {
    if (!htmlAudioRef.current) return;
    htmlAudioRef.current.onended = () => playNextTrack(true);
  }, [playNextTrack]);

  // Sync speed & volume onto live audio/synth engines
  useEffect(() => {
    if (htmlAudioRef.current) {
      htmlAudioRef.current.playbackRate = playbackSpeed;
      htmlAudioRef.current.volume = muted ? 0 : volume;
    }
    if (gainRef.current && audioCtxRef.current) {
      gainRef.current.gain.setValueAtTime(
        muted ? 0 : Math.min(0.025, volume * 0.025),
        audioCtxRef.current.currentTime
      );
    }
  }, [playbackSpeed, muted, volume]);

  // Accurate clock tick for tracks without direct audio URL (respects playback speed & auto-advances)
  useEffect(() => {
    if (!isAudioPlaying || !activeAudioTrack || hasDirectAudio) return;
    const stepMs = 250;
    const timer = window.setInterval(() => {
      setElapsedSec((prev) => {
        const next = prev + (stepMs / 1000) * playbackSpeed;
        if (next >= audioDurationSec) {
          window.setTimeout(() => playNextTrack(true), 0);
          return 0;
        }
        return next;
      });
    }, stepMs);
    return () => window.clearInterval(timer);
  }, [isAudioPlaying, activeAudioTrack, hasDirectAudio, playbackSpeed, audioDurationSec, playNextTrack]);

  useEffect(() => {
    return () => {
      stopEngines();
      if (toastTimerRef.current) window.clearTimeout(toastTimerRef.current);
    };
  }, [stopEngines]);

  const seekTo = useCallback(
    (targetSec: number) => {
      const clamped = Math.max(0, Math.min(audioDurationSec, targetSec));
      if (htmlAudioRef.current && hasDirectAudio) {
        htmlAudioRef.current.currentTime = clamped;
      }
      setElapsedSec(clamped);
    },
    [audioDurationSec, hasDirectAudio]
  );

  const seekBy = (deltaSec: number) => seekTo(elapsedSec + deltaSec);

  const cyclePlaybackSpeed = () => {
    setPlaybackSpeed((prev) => {
      const idx = PLAYBACK_SPEEDS.indexOf(prev as (typeof PLAYBACK_SPEEDS)[number]);
      return PLAYBACK_SPEEDS[(idx + 1) % PLAYBACK_SPEEDS.length];
    });
  };

  const cycleRepeatMode = () => {
    setRepeatMode((prev) => (prev === 'off' ? 'all' : prev === 'all' ? 'one' : 'off'));
  };

  // Playlist actions
  const handleCreatePlaylist = (name: string, initialTrackId?: string) => {
    const now = Date.now();
    const created: MusicPlaylist = {
      id: `pl-${now}-${Math.random().toString(36).slice(2, 6)}`,
      name: name.trim(),
      trackIds: initialTrackId ? [initialTrackId] : [],
      createdAt: now,
      updatedAt: now,
    };
    persistPlaylists([created, ...playlists]);
    showToast(`Saved playlist "${created.name}"`);
  };

  const handleToggleTrackInPlaylist = (playlistId: string, trackId: string) => {
    const next = playlists.map((pl) => {
      if (pl.id !== playlistId) return pl;
      const exists = pl.trackIds.includes(trackId);
      const trackIds = exists
        ? pl.trackIds.filter((id) => id !== trackId)
        : [...pl.trackIds, trackId];
      showToast(exists ? `Removed from "${pl.name}"` : `Added to "${pl.name}"`);
      return { ...pl, trackIds, updatedAt: Date.now() };
    });
    persistPlaylists(next);
  };

  const handleDeletePlaylist = (playlistId: string) => {
    const target = playlists.find((p) => p.id === playlistId);
    const next = playlists.filter((p) => p.id !== playlistId);
    persistPlaylists(next);
    if (activePlaylistId === playlistId) setActivePlaylistId(null);
    if (target) showToast(`Deleted "${target.name}"`);
  };

  const handlePlayPlaylist = (pl: MusicPlaylist) => {
    setActivePlaylistId(pl.id);
    const tracks = allSongs.filter((s) => pl.trackIds.includes(s.id));
    if (tracks.length > 0) {
      const firstAudio = tracks.find((t) => t.kind === 'music_audio') || tracks[0];
      startTrack(firstAudio, 0);
      showToast(`Playing "${pl.name}" (${tracks.length} tracks)`);
    }
  };

  const handleSaveCurrentQueueAsPlaylist = () => {
    const name = newPlaylistName.trim() || `${category === 'All' ? 'PK All Mix' : `${category} Mix`}`;
    const ids = playableQueue.map((t) => t.id);
    const now = Date.now();
    const created: MusicPlaylist = {
      id: `pl-${now}-${Math.random().toString(36).slice(2, 6)}`,
      name,
      trackIds: ids,
      createdAt: now,
      updatedAt: now,
    };
    persistPlaylists([created, ...playlists]);
    setNewPlaylistName('');
    setCreatingInlinePlaylist(false);
    showToast(`Saved ${ids.length} songs to "${name}"`);
  };

  const handleVideoTimeSync = useCallback((elapsed: number, total: number, playing: boolean) => {
    setVideoTime({ elapsed, total, playing });
  }, []);

  const handleDownloadTrack = async (track: MediaItem) => {
    recordWatchSignal(user.id, track, 'download');
    const mustWatermark = !isPremium || isUploadedMedia(track);
    showToast(mustWatermark ? 'Embedding PK watermark...' : 'Preparing download...');
    try {
      const mode = await downloadWatermarkedMedia({
        title: track.title,
        subtitle: track.artistName || track.subtitle || track.category,
        thumbnailUrl: track.thumbnailUrl,
        mediaUrl: track.mediaUrl,
        downloadUrl: track.downloadUrl,
        mustWatermark,
        square: true,
      });
      if (mode === 'embed_only') {
        showToast('Attach a direct MP4/MP3, Cloudinary, Drive, or Dropbox link to download full media.');
      } else if (mode === 'video' || mode === 'cloudinary') {
        showToast(`Downloading full media "${track.title}"`);
      } else {
        showToast(
          mode === 'clean'
            ? `Downloaded "${track.title}"`
            : `Downloaded "${track.title}" with PK watermark`,
        );
      }
    } catch {
      showToast('Download failed — try again');
    }
  };

  const progressPct = audioDurationSec > 0 ? Math.min(100, (elapsedSec / audioDurationSec) * 100) : 0;
  const savedInAnyPlaylist = (trackId: string) =>
    playlists.some((pl) => pl.trackIds.includes(trackId));

  return (
    <div className="min-h-screen bg-[#050806] pb-44">
      <header className="sticky top-0 z-30 border-b border-[#00FF66]/20 bg-[#050806]/92 backdrop-blur-md">
        <div className="mx-auto flex max-w-6xl items-center justify-between gap-3 px-4 py-2.5 sm:px-6">
          <div className="flex min-w-0 items-center gap-2.5">
            <button
              type="button"
              onClick={() => onNavigate('home')}
              aria-label="Back to Home"
              className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-white/15 bg-[#0B110D] text-neutral-300 hover:border-[#00FF66]/45 hover:text-[#00FF66]"
            >
              <ArrowLeft size={16} weight="bold" />
            </button>
            <PkBrandLogo
              className="animate-ring-beat h-9 w-9 rounded-xl border-2 border-[#00FF66] shadow-lg shadow-[#00FF66]/20"
              svgClassName="h-7 w-7"
            />
            <div className="min-w-0">
              <h1 className="font-display truncate text-base font-bold text-white sm:text-lg">
                <span className="text-[#00FF66]">P</span>K Al<span className="text-[#00FF66]">l</span> · Music Studio
              </h1>
              <p className="truncate text-[11px] text-neutral-400">
                Synced Lyrics, Speed Controls, Playlists &amp; 1080P Videos
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={onOpenPremium}
            className="flex shrink-0 items-center gap-1.5 rounded-xl bg-[#00FF66] px-3 py-1.5 text-xs font-bold text-[#050806] hover:bg-[#00E676]"
          >
            <Crown size={14} weight="duotone" />
            <span>{isPremium ? 'Watermark Removed' : 'Remove Watermark'}</span>
          </button>
        </div>

        <div className="no-scrollbar mx-auto flex max-w-6xl items-center gap-1.5 overflow-x-auto px-4 pb-2.5 sm:px-6">
          {MUSIC_CATEGORIES.map((cat) => (
            <button
              key={cat}
              type="button"
              onClick={() => {
                setActivePlaylistId(null);
                setCategory(cat);
              }}
              className={`whitespace-nowrap shrink-0 rounded-xl px-3 py-1.5 text-xs font-semibold transition-colors ${
                !activePlaylistId && category === cat
                  ? 'bg-[#00FF66] text-[#050806]'
                  : 'border border-white/10 bg-[#0B110D] text-neutral-300 hover:border-[#00FF66]/40'
              }`}
            >
              {cat}
            </button>
          ))}
        </div>
      </header>

      {/* Subtle Toast Confirmation */}
      {toastMsg ? (
        <div className="fixed right-4 top-20 z-50 rounded-xl border border-[#00FF66]/45 bg-[#0B110D]/95 px-3.5 py-2 text-xs font-semibold text-[#00FF66] shadow-xl backdrop-blur-md">
          {toastMsg}
        </div>
      ) : null}

      <main className="mx-auto max-w-6xl space-y-7 px-4 pt-5 sm:px-6">
        {/* 1080P Music Video Stage + Synced Video Lyrics */}
        {activeVideo ? (
          <section className="space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="flex items-center gap-2 font-display text-sm font-bold text-white sm:text-base">
                <FilmReel size={17} weight="duotone" className="text-[#00FF66]" />
                <span>1080P Music Videos</span>
              </h2>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setShowVideoLyrics((v) => !v)}
                  className={`inline-flex items-center gap-1.5 rounded-xl border px-3 py-1 text-xs font-semibold transition-colors ${
                    showVideoLyrics
                      ? 'border-[#00FF66] bg-[#00FF66] text-[#050806]'
                      : 'border-[#00FF66]/35 bg-[#00FF66]/10 text-[#00FF66] hover:bg-[#00FF66]/20'
                  }`}
                >
                  <MicrophoneStage size={13} weight="duotone" />
                  <span>{showVideoLyrics ? 'Hide Lyrics' : 'Fetch / Watch Lyrics'}</span>
                </button>
                <span className="text-[11px] text-neutral-400">
                  {videoList.length} videos
                </span>
              </div>
            </div>

            <div className="grid gap-4 lg:grid-cols-12">
              <div className="space-y-3 lg:col-span-8">
                <WatermarkPlayer
                  mediaId={activeVideo.id}
                  title={activeVideo.title}
                  subtitle={`${activeVideo.artistName || activeVideo.creatorName} · ${activeVideo.category}`}
                  thumbnailUrl={activeVideo.thumbnailUrl}
                  mediaUrl={activeVideo.mediaUrl}
                  embedUrlOverride={activeVideo.embedUrl}
                  streamTypeOverride={activeVideo.streamType}
                  qualityBadge="1080P"
                  durationSec={parseDurationToSec(activeVideo.duration)}
                  isPremium={isPremium}
                  alwaysWatermark={isUploadedMedia(activeVideo)}
                  seekRequest={videoSeekReq}
                  onTimeSync={handleVideoTimeSync}
                  onRequestPremium={onOpenPremium}
                  onShare={() => onShareItem(activeVideo)}
                  onSaveToPlaylist={() => setPlaylistModalTrack(activeVideo)}
                  onPlayTracked={() => recordWatchSignal(user.id, activeVideo, 'view')}
                  onDownloadTracked={() => recordWatchSignal(user.id, activeVideo, 'download')}
                />

                {showVideoLyrics ? (
                  <LyricsPanel
                    userId={user.id}
                    track={activeVideo}
                    elapsedSec={videoTime.elapsed}
                    durationSec={videoTime.total}
                    isPlaying={videoTime.playing}
                    onSeekTo={(sec) => setVideoSeekReq({ timeSec: sec, id: Date.now() })}
                    onClose={() => setShowVideoLyrics(false)}
                  />
                ) : null}
              </div>

              <div className="space-y-2 lg:col-span-4">
                {(videoList.length > 0 ? videoList : filteredSongs).map((vid) => {
                  const showWm = !isPremium || isUploadedMedia(vid);
                  const inPlaylist = savedInAnyPlaylist(vid.id);
                  return (
                    <div
                      key={vid.id}
                      className={`flex w-full items-center gap-2 rounded-xl border p-2 transition-colors ${
                        activeVideo.id === vid.id
                          ? 'border-[#00FF66]/50 bg-[#00FF66]/10'
                          : 'border-white/10 bg-[#0B110D] hover:border-white/25'
                      }`}
                    >
                      <button
                        type="button"
                        onClick={() => {
                          setSelectedVideo(vid);
                          recordWatchSignal(user.id, vid, 'view');
                        }}
                        className="flex min-w-0 flex-1 items-center gap-2.5 text-left"
                      >
                        <div className="relative h-12 w-18 shrink-0 overflow-hidden rounded-lg">
                          <img
                            src={vid.thumbnailUrl}
                            alt={vid.title}
                            referrerPolicy="no-referrer"
                            className="h-full w-full object-cover"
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
                          <p className="truncate text-xs font-semibold text-white">{vid.title}</p>
                          <p className="truncate text-[11px] text-neutral-400">
                            {vid.artistName} · {vid.duration}
                          </p>
                        </div>
                      </button>
                      <button
                        type="button"
                        onClick={() => setPlaylistModalTrack(vid)}
                        aria-label={`Save ${vid.title} to playlist`}
                        title="Save to playlist"
                        className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border bg-[#050806] ${
                          inPlaylist
                            ? 'border-[#00FF66]/55 text-[#00FF66]'
                            : 'border-white/10 text-neutral-300 hover:border-[#00FF66]/45 hover:text-[#00FF66]'
                        }`}
                      >
                        <ListPlus size={14} weight="duotone" />
                      </button>
                      <button
                        type="button"
                        onClick={() => onShareItem(vid)}
                        aria-label={`Share ${vid.title}`}
                        title={`Share ${vid.title}`}
                        className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-white/10 bg-[#050806] text-neutral-300 hover:border-[#00FF66]/45 hover:text-[#00FF66]"
                      >
                        <ShareNetwork size={14} weight="duotone" />
                      </button>
                    </div>
                  );
                })}
              </div>
            </div>
          </section>
        ) : null}

        {/* Full Now Playing Studio Deck + Synced Lyrics Stage */}
        {activeAudioTrack ? (
          <section className="space-y-3">
            <div className="overflow-hidden rounded-3xl border border-[#00FF66]/35 bg-gradient-to-br from-[#0B1710] via-[#0B110D] to-[#050806] p-4 shadow-2xl sm:p-5">
              <div className="flex flex-col gap-4 sm:flex-row sm:items-center">
                <div className="relative h-20 w-20 shrink-0 overflow-hidden rounded-2xl border border-[#00FF66]/35 sm:h-24 sm:w-24">
                  <img
                    src={activeAudioTrack.thumbnailUrl}
                    alt={activeAudioTrack.title}
                    referrerPolicy="no-referrer"
                    className="h-full w-full object-cover"
                  />
                  {!isPremium || isUploadedMedia(activeAudioTrack) ? (
                    <img
                      src={PK_TRANSPARENT_WATERMARK_SVG}
                      alt="PK All Watermark"
                      className="pointer-events-none absolute right-1 top-1 h-5 w-5 object-contain drop-shadow-[0_1px_3px_rgba(0,0,0,0.85)]"
                    />
                  ) : null}
                </div>

                <div className="min-w-0 flex-1 space-y-2">
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div className="min-w-0">
                      <p className="text-[10px] font-bold uppercase tracking-widest text-[#00FF66]">
                        {isAudioPlaying ? 'Now Playing' : 'Paused'} · {activeAudioTrack.category}
                      </p>
                      <h2 className="font-display truncate text-base font-extrabold text-white sm:text-xl">
                        {activeAudioTrack.title}
                      </h2>
                      <p className="truncate text-xs text-neutral-400">
                        {activeAudioTrack.artistName || activeAudioTrack.creatorName}
                        {activeAudioTrack.albumName ? ` · ${activeAudioTrack.albumName}` : ''}
                      </p>
                    </div>

                    <div className="flex flex-wrap items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => setShowAudioLyrics((v) => !v)}
                        className={`inline-flex items-center gap-1.5 rounded-xl border px-3 py-1.5 text-xs font-bold transition-colors ${
                          showAudioLyrics
                            ? 'border-[#00FF66] bg-[#00FF66] text-[#050806]'
                            : 'border-[#00FF66]/40 bg-[#00FF66]/10 text-[#00FF66] hover:bg-[#00FF66]/20'
                        }`}
                      >
                        <MicrophoneStage size={14} weight="duotone" />
                        <span>{showAudioLyrics ? 'Hide Lyrics' : 'Lyrics'}</span>
                      </button>

                      <button
                        type="button"
                        onClick={() => setPlaylistModalTrack(activeAudioTrack)}
                        className={`inline-flex items-center gap-1.5 rounded-xl border px-3 py-1.5 text-xs font-semibold ${
                          savedInAnyPlaylist(activeAudioTrack.id)
                            ? 'border-[#00FF66]/60 bg-[#00FF66]/15 text-[#00FF66]'
                            : 'border-white/15 bg-[#050806] text-neutral-200 hover:border-[#00FF66]/45 hover:text-[#00FF66]'
                        }`}
                      >
                        <ListPlus size={14} weight="duotone" />
                        <span>Playlist</span>
                      </button>

                      <button
                        type="button"
                        onClick={() => onShareItem(activeAudioTrack)}
                        aria-label={`Share ${activeAudioTrack.title}`}
                        className="inline-flex items-center gap-1.5 rounded-xl border border-white/15 bg-[#050806] px-3 py-1.5 text-xs font-semibold text-neutral-200 hover:border-[#00FF66]/45 hover:text-[#00FF66]"
                      >
                        <ShareNetwork size={14} weight="duotone" />
                        <span>Share</span>
                      </button>
                    </div>
                  </div>

                  {/* Interactive Progress Bar */}
                  <div className="space-y-1">
                    <div
                      role="slider"
                      aria-label="Audio track progress"
                      aria-valuemin={0}
                      aria-valuemax={Math.round(audioDurationSec)}
                      aria-valuenow={Math.round(elapsedSec)}
                      tabIndex={0}
                      onClick={(e) => {
                        const rect = e.currentTarget.getBoundingClientRect();
                        const ratio = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width));
                        seekTo(ratio * audioDurationSec);
                      }}
                      className="h-2 w-full cursor-pointer overflow-hidden rounded-full bg-white/12"
                    >
                      <div
                        className="h-full rounded-full bg-gradient-to-r from-[#00FF66] to-[#FF7A00] transition-all duration-200"
                        style={{ width: `${progressPct}%` }}
                      />
                    </div>
                    <div className="flex items-center justify-between font-mono-tabular text-[10px] text-neutral-400">
                      <span className="text-[#00FF66]">{formatClock(elapsedSec)}</span>
                      <span>{formatClock(audioDurationSec)}</span>
                    </div>
                  </div>

                  {/* Complete Transport Controls */}
                  <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => setShuffleOn((s) => !s)}
                        aria-label="Toggle shuffle"
                        title="Shuffle"
                        className={`flex h-9 w-9 items-center justify-center rounded-xl border transition-colors ${
                          shuffleOn
                            ? 'border-[#00FF66] bg-[#00FF66]/15 text-[#00FF66]'
                            : 'border-white/15 bg-[#050806] text-neutral-300 hover:text-white'
                        }`}
                      >
                        <Shuffle size={15} weight="duotone" />
                      </button>

                      <button
                        type="button"
                        onClick={playPrevTrack}
                        aria-label="Previous track"
                        title="Previous track"
                        className="flex h-9 w-9 items-center justify-center rounded-xl border border-white/15 bg-[#050806] text-neutral-200 hover:border-[#00FF66]/45 hover:text-[#00FF66]"
                      >
                        <SkipBack size={16} weight="fill" />
                      </button>

                      <button
                        type="button"
                        onClick={() => seekBy(-10)}
                        aria-label="Rewind 10 seconds"
                        title="Back 10s (<<)"
                        className="flex h-9 items-center gap-1 rounded-xl border border-white/15 bg-[#050806] px-2.5 text-[11px] font-bold text-neutral-200 hover:border-[#00FF66]/45 hover:text-[#00FF66]"
                      >
                        <Rewind size={15} weight="duotone" />
                        <span className="font-mono-tabular">10</span>
                      </button>

                      <button
                        type="button"
                        onClick={() => togglePlayPause()}
                        aria-label={isAudioPlaying ? 'Pause' : 'Play'}
                        className="flex h-10 w-10 items-center justify-center rounded-2xl bg-[#00FF66] text-[#050806] shadow-lg shadow-[#00FF66]/20 hover:bg-[#00E676]"
                      >
                        {isAudioPlaying ? (
                          <Pause size={18} weight="fill" />
                        ) : (
                          <Play size={18} weight="fill" />
                        )}
                      </button>

                      <button
                        type="button"
                        onClick={() => seekBy(10)}
                        aria-label="Forward 10 seconds"
                        title="Forward 10s (>>)"
                        className="flex h-9 items-center gap-1 rounded-xl border border-white/15 bg-[#050806] px-2.5 text-[11px] font-bold text-neutral-200 hover:border-[#00FF66]/45 hover:text-[#00FF66]"
                      >
                        <span className="font-mono-tabular">10</span>
                        <FastForward size={15} weight="duotone" />
                      </button>

                      <button
                        type="button"
                        onClick={() => playNextTrack(false)}
                        aria-label="Next track"
                        title="Next track"
                        className="flex h-9 w-9 items-center justify-center rounded-xl border border-white/15 bg-[#050806] text-neutral-200 hover:border-[#00FF66]/45 hover:text-[#00FF66]"
                      >
                        <SkipForward size={16} weight="fill" />
                      </button>

                      <button
                        type="button"
                        onClick={cycleRepeatMode}
                        aria-label={`Repeat mode ${repeatMode}`}
                        title={`Repeat: ${repeatMode}`}
                        className={`flex h-9 w-9 items-center justify-center rounded-xl border transition-colors ${
                          repeatMode !== 'off'
                            ? 'border-[#00FF66] bg-[#00FF66]/15 text-[#00FF66]'
                            : 'border-white/15 bg-[#050806] text-neutral-300 hover:text-white'
                        }`}
                      >
                        {repeatMode === 'one' ? (
                          <RepeatOnce size={16} weight="duotone" />
                        ) : (
                          <Repeat size={16} weight="duotone" />
                        )}
                      </button>
                    </div>

                    <div className="flex items-center gap-2">
                      {/* Speed Selector */}
                      <button
                        type="button"
                        onClick={cyclePlaybackSpeed}
                        aria-label={`Playback speed ${playbackSpeed}x`}
                        title="Change playback speed"
                        className="font-mono-tabular flex h-9 items-center justify-center rounded-xl border border-[#00FF66]/40 bg-[#00FF66]/10 px-2.5 text-xs font-extrabold text-[#00FF66] hover:bg-[#00FF66]/20"
                      >
                        {playbackSpeed}x
                      </button>

                      {/* Volume / Mute */}
                      <button
                        type="button"
                        onClick={() => setMuted((m) => !m)}
                        aria-label={muted ? 'Unmute' : 'Mute'}
                        className="flex h-9 w-9 items-center justify-center rounded-xl border border-white/15 bg-[#050806] text-neutral-200 hover:border-[#00FF66]/45 hover:text-[#00FF66]"
                      >
                        {muted || volume === 0 ? (
                          <SpeakerSlash size={15} weight="duotone" />
                        ) : (
                          <SpeakerHigh size={15} weight="duotone" />
                        )}
                      </button>
                      <input
                        type="range"
                        min={0}
                        max={1}
                        step={0.05}
                        value={muted ? 0 : volume}
                        onChange={(e) => {
                          const v = Number.parseFloat(e.target.value);
                          setVolume(v);
                          if (v > 0 && muted) setMuted(false);
                        }}
                        aria-label="Volume"
                        className="hidden h-1 w-20 cursor-pointer accent-[#00FF66] sm:block"
                      />
                    </div>
                  </div>
                </div>
              </div>
            </div>

            {/* Synced Audio Lyrics Stage */}
            {showAudioLyrics ? (
              <LyricsPanel
                userId={user.id}
                track={activeAudioTrack}
                elapsedSec={elapsedSec}
                durationSec={audioDurationSec}
                isPlaying={isAudioPlaying}
                onSeekTo={seekTo}
                onClose={() => setShowAudioLyrics(false)}
              />
            ) : null}
          </section>
        ) : null}

        {/* My Playlists Section */}
        <section className="space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="flex items-center gap-2 font-display text-sm font-bold text-white sm:text-base">
              <Playlist size={18} weight="duotone" className="text-[#00FF66]" />
              <span>My Playlists ({playlists.length})</span>
            </h2>
            <div className="flex items-center gap-2">
              {activePlaylist ? (
                <button
                  type="button"
                  onClick={() => setActivePlaylistId(null)}
                  className="inline-flex items-center gap-1 rounded-xl border border-white/15 bg-[#0B110D] px-3 py-1 text-xs font-semibold text-neutral-200 hover:border-[#00FF66]/45"
                >
                  <X size={12} weight="bold" />
                  <span>Show All Songs</span>
                </button>
              ) : null}
              <button
                type="button"
                onClick={() => setCreatingInlinePlaylist((v) => !v)}
                className="inline-flex items-center gap-1.5 rounded-xl border border-[#00FF66]/40 bg-[#00FF66]/10 px-3 py-1.5 text-xs font-bold text-[#00FF66] hover:bg-[#00FF66]/20"
              >
                <Plus size={13} weight="bold" />
                <span>Save Current as Playlist</span>
              </button>
            </div>
          </div>

          {creatingInlinePlaylist ? (
            <form
              onSubmit={(e) => {
                e.preventDefault();
                handleSaveCurrentQueueAsPlaylist();
              }}
              className="flex flex-wrap items-center gap-2 rounded-2xl border border-[#00FF66]/30 bg-[#0B110D] p-3"
            >
              <input
                type="text"
                value={newPlaylistName}
                onChange={(e) => setNewPlaylistName(e.target.value)}
                maxLength={48}
                placeholder={`Playlist name (defaults to ${category === 'All' ? 'PK All Mix' : `${category} Mix`})`}
                className="min-w-[180px] flex-1 rounded-xl border border-white/15 bg-[#050806] px-3 py-2 text-xs text-white outline-none focus:border-[#00FF66]"
              />
              <button
                type="submit"
                className="rounded-xl bg-[#00FF66] px-4 py-2 text-xs font-bold text-[#050806] hover:bg-[#00E676]"
              >
                Save {playableQueue.length} Songs
              </button>
              <button
                type="button"
                onClick={() => setCreatingInlinePlaylist(false)}
                className="rounded-xl border border-white/15 px-3 py-2 text-xs font-semibold text-neutral-300"
              >
                Cancel
              </button>
            </form>
          ) : null}

          {playlists.length === 0 ? (
            <div className="flex items-center gap-3 rounded-2xl border border-dashed border-white/15 bg-[#0B110D]/60 p-4 text-xs text-neutral-400">
              <MusicNotes size={20} weight="duotone" className="shrink-0 text-[#00FF66]" />
              <span>
                Tap the <strong className="text-white">Playlist (+)</strong> button on any song or video to build custom playlists saved to your device.
              </span>
            </div>
          ) : (
            <div className="no-scrollbar flex items-stretch gap-3 overflow-x-auto pb-1">
              {playlists.map((pl) => {
                const isSelected = activePlaylistId === pl.id;
                const firstTrack = allSongs.find((s) => pl.trackIds.includes(s.id));
                return (
                  <div
                    key={pl.id}
                    className={`flex w-56 shrink-0 items-center gap-2.5 rounded-2xl border p-2.5 transition-colors ${
                      isSelected
                        ? 'border-[#00FF66] bg-[#00FF66]/12'
                        : 'border-white/10 bg-[#0B110D] hover:border-[#00FF66]/45'
                    }`}
                  >
                    <button
                      type="button"
                      onClick={() => handlePlayPlaylist(pl)}
                      className="flex min-w-0 flex-1 items-center gap-2.5 text-left"
                    >
                      <div className="relative h-11 w-11 shrink-0 overflow-hidden rounded-xl bg-[#050806]">
                        {firstTrack ? (
                          <img
                            src={firstTrack.thumbnailUrl}
                            alt={pl.name}
                            referrerPolicy="no-referrer"
                            className="h-full w-full object-cover"
                          />
                        ) : (
                          <div className="flex h-full w-full items-center justify-center text-[#00FF66]">
                            <Playlist size={18} weight="duotone" />
                          </div>
                        )}
                      </div>
                      <div className="min-w-0">
                        <p className="truncate text-xs font-bold text-white">{pl.name}</p>
                        <p className="font-mono-tabular text-[10px] text-[#00FF66]">
                          {pl.trackIds.length} {pl.trackIds.length === 1 ? 'track' : 'tracks'}
                        </p>
                      </div>
                    </button>
                    <button
                      type="button"
                      onClick={() => handleDeletePlaylist(pl.id)}
                      aria-label={`Delete playlist ${pl.name}`}
                      className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg border border-white/10 text-neutral-400 hover:border-red-400/45 hover:text-red-300"
                    >
                      <Trash size={12} weight="duotone" />
                    </button>
                  </div>
                );
              })}
            </div>
          )}
        </section>

        {/* Audio Songs Section */}
        <section className="space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="font-display text-sm font-bold text-white sm:text-base">
              {activePlaylist ? `Playlist: ${activePlaylist.name}` : 'Audio Songs'}
            </h2>
            <span className="text-[11px] text-neutral-400">
              {formatLocalPrice(0.35, user, 500)}/mo to remove cover watermark
            </span>
          </div>

          <div className="grid gap-3 sm:grid-cols-2">
            {(audioList.length > 0 ? audioList : filteredSongs).map((track) => {
              const isCurrent = activeAudioTrackId === track.id;
              const isPlaying = isCurrent && isAudioPlaying;
              const inPlaylist = savedInAnyPlaylist(track.id);
              return (
                <div
                  key={track.id}
                  className={`flex items-center justify-between gap-2.5 rounded-2xl border p-2.5 transition-colors ${
                    isCurrent
                      ? 'border-[#00FF66]/55 bg-[#00FF66]/10'
                      : 'border-white/10 bg-[#0B110D]'
                  }`}
                >
                  <div className="flex min-w-0 items-center gap-3">
                    <div className="relative h-12 w-12 shrink-0 overflow-hidden rounded-xl">
                      <img
                        src={track.thumbnailUrl}
                        alt={track.artistName || track.title}
                        referrerPolicy="no-referrer"
                        className="h-full w-full object-cover"
                      />
                      {!isPremium || isUploadedMedia(track) ? (
                        <img
                          src={PK_TRANSPARENT_WATERMARK_SVG}
                          alt="PK All Watermark"
                          className="pointer-events-none absolute right-0.5 top-0.5 h-3.5 w-3.5 object-contain drop-shadow-[0_1px_3px_rgba(0,0,0,0.85)]"
                        />
                      ) : null}
                    </div>

                    <div className="min-w-0">
                      <p className="truncate text-xs font-bold text-white sm:text-sm">{track.title}</p>
                      <p className="truncate text-[11px] text-neutral-400">
                        {track.artistName || track.creatorName} · {track.category}
                      </p>
                      <p className="font-mono-tabular mt-0.5 text-[10px] text-[#00FF66]">
                        {isCurrent ? formatClock(elapsedSec) : '00:00'} / {track.duration || '03:20'}
                      </p>
                    </div>
                  </div>

                  <div className="flex shrink-0 items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => togglePlayPause(track)}
                      aria-label={isPlaying ? `Pause ${track.title}` : `Play ${track.title}`}
                      className="flex h-8 w-8 items-center justify-center rounded-xl bg-[#00FF66] text-[#050806] hover:bg-[#00E676]"
                    >
                      {isPlaying ? (
                        <Pause size={14} weight="fill" />
                      ) : (
                        <Play size={14} weight="fill" />
                      )}
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        if (activeAudioTrackId !== track.id) {
                          startTrack(track, 0);
                        }
                        setShowAudioLyrics(true);
                      }}
                      aria-label={`Lyrics for ${track.title}`}
                      title="Fetch / watch lyrics"
                      className={`flex h-8 w-8 items-center justify-center rounded-xl border bg-[#050806] ${
                        isCurrent && showAudioLyrics
                          ? 'border-[#00FF66]/60 text-[#00FF66]'
                          : 'border-white/15 text-neutral-200 hover:border-[#00FF66]/45 hover:text-[#00FF66]'
                      }`}
                    >
                      <MicrophoneStage size={14} weight="duotone" />
                    </button>
                    <button
                      type="button"
                      onClick={() => setPlaylistModalTrack(track)}
                      aria-label={`Save ${track.title} to playlist`}
                      title="Save to playlist"
                      className={`flex h-8 w-8 items-center justify-center rounded-xl border bg-[#050806] ${
                        inPlaylist
                          ? 'border-[#00FF66]/60 text-[#00FF66]'
                          : 'border-white/15 text-neutral-200 hover:border-[#00FF66]/45 hover:text-[#00FF66]'
                      }`}
                    >
                      <ListPlus size={14} weight="duotone" />
                    </button>
                    <button
                      type="button"
                      onClick={() => onShareItem(track)}
                      aria-label={`Share ${track.title}`}
                      title={`Share ${track.title}`}
                      className="flex h-8 w-8 items-center justify-center rounded-xl border border-white/15 bg-[#050806] text-neutral-200 hover:border-[#00FF66]/45 hover:text-[#00FF66]"
                    >
                      <ShareNetwork size={14} weight="duotone" />
                    </button>
                    <button
                      type="button"
                      onClick={() => void handleDownloadTrack(track)}
                      aria-label={`Download ${track.title}`}
                      title={
                        !isPremium || isUploadedMedia(track)
                          ? 'Download with official PK All watermark'
                          : 'Download clean track cover'
                      }
                      className="flex h-8 w-8 items-center justify-center rounded-xl border border-[#00FF66]/35 bg-[#00FF66]/10 text-[#00FF66] hover:bg-[#00FF66]/20"
                    >
                      <DownloadSimple size={14} weight="bold" />
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        </section>
      </main>

      {/* Active Audio Mini-Bar with <<, Play/Pause, >>, Speed, Lyrics, Playlist & Share */}
      {activeAudioTrack ? (
        <div className="fixed bottom-16 left-0 right-0 z-30 border-t border-[#00FF66]/30 bg-[#0B110D]/95 backdrop-blur-md">
          <div className="h-0.5 w-full bg-white/10">
            <div
              className="h-full bg-[#00FF66] transition-all duration-200"
              style={{ width: `${progressPct}%` }}
            />
          </div>
          <div className="mx-auto flex max-w-5xl items-center justify-between gap-2 px-3 py-2 sm:px-4">
            <div className="flex min-w-0 items-center gap-2.5">
              <div className="relative h-9 w-9 shrink-0 overflow-hidden rounded-lg">
                <img
                  src={activeAudioTrack.thumbnailUrl}
                  alt={activeAudioTrack.title}
                  referrerPolicy="no-referrer"
                  className="h-full w-full object-cover"
                />
                {!isPremium || isUploadedMedia(activeAudioTrack) ? (
                  <img
                    src={PK_TRANSPARENT_WATERMARK_SVG}
                    alt=""
                    className="pointer-events-none absolute right-0.5 top-0.5 h-3 w-3 object-contain"
                  />
                ) : null}
              </div>
              <div className="min-w-0">
                <p className="truncate text-xs font-bold text-white">{activeAudioTrack.title}</p>
                <p className="font-mono-tabular truncate text-[10px] text-[#00FF66]">
                  {formatClock(elapsedSec)} / {formatClock(audioDurationSec)} · {activeAudioTrack.artistName}
                </p>
              </div>
            </div>

            <div className="flex shrink-0 items-center gap-1 sm:gap-1.5">
              <button
                type="button"
                onClick={playPrevTrack}
                aria-label="Previous track"
                className="hidden h-7 w-7 items-center justify-center rounded-lg border border-white/15 bg-[#050806] text-neutral-200 hover:border-[#00FF66]/45 hover:text-[#00FF66] sm:flex"
              >
                <SkipBack size={13} weight="fill" />
              </button>
              <button
                type="button"
                onClick={() => seekBy(-10)}
                aria-label="Rewind 10 seconds"
                className="flex h-7 w-7 items-center justify-center rounded-lg border border-white/15 bg-[#050806] text-neutral-200 hover:border-[#00FF66]/45 hover:text-[#00FF66]"
              >
                <Rewind size={13} weight="duotone" />
              </button>
              <button
                type="button"
                onClick={() => togglePlayPause()}
                aria-label={isAudioPlaying ? 'Pause' : 'Play'}
                className="flex h-8 w-8 items-center justify-center rounded-lg bg-[#00FF66] text-[#050806]"
              >
                {isAudioPlaying ? (
                  <Pause size={14} weight="fill" />
                ) : (
                  <Play size={14} weight="fill" />
                )}
              </button>
              <button
                type="button"
                onClick={() => seekBy(10)}
                aria-label="Forward 10 seconds"
                className="flex h-7 w-7 items-center justify-center rounded-lg border border-white/15 bg-[#050806] text-neutral-200 hover:border-[#00FF66]/45 hover:text-[#00FF66]"
              >
                <FastForward size={13} weight="duotone" />
              </button>
              <button
                type="button"
                onClick={() => playNextTrack(false)}
                aria-label="Next track"
                className="hidden h-7 w-7 items-center justify-center rounded-lg border border-white/15 bg-[#050806] text-neutral-200 hover:border-[#00FF66]/45 hover:text-[#00FF66] sm:flex"
              >
                <SkipForward size={13} weight="fill" />
              </button>
              <button
                type="button"
                onClick={cyclePlaybackSpeed}
                aria-label={`Speed ${playbackSpeed}x`}
                className="font-mono-tabular hidden h-7 items-center justify-center rounded-lg border border-[#00FF66]/35 bg-[#00FF66]/10 px-1.5 text-[10px] font-bold text-[#00FF66] md:flex"
              >
                {playbackSpeed}x
              </button>
              <button
                type="button"
                onClick={() => setShowAudioLyrics((v) => !v)}
                aria-label="Toggle lyrics"
                className={`flex h-7 w-7 items-center justify-center rounded-lg border bg-[#050806] ${
                  showAudioLyrics
                    ? 'border-[#00FF66]/55 text-[#00FF66]'
                    : 'border-white/15 text-neutral-200 hover:border-[#00FF66]/45 hover:text-[#00FF66]'
                }`}
              >
                <MicrophoneStage size={13} weight="duotone" />
              </button>
              <button
                type="button"
                onClick={() => setPlaylistModalTrack(activeAudioTrack)}
                aria-label={`Save ${activeAudioTrack.title} to playlist`}
                className="flex h-7 w-7 items-center justify-center rounded-lg border border-white/15 bg-[#050806] text-neutral-200 hover:border-[#00FF66]/45 hover:text-[#00FF66]"
              >
                <ListPlus size={13} weight="duotone" />
              </button>
              <button
                type="button"
                onClick={() => onShareItem(activeAudioTrack)}
                aria-label={`Share ${activeAudioTrack.title}`}
                className="flex h-7 w-7 items-center justify-center rounded-lg border border-white/15 bg-[#050806] text-neutral-200 hover:border-[#00FF66]/45 hover:text-[#00FF66]"
              >
                <ShareNetwork size={13} weight="duotone" />
              </button>
            </div>
          </div>
        </div>
      ) : null}

      <PlaylistSaveModal
        open={Boolean(playlistModalTrack)}
        track={playlistModalTrack}
        playlists={playlists}
        onClose={() => setPlaylistModalTrack(null)}
        onCreatePlaylist={handleCreatePlaylist}
        onToggleTrack={handleToggleTrackInPlaylist}
        onDeletePlaylist={handleDeletePlaylist}
      />
    </div>
  );
}
