import React, { useEffect, useId, useRef, useState } from 'react';
import { Camera, Check, Mic, Plus, Video } from 'lucide-react';

export type ComposerAttachIconKind = 'photo' | 'voice' | 'video';

export interface ComposerAttachOption {
  id: string;
  label: string;
  icon: ComposerAttachIconKind;
  active?: boolean;
  onSelect: () => void;
}

interface ComposerAttachMenuProps {
  options: ComposerAttachOption[];
  disabled?: boolean;
  buttonLabel?: string;
  activeSummary?: string | null;
  placement?: 'up' | 'down';
}

const renderOptionIcon = (icon: ComposerAttachIconKind) => {
  switch (icon) {
    case 'photo':
      return <Camera className="h-4 w-4 text-gs-green shrink-0" aria-hidden="true" />;
    case 'voice':
      return <Mic className="h-4 w-4 text-gs-green shrink-0" aria-hidden="true" />;
    case 'video':
      return <Video className="h-4 w-4 text-gs-green shrink-0" aria-hidden="true" />;
  }
};

export const ComposerAttachMenu: React.FC<ComposerAttachMenuProps> = ({
  options,
  disabled = false,
  buttonLabel = 'Attach photo, voice, or video',
  activeSummary = null,
  placement = 'up',
}) => {
  const [open, setOpen] = useState(false);
  const containerRef = useRef<HTMLDivElement | null>(null);
  const menuId = useId();

  useEffect(() => {
    if (!open) return;

    const handlePointerDown = (event: MouseEvent | TouchEvent) => {
      if (!containerRef.current) return;
      if (!containerRef.current.contains(event.target as Node)) {
        setOpen(false);
      }
    };

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setOpen(false);
      }
    };

    document.addEventListener('mousedown', handlePointerDown);
    document.addEventListener('touchstart', handlePointerDown, { passive: true });
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('mousedown', handlePointerDown);
      document.removeEventListener('touchstart', handlePointerDown);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [open]);

  if (options.length === 0) return null;

  return (
    <div ref={containerRef} className="relative inline-flex items-center gap-2">
      <button
        type="button"
        disabled={disabled}
        aria-label={buttonLabel}
        aria-haspopup="menu"
        aria-expanded={open}
        aria-controls={open ? menuId : undefined}
        onClick={() => setOpen((prev) => !prev)}
        className={`flex h-11 w-11 shrink-0 items-center justify-center rounded-full border transition focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-gs-green disabled:opacity-50 ${
          open
            ? 'border-gs-green bg-gs-green text-white'
            : activeSummary
              ? 'border-gs-green/45 bg-gs-green-tint text-gs-green hover:bg-gs-green/15'
              : 'border-gs-border bg-gs-surface text-gs-text hover:border-gs-green/45 hover:bg-gs-green-tint hover:text-gs-green'
        }`}
      >
        <Plus
          className={`h-5 w-5 transition-transform duration-150 ${open ? 'rotate-45' : ''}`}
          aria-hidden="true"
        />
      </button>

      {activeSummary && (
        <span className="text-[12px] font-medium text-gs-muted truncate max-w-[180px] sm:max-w-[260px]">
          {activeSummary}
        </span>
      )}

      {open && (
        <div
          id={menuId}
          role="menu"
          aria-label="Attach media options"
          className={`absolute left-0 z-40 min-w-[196px] rounded-2xl border border-gs-border bg-gs-surface p-1.5 shadow-lg ${
            placement === 'up' ? 'bottom-full mb-2' : 'top-full mt-2'
          }`}
        >
          {options.map((opt) => (
            <button
              key={opt.id}
              type="button"
              role="menuitem"
              onClick={() => {
                setOpen(false);
                opt.onSelect();
              }}
              className={`flex min-h-11 w-full items-center justify-between gap-2.5 rounded-xl px-3 py-2 text-left text-[14px] font-semibold transition focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-gs-green ${
                opt.active
                  ? 'bg-gs-green-tint text-gs-green'
                  : 'text-gs-text hover:bg-gs-field'
              }`}
            >
              <span className="inline-flex items-center gap-2.5 whitespace-nowrap">
                {renderOptionIcon(opt.icon)}
                <span>{opt.label}</span>
              </span>
              {opt.active && <Check className="h-4 w-4 text-gs-green shrink-0" aria-hidden="true" />}
            </button>
          ))}
        </div>
      )}
    </div>
  );
};
