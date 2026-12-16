import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import { fetchMe, logoutSession } from '../api/catalogApi';
import {
  clearAuthClientState,
  refreshSessionOnce,
  resetAuthClientState,
  SESSION_EXPIRED_EVENT,
} from '../api/client';
import type { AuthUser } from '../types/catalog';

const SESSION_KEYS_TO_CLEAR = [
  'vertice_last_completed_order',
  'vertice_checkout_delivery_v1',
  'vertice_checkout_addr_v1',
  'vertice_quote_draft_v1',
];

function clearUserSessionArtifacts() {
  clearAuthClientState();
  if (typeof window === 'undefined') return;
  try {
    for (const key of SESSION_KEYS_TO_CLEAR) {
      window.sessionStorage.removeItem(key);
    }
  } catch {
    // ignore storage errors
  }
}

interface AuthContextValue {
  user: AuthUser | null;
  loading: boolean;
  sessionExpiredNotice: string | null;
  dismissSessionExpiredNotice: () => void;
  refreshUser: () => Promise<void>;
  signOut: () => Promise<void>;
}

const AUTH_CHANNEL_NAME = 'vertice-cr-auth-sync';
const PROACTIVE_REFRESH_MS = 12 * 60 * 1000; // Renueva silenciosamente cada 12 min (antes de los 15 min del access token)

const AuthContext = createContext<AuthContextValue | null>(null);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<AuthUser | null>(null);
  const [loading, setLoading] = useState(true);
  const [sessionExpiredNotice, setSessionExpiredNotice] = useState<string | null>(null);
  const lastActivityRef = useRef<number>(Date.now());
  const channelRef = useRef<BroadcastChannel | null>(null);

  const dismissSessionExpiredNotice = useCallback(() => setSessionExpiredNotice(null), []);

  const broadcastAuthEvent = useCallback((type: 'LOGIN' | 'LOGOUT') => {
    try {
      channelRef.current?.postMessage({ type, ts: Date.now() });
    } catch {
      // ignore BroadcastChannel unsupported errors
    }
  }, []);

  const refreshUser = useCallback(async () => {
    resetAuthClientState();
    setLoading(true);
    try {
      const res = await fetchMe();
      setUser(res?.user ?? null);
      if (res?.user) {
        setSessionExpiredNotice(null);
        lastActivityRef.current = Date.now();
        broadcastAuthEvent('LOGIN');
      }
    } finally {
      setLoading(false);
    }
  }, [broadcastAuthEvent]);

  // Carga inicial de sesión (si el access token de 15 min venció, client.ts rota el refresh de 7 días automáticamente)
  useEffect(() => {
    let active = true;
    (async () => {
      setLoading(true);
      try {
        const res = await fetchMe();
        if (active) {
          setUser(res?.user ?? null);
        }
      } finally {
        if (active) setLoading(false);
      }
    })();
    return () => {
      active = false;
    };
  }, []);

  // Sincronización entre pestañas (si cerrás o iniciás sesión en una pestaña, todas se enteran)
  useEffect(() => {
    if (typeof BroadcastChannel === 'undefined') return;
    const ch = new BroadcastChannel(AUTH_CHANNEL_NAME);
    channelRef.current = ch;
    ch.onmessage = (ev) => {
      const type = ev.data?.type;
      if (type === 'LOGOUT') {
        clearUserSessionArtifacts();
        setUser(null);
      } else if (type === 'LOGIN') {
        resetAuthClientState();
        setSessionExpiredNotice(null);
        void fetchMe().then((res) => setUser(res?.user ?? null));
      }
    };
    return () => {
      ch.close();
      channelRef.current = null;
    };
  }, []);

  // Escuchar expiración definitiva de sesión (cuando vence o se revoca el refresh de 7 días)
  useEffect(() => {
    const onExpired = () => {
      setUser((prev) => {
        if (prev) {
          clearUserSessionArtifacts();
          setSessionExpiredNotice('Tu sesión expiró por seguridad. Iniciá sesión de nuevo.');
          return null;
        }
        return prev;
      });
    };
    window.addEventListener(SESSION_EXPIRED_EVENT, onExpired);
    return () => window.removeEventListener(SESSION_EXPIRED_EVENT, onExpired);
  }, []);

  // Renovación silenciosa proactiva mientras la cuenta esté activa (evita cortes de sesión al dejar la pestaña abierta)
  useEffect(() => {
    if (!user) return;

    const markActive = () => {
      lastActivityRef.current = Date.now();
    };
    window.addEventListener('pointerdown', markActive, { passive: true });
    window.addEventListener('keydown', markActive, { passive: true });

    const intervalId = window.setInterval(() => {
      if (document.visibilityState === 'visible') {
        void refreshSessionOnce();
      }
    }, PROACTIVE_REFRESH_MS);

    const onVisibilityChange = () => {
      if (
        document.visibilityState === 'visible' &&
        Date.now() - lastActivityRef.current >= PROACTIVE_REFRESH_MS
      ) {
        lastActivityRef.current = Date.now();
        void refreshSessionOnce();
      }
    };
    document.addEventListener('visibilitychange', onVisibilityChange);

    return () => {
      window.clearInterval(intervalId);
      window.removeEventListener('pointerdown', markActive);
      window.removeEventListener('keydown', markActive);
      document.removeEventListener('visibilitychange', onVisibilityChange);
    };
  }, [user]);

  const signOut = useCallback(async () => {
    try {
      await logoutSession();
    } catch {
      // ignore network/session already cleared errors
    } finally {
      clearUserSessionArtifacts();
      setSessionExpiredNotice(null);
      setUser(null);
      broadcastAuthEvent('LOGOUT');
    }
  }, [broadcastAuthEvent]);

  const value = useMemo<AuthContextValue>(
    () => ({
      user,
      loading,
      sessionExpiredNotice,
      dismissSessionExpiredNotice,
      refreshUser,
      signOut,
    }),
    [user, loading, sessionExpiredNotice, dismissSessionExpiredNotice, refreshUser, signOut]
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) {
    throw new Error('useAuth must be used inside AuthProvider');
  }
  return ctx;
}
