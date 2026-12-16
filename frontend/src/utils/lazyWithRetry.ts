import { lazy, type ComponentType } from 'react';

const RELOAD_STORAGE_KEY = 'vertice.chunkReloadAt';
const RELOAD_COOLDOWN_MS = 15_000;

export function isChunkLoadError(error: unknown): boolean {
  if (!error) return false;
  const message =
    error instanceof Error
      ? `${error.name} ${error.message}`
      : typeof error === 'string'
      ? error
      : String(error);
  const lower = message.toLowerCase();
  return (
    lower.includes('failed to fetch dynamically imported module') ||
    lower.includes('importing a module script failed') ||
    lower.includes('error loading dynamically imported module') ||
    lower.includes('loading chunk') ||
    lower.includes('chunkloaderror') ||
    lower.includes('expected a javascript-or-wasm module script') ||
    lower.includes('mime type of "text/html"') ||
    lower.includes('unable to preload css')
  );
}

export function triggerChunkReloadOnce(): boolean {
  if (typeof window === 'undefined') return false;
  try {
    const last = Number(window.sessionStorage.getItem(RELOAD_STORAGE_KEY) || '0');
    const now = Date.now();
    if (Number.isFinite(last) && now - last < RELOAD_COOLDOWN_MS) {
      return false;
    }
    window.sessionStorage.setItem(RELOAD_STORAGE_KEY, String(now));
  } catch {
    // Si sessionStorage está bloqueado, igual intentamos recargar una vez.
  }
  window.location.reload();
  return true;
}

export function lazyWithRetry<T extends ComponentType<any>>(
  importer: () => Promise<{ default: T }>
) {
  return lazy(async () => {
    try {
      return await importer();
    } catch (firstError) {
      await new Promise((resolve) => window.setTimeout(resolve, 250));
      try {
        return await importer();
      } catch (secondError) {
        if (isChunkLoadError(secondError) || isChunkLoadError(firstError)) {
          if (triggerChunkReloadOnce()) {
            return await new Promise<{ default: T }>(() => {
              // Mantiene el fallback mientras el navegador recarga la versión nueva.
            });
          }
        }
        throw secondError;
      }
    }
  });
}
