import { useEffect, useState } from 'react';
import { Check, Copy, EnvelopeSimple, X } from '@phosphor-icons/react';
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

interface ShareModalProps {
  open: boolean;
  title: string;
  shareUrl: string;
  whatsappChannelUrl: string;
  onClose: () => void;
}

export function ShareModal({
  open,
  title,
  shareUrl,
  whatsappChannelUrl,
  onClose,
}: ShareModalProps) {
  const [copied, setCopied] = useState(false);
  const [resolvedShareUrl, setResolvedShareUrl] = useState(shareUrl);

  useEffect(() => {
    setResolvedShareUrl(shareUrl);
    if (!open || !shareUrl) return;
    if (shareUrl.includes('/pkall/')) return;
    let active = true;
    const controller = new AbortController();
    void fetch('/api/links/shorten', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ targetUrl: shareUrl, title }),
      signal: controller.signal,
    })
      .then((res) => (res.ok ? res.json() : null))
      .then((data: { shortUrl?: string } | null) => {
        if (active && data?.shortUrl) {
          setResolvedShareUrl(data.shortUrl);
        }
      })
      .catch(() => {});
    return () => {
      active = false;
      controller.abort();
    };
  }, [open, shareUrl, title]);

  if (!open) return null;

  const activeShareUrl = resolvedShareUrl || shareUrl;
  const encodedText = encodeURIComponent(`Watch "${title}" on PK All: ${activeShareUrl}`);

  const apps = [
    {
      name: 'WhatsApp',
      icon: WhatsAppLogo,
      color: 'text-[#25D366] bg-[#25D366]/10 border-[#25D366]/30',
      href: `https://wa.me/?text=${encodedText}`,
    },
    {
      name: 'WA Channel',
      icon: WhatsAppChannelLogo,
      color: 'text-[#00FF66] bg-[#00FF66]/12 border-[#00FF66]/40',
      href: whatsappChannelUrl,
    },
    {
      name: 'Instagram',
      icon: InstagramLogo,
      color: 'text-pink-400 bg-pink-500/10 border-pink-500/30',
      href: 'https://www.instagram.com/',
    },
    {
      name: 'Facebook',
      icon: FacebookLogo,
      color: 'text-blue-400 bg-blue-500/10 border-blue-500/30',
      href: 'https://www.facebook.com/profile.php?id=61597677483722',
    },
    {
      name: 'Telegram',
      icon: TelegramLogo,
      color: 'text-sky-400 bg-sky-500/10 border-sky-500/30',
      href: `https://t.me/share/url?url=${encodeURIComponent(activeShareUrl)}&text=${encodeURIComponent(title)}`,
    },
    {
      name: 'TikTok',
      icon: TikTokLogo,
      color: 'text-white bg-white/10 border-white/25',
      href: 'https://www.tiktok.com/',
    },
    {
      name: 'X',
      icon: XLogo,
      color: 'text-neutral-200 bg-neutral-500/15 border-neutral-500/30',
      href: `https://x.com/intent/tweet?text=${encodedText}`,
    },
    {
      name: 'Threads',
      icon: ThreadsLogo,
      color: 'text-neutral-100 bg-white/10 border-white/20',
      href: 'https://www.threads.net/',
    },
    {
      name: 'Snapchat',
      icon: SnapchatLogo,
      color: 'text-yellow-300 bg-yellow-400/10 border-yellow-400/30',
      href: 'https://www.snapchat.com/',
    },
    {
      name: 'YouTube',
      icon: YouTubeLogo,
      color: 'text-red-400 bg-red-500/10 border-red-500/30',
      href: 'https://www.youtube.com/',
    },
    {
      name: 'Email',
      icon: EnvelopeSimple,
      color: 'text-[#00FF66] bg-[#00FF66]/10 border-[#00FF66]/30',
      href: `mailto:?subject=${encodeURIComponent(title)}&body=${encodedText}`,
    },
  ];

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(activeShareUrl);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2000);
    } catch {
      setCopied(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-black/75 p-4 backdrop-blur-sm sm:items-center">
      <div className="w-full max-w-md rounded-2xl border border-[#00FF66]/25 bg-[#0B110D] p-5 shadow-2xl">
        <div className="flex items-center justify-between border-b border-white/10 pb-3">
          <div>
            <h3 className="font-display text-base font-semibold text-white">Share to Apps</h3>
            <p className="mt-0.5 truncate text-xs text-neutral-400 max-w-[260px]">{title}</p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close share dialog"
            className="flex h-10 w-10 items-center justify-center rounded-xl text-neutral-400 hover:bg-white/10 hover:text-white"
          >
            <X size={18} weight="bold" />
          </button>
        </div>

        <div className="mt-4 grid grid-cols-5 gap-3">
          {apps.map((app) => {
            const Icon = app.icon;
            return (
              <a
                key={app.name}
                href={app.href}
                target="_blank"
                rel="noopener noreferrer"
                onClick={onClose}
                className="flex flex-col items-center gap-1.5 rounded-xl p-1.5 text-center transition-transform duration-150 hover:scale-105"
              >
                <span
                  className={`flex h-11 w-11 items-center justify-center rounded-2xl border ${app.color}`}
                >
                  <Icon className="h-5 w-5" />
                </span>
                <span className="text-[11px] font-medium text-neutral-300">{app.name}</span>
              </a>
            );
          })}
        </div>

        <div className="mt-5 flex items-center gap-2 rounded-xl border border-white/10 bg-[#050806] p-2">
          <input
            type="text"
            readOnly
            value={activeShareUrl}
            aria-label="Share URL"
            className="min-w-0 flex-1 bg-transparent px-2 text-xs text-neutral-300 outline-none"
          />
          <button
            type="button"
            onClick={handleCopy}
            className="flex items-center gap-1.5 rounded-lg bg-[#00FF66] px-3 py-2 text-xs font-semibold text-[#050806] hover:bg-[#00E676]"
          >
            {copied ? <Check size={14} weight="bold" /> : <Copy size={14} weight="duotone" />}
            {copied ? 'Copied' : 'Copy'}
          </button>
        </div>

        <a
          href={whatsappChannelUrl}
          target="_blank"
          rel="noopener noreferrer"
          className="mt-3 flex w-full items-center justify-center gap-2 rounded-xl border border-[#25D366]/35 bg-[#25D366]/10 py-2.5 text-xs font-semibold text-[#25D366] hover:bg-[#25D366]/20"
        >
          <WhatsAppLogo className="h-4 w-4" />
          Join PK All Official WhatsApp Channel
        </a>
      </div>
    </div>
  );
}
