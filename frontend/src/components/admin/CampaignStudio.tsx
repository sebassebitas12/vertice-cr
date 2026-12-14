import { useCallback, useState } from 'react';
import { Check, Download, ImagePlus, Images, PenLine, Sparkles, Trash2 } from 'lucide-react';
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
import { composeCampaignAdPng } from '../../utils/campaignAdCanvas';

const FORMATS: Array<{ value: CampaignImageRatio; label: string }> = [
  { value: '4:5', label: 'Feed vertical · 4:5' },
  { value: '1:1', label: 'Feed cuadrado · 1:1' },
  { value: '9:16', label: 'Historia · 9:16' },
];

const STYLES: Array<{ value: CampaignImageStyle; label: string }> = [
  { value: 'workshop', label: 'Textura grafito' },
  { value: 'closeup', label: 'Luz naranja' },
  { value: 'context', label: 'Retícula técnica' },
];

function initialDestination(campaign: AdminCampaign): CampaignImageDestination {
  const context = [campaign.name, campaign.objective, campaign.metaKit.headline].join(' ');
  if (/cotiz|repuest|medida/i.test(context)) return '/cotizar';
  return campaign.destinationPath.startsWith('/cotizar') ? '/cotizar' : '/tienda';
}

function sameReferencePhoto(saved: { kind: string; itemId?: string; photoIndex?: number }, selected: ReferencePhoto) {
  return saved.kind === selected.kind && saved.itemId === selected.itemId && saved.photoIndex === selected.photoIndex;
}

function getCreativeDestinationUrl(campaign: AdminCampaign, destinationPath: CampaignImageDestination) {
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

export default function CampaignStudio({ campaign, imageGenerationEnabled, writing, onWrite, onStudioChange }: Props) {
  const [audience, setAudience] = useState(campaign.creativeStudio.brief.audience);
  const [message, setMessage] = useState(campaign.creativeStudio.brief.message);
  const [aspectRatio, setAspectRatio] = useState<CampaignImageRatio>('4:5');
  const [style, setStyle] = useState<CampaignImageStyle>('workshop');
  const defaultDestination = initialDestination(campaign);
  const [destinationSelection, setDestinationSelection] = useState(() => ({
    campaignId: campaign.id,
    value: defaultDestination,
  }));
  const destinationPath = destinationSelection.campaignId === campaign.id
    ? destinationSelection.value
    : defaultDestination;
  const setDestinationPath = (value: CampaignImageDestination) => setDestinationSelection({ campaignId: campaign.id, value });
  const [previewId, setPreviewId] = useState<string | null>(null);
  const studio = campaign.creativeStudio;
  const current = studio.images.find((image) => image.id === (previewId || studio.selectedId))
    ?? studio.images[0];
  const [referenceSelection, setReferenceSelection] = useState<{
    campaignId: string;
    imageId: string | null;
    photos: ReferencePhoto[];
  }>({
    campaignId: campaign.id,
    imageId: null,
    photos: [],
  });
  const references = referenceSelection.campaignId === campaign.id &&
    referenceSelection.imageId === (current?.id || null)
    ? referenceSelection.photos
    : [];
  const setReferences = useCallback((photos: ReferencePhoto[]) => {
    setReferenceSelection({ campaignId: campaign.id, imageId: current?.id || null, photos });
  }, [campaign.id, current?.id]);
  const [working, setWorking] = useState<'generate' | 'select' | 'discard' | 'export' | null>(null);
  const [confirmDiscard, setConfirmDiscard] = useState(false);
  const [feedback, setFeedback] = useState<{ text: string; error?: boolean } | null>(null);
  const [customHeadline, setCustomHeadline] = useState<{ campaignId: string; value: string } | null>(null);
  const [customDesc, setCustomDesc] = useState<{ campaignId: string; value: string } | null>(null);
  const archived = campaign.status === 'FINALIZADA';
  const brief = { audience: audience.trim(), message: message.trim() };
  const currentDestination = current?.destinationPath || destinationPath;
  const storeDestination = currentDestination === '/cotizar' ? 'Cotizador' : 'Tienda';
  const creativeCallToAction = currentDestination === '/cotizar' ? 'Cotizá ahora' : 'Ver tienda';
  const defaultHeadline = currentDestination === '/cotizar'
    ? 'Cotizá tu pieza 3D a medida'
    : campaign.metaKit.headline || campaign.name;
  const defaultDescription = currentDestination === '/cotizar'
    ? 'Subí una foto o un archivo 3D y contanos qué necesitás.'
    : campaign.metaKit.descriptionAndCta.split(/·\s*Botón:/i)[0].trim();
  const creativeHeadline = customHeadline?.campaignId === campaign.id ? customHeadline.value : defaultHeadline;
  const creativeDescription = customDesc?.campaignId === campaign.id ? customDesc.value : defaultDescription;
  const couponBadge = campaign.couponCode && campaign.discountPct > 0
    ? `CUPÓN ${campaign.couponCode} · ${campaign.discountPct} %`
    : null;
  const creativePrimaryText = currentDestination === '/cotizar'
    ? '¿Necesitás un repuesto a medida? Subí una foto o un archivo 3D en el cotizador de Vértice CR. Revisamos tu solicitud y te enviamos el presupuesto.'
    : campaign.metaKit.primaryText;
  const creativeDestinationUrl = getCreativeDestinationUrl(campaign, currentDestination);
  const currentReferencePhotos = current?.referencePhotos || [];
  const savedReferencePhotos: ReferencePhoto[] = current && current.compositionVersion === 6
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
  const currentReady = Boolean(
    current && current.compositionVersion === 6 && savedReferencePhotos.length > 0 &&
    savedReferencePhotos.length === currentReferencePhotos.length
  );
  const referencesMatchCurrent = references.length === savedReferencePhotos.length &&
    savedReferencePhotos.every((saved) => references.some((selected) => sameReferencePhoto(saved, selected)));
  const currentCompositeReady = currentReady && referencesMatchCurrent;
  const chosen = Boolean(current && current.id === studio.selectedId && currentCompositeReady);
  const imageRatioClass = current?.aspectRatio === '9:16'
    ? 'aspect-[9/16]'
    : current?.aspectRatio === '1:1' ? 'aspect-square' : 'aspect-[4/5]';
  const imageGalleryBounds = current?.aspectRatio === '9:16'
    ? { left: '5.19%', right: '5.19%', top: '8.54%', bottom: '24.90%' }
    : current?.aspectRatio === '1:1'
      ? { left: '5.19%', right: '5.19%', top: '15.19%', bottom: '44.26%' }
      : { left: '5.19%', right: '5.19%', top: '12.15%', bottom: '35.41%' };

  async function handleGenerate() {
    setFeedback(null);
    setWorking('generate');
    try {
      const result = await generateCampaignImage(campaign.id, {
        ...brief,
        style,
        aspectRatio,
        destinationPath,
        references: references.map(({ kind, itemId, photoIndex }) => ({ kind, itemId, photoIndex })),
      });
      onStudioChange(result.studio);
      setPreviewId(result.generatedId);
      setConfirmDiscard(false);
      setFeedback({ text: 'Variante guardada. Revisá la imagen antes de elegirla.' });
    } catch (error) {
      setFeedback({ text: error instanceof Error ? error.message : 'No pudimos generar la imagen.', error: true });
    } finally {
      setWorking(null);
    }
  }

  async function handleDownload() {
    if (!current) return;
    if (!currentCompositeReady) {
      setFeedback({ text: 'Esta variante todavía no tiene cargadas sus fotos reales del catálogo. Volvé a seleccionar las fotos de esta variante antes de exportarla.', error: true });
      return;
    }
    setFeedback(null);
    setWorking('export');
    try {
      const { blob, width, height } = await composeCampaignAdPng({
        imageUrl: campaignImageUrl(campaign.id, current.id),
        productPhotos: savedReferencePhotos.map(({ url, name }) => ({ url, name })),
        aspectRatio: current.aspectRatio,
        headline: creativeHeadline,
        description: creativeDescription,
        callToAction: creativeCallToAction,
        couponBadge,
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
      setFeedback({ text: error instanceof Error ? error.message : 'No pudimos preparar el anuncio.', error: true });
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
      setFeedback({ text: action === 'select' ? 'Imagen elegida para esta campaña.' : 'Variante descartada.' });
    } catch (error) {
      setFeedback({ text: error instanceof Error ? error.message : 'No pudimos actualizar la imagen.', error: true });
    } finally {
      setWorking(null);
    }
  }

  return (
    <section className="matte-card min-w-0 space-y-5 rounded-2xl p-4 sm:p-5">
      <header className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <h2 className="font-display text-xl font-bold">Estudio de anuncios</h2>
          <p className="mt-1 text-sm text-[var(--text-secondary)]">{campaign.name} · {campaign.objective}</p>
        </div>
        <span className="badge-info"><Sparkles className="mr-1 inline h-3.5 w-3.5" />Lucas</span>
      </header>

      {feedback && <p role={feedback.error ? 'alert' : 'status'} className={feedback.error ? 'text-sm text-[var(--status-danger)]' : 'text-sm text-[var(--status-ok)]'}>{feedback.text}</p>}

      <div className="grid items-start gap-5 xl:grid-cols-[minmax(0,1.15fr)_minmax(0,1fr)]">
        <div className="min-w-0 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="text-sm font-bold">Vista previa del anuncio</h3>
            {current && <span className={chosen ? 'badge-success' : 'badge-info'}>{chosen ? 'Anuncio elegido' : !currentReady ? 'Fondo anterior' : 'Variante'}</span>}
          </div>
          <article className="overflow-hidden rounded-xl border border-[var(--hairline)] bg-[var(--bg-canvas)]">
            <div className="flex items-center gap-2.5 p-3">
              <img src="/brand/vertice-isotipo-v-flat.png" alt="" className="h-8 w-8 rounded-full bg-[var(--bg-elevated)] p-1" />
              <div><p className="text-sm font-bold">Vértice CR</p><p className="text-xs text-[var(--text-secondary)]">Anuncio · Vista previa</p></div>
            </div>
            <AiMarkdownText content={creativePrimaryText} className="break-words px-3 pb-3 text-sm leading-relaxed" />
            {current ? (
              <div className={'relative w-full overflow-hidden bg-[#161618] ' + imageRatioClass}>
                <img
                  src={campaignImageUrl(campaign.id, current.id)}
                  alt=""
                  className="absolute inset-0 h-full w-full object-cover"
                />
                <div aria-hidden="true" className="absolute inset-0 bg-gradient-to-b from-black/65 via-transparent to-[#161618]/95" />
                {currentCompositeReady ? (
                  <div style={imageGalleryBounds} className="absolute z-10 flex min-h-0 flex-col gap-2">
                    <div className="grid min-h-0 flex-1 place-items-center overflow-hidden rounded-xl border border-white/10 bg-[#1e1e22]/35 shadow-xl">
                      <img src={savedReferencePhotos[0]?.url} alt={savedReferencePhotos[0]?.name || 'Foto aprobada del producto'} className="h-full w-full object-contain" />
                    </div>
                    {savedReferencePhotos.length > 1 && (
                      <div className={'grid h-[21%] min-h-0 shrink-0 gap-2 ' + (savedReferencePhotos.length === 2 ? 'grid-cols-1' : 'grid-cols-2')}>
                        {savedReferencePhotos.slice(1, 3).map((photo) => (
                          <div key={photo.kind + ':' + photo.itemId + ':' + photo.photoIndex} className="grid min-h-0 place-items-center overflow-hidden rounded-lg border border-white/10 bg-[#1e1e22]/45">
                            <img src={photo.url} alt={photo.name} className="h-full w-full object-contain" />
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                ) : currentReady ? (
                  <div style={imageGalleryBounds} className="absolute z-10 grid place-items-center rounded-xl border border-white/10 bg-[#1e1e22]/90 p-4 text-center text-xs text-white/80">
                    Recuperando la foto aprobada del catálogo…
                  </div>
                ) : null}
                {!currentReady && (
                  <div className="absolute inset-0 z-20 grid place-content-center bg-[#161618]/95 p-5 text-center text-white">
                    <div className="max-w-sm">
                      <p className="font-bold">Variante anterior</p>
                      <p className="mt-1 text-sm">Esta variante se creó con el modo anterior y pudo cambiar la forma del producto. Creá una nueva para usar la foto real sin alteraciones.</p>
                    </div>
                  </div>
                )}
                <div className="absolute inset-x-4 top-4 flex items-center justify-between gap-2 sm:inset-x-6 sm:top-6">
                  <div className="flex items-center gap-2.5">
                    <img src="/brand/vertice-isotipo-v-flat.png" alt="" className="h-9 w-9 object-contain sm:h-11 sm:w-11" />
                    <span className="font-display text-sm font-bold text-white sm:text-base">Vértice CR</span>
                  </div>
                  {couponBadge && (
                    <span className="rounded-full border border-[#ff6a1f] bg-[#161618]/90 px-2.5 py-1 text-[10px] font-bold tracking-wide text-white sm:px-3 sm:text-xs">
                      {couponBadge}
                    </span>
                  )}
                </div>
                <div className="absolute inset-x-4 bottom-4 space-y-2.5 sm:inset-x-6 sm:bottom-6 sm:space-y-3">
                  <p className="text-[10px] font-bold tracking-[0.16em] text-[#ff6a1f] sm:text-xs">IMPRESIÓN 3D A MEDIDA</p>
                  <p className="line-clamp-2 max-w-[28rem] font-display text-xl font-bold leading-tight text-white sm:text-3xl">{creativeHeadline}</p>
                  {creativeDescription && <p className="line-clamp-2 max-w-[32rem] text-xs leading-relaxed text-white/90 sm:text-sm">{creativeDescription}</p>}
                  <span className="inline-flex rounded-lg bg-[#ff6a1f] px-3 py-2 text-xs font-bold text-white sm:px-4 sm:py-2.5">{creativeCallToAction}</span>
                </div>
              </div>
            ) : (
              <div className="grid aspect-[4/3] place-items-center border-y border-[var(--hairline)] bg-[var(--bg-elevated)] p-5 text-center">
                <div className="max-w-52">
                  <Images className="mx-auto h-8 w-8 text-[var(--accent)]" aria-hidden="true" />
                  <p className="mt-2 text-sm font-semibold">La imagen aparecerá aquí</p>
                  <p className="mt-1 text-xs text-[var(--text-secondary)]">Generá una variante para revisar el anuncio completo.</p>
                </div>
              </div>
            )}
            <footer className="flex flex-wrap items-center justify-between gap-2 p-3">
              <div className="min-w-0 flex-1 break-words">
                <p className="text-sm font-bold">{creativeHeadline}</p>
                <p className="mt-1 text-xs text-[var(--text-secondary)]">{creativeDescription}</p>
              </div>
              <span className="rounded-lg bg-[var(--bg-elevated)] px-2.5 py-1.5 text-xs font-semibold">{storeDestination}</span>
            </footer>
          </article>
          {currentCompositeReady && (
            <div className="space-y-2 rounded-xl border border-[var(--hairline)] bg-[var(--bg-elevated)]/60 p-3">
              <p className="text-[11px] font-bold text-[var(--text-primary)]">Ajustar texto del anuncio (sin gastar generación)</p>
              <input
                type="text"
                maxLength={80}
                value={creativeHeadline}
                onChange={(e) => setCustomHeadline({ campaignId: campaign.id, value: e.target.value })}
                placeholder="Titular principal sobre la imagen"
                aria-label="Titular sobre la imagen"
                className="input-matte w-full rounded-lg px-2.5 py-1.5 text-xs"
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
            <p className="text-xs leading-relaxed text-[var(--text-secondary)]">El fondo lo generó la IA. Las fotos reales aprobadas del catálogo se colocan encima sin redibujar el producto; revisá que la foto y el texto se lean bien antes de descargar el anuncio.</p>
          )}
          {currentCompositeReady && (
            <div className="rounded-lg border border-[var(--hairline)] bg-[var(--bg-canvas)] p-2.5">
              <p className="text-[10px] font-bold uppercase tracking-wide text-[var(--text-muted)]">Enlace de destino para Meta Ads</p>
              <a href={creativeDestinationUrl} target="_blank" rel="noreferrer" className="mt-1 block break-all text-xs text-[var(--accent)] underline">{creativeDestinationUrl}</a>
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
                  onClick={() => { setPreviewId(image.id); setConfirmDiscard(false); }}
                  className={'relative rounded-lg border p-1 transition focus-visible:ring-2 focus-visible:ring-[var(--accent)] ' +
                    (current?.id === image.id ? 'border-[var(--accent)] bg-[var(--accent-soft)]' : 'border-[var(--hairline)]')}
                >
                  <img src={campaignImageUrl(campaign.id, image.id)} alt="" loading="lazy" className="h-11 w-11 rounded object-cover" />
                  {image.id === studio.selectedId && image.compositionVersion === 6 && <Check className="absolute bottom-1 right-1 h-4 w-4 rounded-full bg-[var(--bg-surface)] text-[var(--status-ok)]" />}
                </button>
              ))}
            </div>
          )}

          {current && (
            <div className="space-y-2">
              {current.referenceNames?.length ? <p className="break-words text-xs text-[var(--text-secondary)]">Producto usado como referencia: {current.referenceNames.join(", ")}</p> : null}
              <AiUsageBadge usage={current.usage} />
              <div className="flex flex-wrap items-center gap-2">
                {!chosen && !archived && currentCompositeReady && (
                  <button type="button" disabled={Boolean(working)} onClick={() => void handleImageAction('select')} className="btn-accent inline-flex min-h-10 items-center gap-2 rounded-lg px-3 text-xs font-bold">
                    <Check className="h-4 w-4" /> Elegir esta imagen
                  </button>
                )}
                <button type="button" disabled={Boolean(working) || !currentCompositeReady} onClick={() => void handleDownload()} className="btn-ghost inline-flex min-h-10 items-center gap-2 rounded-lg px-3 text-xs font-semibold disabled:opacity-50">
                  <Download className="h-4 w-4" /> {working === 'export' ? 'Preparando anuncio…' : 'Descargar anuncio para Meta Ads'}
                </button>
                {!chosen && !archived && (
                  <button type="button" disabled={Boolean(working)} onClick={() => setConfirmDiscard(true)} className="btn-ghost inline-flex min-h-10 items-center gap-2 rounded-lg px-3 text-xs">
                    <Trash2 className="h-4 w-4" /> Descartar
                  </button>
                )}
              </div>
              {confirmDiscard && (
                <div className="flex flex-wrap items-center gap-2 rounded-lg border border-[var(--status-danger)]/40 p-2.5 text-xs">
                  <span className="font-semibold">¿Descartar esta variante?</span>
                  <button type="button" onClick={() => setConfirmDiscard(false)} className="btn-ghost rounded-lg px-2 py-1.5">Conservar</button>
                  <button type="button" disabled={Boolean(working)} onClick={() => void handleImageAction('discard')} className="rounded-lg bg-[var(--status-danger)] px-2 py-1.5 text-white">Descartar</button>
                </div>
              )}
            </div>
          )}
        </div>

        <div className="min-w-0 space-y-3 rounded-xl border border-[var(--hairline)] bg-[var(--bg-canvas)] p-3.5">
          <h3 className="text-sm font-bold">Qué querés comunicar</h3>
          <label className="block text-xs font-semibold">
            Público <span className="font-normal text-[var(--text-muted)]">· Opcional</span>
            <input value={audience} onChange={(e) => setAudience(e.target.value)} maxLength={140} className="input-matte mt-1.5 block w-full rounded-lg px-3 py-2.5 font-normal" />
          </label>
          <label className="block text-xs font-semibold">
            Idea principal <span className="font-normal text-[var(--text-muted)]">· Opcional</span>
            <textarea value={message} onChange={(e) => setMessage(e.target.value)} maxLength={450} rows={3} className="input-matte mt-1.5 block w-full resize-y rounded-lg px-3 py-2.5 font-normal" />
          </label>
          <div className="flex flex-col gap-1.5">
            <span className="text-xs font-semibold">Destino del botón</span>
            <CustomSelect
              value={destinationPath}
              options={[
                { value: '/cotizar', label: 'Cotizador · /cotizar' },
                { value: '/tienda', label: 'Tienda · /tienda' },
              ]}
              onChange={(value) => setDestinationPath(value as CampaignImageDestination)}
              ariaLabel="Destino del botón del anuncio"
            />
          </div>
          <div className="flex flex-col gap-1.5">
            <span className="text-xs font-semibold">Formato de la imagen</span>
            <CustomSelect value={aspectRatio} options={FORMATS} onChange={(value) => setAspectRatio(value as CampaignImageRatio)} ariaLabel="Formato de la imagen" />
          </div>
          <div className="flex flex-col gap-1.5">
            <span className="text-xs font-semibold">Estilo visual</span>
            <CustomSelect value={style} options={STYLES} onChange={(value) => setStyle(value as CampaignImageStyle)} ariaLabel="Estilo visual" />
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
            <button type="button" disabled={archived || !imageGenerationEnabled || Boolean(working) || writing || !references.length} onClick={() => void handleGenerate()} className="btn-accent inline-flex min-h-11 items-center justify-center gap-2 rounded-lg px-3 text-sm font-bold disabled:opacity-50">
              <ImagePlus className="h-4 w-4" /> {working === 'generate' ? 'Preparando anuncio…' : current ? 'Generar otro anuncio' : 'Generar anuncio'}
            </button>
            <button type="button" disabled={archived || Boolean(working) || writing} onClick={() => void onWrite(brief)} className="btn-ghost inline-flex min-h-11 items-center justify-center gap-2 rounded-lg px-3 text-sm font-semibold">
              <PenLine className="h-4 w-4" /> {writing ? 'Redactando…' : 'Redactar texto con Lucas'}
            </button>
          </div>
          {!archived && imageGenerationEnabled && (
            <p className="text-xs leading-relaxed text-[var(--text-secondary)]">La IA genera únicamente el fondo. Las fotos aprobadas del mismo producto se montan encima sin alterarlas; el logo, el titular y el botón se agregan por separado.</p>
          )}
          {campaign.aiUsage ? (
            <div className="space-y-1">
              <p className="text-xs text-[var(--text-secondary)]">Consumo de la redacción</p>
              <AiUsageBadge usage={campaign.aiUsage} />
            </div>
          ) : (
            <p className="text-xs text-[var(--text-secondary)]">Consumo del texto sin registro.</p>
          )}
          {!imageGenerationEnabled && !archived && <p className="text-xs text-[var(--text-secondary)]">La generación de imágenes está pendiente de configuración.</p>}
        </div>
      </div>
    </section>
  );
}
