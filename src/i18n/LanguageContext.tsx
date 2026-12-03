import React, { createContext, useCallback, useContext, useEffect, useState } from 'react';
import {
  translate,
  UI_LANGUAGES,
  type SupportedUiLocale,
  type TranslationKey,
  type UiLanguageOption,
} from './translations.ts';

const LOCALE_STORAGE_KEY = 'geosmart_ui_locale';

function readStoredLocale(): SupportedUiLocale {
  if (typeof window === 'undefined') return 'en';
  try {
    const saved = window.localStorage.getItem(LOCALE_STORAGE_KEY);
    if (saved && UI_LANGUAGES.some((item) => item.code === saved)) {
      return saved as SupportedUiLocale;
    }
  } catch {
    // Ignore storage restriction on private browsing
  }
  return 'en';
}

interface LanguageContextValue {
  locale: SupportedUiLocale;
  activeLanguage: UiLanguageOption;
  languages: UiLanguageOption[];
  setLocale: (next: SupportedUiLocale) => void;
  t: (key: TranslationKey, vars?: Record<string, string | number>) => string;
}

const LanguageContext = createContext<LanguageContextValue | undefined>(undefined);

export const LanguageProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [locale, setLocaleState] = useState<SupportedUiLocale>(readStoredLocale);

  useEffect(() => {
    try {
      window.localStorage.setItem(LOCALE_STORAGE_KEY, locale);
    } catch {
      // Ignore
    }
    if (typeof document !== 'undefined') {
      document.documentElement.lang = locale;
    }
  }, [locale]);

  const setLocale = useCallback((next: SupportedUiLocale) => {
    setLocaleState(next);
  }, []);

  const t = useCallback(
    (key: TranslationKey, vars?: Record<string, string | number>) => translate(locale, key, vars),
    [locale],
  );

  const activeLanguage =
    UI_LANGUAGES.find((item) => item.code === locale) || UI_LANGUAGES[0];

  return (
    <LanguageContext.Provider
      value={{
        locale,
        activeLanguage,
        languages: UI_LANGUAGES,
        setLocale,
        t,
      }}
    >
      {children}
    </LanguageContext.Provider>
  );
};

export function useTranslation(): LanguageContextValue {
  const ctx = useContext(LanguageContext);
  if (!ctx) {
    // Graceful fallback if ever rendered outside LanguageProvider (e.g., ErrorBoundary fallback)
    return {
      locale: 'en',
      activeLanguage: UI_LANGUAGES[0],
      languages: UI_LANGUAGES,
      setLocale: () => {},
      t: (key, vars) => translate('en', key, vars),
    };
  }
  return ctx;
}
