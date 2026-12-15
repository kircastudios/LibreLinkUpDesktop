import i18next, { type BackendModule } from 'i18next';
import { initReactI18next } from 'react-i18next';
import en from './en.json';

type LocaleModule = { default?: Record<string, string> } & Record<string, any>;

// Dynamically load only the active user language so 14 unused locale dictionaries
// are never parsed or retained in the floating overlay's V8 heap.
const LOCALE_LOADERS: Record<string, () => Promise<LocaleModule>> = {
  ar: () => import(/* webpackChunkName: "locale-ar" */ './ar.json'),
  bs: () => import(/* webpackChunkName: "locale-bs" */ './bs.json'),
  cs: () => import(/* webpackChunkName: "locale-cs" */ './cs.json'),
  de: () => import(/* webpackChunkName: "locale-de" */ './de.json'),
  el: () => import(/* webpackChunkName: "locale-el" */ './el.json'),
  es: () => import(/* webpackChunkName: "locale-es" */ './es.json'),
  fr: () => import(/* webpackChunkName: "locale-fr" */ './fr.json'),
  it: () => import(/* webpackChunkName: "locale-it" */ './it.json'),
  no: () => import(/* webpackChunkName: "locale-no" */ './no.json'),
  ru: () => import(/* webpackChunkName: "locale-ru" */ './ru.json'),
  si: () => import(/* webpackChunkName: "locale-si" */ './si.json'),
  sv: () => import(/* webpackChunkName: "locale-sv" */ './sv.json'),
  ta: () => import(/* webpackChunkName: "locale-ta" */ './ta.json'),
  tr: () => import(/* webpackChunkName: "locale-tr" */ './tr.json'),
};

function readInitialLanguage(): string {
  try {
    if (typeof localStorage !== 'undefined') {
      const raw = localStorage.getItem('auth-storage');
      if (raw) {
        const parsed = JSON.parse(raw);
        const lng = parsed?.state?.language;
        if (typeof lng === 'string' && lng.trim().length > 0) {
          return lng.toLowerCase().split(/[-_]/)[0];
        }
      }
    }
  } catch {
    // ignore storage read error
  }
  return 'en';
}

const dynamicLocaleBackend: BackendModule = {
  type: 'backend',
  init() {},
  read(language, _namespace, callback) {
    const base = (language || 'en').toLowerCase().split(/[-_]/)[0];
    if (base === 'en') {
      callback(null, en);
      return;
    }
    const loader = LOCALE_LOADERS[base];
    if (!loader) {
      callback(null, {});
      return;
    }
    loader()
      .then((mod) => {
        const data = mod?.default ?? mod;
        callback(null, data);
      })
      .catch((err) => {
        callback(err, false);
      });
  },
};

const initialLanguage = readInitialLanguage();

i18next
  .use(dynamicLocaleBackend)
  .use(initReactI18next)
  .init({
    lng: initialLanguage,
    fallbackLng: 'en',
    load: 'languageOnly',
    partialBundledLanguages: true,
    debug: process.env.NODE_ENV === 'development',
    react: {
      useSuspense: false,
    },
    resources: {
      en: { translation: en },
    },
  });

const RTL_LANGS = new Set(['ar', 'he', 'fa', 'ur']);

function applyDocumentDirection(lng?: string) {
  if (typeof document === 'undefined' || !document.documentElement) return;
  const base = (lng || 'en').toLowerCase().split(/[-_]/)[0];
  document.documentElement.lang = base;
  document.documentElement.dir = RTL_LANGS.has(base) ? 'rtl' : 'ltr';
}

applyDocumentDirection(initialLanguage);
i18next.on('languageChanged', applyDocumentDirection);
