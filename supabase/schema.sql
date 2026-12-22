-- PK All (Kein Company) — Supabase PostgreSQL Schema

create table if not exists public.pk_users (
  id uuid primary key default gen_random_uuid(),
  username text unique not null,
  password_hash text not null,
  country_code text not null default 'RW',
  country_name text not null default 'Rwanda',
  dial_code text not null default '+250',
  is_rwanda boolean not null default true,
  avatar_url text,
  chat_theme text not null default 'cyber-green',
  premium_expires_at timestamptz,
  premium_plan_label text,
  created_at timestamptz not null default now()
);

create table if not exists public.pk_media (
  id uuid primary key default gen_random_uuid(),
  kind text not null check (kind in ('trailer','agasobanuye','reel','music_video','music_audio','gaming','sports_player','news')),
  title text not null,
  category text not null,
  year text not null default '2026',
  description text,
  thumbnail_url text,
  media_url text,
  download_url text,
  movie_address text,
  quality_badge text default 'HD',
  artist_name text,
  album_name text,
  translator_name text,
  likes integer not null default 0,
  reposts integer not null default 0,
  saves integer not null default 0,
  created_at timestamptz not null default now()
);

create table if not exists public.pk_comments (
  id uuid primary key default gen_random_uuid(),
  media_id uuid not null references public.pk_media(id) on delete cascade,
  user_id uuid not null references public.pk_users(id) on delete cascade,
  username text not null,
  avatar_url text,
  body text not null,
  created_at timestamptz not null default now()
);

create table if not exists public.pk_friend_requests (
  id uuid primary key default gen_random_uuid(),
  from_user_id uuid not null references public.pk_users(id) on delete cascade,
  to_user_id uuid not null references public.pk_users(id) on delete cascade,
  status text not null default 'pending' check (status in ('pending','accepted','declined')),
  created_at timestamptz not null default now(),
  unique (from_user_id, to_user_id)
);

create table if not exists public.pk_messages (
  id uuid primary key default gen_random_uuid(),
  from_user_id uuid not null references public.pk_users(id) on delete cascade,
  to_user_id uuid not null references public.pk_users(id) on delete cascade,
  body text,
  attachment_url text,
  attachment_type text check (attachment_type in ('image','video')),
  read boolean not null default false,
  created_at timestamptz not null default now()
);

create table if not exists public.pk_subscriptions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.pk_users(id) on delete cascade,
  plan_id text not null,
  currency text not null check (currency in ('RWF','USD')),
  amount numeric(10,2) not null,
  payment_ref text not null,
  expires_at timestamptz not null,
  created_at timestamptz not null default now()
);

create table if not exists public.pk_catalog_sync_feeds (
  id text primary key,
  label text not null,
  kind text not null check (kind in ('trailer','agasobanuye','reel','music_video','music_audio','gaming','sports_player')),
  url text not null,
  translator_name text,
  category text,
  enabled boolean not null default true,
  created_at timestamptz not null default now()
);

create table if not exists public.pk_translator_avatars (
  name text primary key,
  avatar_url text not null,
  updated_at timestamptz not null default now()
);

create table if not exists public.pk_app_settings (
  id text primary key default 'global',
  system_theme text not null default 'cyberpunk-green',
  general_sync_minutes integer not null default 20,
  agasobanuye_sync_hours integer not null default 3,
  permanent_catalog boolean not null default true,
  watermark_enabled boolean not null default true,
  updated_at timestamptz not null default now()
);

create table if not exists public.pk_short_links (
  id text primary key,
  code text unique not null,
  target_url text not null,
  media_id text,
  title text,
  clicks integer not null default 0,
  created_at timestamptz not null default now()
);

alter table public.pk_users enable row level security;
alter table public.pk_media enable row level security;
alter table public.pk_comments enable row level security;
alter table public.pk_friend_requests enable row level security;
alter table public.pk_messages enable row level security;
alter table public.pk_subscriptions enable row level security;
alter table public.pk_catalog_sync_feeds enable row level security;
alter table public.pk_translator_avatars enable row level security;
alter table public.pk_app_settings enable row level security;
alter table public.pk_short_links enable row level security;
