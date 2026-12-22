export const AGASOBANUYE_COUNTRY_CODES = ['RW', 'BI'] as const;

export interface RegionSubject {
  code?: string;
  countryCode?: string;
  isRwanda?: boolean;
}

/**
 * Returns true when a user or selected country can access Agasobanuyekeinnow
 * (enabled for Rwanda +250 and Burundi +257).
 */
export function canWatchAgasobanuye(subject?: RegionSubject | null): boolean {
  if (!subject) return false;
  if (subject.isRwanda) return true;
  const code = (subject.countryCode || subject.code || '').trim().toUpperCase();
  return code === 'RW' || code === 'BI';
}
