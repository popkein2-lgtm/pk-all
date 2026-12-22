export type ReelFilterId =
  | 'normal'
  | 'vivid'
  | 'cyber-green'
  | 'mono'
  | 'warm'
  | 'cinema';

export type ReelTextPosition = 'top' | 'center' | 'bottom';

export type ReelPrivacy = 'public' | 'friends';

export interface ReelEditSettings {
  filter: ReelFilterId;
  speed: number;
  trimStart: number;
  trimEnd: number;
  overlayText: string;
  overlayColor: string;
  overlayPosition: ReelTextPosition;
  soundTitle: string;
  originalAudioMuted: boolean;
  originalVolume: number;
  soundVolume: number;
  mirrored: boolean;
  rotationDeg: 0 | 90 | 180 | 270;
  hashtags: string[];
  privacy: ReelPrivacy;
  allowComments: boolean;
  allowReposts: boolean;
}

export interface ReelFilterPreset {
  id: ReelFilterId;
  label: string;
  cssFilter: string;
  swatchClass: string;
}

export const REEL_FILTERS: ReelFilterPreset[] = [
  { id: 'normal', label: 'Normal', cssFilter: 'none', swatchClass: 'from-neutral-700 to-neutral-900' },
  {
    id: 'vivid',
    label: 'Vivid',
    cssFilter: 'saturate(1.45) contrast(1.1) brightness(1.04)',
    swatchClass: 'from-emerald-400 to-amber-400',
  },
  {
    id: 'cyber-green',
    label: 'PK Emerald',
    cssFilter: 'saturate(1.25) contrast(1.15) hue-rotate(-10deg)',
    swatchClass: 'from-[#00FF66] to-teal-900',
  },
  {
    id: 'mono',
    label: 'Noir B&W',
    cssFilter: 'grayscale(1) contrast(1.25)',
    swatchClass: 'from-neutral-200 to-neutral-900',
  },
  {
    id: 'warm',
    label: 'Sunset',
    cssFilter: 'sepia(0.32) saturate(1.35) contrast(1.05)',
    swatchClass: 'from-orange-400 to-rose-700',
  },
  {
    id: 'cinema',
    label: 'Cinema',
    cssFilter: 'contrast(1.22) brightness(0.92) saturate(0.9)',
    swatchClass: 'from-sky-500 to-slate-900',
  },
];

export const REEL_SPEED_OPTIONS = [0.5, 1, 1.5, 2] as const;

export const REEL_OVERLAY_COLORS = [
  '#FFFFFF',
  '#00FF66',
  '#FF7A00',
  '#FACC15',
  '#38BDF8',
] as const;

export const DEFAULT_REEL_EDITS: ReelEditSettings = {
  filter: 'normal',
  speed: 1,
  trimStart: 0,
  trimEnd: 30,
  overlayText: '',
  overlayColor: '#FFFFFF',
  overlayPosition: 'center',
  soundTitle: 'Original Sound',
  originalAudioMuted: false,
  originalVolume: 100,
  soundVolume: 75,
  mirrored: false,
  rotationDeg: 0,
  hashtags: [],
  privacy: 'public',
  allowComments: true,
  allowReposts: true,
};

export function getReelFilterCss(filterId: ReelFilterId | undefined): string {
  return REEL_FILTERS.find((f) => f.id === filterId)?.cssFilter || 'none';
}

export function clampTrimRange(
  startSec: number,
  endSec: number,
  totalDurationSec: number
): { trimStart: number; trimEnd: number } {
  const maxDur = Math.max(1, Number.isFinite(totalDurationSec) ? totalDurationSec : 30);
  const safeStart = Math.max(0, Math.min(maxDur - 1, Math.round(startSec * 10) / 10));
  const safeEnd = Math.max(
    safeStart + 1,
    Math.min(maxDur, Math.round(endSec * 10) / 10)
  );
  return { trimStart: safeStart, trimEnd: safeEnd };
}

export function computeEffectiveReelDuration(
  trimStart: number,
  trimEnd: number,
  speed: number
): number {
  const safeSpeed = speed > 0 ? speed : 1;
  const rawSpan = Math.max(1, trimEnd - trimStart);
  return Math.max(1, Math.round(rawSpan / safeSpeed));
}

export function formatDurationClock(totalSeconds: number): string {
  const clamped = Math.max(0, Math.round(totalSeconds));
  const mins = Math.floor(clamped / 60);
  const secs = clamped % 60;
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

export function parseHashtags(rawInput: string): string[] {
  const matches = rawInput.match(/#[\p{L}\p{N}_]+/gu) || [];
  const unique: string[] = [];
  for (const tag of matches) {
    const clean = tag.slice(0, 32);
    if (!unique.some((u) => u.toLowerCase() === clean.toLowerCase())) {
      unique.push(clean);
    }
    if (unique.length >= 8) break;
  }
  return unique;
}

export function normalizeReelEdits(
  input?: Partial<ReelEditSettings> | null
): ReelEditSettings {
  const base = { ...DEFAULT_REEL_EDITS };
  if (!input || typeof input !== 'object') return base;

  const validFilter = REEL_FILTERS.some((f) => f.id === input.filter)
    ? (input.filter as ReelFilterId)
    : base.filter;
  const speed = REEL_SPEED_OPTIONS.includes(input.speed as 0.5 | 1 | 1.5 | 2)
    ? Number(input.speed)
    : 1;
  const { trimStart, trimEnd } = clampTrimRange(
    typeof input.trimStart === 'number' ? input.trimStart : base.trimStart,
    typeof input.trimEnd === 'number' ? input.trimEnd : base.trimEnd,
    Math.max(30, typeof input.trimEnd === 'number' ? input.trimEnd : 60)
  );
  const rotationDeg =
    input.rotationDeg === 90 || input.rotationDeg === 180 || input.rotationDeg === 270
      ? input.rotationDeg
      : 0;
  const overlayPosition =
    input.overlayPosition === 'top' || input.overlayPosition === 'bottom'
      ? input.overlayPosition
      : 'center';
  const privacy = input.privacy === 'friends' ? 'friends' : 'public';

  return {
    filter: validFilter,
    speed,
    trimStart,
    trimEnd,
    overlayText: typeof input.overlayText === 'string' ? input.overlayText.trim().slice(0, 80) : '',
    overlayColor:
      typeof input.overlayColor === 'string' && /^#[0-9A-Fa-f]{6}$/.test(input.overlayColor)
        ? input.overlayColor
        : '#FFFFFF',
    overlayPosition,
    soundTitle:
      typeof input.soundTitle === 'string' && input.soundTitle.trim()
        ? input.soundTitle.trim().slice(0, 60)
        : 'Original Sound',
    originalAudioMuted: Boolean(input.originalAudioMuted),
    originalVolume:
      typeof input.originalVolume === 'number'
        ? Math.max(0, Math.min(100, Math.round(input.originalVolume)))
        : 100,
    soundVolume:
      typeof input.soundVolume === 'number'
        ? Math.max(0, Math.min(100, Math.round(input.soundVolume)))
        : 75,
    mirrored: Boolean(input.mirrored),
    rotationDeg,
    hashtags: Array.isArray(input.hashtags)
      ? input.hashtags
          .map((t) => String(t).trim().slice(0, 32))
          .filter(Boolean)
          .slice(0, 8)
      : [],
    privacy,
    allowComments: input.allowComments !== false,
    allowReposts: input.allowReposts !== false,
  };
}
