import { useCallback, useEffect, useState } from 'react';
import { Check, Download, ImagePlus, Images, PenLine, Scissors, Sparkles, Trash2 } from 'lucide-react';
import {
  campaignImageUrl,
  campaignImageReferenceUrl,
  changeCampaignImage,
  generateCampaignImage,
  type AdminCampaign,
  type CampaignBrief,
  type CampaignCreativeStudio,
  type CampaignImageDestination,
  type CampaignImageRatio,
  type CampaignImageStyle,
} from '../../api/adminApi';
import AiMarkdownText from '../ui/AiMarkdownText';
import AiUsageBadge from '../ui/AiUsageBadge';
import CustomSelect from '../ui/CustomSelect';
import CampaignReferencePicker, { type ReferencePhoto } from './CampaignReferencePicker';
import {
  composeCampaignAdPng,
  prepareTrimmedCutoutPreview,
  type CampaignAdCutoutMode,
  type CampaignAdLayoutMode,
  type CampaignAdPhotoEnhance,
  type CampaignAdPhotoFit,
} from '../../utils/campaignAdCanvas';

const FORMATS: Array<{ value: CampaignImageRatio; label: string }> = [
  { value: '4:5', label: 'Feed vertical · 4:5' },
  { value: '1:1', label: 'Feed cuadrado · 1:1' },
  { value: '9:16', label: 'Historia y Reel · 9:16' },
];

const STYLES: Array<{ value: CampaignImageStyle; label: string }> = [
  { value: 'workshop', label: 'Mesa de taller real' },
  { value: 'closeup', label: 'Estudio grafito y luz cálida' },
  { value: 'context', label: 'Arquitectura industrial' },
];

function initialDestination(campaign: AdminCampaign): CampaignImageDestination {
  if (campaign.destinationPath.startsWith('/cotizar')) return '/cotizar';
  const context = [campaign.name, campaign.objective].join(' ');
  if (/cotiz|repuest|medida/i.test(context)) return '/cotizar';
  return '/tienda';
}

function sameReferencePhoto(
  saved: { kind: string; itemId?: string; photoIndex?: number },
  selected: ReferencePhoto
) {
  return (
    saved.kind === selected.kind &&
    saved.itemId === selected.itemId &&
    saved.photoIndex === selected.photoIndex
  );
}

function getCreativeDestinationUrl(
  campaign: AdminCampaign,
  destinationPath: CampaignImageDestination
) {
  try {
    const url = new URL(campaign.metaKit.utmUrl, window.location.origin);
    url.pathname = destinationPath;
    return url.toString();
  } catch {
    return destinationPath;
  }
}

interface Props {
  campaign: AdminCampaign;
  imageGenerationEnabled: boolean;
  writing: boolean;
  onWrite: (brief: CampaignBrief) => Promise<void>;
  onStudioChange: (studio: CampaignCreativeStudio) => void;
}

export default function CampaignStudio({
  campaign,
  imageGenerationEnabled,
  writing,
  onWrite,
  onStudioChange,
}: Props) {
  const [audience, setAudience] = useState(campaign.creativeStudio.brief.audience);
  const [message, setMessage] = useState(campaign.creativeStudio.brief.message);
  const [aspectRatio, setAspectRatio] = useState<CampaignImageRatio>('4:5');
  const [style, setStyle] = useState<CampaignImageStyle>('workshop');
  const [layoutMode, setLayoutMode] = useState<CampaignAdLayoutMode>('hero');
  const [photoFit, setPhotoFit] = useState<CampaignAdPhotoFit>('cover');
  const [photoEnhance, setPhotoEnhance] = useState<CampaignAdPhotoEnhance>('enhanced');
  const [cutoutMode, setCutoutMode] = useState<CampaignAdCutoutMode>('cutout');
  const [cutoutPreview, setCutoutPreview] = useState<{
    key: string;
    objectUrl: string;
    hasTransparency: boolean;
  } | null>(null);
  const [cutoutLoadingKey, setCutoutLoadingKey] = useState<string | null>(null);

  const defaultDestination = initialDestination(campaign);
  const [destinationSelection, setDestinationSelection] = useState(() => ({
    campaignId: campaign.id,
    value: defaultDestination,
  }));
  const destinationPath =
    destinationSelection.campaignId === campaign.id
      ? destinationSelection.value
      : defaultDestination;
  const setDestinationPath = (value: CampaignImageDestination) =>
    setDestinationSelection({ campaignId: campaign.id, value });

  const [previewId, setPreviewId] = useState<string | null>(null);
  const studio = campaign.creativeStudio;
  const current =
    studio.images.find((image) => image.id === (previewId || studio.selectedId)) ??
    studio.images[0];

  const [referenceSelection, setReferenceSelection] = useState<{
    campaignId: string;
    imageId: string | null;
    photos: ReferencePhoto[];
  }>({
    campaignId: campaign.id,
    imageId: null,
    photos: [],
  });
  const references =
    referenceSelection.campaignId === campaign.id &&
    referenceSelection.imageId === (current?.id || null)
      ? referenceSelection.photos
      : [];
  const setReferences = useCallback(
    (photos: ReferencePhoto[]) => {
      setReferenceSelection({ campaignId: campaign.id, imageId: current?.id || null, photos });
    },
    [campaign.id, current?.id]
  );

  const [working, setWorking] = useState<'generate' | 'select' | 'discard' | 'export' | null>(null);
  const [confirmDiscard, setConfirmDiscard] = useState(false);
  const [feedback, setFeedback] = useState<{ text: string; error?: boolean } | null>(null);
  const [customKicker, setCustomKicker] = useState<{ campaignId: string; value: string } | null>(null);
  const [customHeadline, setCustomHeadline] = useState<{ campaignId: string; value: string } | null>(null);
  const [customDesc, setCustomDesc] = useState<{ campaignId: string; value: string } | null>(null);

  const archived = campaign.status === 'FINALIZADA';
  const brief = { audience: audience.trim(), message: message.trim() };
  const currentDestination = current?.destinationPath || destinationPath;
  const storeDestination = currentDestination === '/cotizar' ? 'Cotizador' : 'Tienda';
  const creativeCallToAction = currentDestination === '/cotizar' ? 'Cotizá ahora' : 'Ver en tienda';

  const currentReferencePhotos = current?.referencePhotos || [];
  const savedReferencePhotos: ReferencePhoto[] =
    current && current.compositionVersion === 6
      ? currentReferencePhotos
          .filter((saved) => typeof saved.itemId === 'string' && Number.isInteger(saved.photoIndex))
          .map((saved) => ({
            kind: saved.kind,
            itemId: saved.itemId as string,
            photoIndex: saved.photoIndex as number,
            name: saved.name,
            url: campaignImageReferenceUrl(campaign.id, current.id, saved.index),
          }))
      : [];

  const featuredProductName =
    savedReferencePhotos[0]?.name || references[0]?.name || current?.referenceNames?.[0] || '';
  const lucasHeadline = (campaign.metaKit.headline || '').trim();
  const lucasDescription = (campaign.metaKit.descriptionAndCta || '')
    .split(/·\s*Botón:/i)[0]
    .trim();

  const defaultKicker = featuredProductName
    ? currentDestination === '/cotizar'
      ? 'FABRICACIÓN 3D EN COSTA RICA'
      : 'CATÁLOGO VÉRTICE CR · DESAMPARADOS'
    : currentDestination === '/cotizar'
    ? 'IMPRESIÓN 3D A MEDIDA'
    : 'TALLER DE IMPRESIÓN 3D · CR';

  const defaultHeadline =
    lucasHeadline ||
    featuredProductName ||
    (currentDestination === '/cotizar' ? 'Cotizá tu pieza 3D a medida' : campaign.name);

  const defaultDescription =
    lucasDescription ||
    (currentDestination === '/cotizar'
      ? 'Subí tu referencia o modelo 3D y recibí presupuesto directo del taller.'
      : 'Impresión 3D con acabado técnico y envío a todo Costa Rica.');

  const creativeKicker =
    customKicker?.campaignId === campaign.id ? customKicker.value : defaultKicker;
  const creativeHeadline =
    customHeadline?.campaignId === campaign.id ? customHeadline.value : defaultHeadline;
  const creativeDescription =
    customDesc?.campaignId === campaign.id ? customDesc.value : defaultDescription;

  const couponBadge =
    campaign.couponCode && campaign.discountPct > 0
      ? `CUPÓN ${campaign.couponCode} · ${campaign.discountPct} %`
      : null;

  const creativePrimaryText =
    (campaign.metaKit.primaryText || '').trim() ||
    (currentDestination === '/cotizar'
      ? '¿Necesitás fabricar una pieza o repuesto en 3D? Subí una foto o tu archivo STL en el cotizador de Vértice CR y te preparamos el presupuesto.'
      : 'Piezas e insumos de impresión 3D listos para tu setup o taller en Costa Rica.');

  const creativeDestinationUrl = getCreativeDestinationUrl(campaign, currentDestination);

  const currentReady = Boolean(
    current &&
      current.compositionVersion === 6 &&
      savedReferencePhotos.length > 0 &&
      savedReferencePhotos.length === currentReferencePhotos.length
  );
  const referencesMatchCurrent =
    references.length === savedReferencePhotos.length &&
    savedReferencePhotos.every((saved) =>
      references.some((selected) => sameReferencePhoto(saved, selected))
    );
  const currentCompositeReady = currentReady && referencesMatchCurrent;
  const chosen = Boolean(current && current.id === studio.selectedId && currentCompositeReady);

  const heroCutoutSourceUrl =
    cutoutMode === 'cutout' && current && currentCompositeReady && savedReferencePhotos[0]
      ? campaignImageReferenceUrl(campaign.id, current.id, currentReferencePhotos[0]?.index ?? 0, true)
      : null;

  useEffect(() => {
    if (!heroCutoutSourceUrl) return;
    const controller = new AbortController();
    let active = true;
    setCutoutLoadingKey(heroCutoutSourceUrl);
    prepareTrimmedCutoutPreview(heroCutoutSourceUrl, controller.signal)
      .then((res) => {
        if (!active) {
          URL.revokeObjectURL(res.objectUrl);
          return;
        }
        setCutoutPreview((prev) => {
          if (prev?.objectUrl) URL.revokeObjectURL(prev.objectUrl);
          return { key: heroCutoutSourceUrl, objectUrl: res.objectUrl, hasTransparency: res.hasTransparency };
        });
      })
      .catch(() => {
        // Si el servicio de recorte no responde, mantiene la foto original sin romper la vista previa.
      })
      .finally(() => {
        if (active) setCutoutLoadingKey((prev) => (prev === heroCutoutSourceUrl ? null : prev));
      });
    return () => {
      active = false;
      controller.abort();
    };
  }, [heroCutoutSourceUrl]);

  const activeCutout =
    cutoutMode === 'cutout' && heroCutoutSourceUrl && cutoutPreview?.key === heroCutoutSourceUrl
      ? cutoutPreview
      : null;
  const isCuttingOut = Boolean(heroCutoutSourceUrl && cutoutLoadingKey === heroCutoutSourceUrl);

  const imageRatioClass =
    current?.aspectRatio === '9:16'
      ? 'aspect-[9/16]'
      : current?.aspectRatio === '1:1'
      ? 'aspect-square'
      : 'aspect-[4/5]';

  const stageBounds =
    current?.aspectRatio === '9:16'
      ? { left: '7.8%', right: '7.8%', top: '11%', bottom: '28%' }
      : current?.aspectRatio === '1:1'
      ? { left: '8.5%', right: '8.5%', top: '14.2%', bottom: '38%' }
      : { left: '7.8%', right: '7.8%', top: '13.2%', bottom: '34%' };

  async function handleGenerate() {
    setFeedback(null);
    setWorking('generate');
    try {
      const result = await generateCampaignImage(campaign.id, {
        ...brief,
        style,
        aspectRatio,
        destinationPath,
        references: references.map(({ kind, itemId, photoIndex }) => ({
          kind,
          itemId,
          photoIndex,
        })),
      });
      onStudioChange(result.studio);
      setPreviewId(result.generatedId);
      setConfirmDiscard(false);
      setFeedback({ text: 'Variante creada. Podés alternar encuadre, vistas y textos abajo sin gastar otra generación.' });
    } catch (error) {
      setFeedback({
        text: error instanceof Error ? error.message : 'No pudimos generar la imagen.',
        error: true,
      });
    } finally {
      setWorking(null);
    }
  }

  async function handleDownload() {
    if (!current) return;
    if (!currentCompositeReady) {
      setFeedback({
        text: 'Seleccioná las fotos reales de esta variante antes de exportar el PNG.',
        error: true,
      });
      return;
    }
    setFeedback(null);
    setWorking('export');
    try {
      const exportPhotos = savedReferencePhotos.map(({ url, name }, idx) => ({
        url:
          idx === 0 && cutoutMode === 'cutout' && current
            ? campaignImageReferenceUrl(campaign.id, current.id, currentReferencePhotos[0]?.index ?? 0, true)
            : url,
        name,
      }));
      const { blob, width, height } = await composeCampaignAdPng({
        imageUrl: campaignImageUrl(campaign.id, current.id),
        productPhotos: exportPhotos,
        aspectRatio: current.aspectRatio,
        kicker: creativeKicker,
        headline: creativeHeadline,
        description: creativeDescription,
        callToAction: creativeCallToAction,
        couponBadge,
        layoutMode,
        photoFit,
        photoEnhance,
        cutoutMode,
      });
      const objectUrl = URL.createObjectURL(blob);
      const link = document.createElement('a');
      const safeName = campaign.slug.replace(/[^a-z0-9]+/gi, '-').replace(/^-|-$/g, '');
      link.href = objectUrl;
      link.download = 'vertice-' + safeName + '-' + width + 'x' + height + '.png';
      document.body.appendChild(link);
      link.click();
      link.remove();
      window.setTimeout(() => URL.revokeObjectURL(objectUrl), 1000);
      setFeedback({ text: 'Anuncio descargado en PNG · ' + width + ' × ' + height + ' px.' });
    } catch (error) {
      setFeedback({
        text: error instanceof Error ? error.message : 'No pudimos preparar el anuncio.',
        error: true,
      });
    } finally {
      setWorking(null);
    }
  }

  async function handleImageAction(action: 'select' | 'discard') {
    if (!current) return;
    setFeedback(null);
    setWorking(action);
    try {
      const result = await changeCampaignImage(campaign.id, current.id, action);
      onStudioChange(result.studio);
      setPreviewId(action === 'select' ? current.id : null);
      setConfirmDiscard(false);
      setFeedback({
        text: action === 'select' ? 'Imagen aprobada para esta campaña.' : 'Variante descartada.',
      });
    } catch (error) {
      setFeedback({
        text: error instanceof Error ? error.message : 'No pudimos actualizar la imagen.',
        error: true,
      });
    } finally {
      setWorking(null);
    }
  }

  const detailPhotos = layoutMode === 'showcase' ? savedReferencePhotos.slice(1, 3) : [];

  return (
    <section className="matte-card min-w-0 space-y-5 rounded-2xl p-4 sm:p-5">
      <header className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <h2 className="font-display text-xl font-bold">Estudio de anuncios</h2>
          <p className="mt-1 text-sm text-[var(--text-secondary)]">
            {campaign.name} · {campaign.objective}
          </p>
        </div>
        <span className="badge-info">
          <Sparkles className="mr-1 inline h-3.5 w-3.5" />
          Lucas
        </span>
      </header>

      {feedback && (
        <p
          role={feedback.error ? 'alert' : 'status'}
          className={
            feedback.error
              ? 'text-sm text-[var(--status-danger)]'
              : 'text-sm text-[var(--status-ok)]'
          }
        >
          {feedback.text}
        </p>
      )}

      <div className="grid items-start gap-5 xl:grid-cols-[minmax(0,1.15fr)_minmax(0,1fr)]">
        <div className="min-w-0 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="text-sm font-bold">Vista previa del anuncio</h3>
            {current && (
              <span className={chosen ? 'badge-success' : 'badge-info'}>
                {chosen ? 'Anuncio aprobado' : !currentReady ? 'Fondo anterior' : 'Variante lista'}
              </span>
            )}
          </div>

          <article className="overflow-hidden rounded-xl border border-[var(--hairline)] bg-[var(--bg-canvas)]">
            <div className="flex items-center gap-2.5 p-3">
              <img
                src="/brand/vertice-isotipo-v-flat.png"
                alt=""
                className="h-8 w-8 rounded-full bg-[var(--bg-elevated)] p-1"
              />
              <div>
                <p className="text-sm font-bold">Vértice CR</p>
                <p className="text-xs text-[var(--text-secondary)]">Publicidad · Vista previa</p>
              </div>
            </div>
            <AiMarkdownText
              content={creativePrimaryText}
              className="break-words px-3 pb-3 text-sm leading-relaxed"
            />

            {current ? (
              <div className={'relative w-full overflow-hidden bg-[#161618] ' + imageRatioClass}>
                <img
                  src={campaignImageUrl(campaign.id, current.id)}
                  alt=""
                  className="absolute inset-0 h-full w-full object-cover"
                />
                <div
                  aria-hidden="true"
                  className="absolute inset-0 bg-gradient-to-b from-[#101012]/80 via-transparent to-[#101012]/95"
                />

                {currentCompositeReady ? (
                  <div style={stageBounds} className="absolute z-10">
                    {/* Halo cálido detrás de la pieza protagonista */}
                    <div
                      aria-hidden="true"
                      className="pointer-events-none absolute -inset-6 rounded-full bg-[#ff6a1f]/18 blur-2xl"
                    />
                    {cutoutMode === 'cutout' && activeCutout?.hasTransparency ? (
                      <div
                        className={`relative flex items-center justify-center ${
                          detailPhotos.length > 0 ? 'h-[88%]' : 'h-full'
                        } w-full`}
                      >
                        {/* Sombra de contacto sobre la superficie del fondo */}
                        <div
                          aria-hidden="true"
                          className="pointer-events-none absolute bottom-1 h-7 w-[72%] rounded-full bg-black/80 blur-xl"
                        />
                        <img
                          src={activeCutout.objectUrl}
                          alt={savedReferencePhotos[0]?.name || 'Producto recortado'}
                          className={`relative z-10 max-h-full max-w-full object-contain drop-shadow-[0_18px_24px_rgba(0,0,0,0.78)] ${
                            photoEnhance === 'enhanced' ? 'brightness-110 contrast-105 saturate-110' : ''
                          }`}
                        />
                      </div>
                    ) : (
                      <div
                        className={`relative overflow-hidden rounded-2xl border border-[#ff6a1f]/40 bg-[#18181c] shadow-2xl ${
                          detailPhotos.length > 0 ? 'h-[88%]' : 'h-full'
                        } w-full`}
                      >
                        <img
                          src={savedReferencePhotos[0]?.url}
                          alt={savedReferencePhotos[0]?.name || 'Foto aprobada del producto'}
                          className={`h-full w-full ${
                            photoFit === 'cover' ? 'object-cover' : 'object-contain p-2.5'
                          } ${photoEnhance === 'enhanced' ? 'brightness-110 contrast-105 saturate-110' : ''}`}
                        />
                        {isCuttingOut && (
                          <div className="absolute inset-0 flex items-center justify-center bg-black/55 backdrop-blur-[2px]">
                            <span className="inline-flex items-center gap-1.5 rounded-full border border-[#ff6a1f]/60 bg-[#161618]/90 px-3 py-1.5 text-[11px] font-semibold text-white">
                              <Scissors className="h-3.5 w-3.5 animate-pulse text-[#ff6a1f]" />
                              Recortando solo el producto con IA…
                            </span>
                          </div>
                        )}
                      </div>
                    )}

                    {detailPhotos.length > 0 && (
                      <div className="absolute bottom-0 right-3 flex items-center gap-2">
                        {detailPhotos.map((photo) => (
                          <div
                            key={photo.kind + ':' + photo.itemId + ':' + photo.photoIndex}
                            className="h-16 w-24 overflow-hidden rounded-xl border border-white/25 bg-[#18181c] shadow-xl sm:h-20 sm:w-28"
                          >
                            <img
                              src={photo.url}
                              alt={photo.name}
                              className={`h-full w-full object-cover ${
                                photoEnhance === 'enhanced' ? 'brightness-110 contrast-105 saturate-110' : ''
                              }`}
                            />
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                ) : currentReady ? (
                  <div
                    style={stageBounds}
                    className="absolute z-10 grid place-items-center rounded-2xl border border-white/15 bg-[#1e1e22]/90 p-4 text-center text-xs text-white/80"
                  >
                    Recuperando la foto aprobada del catálogo…
                  </div>
                ) : null}

                {!currentReady && (
                  <div className="absolute inset-0 z-20 grid place-content-center bg-[#161618]/95 p-5 text-center text-white">
                    <div className="max-w-sm">
                      <p className="font-bold">Variante anterior</p>
                      <p className="mt-1 text-sm">
                        Esta variante se creó con el modo anterior. Creá una nueva para montar la foto real del catálogo con el nuevo encuadre limpio.
                      </p>
                    </div>
                  </div>
                )}

                <div className="absolute inset-x-4 top-4 flex items-center justify-between gap-2 sm:inset-x-6 sm:top-5">
                  <div className="flex items-center gap-2.5">
                    <img
                      src="/brand/vertice-isotipo-v-flat.png"
                      alt=""
                      className="h-9 w-9 object-contain sm:h-10 sm:w-10"
                    />
                    <span className="font-display text-sm font-bold text-white sm:text-base">
                      Vértice CR
                    </span>
                  </div>
                  {couponBadge && (
                    <span className="rounded-full border border-[#ff6a1f] bg-[#161618]/90 px-2.5 py-1 text-[10px] font-bold tracking-wide text-white sm:px-3 sm:text-xs">
                      {couponBadge}
                    </span>
                  )}
                </div>

                <div className="absolute inset-x-4 bottom-4 space-y-2 sm:inset-x-6 sm:bottom-6 sm:space-y-2.5">
                  <div className="flex items-center gap-2">
                    <span className="h-1 w-5 rounded-full bg-[#ff6a1f]" />
                    <p className="truncate text-[10px] font-bold uppercase tracking-[0.14em] text-[#ff6a1f] sm:text-xs">
                      {creativeKicker}
                    </p>
                  </div>
                  <p className="line-clamp-2 max-w-[28rem] font-display text-xl font-bold leading-tight text-white sm:text-3xl">
                    {creativeHeadline}
                  </p>
                  {creativeDescription && (
                    <p className="line-clamp-2 max-w-[32rem] text-xs leading-relaxed text-white/90 sm:text-sm">
                      {creativeDescription}
                    </p>
                  )}
                  <span className="inline-flex items-center gap-2 rounded-xl bg-[#ff6a1f] px-3.5 py-2 text-xs font-bold text-white shadow-lg shadow-[#ff6a1f]/30 sm:px-4 sm:py-2.5">
                    <span>{creativeCallToAction}</span>
                    <span aria-hidden="true">→</span>
                  </span>
                </div>
              </div>
            ) : (
              <div className="grid aspect-[4/3] place-items-center border-y border-[var(--hairline)] bg-[var(--bg-elevated)] p-5 text-center">
                <div className="max-w-56">
                  <Images className="mx-auto h-8 w-8 text-[var(--accent)]" aria-hidden="true" />
                  <p className="mt-2 text-sm font-semibold">La imagen aparecerá aquí</p>
                  <p className="mt-1 text-xs text-[var(--text-secondary)]">
                    Elegí una foto del catálogo y generá el fondo para revisar el anuncio completo.
                  </p>
                </div>
              </div>
            )}

            <footer className="flex flex-wrap items-center justify-between gap-2 p-3">
              <div className="min-w-0 flex-1 break-words">
                <p className="text-sm font-bold">{creativeHeadline}</p>
                <p className="mt-1 text-xs text-[var(--text-secondary)]">{creativeDescription}</p>
              </div>
              <span className="rounded-lg bg-[var(--bg-elevated)] px-2.5 py-1.5 text-xs font-semibold">
                {storeDestination}
              </span>
            </footer>
          </article>

          {currentCompositeReady && (
            <div className="space-y-2.5 rounded-xl border border-[var(--hairline)] bg-[var(--bg-elevated)]/60 p-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="text-[11px] font-bold text-[var(--text-primary)]">
                  Composición y texto en vivo (sin gastar otra generación)
                </p>
                <div className="flex flex-wrap items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() =>
                      setCutoutMode((prev) => (prev === 'cutout' ? 'framed' : 'cutout'))
                    }
                    className={`inline-flex items-center gap-1 rounded-lg border px-2.5 py-1 text-[11px] font-semibold ${
                      cutoutMode === 'cutout'
                        ? 'border-[var(--accent)]/55 bg-[var(--accent-soft)]/35 text-[var(--accent)]'
                        : 'border-[var(--hairline)] bg-[var(--bg-surface)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                    }`}
                  >
                    <Scissors className="h-3 w-3" />
                    {cutoutMode === 'cutout' ? 'Solo producto (sin fondo)' : 'Foto completa'}
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      setPhotoEnhance((prev) => (prev === 'enhanced' ? 'natural' : 'enhanced'))
                    }
                    className="rounded-lg border border-[var(--hairline)] bg-[var(--bg-surface)] px-2.5 py-1 text-[11px] font-semibold text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
                  >
                    Luz de foto: {photoEnhance === 'enhanced' ? 'Realzada' : 'Original'}
                  </button>
                  {cutoutMode === 'framed' && (
                    <button
                      type="button"
                      onClick={() => setPhotoFit((prev) => (prev === 'cover' ? 'contain' : 'cover'))}
                      className="rounded-lg border border-[var(--hairline)] bg-[var(--bg-surface)] px-2.5 py-1 text-[11px] font-semibold text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
                    >
                      Encuadre: {photoFit === 'cover' ? 'Llenar marco' : 'Foto completa'}
                    </button>
                  )}
                  {savedReferencePhotos.length > 1 && (
                    <button
                      type="button"
                      onClick={() =>
                        setLayoutMode((prev) => (prev === 'hero' ? 'showcase' : 'hero'))
                      }
                      className="rounded-lg border border-[var(--accent)]/45 bg-[var(--accent-soft)]/30 px-2.5 py-1 text-[11px] font-semibold text-[var(--accent)]"
                    >
                      Diseño: {layoutMode === 'hero' ? '1 foto protagonista' : 'Principal + detalle'}
                    </button>
                  )}
                </div>
              </div>
              <input
                type="text"
                maxLength={52}
                value={creativeKicker}
                onChange={(e) => setCustomKicker({ campaignId: campaign.id, value: e.target.value })}
                placeholder="Etiqueta superior naranja"
                aria-label="Etiqueta superior naranja"
                className="input-matte w-full rounded-lg px-2.5 py-1.5 text-xs uppercase"
              />
              <input
                type="text"
                maxLength={80}
                value={creativeHeadline}
                onChange={(e) =>
                  setCustomHeadline({ campaignId: campaign.id, value: e.target.value })
                }
                placeholder="Titular principal sobre la imagen"
                aria-label="Titular sobre la imagen"
                className="input-matte w-full rounded-lg px-2.5 py-1.5 text-xs font-semibold"
              />
              <input
                type="text"
                maxLength={140}
                value={creativeDescription}
                onChange={(e) => setCustomDesc({ campaignId: campaign.id, value: e.target.value })}
                placeholder="Subtítulo corto sobre la imagen"
                aria-label="Subtítulo sobre la imagen"
                className="input-matte w-full rounded-lg px-2.5 py-1.5 text-xs"
              />
            </div>
          )}

          {currentCompositeReady && (
            <div className="rounded-lg border border-[var(--hairline)] bg-[var(--bg-canvas)] p-2.5">
              <p className="text-[10px] font-bold uppercase tracking-wide text-[var(--text-muted)]">
                Enlace con seguimiento para Meta Ads
              </p>
              <a
                href={creativeDestinationUrl}
                target="_blank"
                rel="noreferrer"
                className="mt-1 block break-all text-xs text-[var(--accent)] underline"
              >
                {creativeDestinationUrl}
              </a>
            </div>
          )}

          {studio.images.length > 0 && (
            <div role="group" aria-label="Variantes generadas" className="flex flex-wrap gap-2">
              {studio.images.map((image, index) => (
                <button
                  key={image.id}
                  type="button"
                  aria-label={'Ver variante ' + (studio.images.length - index) + ' · ' + image.aspectRatio}
                  aria-pressed={current?.id === image.id}
                  onClick={() => {
                    setPreviewId(image.id);
                    setConfirmDiscard(false);
                  }}
                  className={
                    'relative rounded-lg border p-1 transition focus-visible:ring-2 focus-visible:ring-[var(--accent)] ' +
                    (current?.id === image.id
                      ? 'border-[var(--accent)] bg-[var(--accent-soft)]'
                      : 'border-[var(--hairline)]')
                  }
                >
                  <img
                    src={campaignImageUrl(campaign.id, image.id)}
                    alt=""
                    loading="lazy"
                    className="h-11 w-11 rounded object-cover"
                  />
                  {image.id === studio.selectedId && image.compositionVersion === 6 && (
                    <Check className="absolute bottom-1 right-1 h-4 w-4 rounded-full bg-[var(--bg-surface)] text-[var(--status-ok)]" />
                  )}
                </button>
              ))}
            </div>
          )}

          {current && (
            <div className="space-y-2">
              {current.referenceNames?.length ? (
                <p className="break-words text-xs text-[var(--text-secondary)]">
                  Pieza destacada: <strong>{current.referenceNames.join(', ')}</strong>
                </p>
              ) : null}
              <AiUsageBadge usage={current.usage} />
              <div className="flex flex-wrap items-center gap-2">
                {!chosen && !archived && currentCompositeReady && (
                  <button
                    type="button"
                    disabled={Boolean(working)}
                    onClick={() => void handleImageAction('select')}
                    className="btn-accent inline-flex min-h-10 items-center gap-2 rounded-lg px-3 text-xs font-bold"
                  >
                    <Check className="h-4 w-4" /> Aprobar esta imagen
                  </button>
                )}
                <button
                  type="button"
                  disabled={Boolean(working) || !currentCompositeReady}
                  onClick={() => void handleDownload()}
                  className="btn-ghost inline-flex min-h-10 items-center gap-2 rounded-lg px-3 text-xs font-semibold disabled:opacity-50"
                >
                  <Download className="h-4 w-4" />{' '}
                  {working === 'export' ? 'Preparando PNG…' : 'Descargar PNG para Meta Ads'}
                </button>
                {!chosen && !archived && (
                  <button
                    type="button"
                    disabled={Boolean(working)}
                    onClick={() => setConfirmDiscard(true)}
                    className="btn-ghost inline-flex min-h-10 items-center gap-2 rounded-lg px-3 text-xs"
                  >
                    <Trash2 className="h-4 w-4" /> Descartar
                  </button>
                )}
              </div>
              {confirmDiscard && (
                <div className="flex flex-wrap items-center gap-2 rounded-lg border border-[var(--status-danger)]/40 p-2.5 text-xs">
                  <span className="font-semibold">¿Descartar esta variante?</span>
                  <button
                    type="button"
                    onClick={() => setConfirmDiscard(false)}
                    className="btn-ghost rounded-lg px-2 py-1.5"
                  >
                    Conservar
                  </button>
                  <button
                    type="button"
                    disabled={Boolean(working)}
                    onClick={() => void handleImageAction('discard')}
                    className="rounded-lg bg-[var(--status-danger)] px-2 py-1.5 text-white"
                  >
                    Descartar
                  </button>
                </div>
              )}
            </div>
          )}
        </div>

        <div className="min-w-0 space-y-3 rounded-xl border border-[var(--hairline)] bg-[var(--bg-canvas)] p-3.5">
          <h3 className="text-sm font-bold">Qué querés comunicar</h3>
          <label className="block text-xs font-semibold">
            Público <span className="font-normal text-[var(--text-muted)]">· Opcional</span>
            <input
              value={audience}
              onChange={(e) => setAudience(e.target.value)}
              maxLength={140}
              className="input-matte mt-1.5 block w-full rounded-lg px-3 py-2.5 font-normal"
            />
          </label>
          <label className="block text-xs font-semibold">
            Idea principal <span className="font-normal text-[var(--text-muted)]">· Opcional</span>
            <textarea
              value={message}
              onChange={(e) => setMessage(e.target.value)}
              maxLength={450}
              rows={3}
              className="input-matte mt-1.5 block w-full resize-y rounded-lg px-3 py-2.5 font-normal"
            />
          </label>
          <div className="flex flex-col gap-1.5">
            <span className="text-xs font-semibold">Destino del botón</span>
            <CustomSelect
              value={destinationPath}
              options={[
                { value: '/tienda', label: 'Catálogo de tienda' },
                { value: '/cotizar', label: 'Cotizador a medida' },
              ]}
              onChange={(value) => setDestinationPath(value as CampaignImageDestination)}
              ariaLabel="Destino del botón del anuncio"
            />
          </div>
          <div className="flex flex-col gap-1.5">
            <span className="text-xs font-semibold">Formato de la imagen</span>
            <CustomSelect
              value={aspectRatio}
              options={FORMATS}
              onChange={(value) => setAspectRatio(value as CampaignImageRatio)}
              ariaLabel="Formato de la imagen"
            />
          </div>
          <div className="flex flex-col gap-1.5">
            <span className="text-xs font-semibold">Ambiente del fondo (IA gratuita)</span>
            <CustomSelect
              value={style}
              options={STYLES}
              onChange={(value) => setStyle(value as CampaignImageStyle)}
              ariaLabel="Estilo visual"
            />
          </div>
          {!archived && imageGenerationEnabled && (
            <CampaignReferencePicker
              campaignId={campaign.id}
              selected={references}
              onChange={setReferences}
              disabled={Boolean(working)}
              restoreKey={current ? campaign.id + ':' + current.id : ''}
              restoreImageId={current?.id || ''}
              restoreReferences={current?.referencePhotos || []}
              restoreNames={!currentReady ? current?.referenceNames || [] : []}
            />
          )}
          <div className="grid gap-2">
            <button
              type="button"
              disabled={
                archived ||
                !imageGenerationEnabled ||
                Boolean(working) ||
                writing ||
                !references.length
              }
              onClick={() => void handleGenerate()}
              className="btn-accent inline-flex min-h-11 items-center justify-center gap-2 rounded-lg px-3 text-sm font-bold disabled:opacity-50"
            >
              <ImagePlus className="h-4 w-4" />{' '}
              {working === 'generate'
                ? 'Generando fondo…'
                : current
                ? 'Generar nueva atmósfera'
                : 'Generar anuncio'}
            </button>
            <button
              type="button"
              disabled={archived || Boolean(working) || writing}
              onClick={() => void onWrite(brief)}
              className="btn-ghost inline-flex min-h-11 items-center justify-center gap-2 rounded-lg px-3 text-sm font-semibold"
            >
              <PenLine className="h-4 w-4" />{' '}
              {writing ? 'Redactando…' : 'Redactar texto con Lucas'}
            </button>
          </div>
          {!archived && imageGenerationEnabled && (
            <p className="text-xs leading-relaxed text-[var(--text-secondary)]">
              La IA genera el ambiente fotográfico de taller a costo $0 y respeta intacta la foto real de tu pieza. Podés alternar entre 1 foto protagonista o vista con detalles sin volver a generar.
            </p>
          )}
          {campaign.aiUsage ? (
            <div className="space-y-1">
              <p className="text-xs text-[var(--text-secondary)]">Consumo de la redacción</p>
              <AiUsageBadge usage={campaign.aiUsage} />
            </div>
          ) : (
            <p className="text-xs text-[var(--text-secondary)]">Consumo del texto sin registro.</p>
          )}
          {!imageGenerationEnabled && !archived && (
            <p className="text-xs text-[var(--text-secondary)]">
              La generación de imágenes está pendiente de configuración.
            </p>
          )}
        </div>
      </div>
    </section>
  );
}
