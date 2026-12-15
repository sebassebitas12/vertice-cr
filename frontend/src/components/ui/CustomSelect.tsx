import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { ChevronDown } from 'lucide-react';

export interface CustomSelectOption {
  value: string;
  label: string;
}

interface CustomSelectProps {
  value: string;
  onChange: (value: string) => void;
  options: CustomSelectOption[];
  placeholder?: string;
  ariaLabel?: string;
  className?: string;
}

interface MenuCoords {
  left: number;
  top?: number;
  bottom?: number;
  minWidth: number;
  maxWidth: number;
  maxHeight: number;
}

export default function CustomSelect({
  value,
  onChange,
  options,
  placeholder = 'Elegir opción',
  ariaLabel,
  className = '',
}: CustomSelectProps) {
  const [open, setOpen] = useState(false);
  const [coords, setCoords] = useState<MenuCoords | null>(null);
  const rootRef = useRef<HTMLDivElement>(null);
  const buttonRef = useRef<HTMLButtonElement>(null);
  const listRef = useRef<HTMLUListElement>(null);

  const updatePosition = useCallback(() => {
    const btn = buttonRef.current;
    if (!btn) return;
    const rect = btn.getBoundingClientRect();
    const margin = 12;
    const gap = 6;
    const spaceBelow = window.innerHeight - rect.bottom - margin;
    const spaceAbove = rect.top - margin;
    const openUpward = spaceBelow < 240 && spaceAbove > spaceBelow;

    const maxWidth = Math.min(416, window.innerWidth - margin * 2);
    const minWidth = Math.min(rect.width, maxWidth);
    const left = Math.max(margin, Math.min(rect.left, window.innerWidth - minWidth - margin));

    if (openUpward) {
      setCoords({
        left,
        bottom: window.innerHeight - rect.top + gap,
        minWidth,
        maxWidth,
        maxHeight: Math.max(140, Math.min(288, spaceAbove - gap)),
      });
    } else {
      setCoords({
        left,
        top: rect.bottom + gap,
        minWidth,
        maxWidth,
        maxHeight: Math.max(140, Math.min(288, spaceBelow - gap)),
      });
    }
  }, []);

  useLayoutEffect(() => {
    if (!open) return;
    updatePosition();
  }, [open, updatePosition]);

  useEffect(() => {
    if (!open) return;
    const handleOutside = (e: MouseEvent) => {
      const target = e.target as Node;
      if (
        rootRef.current?.contains(target) ||
        listRef.current?.contains(target)
      ) {
        return;
      }
      setOpen(false);
    };
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false);
    };
    const handleScrollOrResize = (e: Event) => {
      if (listRef.current && e.target instanceof Node && listRef.current.contains(e.target)) {
        return;
      }
      updatePosition();
    };
    document.addEventListener('mousedown', handleOutside);
    document.addEventListener('keydown', handleKey);
    window.addEventListener('resize', handleScrollOrResize);
    window.addEventListener('scroll', handleScrollOrResize, true);
    return () => {
      document.removeEventListener('mousedown', handleOutside);
      document.removeEventListener('keydown', handleKey);
      window.removeEventListener('resize', handleScrollOrResize);
      window.removeEventListener('scroll', handleScrollOrResize, true);
    };
  }, [open, updatePosition]);

  const current = options.find((opt) => opt.value === value);

  return (
    <div ref={rootRef} className={`relative ${className}`}>
      <button
        ref={buttonRef}
        type="button"
        aria-label={ariaLabel}
        aria-expanded={open}
        title={current ? current.label : placeholder}
        onClick={() => setOpen((prev) => !prev)}
        className="flex w-full items-center justify-between gap-3 rounded-xl border border-[var(--hairline)] bg-[var(--bg-dropdown)] px-3.5 py-2.5 text-left text-sm text-[var(--text-primary)] transition hover:bg-[var(--bg-surface-hover)] cursor-pointer"
      >
        <span className="truncate">{current ? current.label : placeholder}</span>
        <ChevronDown
          className={`h-4 w-4 shrink-0 text-[var(--text-muted)] transition-transform ${
            open ? 'rotate-180' : ''
          }`}
        />
      </button>

      {open &&
        coords &&
        typeof document !== 'undefined' &&
        createPortal(
          <ul
            ref={listRef}
            role="listbox"
            style={{
              position: 'fixed',
              left: coords.left,
              top: coords.top,
              bottom: coords.bottom,
              minWidth: coords.minWidth,
              maxWidth: coords.maxWidth,
              maxHeight: coords.maxHeight,
            }}
            className="z-[200] overflow-y-auto rounded-xl border border-[var(--hairline)] bg-[var(--bg-dropdown)] p-1.5 shadow-[var(--shadow-soft)]"
          >
            {options.map((opt) => {
              const active = opt.value === value;
              return (
                <li key={opt.value} role="option" aria-selected={active}>
                  <button
                    type="button"
                    onClick={() => {
                      onChange(opt.value);
                      setOpen(false);
                    }}
                    className={`flex w-full items-start gap-2.5 rounded-lg px-3 py-2 text-left text-sm transition cursor-pointer ${
                      active
                        ? 'bg-[var(--bg-surface-hover)] font-medium text-[var(--text-primary)]'
                        : 'text-[var(--text-secondary)] hover:bg-[var(--bg-surface-hover)] hover:text-[var(--text-primary)]'
                    }`}
                  >
                    <span
                      className={`mt-1.5 h-2 w-2 shrink-0 rounded-full ${
                        active ? 'bg-[var(--accent)]' : 'bg-[var(--text-muted)]/40'
                      }`}
                    />
                    <span className="whitespace-normal break-words leading-snug">
                      {opt.label}
                    </span>
                  </button>
                </li>
              );
            })}
          </ul>,
          document.body
        )}
    </div>
  );
}
