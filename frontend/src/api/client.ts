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

function readCookie(name: string): string | null {
  if (typeof document === 'undefined') return null;
  const escaped = name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const match = document.cookie.match(new RegExp(`(?:^|; )${escaped}=([^;]*)`));
  return match ? decodeURIComponent(match[1]) : null;
}

let csrfCached: string | null = null;

export async function ensureCsrfToken(): Promise<string | null> {
  const fromCookie = readCookie('vc_csrf');
  if (fromCookie) {
    csrfCached = fromCookie;
    return fromCookie;
  }
  if (csrfCached) return csrfCached;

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

export async function apiRequest<T>(
  path: string,
  options: RequestInit = {}
): Promise<T> {
  const method = (options.method ?? 'GET').toUpperCase();
  const headers = new Headers(options.headers);

  if (options.body && !(options.body instanceof FormData) && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json');
  }

  if (method !== 'GET' && method !== 'HEAD' && method !== 'OPTIONS') {
    const csrfToken = await ensureCsrfToken();
    if (csrfToken) {
      headers.set('X-CSRF-Token', csrfToken);
    }
  }

  const controller = new AbortController();
  const timeoutId = window.setTimeout(() => controller.abort(), 12000);

  let response: Response;
  try {
    response = await fetch(`/api/v1${path}`, {
      ...options,
      method,
      headers,
      credentials: 'include',
      signal: options.signal ?? controller.signal,
    });
  } catch (err) {
    if (err instanceof DOMException && err.name === 'AbortError') {
      throw new ApiError(408, 'La conexión tardó demasiado. Intentá de nuevo.', 'REQUEST_TIMEOUT');
    }
    throw new ApiError(0, 'No pudimos conectar con el servidor del taller.', 'NETWORK_ERROR');
  } finally {
    window.clearTimeout(timeoutId);
  }

  if (!response.ok) {
    let message = `Error ${response.status}`;
    let code: string | undefined;
    try {
      const body = (await response.json()) as ApiErrorBody;
      if (body.error && typeof body.error === 'object') {
        message = body.error.message ?? body.message ?? message;
        code = body.error.code ?? body.code;
      } else {
        message = body.message ?? (typeof body.error === 'string' ? body.error : undefined) ?? message;
        code = body.code;
      }
    } catch {
      // keep default HTTP status message
    }
    throw new ApiError(response.status, message, code);
  }

  if (response.status === 204) {
    return undefined as T;
  }
  return (await response.json()) as T;
}
