import React from 'react';

interface GeoSmartBrandMarkProps {
  showBadge?: boolean;
  showWordmark?: boolean;
  size?: 'sm' | 'md' | 'lg';
  tone?: 'default' | 'on-green';
  className?: string;
}

export const GeoSmartBrandMark: React.FC<GeoSmartBrandMarkProps> = ({
  showBadge = true,
  showWordmark = true,
  size = 'md',
  tone = 'default',
  className = '',
}) => {
  const badgeSizeClass =
    size === 'lg'
      ? 'h-12 w-12 rounded-xl text-[20px]'
      : size === 'sm'
        ? 'h-6 w-6 rounded-md text-[11px]'
        : 'h-8 w-8 rounded-lg text-[13px]';

  const badgeToneClass =
    tone === 'on-green'
      ? 'bg-gs-surface/15 text-gs-on-green-label'
      : 'bg-gs-green text-white';

  const textClass =
    size === 'lg'
      ? 'text-2xl font-bold tracking-tight'
      : size === 'sm'
        ? 'text-[14px] font-bold tracking-tight'
        : showBadge
          ? 'text-[17px] sm:text-[18px] font-bold tracking-tight'
          : 'text-[19px] sm:text-[20px] font-bold tracking-tight';

  const wordmarkToneClass =
    tone === 'on-green'
      ? 'text-gs-surface'
      : showBadge
        ? 'text-gs-text'
        : 'text-gs-green';

  return (
    <span className={`inline-flex items-center gap-2 whitespace-nowrap shrink-0 ${className}`}>
      {showBadge && (
        <span
          aria-hidden="true"
          className={`inline-flex shrink-0 items-center justify-center font-bold tracking-tight select-none ${badgeSizeClass} ${badgeToneClass}`}
        >
          GS
        </span>
      )}
      {showWordmark && <span className={`${textClass} ${wordmarkToneClass}`}>GeoSmart</span>}
    </span>
  );
};
