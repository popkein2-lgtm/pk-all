import {
  detectVideoLink,
  extractUrlFromEmbedSnippet,
  isLikelyEmbedPlayerUrl,
} from '../src/utils/videoLinks.ts';

export interface ResolvedLinkResult {
  originalUrl: string;
  normalizedUrl: string;
  playableUrl: string;
  embedUrl: string | null;
  directStreamUrl: string | null;
  streamType: 'direct' | 'embed' | 'hls';
  providerLabel: string;
  wallpaperUrl: string | null;
  title: string | null;
  description: string | null;
  year: string | null;
  resolvedFromPage: boolean;
  foundPlayerInPage: boolean;
  message: string;
}

const DIRECT_VIDEO_EXT_RE = /\.(mp4|webm|ogg|ogv|mov|m4v|mp3|wav|aac|m4a|flac)(\?.*)?$/i;
const HLS_EXT_RE = /\.m3u8(\?.*)?$/i;
const IGNORE_IFRAME_RE =
  /(doubleclick|googlesyndication|googletagmanager|google-analytics|facebook\.com\/plugins\/like|twitter\.com\/widgets|disqus|recaptcha|hcaptcha|cloudflare|challenges\.|ads\.|adserver|popads|adsterra|exoclick|juicyads|banner|comment)/i;

function isPrivateOrBlockedHost(hostname: string): boolean {
  const host = hostname.trim().toLowerCase().replace(/^\[|\]$/g, '');
  if (!host) return true;
  if (
    host === 'localhost' ||
    host === '0.0.0.0' ||
    host === '::1' ||
    host.endsWith('.localhost') ||
    host.endsWith('.local') ||
    host.endsWith('.internal')
  ) {
    return true;
  }
  // IPv4 literal private ranges
  const ipv4 = host.match(/^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/);
  if (ipv4) {
    const a = Number(ipv4[1]);
    const b = Number(ipv4[2]);
    if (a === 10 || a === 127 || a === 0) return true;
    if (a === 169 && b === 254) return true;
    if (a === 172 && b >= 16 && b <= 31) return true;
    if (a === 192 && b === 168) return true;
    if (a === 100 && b >= 64 && b <= 127) return true;
  }
  // IPv6 private / link-local
  if (/^(fc|fd|fe80|::ffff:127|::ffff:10|::ffff:192\.168)/i.test(host)) {
    return true;
  }
  return false;
}

function safeAbsUrl(raw: string | undefined | null, base: string): string | null {
  if (!raw) return null;
  let cleaned = raw
    .trim()
    .replace(/&amp;/gi, '&')
    .replace(/\\u002f/gi, '/')
    .replace(/\\\//g, '/');
  if (!cleaned || cleaned.startsWith('data:') || cleaned.startsWith('javascript:') || cleaned.startsWith('about:')) {
    return null;
  }
  if (cleaned.startsWith('//')) {
    cleaned = `https:${cleaned}`;
  }
  try {
    const abs = new URL(cleaned, base);
    if (abs.protocol !== 'https:' && abs.protocol !== 'http:') return null;
    if (isPrivateOrBlockedHost(abs.hostname)) return null;
    return abs.toString();
  } catch {
    return null;
  }
}

function decodeHtmlEntities(input: string): string {
  return input
    .replace(/&amp;/gi, '&')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;|&apos;/gi, "'")
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&#(\d+);/g, (_m, n) => {
      const code = Number.parseInt(n, 10);
      return Number.isFinite(code) && code > 0 && code < 65536 ? String.fromCharCode(code) : '';
    })
    .trim();
}

function extractMetaContent(html: string, names: string[]): string | null {
  for (const name of names) {
    const esc = name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const re1 = new RegExp(
      `<meta[^>]+(?:property|name|itemprop)\\s*=\\s*["']${esc}["'][^>]+content\\s*=\\s*["']([^"']+)["']`,
      'i'
    );
    const re2 = new RegExp(
      `<meta[^>]+content\\s*=\\s*["']([^"']+)["'][^>]+(?:property|name|itemprop)\\s*=\\s*["']${esc}["']`,
      'i'
    );
    const match = html.match(re1) || html.match(re2);
    if (match?.[1]) {
      return decodeHtmlEntities(match[1]);
    }
  }
  return null;
}

function extractTitle(html: string): string | null {
  const og = extractMetaContent(html, ['og:title', 'twitter:title']);
  if (og) return og.slice(0, 140);
  const t = html.match(/<title[^>]*>([\s\S]{1,180}?)<\/title>/i);
  if (t?.[1]) return decodeHtmlEntities(t[1].replace(/\s+/g, ' ')).slice(0, 140);
  return null;
}

function extractYearHint(text: string): string | null {
  const match = text.match(/\b(202[0-9]|201[0-9]|200[0-9]|19[89][0-9])\b/);
  return match ? match[1] : null;
}

function scoreIframeCandidate(url: string): number {
  const lower = url.toLowerCase();
  if (IGNORE_IFRAME_RE.test(lower)) return -100;
  let score = 0;
  // Strongest priority for URLs with "player" inside them (user's exact rule)
  if (/(^|[./_-])player([./_=?&-]|$)/i.test(lower)) score += 60;
  if (/\/embed\//i.test(lower)) score += 45;
  if (/\/e\//i.test(lower)) score += 35;
  if (/\.m3u8/i.test(lower)) score += 70;
  if (/\.mp4/i.test(lower)) score += 65;
  if (/stream|video|watch|hls|jwplayer|vidsrc|dood|streamtape|filemoon|mixdrop|voe|hglink|wish|ok\.ru|dailymotion|vimeo|youtube/i.test(lower)) {
    score += 25;
  }
  return score;
}

async function fetchPageWithTimeout(url: string, timeoutMs = 8000): Promise<{
  finalUrl: string;
  contentType: string;
  html: string;
} | null> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(url, {
      method: 'GET',
      redirect: 'follow',
      signal: controller.signal,
      headers: {
        'User-Agent':
          'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36',
        Accept: 'text/html,application/xhtml+xml,application/xml;q=0.9,video/*,*/*;q=0.8',
        'Accept-Language': 'en-US,en;q=0.9',
      },
    });
    const finalUrl = res.url || url;
    try {
      const parsedFinal = new URL(finalUrl);
      if (isPrivateOrBlockedHost(parsedFinal.hostname)) {
        return null;
      }
    } catch {
      return null;
    }
    const contentType = (res.headers.get('content-type') || '').toLowerCase();
    // Direct media header check (no need to download full video body!)
    if (
      contentType.startsWith('video/') ||
      contentType.startsWith('audio/') ||
      contentType.includes('mpegurl') ||
      contentType.includes('application/x-mpegurl') ||
      contentType.includes('application/vnd.apple.mpegurl')
    ) {
      controller.abort();
      return { finalUrl, contentType, html: '' };
    }
    if (!contentType.includes('html') && !contentType.includes('text/plain') && !contentType.includes('xml')) {
      return { finalUrl, contentType, html: '' };
    }
    // Cap body read at ~1.8MB to stay fast and memory-safe
    const reader = res.body?.getReader();
    if (!reader) {
      const html = await res.text();
      return { finalUrl, contentType, html: html.slice(0, 1_800_000) };
    }
    const chunks: Uint8Array[] = [];
    let total = 0;
    const maxBytes = 1_800_000;
    while (total < maxBytes) {
      const { done, value } = await reader.read();
      if (done) break;
      if (value) {
        chunks.push(value);
        total += value.byteLength;
      }
    }
    void reader.cancel().catch(() => {});
    const buf = Buffer.concat(chunks.map((c) => Buffer.from(c)));
    return { finalUrl, contentType, html: buf.toString('utf8') };
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Automated link & player discovery engine:
 * - Never substitutes a random YouTube video for a non-YouTube pasted link.
 * - Extracts URLs from pasted <iframe> / <video> embed code snippets.
 * - Hyperfocuses on URLs containing "player" inside them or inside page iframes.
 * - Discovers direct .m3u8 / .mp4 streams, og:video, iframe players, and wallpaper (og:image).
 */
export async function resolvePastedMediaLink(rawInput: string): Promise<ResolvedLinkResult> {
  const originalUrl = (rawInput || '').trim();
  const extracted = extractUrlFromEmbedSnippet(originalUrl);
  if (!extracted) {
    throw new Error('Paste a valid HTTPS video link or iframe embed code.');
  }

  let parsed: URL;
  try {
    parsed = new URL(extracted);
  } catch {
    throw new Error('That link is not a valid HTTP/HTTPS URL.');
  }
  if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
    throw new Error('Only HTTP/HTTPS links are supported.');
  }
  if (isPrivateOrBlockedHost(parsed.hostname)) {
    throw new Error('Private or local network links cannot be resolved.');
  }

  const normalizedUrl = parsed.toString();
  const hostLabel = parsed.hostname.replace(/^www\./, '').slice(0, 28) || 'Web Player';
  const detected = detectVideoLink(normalizedUrl);
  const pathAndSearch = parsed.pathname + parsed.search;

  // 1) Already a direct HLS stream (.m3u8)
  if (HLS_EXT_RE.test(pathAndSearch)) {
    return {
      originalUrl,
      normalizedUrl,
      playableUrl: normalizedUrl,
      embedUrl: null,
      directStreamUrl: normalizedUrl,
      streamType: 'hls',
      providerLabel: hostLabel,
      wallpaperUrl: null,
      title: null,
      description: null,
      year: null,
      resolvedFromPage: false,
      foundPlayerInPage: false,
      message: `Direct HLS stream ready from ${hostLabel}.`,
    };
  }

  // 2) Already a direct video/audio file (.mp4, .webm, .mp3, etc.)
  if (DIRECT_VIDEO_EXT_RE.test(pathAndSearch) || detected?.provider === 'cloudinary' || detected?.provider === 'dropbox') {
    const directUrl = detected?.directStreamUrl || normalizedUrl;
    return {
      originalUrl,
      normalizedUrl: directUrl,
      playableUrl: directUrl,
      embedUrl: null,
      directStreamUrl: directUrl,
      streamType: 'direct',
      providerLabel: detected?.label || hostLabel,
      wallpaperUrl: detected?.autoPosterUrl || null,
      title: null,
      description: null,
      year: null,
      resolvedFromPage: false,
      foundPlayerInPage: false,
      message: `Direct media stream ready from ${detected?.label || hostLabel}.`,
    };
  }

  // 3) Already a known embed provider (YouTube, Vimeo, Dailymotion, TikTok, Drive, etc.)
  if (detected && detected.embedUrl && detected.provider !== 'player') {
    return {
      originalUrl,
      normalizedUrl,
      playableUrl: detected.embedUrl,
      embedUrl: detected.embedUrl,
      directStreamUrl: null,
      streamType: 'embed',
      providerLabel: detected.label,
      wallpaperUrl: detected.autoPosterUrl || null,
      title: null,
      description: null,
      year: null,
      resolvedFromPage: false,
      foundPlayerInPage: false,
      message: `${detected.label} player ready.`,
    };
  }

  // 4) Fetch the actual page / player link to discover stream, embedded player iframe, and wallpaper
  const inputIsPlayer = isLikelyEmbedPlayerUrl(normalizedUrl);
  const fetched = await fetchPageWithTimeout(normalizedUrl, 7500);

  if (!fetched) {
    // If the site blocked server fetches, still play it directly as an embedded player when it looks like one!
    if (inputIsPlayer) {
      return {
        originalUrl,
        normalizedUrl,
        playableUrl: normalizedUrl,
        embedUrl: normalizedUrl,
        directStreamUrl: null,
        streamType: 'embed',
        providerLabel: hostLabel,
        wallpaperUrl: null,
        title: null,
        description: null,
        year: null,
        resolvedFromPage: false,
        foundPlayerInPage: true,
        message: `Loaded embedded player directly from ${hostLabel}.`,
      };
    }
    return {
      originalUrl,
      normalizedUrl,
      playableUrl: normalizedUrl,
      embedUrl: normalizedUrl,
      directStreamUrl: null,
      streamType: 'embed',
      providerLabel: hostLabel,
      wallpaperUrl: null,
      title: null,
      description: null,
      year: null,
      resolvedFromPage: false,
      foundPlayerInPage: false,
      message: `Attached ${hostLabel} as embedded web player.`,
    };
  }

  // Content-Type revealed a real direct video/audio/HLS stream
  if (fetched.contentType.includes('mpegurl')) {
    return {
      originalUrl,
      normalizedUrl: fetched.finalUrl,
      playableUrl: fetched.finalUrl,
      embedUrl: null,
      directStreamUrl: fetched.finalUrl,
      streamType: 'hls',
      providerLabel: hostLabel,
      wallpaperUrl: null,
      title: null,
      description: null,
      year: null,
      resolvedFromPage: true,
      foundPlayerInPage: false,
      message: `Discovered HLS video stream from ${hostLabel}.`,
    };
  }
  if (fetched.contentType.startsWith('video/') || fetched.contentType.startsWith('audio/')) {
    return {
      originalUrl,
      normalizedUrl: fetched.finalUrl,
      playableUrl: fetched.finalUrl,
      embedUrl: null,
      directStreamUrl: fetched.finalUrl,
      streamType: 'direct',
      providerLabel: hostLabel,
      wallpaperUrl: null,
      title: null,
      description: null,
      year: null,
      resolvedFromPage: true,
      foundPlayerInPage: false,
      message: `Discovered direct media stream from ${hostLabel}.`,
    };
  }

  const html = fetched.html;
  const pageTitle = html ? extractTitle(html) : null;
  const pageDescription = html
    ? extractMetaContent(html, ['og:description', 'twitter:description', 'description'])?.slice(0, 500) || null
    : null;
  const rawPoster = html
    ? extractMetaContent(html, ['og:image:secure_url', 'og:image', 'twitter:image']) ||
      html.match(/<video[^>]+poster\s*=\s*["']([^"']+)["']/i)?.[1] ||
      null
    : null;
  const wallpaperUrl = safeAbsUrl(rawPoster, fetched.finalUrl);
  const year = extractYearHint(`${pageTitle || ''} ${pageDescription || ''}`);

  // If the pasted URL ITSELF is already a player page (has "player" / "/embed/" / "/e/"),
  // check if it exposes a direct .m3u8/.mp4 source; otherwise keep the exact player URL!
  if (html) {
    // Priority A: og:video / twitter:player:stream
    const metaVideo = safeAbsUrl(
      extractMetaContent(html, ['og:video:secure_url', 'og:video:url', 'og:video', 'twitter:player:stream']),
      fetched.finalUrl
    );
    if (metaVideo) {
      if (HLS_EXT_RE.test(metaVideo)) {
        return {
          originalUrl,
          normalizedUrl: fetched.finalUrl,
          playableUrl: metaVideo,
          embedUrl: null,
          directStreamUrl: metaVideo,
          streamType: 'hls',
          providerLabel: hostLabel,
          wallpaperUrl,
          title: pageTitle,
          description: pageDescription,
          year,
          resolvedFromPage: true,
          foundPlayerInPage: true,
          message: `Found playable HLS stream inside ${hostLabel}.`,
        };
      }
      if (DIRECT_VIDEO_EXT_RE.test(metaVideo)) {
        return {
          originalUrl,
          normalizedUrl: fetched.finalUrl,
          playableUrl: metaVideo,
          embedUrl: null,
          directStreamUrl: metaVideo,
          streamType: 'direct',
          providerLabel: hostLabel,
          wallpaperUrl,
          title: pageTitle,
          description: pageDescription,
          year,
          resolvedFromPage: true,
          foundPlayerInPage: true,
          message: `Found direct video stream inside ${hostLabel}.`,
        };
      }
    }

    // Priority B: <video src="..."> / <source src="...">
    const directTagMatches: string[] = [];
    const tagRe = /<(?:video|source)[^>]+src\s*=\s*["']([^"']+)["']/gi;
    let tm: RegExpExecArray | null;
    while ((tm = tagRe.exec(html)) !== null) {
      const abs = safeAbsUrl(tm[1], fetched.finalUrl);
      if (abs && (DIRECT_VIDEO_EXT_RE.test(abs) || HLS_EXT_RE.test(abs))) {
        directTagMatches.push(abs);
      }
    }
    if (directTagMatches.length > 0) {
      const chosen = directTagMatches.find((u) => HLS_EXT_RE.test(u)) || directTagMatches[0];
      const isHls = HLS_EXT_RE.test(chosen);
      return {
        originalUrl,
        normalizedUrl: fetched.finalUrl,
        playableUrl: chosen,
        embedUrl: null,
        directStreamUrl: chosen,
        streamType: isHls ? 'hls' : 'direct',
        providerLabel: hostLabel,
        wallpaperUrl,
        title: pageTitle,
        description: pageDescription,
        year,
        resolvedFromPage: true,
        foundPlayerInPage: true,
        message: `Found playable ${isHls ? 'HLS' : 'MP4'} video tag inside ${hostLabel}.`,
      };
    }

    // Priority C: Unescaped script URLs pointing to .m3u8 or .mp4 (JWPlayer / VideoJS / Plyr)
    const unescapedHtml = html.replace(/\\\//g, '/').replace(/\\u002f/gi, '/');
    const scriptHls = unescapedHtml.match(/https?:\/\/[^\s"'<>\\]+?\.m3u8(?:\?[^\s"'<>\\]*)?/i)?.[0];
    if (scriptHls) {
      const absHls = safeAbsUrl(scriptHls, fetched.finalUrl);
      if (absHls) {
        return {
          originalUrl,
          normalizedUrl: fetched.finalUrl,
          playableUrl: absHls,
          embedUrl: null,
          directStreamUrl: absHls,
          streamType: 'hls',
          providerLabel: hostLabel,
          wallpaperUrl,
          title: pageTitle,
          description: pageDescription,
          year,
          resolvedFromPage: true,
          foundPlayerInPage: true,
          message: `Found HLS stream inside ${hostLabel} player script.`,
        };
      }
    }
    const scriptMp4 = unescapedHtml.match(/https?:\/\/[^\s"'<>\\]+?\.mp4(?:\?[^\s"'<>\\]*)?/i)?.[0];
    if (scriptMp4) {
      const absMp4 = safeAbsUrl(scriptMp4, fetched.finalUrl);
      if (absMp4 && !/(trailer_preview|sample|banner|ads?|promo)/i.test(absMp4)) {
        return {
          originalUrl,
          normalizedUrl: fetched.finalUrl,
          playableUrl: absMp4,
          embedUrl: null,
          directStreamUrl: absMp4,
          streamType: 'direct',
          providerLabel: hostLabel,
          wallpaperUrl,
          title: pageTitle,
          description: pageDescription,
          year,
          resolvedFromPage: true,
          foundPlayerInPage: true,
          message: `Found MP4 video source inside ${hostLabel} player script.`,
        };
      }
    }

    // Priority D: If the pasted link itself already looks like a player embed, keep it exact!
    if (inputIsPlayer) {
      return {
        originalUrl,
        normalizedUrl: fetched.finalUrl,
        playableUrl: fetched.finalUrl,
        embedUrl: fetched.finalUrl,
        directStreamUrl: null,
        streamType: 'embed',
        providerLabel: hostLabel,
        wallpaperUrl,
        title: pageTitle,
        description: pageDescription,
        year,
        resolvedFromPage: true,
        foundPlayerInPage: true,
        message: `Embedded player ready from ${hostLabel}.`,
      };
    }

    // Priority E: <iframe> / data-player / data-embed / twitter:player inside the page
    const iframeCandidates: Array<{ url: string; score: number }> = [];
    const iframeRe =
      /(?:<iframe[^>]+(?:src|data-src|data-lazy-src)\s*=\s*["']([^"']+)["'])|(?:data-(?:player|embed|video-url|iframe)\s*=\s*["']([^"']+)["'])/gi;
    let im: RegExpExecArray | null;
    while ((im = iframeRe.exec(html)) !== null) {
      const rawCand = im[1] || im[2];
      const abs = safeAbsUrl(rawCand, fetched.finalUrl);
      if (!abs) continue;
      const sc = scoreIframeCandidate(abs);
      if (sc > -50) {
        iframeCandidates.push({ url: abs, score: sc });
      }
    }
    const metaPlayer = safeAbsUrl(extractMetaContent(html, ['twitter:player']), fetched.finalUrl);
    if (metaPlayer) {
      iframeCandidates.push({ url: metaPlayer, score: scoreIframeCandidate(metaPlayer) + 20 });
    }

    if (iframeCandidates.length > 0) {
      iframeCandidates.sort((a, b) => b.score - a.score);
      const best = iframeCandidates[0].url;
      const bestDetected = detectVideoLink(best);
      const finalEmbed = bestDetected?.embedUrl || best;
      const bestHost = (() => {
        try {
          return new URL(finalEmbed).hostname.replace(/^www\./, '').slice(0, 26);
        } catch {
          return hostLabel;
        }
      })();
      return {
        originalUrl,
        normalizedUrl: fetched.finalUrl,
        playableUrl: finalEmbed,
        embedUrl: finalEmbed,
        directStreamUrl: null,
        streamType: 'embed',
        providerLabel: bestDetected?.label || bestHost,
        wallpaperUrl: wallpaperUrl || bestDetected?.autoPosterUrl || null,
        title: pageTitle,
        description: pageDescription,
        year,
        resolvedFromPage: true,
        foundPlayerInPage: true,
        message: `Found embedded player inside ${hostLabel} (${bestDetected?.label || bestHost}).`,
      };
    }
  }

  // Final fallback: play the user's exact pasted URL as an embedded web player (NEVER swap to YouTube!)
  return {
    originalUrl,
    normalizedUrl: fetched.finalUrl,
    playableUrl: fetched.finalUrl,
    embedUrl: fetched.finalUrl,
    directStreamUrl: null,
    streamType: 'embed',
    providerLabel: hostLabel,
    wallpaperUrl,
    title: pageTitle,
    description: pageDescription,
    year,
    resolvedFromPage: true,
    foundPlayerInPage: inputIsPlayer,
    message: `Loaded exact link from ${hostLabel} in the web player.`,
  };
}
