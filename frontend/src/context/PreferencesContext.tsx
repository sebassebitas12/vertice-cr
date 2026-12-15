import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from 'react';

export type ThemeMode = 'dark' | 'light' | 'system';
export type LocaleCode = 'es' | 'en';

interface PreferencesState {
  theme: ThemeMode;
  locale: LocaleCode;
  fontScale: number;
  reducedMotion: boolean;
  highContrast: boolean;
}

interface PreferencesContextValue extends PreferencesState {
  resolvedTheme: 'dark' | 'light';
  voiceMode: boolean;
  voiceSpeaking: boolean;
  setTheme: (theme: ThemeMode) => void;
  setLocale: (locale: LocaleCode) => void;
  stepFontScale: (delta: number) => void;
  toggleReducedMotion: () => void;
  toggleHighContrast: () => void;
  toggleVoiceMode: () => void;
  speakSectionText: (text: string, onDone?: () => void) => void;
  stopSpeaking: () => void;
}

const STORAGE_KEY = 'vertice_ui_prefs_v1';

const DEFAULT_PREFS: PreferencesState = {
  theme: 'dark',
  locale: 'es',
  fontScale: 100,
  reducedMotion: false,
  highContrast: false,
};

function loadInitialPrefs(): PreferencesState {
  if (typeof window === 'undefined') return DEFAULT_PREFS;
  try {
    if (localStorage.getItem('vc_preferences_v1') !== 'yes') return DEFAULT_PREFS;
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return DEFAULT_PREFS;
    const parsed = JSON.parse(raw) as Partial<PreferencesState>;
    const scale = Number(parsed.fontScale);
    return {
      theme: parsed.theme === 'light' || parsed.theme === 'system' ? parsed.theme : 'dark',
      locale: parsed.locale === 'en' ? 'en' : 'es',
      fontScale: Number.isFinite(scale) ? Math.min(150, Math.max(85, scale)) : 100,
      reducedMotion: Boolean(parsed.reducedMotion),
      highContrast: Boolean(parsed.highContrast),
    };
  } catch {
    return DEFAULT_PREFS;
  }
}

const PreferencesContext = createContext<PreferencesContextValue | null>(null);

export function PreferencesProvider({ children }: { children: ReactNode }) {
  const [prefs, setPrefs] = useState<PreferencesState>(loadInitialPrefs);
  const [systemDark, setSystemDark] = useState<boolean>(() => {
    if (typeof window === 'undefined' || !window.matchMedia) return true;
    return window.matchMedia('(prefers-color-scheme: dark)').matches;
  });
  const [voiceMode, setVoiceMode] = useState(false);
  const [voiceSpeaking, setVoiceSpeaking] = useState(false);

  useEffect(() => {
    if (typeof window === 'undefined' || !window.matchMedia) return;
    const mql = window.matchMedia('(prefers-color-scheme: dark)');
    const onChange = (e: MediaQueryListEvent) => setSystemDark(e.matches);
    mql.addEventListener('change', onChange);
    return () => mql.removeEventListener('change', onChange);
  }, []);

  const resolvedTheme: 'dark' | 'light' =
    prefs.theme === 'system' ? (systemDark ? 'dark' : 'light') : prefs.theme;

  useEffect(() => {
    const root = document.documentElement;
    root.setAttribute('data-theme', resolvedTheme);
    root.setAttribute('data-contrast', prefs.highContrast ? 'high' : 'normal');
    root.setAttribute('lang', prefs.locale === 'en' ? 'en' : 'es-CR');
    root.style.fontSize = `${prefs.fontScale}%`;
    try {
      if (localStorage.getItem('vc_preferences_v1') === 'yes') localStorage.setItem(STORAGE_KEY, JSON.stringify(prefs));
      else localStorage.removeItem(STORAGE_KEY);
    } catch {
      // ignore storage quota errors
    }
  }, [prefs, resolvedTheme]);

  useEffect(() => {
    function sync() {
      try {
        if (localStorage.getItem('vc_preferences_v1') === 'yes') localStorage.setItem(STORAGE_KEY, JSON.stringify(prefs));
        else localStorage.removeItem(STORAGE_KEY);
      } catch { /* Las preferencias quedan en memoria. */ }
    }
    window.addEventListener('vc-preferences', sync);
    return () => window.removeEventListener('vc-preferences', sync);
  }, [prefs]);

  const stopSpeaking = useCallback(() => {
    if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
      window.speechSynthesis.cancel();
    }
    setVoiceSpeaking(false);
  }, []);

  useEffect(() => {
    return () => {
      if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
        window.speechSynthesis.cancel();
      }
    };
  }, []);

  const setTheme = useCallback((theme: ThemeMode) => {
    setPrefs((prev) => ({ ...prev, theme }));
  }, []);

  const setLocale = useCallback((locale: LocaleCode) => {
    setPrefs((prev) => ({ ...prev, locale }));
  }, []);

  const stepFontScale = useCallback((delta: number) => {
    setPrefs((prev) => ({
      ...prev,
      fontScale: Math.min(150, Math.max(85, prev.fontScale + delta)),
    }));
  }, []);

  const toggleReducedMotion = useCallback(() => {
    setPrefs((prev) => ({ ...prev, reducedMotion: !prev.reducedMotion }));
  }, []);

  const toggleHighContrast = useCallback(() => {
    setPrefs((prev) => ({ ...prev, highContrast: !prev.highContrast }));
  }, []);

  const toggleVoiceMode = useCallback(() => {
    setVoiceMode((prev) => {
      if (prev) {
        stopSpeaking();
      }
      return !prev;
    });
  }, [stopSpeaking]);

  const speakSectionText = useCallback(
    (rawText: string, onDone?: () => void) => {
      if (typeof window === 'undefined' || !('speechSynthesis' in window)) return;
      const cleanText = rawText.replace(/\s+/g, ' ').trim();
      if (!cleanText) return;
      const synth = window.speechSynthesis;
      synth.cancel();
      const utterance = new SpeechSynthesisUtterance(cleanText.slice(0, 900));
      utterance.lang = prefs.locale === 'en' ? 'en-US' : 'es-CR';
      utterance.rate = 1.0;
      utterance.onend = () => {
        setVoiceSpeaking(false);
        onDone?.();
      };
      utterance.onerror = () => {
        setVoiceSpeaking(false);
        onDone?.();
      };
      setVoiceSpeaking(true);
      synth.speak(utterance);
    },
    [prefs.locale]
  );

  const value = useMemo<PreferencesContextValue>(
    () => ({
      ...prefs,
      resolvedTheme,
      voiceMode,
      voiceSpeaking,
      setTheme,
      setLocale,
      stepFontScale,
      toggleReducedMotion,
      toggleHighContrast,
      toggleVoiceMode,
      speakSectionText,
      stopSpeaking,
    }),
    [
      prefs,
      resolvedTheme,
      voiceMode,
      voiceSpeaking,
      setTheme,
      setLocale,
      stepFontScale,
      toggleReducedMotion,
      toggleHighContrast,
      toggleVoiceMode,
      speakSectionText,
      stopSpeaking,
    ]
  );

  return (
    <PreferencesContext.Provider value={value}>{children}</PreferencesContext.Provider>
  );
}

export function usePreferences(): PreferencesContextValue {
  const ctx = useContext(PreferencesContext);
  if (!ctx) {
    throw new Error('usePreferences must be used inside PreferencesProvider');
  }
  return ctx;
}
