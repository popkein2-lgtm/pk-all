/**
 * Pure TypeScript brand asset constants (safe for Node.js runtime without JSX/TSX loading).
 * Transparent PK watermark SVG data URI — zero background box behind the logo.
 */
export const PK_TRANSPARENT_WATERMARK_SVG =
  "data:image/svg+xml;utf8," +
  encodeURIComponent(
    "<svg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 64 64' fill='none'>" +
      "<polygon points='32,4 56,18 56,46 32,60 8,46 8,18' fill='none' stroke='#00FF66' stroke-width='3'/>" +
      "<path d='M19 42V22h9.5c4.5 0 7.5 2.5 7.5 6.5S33 35 28.5 35H24v7h-5zm5-11.5h4.2c1.9 0 3.1-.9 3.1-2.5s-1.2-2.5-3.1-2.5H24v5z' fill='#00FF66'/>" +
      "<path d='M38 42V22h5v8.5L50 22h5.8l-7.8 9.2L56 42h-5.8l-6.2-8.4-1 1.2V42h-5z' fill='#FFFFFF'/>" +
      "</svg>"
  );

export const PK_OUTRO_WATERMARK_VIDEO =
  '/assets/aistudio/Creating_futuristic_logo_animation_2f945b43_31e83ae5.mp4';

export const PK_NEON_FALLBACK_POSTER_SVG =
  'https://i.ytimg.com/vi/Way9Dexny3w/hqdefault.jpg';

