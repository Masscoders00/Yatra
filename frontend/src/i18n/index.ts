import i18n from 'i18next';
import LanguageDetector from 'i18next-browser-languagedetector';
import { initReactI18next } from 'react-i18next';
import en from './en.json';
import hi from './hi.json';

// Screen readers and browser translation rely on the page language.
i18n.on('languageChanged', () => { document.documentElement.lang = i18n.resolvedLanguage ?? 'en'; });

void i18n
  .use(LanguageDetector)
  .use(initReactI18next)
  .init({
    resources: { en: { translation: en }, hi: { translation: hi } },
    fallbackLng: 'en',
    supportedLngs: ['en', 'hi'],
    interpolation: { escapeValue: false },
  });

export default i18n;
