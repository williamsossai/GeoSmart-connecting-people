import React, { useEffect, useRef, useState } from 'react';
import { Check, MoreVertical } from 'lucide-react';

export interface OverflowMenuItem {
  id: string;
  label: string;
  icon?: React.ReactNode;
  onClick: () => void;
  disabled?: boolean;
  destructive?: boolean;
  active?: boolean;
  badge?: string | number | null;
  dividerBefore?: boolean;
}

interface OverflowMenuProps {
  label: string;
  items: OverflowMenuItem[];
  hasIndicatorDot?: boolean;
  align?: 'left' | 'right';
  buttonClassName?: string;
  iconClassName?: string;
}

export const OverflowMenu: React.FC<OverflowMenuProps> = ({
  label,
  items,
  hasIndicatorDot = false,
  align = 'right',
  buttonClassName = '',
  iconClassName = 'h-4 w-4',
}) => {
  const [open, setOpen] = useState(false);
  const containerRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;

    const handlePointerDown = (event: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(event.target as Node)) {
        setOpen(false);
      }
    };

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setOpen(false);
      }
    };

    document.addEventListener('mousedown', handlePointerDown);
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('mousedown', handlePointerDown);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [open]);

  if (items.length === 0) return null;

  return (
    <div
      ref={containerRef}
      className="relative inline-flex"
      onClick={(event) => event.stopPropagation()}
    >
      <button
        type="button"
        aria-label={label}
        aria-haspopup="menu"
        aria-expanded={open}
        onClick={(event) => {
          event.stopPropagation();
          setOpen((prev) => !prev);
        }}
        className={
          buttonClassName ||
          'relative inline-flex min-h-10 min-w-10 items-center justify-center rounded-xl border border-slate-200 bg-white text-slate-600 transition hover:bg-slate-50 hover:text-slate-900 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#05224C]'
        }
      >
        <MoreVertical className={iconClassName} aria-hidden="true" />
        {hasIndicatorDot && (
          <span
            aria-hidden="true"
            className="absolute right-2 top-2 h-2 w-2 rounded-full bg-amber-500 ring-2 ring-white"
          />
        )}
      </button>

      {open && (
        <div
          role="menu"
          aria-label={label}
          className={`absolute top-full z-50 mt-1.5 min-w-[200px] rounded-xl border border-slate-200 bg-white py-1.5 shadow-xl ${
            align === 'right' ? 'right-0' : 'left-0'
          }`}
        >
          {items.map((item) => (
            <React.Fragment key={item.id}>
              {item.dividerBefore && <div className="my-1 border-t border-slate-100" />}
              <button
                type="button"
                role="menuitem"
                disabled={item.disabled}
                onClick={(event) => {
                  event.stopPropagation();
                  setOpen(false);
                  item.onClick();
                }}
                className={`flex w-full min-h-10 items-center justify-between gap-3 px-3.5 py-2 text-left text-xs font-medium transition disabled:cursor-not-allowed disabled:opacity-50 ${
                  item.destructive
                    ? 'text-red-600 hover:bg-red-50'
                    : item.active
                    ? 'bg-sky-50/70 font-semibold text-[#05224C]'
                    : 'text-slate-700 hover:bg-slate-50 hover:text-slate-900'
                }`}
              >
                <span className="flex min-w-0 items-center gap-2.5">
                  {item.icon && (
                    <span className={`shrink-0 ${item.destructive ? 'text-red-500' : 'text-slate-500'}`}>
                      {item.icon}
                    </span>
                  )}
                  <span className="truncate">{item.label}</span>
                </span>
                <span className="flex shrink-0 items-center gap-1.5">
                  {item.badge !== undefined && item.badge !== null && item.badge !== 0 && (
                    <span className="text-[11px] font-bold text-[#05224C]">{item.badge}</span>
                  )}
                  {item.active && <Check className="h-3.5 w-3.5 text-[#05224C]" aria-hidden="true" />}
                </span>
              </button>
            </React.Fragment>
          ))}
        </div>
      )}
    </div>
  );
};
