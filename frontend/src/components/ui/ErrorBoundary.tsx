import { Component, type ErrorInfo, type ReactNode } from 'react';
import { RefreshCw } from 'lucide-react';
import { isChunkLoadError, triggerChunkReloadOnce } from '../../utils/lazyWithRetry';

interface ErrorBoundaryProps {
  children: ReactNode;
}

interface ErrorBoundaryState {
  hasError: boolean;
  reloadingChunk: boolean;
}

export default class ErrorBoundary extends Component<ErrorBoundaryProps, ErrorBoundaryState> {
  state: ErrorBoundaryState = { hasError: false, reloadingChunk: false };

  static getDerivedStateFromError(error: Error): ErrorBoundaryState {
    return { hasError: true, reloadingChunk: isChunkLoadError(error) };
  }

  componentDidCatch(error: Error, info: ErrorInfo) {
    if (isChunkLoadError(error)) {
      if (triggerChunkReloadOnce()) {
        return;
      }
      this.setState({ reloadingChunk: false });
    }
    if (import.meta.env.DEV) {
      console.error('[ErrorBoundary]', error, info.componentStack);
    }
  }

  render() {
    if (this.state.hasError) {
      if (this.state.reloadingChunk) {
        return (
          <main className="mx-auto max-w-6xl px-4 py-10 sm:px-6">
            <div className="matte-card h-80 rounded-2xl animate-pulse" />
          </main>
        );
      }
      return (
        <main className="mx-auto flex max-w-xl flex-col items-center justify-center px-4 py-24 text-center sm:px-6">
          <div className="w-full rounded-2xl bg-[var(--bg-surface)] p-8 space-y-4">
            <p className="text-xs font-semibold uppercase tracking-[0.18em] text-[var(--accent)]">
              — Recuperación de vista
            </p>
            <h1 className="font-display text-2xl font-bold text-[var(--text-primary)]">
              Algo interrumpió la carga de esta pantalla
            </h1>
            <p className="text-sm leading-relaxed text-[var(--text-secondary)]">
              No perdiste tu carrito ni tus datos. Intentá recargar esta vista o volver al catálogo.
            </p>
            <div className="flex flex-wrap justify-center gap-3 pt-2">
              <button
                type="button"
                onClick={() => window.location.reload()}
                className="accent-btn inline-flex items-center gap-2 rounded-full px-5 py-2.5 text-xs font-semibold cursor-pointer"
              >
                <RefreshCw className="h-3.5 w-3.5" />
                <span>Reintentar</span>
              </button>
              <a
                href="/tienda"
                className="matte-btn inline-flex items-center rounded-full px-5 py-2.5 text-xs font-semibold"
              >
                Volver a la tienda
              </a>
            </div>
          </div>
        </main>
      );
    }

    return this.props.children;
  }
}
