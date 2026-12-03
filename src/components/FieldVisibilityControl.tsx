import React, { useEffect, useRef, useState } from 'react';
import { Check, Globe, Lock, Users } from 'lucide-react';
import type { FieldVisibilityLevel } from '../types.ts';
import { describeFieldAudience, type AudienceContext } from '../lib/profile-visibility.ts';
import { useTranslation } from '../i18n/LanguageContext.tsx';

interface FieldVisibilityControlProps {
  fieldLabel: string;
  value: FieldVisibilityLevel;
  onChange: (next: FieldVisibilityLevel) => void;
  disabled?: boolean;
  audienceContext?: AudienceContext;
  showAudienceText?: boolean;
  compact?: boolean;
  variant?: 'segmented' | 'icon';
}

const OPTIONS: Array<{
  value: FieldVisibilityLevel;
  translationKey: 'fieldVisibility.private' | 'fieldVisibility.kin' | 'fieldVisibility.community';
  hint: string;
}> = [
  {
    value: 'private',
    translationKey: 'fieldVisibility.private',
    hint: 'Only you can see this',
  },
  {
    value: 'kin',
    translationKey: 'fieldVisibility.kin',
    hint: 'Connected family accounts only',
  },
  {
    value: 'community',
    translationKey: 'fieldVisibility.community',
    hint: 'Linked communities and your kin',
  },
];

export const FieldVisibilityControl: React.FC<FieldVisibilityControlProps> = ({
  fieldLabel,
  value,
  onChange,
  disabled = false,
  audienceContext,
  showAudienceText = true,
  compact = false,
  variant = 'segmented',
}) => {
  const { t } = useTranslation();
  const [menuOpen, setMenuOpen] = useState(false);
  const containerRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!menuOpen) return;
    const handlePointerDown = (event: PointerEvent) => {
      if (containerRef.current && !containerRef.current.contains(event.target as Node)) {
        setMenuOpen(false);
      }
    };
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setMenuOpen(false);
      }
    };
    document.addEventListener('pointerdown', handlePointerDown);
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('pointerdown', handlePointerDown);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [menuOpen]);

  if (variant === 'icon') {
    const activeOpt = OPTIONS.find((o) => o.value === value) || OPTIONS[0];
    const CurrentIcon = value === 'private' ? Lock : value === 'kin' ? Users : Globe;
    const iconColorClass =
      value === 'private'
        ? 'text-slate-400 group-hover:text-slate-700'
        : value === 'kin'
          ? 'text-sky-600'
          : 'text-emerald-600';
    const buttonBgClass =
      value === 'private'
        ? 'border-slate-200/80 bg-white hover:bg-slate-50'
        : value === 'kin'
          ? 'border-sky-200 bg-sky-50/70 hover:bg-sky-50'
          : 'border-emerald-200 bg-emerald-50/70 hover:bg-emerald-50';

    return (
      <div ref={containerRef} className="relative inline-flex items-center">
        <button
          type="button"
          disabled={disabled}
          aria-haspopup="menu"
          aria-expanded={menuOpen}
          aria-label={`${fieldLabel} visibility: ${t(activeOpt.translationKey)}. Change who can see this.`}
          title={`${t(activeOpt.translationKey)} — ${activeOpt.hint} (tap to change)`}
          onClick={() => setMenuOpen((prev) => !prev)}
          className={`group inline-flex min-h-10 min-w-10 items-center justify-center rounded-lg border transition disabled:opacity-50 ${buttonBgClass}`}
        >
          <CurrentIcon className={`w-4 h-4 ${iconColorClass}`} />
        </button>

        {menuOpen && (
          <div
            role="menu"
            aria-label={`Who can see ${fieldLabel}`}
            className="absolute right-0 top-full mt-1.5 z-30 w-64 rounded-xl border border-slate-200 bg-white p-1.5 shadow-lg"
          >
            <div className="px-2.5 py-1.5 border-b border-slate-100 mb-1">
              <p className="text-[11px] font-semibold text-slate-500">
                Who can see {fieldLabel}
              </p>
            </div>
            {OPTIONS.map((opt) => {
              const active = value === opt.value;
              const Icon = opt.value === 'private' ? Lock : opt.value === 'kin' ? Users : Globe;
              return (
                <button
                  key={opt.value}
                  type="button"
                  role="menuitemradio"
                  aria-checked={active}
                  disabled={disabled}
                  onClick={() => {
                    setMenuOpen(false);
                    if (!disabled && opt.value !== value) {
                      onChange(opt.value);
                    }
                  }}
                  className={`w-full min-h-11 px-2.5 py-2 rounded-lg text-left flex items-center justify-between gap-2 transition ${
                    active ? 'bg-[#05224C]/5 text-[#05224C]' : 'text-slate-700 hover:bg-slate-50'
                  }`}
                >
                  <div className="flex items-start gap-2.5 min-w-0">
                    <Icon
                      className={`w-4 h-4 mt-0.5 shrink-0 ${
                        opt.value === 'private'
                          ? 'text-slate-500'
                          : opt.value === 'kin'
                            ? 'text-sky-600'
                            : 'text-emerald-600'
                      }`}
                    />
                    <div className="min-w-0">
                      <span className="block text-xs font-semibold leading-tight">
                        {t(opt.translationKey)}
                      </span>
                      <span className="block text-[11px] text-slate-500 leading-snug mt-0.5">
                        {opt.hint}
                      </span>
                    </div>
                  </div>
                  {active && <Check className="w-4 h-4 text-[#05224C] shrink-0" />}
                </button>
              );
            })}
          </div>
        )}
      </div>
    );
  }

  return (
    <div className="space-y-1.5">
      <div
        role="group"
        aria-label={`Who can see ${fieldLabel}`}
        className="inline-flex w-full sm:w-auto rounded-lg border border-slate-200 bg-slate-50 p-0.5 gap-0.5"
      >
        {OPTIONS.map((opt) => {
          const active = value === opt.value;
          const Icon = opt.value === 'private' ? Lock : opt.value === 'kin' ? Users : Globe;
          return (
            <button
              key={opt.value}
              type="button"
              disabled={disabled}
              aria-pressed={active}
              onClick={() => {
                if (!disabled && opt.value !== value) {
                  onChange(opt.value);
                }
              }}
              className={`flex-1 sm:flex-initial inline-flex items-center justify-center gap-1.5 rounded-md px-2.5 text-xs font-semibold transition disabled:opacity-50 ${
                compact ? 'min-h-10 sm:min-h-8 py-1' : 'min-h-11 sm:min-h-9 py-1.5'
              } ${
                active
                  ? 'bg-[#05224C] text-white shadow-2xs'
                  : 'text-slate-600 hover:bg-white hover:text-slate-900'
              }`}
            >
              <Icon
                className={`w-3.5 h-3.5 shrink-0 ${
                  active
                    ? 'text-sky-200'
                    : opt.value === 'private'
                      ? 'text-slate-500'
                      : opt.value === 'kin'
                        ? 'text-sky-600'
                        : 'text-emerald-600'
                }`}
              />
              <span>{t(opt.translationKey)}</span>
            </button>
          );
        })}
      </div>

      {showAudienceText && audienceContext && (
        <p className="text-xs leading-snug text-slate-500">
          {describeFieldAudience(value, audienceContext)}
        </p>
      )}
    </div>
  );
};
