import { useMemo, useState } from 'react';
import { Box, LoaderCircle, Sparkles } from 'lucide-react';
import CustomSelect from '../ui/CustomSelect';
import {
  generateAdminQuoteModelPreview,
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
  { value: 'trellis2', label: 'TRELLIS.2 · más detalle · imagen única' },
  { value: 'trellis', label: 'TRELLIS · alternativa · imagen única' },
];

export default function QuoteModelTools({ requestId, attachments, onGenerated }: QuoteModelToolsProps) {
  const photos = useMemo(
    () => attachments.filter((attachment) => attachment.fileKind === 'PHOTO'),
    [attachments]
  );
  const [sourceAttachmentId, setSourceAttachmentId] = useState(() => photos[0]?.id || '');
  const [provider, setProvider] = useState<QuoteModelProvider>('trellis');
  const [detail, setDetail] = useState<QuoteModelDetail>('fast');
  const [authorizationConfirmed, setAuthorizationConfirmed] = useState(false);
  const [generating, setGenerating] = useState(false);
  const [generationMessage, setGenerationMessage] = useState('');
  const [generationError, setGenerationError] = useState('');
  const [generationUsage, setGenerationUsage] = useState<{
    providerModel: string;
    totalTokens: number;
    gpuQuotaMaxSeconds: number;
  } | null>(null);

  async function handleGenerate() {
    if (!sourceAttachmentId || !authorizationConfirmed || generating) return;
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
      });
      setGenerationMessage('Vista conceptual guardada en esta cotización. Revisala en el visor antes de publicar el presupuesto.');
      onGenerated(result.attachment);
    } catch (error) {
      setGenerationError(error instanceof Error ? error.message : 'No se pudo generar la vista 3D.');
    } finally {
      setGenerating(false);
    }
  }

  return (
    <div className="space-y-3">
      <section className="rounded-xl border border-[var(--accent)]/35 bg-[var(--bg-elevated)] p-3.5">
        <div className="flex items-center gap-2 text-sm font-semibold text-[var(--text-primary)]">
          <Box className="h-4 w-4 text-[var(--accent)]" />
          Crear vista 3D conceptual
        </div>
        <p className="mt-1.5 text-xs leading-relaxed text-[var(--text-secondary)]">
          Genera un GLB desde una foto y lo agrega a esta cotización para que el cliente lo revise.
          No es un archivo listo para imprimir ni fija dimensiones reales.
        </p>

        {photos.length === 0 ? (
          <p className="mt-3 rounded-lg border border-dashed border-[var(--hairline)] p-3 text-xs text-[var(--text-muted)]">
            Esta solicitud no tiene fotos. Se necesita una imagen de referencia para crear la vista.
          </p>
        ) : (
          <div className="mt-3 space-y-3">
            <div>
              <label className="mb-1 block text-[11px] font-medium text-[var(--text-muted)]">
                Foto de referencia <span className="text-[var(--accent)]">*</span>
              </label>
              <CustomSelect
                value={sourceAttachmentId}
                onChange={(id) => {
                  setSourceAttachmentId(id);
                  setAuthorizationConfirmed(false);
                }}
                ariaLabel="Foto que se enviará al generador 3D"
                options={photos.map((photo) => ({ value: photo.id, label: photo.originalFilename }))}
              />
            </div>
            <div>
              <label className="mb-1 block text-[11px] font-medium text-[var(--text-muted)]">Motor de generación</label>
              <CustomSelect
                value={provider}
                onChange={(value) => setProvider(value as QuoteModelProvider)}
                ariaLabel="Motor de generación 3D"
                options={PROVIDER_OPTIONS}
              />
            </div>
            <CustomSelect value={detail} onChange={(value) => setDetail(value as QuoteModelDetail)}
              ariaLabel="Nivel de detalle" options={[{ value: 'fast', label: 'Prueba rápida' }, { value: 'detailed', label: 'Más detalle' }]} />
            <label className="flex cursor-pointer items-start gap-2.5 rounded-lg border border-[var(--hairline)] bg-[var(--bg-surface)] p-3 text-xs leading-relaxed text-[var(--text-secondary)]">
              <input
                type="checkbox"
                checked={authorizationConfirmed}
                onChange={(event) => setAuthorizationConfirmed(event.target.checked)}
                className="mt-0.5 accent-[var(--accent)]"
              />
              <span>
                Confirmo que el cliente autorizó compartir esta foto con Hugging Face y los servicios externos de procesamiento que use el Space. No usar imágenes confidenciales.
              </span>
            </label>
            <button
              type="button"
              disabled={generating || !sourceAttachmentId || !authorizationConfirmed}
              onClick={handleGenerate}
              className="inline-flex w-full items-center justify-center gap-2 rounded-xl bg-[var(--accent)] px-4 py-2.5 text-sm font-bold text-white transition hover:brightness-110 disabled:cursor-not-allowed disabled:opacity-50"
            >
              {generating ? <LoaderCircle className="h-4 w-4 animate-spin" /> : <Sparkles className="h-4 w-4" />}
              {generating ? 'Generando; puede tardar varios minutos...' : 'Generar y adjuntar a la cotización'}
            </button>
            <p className="text-[11px] leading-relaxed text-[var(--text-muted)]">
              Los dos Spaces comparten el cupo de tu cuenta. El plan gratuito tiene 5 min de GPU al día; cada trabajo puede tardar hasta 240 s en TRELLIS.2 o 120 s en TRELLIS. El tiempo real depende de la cola y el modelo.
            </p>
            {generationMessage && (
              <p role="status" className="rounded-lg border border-emerald-500/25 bg-emerald-500/10 p-2.5 text-xs text-emerald-300">
                {generationMessage}
              </p>
            )}
            {generationUsage && (
              <p className="text-[11px] text-[var(--text-muted)]">
                Tokens de lenguaje: {generationUsage.totalTokens}. Motor: {generationUsage.providerModel}; tope permitido de GPU: {generationUsage.gpuQuotaMaxSeconds} s.
              </p>
            )}
            {generationError && (
              <p role="alert" className="rounded-lg border border-red-500/30 bg-red-500/10 p-2.5 text-xs text-red-300">
                {generationError}
              </p>
            )}
          </div>
        )}
      </section>
    </div>
  );
}
