/**
 * apps/web/src/lib/i18n.js
 *
 * Web i18n adapter with lazy per-locale code splitting.
 * Only `en` is bundled eagerly in `main.*.js`; the other 12 locales are
 * loaded on demand as separate async chunks so initial page load drops
 * by ~7.5 MB minified (~1.6 MB gzipped). `packages/i18n/src/index.js`
 * remains untouched for mobile compatibility.
 */
import i18nBase from 'i18next';
import { initReactI18next } from 'react-i18next';
import languagesMeta from '../../../../packages/i18n/languages.json';
import en from '../../../../packages/i18n/locales/en.json';

const SUPPORTED_LANGUAGES = languagesMeta;
const RTL_LANGUAGES = new Set(
  SUPPORTED_LANGUAGES.filter((l) => l.dir === 'rtl').map((l) => l.code)
);
const isRtl = (code) => RTL_LANGUAGES.has(code);
const SUPPORTED_CODES = new Set(SUPPORTED_LANGUAGES.map((l) => l.code));

const LOCALE_LOADERS = {
  he: () => import(/* webpackChunkName: "locale-he" */ '../../../../packages/i18n/locales/he.json'),
  ar: () => import(/* webpackChunkName: "locale-ar" */ '../../../../packages/i18n/locales/ar.json'),
  es: () => import(/* webpackChunkName: "locale-es" */ '../../../../packages/i18n/locales/es.json'),
  fr: () => import(/* webpackChunkName: "locale-fr" */ '../../../../packages/i18n/locales/fr.json'),
  de: () => import(/* webpackChunkName: "locale-de" */ '../../../../packages/i18n/locales/de.json'),
  it: () => import(/* webpackChunkName: "locale-it" */ '../../../../packages/i18n/locales/it.json'),
  pt: () => import(/* webpackChunkName: "locale-pt" */ '../../../../packages/i18n/locales/pt.json'),
  ru: () => import(/* webpackChunkName: "locale-ru" */ '../../../../packages/i18n/locales/ru.json'),
  zh: () => import(/* webpackChunkName: "locale-zh" */ '../../../../packages/i18n/locales/zh.json'),
  ja: () => import(/* webpackChunkName: "locale-ja" */ '../../../../packages/i18n/locales/ja.json'),
  hi: () => import(/* webpackChunkName: "locale-hi" */ '../../../../packages/i18n/locales/hi.json'),
  nl: () => import(/* webpackChunkName: "locale-nl" */ '../../../../packages/i18n/locales/nl.json'),
};

const normalizeLangCode = (raw) => {
  if (!raw || typeof raw !== 'string') return null;
  let code = raw.split('-')[0].trim().toLowerCase();
  if (code === 'iw') code = 'he';
  return SUPPORTED_CODES.has(code) ? code : null;
};

const getStoredLang = () => {
  try {
    if (typeof window !== 'undefined' && window.location?.search) {
      const param = new URLSearchParams(window.location.search).get('lang');
      const fromQuery = normalizeLangCode(param);
      if (fromQuery) {
        try { localStorage.setItem('dressapp.lang', fromQuery); } catch { /* ignore */ }
        return fromQuery;
      }
    }
    return localStorage.getItem('dressapp.lang');
  } catch { return null; }
};

const setStoredLang = (lang) => {
  try { localStorage.setItem('dressapp.lang', lang); } catch { /* ignore */ }
};

const pickInitialLanguage = () => {
  try {
    const stored = normalizeLangCode(getStoredLang());
    if (stored) return stored;
    const candidates = typeof navigator !== 'undefined'
      ? [...(Array.isArray(navigator.languages) ? navigator.languages : []), navigator.language].filter(Boolean)
      : [];
    for (const cand of candidates) {
      const norm = normalizeLangCode(String(cand));
      if (norm) return norm;
    }
  } catch {
    /* ignore */
  }
  return 'en';
};

const initialTargetLang = pickInitialLanguage();

const i18n = i18nBase.createInstance();
i18n
  .use(initReactI18next)
  .init({
    resources: { en: { translation: en } },
    lng: 'en',
    fallbackLng: 'en',
    defaultNS: 'translation',
    interpolation: { escapeValue: false },
    returnEmptyString: false,
    react: { useSuspense: false },
  });

const loadingLocales = new Map();
const ensureLocaleLoaded = (code) => {
  if (!code || code === 'en' || i18n.hasResourceBundle(code, 'translation')) {
    return Promise.resolve();
  }
  const loader = LOCALE_LOADERS[code];
  if (!loader) return Promise.resolve();
  if (!loadingLocales.has(code)) {
    const p = loader()
      .then((mod) => {
        const bundle = mod?.default || mod;
        if (bundle && typeof bundle === 'object') {
          i18n.addResourceBundle(code, 'translation', bundle, true, true);
        }
      })
      .catch((err) => {
        console.warn(`[i18n] Failed to load locale "${code}":`, err);
        loadingLocales.delete(code);
      });
    loadingLocales.set(code, p);
  }
  return loadingLocales.get(code);
};

const rawChangeLanguage = i18n.changeLanguage.bind(i18n);
i18n.changeLanguage = async (lng, ...rest) => {
  const code = normalizeLangCode(lng) || 'en';
  await ensureLocaleLoaded(code);
  return rawChangeLanguage(code, ...rest);
};

// Keep <html lang/dir> and localStorage in sync with the active i18n language.
const applyHtmlMeta = (lng) => {
  if (typeof document === 'undefined') return;
  const code = lng?.split('-')[0] || 'en';
  document.documentElement.setAttribute('lang', code);
  document.documentElement.setAttribute('dir', isRtl(code) ? 'rtl' : 'ltr');
};

i18n.on('languageChanged', (lng) => {
  setStoredLang(lng);
  applyHtmlMeta(lng);
});

if (initialTargetLang !== 'en') {
  applyHtmlMeta(initialTargetLang);
  ensureLocaleLoaded(initialTargetLang).then(() => {
    rawChangeLanguage(initialTargetLang);
  });
} else {
  applyHtmlMeta('en');
}

export { SUPPORTED_LANGUAGES, RTL_LANGUAGES, isRtl };
export default i18n;
