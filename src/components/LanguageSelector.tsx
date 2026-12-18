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
      <div className={`rounded-2xl border border-gs-border bg-gs-surface p-4 space-y-2.5 ${className}`}>
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="space-y-0.5 min-w-0">
            <label
              htmlFor="geosmart-language-select-full"
              className="text-xs font-bold text-gs-text flex items-center gap-1.5"
            >
              <Globe className="w-3.5 h-3.5 text-gs-green shrink-0" aria-hidden="true" />
              <span>{t('language.preferenceTitle')}</span>
            </label>
            <p className="text-[11px] text-gs-muted leading-relaxed">
              {t('language.preferenceDesc')}
            </p>
          </div>
          <select
            id="geosmart-language-select-full"
            aria-label={t('language.ariaLabel')}
            value={locale}
            onChange={(e) => setLocale(e.target.value as SupportedUiLocale)}
            className="min-h-11 max-w-full rounded-xl border border-gs-border bg-gs-field px-3 py-2 text-xs font-semibold text-gs-text focus:outline-none focus:ring-2 focus:ring-gs-green shrink-0"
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
          <p className="text-[11px] text-gs-text bg-gs-green-tint border border-gs-border rounded-xl px-3 py-2">
            {t('language.fallbackNote', { language: activeLanguage.label })}
          </p>
        )}
      </div>
    );
  }

  return (
    <div className={`inline-flex max-w-full items-center gap-1.5 ${className}`}>
      <Globe className="w-3.5 h-3.5 text-gs-muted shrink-0" aria-hidden="true" />
      <label className="sr-only" htmlFor="geosmart-language-select-compact">
        {t('language.label')}
      </label>
      <select
        id="geosmart-language-select-compact"
        aria-label={t('language.ariaLabel')}
        value={locale}
        onChange={(e) => setLocale(e.target.value as SupportedUiLocale)}
        className="min-h-11 max-w-full rounded-xl border border-gs-border bg-gs-surface px-2.5 py-1.5 text-xs font-medium text-gs-text hover:bg-gs-field focus:outline-none focus:ring-2 focus:ring-gs-green"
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
