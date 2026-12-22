import type { LanguageCode } from '../types/pkall.ts';

export interface I18nDict {
  flag: string;
  code: string;
  name: string;
  tagline: string;
  nav_home: string;
  nav_video: string;
  nav_music: string;
  nav_chat: string;
  nav_ai: string;
  nav_more: string;
  nav_sports: string;
  nav_gaming: string;
  nav_market: string;
  btn_watch: string;
  btn_watch_later: string;
  btn_saved: string;
  btn_send_chat: string;
  sec_agasobanuye: string;
  sec_narrators: string;
  sec_trending_movies: string;
  sec_popular_movies: string;
  sec_all_movies: string;
  filter_all: string;
  filter_movies: string;
  filter_series: string;
  btn_update_email: string;
  btn_update_password: string;
}

export const I18N: Record<LanguageCode, I18nDict> = {
  rw: {
    flag: '🇷🇼',
    code: 'RW',
    name: 'Kinyarwanda',
    tagline: 'Agasobanuyekeinnow & PK ALL Rwanda',
    nav_home: 'Ahabanza',
    nav_video: 'Video',
    nav_music: 'Indirimbo',
    nav_chat: 'Kein Lite',
    nav_ai: 'Kein AI',
    nav_more: 'Ibindi',
    nav_sports: 'Imikino',
    nav_gaming: 'Gaming',
    nav_market: 'Isoko',
    btn_watch: 'Yirebe',
    btn_watch_later: 'Yirebe Nyuma',
    btn_saved: 'Muri Yirebe Nyuma',
    btn_send_chat: 'Ohereza muri Chat',
    sec_agasobanuye: 'Agasobanuyekeinnow',
    sec_narrators: 'Abasobanuzi',
    sec_trending_movies: 'Filme zigezweho',
    sec_popular_movies: 'Filme zikunzwe',
    sec_all_movies: 'Filme na serie zose',
    filter_all: 'Zose',
    filter_movies: 'Filme gusa',
    filter_series: 'Serie gusa',
    btn_update_email: 'Bika Email Nshya',
    btn_update_password: 'Bika Password Nshya',
  },
  fr: {
    flag: '🇫🇷',
    code: 'FR',
    name: 'Français',
    tagline: 'Expérience globale PK ALL & Divertissement',
    nav_home: 'Accueil',
    nav_video: 'Vidéos',
    nav_music: 'Musique',
    nav_chat: 'Kein Lite',
    nav_ai: 'Kein AI',
    nav_more: 'Plus',
    nav_sports: 'Sports',
    nav_gaming: 'Jeux',
    nav_market: 'Boutique',
    btn_watch: 'Regarder',
    btn_watch_later: 'À regarder plus tard',
    btn_saved: 'Enregistré',
    btn_send_chat: 'Envoyer au Chat',
    sec_agasobanuye: 'Agasobanuyekeinnow',
    sec_narrators: 'Narrateurs',
    sec_trending_movies: 'Films tendances',
    sec_popular_movies: 'Films populaires',
    sec_all_movies: 'Tous les films et séries',
    filter_all: 'Tout',
    filter_movies: 'Films uniquement',
    filter_series: 'Séries uniquement',
    btn_update_email: 'Mettre à jour l’e-mail',
    btn_update_password: 'Mettre à jour le mot de passe',
  },
  en: {
    flag: '🇬🇧',
    code: 'EN',
    name: 'English',
    tagline: 'Global PK ALL Entertainment & Social Hub',
    nav_home: 'Home',
    nav_video: 'Video',
    nav_music: 'Music',
    nav_chat: 'Kein Lite',
    nav_ai: 'Kein AI',
    nav_more: 'More',
    nav_sports: 'Sports',
    nav_gaming: 'Gaming',
    nav_market: 'Market',
    btn_watch: 'Watch Now',
    btn_watch_later: 'Watch Later',
    btn_saved: 'In Watchlist',
    btn_send_chat: 'Send in Chat',
    sec_agasobanuye: 'Agasobanuyekeinnow',
    sec_narrators: 'Narrators',
    sec_trending_movies: 'Trending Movies',
    sec_popular_movies: 'Popular Movies',
    sec_all_movies: 'All Movies & Series',
    filter_all: 'All',
    filter_movies: 'Movies Only',
    filter_series: 'Series Only',
    btn_update_email: 'Update Email Address',
    btn_update_password: 'Update Password',
  },
};
