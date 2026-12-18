import { SUPPORTED_LANGUAGES } from '@/lib/i18n';
import { flagEmoji, localisedCountryName, resolveCountry } from '@/lib/countries';

const LANG_MAP = Object.fromEntries(
  SUPPORTED_LANGUAGES.map((l) => [l.code, l])
);

/**
 * Resolve display string for a user's country using profile/address/home_location fallbacks.
 */
export function formatUserCountry(user, uiLang = 'en') {
  const raw =
    user?.country ||
    user?.address?.country ||
    user?.home_location?.country ||
    '';
  const trimmed = String(raw).trim();
  if (!trimmed) return '—';

  const resolved = resolveCountry(trimmed);
  if (resolved) {
    const label = localisedCountryName(resolved.code, uiLang, resolved.name);
    return `${flagEmoji(resolved.code)} ${label}`.trim();
  }
  return trimmed;
}

/**
 * Resolve display string for a user's preferred language or locale.
 */
export function formatUserLanguage(user) {
  const raw = user?.language || user?.preferred_language || user?.locale || '';
  const trimmed = String(raw).trim();
  if (!trimmed) return '—';

  const baseCode = trimmed.split(/[-_]/)[0].toLowerCase();
  const langMeta = LANG_MAP[baseCode];
  if (langMeta) {
    return `${langMeta.nativeName} (${langMeta.code.toUpperCase()})`;
  }
  return trimmed;
}

/**
 * Resolve localized display label for a user's gender/sex.
 */
export function formatUserGender(user, t) {
  const raw = user?.gender || user?.sex || '';
  const norm = String(raw).trim().toLowerCase();
  if (!norm) return '—';

  if (norm === 'male' || norm === 'men' || norm === 'm') {
    return t('profile.sex_male', { defaultValue: 'Male' });
  }
  if (norm === 'female' || norm === 'women' || norm === 'f') {
    return t('profile.sex_female', { defaultValue: 'Female' });
  }
  return String(raw).trim();
}
