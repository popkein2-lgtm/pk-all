import { useState } from 'react';
import {
  ChatCircleDots,
  DotsThreeOutline,
  FilmReel,
  GameController,
  House,
  MusicNotes,
  Plus,
  ShoppingBag,
  SignOut,
  Trophy,
  X,
} from '@phosphor-icons/react';
import { I18N } from '../data/i18n.ts';
import type { LanguageCode, PageId } from '../types/pkall.ts';
import { PkAiLogo } from './PkAiLogo.tsx';

interface BottomNavProps {
  activePage: PageId;
  lang: LanguageCode;
  unreadChatCount: number;
  points: number;
  onNavigate: (page: PageId) => void;
  onOpenUpload: () => void;
  onLogout: () => void;
}

export function BottomNav({
  activePage,
  lang,
  unreadChatCount,
  points,
  onNavigate,
  onOpenUpload,
  onLogout,
}: BottomNavProps) {
  const [moreOpen, setMoreOpen] = useState(false);
  const dict = I18N[lang];

  const isMoreActive =
    activePage === 'agasobanuye' ||
    activePage === 'sports' ||
    activePage === 'gaming' ||
    activePage === 'market';

  const handleGo = (page: PageId) => {
    setMoreOpen(false);
    onNavigate(page);
  };

  return (
    <>
      {moreOpen ? (
        <div
          className="fixed inset-0 z-40 bg-black/45 backdrop-blur-[1px]"
          onClick={() => setMoreOpen(false)}
          aria-hidden="true"
        />
      ) : null}

      <nav
        aria-label="Primary Bottom Navigation"
        className="fixed bottom-0 left-0 right-0 z-50 border-t border-[#00FF66]/20 bg-[#050806]/95 backdrop-blur-lg"
      >
        {moreOpen ? (
          <div className="mx-auto max-w-4xl px-2">
            <div className="ml-auto mb-2 w-60 rounded-2xl border border-[#00FF66]/35 bg-[#0B110D] p-1.5 shadow-2xl">
              <div className="flex items-center justify-between px-2.5 py-1.5 text-[11px] font-semibold text-neutral-400">
                <span>Explore PK All</span>
                <button
                  type="button"
                  onClick={() => setMoreOpen(false)}
                  aria-label="Close menu"
                  className="rounded-lg p-1 text-neutral-400 hover:text-white"
                >
                  <X size={14} weight="bold" />
                </button>
              </div>
              <button
                type="button"
                onClick={() => handleGo('agasobanuye')}
                className="flex w-full items-center gap-2.5 rounded-xl px-3 py-2 text-left text-xs font-semibold text-white hover:bg-[#00FF66]/15 hover:text-[#00FF66]"
              >
                <FilmReel size={15} weight="duotone" className="text-[#00FF66]" />
                <span>Agasobanuyekeinnow</span>
              </button>
              <button
                type="button"
                onClick={() => handleGo('sports')}
                className="flex w-full items-center gap-2.5 rounded-xl px-3 py-2 text-left text-xs font-semibold text-white hover:bg-[#00FF66]/15 hover:text-[#00FF66]"
              >
                <Trophy size={15} weight="duotone" className="text-[#00FF66]" />
                <span>World {dict.nav_sports}</span>
              </button>
              <button
                type="button"
                onClick={() => handleGo('gaming')}
                className="flex w-full items-center gap-2.5 rounded-xl px-3 py-2 text-left text-xs font-semibold text-white hover:bg-[#00FF66]/15 hover:text-[#00FF66]"
              >
                <GameController size={15} weight="duotone" className="text-[#00FF66]" />
                <span>{dict.nav_gaming} Videos</span>
              </button>
              <button
                type="button"
                onClick={() => handleGo('market')}
                className="flex w-full items-center gap-2.5 rounded-xl px-3 py-2 text-left text-xs font-semibold text-white hover:bg-[#00FF66]/15 hover:text-[#00FF66]"
              >
                <ShoppingBag size={15} weight="duotone" className="text-[#00FF66]" />
                <span>World {dict.nav_market}</span>
              </button>
              <div className="my-1 border-t border-white/10" />
              <button
                type="button"
                onClick={() => {
                  setMoreOpen(false);
                  onLogout();
                }}
                className="flex w-full items-center gap-2.5 rounded-xl px-3 py-2 text-left text-xs font-semibold text-red-400 hover:bg-red-500/10"
              >
                <SignOut size={15} weight="duotone" />
                <span>Sign Out</span>
              </button>
            </div>
          </div>
        ) : null}

        <div className="mx-auto grid h-16 max-w-4xl grid-cols-6 items-center px-1 sm:px-2">
          {[
            { id: 'home' as PageId, label: dict.nav_home, IconComp: House },
            { id: 'video' as PageId, label: dict.nav_video, IconComp: FilmReel },
            { id: 'music' as PageId, label: dict.nav_music, IconComp: MusicNotes },
          ].map((item) => {
            const NavIcon = item.IconComp;
            const isActive = activePage === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => handleGo(item.id)}
                className={`group relative flex min-h-[44px] flex-col items-center justify-center gap-1 rounded-xl px-1 py-1 transition-all duration-150 ${
                  isActive
                    ? 'text-[#00FF66]'
                    : 'text-neutral-400 hover:text-neutral-100'
                }`}
              >
                <div className="relative flex h-6 w-6 items-center justify-center">
                  <NavIcon
                    size={20}
                    weight={isActive ? 'duotone' : 'regular'}
                    className={`transition-transform duration-150 ${
                      isActive ? 'scale-110' : 'group-hover:scale-105'
                    }`}
                  />
                </div>
                <span className="whitespace-nowrap text-[10px] font-medium tracking-tight">
                  {item.label}
                </span>
                {isActive ? (
                  <span className="absolute bottom-0.5 h-0.5 w-5 rounded-full bg-[#00FF66]" />
                ) : null}
              </button>
            );
          })}

          {/* Kein Lite Chat Tab */}
          <button
            type="button"
            onClick={() => handleGo('chat')}
            className={`group relative flex min-h-[44px] flex-col items-center justify-center gap-1 rounded-xl px-1 py-1 transition-all duration-150 ${
              activePage === 'chat'
                ? 'text-[#00FF66]'
                : 'text-neutral-400 hover:text-neutral-100'
            }`}
          >
            <div className="relative flex h-6 w-6 items-center justify-center">
              <ChatCircleDots
                size={20}
                weight={activePage === 'chat' ? 'duotone' : 'regular'}
                className={`transition-transform duration-150 ${
                  activePage === 'chat' ? 'scale-110' : 'group-hover:scale-105'
                }`}
              />
              {unreadChatCount > 0 ? (
                <span className="font-mono-tabular absolute -right-2 -top-1 flex h-4 min-w-[16px] items-center justify-center rounded-full bg-red-600 px-1 text-[9px] font-bold text-white">
                  {unreadChatCount > 99 ? '99+' : unreadChatCount}
                </span>
              ) : null}
            </div>
            <span className="whitespace-nowrap text-[10px] font-medium tracking-tight">
              {dict.nav_chat}
            </span>
            {activePage === 'chat' ? (
              <span className="absolute bottom-0.5 h-0.5 w-5 rounded-full bg-[#00FF66]" />
            ) : null}
          </button>

          {/* Kein AI Tab */}
          <button
            type="button"
            onClick={() => handleGo('ai')}
            className={`group relative flex min-h-[44px] flex-col items-center justify-center gap-1 rounded-xl px-1 py-1 transition-all duration-150 ${
              activePage === 'ai'
                ? 'text-[#00FF66]'
                : 'text-neutral-400 hover:text-neutral-100'
            }`}
          >
            <div className="relative flex h-6 w-6 items-center justify-center">
              <PkAiLogo
                size={20}
                className={`transition-transform duration-150 ${
                  activePage === 'ai' ? 'scale-110 text-[#00FF66]' : 'group-hover:scale-105'
                }`}
              />
            </div>
            <span className="whitespace-nowrap text-[10px] font-medium tracking-tight">
              {dict.nav_ai}
            </span>
            {activePage === 'ai' ? (
              <span className="absolute bottom-0.5 h-0.5 w-5 rounded-full bg-[#00FF66]" />
            ) : null}
          </button>

          {/* 3-Dots More Button */}
          <button
            type="button"
            onClick={() => setMoreOpen((v) => !v)}
            aria-expanded={moreOpen}
            aria-label="More PK All Sections"
            className={`group relative flex min-h-[44px] flex-col items-center justify-center gap-1 rounded-xl px-1 py-1 transition-all duration-150 ${
              moreOpen || isMoreActive
                ? 'text-[#00FF66]'
                : 'text-neutral-400 hover:text-neutral-100'
            }`}
          >
            <div className="relative flex h-6 w-6 items-center justify-center">
              <DotsThreeOutline
                size={20}
                weight={moreOpen || isMoreActive ? 'duotone' : 'regular'}
              />
            </div>
            <span className="whitespace-nowrap text-[10px] font-medium tracking-tight">
              {dict.nav_more}
            </span>
            {isMoreActive ? (
              <span className="absolute bottom-0.5 h-0.5 w-5 rounded-full bg-[#00FF66]" />
            ) : null}
          </button>
        </div>
      </nav>
    </>
  );
}
