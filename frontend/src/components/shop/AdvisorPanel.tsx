import { useEffect, useRef, useState, type FormEvent } from 'react';
import { Link } from 'react-router-dom';
import { ArrowRight, Check, Layers, Send, Sparkles, X } from 'lucide-react';
import { askShopAdvisor } from '../../api/catalogApi';
import { ApiError } from '../../api/client';
import type { AdvisorResponse, AdvisorSuggestedFilters } from '../../types/catalog';
import { formatCrc } from '../../utils/format';
import AiMarkdownText from '../ui/AiMarkdownText';

export interface PolymerGuideItem {
  readonly key: string;
  readonly temp: string;
  readonly tagEs: string;
  readonly tagEn: string;
  readonly descEs: string;
  readonly descEn: string;
  count: number;
}

interface AdvisorPanelProps {
  isEs: boolean;
  tab: 'all' | 'piezas' | 'insumos';
  selectedCategory: string | null;
  selectedPolymer: string | null;
  searchText: string;
  autoAskPrompt?: { text: string; seq: number } | null;
  polymerCards: PolymerGuideItem[];
  onSelectPolymer: (polymer: string) => void;
  onApplyFilters: (filters: AdvisorSuggestedFilters) => void;
  onClose: () => void;
}

type AdvisorTab = 'ask' | 'compare';

const QUICK_PROMPTS_ES = [
  'Regalo para mi mamá o novia',
  'Soporte para casco de moto o carro al sol',
  'Filamentos PETG y boquillas en stock',
  'Organizador gamer o setup de oficina PyME',
  'Carcasas Arduino / Raspberry Pi para la U',
  '¿Cuánto cuesta el envío o retiro?',
];

const QUICK_PROMPTS_EN = [
  'Gift ideas for mom or partner',
  'Motorcycle helmet rack or sun-proof car gear',
  'PETG filaments and nozzles in stock',
  'Gaming controller stand or PyME office desk',
  'Arduino / Raspberry Pi cases for university',
  'Shipping cost and Desamparados pickup',
];

export default function AdvisorPanel({
  isEs,
  tab,
  selectedCategory,
  selectedPolymer,
  searchText,
  autoAskPrompt,
  polymerCards,
  onSelectPolymer,
  onApplyFilters,
  onClose,
}: AdvisorPanelProps) {
  const [innerTab, setInnerTab] = useState<AdvisorTab>('ask');
  const [question, setQuestion] = useState(() =>
    autoAskPrompt?.text?.trim() || (searchText.trim() ? searchText.trim() : '')
  );
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<AdvisorResponse | null>(null);
  const lastAutoSeqRef = useRef<number>(0);

  const runAdvisor = async (promptText: string) => {
    const clean = promptText.trim();
    if (clean.length < 3) {
      setError(
        isEs
          ? 'Escribí al menos 3 letras para ayudarte a elegir.'
          : 'Write at least 3 characters so I can help.'
      );
      return;
    }

    setLoading(true);
    setError(null);
    try {
      const response = await askShopAdvisor({
        message: clean,
        context: {
          tab,
          category: selectedCategory,
          polymer: selectedPolymer,
          searchText: searchText.trim(),
        },
      });
      setResult(response);
      setQuestion('');
    } catch (err) {
      if (err instanceof ApiError) {
        setError(err.message);
      } else {
        setError(
          isEs
            ? 'No pudimos consultar el inventario del taller en este momento.'
            : 'Could not reach the workshop advisor right now.'
        );
      }
    } finally {
      setLoading(false);
    }
  };

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    void runAdvisor(question);
  };

  useEffect(() => {
    if (autoAskPrompt && autoAskPrompt.seq !== lastAutoSeqRef.current && autoAskPrompt.text.trim().length >= 3) {
      lastAutoSeqRef.current = autoAskPrompt.seq;
      setInnerTab('ask');
      void runAdvisor(autoAskPrompt.text.trim());
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [autoAskPrompt?.seq]);

  const quickPrompts = isEs ? QUICK_PROMPTS_ES : QUICK_PROMPTS_EN;

  const quoteHref = (() => {
    const qs = new URLSearchParams();
    const text = result?.quotePrefill?.q || question.trim() || searchText.trim();
    if (text) qs.set('q', text);
    const poly = result?.quotePrefill?.polymer || result?.recommendedPolymer;
    if (poly) qs.set('polimero', poly);
    const str = qs.toString();
    return str ? `/cotizar?${str}` : '/cotizar';
  })();

  const hasApplicableFilters = Boolean(
    result?.suggestedFilters &&
      (result.suggestedFilters.category ||
        result.suggestedFilters.polymer ||
        result.suggestedFilters.availability ||
        result.suggestedFilters.tab !== 'all')
  );

  return (
    <section className="mt-5 rounded-2xl bg-[var(--bg-surface)] p-5 shadow-[var(--shadow-soft)]">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <p className="text-xs font-semibold uppercase tracking-[0.16em] text-[var(--accent)]">
            — {isEs ? 'Asesor de compra conectado al taller' : 'Live workshop advisor'}
          </p>
          <h2 className="mt-1 font-display text-lg font-bold text-[var(--text-primary)]">
            {isEs
              ? 'Contanos qué ocupás o compará los 5 materiales'
              : 'Describe what you need or compare all 5 materials'}
          </h2>
        </div>

        <div className="flex items-center gap-2">
          <div className="inline-flex rounded-full bg-[var(--bg-canvas)] p-1">
            <button
              type="button"
              onClick={() => setInnerTab('ask')}
              className={`inline-flex items-center gap-1.5 rounded-full px-3.5 py-1.5 text-xs font-semibold transition cursor-pointer ${
                innerTab === 'ask'
                  ? 'bg-[var(--accent)] text-white'
                  : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
              }`}
            >
              <Sparkles className="h-3.5 w-3.5" />
              <span>{isEs ? 'Preguntar al asesor' : 'Ask advisor'}</span>
            </button>
            <button
              type="button"
              onClick={() => setInnerTab('compare')}
              className={`inline-flex items-center gap-1.5 rounded-full px-3.5 py-1.5 text-xs font-semibold transition cursor-pointer ${
                innerTab === 'compare'
                  ? 'bg-[var(--accent)] text-white'
                  : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
              }`}
            >
              <Layers className="h-3.5 w-3.5" />
              <span>{isEs ? 'Comparar los 5 materiales' : 'Compare 5 polymers'}</span>
            </button>
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label={isEs ? 'Cerrar asesor' : 'Close advisor'}
            className="rounded-full bg-[var(--bg-canvas)] p-2 text-[var(--text-muted)] hover:text-[var(--text-primary)] cursor-pointer"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
      </div>

      {innerTab === 'ask' ? (
        <div className="mt-4 space-y-4">
          <form onSubmit={handleSubmit} className="flex flex-col gap-2.5 sm:flex-row">
            <input
              type="text"
              maxLength={400}
              value={question}
              onChange={(e) => setQuestion(e.target.value)}
              placeholder={
                isEs
                  ? 'Ej: Ocupo un soporte para el carro que no se derrita al sol...'
                  : 'Ex: Need a car mount that will not warp in direct sun...'
              }
              className="flex-1 rounded-full bg-[var(--bg-canvas)] px-4 py-2.5 text-sm text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:outline-none focus:ring-1 focus:ring-[var(--accent)]"
            />
            <button
              type="submit"
              disabled={loading}
              className="accent-btn inline-flex items-center justify-center gap-2 rounded-full px-5 py-2.5 text-xs font-semibold disabled:opacity-50 cursor-pointer"
            >
              <Send className="h-3.5 w-3.5" />
              <span>{loading ? (isEs ? 'Consultando...' : 'Checking...') : isEs ? 'Preguntar' : 'Ask'}</span>
            </button>
          </form>

          <div className="flex flex-wrap items-center gap-2">
            <span className="text-[11px] text-[var(--text-muted)]">
              {isEs ? 'Ejemplos rápidos:' : 'Quick questions:'}
            </span>
            {quickPrompts.map((prompt) => (
              <button
                key={prompt}
                type="button"
                disabled={loading}
                onClick={() => void runAdvisor(prompt)}
                className="rounded-full bg-[var(--bg-canvas)] px-3 py-1 text-xs text-[var(--text-secondary)] transition hover:bg-[var(--bg-surface-hover)] hover:text-[var(--text-primary)] disabled:opacity-50 cursor-pointer"
              >
                {prompt}
              </button>
            ))}
          </div>

          {loading && (
            <div className="rounded-2xl bg-[var(--bg-canvas)] p-4 text-xs text-[var(--text-secondary)] animate-pulse">
              {isEs
                ? 'Consultando inventario real, existencias en vitrina y materiales del taller...'
                : 'Checking live inventory, workshop polymers, and store policies...'}
            </div>
          )}

          {error && (
            <div className="alert-warn rounded-2xl p-4 text-xs font-medium">
              {error}
            </div>
          )}

          {!loading && result && (
            <div className="rounded-2xl bg-[var(--bg-canvas)] p-5 space-y-4">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div className="max-w-3xl">
                  <AiMarkdownText
                    content={result.answer}
                    className="text-sm leading-relaxed text-[var(--text-primary)]"
                  />
                </div>
                {result.recommendedPolymer && (
                  <span className="shrink-0 rounded-full bg-[var(--accent-soft)] px-3 py-1 text-xs font-bold text-[var(--accent)]">
                    {isEs ? 'Material sugerido:' : 'Suggested:'} {result.recommendedPolymer}
                  </span>
                )}
              </div>

              {result.policySnippets.length > 0 && (
                <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                  {result.policySnippets.map((snip) => (
                    <div
                      key={snip.id}
                      className="rounded-xl bg-[var(--bg-surface)] p-3.5 text-xs space-y-1"
                    >
                      <p className="font-semibold text-[var(--text-primary)]">{snip.title}</p>
                      <p className="leading-relaxed text-[var(--text-secondary)]">{snip.content}</p>
                    </div>
                  ))}
                </div>
              )}

              {result.products.length > 0 && (
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
                  {result.products.slice(0, 4).map((item) => (
                    <Link
                      key={`${item.kind}:${item.id}`}
                      to={item.href}
                      className="flex flex-col justify-between rounded-xl bg-[var(--bg-surface)] p-3 transition hover:bg-[var(--bg-surface-hover)]"
                    >
                      <div>
                        <div className="relative aspect-[16/10] overflow-hidden rounded-lg bg-[var(--bg-canvas)]">
                          {item.imageUrl && (
                            <img
                              src={item.imageUrl}
                              alt={item.name}
                              className="h-full w-full object-cover"
                            />
                          )}
                          {item.polymer && (
                            <span className="absolute left-2 top-2 rounded-full bg-black/82 px-2 py-0.5 text-[10px] font-semibold text-white">
                              {item.polymer}
                            </span>
                          )}
                          <span
                            className={`absolute right-2 top-2 rounded-full bg-black/82 px-2 py-0.5 text-[10px] font-semibold ${
                              item.isReadyStock ? 'text-emerald-300' : 'text-zinc-200'
                            }`}
                          >
                            {item.isReadyStock && item.stockQty !== null
                              ? `${item.stockQty} en stock`
                              : 'Bajo pedido'}
                          </span>
                        </div>
                        <p className="mt-2 font-display text-xs font-bold leading-snug text-[var(--text-primary)]">
                          {item.name}
                        </p>
                      </div>
                      <p className="mt-2 font-display text-sm font-bold text-[var(--accent)]">
                        {formatCrc(item.priceCrc)}
                      </p>
                    </Link>
                  ))}
                </div>
              )}

              <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
                <div className="flex flex-wrap items-center gap-2.5">
                  {hasApplicableFilters && result.suggestedFilters && (
                    <button
                      type="button"
                      onClick={() => onApplyFilters(result.suggestedFilters)}
                      className="accent-btn inline-flex items-center gap-1.5 rounded-full px-4 py-2 text-xs font-semibold cursor-pointer"
                    >
                      <Check className="h-3.5 w-3.5" />
                      <span>
                        {isEs ? 'Aplicar recomendación a la tienda' : 'Apply recommendation to shop'}
                      </span>
                    </button>
                  )}

                  {result.suggestCustomQuote && (
                    <Link
                      to={quoteHref}
                      className="matte-btn inline-flex items-center gap-1.5 rounded-full px-4 py-2 text-xs font-semibold text-[var(--accent)]"
                    >
                      <span>{isEs ? 'Cotizar esto a medida' : 'Request custom quote'}</span>
                      <ArrowRight className="h-3.5 w-3.5" />
                    </Link>
                  )}
                </div>

                <span className="text-[11px] text-[var(--text-muted)]">
                  Consultado en vivo en el taller de Desamparados
                </span>
              </div>
            </div>
          )}
        </div>
      ) : (
        <div className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-5">
          {polymerCards.map((pg) => {
            const active = selectedPolymer === pg.key;
            return (
              <button
                key={pg.key}
                type="button"
                disabled={pg.count === 0 && !active}
                onClick={() => {
                  onSelectPolymer(pg.key);
                  onClose();
                }}
                className={`flex flex-col justify-between rounded-2xl p-4 text-left transition cursor-pointer disabled:opacity-40 ${
                  active
                    ? 'bg-[var(--accent-soft)] ring-1 ring-[var(--accent)]'
                    : 'bg-[var(--bg-canvas)] hover:bg-[var(--bg-surface-hover)]'
                }`}
              >
                <div>
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-display text-base font-bold text-[var(--text-primary)]">
                      {pg.key}
                    </span>
                    <span className="rounded-full bg-[var(--bg-surface)] px-2 py-0.5 text-[10px] font-semibold text-[var(--accent)]">
                      {pg.temp}
                    </span>
                  </div>
                  <p className="mt-1 text-xs font-semibold text-[var(--text-primary)]">
                    {isEs ? pg.tagEs : pg.tagEn}
                  </p>
                  <p className="mt-1.5 text-[11px] leading-relaxed text-[var(--text-secondary)]">
                    {isEs ? pg.descEs : pg.descEn}
                  </p>
                </div>
                <p className="mt-3 text-[11px] font-semibold text-[var(--accent)]">
                  {pg.count > 0
                    ? `${pg.count} ${pg.count === 1 ? 'opción' : 'opciones'} →`
                    : 'Sin coincidencias aquí'}
                </p>
              </button>
            );
          })}
        </div>
      )}
    </section>
  );
}
