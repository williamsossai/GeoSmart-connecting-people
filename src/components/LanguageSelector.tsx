import React from 'react';
import { Globe } from 'lucide-react';
import { useTranslation } from '../i18n/LanguageContext.tsx';
import type { SupportedUiLocale } from '../i18n/translations.ts';

interface LanguageSelectorProps {
  /** 'compact' fits footer, auth screen, or menu; 'full' fits Settings > Preferences */
  variant?: 'compact' | 'full';
  className?: string;
}

export const LanguageSelector: React.FC<LanguageSelectorProps> = ({
  variant = 'compact',
  className = '',
}) => {
  const { locale, activeLanguage, languages, setLocale, t } = useTranslation();

  if (variant === 'full') {
    return (
      <div className={`rounded-xl border border-slate-200 bg-white p-4 space-y-2.5 ${className}`}>
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="space-y-0.5">
            <label
              htmlFor="geosmart-language-select-full"
              className="text-xs font-bold text-slate-900 flex items-center gap-1.5"
            >
              <Globe className="w-3.5 h-3.5 text-sky-700" aria-hidden="true" />
              <span>{t('language.preferenceTitle')}</span>
            </label>
            <p className="text-[11px] text-slate-500 leading-relaxed">
              {t('language.preferenceDesc')}
            </p>
          </div>
          <select
            id="geosmart-language-select-full"
            aria-label={t('language.ariaLabel')}
            value={locale}
            onChange={(e) => setLocale(e.target.value as SupportedUiLocale)}
            className="min-h-10 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-800 focus:outline-none focus:ring-2 focus:ring-[#05224C] shrink-0"
          >
            {languages.map((lang) => (
              <option key={lang.code} value={lang.code}>
                {lang.ready
                  ? lang.label
                  : `${lang.label} (${lang.nativeLabel}) · ${t('language.comingSoonSuffix')}`}
              </option>
            ))}
          </select>
        </div>

        {!activeLanguage.ready && (
          <p className="text-[11px] text-sky-800 bg-sky-50 border border-sky-200 rounded-lg px-3 py-2">
            {t('language.fallbackNote', { language: activeLanguage.label })}
          </p>
        )}
      </div>
    );
  }

  return (
    <div className={`inline-flex items-center gap-1.5 ${className}`}>
      <Globe className="w-3.5 h-3.5 text-slate-400 shrink-0" aria-hidden="true" />
      <label className="sr-only" htmlFor="geosmart-language-select-compact">
        {t('language.label')}
      </label>
      <select
        id="geosmart-language-select-compact"
        aria-label={t('language.ariaLabel')}
        value={locale}
        onChange={(e) => setLocale(e.target.value as SupportedUiLocale)}
        className="min-h-9 rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-xs font-medium text-slate-700 hover:border-slate-300 focus:outline-none focus:ring-2 focus:ring-[#05224C]"
      >
        {languages.map((lang) => (
          <option key={lang.code} value={lang.code}>
            {lang.ready ? lang.label : `${lang.label} · ${t('language.comingSoonSuffix')}`}
          </option>
        ))}
      </select>
    </div>
  );
};
