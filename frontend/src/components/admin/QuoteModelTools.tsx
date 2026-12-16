import { useEffect, useMemo, useState } from 'react';
import { Box, LoaderCircle, Sparkles } from 'lucide-react';
import CustomSelect from '../ui/CustomSelect';
import {
  generateAdminQuoteModelPreview,
  getAdminQuoteAttachmentUrl,
  type AdminQuoteAttachment,
  type QuoteModelProvider,
  type QuoteModelDetail,
} from '../../api/adminApi';

interface QuoteModelToolsProps {
  requestId: string;
  attachments: AdminQuoteAttachment[];
  onGenerated: (preview: AdminQuoteAttachment) => void;
}

const PROVIDER_OPTIONS = [
  { value: 'hunyuan3d_turbo', label: 'Hunyuan3D-2 Turbo · gratis y rápido (~15 s, recomendado)' },
  { value: 'hunyuan3d', label: 'Hunyuan3D-2 · gratis estándar (40 s GPU)' },
  { value: 'hunyuan3d_21', label: 'Hunyuan3D-2.1 · gratis alta calidad PBR' },
  { value: 'trellis', label: 'TRELLIS · gratis con textura (120 s GPU)' },
];

export default function QuoteModelTools({ requestId, attachments, onGenerated }: QuoteModelToolsProps) {
  const photos = useMemo(
    () => attachments.filter((attachment) => attachment.fileKind === 'PHOTO'),
    [attachments]
  );
  const [sourceAttachmentId, setSourceAttachmentId] = useState(() => photos[0]?.id || '');
  const [provider, setProvider] = useState<QuoteModelProvider>('hunyuan3d_turbo');
  const [detail, setDetail] = useState<QuoteModelDetail>('fast');
  const [authorizationConfirmed, setAuthorizationConfirmed] = useState(false);
  const [highlightAuth, setHighlightAuth] = useState(false);
  const [generating, setGenerating] = useState(false);
  const [elapsedSec, setElapsedSec] = useState(0);
  const [generationMessage, setGenerationMessage] = useState('');
  const [generationError, setGenerationError] = useState('');
  const [generationUsage, setGenerationUsage] = useState<{
    providerModel: string;
    totalTokens: number;
    gpuQuotaMaxSeconds: number;
    textured?: boolean;
    fallbackToWhiteMesh?: boolean;
  } | null>(null);

  useEffect(() => {
    if (!generating) {
      setElapsedSec(0);
      return;
    }
    const started = Date.now();
    const timer = window.setInterval(() => {
      setElapsedSec(Math.floor((Date.now() - started) / 1000));
    }, 1000);
    return () => window.clearInterval(timer);
  }, [generating]);

  const elapsedLabel = `${Math.floor(elapsedSec / 60)}:${String(elapsedSec % 60).padStart(2, '0')}`;

  async function handleGenerate() {
    if (!sourceAttachmentId || generating) return;
    if (!authorizationConfirmed) {
      setHighlightAuth(true);
      setGenerationError('Marcá la casilla de autorización del cliente arriba para iniciar la generación 3D.');
      window.setTimeout(() => setHighlightAuth(false), 2600);
      return;
    }
    setGenerating(true);
    setGenerationError('');
    setGenerationMessage('');
    try {
      const result = await generateAdminQuoteModelPreview(requestId, {
        sourceAttachmentId,
        provider,
        detail,
        customerAuthorizationConfirmed: true,
      });
      setGenerationUsage({
        providerModel: result.attachment.generationUsage.providerModel,
        totalTokens: result.attachment.generationUsage.totalTokens,
        gpuQuotaMaxSeconds: result.attachment.generationUsage.gpuQuotaMaxSeconds,
        textured: result.attachment.generationUsage.textured,
        fallbackToWhiteMesh: result.attachment.generationUsage.fallbackToWhiteMesh,
      });
      if (result.attachment.generationUsage.fallbackToWhiteMesh) {
        setGenerationMessage(
          'El servidor gratuito no pudo pintar la textura en este intento, pero guardó la forma 3D completa. Podés probar colores de filamento directo en el visor o reintentar.'
        );
      } else if (result.attachment.generationUsage.textured) {
        setGenerationMessage(
          'Vista 3D a color con textura IA guardada y adjuntada. Revisala arriba en el visor antes de enviar el presupuesto.'
        );
      } else {
        setGenerationMessage(
          'Vista 3D conceptual guardada y adjuntada. Podés cambiarle el color de filamento arriba en el visor antes de enviar el presupuesto.'
        );
      }
      onGenerated(result.attachment);
    } catch (error) {
      setGenerationError(error instanceof Error ? error.message : 'No se pudo generar la vista 3D.');
    } finally {
      setGenerating(false);
    }
  }

  const selectedPhoto = photos.find((p) => p.id === sourceAttachmentId) || photos[0];

  return (
    <div className="space-y-3">
      <section className="rounded-xl border border-[var(--accent)]/35 bg-[var(--bg-elevated)] p-3.5">
        <div className="flex items-center gap-2 text-sm font-semibold text-[var(--text-primary)]">
          <Box className="h-4 w-4 text-[var(--accent)]" />
          Crear vista 3D conceptual desde foto
        </div>
        <p className="mt-1.5 text-xs leading-relaxed text-[var(--text-secondary)]">
          Genera un modelo 3D (GLB) desde la foto del cliente y lo adjunta a la cotización para que pueda rotarlo y aprobar la forma.
        </p>

        {photos.length === 0 ? (
          <p className="mt-3 rounded-lg border border-dashed border-[var(--hairline)] p-3 text-xs text-[var(--text-muted)]">
            Esta solicitud no tiene fotos. Se necesita al menos una imagen de referencia para crear la vista 3D.
          </p>
        ) : (
          <div className="mt-3 space-y-3">
            <div className="flex items-center gap-3 rounded-xl border border-[var(--hairline)] bg-[var(--bg-surface)] p-2.5">
              {selectedPhoto && (
                <img
                  src={getAdminQuoteAttachmentUrl(requestId, selectedPhoto.id)}
                  alt={selectedPhoto.originalFilename}
                  className="h-14 w-14 shrink-0 rounded-lg border border-[var(--hairline)] bg-[var(--bg-canvas)] object-cover"
                />
              )}
              <div className="min-w-0 flex-1">
                <label className="mb-1 block text-[11px] font-medium text-[var(--text-muted)]">
                  Foto de referencia <span className="text-[var(--accent)]">*</span>
                </label>
                <CustomSelect
                  value={sourceAttachmentId}
                  onChange={(id) => {
                    setSourceAttachmentId(id);
                    setGenerationError('');
                  }}
                  ariaLabel="Foto que se enviará al generador 3D"
                  options={photos.map((photo) => ({ value: photo.id, label: photo.originalFilename }))}
                />
              </div>
            </div>

            <div className="grid gap-2.5 sm:grid-cols-2">
              <div>
                <label className="mb-1 block text-[11px] font-medium text-[var(--text-muted)]">
                  Motor 3D
                </label>
                <CustomSelect
                  value={provider}
                  onChange={(value) => setProvider(value as QuoteModelProvider)}
                  ariaLabel="Motor de generación 3D"
                  options={PROVIDER_OPTIONS}
                />
              </div>
              <div>
                <label className="mb-1 block text-[11px] font-medium text-[var(--text-muted)]">
                  Acabado / Color
                </label>
                <CustomSelect
                  value={detail}
                  onChange={(value) => setDetail(value as QuoteModelDetail)}
                  ariaLabel="Acabado y color del modelo 3D"
                  options={[
                    { value: 'fast', label: 'Solo forma (malla blanca) · rápido (~15 s)' },
                    { value: 'detailed', label: 'A color con textura IA · completo (~45–90 s)' },
                  ]}
                />
              </div>
            </div>

            <label
              className={`flex cursor-pointer items-start gap-2.5 rounded-lg border p-3 text-xs leading-relaxed transition ${
                highlightAuth
                  ? 'border-[var(--accent)] bg-[var(--accent-soft)]/35 text-[var(--text-primary)] ring-2 ring-[var(--accent)]/60'
                  : authorizationConfirmed
                  ? 'border-[var(--status-ok)]/40 bg-[var(--bg-surface)] text-[var(--text-secondary)]'
                  : 'border-[var(--accent)]/45 bg-[var(--bg-surface)] text-[var(--text-secondary)]'
              }`}
            >
              <input
                type="checkbox"
                checked={authorizationConfirmed}
                onChange={(event) => {
                  setAuthorizationConfirmed(event.target.checked);
                  if (event.target.checked) setGenerationError('');
                }}
                className="mt-0.5 h-4 w-4 accent-[var(--accent)]"
              />
              <span>
                Confirmo que el cliente autorizó procesar esta foto en Hugging Face para generar la vista 3D gratuita (no usar imágenes confidenciales).
              </span>
            </label>

            <button
              type="button"
              disabled={generating || !sourceAttachmentId}
              onClick={handleGenerate}
              className={`inline-flex w-full items-center justify-center gap-2 rounded-xl px-4 py-2.5 text-sm font-bold text-white transition ${
                generating
                  ? 'cursor-wait bg-[var(--accent)]/85'
                  : authorizationConfirmed
                  ? 'cursor-pointer bg-[var(--accent)] hover:brightness-110 shadow-sm'
                  : 'cursor-pointer bg-[var(--accent)]/65 hover:bg-[var(--accent)]/80'
              }`}
            >
              {generating ? (
                <LoaderCircle className="h-4 w-4 animate-spin" />
              ) : (
                <Sparkles className="h-4 w-4" />
              )}
              {generating
                ? `Generando modelo 3D (${elapsedLabel})… puede tardar 1 a 3 min`
                : 'Generar modelo 3D y adjuntar a la cotización'}
            </button>

            <p className="text-[11px] leading-relaxed text-[var(--text-muted)]">
              100 % gratuito con Hugging Face Spaces. El modo rápido genera la forma en ~15 s (y podés simular colores de filamento al instante en el visor); el modo a color pinta la textura real de la foto (~45–90 s).
            </p>

            {generationMessage && (
              <p
                role="status"
                className="rounded-lg border border-emerald-500/25 bg-emerald-500/10 p-2.5 text-xs text-emerald-300"
              >
                {generationMessage}
              </p>
            )}
            {generationUsage && (
              <p className="text-[11px] text-[var(--text-muted)]">
                Motor: {generationUsage.providerModel} · Tokens de lenguaje: {generationUsage.totalTokens} · Tope GPU: {generationUsage.gpuQuotaMaxSeconds} s.
              </p>
            )}
            {generationError && (
              <p
                role="alert"
                className="rounded-lg border border-red-500/30 bg-red-500/10 p-2.5 text-xs text-red-300"
              >
                {generationError}
              </p>
            )}
          </div>
        )}
      </section>
    </div>
  );
}
