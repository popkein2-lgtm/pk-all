const AVATAR_PALETTES: Array<[string, string, string]> = [
  ['#7E22CE', '#A855F7', '#FFFFFF'],
  ['#B91C1C', '#EF4444', '#FFFFFF'],
  ['#0F766E', '#14B8A6', '#FFFFFF'],
  ['#1D4ED8', '#3B82F6', '#FFFFFF'],
  ['#047857', '#10B981', '#FFFFFF'],
  ['#B45309', '#F59E0B', '#FFFFFF'],
  ['#4338CA', '#6366F1', '#FFFFFF'],
  ['#BE185D', '#EC4899', '#FFFFFF'],
  ['#0369A1', '#0EA5E9', '#FFFFFF'],
  ['#15803D', '#22C55E', '#FFFFFF'],
  ['#9333EA', '#C084FC', '#FFFFFF'],
  ['#C2410C', '#F97316', '#FFFFFF'],
];

const TRANSLATOR_ALIASES: Record<string, string[]> = {
  'mussa savimbi': ['savimbi'],
  siniya: ['siniya kwifarashi', 'senior kwifarashi'],
  skov: ['sikov'],
  'pk - the sound': ['pk sound', 'pk the sound'],
  jonathan: ['king jonathan'],
  dylan: ['dylan kabaka'],
  chapa: ['chappa uno', 'chappa'],
  kappo: ['kappo kirimbuzi'],
  'vj steppin': ['steppin'],
  'vj eric': ['eric pro'],
  'vj king': ['king'],
  'b.man': ['b man', 'bman'],
  'mr.nice': ['mr nice', 'mrnice'],
  'mr. jeromy': ['mr jeromy'],
  'sir lex\'s': ['sir lexs', 'sir lex'],
};

/**
 * Checks whether a movie's translatorName matches a canonical directory entry
 * (case-insensitive, supporting legacy full/short name aliases).
 */
export function translatorNameMatches(movieTranslator: string | undefined, canonicalName: string): boolean {
  const mt = (movieTranslator || '').trim().toLowerCase();
  const cn = canonicalName.trim().toLowerCase();
  if (!mt || !cn) return false;
  if (mt === cn) return true;
  const aliases = TRANSLATOR_ALIASES[cn];
  if (aliases && aliases.includes(mt)) return true;
  return false;
}

function computeInitials(name: string): string {
  const cleaned = name
    .replace(/[-.']/g, ' ')
    .trim()
    .split(/\s+/)
    .filter(Boolean);
  if (cleaned.length === 0) return 'TR';
  if (cleaned.length === 1) return cleaned[0].slice(0, 1).toUpperCase();
  return `${cleaned[0][0]}${cleaned[cleaned.length - 1][0]}`.toUpperCase();
}

function hashName(name: string): number {
  let hash = 0;
  for (let i = 0; i < name.length; i += 1) {
    hash = (hash * 31 + name.charCodeAt(i)) >>> 0;
  }
  return hash;
}

/**
 * Generates a crisp circular monogram avatar data URI matching the
 * Abasobanuzi directory design (works offline, never breaks or 403s).
 */
export function getTranslatorMonogramAvatar(name: string): string {
  const cleanName = (name || 'Translator').trim();
  const hash = hashName(cleanName);
  const [bgPrimary, bgHighlight, textHex] = AVATAR_PALETTES[hash % AVATAR_PALETTES.length];
  const initials = computeInitials(cleanName);
  const fontSize = initials.length >= 2 ? 56 : 64;
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 160 160" width="160" height="160">
  <defs>
    <linearGradient id="g" x1="0%" y1="0%" x2="100%" y2="100%">
      <stop offset="0%" stop-color="${bgHighlight}"/>
      <stop offset="100%" stop-color="${bgPrimary}"/>
    </linearGradient>
  </defs>
  <rect width="160" height="160" rx="80" fill="url(#g)"/>
  <text x="80" y="83" dominant-baseline="central" font-family="system-ui,-apple-system,Segoe UI,sans-serif" font-size="${fontSize}" font-weight="800" fill="${textHex}" text-anchor="middle" letter-spacing="-1">${initials}</text>
</svg>`;
  return `data:image/svg+xml;charset=UTF-8,${encodeURIComponent(svg)}`;
}

/**
 * Resolves a translator portrait preferring any owner-uploaded picture override,
 * then an explicit valid picture URL, and finally the unique monogram avatar.
 */
export function resolveTranslatorAvatar(
  name: string | undefined,
  overrides?: Record<string, string>,
  fallback?: string
): string {
  const cleanName = (name || '').trim();
  if (cleanName && overrides) {
    const direct = overrides[cleanName];
    if (direct && direct.trim()) return direct.trim();
    const lower = cleanName.toLowerCase();
    for (const [k, v] of Object.entries(overrides)) {
      if (k.trim().toLowerCase() === lower && v && v.trim()) return v.trim();
    }
  }
  if (fallback && fallback.trim() && !fallback.endsWith('.jpg')) {
    return fallback.trim();
  }
  return getTranslatorMonogramAvatar(cleanName || 'Rocky Kimomo');
}
