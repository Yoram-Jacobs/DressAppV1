/**
 * Default TTS voice mappings across the 13 supported DressApp languages.
 */

export const DEFAULT_PIPER_VOICES_BY_LANG: Record<string, string> = {
  en: 'en_US-ryan-medium',
  he: 'he_IL-hebrew-medium',
  ar: 'ar_JO-kareem-low',
  es: 'es_ES-carl-medium',
  fr: 'fr_FR-siwis-medium',
  de: 'de_DE-thorsten-medium',
  it: 'it_IT-riccardo-medium',
  pt: 'pt_BR-faber-medium',
  nl: 'nl_NL-alex-medium',
  ru: 'ru_RU-dmitri-medium',
  zh: 'zh_CN-huayan-medium',
  ja: 'ja_JP-koko-medium',
  hi: 'hi_IN-rohan-medium',
};

export const TTS_VOICES = [
  { id: 'en_US-ryan-medium', name: 'Ryan (English - Male)' },
  { id: 'en_US-amy-low', name: 'Amy (English - Female)' },
  { id: 'he_IL-hebrew-medium', name: 'Noa (עברית / Hebrew)' },
  { id: 'ar_JO-kareem-low', name: 'Kareem (العربية / Arabic)' },
  { id: 'es_ES-carl-medium', name: 'Carlos (Español / Spanish)' },
  { id: 'fr_FR-siwis-medium', name: 'Siwis (Français / French)' },
  { id: 'de_DE-thorsten-medium', name: 'Thorsten (Deutsch / German)' },
  { id: 'it_IT-riccardo-medium', name: 'Riccardo (Italiano / Italian)' },
  { id: 'pt_BR-faber-medium', name: 'Faber (Português / Portuguese)' },
  { id: 'nl_NL-alex-medium', name: 'Alex (Nederlands / Dutch)' },
  { id: 'ru_RU-dmitri-medium', name: 'Dmitri (Русский / Russian)' },
  { id: 'zh_CN-huayan-medium', name: 'Huayan (中文 / Mandarin)' },
  { id: 'ja_JP-koko-medium', name: 'Koko (日本語 / Japanese)' },
  { id: 'hi_IN-rohan-medium', name: 'Rohan (हिन्दी / Hindi)' },
];
