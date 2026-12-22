export interface MusicPlaylist {
  id: string;
  name: string;
  trackIds: string[];
  createdAt: number;
  updatedAt: number;
}

export interface LyricLine {
  timeSec: number | null;
  text: string;
}

export interface ParsedLyrics {
  mode: 'synced' | 'plain' | 'empty';
  lines: LyricLine[];
}

export interface LyricsResult {
  found: boolean;
  source: 'lrclib' | 'custom' | 'none';
  trackName?: string;
  artistName?: string;
  albumName?: string;
  syncedLyrics?: string;
  plainLyrics?: string;
}

export const PLAYBACK_SPEEDS = [0.5, 0.75, 1, 1.25, 1.5, 2] as const;

const PLAYLIST_PREFIX = 'pkall-music-playlists-v1:';
const CUSTOM_LYRICS_PREFIX = 'pkall-music-custom-lyrics-v1:';

export function parseDurationToSec(raw?: string): number {
  if (!raw) return 200;
  const parts = raw
    .trim()
    .split(':')
    .map((p) => Number.parseInt(p, 10));
  if (parts.some((n) => !Number.isFinite(n) || n < 0)) return 200;
  if (parts.length === 2) {
    return Math.max(30, parts[0] * 60 + parts[1]);
  }
  if (parts.length === 3) {
    return Math.max(30, parts[0] * 3600 + parts[1] * 60 + parts[2]);
  }
  return 200;
}

export function formatClock(sec: number): string {
  const safe = Math.max(0, Math.floor(sec));
  const m = Math.floor(safe / 60);
  const s = safe % 60;
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}

export function cleanTrackTitleForSearch(raw: string): string {
  return raw
    .replace(/\((?:1080p|720p|4k|8k|hd|official\s*(?:video|audio|lyric(?:s)?)|lyrics?|audio|video|visualizer|feat\.?[^)]*)\)/gi, '')
    .replace(/\[(?:1080p|720p|4k|8k|hd|official[^\]]*|lyrics?[^\]]*)\]/gi, '')
    .replace(/\s+/g, ' ')
    .trim();
}

/**
 * Parses LRC synced lyrics ([mm:ss.xx] text) or plain text lyrics into displayable lines.
 */
export function parseLyrics(syncedLyrics?: string, plainLyrics?: string): ParsedLyrics {
  const syncedRaw = (syncedLyrics || '').trim();
  if (syncedRaw) {
    const parsed: LyricLine[] = [];
    const lineRegex = /\[(\d{1,2}):(\d{2})(?:\.(\d{1,3}))?\]/g;
    for (const rawLine of syncedRaw.split(/\r?\n/)) {
      const matches = Array.from(rawLine.matchAll(lineRegex));
      if (matches.length === 0) continue;
      const text = rawLine.replace(lineRegex, '').trim();
      if (!text) continue;
      for (const m of matches) {
        const mins = Number.parseInt(m[1], 10);
        const secs = Number.parseInt(m[2], 10);
        const fracRaw = m[3] || '0';
        const frac = Number.parseInt(fracRaw, 10) / Math.pow(10, fracRaw.length);
        parsed.push({
          timeSec: mins * 60 + secs + frac,
          text,
        });
      }
    }
    if (parsed.length > 0) {
      parsed.sort((a, b) => (a.timeSec ?? 0) - (b.timeSec ?? 0));
      return { mode: 'synced', lines: parsed };
    }
  }

  const plainRaw = (plainLyrics || '').trim();
  if (plainRaw) {
    const lines = plainRaw
      .split(/\r?\n/)
      .map((line) => line.trim())
      .filter((line) => line.length > 0)
      .map((text): LyricLine => ({ timeSec: null, text }));
    if (lines.length > 0) {
      return { mode: 'plain', lines };
    }
  }

  return { mode: 'empty', lines: [] };
}

export function getActiveLyricIndex(
  parsed: ParsedLyrics,
  elapsedSec: number,
  durationSec: number
): number {
  if (parsed.lines.length === 0) return -1;
  if (parsed.mode === 'synced') {
    let idx = -1;
    for (let i = 0; i < parsed.lines.length; i += 1) {
      const t = parsed.lines[i].timeSec;
      if (t !== null && elapsedSec >= t - 0.15) {
        idx = i;
      } else if (t !== null && elapsedSec < t - 0.15) {
        break;
      }
    }
    return idx;
  }
  // Plain lyrics: smoothly match position proportionally to track progress
  const safeDur = Math.max(1, durationSec);
  const ratio = Math.max(0, Math.min(0.999, elapsedSec / safeDur));
  return Math.floor(ratio * parsed.lines.length);
}

export function loadPlaylists(userId: string): MusicPlaylist[] {
  try {
    const raw = localStorage.getItem(`${PLAYLIST_PREFIX}${userId}`);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(
      (p): p is MusicPlaylist =>
        Boolean(p) &&
        typeof (p as MusicPlaylist).id === 'string' &&
        typeof (p as MusicPlaylist).name === 'string' &&
        Array.isArray((p as MusicPlaylist).trackIds)
    );
  } catch {
    return [];
  }
}

export function savePlaylists(userId: string, playlists: MusicPlaylist[]): void {
  try {
    localStorage.setItem(`${PLAYLIST_PREFIX}${userId}`, JSON.stringify(playlists));
  } catch {
    // Ignore storage quota errors
  }
}

export function loadCustomLyrics(userId: string, trackId: string): string {
  try {
    return localStorage.getItem(`${CUSTOM_LYRICS_PREFIX}${userId}:${trackId}`) || '';
  } catch {
    return '';
  }
}

export function saveCustomLyrics(userId: string, trackId: string, text: string): void {
  try {
    const key = `${CUSTOM_LYRICS_PREFIX}${userId}:${trackId}`;
    if (!text.trim()) {
      localStorage.removeItem(key);
    } else {
      localStorage.setItem(key, text.trim());
    }
  } catch {
    // Ignore storage quota errors
  }
}
