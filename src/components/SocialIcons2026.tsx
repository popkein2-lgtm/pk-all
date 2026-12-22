import type { SVGProps } from 'react';
import {
  Broadcast,
  FacebookLogo as PhFacebookLogo,
  InstagramLogo as PhInstagramLogo,
  SnapchatLogo as PhSnapchatLogo,
  TelegramLogo as PhTelegramLogo,
  ThreadsLogo as PhThreadsLogo,
  TiktokLogo as PhTiktokLogo,
  WhatsappLogo as PhWhatsappLogo,
  XLogo as PhXLogo,
  YoutubeLogo as PhYoutubeLogo,
} from '@phosphor-icons/react';

type IconProps = SVGProps<SVGSVGElement> & { size?: number | string };

export function WhatsAppLogo({ className, size = 20 }: IconProps) {
  return <PhWhatsappLogo size={size} weight="duotone" className={className} />;
}

export function WhatsAppChannelLogo({ className }: IconProps) {
  return (
    <span className={`relative inline-flex items-center justify-center ${className || ''}`}>
      <PhWhatsappLogo size={20} weight="fill" />
      <Broadcast
        size={11}
        weight="bold"
        className="absolute -right-1.5 -top-1.5 rounded-full bg-[#050806] text-[#00FF66]"
      />
    </span>
  );
}

export function InstagramLogo({ className, size = 20 }: IconProps) {
  return <PhInstagramLogo size={size} weight="duotone" className={className} />;
}

export function FacebookLogo({ className, size = 20 }: IconProps) {
  return <PhFacebookLogo size={size} weight="duotone" className={className} />;
}

export function YouTubeLogo({ className, size = 20 }: IconProps) {
  return <PhYoutubeLogo size={size} weight="duotone" className={className} />;
}

export function XLogo({ className, size = 20 }: IconProps) {
  return <PhXLogo size={size} weight="bold" className={className} />;
}

export function ThreadsLogo({ className, size = 20 }: IconProps) {
  return <PhThreadsLogo size={size} weight="duotone" className={className} />;
}

export function SnapchatLogo({ className, size = 20 }: IconProps) {
  return <PhSnapchatLogo size={size} weight="duotone" className={className} />;
}

export function TikTokLogo({ className, size = 20 }: IconProps) {
  return <PhTiktokLogo size={size} weight="duotone" className={className} />;
}

export function TelegramLogo({ className, size = 20 }: IconProps) {
  return <PhTelegramLogo size={size} weight="duotone" className={className} />;
}
