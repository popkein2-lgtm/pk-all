import { useEffect, useRef, useState } from 'react';
import { apiFetch } from '../lib/api.ts';
import {
  ArrowSquareOut,
  Basketball,
  CheckCircle,
  Fire,
  FlagCheckered,
  GameController,
  House,
  Newspaper,
  PersonSimpleRun,
  Play,
  ShareNetwork,
  ShoppingBag,
  ShoppingCart,
  SoccerBall,
  TennisBall,
  Trash,
  Trophy,
  VideoCamera,
  Volleyball,
} from '@phosphor-icons/react';
import {
  FAVICON_EMBLEM_URL,
  GAMING_CITY_IMG,
  HERO_TRAILER_IMG,
  MUSIC_ARTIST_IMG,
  SPORTS_STADIUM_IMG,
} from '../data/seedData.ts';
import { formatLocalPrice, getCountryBilling } from '../utils/billing.ts';
import { WatermarkPlayer } from '../components/WatermarkPlayer.tsx';
import { PK_TRANSPARENT_WATERMARK_SVG, PkBrandLogo } from '../components/PkAiLogo.tsx';
import { isUploadedMedia, recordWatchSignal } from '../utils/watchBot.ts';
import {
  detectVideoLink,
  type VideoLinkInfo,
} from '../utils/videoLinks.ts';
import type { MediaItem, PageId, UserProfile } from '../types/pkall.ts';

interface SubPageProps {
  user: UserProfile;
  onNavigate: (page: PageId) => void;
}

interface SportsPageProps extends SubPageProps {
  media?: MediaItem[];
  onShareItem?: (item: MediaItem) => void;
}

interface GamingPageProps extends SubPageProps {
  media: MediaItem[];
  onOpenPremium: () => void;
  onShareItem?: (item: MediaItem) => void;
}

const GAME_CATALOG_FILTERS = [
  'All Games',
  'GTA VI',
  'DLS 2026',
  'GTA V',
  'EA Sports FC 26',
  'Fortnite',
  'Minecraft',
  'Call of Duty',
  'Gangstar Real',
  'Racing',
  'Free Fire',
] as const;

interface GamingDirectoryPayload {
  editionDate: string;
  gtaVi: {
    title: string;
    launchDate: string;
    platforms: string;
    ratingNotice: string;
    note: string;
    trailers: Array<{ label: string; date: string; type: string }>;
  };
  topGameTrailers: Array<{ rank: number; title: string; coverage: string; headline?: boolean }>;
  dlsPlayers: Array<{
    rank: number;
    name: string;
    position: string;
    country: string;
    ovr: number;
    speed: number;
    acceleration: number;
    shooting: number;
    control: number;
    passing: number;
    strength: number;
    note: string;
  }>;
  dlsFormations: Array<{
    formation: string;
    style: string;
    lineup: string;
    gamePlan: string;
  }>;
}

export function GamingPage({
  user,
  media,
  onNavigate,
  onOpenPremium,
  onShareItem,
}: GamingPageProps) {
  const gamingMedia = media.filter(
    (m) => m.kind === 'gaming' || m.category.toLowerCase() === 'gaming'
  );
  const [selectedGameFilter, setSelectedGameFilter] = useState<string>('All Games');
  const [selectedId, setSelectedId] = useState<string>(gamingMedia[0]?.id || '');
  const [directory, setDirectory] = useState<GamingDirectoryPayload | null>(null);
  const playerRef = useRef<HTMLElement | null>(null);

  useEffect(() => {
    let active = true;
    void apiFetch<GamingDirectoryPayload>('/api/hyperfocus/directory')
      .then((res) => {
        if (active && res?.dlsPlayers) setDirectory(res);
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, []);

  const filteredGames = gamingMedia.filter((m) => {
    if (selectedGameFilter === 'All Games') return true;
    const cat = m.category.toLowerCase();
    const title = m.title.toLowerCase();
    const target = selectedGameFilter.toLowerCase();
    return cat.includes(target) || title.includes(target);
  });

  const activeGame =
    filteredGames.find((m) => m.id === selectedId) ||
    filteredGames[0] ||
    gamingMedia[0] ||
    null;
  const isPremium = Boolean(user.premiumExpiresAt && user.premiumExpiresAt > Date.now());

  const handleSelectGameVideo = (item: MediaItem) => {
    recordWatchSignal(user.id, item, 'view');
    setSelectedId(item.id);
    playerRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  };

  return (
    <div className="min-h-screen bg-[#050806] pb-24">
      <header className="sticky top-0 z-30 border-b border-[#00FF66]/20 bg-[#050806]/92 backdrop-blur-md">
        <div className="mx-auto flex max-w-6xl items-center justify-between gap-4 px-4 py-2.5 sm:px-6">
          <div className="flex items-center gap-2.5 min-w-0">
            <PkBrandLogo
              className="animate-ring-beat h-9 w-9 rounded-xl border-2 border-[#00FF66] shadow-lg shadow-[#00FF66]/20"
              svgClassName="h-7 w-7"
            />
            <div className="min-w-0">
              <h1 className="font-display truncate text-base font-extrabold text-white sm:text-lg">
                <span className="pk-keyword-gradient">PK All</span> · <span className="pk-accent-2">Gaming</span> Hub
              </h1>
              <p className="truncate text-[11px] text-neutral-400">
                GTA VI Headline, DLS 2026 Scouting, EA Sports FC 26, Fortnite &amp; Top 15 Trailers
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={() => onNavigate('home')}
            className="flex shrink-0 items-center gap-1.5 rounded-xl border border-[#00FF66]/35 bg-[#00FF66]/10 px-3 py-1.5 text-xs font-bold text-[#00FF66] hover:bg-[#00FF66]/20"
          >
            <House size={15} weight="duotone" />
            <span>Home</span>
          </button>
        </div>

        <div className="no-scrollbar mx-auto flex max-w-6xl items-center gap-1.5 overflow-x-auto px-4 pb-2.5 sm:px-6">
          {GAME_CATALOG_FILTERS.map((gameName) => (
            <button
              key={gameName}
              type="button"
              onClick={() => {
                setSelectedGameFilter(gameName);
                const firstMatch = gamingMedia.find(
                  (m) =>
                    gameName === 'All Games' ||
                    m.category.toLowerCase().includes(gameName.toLowerCase()) ||
                    m.title.toLowerCase().includes(gameName.toLowerCase())
                );
                if (firstMatch) setSelectedId(firstMatch.id);
              }}
              className={`whitespace-nowrap shrink-0 rounded-xl px-3 py-1.5 text-xs font-semibold transition-colors ${
                selectedGameFilter === gameName
                  ? 'bg-[#00FF66] text-[#050806]'
                  : 'border border-white/10 bg-[#0B110D] text-neutral-300 hover:border-[#00FF66]/40 hover:text-white'
              }`}
            >
              {gameName}
            </button>
          ))}
        </div>
      </header>

      <main className="mx-auto max-w-6xl space-y-6 px-4 pt-5 sm:px-6">
        {activeGame ? (
          <section ref={playerRef} className="space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <GameController size={17} weight="duotone" className="text-[#00FF66]" />
                <h2 className="font-display text-sm font-bold text-white sm:text-base">
                  Now Playing: {activeGame.category}
                </h2>
              </div>
              <span className="text-[11px] text-neutral-400">
                {filteredGames.length} game videos ready
              </span>
            </div>

            <WatermarkPlayer
              mediaId={activeGame.id}
              title={activeGame.title}
              subtitle={activeGame.subtitle || activeGame.description}
              thumbnailUrl={activeGame.thumbnailUrl}
              mediaUrl={activeGame.mediaUrl}
              embedUrlOverride={activeGame.embedUrl}
              streamTypeOverride={activeGame.streamType}
              qualityBadge={activeGame.qualityBadge || '8K'}
              isPremium={isPremium}
              alwaysWatermark={isUploadedMedia(activeGame)}
              autoPlay
              onRequestPremium={onOpenPremium}
              onShare={onShareItem ? () => onShareItem(activeGame) : undefined}
              onPlayTracked={() => recordWatchSignal(user.id, activeGame, 'view')}
              onDownloadTracked={() => recordWatchSignal(user.id, activeGame, 'download')}
            />
          </section>
        ) : null}

        <section className="space-y-3">
          <div className="flex items-center justify-between">
            <h2 className="font-display text-sm font-bold text-white sm:text-base">
              All Game Videos ({filteredGames.length})
            </h2>
            {selectedGameFilter !== 'All Games' ? (
              <button
                type="button"
                onClick={() => setSelectedGameFilter('All Games')}
                className="text-xs font-semibold text-[#00FF66] hover:underline"
              >
                Show All Games
              </button>
            ) : null}
          </div>

          {directory && (selectedGameFilter === 'All Games' || selectedGameFilter === 'GTA VI') ? (
            <section className="rounded-2xl border border-[#00FF66]/35 bg-[#0B110D] p-4 sm:p-5">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div className="space-y-1">
                  <p className="inline-flex items-center gap-1.5 text-[10px] font-bold uppercase tracking-wider">
                    <Fire size={13} weight="fill" className="text-[#00FF66]" />
                    <span className="pk-keyword-gradient">Headline Game Feature</span>
                  </p>
                  <h3 className="font-display text-lg font-extrabold text-white sm:text-xl">
                    {directory.gtaVi.title}
                  </h3>
                  <p className="text-xs text-neutral-300">{directory.gtaVi.note}</p>
                </div>
                <div className="flex flex-wrap gap-1.5 text-[10px] font-bold">
                  <span className="pk-accent-2-chip rounded-lg border px-2.5 py-1">
                    {directory.gtaVi.platforms}
                  </span>
                  <span className="rounded-lg border border-amber-400/40 bg-amber-400/10 px-2.5 py-1 text-amber-300">
                    {directory.gtaVi.ratingNotice}
                  </span>
                </div>
              </div>
              <div className="mt-3 grid grid-cols-2 gap-2 sm:grid-cols-4">
                {directory.gtaVi.trailers.map((tr) => (
                  <div
                    key={tr.label}
                    className="rounded-xl border border-white/10 bg-[#050806] p-2.5"
                  >
                    <p className="text-xs font-bold text-white">{tr.label}</p>
                    <p className="mt-0.5 text-[10px] text-[#00FF66]">{tr.type}</p>
                    <p className="text-[10px] text-neutral-400">{tr.date}</p>
                  </div>
                ))}
              </div>
            </section>
          ) : null}

          {directory && (selectedGameFilter === 'All Games' || selectedGameFilter === 'DLS 2026') ? (
            <section className="space-y-3 rounded-2xl border border-white/10 bg-[#0B110D] p-4 sm:p-5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h3 className="font-display text-sm font-bold text-white sm:text-base">
                    <span className="pk-keyword-gradient">DLS 2026</span> · Top 10 Players &amp; <span className="pk-accent-2">Scouting</span>
                  </h3>
                  <p className="text-[11px] text-neutral-400">
                    Edition {directory.editionDate} · Standard &amp; snapshot scouting reference
                  </p>
                </div>
              </div>
              <div className="overflow-x-auto">
                <table className="w-full min-w-[640px] text-left text-xs">
                  <thead>
                    <tr className="border-b border-white/10 text-[10px] uppercase tracking-wider text-neutral-400">
                      <th className="py-2 pr-2">#</th>
                      <th className="py-2 pr-2">Player</th>
                      <th className="py-2 pr-2">Pos</th>
                      <th className="py-2 pr-2">Country</th>
                      <th className="py-2 pr-2 text-[#00FF66]">OVR</th>
                      <th className="py-2 pr-2">SPD</th>
                      <th className="py-2 pr-2">ACC</th>
                      <th className="py-2 pr-2">SHO</th>
                      <th className="py-2 pr-2">CON</th>
                      <th className="py-2 pr-2">PAS</th>
                      <th className="py-2">STR</th>
                    </tr>
                  </thead>
                  <tbody>
                    {directory.dlsPlayers.map((p) => (
                      <tr key={p.rank} className="border-b border-white/5 text-neutral-200 hover:bg-white/5">
                        <td className="font-mono-tabular py-2 pr-2 text-neutral-400">{p.rank}</td>
                        <td className="py-2 pr-2 font-semibold text-white">{p.name}</td>
                        <td className="py-2 pr-2 text-[#00FF66] font-bold">{p.position}</td>
                        <td className="py-2 pr-2 text-neutral-300">{p.country}</td>
                        <td className="font-mono-tabular py-2 pr-2 font-extrabold text-[#00FF66]">{p.ovr}</td>
                        <td className="font-mono-tabular py-2 pr-2">{p.speed}</td>
                        <td className="font-mono-tabular py-2 pr-2">{p.acceleration}</td>
                        <td className="font-mono-tabular py-2 pr-2">{p.shooting || '—'}</td>
                        <td className="font-mono-tabular py-2 pr-2">{p.control}</td>
                        <td className="font-mono-tabular py-2 pr-2">{p.passing}</td>
                        <td className="font-mono-tabular py-2">{p.strength}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <div className="grid gap-2.5 sm:grid-cols-3">
                {directory.dlsFormations.map((f) => (
                  <div key={f.formation} className="rounded-xl border border-white/10 bg-[#050806] p-3">
                    <p className="font-display text-xs font-bold text-white">
                      <span className="pk-keyword-gradient">{f.formation}</span> · {f.style}
                    </p>
                    <p className="mt-1 text-[11px] leading-relaxed text-neutral-300">{f.lineup}</p>
                    <p className="mt-1 text-[10px] text-neutral-400">{f.gamePlan}</p>
                  </div>
                ))}
              </div>
            </section>
          ) : null}

          <div className="grid gap-3.5 sm:grid-cols-2 lg:grid-cols-3">
            {filteredGames.map((game) => {
              const isPlaying = activeGame?.id === game.id;
              const isGtaVi =
                game.category === 'GTA VI' || /gta\s*(vi|6)/i.test(game.title);
              const showWm = (!isPremium || isUploadedMedia(game)) && !isGtaVi;
              return (
                <div
                  key={game.id}
                  className={`group overflow-hidden rounded-2xl border text-left transition-colors ${
                    isPlaying
                      ? 'border-[#00FF66] bg-[#00FF66]/10'
                      : 'border-white/10 bg-[#0B110D] hover:border-[#00FF66]/50'
                  }`}
                >
                  <button
                    type="button"
                    onClick={() => handleSelectGameVideo(game)}
                    className="relative block aspect-video w-full overflow-hidden text-left"
                  >
                    <img
                      src={game.thumbnailUrl}
                      alt={game.title}
                      referrerPolicy="no-referrer"
                      className="h-full w-full object-cover transition-transform duration-300 group-hover:scale-105"
                    />
                    <div className="absolute inset-0 bg-gradient-to-t from-black/90 via-black/25 to-transparent" />
                    {showWm ? (
                      <img
                        src={PK_TRANSPARENT_WATERMARK_SVG}
                        alt=""
                        className="pointer-events-none absolute right-2.5 top-2.5 h-5 w-5 object-contain drop-shadow-[0_1px_4px_rgba(0,0,0,0.85)]"
                      />
                    ) : null}
                    <span className="font-mono-tabular absolute left-2.5 top-2.5 rounded bg-black/75 px-1.5 py-0.5 text-[10px] font-bold text-[#00FF66]">
                      {game.category}
                    </span>
                    <span className="font-mono-tabular absolute bottom-2.5 right-2.5 rounded bg-black/75 px-1.5 py-0.5 text-[10px] font-semibold text-white">
                      {game.duration || '02:00'}
                    </span>
                  </button>
                  <div className="p-3.5">
                    <div className="flex items-start justify-between gap-2">
                      <h3 className="font-display line-clamp-1 text-xs font-bold text-white sm:text-sm">
                        {game.title}
                      </h3>
                      <div className="flex shrink-0 items-center gap-1.5">
                        {onShareItem ? (
                          <button
                            type="button"
                            onClick={() => onShareItem(game)}
                            aria-label={`Share ${game.title}`}
                            title={`Share ${game.title}`}
                            className="flex h-7 w-7 items-center justify-center rounded-lg border border-white/10 bg-[#050806] text-neutral-300 hover:border-[#00FF66]/45 hover:text-[#00FF66]"
                          >
                            <ShareNetwork size={13} weight="duotone" />
                          </button>
                        ) : null}
                        <button
                          type="button"
                          onClick={() => handleSelectGameVideo(game)}
                          aria-label={`Play ${game.title}`}
                          className="flex h-7 w-7 items-center justify-center rounded-lg bg-[#00FF66]/15 text-[#00FF66] hover:bg-[#00FF66] hover:text-[#050806]"
                        >
                          <Play size={13} weight="fill" />
                        </button>
                      </div>
                    </div>
                    <p className="mt-1 line-clamp-2 text-[11px] text-neutral-400">
                      {game.description}
                    </p>
                  </div>
                </div>
              );
            })}
          </div>
        </section>
      </main>
    </div>
  );
}

// Strict 11-character YouTube ID extractor & validator
function extractSafeYouTubeId(rawInput: string): string | null {
  const trimmed = rawInput.trim();
  if (/^[A-Za-z0-9_-]{11}$/.test(trimmed)) return trimmed;
  try {
    const parsed = new URL(trimmed);
    const host = parsed.hostname.toLowerCase();
    const allowedHosts = new Set([
      'youtu.be',
      'youtube.com',
      'www.youtube.com',
      'm.youtube.com',
      'youtube-nocookie.com',
      'www.youtube-nocookie.com',
    ]);
    if (!allowedHosts.has(host)) return null;
    let candidate = '';
    if (host === 'youtu.be') {
      candidate = parsed.pathname.split('/').filter(Boolean)[0] || '';
    } else if (parsed.pathname.startsWith('/embed/') || parsed.pathname.startsWith('/shorts/')) {
      candidate = parsed.pathname.split('/').filter(Boolean)[1] || '';
    } else {
      candidate = parsed.searchParams.get('v') || '';
    }
    return /^[A-Za-z0-9_-]{11}$/.test(candidate) ? candidate : null;
  } catch {
    return null;
  }
}

const LIVE_SCORES = [
  { league: 'Rwanda Premier League', home: 'APR FC', away: 'Rayon Sports', score: '2 - 1', status: 'LIVE 78’' },
  { league: 'Premier League', home: 'Man City', away: 'Liverpool', score: '2 - 1', status: 'LIVE 64’' },
  { league: 'NBA', home: 'Lakers', away: 'Warriors', score: '98 - 102', status: 'Q4 03:18' },
];

const TOP_STORIES = [
  {
    tag: 'CHAMPIONS LEAGUE',
    title: 'Quarterfinals Highlights & Full Agasobanuyekeinnow Analysis',
    desc: 'Watch tactical breakdowns narrated in Kinyarwanda and multilingual matchday clips.',
  },
  {
    tag: 'BK ARENA · KIGALI',
    title: 'Basketball Africa League Playoffs Tip Off This Weekend',
    desc: 'All Kigali Arena fixtures, scores, and player highlights streaming across PK All Sports.',
  },
];

const HIGHLIGHT_CATEGORIES = [
  { title: 'Football Highlights', desc: 'Goals, skills, saves and full match recaps.', tag: 'Football', query: 'football+soccer+match+highlights', icon: 'soccer' as const },
  { title: 'Basketball Highlights', desc: 'Dunks, three-pointers and top NBA/BAL plays.', tag: 'Basketball', query: 'basketball+game+highlights', icon: 'basketball' as const },
  { title: 'Tennis Highlights', desc: 'Rallies, winning shots and Grand Slam moments.', tag: 'Tennis', query: 'tennis+match+highlights', icon: 'tennis' as const },
  { title: 'Rugby Highlights', desc: 'Tries, tackles and big international moments.', tag: 'Rugby', query: 'rugby+match+highlights', icon: 'rugby' as const },
  { title: 'Motorsport Highlights', desc: 'Race starts, overtakes and photo finishes.', tag: 'Motorsport', query: 'formula+1+race+highlights', icon: 'motor' as const },
  { title: 'Volleyball Highlights', desc: 'Powerful serves, blocks and championship rallies.', tag: 'Volleyball', query: 'volleyball+match+highlights', icon: 'volleyball' as const },
  { title: 'Athletics Highlights', desc: 'Sprints, distance races and field events.', tag: 'Athletics', query: 'athletics+track+and+field+highlights', icon: 'athletics' as const },
];

function renderSportIcon(icon: (typeof HIGHLIGHT_CATEGORIES)[number]['icon']) {
  switch (icon) {
    case 'soccer':
      return <SoccerBall size={22} weight="duotone" className="text-[#00FF66]" />;
    case 'basketball':
      return <Basketball size={22} weight="duotone" className="text-orange-400" />;
    case 'tennis':
      return <TennisBall size={22} weight="duotone" className="text-lime-400" />;
    case 'rugby':
      return <Trophy size={22} weight="duotone" className="text-cyan-400" />;
    case 'motor':
      return <FlagCheckered size={22} weight="duotone" className="text-red-400" />;
    case 'volleyball':
      return <Volleyball size={22} weight="duotone" className="text-purple-400" />;
    case 'athletics':
      return <PersonSimpleRun size={22} weight="duotone" className="text-amber-400" />;
  }
}

const PLAYER_PROFILES = [
  {
    name: 'Achraf Hakimi',
    sport: 'Football · Morocco',
    club: 'CAF Story · Right Back',
    stat: '11 Goals · 2026 Form',
    img: SPORTS_STADIUM_IMG,
    url: 'https://www.cafonline.com/news/achraf-hakimi-and-temwa-chawinga-crowned-african-players-of-the-year-at-a-star-studded-2026-caf-awards-ceremony-in-lagos/',
  },
  {
    name: 'Temwa Chawinga',
    sport: 'Football · Malawi',
    club: 'KC Current · Forward',
    stat: '2026 Golden Boot Leader',
    img: HERO_TRAILER_IMG,
    url: 'https://www.kansascitycurrent.com/team/temwa-chawinga',
  },
  {
    name: 'Elena Rybakina',
    sport: 'Tennis · Kazakhstan',
    club: 'WTA Official · World No. 1',
    stat: '204 km/h Top Serve',
    img: MUSIC_ARTIST_IMG,
    url: 'https://www.wtatennis.com/players/324166/elena-rybakina',
  },
  {
    name: 'Luka Dončić',
    sport: 'Basketball · Slovenia',
    club: 'NBA Official · Guard',
    stat: '33.4 PPG · 9.6 APG',
    img: GAMING_CITY_IMG,
    url: 'https://www.nba.com/player/1629029/luka-doncic',
  },
];

const SPORTS_NEWS_ARTICLES = [
  {
    tag: 'AFRICAN FOOTBALL · 2 DEC 2026',
    title: 'Hakimi and Chawinga named African Players of the Year',
    desc: 'CAF announced the 2026 men’s and women’s award winners at its ceremony in Lagos.',
    cta: 'Read CAF story',
    url: 'https://www.cafonline.com/news/achraf-hakimi-and-temwa-chawinga-crowned-african-players-of-the-year-at-a-star-studded-2026-caf-awards-ceremony-in-lagos/',
  },
  {
    tag: 'TENNIS · 15 DEC 2026',
    title: 'Elena Rybakina named WTA Player of the Year',
    desc: 'Reuters reports on Rybakina’s standout season and rise to world No. 1.',
    cta: 'Read sports report',
    url: 'https://www.devdiscourse.com/article/international/4021273-reuters-sports-news-summary',
  },
  {
    tag: 'BASKETBALL · 13 DEC 2026',
    title: 'NBA Cup final and player highlights',
    desc: 'Catch up on the Celtics’ NBA Cup win and standout player moments.',
    cta: 'Read highlights roundup',
    url: 'https://www.sportsunc.com/2026-12-13/',
  },
  {
    tag: 'PLAYER PROFILE',
    title: 'Temwa Chawinga: Kansas City Current profile',
    desc: 'Player biography, season statistics and career achievements from her club.',
    cta: 'View player profile',
    url: 'https://www.kansascitycurrent.com/team/temwa-chawinga',
  },
];

const SPORTS_NEWS_OUTLETS = [
  { name: 'FIFA Matchday Wire', desc: 'African qualifiers, Club World Cup & tactical spotlights', url: 'https://www.fifa.com/fifaplus/en/news' },
  { name: 'BAL Africa Basketball', desc: 'Rwanda Kigali Arena fixtures, rosters & BAL standings', url: 'https://bal.nba.com' },
  { name: 'BBC Sport Africa', desc: 'Live breaking football, athletics & boxing dispatches', url: 'https://www.bbc.com/sport/africa' },
  { name: 'ESPN Global Sports', desc: 'NBA, Formula 1, Tennis & European Champions coverage', url: 'https://www.espn.com' },
];

export function SportsPage({ user, media = [], onShareItem, onNavigate }: SportsPageProps) {
  const [ytInput, setYtInput] = useState('');
  const [highlightLink, setHighlightLink] = useState<VideoLinkInfo | null>(null);
  const [ytError, setYtError] = useState('');
  const [sportFilter, setSportFilter] = useState<string>('All Sports');
  const [selectedHighlightId, setSelectedHighlightId] = useState<string | null>(null);
  const playerBoxRef = useRef<HTMLDivElement | null>(null);
  const isPremium = Boolean(user.premiumExpiresAt && user.premiumExpiresAt > Date.now());

  const liveSportsNews = media.filter(
    (m) => m.kind === 'news' && m.category.toLowerCase().includes('sports')
  );

  const sportHighlightVideos = media.filter((m) => m.kind === 'sports_player');
  const availableSports = [
    'All Sports',
    ...Array.from(
      new Set(
        sportHighlightVideos
          .map((m) => (m.category || 'Sports Highlights').trim())
          .filter(Boolean)
      )
    ),
  ];
  const filteredSportHighlights =
    sportFilter === 'All Sports'
      ? sportHighlightVideos
      : sportHighlightVideos.filter(
          (m) => (m.category || '').toLowerCase() === sportFilter.toLowerCase()
        );
  const activeSportHighlight =
    filteredSportHighlights.find((m) => m.id === selectedHighlightId) ||
    filteredSportHighlights[0] ||
    null;

  const handleLoadHighlight = (e: React.FormEvent) => {
    e.preventDefault();
    const raw = ytInput.trim();
    const ytId = extractSafeYouTubeId(raw);
    const normalized =
      ytId && !/^https?:\/\//i.test(raw)
        ? `https://www.youtube.com/watch?v=${ytId}`
        : raw;
    const detected = detectVideoLink(normalized);
    if (!detected || (!detected.embedUrl && !detected.directStreamUrl)) {
      setYtError('Enter a valid video link (YouTube, Vimeo, Dailymotion, TikTok, Instagram, Facebook, Streamable, MP4...) or 11-character YouTube ID.');
      return;
    }
    setYtError('');
    setSelectedHighlightId(null);
    setHighlightLink(detected);
  };

  return (
    <div className="min-h-screen bg-[#050806] pb-24">
      <header className="sticky top-0 z-30 border-b border-[#00FF66]/20 bg-[#050806]/92 backdrop-blur-md">
        <div className="mx-auto flex max-w-6xl items-center justify-between gap-4 px-4 py-2.5 sm:px-6">
          <div className="flex items-center gap-2.5 min-w-0">
            <PkBrandLogo
              className="animate-ring-beat h-9 w-9 rounded-xl border-2 border-[#00FF66] shadow-lg shadow-[#00FF66]/20"
              svgClassName="h-7 w-7"
            />
            <div className="min-w-0">
              <h1 className="font-display truncate text-base font-extrabold text-white sm:text-lg">
                <span className="text-[#00FF66]">P</span>K Al<span className="text-[#00FF66]">l</span> · World <span className="text-[#00FF66]">Sports</span>
              </h1>
              <p className="truncate text-[11px] text-neutral-400">
                Live Scores, Embedded Highlights, Player Profiles &amp; Global News
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={() => onNavigate('home')}
            className="flex shrink-0 items-center gap-1.5 rounded-xl border border-[#00FF66]/35 bg-[#00FF66]/10 px-3 py-1.5 text-xs font-bold text-[#00FF66] hover:bg-[#00FF66]/20"
          >
            <House size={15} weight="duotone" />
            <span>Home</span>
          </button>
        </div>
      </header>

      <main className="mx-auto max-w-6xl space-y-8 px-4 pt-5 sm:px-6">
        {/* Live Scores + Top Stories */}
        <section className="grid gap-4 lg:grid-cols-12">
          <div className="space-y-3 lg:col-span-7">
            <div className="flex items-center justify-between">
              <h2 className="font-display text-base font-bold text-white">Live Match Center</h2>
              <span className="text-xs font-semibold text-[#00FF66]">Matchday Live</span>
            </div>
            <div className="grid gap-3 sm:grid-cols-3 lg:grid-cols-1">
              {LIVE_SCORES.map((m) => (
                <div
                  key={m.home + m.away}
                  className="rounded-2xl border border-[#00FF66]/25 bg-[#0B110D] p-4"
                >
                  <div className="flex items-center justify-between text-[11px]">
                    <span className="text-neutral-400">{m.league}</span>
                    <span className="font-mono-tabular font-bold text-red-400">{m.status}</span>
                  </div>
                  <div className="mt-2.5 flex items-center justify-between gap-2">
                    <span className="text-sm font-bold text-white">{m.home}</span>
                    <span className="font-mono-tabular rounded-lg border border-[#00FF66]/35 bg-[#00FF66]/10 px-2.5 py-1 text-sm font-extrabold text-[#00FF66]">
                      {m.score}
                    </span>
                    <span className="text-sm font-bold text-white text-right">{m.away}</span>
                  </div>
                </div>
              ))}
            </div>
          </div>

          <div className="space-y-3 lg:col-span-5">
            <div className="flex items-center gap-2">
              <Fire size={18} weight="duotone" className="text-[#00FF66]" />
              <h2 className="font-display text-base font-bold text-white">Top Stories</h2>
            </div>
            <div className="space-y-3">
              {TOP_STORIES.map((story) => (
                <div
                  key={story.tag}
                  className="rounded-2xl border border-white/10 bg-[#0B110D] p-4"
                >
                  <span className="text-[11px] font-bold uppercase tracking-wider text-[#00FF66]">
                    {story.tag}
                  </span>
                  <h3 className="mt-1 font-display text-sm font-bold text-white">{story.title}</h3>
                  <p className="mt-1 text-xs text-neutral-400">{story.desc}</p>
                </div>
              ))}
            </div>
          </div>
        </section>

        {/* Watch Highlights Here (Validated YouTube Embed) */}
        <section className="rounded-3xl border border-[#00FF66]/25 bg-[#0B110D] p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2.5">
              <VideoCamera size={20} weight="duotone" className="text-[#00FF66]" />
              <div>
                <h2 className="font-display text-lg font-bold text-white">
                  Watch Highlights Here
                </h2>
                <p className="text-xs text-neutral-400">
                  Paste any public match highlight link (YouTube, Vimeo, Dailymotion, TikTok, Instagram, Facebook, Streamable, MP4...) to stream inside PK All
                </p>
              </div>
            </div>
          </div>

          <form onSubmit={handleLoadHighlight} className="flex flex-wrap items-center gap-2">
            <input
              type="text"
              value={ytInput}
              onChange={(e) => setYtInput(e.target.value)}
              placeholder="Paste any video link (YouTube, Vimeo, TikTok, Dailymotion, MP4...) or YouTube ID"
              className="min-h-[44px] min-w-[220px] flex-1 rounded-xl border border-white/15 bg-[#050806] px-3.5 py-2.5 text-sm text-white outline-none focus:border-[#00FF66]"
            />
            <button
              type="submit"
              className="flex min-h-[44px] items-center gap-1.5 rounded-xl bg-[#00FF66] px-4 py-2.5 text-xs font-bold text-[#050806] hover:bg-[#00E676]"
            >
              <Play size={15} weight="fill" />
              Play Highlight
            </button>
          </form>

          {ytError ? (
            <p className="text-xs text-red-400">{ytError}</p>
          ) : null}

          <div ref={playerBoxRef}>
            {highlightLink ? (
              <WatermarkPlayer
                mediaId={`sports-highlight-${highlightLink.videoId || highlightLink.normalizedUrl}`}
                title={`PK All Sports Highlight · ${highlightLink.label}`}
                subtitle="Clean In-App Cinema Stream"
                thumbnailUrl={highlightLink.autoPosterUrl || SPORTS_STADIUM_IMG}
                mediaUrl={highlightLink.normalizedUrl}
                qualityBadge="LIVE HD"
                isPremium={isPremium}
                autoPlay
                onRequestPremium={() => onNavigate('home')}
              />
            ) : activeSportHighlight ? (
              <WatermarkPlayer
                mediaId={activeSportHighlight.id}
                title={activeSportHighlight.title}
                subtitle={activeSportHighlight.description}
                thumbnailUrl={activeSportHighlight.thumbnailUrl || SPORTS_STADIUM_IMG}
                mediaUrl={activeSportHighlight.mediaUrl}
                embedUrlOverride={activeSportHighlight.embedUrl}
                streamTypeOverride={activeSportHighlight.streamType}
                downloadUrl={activeSportHighlight.downloadUrl}
                qualityBadge={activeSportHighlight.qualityBadge || 'LIVE HD'}
                isPremium={isPremium}
                alwaysWatermark={isUploadedMedia(activeSportHighlight)}
                autoPlay
                onRequestPremium={() => onNavigate('home')}
                onShare={onShareItem ? () => onShareItem(activeSportHighlight) : undefined}
                onPlayTracked={() => recordWatchSignal(user.id, activeSportHighlight, 'view')}
                onDownloadTracked={() => recordWatchSignal(user.id, activeSportHighlight, 'download')}
              />
            ) : (
              <div className="relative overflow-hidden rounded-2xl border border-white/10 bg-[#050806]">
                <img
                  src={SPORTS_STADIUM_IMG}
                  alt="Stadium Highlights"
                  referrerPolicy="no-referrer"
                  className="h-52 w-full object-cover opacity-60"
                />
                <div className="absolute inset-0 flex flex-col items-center justify-center bg-black/45 p-4 text-center">
                  <p className="font-display text-base font-bold text-white">
                    Instant Match Highlight Cinema
                  </p>
                  <p className="mt-1 max-w-md text-xs text-neutral-300">
                    Choose a sport below to watch highlights right inside PK All, or paste any public highlight link above.
                  </p>
                </div>
              </div>
            )}
          </div>

          {/* Synced Multi-Sport Highlights Library */}
          {sportHighlightVideos.length > 0 ? (
            <div className="space-y-3 pt-2">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h3 className="font-display text-sm font-bold text-white sm:text-base">
                  Highlights of Different Sports ({filteredSportHighlights.length})
                </h3>
                <div className="no-scrollbar flex max-w-full items-center gap-1.5 overflow-x-auto pb-1">
                  {availableSports.map((sport) => (
                    <button
                      key={sport}
                      type="button"
                      onClick={() => {
                        setSportFilter(sport);
                        setHighlightLink(null);
                        const match =
                          sport === 'All Sports'
                            ? sportHighlightVideos[0]
                            : sportHighlightVideos.find(
                                (m) => (m.category || '').toLowerCase() === sport.toLowerCase()
                              );
                        if (match) setSelectedHighlightId(match.id);
                      }}
                      className={`whitespace-nowrap shrink-0 rounded-xl px-2.5 py-1 text-[11px] font-semibold transition-colors ${
                        sportFilter === sport
                          ? 'bg-[#00FF66] text-[#050806]'
                          : 'border border-white/10 bg-[#050806] text-neutral-300 hover:border-[#00FF66]/45 hover:text-white'
                      }`}
                    >
                      {sport}
                    </button>
                  ))}
                </div>
              </div>

              <div className="grid gap-3.5 sm:grid-cols-2 lg:grid-cols-3">
                {filteredSportHighlights.map((clip) => {
                  const isActive = !highlightLink && activeSportHighlight?.id === clip.id;
                  const showClipWm = !isPremium || isUploadedMedia(clip);
                  return (
                    <div
                      key={clip.id}
                      className={`group overflow-hidden rounded-2xl border transition-colors ${
                        isActive
                          ? 'border-[#00FF66] bg-[#00FF66]/10'
                          : 'border-white/10 bg-[#050806] hover:border-[#00FF66]/50'
                      }`}
                    >
                      <button
                        type="button"
                        onClick={() => {
                          setHighlightLink(null);
                          setSelectedHighlightId(clip.id);
                          recordWatchSignal(user.id, clip, 'view');
                          playerBoxRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' });
                        }}
                        className="relative block aspect-video w-full overflow-hidden text-left"
                      >
                        <img
                          src={clip.thumbnailUrl || SPORTS_STADIUM_IMG}
                          alt={clip.title}
                          referrerPolicy="no-referrer"
                          className="h-full w-full object-cover transition-transform duration-300 group-hover:scale-105"
                        />
                        <div className="absolute inset-0 bg-gradient-to-t from-black/90 via-black/25 to-transparent" />
                        {showClipWm ? (
                          <img
                            src={PK_TRANSPARENT_WATERMARK_SVG}
                            alt=""
                            className="pointer-events-none absolute right-2.5 top-2.5 h-5 w-5 object-contain drop-shadow-[0_1px_4px_rgba(0,0,0,0.85)]"
                          />
                        ) : null}
                        <span className="font-mono-tabular absolute left-2.5 top-2.5 rounded bg-black/75 px-1.5 py-0.5 text-[10px] font-bold text-[#00FF66]">
                          {clip.category || 'Sports'}
                        </span>
                        <span className="font-mono-tabular absolute bottom-2.5 right-2.5 rounded bg-black/75 px-1.5 py-0.5 text-[10px] font-semibold text-white">
                          {clip.duration || '04:00'}
                        </span>
                      </button>
                      <div className="flex items-start justify-between gap-2 p-3">
                        <div className="min-w-0">
                          <h4 className="font-display line-clamp-1 text-xs font-bold text-white sm:text-sm">
                            {clip.title}
                          </h4>
                          <p className="mt-0.5 line-clamp-1 text-[11px] text-neutral-400">
                            {clip.year} · {clip.qualityBadge || 'LIVE HD'}
                          </p>
                        </div>
                        <div className="flex shrink-0 items-center gap-1.5">
                          {onShareItem ? (
                            <button
                              type="button"
                              onClick={() => onShareItem(clip)}
                              aria-label={`Share ${clip.title}`}
                              title={`Share ${clip.title}`}
                              className="flex h-7 w-7 items-center justify-center rounded-lg border border-white/10 bg-[#0B110D] text-neutral-300 hover:border-[#00FF66]/45 hover:text-[#00FF66]"
                            >
                              <ShareNetwork size={13} weight="duotone" />
                            </button>
                          ) : null}
                          <button
                            type="button"
                            onClick={() => {
                              setHighlightLink(null);
                              setSelectedHighlightId(clip.id);
                              recordWatchSignal(user.id, clip, 'view');
                              playerBoxRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' });
                            }}
                            aria-label={`Play ${clip.title}`}
                            className="flex h-7 w-7 items-center justify-center rounded-lg bg-[#00FF66] text-[#050806]"
                          >
                            <Play size={12} weight="fill" />
                          </button>
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          ) : null}

          {/* All 7 Sport Highlight Categories (incl. Volleyball) */}
          <div className="grid gap-3 pt-1 sm:grid-cols-2 lg:grid-cols-3">
            {HIGHLIGHT_CATEGORIES.map((cat) => (
              <a
                key={cat.title}
                href={`https://www.youtube.com/results?search_query=${cat.query}`}
                target="_blank"
                rel="noopener noreferrer"
                className="flex items-start justify-between gap-3 rounded-2xl border border-white/10 bg-[#050806] p-4 transition-colors hover:border-[#00FF66]/45"
              >
                <div className="flex items-start gap-3">
                  <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-white/10 bg-[#0B110D]">
                    {renderSportIcon(cat.icon)}
                  </div>
                  <div>
                    <span className="text-[11px] font-bold text-[#00FF66]">{cat.tag}</span>
                    <p className="font-display text-sm font-bold text-white">{cat.title}</p>
                    <p className="mt-0.5 text-xs text-neutral-400">{cat.desc}</p>
                  </div>
                </div>
                <ArrowSquareOut size={16} weight="duotone" className="shrink-0 text-neutral-400" />
              </a>
            ))}
          </div>
        </section>

        {/* Player Photos & Profiles */}
        <section className="space-y-3">
          <h2 className="font-display text-lg font-bold text-white">
            Featured Athletes &amp; Player Profiles
          </h2>
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            {PLAYER_PROFILES.map((p) => (
              <a
                key={p.name}
                href={p.url}
                target="_blank"
                rel="noopener noreferrer"
                className="group overflow-hidden rounded-2xl border border-white/10 bg-[#0B110D] transition-colors hover:border-[#00FF66]/45"
              >
                <div className="relative h-40 overflow-hidden">
                  <img
                    src={p.img}
                    alt={p.name}
                    referrerPolicy="no-referrer"
                    className="h-full w-full object-cover transition-transform duration-300 group-hover:scale-105"
                  />
                  <div className="absolute inset-0 bg-gradient-to-t from-black/85 via-black/25 to-transparent" />
                  <span className="absolute bottom-2 left-3 text-xs font-bold text-[#00FF66]">
                    {p.club}
                  </span>
                </div>
                <div className="p-3.5">
                  <p className="font-display text-sm font-bold text-white">{p.name}</p>
                  <p className="text-xs text-neutral-400">{p.sport}</p>
                  <p className="mt-1.5 text-[11px] font-medium text-[#00FF66]">{p.stat}</p>
                </div>
              </a>
            ))}
          </div>
        </section>

        {/* Cited 2026 Sports & Player News + Official Wires */}
        <section className="space-y-4">
          <div className="flex items-center gap-2">
            <Newspaper size={18} weight="duotone" className="text-[#00FF66]" />
            <h2 className="font-display text-lg font-bold text-white">
              Sports &amp; Player News
            </h2>
          </div>

          <div className="grid gap-3 md:grid-cols-2">
            {liveSportsNews.slice(0, 4).map((item) => (
              <div
                key={item.id}
                className="flex flex-col justify-between rounded-2xl border border-[#00FF66]/25 bg-[#0B110D] p-4"
              >
                <div>
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[10px] font-bold uppercase tracking-wider text-[#00FF66]">
                      {item.category} · LIVE 3H DESK
                    </span>
                    <span className="font-mono-tabular text-[10px] text-neutral-400">
                      {new Date(item.createdAt).toLocaleTimeString([], {
                        hour: '2-digit',
                        minute: '2-digit',
                      })}
                    </span>
                  </div>
                  <h3 className="mt-1.5 font-display text-sm font-bold text-white">
                    {item.title}
                  </h3>
                  <p className="mt-1 text-xs text-neutral-400">{item.description}</p>
                </div>
                <div className="mt-3 flex items-center justify-between gap-2">
                  {item.externalUrl && !isUploadedMedia(item) ? (
                    <a
                      href={item.externalUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1 text-xs font-semibold text-[#00FF66] hover:underline"
                    >
                      Read live dispatch
                      <ArrowSquareOut size={14} weight="duotone" />
                    </a>
                  ) : (
                    <span className="text-[11px] font-semibold text-[#00FF66]">
                      In-app view only
                    </span>
                  )}
                  {onShareItem ? (
                    <button
                      type="button"
                      onClick={() => onShareItem(item)}
                      aria-label={`Share ${item.title}`}
                      title={`Share ${item.title}`}
                      className="flex h-7 w-7 items-center justify-center rounded-lg border border-white/10 bg-[#050806] text-neutral-300 hover:border-[#00FF66]/45 hover:text-[#00FF66]"
                    >
                      <ShareNetwork size={13} weight="duotone" />
                    </button>
                  ) : null}
                </div>
              </div>
            ))}
            {SPORTS_NEWS_ARTICLES.map((story) => (
              <a
                key={story.title}
                href={story.url}
                target="_blank"
                rel="noopener noreferrer"
                className="group flex flex-col justify-between rounded-2xl border border-white/10 bg-[#0B110D] p-4 transition-colors hover:border-[#00FF66]/45"
              >
                <div>
                  <span className="text-[10px] font-bold tracking-wider text-amber-300">
                    {story.tag}
                  </span>
                  <h3 className="mt-1.5 font-display text-sm font-bold text-white group-hover:text-[#00FF66]">
                    {story.title}
                  </h3>
                  <p className="mt-1 text-xs text-neutral-400">{story.desc}</p>
                </div>
                <span className="mt-3 inline-flex items-center gap-1 text-xs font-semibold text-[#00FF66]">
                  {story.cta}
                  <ArrowSquareOut size={14} weight="duotone" />
                </span>
              </a>
            ))}
          </div>

          <div className="grid gap-3 sm:grid-cols-2">
            {SPORTS_NEWS_OUTLETS.map((outlet) => (
              <a
                key={outlet.name}
                href={outlet.url}
                target="_blank"
                rel="noopener noreferrer"
                className="flex items-center justify-between gap-3 rounded-2xl border border-white/10 bg-[#0B110D] p-4 hover:border-[#00FF66]/45"
              >
                <div>
                  <p className="text-sm font-bold text-white">{outlet.name}</p>
                  <p className="mt-0.5 text-xs text-neutral-400">{outlet.desc}</p>
                </div>
                <ArrowSquareOut size={16} weight="duotone" className="shrink-0 text-[#00FF66]" />
              </a>
            ))}
          </div>
        </section>
      </main>
    </div>
  );
}

interface MarketItem {
  id: string;
  name: string;
  category: string;
  priceRwf: number;
  priceUsd: number;
  img: string;
  desc: string;
}

const MARKET_PRODUCTS: MarketItem[] = [
  {
    id: 'mk-1',
    name: 'Gaming Headset Pro 7.1',
    category: 'Audio Gear',
    priceRwf: 48000,
    priceUsd: 36,
    img: GAMING_CITY_IMG,
    desc: 'Low-latency wireless surround audio engineered for GTA-5 & mobile esports.',
  },
  {
    id: 'mk-2',
    name: 'PK ALL Cyber Smart Watch',
    category: 'Wearables',
    priceRwf: 65000,
    priceUsd: 49,
    img: FAVICON_EMBLEM_URL,
    desc: 'AMOLED emerald display with Kein Lite message alerts and fitness tracking.',
  },
  {
    id: 'mk-3',
    name: 'Neon Street Sneakers',
    category: 'Streetwear',
    priceRwf: 52000,
    priceUsd: 39,
    img: MUSIC_ARTIST_IMG,
    desc: 'Lightweight urban knit sneakers with subtle reflective lime accents.',
  },
  {
    id: 'mk-4',
    name: 'Creator Tech Backpack',
    category: 'Creator Kits',
    priceRwf: 42000,
    priceUsd: 32,
    img: HERO_TRAILER_IMG,
    desc: 'Weatherproof laptop & camera sling built for Kigali Reels creators.',
  },
];

export function MarketPage({ user, onNavigate }: SubPageProps) {
  const [cart, setCart] = useState<Array<{ item: MarketItem; qty: number }>>([]);
  const [orderNotice, setOrderNotice] = useState('');

  const addToCart = (item: MarketItem) => {
    setOrderNotice('');
    setCart((prev) => {
      const existing = prev.find((c) => c.item.id === item.id);
      if (existing) {
        return prev.map((c) => (c.item.id === item.id ? { ...c, qty: c.qty + 1 } : c));
      }
      return [...prev, { item, qty: 1 }];
    });
  };

  const removeFromCart = (id: string) => {
    setCart((prev) => prev.filter((c) => c.item.id !== id));
  };

  const totalCount = cart.reduce((acc, c) => acc + c.qty, 0);
  const totalRwf = cart.reduce((acc, c) => acc + c.item.priceRwf * c.qty, 0);
  const totalUsd = cart.reduce((acc, c) => acc + c.item.priceUsd * c.qty, 0);
  const billing = getCountryBilling(user);

  const handleCheckout = () => {
    if (cart.length === 0) return;
    setOrderNotice(
      `Order confirmed for ${user.username}! Total: ${formatLocalPrice(
        totalUsd,
        user,
        totalRwf
      )}. PK All dispatch will reach out via Kein Lite.`
    );
    setCart([]);
  };

  return (
    <div className="min-h-screen bg-[#050806] pb-24">
      <header className="sticky top-0 z-30 border-b border-[#00FF66]/20 bg-[#050806]/92 backdrop-blur-md">
        <div className="mx-auto flex max-w-6xl items-center justify-between gap-4 px-4 py-2.5 sm:px-6">
          <div className="flex items-center gap-2.5 min-w-0">
            <PkBrandLogo
              className="animate-ring-beat h-9 w-9 rounded-xl border-2 border-[#00FF66] shadow-lg shadow-[#00FF66]/20"
              svgClassName="h-7 w-7"
            />
            <div className="min-w-0">
              <h1 className="font-display truncate text-base font-extrabold text-white sm:text-lg">
                <span className="text-[#00FF66]">P</span>K Al<span className="text-[#00FF66]">l</span> · World <span className="text-[#00FF66]">Market</span>
              </h1>
              <p className="truncate text-[11px] text-neutral-400">
                {user.flag} {billing.currency} ({billing.symbol}) Creator &amp; Tech Store
              </p>
            </div>
          </div>

          <div className="flex shrink-0 items-center gap-2">
            <span className="font-mono-tabular flex items-center gap-1.5 rounded-xl border border-[#00FF66]/35 bg-[#00FF66]/10 px-2.5 py-1.5 text-xs font-bold text-[#00FF66]">
              <ShoppingCart size={14} weight="duotone" />
              Cart ({totalCount})
            </span>
            <button
              type="button"
              onClick={() => onNavigate('home')}
              className="flex items-center gap-1.5 rounded-xl border border-white/15 bg-[#0B110D] px-3 py-1.5 text-xs font-bold text-white hover:border-[#00FF66]/40"
            >
              <House size={15} weight="duotone" className="text-[#00FF66]" />
              <span>Home</span>
            </button>
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-6xl space-y-6 px-4 pt-5 sm:px-6">
        {orderNotice ? (
          <div className="flex items-center gap-2.5 rounded-2xl border border-[#00FF66]/45 bg-[#00FF66]/15 p-4 text-xs font-medium text-[#00FF66]">
            <CheckCircle size={18} weight="fill" className="shrink-0" />
            <span>{orderNotice}</span>
          </div>
        ) : null}

        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          {MARKET_PRODUCTS.map((item) => (
            <div
              key={item.id}
              className="flex flex-col justify-between overflow-hidden rounded-2xl border border-white/10 bg-[#0B110D]"
            >
              <div>
                <div className="relative aspect-[4/3] overflow-hidden">
                  <img
                    src={item.img}
                    alt={item.name}
                    referrerPolicy="no-referrer"
                    className="h-full w-full object-cover"
                  />
                  <span className="absolute left-2.5 top-2.5 rounded-lg bg-black/75 px-2 py-0.5 text-[10px] font-semibold text-[#00FF66]">
                    {item.category}
                  </span>
                </div>
                <div className="p-4">
                  <h2 className="font-display text-sm font-bold text-white">{item.name}</h2>
                  <p className="mt-1 text-xs leading-relaxed text-neutral-400">{item.desc}</p>
                </div>
              </div>
              <div className="flex items-center justify-between border-t border-white/10 px-4 py-3">
                <span className="font-mono-tabular text-sm font-extrabold text-[#00FF66]">
                  {formatLocalPrice(item.priceUsd, user, item.priceRwf)}
                </span>
                <button
                  type="button"
                  onClick={() => addToCart(item)}
                  className="rounded-xl bg-[#00FF66] px-3 py-1.5 text-xs font-bold text-[#050806] hover:bg-[#00E676]"
                >
                  Add to Cart
                </button>
              </div>
            </div>
          ))}
        </div>

        {cart.length > 0 ? (
          <section className="rounded-2xl border border-[#00FF66]/30 bg-[#0B110D] p-5 space-y-4">
            <h2 className="font-display text-base font-bold text-white">Your Basket</h2>
            <div className="space-y-2">
              {cart.map(({ item, qty }) => (
                <div
                  key={item.id}
                  className="flex items-center justify-between rounded-xl border border-white/10 bg-[#050806] px-3.5 py-2.5 text-xs"
                >
                  <div>
                    <p className="font-bold text-white">
                      {item.name} × {qty}
                    </p>
                    <p className="font-mono-tabular text-[#00FF66]">
                      {formatLocalPrice(item.priceUsd * qty, user, item.priceRwf * qty)}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => removeFromCart(item.id)}
                    aria-label={`Remove ${item.name}`}
                    className="rounded-lg p-1.5 text-neutral-400 hover:text-red-400"
                  >
                    <Trash size={15} weight="duotone" />
                  </button>
                </div>
              ))}
            </div>
            <div className="flex flex-wrap items-center justify-between gap-3 border-t border-white/10 pt-3">
              <p className="font-mono-tabular text-sm font-bold text-white">
                Total:{' '}
                <span className="text-[#00FF66]">
                  {formatLocalPrice(totalUsd, user, totalRwf)}
                </span>
              </p>
              <button
                type="button"
                onClick={handleCheckout}
                className="rounded-xl bg-[#00FF66] px-5 py-2.5 text-xs font-bold text-[#050806] hover:bg-[#00E676]"
              >
                Place Order Now
              </button>
            </div>
          </section>
        ) : null}
      </main>
    </div>
  );
}
