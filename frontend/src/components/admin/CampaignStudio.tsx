import { useCallback, useState } from 'react';
import { Check, Download, ImagePlus, Images, PenLine, Sparkles, Trash2 } from 'lucide-react';
import {
  campaignImageReferenceUrl,
  campaignImageUrl,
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
  { value: 'workshop', label: 'Taller en acción' },
  { value: 'closeup', label: 'Detalle de fabricación' },
  { value: 'context', label: 'Solución en contexto' },
];

function initialDestination(campaign: AdminCampaign): CampaignImageDestination {
  const context = [campaign.name, campaign.objective, campaign.metaKit.headline].join(' ');
  if (/cotiz|repuest|medida/i.test(context)) return '/cotizar';
  return campaign.destinationPath.startsWith('/cotizar') ? '/cotizar' : '/tienda';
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
  const [referenceSelection, setReferenceSelection] = useState<{ campaignId: string; photos: ReferencePhoto[] }>({
    campaignId: campaign.id,
    photos: [],
  });
  const references = referenceSelection.campaignId === campaign.id ? referenceSelection.photos : [];
  const setReferences = useCallback((photos: ReferencePhoto[]) => {
    setReferenceSelection({ campaignId: campaign.id, photos });
  }, [campaign.id]);
  const [previewId, setPreviewId] = useState<string | null>(null);
  const [working, setWorking] = useState<'generate' | 'select' | 'discard' | 'export' | null>(null);
  const [confirmDiscard, setConfirmDiscard] = useState(false);
  const [feedback, setFeedback] = useState<{ text: string; error?: boolean } | null>(null);
  const studio = campaign.creativeStudio;
  const current = studio.images.find((image) => image.id === (previewId || studio.selectedId))
    ?? studio.images[0];
  const archived = campaign.status === 'FINALIZADA';
  const brief = { audience: audience.trim(), message: message.trim() };
  const currentDestination = current?.destinationPath || destinationPath;
  const storeDestination = currentDestination === '/cotizar' ? 'Cotizador' : 'Tienda';
  const creativeCallToAction = currentDestination === '/cotizar' ? 'Cotizá ahora' : 'Ver tienda';
  const creativeHeadline = currentDestination === '/cotizar'
    ? 'Cotizá tu pieza 3D a medida'
    : campaign.metaKit.headline || campaign.name;
  const creativeDescription = currentDestination === '/cotizar'
    ? 'Subí una foto o un archivo 3D y contanos qué necesitás.'
    : campaign.metaKit.descriptionAndCta.split(/·\s*Botón:/i)[0].trim();
  const creativePrimaryText = currentDestination === '/cotizar'
    ? '¿Necesitás un repuesto a medida? Subí una foto o un archivo 3D en el cotizador de Vértice CR. Revisamos tu solicitud y te enviamos el presupuesto.'
    : campaign.metaKit.primaryText;
  const creativeDestinationUrl = getCreativeDestinationUrl(campaign, currentDestination);
  const currentReferencePhotos = current
    ? (current.referencePhotos || []).map((photo) => ({
        ...photo,
        url: campaignImageReferenceUrl(campaign.id, current.id, photo.index),
      }))
    : [];
  const currentReady = Boolean(current && current.compositionVersion === 3 && currentReferencePhotos.length);
  const chosen = Boolean(current && current.id === studio.selectedId && currentReady);
  const imageRatioClass = current?.aspectRatio === '9:16'
    ? 'aspect-[9/16]'
    : current?.aspectRatio === '1:1' ? 'aspect-square' : 'aspect-[4/5]';
  const productCardPosition = current?.aspectRatio === '9:16'
    ? 'inset-x-[14%] top-[18%] bottom-[44%]'
    : current?.aspectRatio === '1:1'
      ? 'inset-x-[13%] top-[12%] bottom-[47%]'
      : 'inset-x-[13%] top-[14%] bottom-[45%]';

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
    if (!currentReady) {
      setFeedback({ text: 'Esta variante puede repetir la pieza en el fondo. Generá un anuncio nuevo antes de descargar.', error: true });
      return;
    }
    setFeedback(null);
    setWorking('export');
    try {
      const { blob, width, height } = await composeCampaignAdPng({
        backgroundUrl: campaignImageUrl(campaign.id, current.id),
        aspectRatio: current.aspectRatio,
        headline: creativeHeadline,
        description: creativeDescription,
        callToAction: creativeCallToAction,
        referenceImages: currentReferencePhotos.map(({ url, name }) => ({ url, name })),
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
                {currentReady ? (
                  <div className={'absolute rounded-2xl border border-white/15 bg-[#1e1e22]/95 p-2.5 shadow-xl sm:p-4 ' + productCardPosition}>
                    {currentReferencePhotos.length === 1 ? (
                      <figure className="flex h-full min-h-0 flex-col gap-1.5">
                        <img src={currentReferencePhotos[0].url} alt={currentReferencePhotos[0].name} className="min-h-0 w-full flex-1 rounded-lg object-contain" />
                        <figcaption className="line-clamp-1 px-1 text-center text-[10px] font-semibold text-white/90 sm:text-xs">{currentReferencePhotos[0].name}</figcaption>
                      </figure>
                    ) : (
                      <div className="grid h-full min-h-0 grid-cols-[1.2fr_1fr] gap-2.5">
                        <figure className="flex min-h-0 flex-col gap-1.5">
                          <img src={currentReferencePhotos[0].url} alt={currentReferencePhotos[0].name} className="min-h-0 w-full flex-1 rounded-lg object-contain" />
                          <figcaption className="line-clamp-1 px-1 text-center text-[10px] font-semibold text-white/90 sm:text-xs">{currentReferencePhotos[0].name}</figcaption>
                        </figure>
                        <div className={'grid min-h-0 gap-2.5 ' + (currentReferencePhotos.length > 2 ? 'grid-rows-2' : 'grid-rows-1')}>
                          {currentReferencePhotos.slice(1).map((photo) => (
                            <figure key={photo.index} className="flex min-h-0 flex-col gap-1">
                              <img src={photo.url} alt={photo.name} className="min-h-0 w-full flex-1 rounded-lg object-contain" />
                              <figcaption className="line-clamp-1 px-1 text-center text-[9px] font-semibold text-white/90 sm:text-[10px]">{photo.name}</figcaption>
                            </figure>
                          ))}
                        </div>
                      </div>
                    )}
                  </div>
                ) : (
                  <div className="absolute inset-0 z-20 grid place-content-center bg-[#161618]/95 p-5 text-center text-white">
                        <div className="max-w-sm">
                          <p className="font-bold">Fondo anterior</p>
                          <p className="mt-1 text-sm">Esta variante pudo inventar una segunda pieza. Generá un anuncio nuevo para usar un fondo vacío y la foto real del catálogo.</p>
                        </div>
                      </div>
                    )}
                <div className="absolute inset-x-4 top-4 flex items-center gap-2.5 sm:inset-x-6 sm:top-6">
                  <img src="/brand/vertice-isotipo-v-flat.png" alt="" className="h-9 w-9 object-contain sm:h-11 sm:w-11" />
                  <span className="font-display text-sm font-bold text-white sm:text-base">Vértice CR</span>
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
          {currentReady && (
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
                  {image.id === studio.selectedId && image.compositionVersion === 3 && <Check className="absolute bottom-1 right-1 h-4 w-4 rounded-full bg-[var(--bg-surface)] text-[var(--status-ok)]" />}
                </button>
              ))}
            </div>
          )}

          {current && (
            <div className="space-y-2">
              {current.referenceNames?.length ? <p className="break-words text-xs text-[var(--text-secondary)]">Fotos de {current.referenceNames.join(", ")}</p> : null}
              <AiUsageBadge usage={current.usage} />
              <div className="flex flex-wrap items-center gap-2">
                {!chosen && !archived && currentReady && (
                  <button type="button" disabled={Boolean(working)} onClick={() => void handleImageAction('select')} className="btn-accent inline-flex min-h-10 items-center gap-2 rounded-lg px-3 text-xs font-bold">
                    <Check className="h-4 w-4" /> Elegir esta imagen
                  </button>
                )}
                <button type="button" disabled={Boolean(working) || !currentReady} onClick={() => void handleDownload()} className="btn-ghost inline-flex min-h-10 items-center gap-2 rounded-lg px-3 text-xs font-semibold disabled:opacity-50">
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
            <p className="text-xs leading-relaxed text-[var(--text-secondary)]">Las fotos seleccionadas se incorporan intactas al anuncio. La IA genera solo un fondo vacío y no recibe esas fotos, para evitar que invente una segunda pieza.</p>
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
