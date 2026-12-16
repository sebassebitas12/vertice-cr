export interface ApiErrorBody {
  error?: string | { code?: string; message?: string };
  message?: string;
  code?: string;
}

export class ApiError extends Error {
  status: number;
  code?: string;

  constructor(status: number, message: string, code?: string) {
    super(message);
    this.status = status;
    this.code = code;
  }
}

export const SESSION_EXPIRED_EVENT = 'vertice:session-expired';

function readCookie(name: string): string | null {
  if (typeof document === 'undefined') return null;
  const escaped = name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const match = document.cookie.match(new RegExp(`(?:^|; )${escaped}=([^;]*)`));
  return match ? decodeURIComponent(match[1]) : null;
}

let csrfCached: string | null = null;
let refreshInFlight: Promise<boolean> | null = null;
let guestRefreshFailed = false;

export function resetAuthClientState() {
  guestRefreshFailed = false;
  csrfCached = readCookie('vc_csrf');
}

export function clearAuthClientState() {
  csrfCached = null;
  guestRefreshFailed = false;
}

export async function ensureCsrfToken(forceRefresh = false): Promise<string | null> {
  if (!forceRefresh) {
    const fromCookie = readCookie('vc_csrf');
    if (fromCookie) {
      csrfCached = fromCookie;
      return fromCookie;
    }
  }

  const res = await fetch('/api/v1/auth/csrf', {
    method: 'GET',
    credentials: 'include',
  });
  if (!res.ok) return null;
  const data = (await res.json()) as { csrfToken?: string };
  const token = readCookie('vc_csrf') ?? data.csrfToken ?? null;
  csrfCached = token;
  return token;
}

/**
 * Renovación single-flight de sesión vía cookie HttpOnly `vc_refresh`.
 * Garantiza que peticiones concurrentes con 401 compartan una sola rotación
 * y nunca disparen falsos positivos de REFRESH_REUSE_DETECTED.
 */
export async function refreshSessionOnce(): Promise<boolean> {
  if (guestRefreshFailed) return false;
  if (refreshInFlight) return refreshInFlight;

  refreshInFlight = (async () => {
    try {
      const csrfToken = await ensureCsrfToken();
      const headers = new Headers();
      if (csrfToken) headers.set('X-CSRF-Token', csrfToken);

      let res = await fetch('/api/v1/auth/refresh', {
        method: 'POST',
        headers,
        credentials: 'include',
      });

      // Si el token CSRF estaba desfasado, regenerar CSRF una vez y reintentar el refresh
      if (res.status === 403) {
        const freshCsrf = await ensureCsrfToken(true);
        if (freshCsrf) {
          headers.set('X-CSRF-Token', freshCsrf);
          res = await fetch('/api/v1/auth/refresh', {
            method: 'POST',
            headers,
            credentials: 'include',
          });
        }
      }

      if (!res.ok) {
        guestRefreshFailed = true;
        if (typeof window !== 'undefined') {
          window.dispatchEvent(new CustomEvent(SESSION_EXPIRED_EVENT));
        }
        return false;
      }

      try {
        const body = (await res.json()) as { csrfToken?: string };
        csrfCached = readCookie('vc_csrf') ?? body.csrfToken ?? csrfCached;
      } catch {
        csrfCached = readCookie('vc_csrf') ?? csrfCached;
      }
      guestRefreshFailed = false;
      return true;
    } catch {
      return false;
    } finally {
      refreshInFlight = null;
    }
  })();

  return refreshInFlight;
}

function shouldSkipAutoRefresh(path: string): boolean {
  return (
    path.startsWith('/auth/login') ||
    path.startsWith('/auth/register') ||
    path.startsWith('/auth/refresh') ||
    path.startsWith('/auth/logout') ||
    path.startsWith('/auth/mfa/verify') ||
    path.startsWith('/auth/password-reset')
  );
}

export async function apiRequest<T>(
  path: string,
  options: RequestInit & { timeoutMs?: number } = {},
  internal = { retriedAuth: false, retriedCsrf: false }
): Promise<T> {
  const method = (options.method ?? 'GET').toUpperCase();
  const headers = new Headers(options.headers);

  if (options.body && !(options.body instanceof FormData) && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json');
  }

  if (method !== 'GET' && method !== 'HEAD' && method !== 'OPTIONS') {
    const csrfToken = await ensureCsrfToken(internal.retriedCsrf);
    if (csrfToken) {
      headers.set('X-CSRF-Token', csrfToken);
    }
  }

  const { timeoutMs = path.startsWith('/ai/') ? 24000 : 12000, ...requestOptions } = options;
  const maxAttempts = path.startsWith('/ai/') ? 2 : 1;

  let response: Response | null = null;
  for (let attempt = 1; attempt <= maxAttempts; attempt += 1) {
    const controller = new AbortController();
    const timeoutId = window.setTimeout(() => controller.abort(), timeoutMs);
    try {
      response = await fetch(`/api/v1${path}`, {
        ...requestOptions,
        method,
        headers,
        credentials: 'include',
        signal: options.signal ?? controller.signal,
      });
    } catch (err) {
      window.clearTimeout(timeoutId);
      if (attempt < maxAttempts) {
        await new Promise((r) => window.setTimeout(r, 900));
        continue;
      }
      if (err instanceof DOMException && err.name === 'AbortError') {
        throw new ApiError(408, 'La conexión tardó demasiado. Intentá de nuevo.', 'REQUEST_TIMEOUT');
      }
      throw new ApiError(0, 'No pudimos conectar con el servidor del taller.', 'NETWORK_ERROR');
    } finally {
      window.clearTimeout(timeoutId);
    }

    if ((response.status === 502 || response.status === 503) && attempt < maxAttempts) {
      await new Promise((r) => window.setTimeout(r, 900));
      continue;
    }
    break;
  }

  if (!response) {
    throw new ApiError(0, 'No pudimos conectar con el servidor del taller.', 'NETWORK_ERROR');
  }

  // 1) Auto-renovación transparente ante 401 (cuando vence el access token de 15 min pero el refresh de 7 días sigue vivo)
  if (response.status === 401 && !internal.retriedAuth && !shouldSkipAutoRefresh(path)) {
    const refreshed = await refreshSessionOnce();
    if (refreshed) {
      return apiRequest<T>(path, options, { ...internal, retriedAuth: true });
    }
  }

  // 2) Auto-recuperación única ante 403 por CSRF rotado en otra pestaña
  if (
    response.status === 403 &&
    !internal.retriedCsrf &&
    method !== 'GET' &&
    method !== 'HEAD' &&
    method !== 'OPTIONS'
  ) {
    let isCsrfError = false;
    try {
      const cloned = (await response.clone().json()) as ApiErrorBody;
      const code =
        (typeof cloned.error === 'object' ? cloned.error?.code : undefined) ?? cloned.code ?? '';
      if (/CSRF/i.test(code)) {
        isCsrfError = true;
      }
    } catch {
      // ignore
    }
    if (isCsrfError) {
      csrfCached = null;
      return apiRequest<T>(path, options, { ...internal, retriedCsrf: true });
    }
  }

  if (!response.ok) {
    let message =
      response.status === 502 || response.status === 503 || response.status === 504
        ? 'El taller se estaba reconectando. Probá de nuevo en un segundo.'
        : `Error ${response.status}`;
    let code: string | undefined;
    try {
      const body = (await response.json()) as ApiErrorBody;
      if (body.error && typeof body.error === 'object') {
        message = body.error.message ?? body.message ?? message;
        code = body.error.code ?? body.code;
      } else {
        message =
          body.message ?? (typeof body.error === 'string' ? body.error : undefined) ?? message;
        code = body.code;
      }
    } catch {
      // keep default HTTP status message
    }
    throw new ApiError(response.status, message, code);
  }

  // Si fue un login/registro/mfa exitoso, habilitar futuros refreshes y sincronizar CSRF
  if (
    path.startsWith('/auth/login') ||
    path.startsWith('/auth/register') ||
    path.startsWith('/auth/mfa/verify')
  ) {
    resetAuthClientState();
  }

  if (path.startsWith('/auth/logout')) {
    clearAuthClientState();
  }

  if (response.status === 204) {
    return undefined as T;
  }
  return (await response.json()) as T;
}
