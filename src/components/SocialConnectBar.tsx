import { EnvelopeSimple } from '@phosphor-icons/react';
import type { PublicRuntimeConfig } from '../types/pkall.ts';
import {
  FacebookLogo,
  InstagramLogo,
  SnapchatLogo,
  TelegramLogo,
  ThreadsLogo,
  TikTokLogo,
  WhatsAppChannelLogo,
  WhatsAppLogo,
  XLogo,
  YouTubeLogo,
} from './SocialIcons2026.tsx';

interface SocialConnectBarProps {
  runtimeConfig: PublicRuntimeConfig | null;
  compact?: boolean;
}

export function SocialConnectBar({ runtimeConfig, compact = false }: SocialConnectBarProps) {
  const channelUrl =
    runtimeConfig?.whatsappChannelUrl ||
    'https://whatsapp.com/channel/0029VaPKAllChannel';

  const items = [
    {
      name: 'WhatsApp',
      href: 'https://wa.me/?text=Join%20PK%20All',
      icon: WhatsAppLogo,
      color: 'text-[#25D366] border-[#25D366]/30 bg-[#25D366]/10',
    },
    {
      name: 'WhatsApp Channel',
      href: channelUrl,
      icon: WhatsAppChannelLogo,
      color: 'text-[#00FF66] border-[#00FF66]/40 bg-[#00FF66]/12',
    },
    {
      name: 'Facebook',
      href: runtimeConfig?.socialLinks.facebook || 'https://www.facebook.com/profile.php?id=61597677483722',
      icon: FacebookLogo,
      color: 'text-blue-400 border-blue-500/30 bg-blue-500/10',
    },
    {
      name: 'X',
      href: runtimeConfig?.socialLinks.x || 'https://x.com',
      icon: XLogo,
      color: 'text-neutral-100 border-white/20 bg-white/10',
    },
    {
      name: 'Threads',
      href: runtimeConfig?.socialLinks.threads || 'https://threads.net',
      icon: ThreadsLogo,
      color: 'text-white border-white/20 bg-white/10',
    },
    {
      name: 'TikTok',
      href: runtimeConfig?.socialLinks.tiktok || 'https://tiktok.com',
      icon: TikTokLogo,
      color: 'text-pink-300 border-pink-400/25 bg-pink-500/10',
    },
    {
      name: 'Instagram',
      href: runtimeConfig?.socialLinks.instagram || 'https://instagram.com',
      icon: InstagramLogo,
      color: 'text-pink-400 border-pink-500/30 bg-pink-500/10',
    },
    {
      name: 'YouTube',
      href: runtimeConfig?.socialLinks.youtube || 'https://youtube.com',
      icon: YouTubeLogo,
      color: 'text-red-400 border-red-500/30 bg-red-500/10',
    },
    {
      name: 'Telegram',
      href: runtimeConfig?.socialLinks.telegram || 'https://t.me',
      icon: TelegramLogo,
      color: 'text-sky-400 border-sky-500/30 bg-sky-500/10',
    },
    {
      name: 'Snapchat',
      href: runtimeConfig?.socialLinks.snapchat || 'https://snapchat.com',
      icon: SnapchatLogo,
      color: 'text-yellow-300 border-yellow-400/30 bg-yellow-400/10',
    },
    ...(runtimeConfig?.socialLinks.email
      ? [
          {
            name: 'Email',
            href: runtimeConfig.socialLinks.email,
            icon: EnvelopeSimple,
            color: 'text-[#00FF66] border-[#00FF66]/30 bg-[#00FF66]/10',
          },
        ]
      : []),
  ];

  return (
    <footer className="space-y-3 border-t border-white/10 pt-5 text-center">
      {!compact ? (
        <p className="text-[11px] font-medium text-neutral-400">
          Connect &amp; Get Support on Official PK All Channels
        </p>
      ) : null}
      <div className="flex flex-wrap items-center justify-center gap-2">
        {items.map((item) => {
          const Icon = item.icon;
          return (
            <a
              key={item.name}
              href={item.href}
              target="_blank"
              rel="noopener noreferrer"
              title={item.name}
              className={`inline-flex items-center gap-1.5 rounded-xl border px-2.5 py-1.5 text-[11px] font-medium transition-transform duration-150 hover:scale-105 ${item.color}`}
            >
              <Icon className="h-3.5 w-3.5" />
              <span>{item.name}</span>
            </a>
          );
        })}
      </div>
      {!compact ? (
        <p className="text-[11px] text-neutral-400">
          © 2026 PK All — All rights reserved.
        </p>
      ) : null}
    </footer>
  );
}
