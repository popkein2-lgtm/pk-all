import { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowsClockwise,
  Check,
  MagnifyingGlass,
  MicrophoneStage,
  PencilSimple,
  Trash,
  X,
} from '@phosphor-icons/react';
import { apiFetch } from '../lib/api.ts';
import type { MediaItem } from '../types/pkall.ts';
import {
  type LyricsResult,
  cleanTrackTitleForSearch,
  formatClock,
  getActiveLyricIndex,
  loadCustomLyrics,
  parseLyrics,
  saveCustomLyrics,
} from '../utils/musicPlaylists.ts';

interface LyricsPanelProps {
  userId: string;
  track: MediaItem;
  elapsedSec: number;
  durationSec: number;
  isPlaying: boolean;
  onSeekTo: (timeSec: number) => void;
  onClose?: () => void;
}

export function LyricsPanel({
  userId,
  track,
  elapsedSec,
  durationSec,
  isPlaying,
  onSeekTo,
  onClose,
}: LyricsPanelProps) {
  const [loading, setLoading] = useState(false);
  const [result, setResult] = useState<LyricsResult | null>(null);
  const [errorMsg, setErrorMsg] = useState('');
  const [searchOpen, setSearchOpen] = useState(false);
  const [searchTitle, setSearchTitle] = useState(() => cleanTrackTitleForSearch(track.title));
  const [searchArtist, setSearchArtist] = useState(track.artistName || '');
  const [editorOpen, setEditorOpen] = useState(false);
  const [customDraft, setCustomDraft] = useState('');
  const activeLineRef = useRef<HTMLButtonElement | null>(null);

  const fetchLyrics = async (titleQuery: string, artistQuery: string) => {
    const cleaned = cleanTrackTitleForSearch(titleQuery);
    if (!cleaned) return;
    setLoading(true);
    setErrorMsg('');
    try {
      const params = new URLSearchParams({
        title: cleaned,
        artist: artistQuery.trim(),
        album: track.albumName || '',
        duration: String(Math.round(durationSec)),
      });
      const res = await apiFetch<LyricsResult>(`/api/music/lyrics?${params.toString()}`);
      if (res.found) {
        setResult(res);
      } else {
        setResult({ found: false, source: 'none', syncedLyrics: '', plainLyrics: '' });
      }
    } catch {
      setErrorMsg('Unable to reach lyrics service right now.');
    } finally {
      setLoading(false);
    }
  };

  // Load saved custom lyrics or auto-fetch matching lyrics when track changes
  useEffect(() => {
    setSearchTitle(cleanTrackTitleForSearch(track.title));
    setSearchArtist(track.artistName || '');
    setEditorOpen(false);
    setSearchOpen(false);
    setErrorMsg('');

    const savedCustom = loadCustomLyrics(userId, track.id);
    if (savedCustom) {
      const looksSynced = /\[\d{1,2}:\d{2}/.test(savedCustom);
      setResult({
        found: true,
        source: 'custom',
        trackName: track.title,
        artistName: track.artistName || track.creatorName,
        syncedLyrics: looksSynced ? savedCustom : '',
        plainLyrics: looksSynced ? '' : savedCustom,
      });
      setCustomDraft(savedCustom);
      return;
    }

    if (track.lyrics?.trim()) {
      const storedLyrics = track.lyrics.trim();
      const looksSynced = /\[\d{1,2}:\d{2}/.test(storedLyrics);
      setResult({
        found: true,
        source: 'custom',
        trackName: track.title,
        artistName: track.artistName || track.creatorName,
        syncedLyrics: looksSynced ? storedLyrics : '',
        plainLyrics: looksSynced ? '' : storedLyrics,
      });
      setCustomDraft(storedLyrics);
      return;
    }

    setCustomDraft('');
    void fetchLyrics(track.title, track.artistName || '');
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [userId, track.id, track.lyrics]);

  const parsed = useMemo(
    () => parseLyrics(result?.syncedLyrics, result?.plainLyrics),
    [result?.syncedLyrics, result?.plainLyrics]
  );

  const activeIdx = useMemo(
    () => getActiveLyricIndex(parsed, elapsedSec, durationSec),
    [parsed, elapsedSec, durationSec]
  );

  // Smoothly auto-scroll active synced line into center of viewport
  useEffect(() => {
    if (activeIdx < 0 || !activeLineRef.current) return;
    activeLineRef.current.scrollIntoView({
      behavior: 'smooth',
      block: 'center',
    });
  }, [activeIdx]);

  const handleSaveCustom = () => {
    const trimmed = customDraft.trim();
    saveCustomLyrics(userId, track.id, trimmed);
    if (!trimmed) {
      setEditorOpen(false);
      void fetchLyrics(track.title, track.artistName || '');
      return;
    }
    const looksSynced = /\[\d{1,2}:\d{2}/.test(trimmed);
    setResult({
      found: true,
      source: 'custom',
      trackName: track.title,
      artistName: track.artistName || track.creatorName,
      syncedLyrics: looksSynced ? trimmed : '',
      plainLyrics: looksSynced ? '' : trimmed,
    });
    setEditorOpen(false);
  };

  const handleClearCustom = () => {
    saveCustomLyrics(userId, track.id, '');
    setCustomDraft('');
    setEditorOpen(false);
    void fetchLyrics(track.title, track.artistName || '');
  };

  return (
    <div className="flex flex-col overflow-hidden rounded-2xl border border-[#00FF66]/30 bg-[#070D09]">
      {/* Lyrics Header */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-white/10 bg-[#0B110D] px-4 py-2.5">
        <div className="flex min-w-0 items-center gap-2">
          <MicrophoneStage size={16} weight="duotone" className="shrink-0 text-[#00FF66]" />
          <div className="min-w-0">
            <p className="truncate font-display text-xs font-bold text-white sm:text-sm">
              Lyrics · {track.title}
            </p>
            <p className="truncate text-[10px] text-neutral-400">
              {parsed.mode === 'synced'
                ? `Synced timestamps · Tap any line to seek (${formatClock(elapsedSec)})`
                : parsed.mode === 'plain'
                  ? `Lyrics matched to playback (${result?.source === 'custom' ? 'Custom' : 'LRCLIB'})`
                  : 'Fetch matching lyrics or paste custom LRC lines'}
            </p>
          </div>
        </div>

        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={() => setSearchOpen((v) => !v)}
            title="Search different song lyrics"
            className={`flex h-7 items-center gap-1 rounded-lg border px-2 text-[11px] font-semibold transition-colors ${
              searchOpen
                ? 'border-[#00FF66]/60 bg-[#00FF66]/15 text-[#00FF66]'
                : 'border-white/15 bg-[#050806] text-neutral-300 hover:border-[#00FF66]/45 hover:text-[#00FF66]'
            }`}
          >
            <MagnifyingGlass size={12} weight="bold" />
            <span className="hidden sm:inline">Search</span>
          </button>

          <button
            type="button"
            onClick={() => {
              setCustomDraft(
                result?.source === 'custom'
                  ? result.syncedLyrics || result.plainLyrics || ''
                  : result?.syncedLyrics || result?.plainLyrics || ''
              );
              setEditorOpen((v) => !v);
            }}
            title="Add or edit custom synced lyrics"
            className={`flex h-7 items-center gap-1 rounded-lg border px-2 text-[11px] font-semibold transition-colors ${
              editorOpen
                ? 'border-[#00FF66]/60 bg-[#00FF66]/15 text-[#00FF66]'
                : 'border-white/15 bg-[#050806] text-neutral-300 hover:border-[#00FF66]/45 hover:text-[#00FF66]'
            }`}
          >
            <PencilSimple size={12} weight="duotone" />
            <span className="hidden sm:inline">Paste</span>
          </button>

          <button
            type="button"
            onClick={() => void fetchLyrics(searchTitle || track.title, searchArtist || track.artistName || '')}
            disabled={loading}
            aria-label="Fetch lyrics"
            title="Fetch lyrics"
            className="flex h-7 items-center gap-1 rounded-lg border border-[#00FF66]/35 bg-[#00FF66]/10 px-2 text-[11px] font-semibold text-[#00FF66] hover:bg-[#00FF66]/20 disabled:opacity-50"
          >
            <ArrowsClockwise size={12} weight="bold" className={loading ? 'animate-spin' : ''} />
            <span>{loading ? 'Fetching…' : 'Fetch'}</span>
          </button>

          {onClose ? (
            <button
              type="button"
              onClick={onClose}
              aria-label="Close lyrics"
              className="flex h-7 w-7 items-center justify-center rounded-lg border border-white/15 text-neutral-300 hover:text-white"
            >
              <X size={13} weight="bold" />
            </button>
          ) : null}
        </div>
      </div>

      {/* Search Override Bar */}
      {searchOpen ? (
        <form
          onSubmit={(e) => {
            e.preventDefault();
            void fetchLyrics(searchTitle, searchArtist);
          }}
          className="flex flex-wrap items-center gap-2 border-b border-white/10 bg-[#050806] px-4 py-2.5"
        >
          <input
            type="text"
            value={searchTitle}
            onChange={(e) => setSearchTitle(e.target.value)}
            placeholder="Song title (e.g., Calm Down)"
            className="min-w-[140px] flex-1 rounded-lg border border-white/15 bg-[#0B110D] px-2.5 py-1.5 text-xs text-white outline-none focus:border-[#00FF66]"
          />
          <input
            type="text"
            value={searchArtist}
            onChange={(e) => setSearchArtist(e.target.value)}
            placeholder="Artist (e.g., Rema)"
            className="min-w-[120px] flex-1 rounded-lg border border-white/15 bg-[#0B110D] px-2.5 py-1.5 text-xs text-white outline-none focus:border-[#00FF66]"
          />
          <button
            type="submit"
            disabled={loading}
            className="rounded-lg bg-[#00FF66] px-3 py-1.5 text-xs font-bold text-[#050806] hover:bg-[#00E676] disabled:opacity-50"
          >
            Match Lyrics
          </button>
        </form>
      ) : null}

      {/* Custom Synced / Plain Lyrics Editor */}
      {editorOpen ? (
        <div className="space-y-2 border-b border-white/10 bg-[#050806] px-4 py-3">
          <p className="text-[11px] text-neutral-400">
            Paste plain lyrics or timestamped LRC lines like{' '}
            <span className="font-mono-tabular text-[#00FF66]">[00:12.50] Your lyric line</span>
          </p>
          <textarea
            rows={5}
            value={customDraft}
            onChange={(e) => setCustomDraft(e.target.value)}
            placeholder={'[00:05.00] First line\n[00:10.50] Second line'}
            className="w-full rounded-xl border border-white/15 bg-[#0B110D] p-2.5 font-mono-tabular text-xs text-white outline-none focus:border-[#00FF66]"
          />
          <div className="flex flex-wrap items-center justify-end gap-2">
            {result?.source === 'custom' ? (
              <button
                type="button"
                onClick={handleClearCustom}
                className="inline-flex items-center gap-1 rounded-lg border border-red-400/35 px-2.5 py-1 text-[11px] font-semibold text-red-300 hover:bg-red-500/10"
              >
                <Trash size={12} weight="duotone" />
                Remove Custom
              </button>
            ) : null}
            <button
              type="button"
              onClick={() => setEditorOpen(false)}
              className="rounded-lg border border-white/15 px-2.5 py-1 text-[11px] font-semibold text-neutral-300"
            >
              Cancel
            </button>
            <button
              type="button"
              onClick={handleSaveCustom}
              className="inline-flex items-center gap-1 rounded-lg bg-[#00FF66] px-3 py-1 text-[11px] font-bold text-[#050806] hover:bg-[#00E676]"
            >
              <Check size={12} weight="bold" />
              Save Lyrics
            </button>
          </div>
        </div>
      ) : null}

      {/* Lyrics Viewport */}
      <div className="relative max-h-72 min-h-[160px] overflow-y-auto px-5 py-6 sm:max-h-80">
        {loading ? (
          <div className="flex flex-col items-center justify-center gap-2 py-10 text-center">
            <div className="animate-orange-orbit h-8 w-8 rounded-full border-2 border-[#FF7A00]/25 border-t-[#FF7A00]" />
            <p className="text-xs text-neutral-300">Fetching synced lyrics for {track.title}…</p>
          </div>
        ) : errorMsg ? (
          <div className="py-8 text-center">
            <p className="text-xs text-amber-300">{errorMsg}</p>
            <button
              type="button"
              onClick={() => void fetchLyrics(searchTitle || track.title, searchArtist || track.artistName || '')}
              className="mt-3 rounded-lg bg-[#00FF66] px-3 py-1.5 text-xs font-bold text-[#050806]"
            >
              Try Again
            </button>
          </div>
        ) : parsed.mode === 'empty' ? (
          <div className="mx-auto max-w-sm space-y-2.5 py-8 text-center">
            <MicrophoneStage size={26} weight="duotone" className="mx-auto text-neutral-500" />
            <p className="font-display text-xs font-bold text-white sm:text-sm">
              No lyrics found for this track yet
            </p>
            <p className="text-[11px] leading-relaxed text-neutral-400">
              Try searching with the official song title &amp; artist, or paste your own timestamped LRC lyrics to match playback.
            </p>
            <div className="flex items-center justify-center gap-2 pt-1">
              <button
                type="button"
                onClick={() => setSearchOpen(true)}
                className="rounded-lg border border-[#00FF66]/45 bg-[#00FF66]/10 px-3 py-1.5 text-xs font-bold text-[#00FF66]"
              >
                Search Lyrics
              </button>
              <button
                type="button"
                onClick={() => setEditorOpen(true)}
                className="rounded-lg border border-white/15 bg-[#0B110D] px-3 py-1.5 text-xs font-semibold text-white"
              >
                Paste Lyrics
              </button>
            </div>
          </div>
        ) : (
          <div className="space-y-3 text-center">
            {result?.source === 'lrclib' && result.trackName ? (
              <p className="mb-3 text-[10px] font-semibold uppercase tracking-widest text-[#00FF66]/80">
                Matched: {result.trackName}
                {result.artistName ? ` · ${result.artistName}` : ''}
                {parsed.mode === 'synced' ? ' · Live Sync' : ''}
              </p>
            ) : null}

            {parsed.lines.map((line, idx) => {
              const isActive = idx === activeIdx;
              const isPast = activeIdx >= 0 && idx < activeIdx;
              return (
                <button
                  key={`${idx}-${line.timeSec ?? 'p'}`}
                  ref={isActive ? activeLineRef : null}
                  type="button"
                  onClick={() => {
                    if (line.timeSec !== null) {
                      onSeekTo(line.timeSec);
                    } else if (parsed.lines.length > 0) {
                      onSeekTo((idx / parsed.lines.length) * durationSec);
                    }
                  }}
                  className={`block w-full rounded-xl px-3 py-1.5 text-center transition-all duration-300 ${
                    isActive
                      ? 'scale-[1.03] bg-[#00FF66]/12 font-display text-sm font-extrabold text-[#00FF66] shadow-[0_0_20px_rgba(0,255,102,0.12)] sm:text-base'
                      : isPast
                        ? 'text-xs font-medium text-neutral-500 hover:text-neutral-300 sm:text-sm'
                        : 'text-xs font-medium text-neutral-300 hover:text-white sm:text-sm'
                  }`}
                >
                  {line.timeSec !== null ? (
                    <span className="font-mono-tabular mr-2 text-[10px] text-neutral-500">
                      {formatClock(line.timeSec)}
                    </span>
                  ) : null}
                  <span>{line.text}</span>
                </button>
              );
            })}

            {!isPlaying ? (
              <p className="pt-3 text-[10px] text-neutral-500">
                Press play to follow highlighted lyrics in real time.
              </p>
            ) : null}
          </div>
        )}
      </div>
    </div>
  );
}
