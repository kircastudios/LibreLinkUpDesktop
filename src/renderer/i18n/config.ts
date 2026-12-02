import i18next from 'i18next';
import { initReactI18next } from 'react-i18next';
import ar from './ar.json';
import bs from './bs.json';
import cs from './cs.json';
import de from './de.json';
import el from './el.json';
import en from './en.json';
import es from './es.json';
import fr from './fr.json';
import it from './it.json';
import no from './no.json';
import ru from './ru.json';
import si from './si.json';
import sv from './sv.json';
import ta from './ta.json';
import tr from './tr.json';

i18next.use(initReactI18next).init({
  fallbackLng: 'en',
  debug: process.env.NODE_ENV === 'development',
  resources: {
    ar: { translation: ar },
    bs: { translation: bs },
    cs: { translation: cs },
    de: { translation: de },
    el: { translation: el },
    en: { translation: en },
    es: { translation: es },
    fr: { translation: fr },
    it: { translation: it },
    no: { translation: no },
    ru: { translation: ru },
    si: { translation: si },
    sv: { translation: sv },
    ta: { translation: ta },
    tr: { translation: tr },
  },
});

const RTL_LANGS = new Set(['ar', 'he', 'fa', 'ur']);

function applyDocumentDirection(lng?: string) {
  if (typeof document === 'undefined' || !document.documentElement) return;
  const base = (lng || 'en').toLowerCase().split(/[-_]/)[0];
  document.documentElement.lang = base;
  document.documentElement.dir = RTL_LANGS.has(base) ? 'rtl' : 'ltr';
}

applyDocumentDirection(i18next.language);
i18next.on('languageChanged', applyDocumentDirection);
