import { VERSION, PolicyLink } from '../components/LegalControls';
import {
  lazy,
  Suspense,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ChangeEvent,
  type DragEvent,
} from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import {
  AlertCircle,
  ArrowLeft,
  ArrowRight,
  Box,
  Camera,
  CheckCircle2,
  LogIn,
  Sparkles,
  Trash2,
  Upload,
} from 'lucide-react';
import {
  askQuoteGuide,
  createQuoteRequest,
  type QuoteGuideResponse,
} from '../api/catalogApi';
import { ApiError } from '../api/client';
import CustomSelect from '../components/ui/CustomSelect';
import { useAuth } from '../context/AuthContext';
import { usePreferences } from '../context/PreferencesContext';
import type { QuoteRequestSummary } from '../types/catalog';

const QuoteModelPreview = lazy(() => import('../components/three/QuoteModelPreview'));

type StepNum = 1 | 2 | 3 | 4;

interface PhotoPreview {
  file: File;
  url: string;
}

interface ModelPreview {
  file: File;
  url: string;
}

const MAX_PHOTOS = 4;
const MAX_PHOTO_BYTES = 5 * 1024 * 1024;
const MAX_MODEL_BYTES = 25 * 1024 * 1024;
const MAX_MODEL_FILES = 3;
const DRAFT_KEY = 'vertice_quote_draft_v1';
const SUBMISSION_KEY = 'vertice_quote_submission_v1';
const EXAMPLE_PHOTO_URL =
  'https://qbmeattcovfdrosroszz.supabase.co/storage/v1/object/public/catalog-media/products/estuche-beyblade-x-3-slots/02-v2.jpg';

interface QuoteDraft {
  description?: string;
  guideAnswer?: string;
  desiredPolymer?: string;
  widthCm?: string;
  heightCm?: string;
  depthCm?: string;
  quantity?: string;
}

function loadAndClearLoginDraft(): QuoteDraft {
  if (typeof window === 'undefined') return {};
  try {
    const raw = window.sessionStorage.getItem(DRAFT_KEY);
    if (raw) {
      window.sessionStorage.removeItem(DRAFT_KEY);
      return JSON.parse(raw) as QuoteDraft;
    }
    return {};
  } catch {
    return {};
  }
}

function sanitizeDecimalCm(raw: string): string {
  const cleaned = raw.replace(/[^0-9.]/g, '');
  const parts = cleaned.split('.');
  if (parts.length > 2) return `${parts[0]}.${parts.slice(1).join('')}`;
  return cleaned;
}

async function compressPhotoForVision(
  file: File
): Promise<{ mimeType: 'image/jpeg'; base64: string } | null> {
  return new Promise((resolve) => {
    const img = new Image();
    const objUrl = URL.createObjectURL(file);
    img.onload = () => {
      try {
        const MAX_DIM = 640;
        let { width, height } = img;
        if (width > MAX_DIM || height > MAX_DIM) {
          const ratio = Math.min(MAX_DIM / width, MAX_DIM / height);
          width = Math.max(1, Math.round(width * ratio));
          height = Math.max(1, Math.round(height * ratio));
        }
        const canvas = document.createElement('canvas');
        canvas.width = width;
        canvas.height = height;
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          resolve(null);
          return;
        }
        ctx.drawImage(img, 0, 0, width, height);
        const dataUrl = canvas.toDataURL('image/jpeg', 0.72);
        const base64 = dataUrl.split(',')[1] || '';
        if (!base64 || base64.length > 280000) {
          resolve(null);
          return;
        }
        resolve({ mimeType: 'image/jpeg', base64 });
      } catch {
        resolve(null);
      } finally {
        URL.revokeObjectURL(objUrl);
      }
    };
    img.onerror = () => {
      URL.revokeObjectURL(objUrl);
      resolve(null);
    };
    img.src = objUrl;
  });
}

export default function QuotePage() {
  const [searchParams] = useSearchParams();
  const baseSlug = searchParams.get('base');
  const queryNeed = searchParams.get('q');
  const queryPolymer = searchParams.get('polimero');
  const { user } = useAuth();
  const { locale } = usePreferences();
  const isEs = locale === 'es';

  const submitLock = useRef(false);
  const submission = useRef<{ signature: string; key: string } | null>(null);
  const photoInputRef = useRef<HTMLInputElement>(null);
  const modelInputRef = useRef<HTMLInputElement>(null);
  const errorRef = useRef<HTMLDivElement>(null);
  const photosRef = useRef<PhotoPreview[]>([]);
  const modelFilesRef = useRef<ModelPreview[]>([]);
  const lastAnalyzedDescRef = useRef<string>('');

  const initialDraft = useMemo(() => loadAndClearLoginDraft(), []);
  const [restoredDraftNotice, setRestoredDraftNotice] = useState<boolean>(() =>
    Boolean(initialDraft.description && initialDraft.description.trim().length > 0)
  );

  const [step, setStep] = useState<StepNum>(1);
  const [isDraggingPhotos, setIsDraggingPhotos] = useState(false);
  const [isDraggingModels, setIsDraggingModels] = useState(false);
  const [photos, setPhotos] = useState<PhotoPreview[]>([]);
  const [modelFiles, setModelFiles] = useState<ModelPreview[]>([]);
  const [selectedModelUrl, setSelectedModelUrl] = useState<string | null>(null);
  const [description, setDescription] = useState(() => {
    if (baseSlug) {
      return `Quisiera una versión a medida basada en ${baseSlug.replace(/-/g, ' ')}. `;
    }
    if (queryNeed) {
      return `Necesito fabricar a medida: ${queryNeed}. `;
    }
    return initialDraft.description ?? '';
  });
  const [guideAnswer, setGuideAnswer] = useState(() => initialDraft.guideAnswer ?? '');
  const [desiredPolymer, setDesiredPolymer] = useState(() =>
    queryPolymer && ['PLA+', 'PETG', 'ASA', 'ABS', 'TPU'].includes(queryPolymer)
      ? queryPolymer
      : initialDraft.desiredPolymer ?? ''
  );
  const [widthCm, setWidthCm] = useState(() => initialDraft.widthCm ?? '');
  const [heightCm, setHeightCm] = useState(() => initialDraft.heightCm ?? '');
  const [depthCm, setDepthCm] = useState(() => initialDraft.depthCm ?? '');
  const [quantity, setQuantity] = useState(() => initialDraft.quantity ?? '1');

  const [formError, setFormError] = useState<string | null>(null);
  const [allowVision, setVision] = useState(false);
  const [allowPhotoReview, setPhotoReview] = useState(false);
  const [photo3dChoice, setPhoto3dChoice] = useState<'yes' | 'no' | null>(null);
  const [photo3dWarning, setPhoto3dWarning] = useState(false);
  const [guideLoading, setGuideLoading] = useState(false);
  const [aiGuide, setAiGuide] = useState<QuoteGuideResponse | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [createdQuote, setCreatedQuote] = useState<QuoteRequestSummary | null>(null);

  useEffect(() => {
    photosRef.current = photos;
  }, [photos]);

  useEffect(() => {
    modelFilesRef.current = modelFiles;
  }, [modelFiles]);

  useEffect(() => {
    return () => {
      photosRef.current.forEach((p) => URL.revokeObjectURL(p.url));
      modelFilesRef.current.forEach((model) => URL.revokeObjectURL(model.url));
    };
  }, []);

  useEffect(() => {
    if (formError && errorRef.current) {
      errorRef.current.scrollIntoView({ behavior: 'smooth', block: 'center' });
    }
  }, [formError]);

  // Guardar borrador solo si un visitante sin sesión va a /acceso para volver y terminar su solicitud
  const saveDraftForLogin = () => {
    try {
      const draft: QuoteDraft = {
        description,
        guideAnswer,
        desiredPolymer,
        widthCm,
        heightCm,
        depthCm,
        quantity,
      };
      window.sessionStorage.setItem(DRAFT_KEY, JSON.stringify(draft));
    } catch {
      // ignore
    }
  };

  const guideQuestion = useMemo(() => {
    const lower = description.toLowerCase();
    if (/sol|carro|auto|moto|bici|exterior|porton|portón/.test(lower)) {
      return isEs
        ? '¿La pieza va a recibir sol directo o calor dentro de un vehículo?'
        : 'Will this part be exposed to direct sun or heat inside a vehicle?';
    }
    if (/tapa|encaj|broche|bisagra|soporte|gancho/.test(lower)) {
      return isEs
        ? 'Para que la pieza encaje bien, ¿se sostiene a presión, con pestañas o con tornillos?'
        : 'How does the original part attach: snap-fit, tabs, or screws?';
    }
    return isEs
      ? '¿Qué esfuerzo o peso aproximado va a soportar la pieza en uso diario?'
      : 'What load or daily wear will this part need to handle?';
  }, [description, isEs]);

  const addPhotoFiles = (files: File[]) => {
    setFormError(null);
    if (!files.length) return;

    const accepted: PhotoPreview[] = [];
    for (const file of files) {
      if (photos.length + accepted.length >= MAX_PHOTOS) {
        setFormError('Podés subir máximo 4 fotos por solicitud.');
        break;
      }
      if (!['image/jpeg', 'image/png', 'image/webp'].includes(file.type)) {
        setFormError('Solo se permiten fotos JPG, PNG o WEBP.');
        continue;
      }
      if (file.size > MAX_PHOTO_BYTES) {
        setFormError(`La foto ${file.name} supera el límite de 5 MB.`);
        continue;
      }
      accepted.push({ file, url: URL.createObjectURL(file) });
    }
    if (accepted.length > 0) {
      setVision(false); setPhoto3dChoice(null); setPhoto3dWarning(false); setPhotoReview(false);
      setPhotos((prev) => [...prev, ...accepted]);
    }
  };

  const handlePhotoSelect = (e: ChangeEvent<HTMLInputElement>) => {
    addPhotoFiles(Array.from(e.target.files ?? []));
    e.target.value = '';
  };

  const handlePhotoDrop = (e: DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    setIsDraggingPhotos(false);
    addPhotoFiles(Array.from(e.dataTransfer.files ?? []));
  };

  const handleRemovePhoto = (index: number) => {
    setVision(false); setPhoto3dChoice(null); setPhoto3dWarning(false); setPhotoReview(false);
    setPhotos((prev) => {
      const target = prev[index];
      if (target) URL.revokeObjectURL(target.url);
      return prev.filter((_, idx) => idx !== index);
    });
  };

  const addModelFiles = (files: File[]) => {
    setFormError(null);
    if (!files.length) return;

    const accepted: ModelPreview[] = [];
    for (const file of files) {
      if (modelFiles.length + accepted.length >= MAX_MODEL_FILES) {
        setFormError(`Podés adjuntar hasta ${MAX_MODEL_FILES} modelos 3D por solicitud.`);
        break;
      }
      if (!/\.(stl|3mf)$/i.test(file.name)) {
        setFormError('Solo se permiten modelos con extensión .stl o .3mf.');
        continue;
      }
      if (file.size === 0 || file.size > MAX_MODEL_BYTES) {
        setFormError(`El archivo ${file.name} debe pesar entre 1 byte y 25 MB.`);
        continue;
      }
      accepted.push({ file, url: URL.createObjectURL(file) });
    }

    if (accepted.length > 0) {
      setModelFiles((prev) => [...prev, ...accepted]);
      if (!selectedModelUrl) setSelectedModelUrl(accepted[0].url);
    }
  };

  const handleModelSelect = (e: ChangeEvent<HTMLInputElement>) => {
    addModelFiles(Array.from(e.target.files ?? []));
    e.target.value = '';
  };

  const handleModelDrop = (e: DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    setIsDraggingModels(false);
    addModelFiles(Array.from(e.dataTransfer.files ?? []));
  };

  const handleModelDragLeave = (e: DragEvent<HTMLDivElement>) => {
    const nextTarget = e.relatedTarget;
    if (nextTarget instanceof Node && e.currentTarget.contains(nextTarget)) return;
    setIsDraggingModels(false);
  };

  const handleRemoveModel = (url: string) => {
    const remaining = modelFiles.filter((model) => model.url !== url);
    URL.revokeObjectURL(url);
    setModelFiles(remaining);
    if (selectedModelUrl === url) setSelectedModelUrl(remaining[0]?.url ?? null);
    setFormError(null);
  };

  const selectedModel =
    modelFiles.find((model) => model.url === selectedModelUrl) ?? modelFiles[0] ?? null;

  const handleContinueToDetails = async () => {
    setFormError(null);
    if (description.trim().length < 10) {
      setFormError('Contanos un poco más qué necesitás (mínimo 10 caracteres).');
      return;
    }
    if (photos.length === 0 && modelFiles.length === 0) {
      setFormError('Subí al menos una foto de referencia o un archivo STL/3MF.');
      return;
    }

    setGuideLoading(true);
    try {
      const encodedPhotos = (
        await Promise.all((allowVision ? photos : []).slice(0, 4).map((p) => compressPhotoForVision(p.file)))
      ).filter((x): x is { mimeType: 'image/jpeg'; base64: string } => Boolean(x));

      const guideRes = await askQuoteGuide({
        allowVision, policyVersion: VERSION,
        description: description.trim(),
        photosCount: photos.length,
        hasModel3d: modelFiles.length > 0,
        modelFileNames: modelFiles.map((model) => model.file.name),
        photos: encodedPhotos,
      });

      if (guideRes.blocked) {
        setFormError(
          guideRes.message ||
            'Solo respondemos consultas técnicas sobre medidas, materiales, uso y entrega del producto.'
        );
        return;
      }

      setAiGuide(guideRes);
      if (lastAnalyzedDescRef.current && lastAnalyzedDescRef.current !== description.trim()) {
        setGuideAnswer('');
      }
      lastAnalyzedDescRef.current = description.trim();
      if (guideRes.suggestedPolymer) {
        setDesiredPolymer(guideRes.suggestedPolymer);
      }
      setStep(2);
      window.scrollTo({ top: 0, behavior: 'smooth' });
    } catch (err) {
      if (err instanceof ApiError && err.status === 400) {
        setFormError(err.message);
        return;
      }
      // Si el servicio IA no responde temporalmente, continuar con la pregunta guía de respaldo sin bloquear al cliente
      setAiGuide(null);
      setStep(2);
      window.scrollTo({ top: 0, behavior: 'smooth' });
    } finally {
      setGuideLoading(false);
    }
  };

  const handleContinueToReview = () => {
    setFormError(null);
    for (const [label, val] of [
      ['Ancho', widthCm],
      ['Alto', heightCm],
      ['Fondo', depthCm],
    ] as const) {
      if (!val) continue;
      const num = Number(val);
      if (!Number.isFinite(num) || num < 1 || num > 25) {
        setFormError(`${label} debe estar entre 1 y 25 cm (límite real de impresora).`);
        return;
      }
    }
    const qtyNum = Number(quantity);
    if (!Number.isInteger(qtyNum) || qtyNum < 1 || qtyNum > 99) {
      setFormError('La cantidad debe ser un número entero entre 1 y 99.');
      return;
    }
    setStep(3);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const handleSubmitQuote = async () => {
    if (!user || submitLock.current) return;
    if (photos.length > 0 && !modelFiles.length && photo3dChoice === null) {
      setPhoto3dWarning(true);
      setFormError('Elegí una opción en "Vista previa 3D desde tu foto" (Sí o No) antes de enviar tu solicitud.');
      return;
    }
    setPhoto3dWarning(false);
    submitLock.current = true;
    setSubmitting(true);
    setFormError(null);

    try {
      const fullDesc = guideAnswer.trim()
        ? `${description.trim()}\n\nDetalle adicional: ${guideAnswer.trim()}`
        : description.trim();

      const fd = new FormData();
      fd.append('allowPhotoReview', String(allowPhotoReview));
      fd.append('allowPhoto3d', String(photo3dChoice === 'yes' && !modelFiles.length));
      fd.append('policyVersion', VERSION);
      fd.append('description', fullDesc);
      fd.append('quantity', String(Number(quantity) || 1));
      if (desiredPolymer) {
        fd.append('desiredPolymer', desiredPolymer);
      }

      const dims: Record<string, number> = {};
      if (widthCm) dims.width = Number(widthCm);
      if (heightCm) dims.height = Number(heightCm);
      if (depthCm) dims.depth = Number(depthCm);
      if (Object.keys(dims).length > 0) {
        fd.append('dimensionsCm', JSON.stringify(dims));
      }

      for (const p of photos) {
        fd.append('photos', p.file);
      }
      for (const model of modelFiles) {
        fd.append('model3d', model.file);
      }

      const signature = JSON.stringify([user.id, Array.from(fd.entries(), ([field, value]) =>
        [field, typeof value === 'string' ? value : [value.name, value.size, value.lastModified]]
      )]);
      let saved = submission.current;
      try {
        const stored = window.sessionStorage.getItem(SUBMISSION_KEY);
        if (!saved && stored) saved = JSON.parse(stored);
      } catch { /* El bloqueo en memoria sigue disponible. */ }
      const key = saved?.signature === signature ? saved.key : crypto.randomUUID();
      submission.current = { signature, key };
      try { window.sessionStorage.setItem(SUBMISSION_KEY, JSON.stringify(submission.current)); } catch { /* Opcional. */ }
      const res = await createQuoteRequest(fd, key);
      submission.current = null;
      setCreatedQuote(res.quoteRequest);
      try {
        window.sessionStorage.removeItem(DRAFT_KEY);
        window.sessionStorage.removeItem(SUBMISSION_KEY);
      } catch {
        // ignore
      }
      setStep(4);
      window.scrollTo({ top: 0, behavior: 'smooth' });
    } catch (err) {
      setFormError(
        err instanceof ApiError && ![0, 408, 500, 502, 503, 504].includes(err.status)
          ? err.message
          : 'No pudimos confirmar el envío. Podés volver a intentar con la misma solicitud sin duplicarla.'
      );
    } finally {
      submitLock.current = false;
      setSubmitting(false);
    }
  };

  const resetAll = () => {
    photos.forEach((p) => URL.revokeObjectURL(p.url));
    setPhotos([]);
    modelFiles.forEach((model) => URL.revokeObjectURL(model.url));
    setModelFiles([]);
    setSelectedModelUrl(null);
    setDescription('');
    setGuideAnswer('');
    setDesiredPolymer('');
    setWidthCm('');
    setHeightCm('');
    setDepthCm('');
    setQuantity('1');
    setAiGuide(null);
    lastAnalyzedDescRef.current = '';
    setFormError(null);
    setCreatedQuote(null);
    try {
      window.sessionStorage.removeItem(DRAFT_KEY);
    } catch {
      // ignore
    }
    setVision(false); setPhoto3dChoice(null); setPhoto3dWarning(false); setPhotoReview(false);
    setStep(1);
  };

  const stepsMeta = [
    { num: 1 as const, label: isEs ? '01 Referencias' : '01 References' },
    { num: 2 as const, label: isEs ? '02 Detalles' : '02 Details' },
    { num: 3 as const, label: isEs ? '03 Revisión' : '03 Review' },
    { num: 4 as const, label: isEs ? '04 Recibida' : '04 Received' },
  ];

  return (
    <main className="mx-auto max-w-6xl px-4 py-4 sm:px-6">
      {/* Encabezado + 4 pasos en una sola franja compacta para que todo quepa a 100 % zoom en laptop */}
      <div className="flex flex-col gap-3 border-b border-[var(--hairline)] pb-3.5 lg:flex-row lg:items-center lg:justify-between">
        <div data-voice-block="true" className="min-w-0">
          <h1 className="font-display text-xl font-bold text-[var(--text-primary)] sm:text-2xl">
            {isEs ? 'Cotizá tu pieza ' : 'Quote your part '}
            <span className="text-[var(--accent)]">
              {isEs ? 'con foto o archivo 3D' : 'with a photo or 3D file'}
            </span>
          </h1>
          <p className="mt-0.5 text-xs text-[var(--text-secondary)]">
            {isEs
              ? 'Revisión humana en Desamparados · Sin precios inventados ni cobro hasta que aprobés.'
              : 'Human workshop review in Desamparados · No charge until you approve.'}
          </p>
        </div>

        {/* Indicador compacto de los 4 pasos (completados clickeables) */}
        <div className="grid shrink-0 grid-cols-2 gap-1.5 sm:grid-cols-4">
          {stepsMeta.map((s) => {
            const active = step === s.num;
            const completed = step > s.num;
            const canJumpBack = completed && step < 4;
            return (
              <button
                key={s.num}
                type="button"
                disabled={!canJumpBack}
                onClick={() => canJumpBack && setStep(s.num)}
                className={`rounded-lg border px-2.5 py-1.5 text-center text-[11px] font-semibold transition ${
                  active
                    ? 'border-[var(--accent)]/50 bg-[var(--accent-soft)] text-[var(--accent)]'
                    : completed
                    ? 'border-[var(--hairline)] bg-[var(--bg-surface)] text-[var(--text-primary)] hover:border-[var(--accent)]/40 cursor-pointer'
                    : 'border-transparent text-[var(--text-muted)] cursor-default'
                }`}
              >
                {s.label}
              </button>
            );
          })}
        </div>
      </div>

      {restoredDraftNotice && step === 1 && (
        <div className="alert-info mt-4 flex items-center justify-between gap-3 rounded-xl px-4 py-2.5 text-xs">
          <span>
            Recuperamos tu descripción y medidas guardadas. Volvé a adjuntar tus fotos o archivo 3D para continuar.
          </span>
          <button
            type="button"
            onClick={() => setRestoredDraftNotice(false)}
            className="shrink-0 font-semibold underline cursor-pointer"
          >
            Entendido
          </button>
        </div>
      )}

      {formError && (
        <div
          ref={errorRef}
          role="alert"
          className="alert-danger mt-5 flex items-start gap-2.5 rounded-2xl p-4 text-sm font-medium"
        >
          <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
          <span>{formError}</span>
        </div>
      )}

      {/* PASO 1 · REFERENCIAS */}
      {step === 1 && (
        <div className="mt-5 grid grid-cols-1 items-start gap-6 lg:grid-cols-12">
          <div className="lg:col-span-7 space-y-4 rounded-2xl border border-[var(--hairline)] bg-[var(--bg-surface)] p-5">
            <div>
              <h2 className="font-display text-base font-bold text-[var(--text-primary)]">
                Adjuntá una referencia
              </h2>
              <p className="mt-0.5 text-xs text-[var(--text-secondary)]">
                Mostranos lo que querés fabricar, reparar o adaptar.
              </p>
            </div>

            {/* Subida de fotos con Drag & Drop real */}
            <div
              onDragOver={(e) => {
                e.preventDefault();
                setIsDraggingPhotos(true);
              }}
              onDragLeave={() => setIsDraggingPhotos(false)}
              onDrop={handlePhotoDrop}
              onClick={() => photos.length < MAX_PHOTOS && photoInputRef.current?.click()}
              className={`cursor-pointer rounded-2xl border-2 border-dashed p-4 text-center transition ${
                isDraggingPhotos
                  ? 'border-[var(--accent)] bg-[var(--accent-soft)]'
                  : 'border-[var(--hairline)] bg-[var(--bg-canvas)] hover:border-[var(--accent)]/50'
              }`}
            >
              <div className="flex flex-wrap items-center justify-center gap-3">
                <Camera className="h-5 w-5 text-[var(--accent)]" />
                <div className="text-left">
                  <p className="text-xs font-semibold text-[var(--text-primary)]">
                    {isDraggingPhotos
                      ? 'Soltá tus fotos aquí'
                      : 'Soltá tus fotos aquí o tocá para elegirlas'}
                  </p>
                  <p className="text-[11px] text-[var(--text-muted)]">
                    JPG, PNG o WEBP · Hasta 4 fotos de 5 MB cada una
                  </p>
                </div>
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    photoInputRef.current?.click();
                  }}
                  className="matte-btn inline-flex items-center gap-1.5 rounded-full bg-[var(--bg-surface)] px-4 py-1.5 text-xs font-semibold cursor-pointer"
                >
                  <Upload className="h-3.5 w-3.5 text-[var(--accent)]" />
                  <span>Elegir fotos ({photos.length}/4)</span>
                </button>
              </div>
              <input
                ref={photoInputRef}
                type="file"
                accept="image/jpeg,image/png,image/webp"
                multiple
                onChange={handlePhotoSelect}
                className="hidden"
              />

              {photos.length > 0 && (
                <div
                  className="mt-3.5 grid grid-cols-2 gap-2.5 sm:grid-cols-4"
                  onClick={(e) => e.stopPropagation()}
                >
                  {photos.map((p, idx) => (
                    <div
                      key={p.url}
                      className="relative overflow-hidden rounded-xl border border-[var(--hairline)] bg-[var(--bg-surface)]"
                    >
                      <img
                        src={p.url}
                        alt={p.file.name}
                        className="aspect-square w-full object-cover"
                      />
                      <button
                        type="button"
                        aria-label={`Quitar ${p.file.name}`}
                        onClick={() => handleRemovePhoto(idx)}
                        className="absolute right-1 top-1 rounded-full bg-black/80 p-1 text-white hover:bg-red-500 cursor-pointer"
                      >
                        <Trash2 className="h-3 w-3" />
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </div>

            {/* Modelos 3D: arrastrar varios archivos y mostrar solo el seleccionado */}
            <div
              onDragOver={(e) => {
                e.preventDefault();
                setIsDraggingModels(true);
              }}
              onDragLeave={handleModelDragLeave}
              onDrop={handleModelDrop}
              className={`space-y-3 rounded-2xl border-2 border-dashed p-4 transition ${
                isDraggingModels
                  ? 'border-[var(--accent)] bg-[var(--accent-soft)]'
                  : 'border-[var(--hairline)] bg-[var(--bg-canvas)]'
              }`}
            >
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="flex min-w-0 items-center gap-3">
                  <Box className="h-5 w-5 shrink-0 text-[var(--accent)]" />
                  <div className="min-w-0">
                    <p className="text-xs font-semibold text-[var(--text-primary)]">
                      ¿Ya tenés modelos 3D?
                    </p>
                    <p className="text-[11px] text-[var(--text-muted)]">
                      {isDraggingModels
                        ? 'Soltá aquí tus modelos 3D'
                        : `Arrastralos aquí o elegí hasta ${MAX_MODEL_FILES} archivos .stl/.3mf de 25 MB cada uno.`}
                    </p>
                  </div>
                </div>
                <input
                  ref={modelInputRef}
                  type="file"
                  accept=".stl,.3mf"
                  multiple
                  onChange={handleModelSelect}
                  className="hidden"
                />
                <button
                  type="button"
                  disabled={modelFiles.length >= MAX_MODEL_FILES}
                  onClick={() => modelInputRef.current?.click()}
                  className="matte-btn inline-flex shrink-0 items-center gap-2 rounded-full bg-[var(--bg-surface)] px-4 py-2 text-xs font-semibold cursor-pointer disabled:cursor-not-allowed disabled:opacity-50"
                >
                  <Upload className="h-3.5 w-3.5 text-[var(--accent)]" />
                  {modelFiles.length > 0
                    ? `Agregar modelos (${modelFiles.length}/${MAX_MODEL_FILES})`
                    : 'Adjuntar modelos'}
                </button>
              </div>

              {modelFiles.length > 0 && (
                <div className="space-y-2" role="group" aria-label="Modelos 3D adjuntos">
                  {modelFiles.map((model, index) => {
                    const isSelected = selectedModel?.url === model.url;
                    const sizeLabel =
                      model.file.size >= 1024 * 1024
                        ? `${(model.file.size / (1024 * 1024)).toFixed(2)} MB`
                        : `${Math.max(1, Math.round(model.file.size / 1024))} KB`;
                    return (
                      <div
                        key={model.url}
                        className={`flex min-w-0 items-center gap-2 rounded-xl border p-2 ${
                          isSelected
                            ? 'border-[var(--accent)] bg-[var(--accent-soft)]'
                            : 'border-[var(--hairline)] bg-[var(--bg-surface)]'
                        }`}
                      >
                        <button
                          type="button"
                          aria-pressed={isSelected}
                          onClick={() => setSelectedModelUrl(model.url)}
                          className="flex min-w-0 flex-1 flex-col items-start gap-0.5 rounded-lg px-2 py-1 text-left cursor-pointer"
                        >
                          <span className="w-full break-all text-xs font-semibold text-[var(--text-primary)]">
                            {model.file.name}
                          </span>
                          <span className="text-[11px] text-[var(--text-muted)]">
                            {isSelected ? 'Seleccionado para vista previa' : `Modelo ${index + 1}`} · {sizeLabel}
                          </span>
                        </button>
                        <button
                          type="button"
                          aria-label={`Quitar ${model.file.name}`}
                          onClick={() => handleRemoveModel(model.url)}
                          className="shrink-0 rounded-full p-2 text-[var(--text-muted)] transition hover:bg-red-500/10 hover:text-red-500 cursor-pointer"
                        >
                          <Trash2 className="h-4 w-4" />
                        </button>
                      </div>
                    );
                  })}
                </div>
              )}

              {selectedModel && (
                <Suspense
                  fallback={
                    <div className="flex aspect-[16/10] w-full items-center justify-center rounded-xl border border-[var(--hairline)] bg-[var(--bg-surface)] text-xs text-[var(--text-secondary)]">
                      Preparando vista previa 3D...
                    </div>
                  }
                >
                  <QuoteModelPreview key={selectedModel.url} file={selectedModel.file} />
                </Suspense>
              )}
            </div>

            {/* Descripción en lenguaje normal */}
            <div>
              <div className="mb-2 flex items-center justify-between">
                <label
                  htmlFor="quote-desc"
                  className="block text-xs font-semibold text-[var(--text-primary)]"
                >
                  ¿Qué necesitás que hagamos?
                </label>
                <span className="text-[11px] text-[var(--text-muted)]">
                  {description.trim().length} caracteres
                </span>
              </div>
              <textarea
                id="quote-desc"
                rows={3}
                maxLength={1500}
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                placeholder="Ejemplo: se quebró la tapa de este estuche y necesito una igual que encaje a presión sin pegarse."
                className="min-h-[88px] max-h-[140px] w-full resize-none overflow-y-auto rounded-xl border border-[var(--hairline)] bg-[var(--bg-canvas)] p-3 text-sm leading-relaxed text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:outline-none focus:ring-1 focus:ring-[var(--accent)]"
              />
            </div>

            <p className="text-xs text-[var(--text-muted)]">
              La guía analiza tu descripción con IA. Evitá incluir datos personales. <PolicyLink />
            </p>
            {photos.length > 0 && (
              <label
                className={`flex cursor-pointer items-start gap-3 rounded-2xl border-2 p-4 text-sm transition ${
                  allowVision
                    ? 'border-[var(--accent)] bg-[var(--accent-soft)]/25 text-[var(--text-primary)]'
                    : 'border-[var(--accent)]/50 bg-[var(--bg-elevated)] text-[var(--text-primary)] hover:border-[var(--accent)]'
                }`}
              >
                <input
                  type="checkbox"
                  checked={allowVision}
                  onChange={(e) => setVision(e.target.checked)}
                  className="mt-0.5 h-5 w-5 shrink-0 cursor-pointer accent-[var(--accent)]"
                />
                <span className="space-y-0.5">
                  <span className="block font-bold text-[var(--text-primary)]">
                    Analizar fotos con la guía IA (opcional)
                  </span>
                  <span className="block text-xs leading-relaxed text-[var(--text-secondary)]">
                    Autorizo enviar estas fotos a Google Gemini para orientar esta solicitud.
                  </span>
                </span>
              </label>
            )}
            <div className="flex justify-end">
              <button
                type="button"
                disabled={guideLoading}
                onClick={() => void handleContinueToDetails()}
                className="accent-btn inline-flex items-center gap-2 rounded-full px-6 py-3 text-sm font-semibold cursor-pointer disabled:opacity-60"
              >
                <span>{guideLoading ? 'Analizando con guía del taller...' : 'Continuar a los detalles'}</span>
                <ArrowRight className="h-4 w-4" />
              </button>
            </div>
          </div>

          {/* Guía visual derecha (abierta sobre el fondo) */}
          <aside className="lg:col-span-5 space-y-6" data-voice-block="true">
            <div className="overflow-hidden rounded-2xl border border-[var(--hairline)] bg-[var(--bg-surface)]">
              <img
                src={EXAMPLE_PHOTO_URL}
                alt="Ejemplo de foto clara para cotización"
                className="aspect-[16/10] w-full object-cover"
              />
              <div className="space-y-3 p-5">
                <p className="text-[11px] font-semibold uppercase tracking-[0.16em] text-[var(--accent)]">
                  Ejemplo de referencia
                </p>
                <h3 className="font-display text-lg font-bold text-[var(--text-primary)]">
                  Una buena foto ayuda a cotizar exacto
                </h3>
                <p className="text-xs leading-relaxed text-[var(--text-secondary)]">
                  Poné una regla o una moneda a la par para dar escala real. Si la pieza tiene
                  encajes, pestañas o una parte quebrada, tomá una foto de cerca.
                </p>
              </div>
            </div>

            <div className="space-y-2 rounded-2xl border border-[var(--hairline)] bg-[var(--bg-surface)] p-5">
              <h3 className="font-display text-base font-bold text-[var(--text-primary)]">
                Sin precios inventados
              </h3>
              <p className="text-xs leading-relaxed text-[var(--text-secondary)]">
                Toda solicitud entra en revisión humana en nuestro taller en Desamparados. Nunca te
                cobramos nada hasta que revisés y aprobés la cotización final en colones.
              </p>
            </div>
          </aside>
        </div>
      )}

      {/* PASO 2 · DETALLES Y MEDIDAS (grilla 12 cols consistente con Paso 1) */}
      {step === 2 && (
        <div className="mt-6 grid grid-cols-1 items-start gap-7 lg:grid-cols-12">
          <div className="lg:col-span-7 space-y-5 rounded-2xl border border-[var(--hairline)] bg-[var(--bg-surface)] p-6">
            <div>
              <h2 className="font-display text-xl font-bold text-[var(--text-primary)]">
                Completá los detalles
              </h2>
              <p className="mt-1 text-xs text-[var(--text-secondary)]">
                Respondé la pregunta guía y agregá las medidas aproximadas que conozcás.
              </p>
            </div>

            <div className="space-y-3.5 rounded-2xl border border-[var(--hairline)] bg-[var(--bg-canvas)] p-4">
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div>
                  <p className="inline-flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wider text-[var(--accent)]">
                    <Sparkles className="h-3.5 w-3.5" />
                    <span>Guía de la pieza · Asistente técnico</span>
                  </p>
                  <p className="mt-1.5 text-sm font-medium text-[var(--text-primary)]">
                    {aiGuide?.question || guideQuestion}
                  </p>
                </div>
                {aiGuide?.suggestedPolymer && (
                  <span className="shrink-0 rounded-full border border-[var(--accent)]/35 bg-[var(--accent-soft)] px-3 py-1 text-[11px] font-semibold text-[var(--accent)]">
                    Sugerido: {aiGuide.suggestedPolymer}
                  </span>
                )}
              </div>

              {aiGuide?.polymerReason && (
                <p className="text-xs leading-relaxed text-[var(--text-secondary)]">
                  {aiGuide.polymerReason}
                  {aiGuide.checklistHint ? ` · ${aiGuide.checklistHint}` : ''}
                </p>
              )}

              <input
                type="text"
                value={guideAnswer}
                onChange={(e) => setGuideAnswer(e.target.value)}
                placeholder={
                  aiGuide?.placeholder || 'Opcional: escribí aquí tu respuesta para el taller'
                }
                className="w-full rounded-xl border border-[var(--hairline)] bg-[var(--bg-surface)] px-3.5 py-2.5 text-sm text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:outline-none focus:ring-1 focus:ring-[var(--accent)]"
              />
            </div>

            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <div>
                <div className="mb-2 flex items-center justify-between gap-2">
                  <label className="block text-xs font-semibold text-[var(--text-secondary)]">
                    Material preferido
                  </label>
                  {aiGuide?.suggestedPolymer && desiredPolymer === aiGuide.suggestedPolymer && (
                    <span className="text-[11px] font-semibold text-[var(--accent)]">
                      Elegido por guía
                    </span>
                  )}
                </div>
                <CustomSelect
                  value={desiredPolymer}
                  onChange={setDesiredPolymer}
                  ariaLabel="Material preferido"
                  options={[
                    { value: '', label: 'Dejar a criterio del taller' },
                    { value: 'PLA+', label: 'PLA+ · Interior y detalle' },
                    { value: 'PETG', label: 'PETG · Mecánico y golpes' },
                    { value: 'ASA', label: 'ASA · Exterior y sol UV' },
                    { value: 'ABS', label: 'ABS · Alta temperatura' },
                    { value: 'TPU', label: 'TPU · Flexible antichoque' },
                  ]}
                />
              </div>

              <div>
                <label
                  htmlFor="quote-qty"
                  className="mb-2 block text-xs font-semibold text-[var(--text-secondary)]"
                >
                  Cantidad de piezas
                </label>
                <input
                  id="quote-qty"
                  type="number"
                  min={1}
                  max={99}
                  inputMode="numeric"
                  value={quantity}
                  onChange={(e) => setQuantity(e.target.value.replace(/[^0-9]/g, '').slice(0, 2))}
                  onBlur={() => {
                    const n = Number(quantity);
                    if (!Number.isFinite(n) || n < 1) setQuantity('1');
                    else if (n > 99) setQuantity('99');
                  }}
                  className="w-full rounded-xl border border-[var(--hairline)] bg-[var(--bg-canvas)] px-3.5 py-2.5 text-sm text-[var(--text-primary)] focus:outline-none focus:ring-1 focus:ring-[var(--accent)]"
                />
              </div>
            </div>

            <div>
              <p className="mb-2 text-xs font-semibold text-[var(--text-secondary)]">
                Medidas aproximadas en centímetros (opcional · de 1 a 25 cm por lado)
              </p>
              <div className="grid grid-cols-3 gap-3">
                {[
                  { label: 'Ancho', value: widthCm, setter: setWidthCm },
                  { label: 'Alto', value: heightCm, setter: setHeightCm },
                  { label: 'Fondo', value: depthCm, setter: setDepthCm },
                ].map((dim) => (
                  <div key={dim.label} className="relative">
                    <input
                      type="text"
                      inputMode="decimal"
                      value={dim.value}
                      onChange={(e) => dim.setter(sanitizeDecimalCm(e.target.value))}
                      placeholder={dim.label}
                      className="w-full rounded-xl border border-[var(--hairline)] bg-[var(--bg-canvas)] py-2.5 pl-3.5 pr-9 text-sm text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:outline-none focus:ring-1 focus:ring-[var(--accent)]"
                    />
                    <span className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 text-xs text-[var(--text-muted)]">
                      cm
                    </span>
                  </div>
                ))}
              </div>
            </div>

            <div className="flex items-center justify-between gap-3 pt-2">
              <button
                type="button"
                onClick={() => setStep(1)}
                className="matte-btn inline-flex items-center gap-2 rounded-full bg-[var(--bg-canvas)] px-5 py-2.5 text-xs font-semibold cursor-pointer"
              >
                <ArrowLeft className="h-3.5 w-3.5" />
                <span>Volver</span>
              </button>
              <button
                type="button"
                onClick={handleContinueToReview}
                className="accent-btn inline-flex items-center gap-2 rounded-full px-6 py-3 text-sm font-semibold cursor-pointer"
              >
                <span>Revisar solicitud</span>
                <ArrowRight className="h-4 w-4" />
              </button>
            </div>
          </div>

          {/* Panel lateral derecho: Referencias que recibió la guía */}
          <aside className="lg:col-span-5 space-y-4">
            <div className="space-y-4 rounded-2xl border border-[var(--hairline)] bg-[var(--bg-surface)] p-5">
              <p className="text-[11px] font-semibold uppercase tracking-[0.16em] text-[var(--accent)]">
                Referencias recibidas
              </p>
              {photos.length > 0 && (
                <div className="grid grid-cols-2 gap-2.5">
                  {photos.map((p) => (
                    <img
                      key={p.url}
                      src={p.url}
                      alt={p.file.name}
                      className="aspect-[4/3] w-full rounded-xl border border-[var(--hairline)] object-cover"
                    />
                  ))}
                </div>
              )}
              {modelFiles.length > 0 && (
                <ul className="space-y-2">
                  {modelFiles.map((model) => (
                    <li
                      key={model.url}
                      className="flex min-w-0 items-start gap-2 rounded-xl border border-[var(--hairline)] bg-[var(--bg-canvas)] px-3 py-2.5 text-xs font-medium text-[var(--text-primary)]"
                    >
                      <Box className="mt-0.5 h-4 w-4 shrink-0 text-[var(--accent)]" />
                      <span className="break-all">{model.file.name}</span>
                    </li>
                  ))}
                </ul>
              )}
              <div className="rounded-xl border border-[var(--hairline)] bg-[var(--bg-canvas)] p-3.5">
                <p className="text-[11px] font-semibold text-[var(--text-muted)]">Tu descripción</p>
                <p className="mt-1 text-xs leading-relaxed text-[var(--text-primary)]">
                  {description}
                </p>
              </div>
            </div>
          </aside>
        </div>
      )}

      {/* PASO 3 · REVISIÓN Y ENVÍO (grilla 12 cols equilibrada) */}
      {step === 3 && (
        <div className="mt-6 grid grid-cols-1 items-start gap-7 lg:grid-cols-12">
          <div className="lg:col-span-7 space-y-5 rounded-2xl border border-[var(--hairline)] bg-[var(--bg-surface)] p-6">
            <div>
              <h2 className="font-display text-xl font-bold text-[var(--text-primary)]">
                Revisá tu solicitud
              </h2>
              <p className="mt-1 text-xs text-[var(--text-secondary)]">
                Esto es exactamente lo que verá nuestro equipo en el taller.
              </p>
            </div>

            {photos.length > 0 && (
              <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4">
                {photos.map((p) => (
                  <img
                    key={p.url}
                    src={p.url}
                    alt={p.file.name}
                    className="aspect-square w-full rounded-xl border border-[var(--hairline)] object-cover"
                  />
                ))}
              </div>
            )}

            <dl className="divide-y divide-[var(--hairline)] text-sm">
              <div className="py-3">
                <dt className="text-xs text-[var(--text-muted)]">Descripción</dt>
                <dd className="mt-1 text-[var(--text-primary)]">{description}</dd>
              </div>
              {guideAnswer.trim() && (
                <div className="py-3">
                  <dt className="text-xs text-[var(--text-muted)]">Respuesta a la guía</dt>
                  <dd className="mt-1 text-[var(--text-primary)]">{guideAnswer}</dd>
                </div>
              )}
              <div className="grid grid-cols-2 gap-4 py-3 sm:grid-cols-4">
                <div>
                  <dt className="text-xs text-[var(--text-muted)]">Fotos</dt>
                  <dd className="mt-1 font-semibold text-[var(--text-primary)]">
                    {photos.length} adjuntas
                  </dd>
                </div>
                <div>
                  <dt className="text-xs text-[var(--text-muted)]">Modelos 3D</dt>
                  <dd className="mt-1 space-y-1 font-semibold text-[var(--text-primary)]">
                    {modelFiles.length > 0
                      ? modelFiles.map((model) => (
                          <div key={model.url} className="break-all">{model.file.name}</div>
                        ))
                      : 'Sin modelos'}
                  </dd>
                </div>
                <div>
                  <dt className="text-xs text-[var(--text-muted)]">Material</dt>
                  <dd className="mt-1 font-semibold text-[var(--text-primary)]">
                    {desiredPolymer || 'A criterio del taller'}
                  </dd>
                </div>
                <div>
                  <dt className="text-xs text-[var(--text-muted)]">Cantidad</dt>
                  <dd className="mt-1 font-semibold text-[var(--text-primary)]">{quantity}</dd>
                </div>
              </div>
              {(widthCm || heightCm || depthCm) && (
                <div className="py-3">
                  <dt className="text-xs text-[var(--text-muted)]">Medidas estimadas</dt>
                  <dd className="mt-1 font-semibold text-[var(--text-primary)]">
                    {[
                      widthCm ? `Ancho ${widthCm} cm` : null,
                      heightCm ? `Alto ${heightCm} cm` : null,
                      depthCm ? `Fondo ${depthCm} cm` : null,
                    ]
                      .filter(Boolean)
                      .join(' · ')}
                  </dd>
                </div>
              )}
            </dl>

            <div className="flex items-center justify-start pt-1">
              <button
                type="button"
                onClick={() => setStep(2)}
                className="matte-btn inline-flex items-center gap-2 rounded-full bg-[var(--bg-canvas)] px-5 py-2.5 text-xs font-semibold cursor-pointer"
              >
                <ArrowLeft className="h-3.5 w-3.5" />
                <span>Editar detalles</span>
              </button>
            </div>
          </div>

          <aside className="lg:col-span-5 space-y-4">
            {photos.length > 0 && !modelFiles.length && (
              <div
                className={`rounded-2xl border-2 p-4 sm:p-5 space-y-3 transition ${
                  photo3dWarning
                    ? 'border-[var(--accent)] bg-[var(--accent-soft)]/40 ring-4 ring-[var(--accent)]/40'
                    : photo3dChoice === null
                    ? 'border-[var(--accent)] bg-[var(--accent-soft)]/20 shadow-lg shadow-[var(--accent)]/10'
                    : 'border-[var(--accent)]/55 bg-[var(--bg-surface)]'
                }`}
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <p className="text-xs font-extrabold uppercase tracking-wider text-[var(--accent)]">
                    Paso obligatorio · Vista previa 3D *
                  </p>
                  <span
                    className={`rounded-full px-2.5 py-0.5 text-[11px] font-bold ${
                      photo3dChoice === null
                        ? 'bg-[var(--accent)] text-white'
                        : 'border border-[var(--status-ok)]/40 bg-[var(--status-ok)]/15 text-[var(--status-ok)]'
                    }`}
                  >
                    {photo3dChoice === null ? 'Falta elegir' : 'Listo'}
                  </span>
                </div>
                <p className="text-xs leading-relaxed text-[var(--text-primary)]">
                  Para que el taller pueda generar un modelo 3D interactivo desde tu foto antes de imprimir, elegí una de estas dos opciones:
                </p>
                <label
                  className={`flex cursor-pointer items-start gap-3 rounded-xl border-2 p-3.5 text-xs leading-relaxed transition ${
                    photo3dChoice === 'yes'
                      ? 'border-[var(--accent)] bg-[var(--accent-soft)]/35 text-[var(--text-primary)] shadow-sm'
                      : 'border-[var(--hairline-strong)] bg-[var(--bg-canvas)] text-[var(--text-secondary)] hover:border-[var(--accent)]'
                  }`}
                >
                  <input
                    type="radio"
                    name="photo3dChoice"
                    checked={photo3dChoice === 'yes'}
                    onChange={() => {
                      setPhoto3dChoice('yes');
                      setPhoto3dWarning(false);
                      setFormError(null);
                    }}
                    className="mt-0.5 h-5 w-5 shrink-0 cursor-pointer accent-[var(--accent)]"
                  />
                  <span>
                    <strong className="block text-sm text-[var(--text-primary)]">
                      Sí, autorizo vista previa 3D (recomendado)
                    </strong>
                    <span className="mt-0.5 block">
                      Autorizo al taller a enviar estas fotos a Hugging Face y a los proveedores de recorte de fondo y generación de la vista 3D. Podés revocarlo en Mi perfil antes del envío. <PolicyLink />
                    </span>
                  </span>
                </label>
                <label
                  className={`flex cursor-pointer items-start gap-3 rounded-xl border-2 p-3.5 text-xs leading-relaxed transition ${
                    photo3dChoice === 'no'
                      ? 'border-[var(--accent)] bg-[var(--bg-elevated)] text-[var(--text-primary)]'
                      : 'border-[var(--hairline-strong)] bg-[var(--bg-canvas)] text-[var(--text-secondary)] hover:border-[var(--text-muted)]'
                  }`}
                >
                  <input
                    type="radio"
                    name="photo3dChoice"
                    checked={photo3dChoice === 'no'}
                    onChange={() => {
                      setPhoto3dChoice('no');
                      setPhoto3dWarning(false);
                      setFormError(null);
                    }}
                    className="mt-0.5 h-5 w-5 shrink-0 cursor-pointer accent-[var(--accent)]"
                  />
                  <span>
                    <strong className="block text-sm text-[var(--text-primary)]">
                      No, prefiero cotización sin vista previa 3D
                    </strong>
                    <span className="mt-0.5 block">
                      El taller revisará las fotos de forma manual sin enviarlas a proveedores externos de 3D.
                    </span>
                  </span>
                </label>
              </div>
            )}
            {photos.length > 0 && (
              <label
                className={`flex cursor-pointer items-start gap-3 rounded-2xl border-2 p-4 text-xs leading-relaxed transition ${
                  allowPhotoReview
                    ? 'border-[var(--accent)] bg-[var(--accent-soft)]/25 text-[var(--text-primary)]'
                    : 'border-[var(--hairline-strong)] bg-[var(--bg-surface)] text-[var(--text-secondary)] hover:border-[var(--accent)]/60'
                }`}
              >
                <input
                  type="checkbox"
                  checked={allowPhotoReview}
                  onChange={(e) => setPhotoReview(e.target.checked)}
                  className="mt-0.5 h-5 w-5 shrink-0 cursor-pointer accent-[var(--accent)]"
                />
                <span>
                  <strong className="block text-sm text-[var(--text-primary)]">
                    Revisión automática de fotos con Gemini (opcional)
                  </strong>
                  <span className="mt-0.5 block">
                    Autorizo que Google Gemini revise el contenido de estas fotos al enviar la solicitud. Si preferís, dejalo sin marcar y el taller las revisará manualmente. <PolicyLink />
                  </span>
                </span>
              </label>
            )}
            <div className="space-y-4 rounded-2xl border border-[var(--hairline)] bg-[var(--bg-surface)] p-6">
              <div>
                <p className="text-xs font-semibold uppercase tracking-wider text-[var(--accent)]">
                  Confirmación de envío
                </p>
                <h3 className="mt-1 font-display text-lg font-bold text-[var(--text-primary)]">
                  El precio lo prepara el taller
                </h3>
                <p className="mt-1.5 text-xs leading-relaxed text-[var(--text-secondary)]">
                  Tu solicitud queda registrada como <strong>Recibida</strong> (sin cobro ni monto
                  inventado). Cuando el equipo calcule material y tiempo real de máquina, podrás
                  aprobar o rechazar la cotización en <strong>Mis pedidos</strong>.
                </p>
              </div>

              {!user ? (
                <div className="space-y-3 rounded-2xl border border-[var(--accent)]/35 bg-[var(--accent-soft)] p-4">
                  <p className="text-sm font-semibold text-[var(--text-primary)]">
                    Iniciá sesión para enviar esta solicitud
                  </p>
                  <p className="text-xs text-[var(--text-secondary)]">
                    Guardamos tu descripción y medidas para que al volver solo confirmés tus archivos.
                  </p>
                  <Link
                    to="/acceso?next=/cotizar"
                    onClick={saveDraftForLogin}
                    className="accent-btn flex w-full items-center justify-center gap-2 rounded-full px-5 py-2.5 text-xs font-semibold"
                  >
                    <LogIn className="h-4 w-4" />
                    <span>Iniciar sesión</span>
                  </Link>
                </div>
              ) : (
                <button
                  type="button"
                  disabled={submitting}
                  onClick={() => void handleSubmitQuote()}
                  className="accent-btn flex w-full items-center justify-center gap-2 rounded-full px-6 py-3.5 text-sm font-semibold cursor-pointer disabled:opacity-50"
                >
                  <span>{submitting ? 'Enviando al taller...' : 'Enviar solicitud al taller'}</span>
                  <ArrowRight className="h-4 w-4" />
                </button>
              )}
            </div>
          </aside>
        </div>
      )}

      {/* PASO 4 · RECIBIDA (centrado perfectamente con mx-auto y pasos siguientes) */}
      {step === 4 && createdQuote && (
        <div className="mx-auto mt-8 max-w-2xl space-y-6 rounded-2xl border border-[var(--hairline)] bg-[var(--bg-surface)] p-8 text-center">
          <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-2xl border border-emerald-500/30 bg-emerald-500/10">
            <CheckCircle2 className="h-7 w-7 text-emerald-600 dark:text-emerald-400" />
          </div>
          <div>
            <h2 className="font-display text-2xl font-bold text-[var(--text-primary)]">
              Tu solicitud quedó recibida
            </h2>
            <p className="mt-1.5 text-sm text-[var(--text-secondary)]">
              El equipo de planta en Desamparados revisará tus referencias y preparará el presupuesto formal.
            </p>
          </div>

          <div className="mx-auto max-w-sm rounded-2xl border border-[var(--hairline)] bg-[var(--bg-canvas)] p-4">
            <p className="font-display text-2xl font-bold tracking-tight text-[var(--accent)]">
              {createdQuote.code}
            </p>
            <p className="mt-1 text-xs text-[var(--text-muted)]">
              Estado actual: Recibida · Pendiente de cotización humana
            </p>
          </div>

          <div className="grid grid-cols-1 gap-2.5 text-left sm:grid-cols-3">
            <div className="rounded-xl border border-emerald-500/30 bg-emerald-500/10 p-3">
              <p className="text-[11px] font-bold text-emerald-700 dark:text-emerald-400">
                1. Recibida
              </p>
              <p className="mt-0.5 text-[11px] text-[var(--text-secondary)]">
                Referencias guardadas en tu cuenta.
              </p>
            </div>
            <div className="rounded-xl border border-[var(--hairline)] bg-[var(--bg-canvas)] p-3">
              <p className="text-[11px] font-bold text-[var(--text-primary)]">
                2. Revisión humana
              </p>
              <p className="mt-0.5 text-[11px] text-[var(--text-muted)]">
                Calculamos material y horas reales.
              </p>
            </div>
            <div className="rounded-xl border border-[var(--hairline)] bg-[var(--bg-canvas)] p-3">
              <p className="text-[11px] font-bold text-[var(--text-primary)]">
                3. Aprobás y pagás
              </p>
              <p className="mt-0.5 text-[11px] text-[var(--text-muted)]">
                Decidís en Mis pedidos sin compromiso.
              </p>
            </div>
          </div>

          <div className="flex flex-wrap justify-center gap-3 pt-2">
            <button
              type="button"
              onClick={resetAll}
              className="matte-btn rounded-full bg-[var(--bg-canvas)] px-5 py-2.5 text-xs font-semibold cursor-pointer"
            >
              Nueva solicitud
            </button>
            <Link
              to="/mis-pedidos"
              className="accent-btn rounded-full px-6 py-2.5 text-xs font-semibold"
            >
              Ver mis solicitudes
            </Link>
          </div>
        </div>
      )}
    </main>
  );
}
