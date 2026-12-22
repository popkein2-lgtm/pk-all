import {
  BookmarkSimple,
  Check,
  Play,
  ShareNetwork,
  Sparkle,
} from '@phosphor-icons/react';
import { PK_TRANSPARENT_WATERMARK_SVG } from './PkAiLogo.tsx';
import type { MediaItem, UserProfile } from '../types/pkall.ts';
import {
  formatKindLabel,
  getRecommendedMedia,
  getTopPreferences,
  isUploadedMedia,
} from '../utils/watchBot.ts';

interface ForYouBotSectionProps {
  user: UserProfile;
  media: MediaItem[];
  isPremium: boolean;
  onWatch: (item: MediaItem) => void;
  onShare: (item: MediaItem) => void;
  onToggleWatchlist: (mediaId: string) => void;
}

export function ForYouBotSection({
  user,
  media,
  isPremium,
  onWatch,
  onShare,
  onToggleWatchlist,
}: ForYouBotSectionProps) {
  const picks = getRecommendedMedia(user, media, 6);
  const topPrefs = getTopPreferences(user, media, 4);
  const watchlistSet = new Set(user.watchlist || []);

  if (picks.length === 0) return null;

  return (
    <section
      aria-labelledby="smart-feed-heading"
      className="space-y-3.5 rounded-3xl border border-[#00FF66]/25 bg-gradient-to-br from-[#071910] via-[#0B110D] to-[#050806] p-4 sm:p-5"
    >
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2.5">
          <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-[#00FF66]/45 bg-[#00FF66]/15 text-[#00FF66]">
            <Sparkle size={20} weight="duotone" />
          </div>
          <div>
            <h2
              id="smart-feed-heading"
              className="flex items-center gap-1.5 font-display text-base font-bold text-white sm:text-lg"
            >
              <span>Picked For You</span>
              <Sparkle size={14} weight="fill" className="text-[#00FF66]" />
            </h2>
            <p className="text-[11px] text-neutral-400">
              Your Smart Feed adapts to what you watch, like, save, share, and download.
            </p>
          </div>
        </div>

        {topPrefs.length > 0 ? (
          <div className="flex flex-wrap items-center gap-1.5">
            {topPrefs.map((pref) => (
              <span
                key={pref.label}
                className="rounded-lg border border-[#00FF66]/30 bg-[#00FF66]/10 px-2 py-0.5 text-[10px] font-semibold text-[#00FF66]"
              >
                {pref.label}
              </span>
            ))}
          </div>
        ) : (
          <span className="text-[11px] font-medium text-[#00FF66]">
            Watch more to train your feed
          </span>
        )}
      </div>

      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
        {picks.map(({ item, reason }) => {
          const saved = watchlistSet.has(item.id);
          const showWatermark = (!isPremium || isUploadedMedia(item)) && !/gta\s*(vi|6)/i.test(item.title);

          return (
            <article
              key={`pick-${item.id}`}
              className="group flex flex-col overflow-hidden rounded-2xl border border-white/10 bg-[#050806] transition-colors hover:border-[#00FF66]/55"
            >
              <button
                type="button"
                onClick={() => onWatch(item)}
                className="relative aspect-video w-full overflow-hidden text-left"
              >
                <img
                  src={item.thumbnailUrl}
                  alt={item.title}
                  referrerPolicy="no-referrer"
                  className="h-full w-full object-cover transition-transform duration-300 group-hover:scale-105"
                />
                <div className="absolute inset-0 bg-gradient-to-t from-black/90 via-black/25 to-transparent" />

                <span className="absolute left-2.5 top-2.5 rounded bg-black/75 px-1.5 py-0.5 text-[10px] font-bold text-[#00FF66]">
                  {formatKindLabel(item.kind)}
                </span>

                {showWatermark ? (
                  <img
                    src={PK_TRANSPARENT_WATERMARK_SVG}
                    alt="PK All Watermark"
                    className="pointer-events-none absolute right-2.5 top-2.5 h-5 w-5 object-contain drop-shadow-[0_1px_4px_rgba(0,0,0,0.85)]"
                  />
                ) : null}

                <div className="absolute bottom-2.5 left-2.5 right-2.5 flex items-end justify-between gap-2">
                  <div className="min-w-0">
                    <p className="truncate text-[10px] font-semibold text-[#00FF66]">{reason}</p>
                    <h3 className="truncate font-display text-xs font-bold text-white sm:text-sm">
                      {item.title}
                    </h3>
                  </div>
                  <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-[#00FF66] text-[#050806]">
                    <Play size={12} weight="fill" />
                  </span>
                </div>
              </button>

              <div className="flex items-center justify-between gap-2 px-3 py-2">
                <span className="truncate text-[11px] text-neutral-400">
                  {item.translatorName || item.artistName || item.creatorName} · {item.category}
                </span>
                <div className="flex shrink-0 items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => onToggleWatchlist(item.id)}
                    aria-label={saved ? `Remove ${item.title} from watchlist` : `Save ${item.title}`}
                    title={saved ? 'Saved' : 'Save for later'}
                    className={`flex h-7 w-7 items-center justify-center rounded-lg border transition-colors ${
                      saved
                        ? 'border-[#00FF66] bg-[#00FF66]/15 text-[#00FF66]'
                        : 'border-white/15 bg-[#0B110D] text-neutral-300 hover:border-[#00FF66]/50 hover:text-[#00FF66]'
                    }`}
                  >
                    {saved ? <Check size={13} weight="bold" /> : <BookmarkSimple size={13} weight="duotone" />}
                  </button>
                  <button
                    type="button"
                    onClick={() => onShare(item)}
                    aria-label={`Share ${item.title}`}
                    title={`Share ${item.title}`}
                    className="flex h-7 w-7 items-center justify-center rounded-lg border border-white/15 bg-[#0B110D] text-neutral-300 transition-colors hover:border-[#00FF66]/50 hover:text-[#00FF66]"
                  >
                    <ShareNetwork size={13} weight="duotone" />
                  </button>
                </div>
              </div>
            </article>
          );
        })}
      </div>
    </section>
  );
}
