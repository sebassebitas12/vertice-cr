import { useEffect, useRef } from 'react';
import { Volume2, VolumeX, X } from 'lucide-react';
import { usePreferences } from '../../context/PreferencesContext';

const BLOCK_SELECTOR = '[data-voice-block="true"], article, section, h1, h2, h3, p';

export default function VoiceReaderOverlay() {
  const {
    locale,
    voiceMode,
    voiceSpeaking,
    toggleVoiceMode,
    speakSectionText,
    stopSpeaking,
  } = usePreferences();

  const hoveredRef = useRef<HTMLElement | null>(null);
  const readingRef = useRef<HTMLElement | null>(null);

  useEffect(() => {
    const clearHighlights = () => {
      if (hoveredRef.current) {
        hoveredRef.current.removeAttribute('data-voice-hover');
        hoveredRef.current = null;
      }
      if (readingRef.current) {
        readingRef.current.removeAttribute('data-voice-reading');
        readingRef.current = null;
      }
    };

    if (!voiceMode) {
      clearHighlights();
      return;
    }

    const resolveBlock = (target: EventTarget | null): HTMLElement | null => {
      if (!(target instanceof HTMLElement)) return null;
      if (target.closest('[data-voice-toolbar="true"]')) return null;
      const mainEl = target.closest('main');
      if (!mainEl) return null;
      const match = target.closest(BLOCK_SELECTOR) as HTMLElement | null;
      if (!match || !mainEl.contains(match)) return null;
      return match;
    };

    const handleMove = (e: MouseEvent) => {
      const next = resolveBlock(e.target);
      if (hoveredRef.current === next) return;
      if (hoveredRef.current) {
        hoveredRef.current.removeAttribute('data-voice-hover');
      }
      if (next) {
        next.setAttribute('data-voice-hover', 'true');
      }
      hoveredRef.current = next;
    };

    const handleClick = (e: MouseEvent) => {
      const block = resolveBlock(e.target);
      if (!block) return;
      e.preventDefault();
      e.stopPropagation();

      if (readingRef.current) {
        readingRef.current.removeAttribute('data-voice-reading');
      }
      block.setAttribute('data-voice-reading', 'true');
      readingRef.current = block;

      const text = block.innerText || block.textContent || '';
      speakSectionText(text, () => {
        if (readingRef.current === block) {
          block.removeAttribute('data-voice-reading');
          readingRef.current = null;
        }
      });
    };

    document.addEventListener('mouseover', handleMove);
    document.addEventListener('click', handleClick, true);

    return () => {
      document.removeEventListener('mouseover', handleMove);
      document.removeEventListener('click', handleClick, true);
      clearHighlights();
    };
  }, [voiceMode, speakSectionText]);

  if (!voiceMode) return null;

  const isEs = locale === 'es';

  return (
    <div
      data-voice-toolbar="true"
      className="fixed bottom-20 left-1/2 z-50 flex -translate-x-1/2 items-center gap-3 rounded-full bg-[var(--bg-dropdown)] px-4 py-2 text-xs font-medium text-[var(--text-primary)] shadow-[var(--shadow-soft)] md:bottom-6"
    >
      <Volume2 className="h-4 w-4 shrink-0 text-[var(--accent)]" />
      <span className="whitespace-nowrap">
        {isEs
          ? 'Tocá cualquier sección para escucharla'
          : 'Click any highlighted section to listen'}
      </span>

      {voiceSpeaking && (
        <button
          type="button"
          onClick={() => {
            stopSpeaking();
            if (readingRef.current) {
              readingRef.current.removeAttribute('data-voice-reading');
              readingRef.current = null;
            }
          }}
          className="inline-flex items-center gap-1 rounded-full bg-[var(--bg-surface-hover)] px-3 py-1 text-[11px] font-semibold text-[var(--accent)] cursor-pointer"
        >
          <VolumeX className="h-3.5 w-3.5" />
          <span>{isEs ? 'Detener' : 'Stop'}</span>
        </button>
      )}

      <button
        type="button"
        onClick={toggleVoiceMode}
        aria-label={isEs ? 'Salir de lectura por voz' : 'Exit voice reader'}
        className="inline-flex items-center gap-1 rounded-full bg-[var(--accent)] px-3 py-1 text-[11px] font-semibold text-white cursor-pointer"
      >
        <X className="h-3 w-3" />
        <span>{isEs ? 'Salir' : 'Exit'}</span>
      </button>
    </div>
  );
}
