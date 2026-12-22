export type AppThemeId = 'cyberpunk-green';

export interface AppThemeOption {
  id: AppThemeId;
  name: string;
  tagline: string;
  accent: string;
  accentSoft: string;
  secondary: string;
  bg: string;
  surface: string;
  elevated: string;
}

export const APP_THEME_STORAGE_KEY = 'pkall:app-theme';

export const CYBERPUNK_GREEN_THEME: AppThemeOption = {
  id: 'cyberpunk-green',
  name: 'Neon Cyberpunk Green',
  tagline: 'Locked system palette',
  accent: '#00FF66',
  accentSoft: '#00E676',
  secondary: '#00FF66',
  bg: '#050806',
  surface: '#0B110D',
  elevated: '#101B14',
};

export const APP_THEMES: AppThemeOption[] = [CYBERPUNK_GREEN_THEME];

export function getSavedAppTheme(): AppThemeId {
  return 'cyberpunk-green';
}

export function applyAppTheme(_themeId?: AppThemeId): void {
  if (typeof document !== 'undefined') {
    document.documentElement.setAttribute('data-pk-theme', 'cyberpunk-green');
  }
  if (typeof window !== 'undefined') {
    try {
      window.localStorage.setItem(APP_THEME_STORAGE_KEY, 'cyberpunk-green');
    } catch {
      // Ignore storage quota issues
    }
  }
}
