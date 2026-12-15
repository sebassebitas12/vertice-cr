import { useEffect, useRef, useState, type FormEvent } from 'react';
import { Link } from 'react-router-dom';
import {
  ArrowRight,
  MessageCircle,
  RotateCcw,
  Send,
  Sparkles,
  X,
} from 'lucide-react';
import { askShopAdvisor } from '../../api/catalogApi';
import { ApiError } from '../../api/client';
import { usePreferences } from '../../context/PreferencesContext';
import type { AdvisorResponse } from '../../types/catalog';
import { formatCrc } from '../../utils/format';
import AiMarkdownText from '../ui/AiMarkdownText';

interface ChatMessage {
  id: string;
  role: 'user' | 'assistant';
  text: string;
  response?: AdvisorResponse;
  isError?: boolean;
}

const QUICK_QUESTIONS = [
  '¿Cuánto cuesta el envío?',
  '¿Qué material uso para exterior?',
  'Filamentos PETG en stock',
  '¿Cómo cotizo una pieza 3D?',
  'Pagos SINPE, PayPal y garantía',
];

export default function ShopChatbotWidget() {
  const { locale } = usePreferences();
  const isEs = locale === 'es';

  const [open, setOpen] = useState(false);
  const [input, setInput] = useState('');
  const [loading, setLoading] = useState(false);
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const listEndRef = useRef<HTMLDivElement | null>(null);
  const inputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (!open) return;
    const timer = window.setTimeout(() => inputRef.current?.focus(), 80);
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => {
      window.clearTimeout(timer);
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [open]);

  useEffect(() => {
    if (!open) return;
    listEndRef.current?.scrollIntoView({ behavior: 'smooth', block: 'end' });
  }, [messages, loading, open]);

  const sendQuestion = async (rawText: string) => {
    const clean = rawText.trim();
    if (clean.length < 3 || loading) return;

    const userMsg: ChatMessage = {
      id: `u-${Date.now()}`,
      role: 'user',
      text: clean,
    };
    setMessages((prev) => [...prev, userMsg]);
    setInput('');
    setLoading(true);

    try {
      const res = await askShopAdvisor({
        message: clean,
        context: { tab: 'all', category: null, polymer: null, searchText: '' },
      });
      setMessages((prev) => [
        ...prev,
        {
          id: `a-${Date.now()}`,
          role: 'assistant',
          text: res.answer,
          response: res,
        },
      ]);
    } catch (err) {
      const msg =
        err instanceof ApiError
          ? err.message
          : isEs
          ? 'No pudimos consultar el asistente del taller en este momento.'
          : 'Could not reach the workshop assistant right now.';
      setMessages((prev) => [
        ...prev,
        {
          id: `e-${Date.now()}`,
          role: 'assistant',
          text: msg,
          isError: true,
        },
      ]);
    } finally {
      setLoading(false);
    }
  };

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    void sendQuestion(input);
  };

  return (
    <>
      {!open && (
        <button
          type="button"
          onClick={() => setOpen(true)}
          aria-label={isEs ? 'Abrir chat de ayuda Vértice CR' : 'Open Vértice CR chat'}
          className="accent-btn fixed bottom-20 right-4 z-40 inline-flex items-center gap-2 rounded-full px-4 py-3 text-xs font-semibold shadow-[var(--shadow-soft)] transition hover:scale-[1.03] md:bottom-6 md:right-6 cursor-pointer"
        >
          <MessageCircle className="h-4 w-4 shrink-0" />
          <span>{isEs ? 'Asesor Vértice' : 'Vértice Chat'}</span>
        </button>
      )}

      {open && (
        <section
          role="dialog"
          aria-modal="false"
          aria-label={isEs ? 'Chat de asesoría Vértice CR' : 'Vértice CR assistant chat'}
          className="fixed bottom-20 right-4 z-50 flex h-[min(72vh,540px)] w-[calc(100vw-2rem)] max-w-sm flex-col overflow-hidden rounded-2xl border border-[var(--hairline-strong)] bg-[var(--bg-surface)] shadow-[var(--shadow-soft)] md:bottom-6 md:right-6"
        >
          {/* Header */}
          <div className="flex items-center justify-between gap-2 border-b border-[var(--hairline)] bg-[var(--bg-elevated)] px-4 py-3">
            <div className="flex min-w-0 items-center gap-2.5">
              <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-[var(--accent-soft)] text-[var(--accent)]">
                <Sparkles className="h-4 w-4" />
              </div>
              <div className="min-w-0">
                <p className="truncate font-display text-sm font-bold text-[var(--text-primary)]">
                  {isEs ? 'Asesor Vértice CR' : 'Vértice CR Assistant'}
                </p>
                <p className="truncate text-[11px] text-[var(--text-muted)]">
                  {isEs
                    ? 'Materiales, catálogo, envíos y cotizaciones'
                    : 'Materials, catalog, shipping & quotes'}
                </p>
              </div>
            </div>
            <div className="flex items-center gap-1">
              {messages.length > 0 && (
                <button
                  type="button"
                  onClick={() => setMessages([])}
                  title={isEs ? 'Reiniciar conversación' : 'Reset chat'}
                  aria-label={isEs ? 'Reiniciar conversación' : 'Reset chat'}
                  className="rounded-lg p-1.5 text-[var(--text-muted)] transition hover:bg-[var(--bg-surface-hover)] hover:text-[var(--text-primary)] cursor-pointer"
                >
                  <RotateCcw className="h-3.5 w-3.5" />
                </button>
              )}
              <button
                type="button"
                onClick={() => setOpen(false)}
                aria-label={isEs ? 'Cerrar chat' : 'Close chat'}
                className="rounded-lg p-1.5 text-[var(--text-muted)] transition hover:bg-[var(--bg-surface-hover)] hover:text-[var(--text-primary)] cursor-pointer"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
          </div>

          {/* Messages */}
          <div className="dark-scroll flex-1 space-y-3 overflow-y-auto bg-[var(--bg-canvas)] p-3.5 text-xs">
            <div className="rounded-2xl rounded-tl-sm border border-[var(--hairline)] bg-[var(--bg-surface)] p-3 text-[var(--text-secondary)] leading-relaxed">
              {isEs
                ? 'Hola, soy el asesor de Vértice CR. Preguntame sobre piezas 3D, filamentos en stock (PLA, PLA+, PLA Silk, PLA Matte, PLA-CF, PETG, PETG-CF, ASA, ABS, TPU, PA-CF), envíos por Correos CR o cómo cotizar tu diseño.'
                : 'Hi, I am the Vértice CR assistant. Ask about 3D prints, filaments in stock, shipping, or custom quotes.'}
            </div>

            {messages.length === 0 && (
              <div className="flex flex-wrap gap-1.5 pt-1">
                {QUICK_QUESTIONS.map((q) => (
                  <button
                    key={q}
                    type="button"
                    disabled={loading}
                    onClick={() => void sendQuestion(q)}
                    className="rounded-full border border-[var(--hairline)] bg-[var(--bg-surface)] px-3 py-1.5 text-[11px] font-medium text-[var(--text-secondary)] transition hover:border-[var(--accent)]/60 hover:text-[var(--text-primary)] cursor-pointer"
                  >
                    {q}
                  </button>
                ))}
              </div>
            )}

            {messages.map((m) => (
              <div
                key={m.id}
                className={`flex flex-col ${m.role === 'user' ? 'items-end' : 'items-start'}`}
              >
                <div
                  className={`max-w-[88%] rounded-2xl px-3.5 py-2.5 leading-relaxed ${
                    m.role === 'user'
                      ? 'rounded-tr-sm bg-[var(--accent)] text-white'
                      : m.isError
                      ? 'alert-warn rounded-tl-sm border'
                      : 'rounded-tl-sm border border-[var(--hairline)] bg-[var(--bg-surface)] text-[var(--text-primary)]'
                  }`}
                >
                  {m.role === 'assistant' && !m.isError ? (
                    <AiMarkdownText
                      content={m.text}
                      className="text-xs leading-relaxed text-[var(--text-primary)]"
                    />
                  ) : (
                    <p className="whitespace-pre-line">{m.text}</p>
                  )}

                  {m.response && m.response.products && m.response.products.length > 0 && (
                    <div className="mt-2.5 space-y-1.5 border-t border-[var(--hairline)] pt-2">
                      {m.response.products.slice(0, 3).map((item) => {
                        const href =
                          item.href ||
                          (item.kind === 'PRODUCT_3D'
                            ? `/producto/${item.slugOrSku}`
                            : `/insumo/${item.slugOrSku}`);
                        return (
                          <Link
                            key={`${item.kind}:${item.id}`}
                            to={href}
                            onClick={() => {
                              if (window.innerWidth < 768) setOpen(false);
                            }}
                            className="flex items-center justify-between gap-2 rounded-xl border border-[var(--hairline)] bg-[var(--bg-canvas)] px-2.5 py-2 transition hover:border-[var(--accent)]/60"
                          >
                            <div className="min-w-0">
                              <p className="truncate text-[11px] font-semibold text-[var(--text-primary)]">
                                {item.name}
                              </p>
                              <p className="text-[10px] text-[var(--text-muted)]">
                                {item.polymer || item.category}
                              </p>
                            </div>
                            <span className="shrink-0 font-display text-[11px] font-bold text-[var(--accent)]">
                              {formatCrc(item.priceCrc)}
                            </span>
                          </Link>
                        );
                      })}
                    </div>
                  )}

                  {m.response && (m.response.quotePrefill || m.response.recommendedPolymer) && (
                    <Link
                      to={`/cotizar${
                        m.response.recommendedPolymer
                          ? `?polimero=${encodeURIComponent(m.response.recommendedPolymer)}`
                          : ''
                      }`}
                      onClick={() => {
                        if (window.innerWidth < 768) setOpen(false);
                      }}
                      className="mt-2 inline-flex items-center gap-1 text-[11px] font-semibold text-[var(--accent)] hover:underline"
                    >
                      <span>Cotizar pieza a medida</span>
                      <ArrowRight className="h-3 w-3" />
                    </Link>
                  )}
                </div>
              </div>
            ))}

            {loading && (
              <div className="flex items-start">
                <div className="rounded-2xl rounded-tl-sm border border-[var(--hairline)] bg-[var(--bg-surface)] px-3.5 py-2 text-[var(--text-muted)] animate-pulse">
                  {isEs ? 'Consultando taller y catálogo...' : 'Checking catalog...'}
                </div>
              </div>
            )}
            <div ref={listEndRef} />
          </div>

          {/* Input */}
          <form
            onSubmit={handleSubmit}
            className="flex items-center gap-2 border-t border-[var(--hairline)] bg-[var(--bg-surface)] p-2.5"
          >
            <input
              ref={inputRef}
              type="text"
              maxLength={400}
              value={input}
              onChange={(e) => setInput(e.target.value)}
              placeholder={isEs ? 'Escribí tu pregunta...' : 'Type your question...'}
              className="input-matte flex-1 rounded-xl px-3 py-2 text-xs"
            />
            <button
              type="submit"
              disabled={loading || input.trim().length < 3}
              aria-label={isEs ? 'Enviar pregunta' : 'Send question'}
              className="accent-btn inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-xl disabled:opacity-45 cursor-pointer"
            >
              <Send className="h-3.5 w-3.5" />
            </button>
          </form>
        </section>
      )}
    </>
  );
}
