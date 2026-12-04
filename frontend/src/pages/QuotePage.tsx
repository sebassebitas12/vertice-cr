import { useEffect, useMemo, useRef, useState, type ChangeEvent } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import {
  ArrowLeft,
  ArrowRight,
  Box,
  Camera,
  CheckCircle2,
  LogIn,
  Trash2,
  Upload,
} from 'lucide-react';
import { createQuoteRequest } from '../api/catalogApi';
import { ApiError } from '../api/client';
import CustomSelect from '../components/ui/CustomSelect';
import { useAuth } from '../context/AuthContext';
import { usePreferences } from '../context/PreferencesContext';
import type { QuoteRequestSummary } from '../types/catalog';

type StepNum = 1 | 2 | 3 | 4;

interface PhotoPreview {
  file: File;
  url: string;
}

const MAX_PHOTOS = 4;
const MAX_PHOTO_BYTES = 5 * 1024 * 1024;
const MAX_MODEL_BYTES = 25 * 1024 * 1024;

function sanitizeDecimalCm(raw: string): string {
  const cleaned = raw.replace(/[^0-9.]/g, '');
  const parts = cleaned.split('.');
  if (parts.length > 2) return `${parts[0]}.${parts.slice(1).join('')}`;
  return cleaned;
}

export default function QuotePage() {
  const [searchParams] = useSearchParams();
  const baseSlug = searchParams.get('base');
  const queryNeed = searchParams.get('q');
  const queryPolymer = searchParams.get('polimero');
  const { user } = useAuth();
  const { locale } = usePreferences();
  const isEs = locale === 'es';

  const photoInputRef = useRef<HTMLInputElement>(null);
  const modelInputRef = useRef<HTMLInputElement>(null);
  const photosRef = useRef<PhotoPreview[]>([]);

  const [step, setStep] = useState<StepNum>(1);
  const [photos, setPhotos] = useState<PhotoPreview[]>([]);
  const [modelFile, setModelFile] = useState<File | null>(null);
  const [description, setDescription] = useState(() => {
    if (baseSlug) {
      return `Quisiera una versión a medida basada en ${baseSlug.replace(/-/g, ' ')}. `;
    }
    if (queryNeed) {
      return `Necesito fabricar a medida: ${queryNeed}. `;
    }
    return '';
  });
  const [guideAnswer, setGuideAnswer] = useState('');
  const [desiredPolymer, setDesiredPolymer] = useState(() =>
    queryPolymer && ['PLA+', 'PETG', 'ASA', 'ABS', 'TPU'].includes(queryPolymer)
      ? queryPolymer
      : ''
  );
  const [widthCm, setWidthCm] = useState('');
  const [heightCm, setHeightCm] = useState('');
  const [depthCm, setDepthCm] = useState('');
  const [quantity, setQuantity] = useState('1');

  const [formError, setFormError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [createdQuote, setCreatedQuote] = useState<QuoteRequestSummary | null>(null);

  useEffect(() => {
    photosRef.current = photos;
  }, [photos]);

  useEffect(() => {
    return () => {
      photosRef.current.forEach((p) => URL.revokeObjectURL(p.url));
    };
  }, []);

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

  const handlePhotoSelect = (e: ChangeEvent<HTMLInputElement>) => {
    setFormError(null);
    const files = Array.from(e.target.files ?? []);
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
      setPhotos((prev) => [...prev, ...accepted]);
    }
    e.target.value = '';
  };

  const handleRemovePhoto = (index: number) => {
    setPhotos((prev) => {
      const target = prev[index];
      if (target) URL.revokeObjectURL(target.url);
      return prev.filter((_, idx) => idx !== index);
    });
  };

  const handleModelSelect = (e: ChangeEvent<HTMLInputElement>) => {
    setFormError(null);
    const file = e.target.files?.[0];
    if (!file) return;
    if (!/\.(stl|3mf)$/i.test(file.name)) {
      setFormError('El archivo 3D debe ser formato STL o 3MF.');
      e.target.value = '';
      return;
    }
    if (file.size > MAX_MODEL_BYTES) {
      setFormError('El archivo 3D no puede superar 25 MB.');
      e.target.value = '';
      return;
    }
    setModelFile(file);
    e.target.value = '';
  };

  const handleContinueToDetails = () => {
    setFormError(null);
    if (description.trim().length < 10) {
      setFormError('Contanos un poco más qué necesitás (mínimo 10 caracteres).');
      return;
    }
    if (photos.length === 0 && !modelFile) {
      setFormError('Subí al menos una foto de referencia o un archivo STL/3MF.');
      return;
    }
    setStep(2);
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
  };

  const handleSubmitQuote = async () => {
    if (!user) return;
    setSubmitting(true);
    setFormError(null);

    try {
      const fullDesc = guideAnswer.trim()
        ? `${description.trim()}\n\nDetalle adicional: ${guideAnswer.trim()}`
        : description.trim();

      const fd = new FormData();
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
      if (modelFile) {
        fd.append('model3d', modelFile);
      }

      const res = await createQuoteRequest(fd);
      setCreatedQuote(res.quoteRequest);
      setStep(4);
    } catch (err) {
      setFormError(
        err instanceof ApiError
          ? err.message
          : 'No pudimos enviar tu solicitud al taller. Intentá de nuevo.'
      );
    } finally {
      setSubmitting(false);
    }
  };

  const resetAll = () => {
    photos.forEach((p) => URL.revokeObjectURL(p.url));
    setPhotos([]);
    setModelFile(null);
    setDescription('');
    setGuideAnswer('');
    setDesiredPolymer('');
    setWidthCm('');
    setHeightCm('');
    setDepthCm('');
    setQuantity('1');
    setFormError(null);
    setCreatedQuote(null);
    setStep(1);
  };

  const stepsMeta = [
    { num: 1 as const, label: isEs ? '01 Referencias' : '01 References' },
    { num: 2 as const, label: isEs ? '02 Detalles' : '02 Details' },
    { num: 3 as const, label: isEs ? '03 Revisión' : '03 Review' },
    { num: 4 as const, label: isEs ? '04 Recibida' : '04 Received' },
  ];

  return (
    <main className="mx-auto max-w-6xl px-4 py-10 sm:px-6">
      {/* Encabezado abierto sobre el fondo */}
      <div data-voice-block="true" className="max-w-3xl">
        <p className="text-xs font-semibold uppercase tracking-[0.18em] text-[var(--accent)]">
          — {isEs ? 'Servicio de impresión a medida' : 'Custom 3D printing service'}
        </p>
        <h1 className="mt-2 font-display text-3xl font-bold text-[var(--text-primary)] sm:text-4xl">
          {isEs ? 'Cotizá tu pieza ' : 'Quote your part '}
          <span className="text-[var(--accent)]">
            {isEs ? 'con una foto o archivo 3D' : 'with a photo or 3D file'}
          </span>
        </h1>
        <p className="mt-2 text-sm text-[var(--text-secondary)]">
          {isEs
            ? 'Mostranos qué necesitás en tus palabras. Una persona del taller revisa el caso y te prepara el precio real en colones.'
            : 'Tell us what you need in plain words. Our workshop reviews your request and prepares an accurate quote.'}
        </p>
      </div>

      {/* Indicador limpio de los 4 pasos */}
      <div className="mt-8 grid grid-cols-2 gap-2 border-b border-[var(--hairline)] pb-4 sm:grid-cols-4">
        {stepsMeta.map((s) => {
          const active = step === s.num;
          const completed = step > s.num;
          return (
            <div
              key={s.num}
              className={`rounded-xl px-3 py-2 text-xs font-semibold transition ${
                active
                  ? 'bg-[var(--accent-soft)] text-[var(--accent)]'
                  : completed
                  ? 'bg-[var(--bg-surface)] text-[var(--text-primary)]'
                  : 'text-[var(--text-muted)]'
              }`}
            >
              {s.label}
            </div>
          );
        })}
      </div>

      {formError && (
        <div
          role="alert"
          className="mt-6 rounded-2xl bg-[var(--bg-surface)] p-4 text-sm font-medium text-red-400"
        >
          {formError}
        </div>
      )}

      {/* PASO 1 · REFERENCIAS */}
      {step === 1 && (
        <div className="mt-8 grid grid-cols-1 gap-8 lg:grid-cols-12">
          <div className="lg:col-span-7 rounded-2xl bg-[var(--bg-surface)] p-6 space-y-6">
            <div>
              <h2 className="font-display text-lg font-bold text-[var(--text-primary)]">
                Adjuntá una referencia
              </h2>
              <p className="mt-1 text-xs text-[var(--text-secondary)]">
                Mostranos lo que querés fabricar, reparar o adaptar.
              </p>
            </div>

            {/* Subida de fotos */}
            <div className="rounded-2xl bg-[var(--bg-canvas)] p-6 text-center">
              <Camera className="mx-auto h-6 w-6 text-[var(--accent)]" />
              <p className="mt-2 text-sm font-semibold text-[var(--text-primary)]">
                Subí entre 1 y 4 fotos claras
              </p>
              <p className="mt-1 text-xs text-[var(--text-muted)]">
                JPG, PNG o WEBP · Hasta 5 MB por foto
              </p>
              <input
                ref={photoInputRef}
                type="file"
                accept="image/jpeg,image/png,image/webp"
                multiple
                onChange={handlePhotoSelect}
                className="hidden"
              />
              <button
                type="button"
                onClick={() => photoInputRef.current?.click()}
                className="matte-btn mt-4 inline-flex items-center gap-2 rounded-full bg-[var(--bg-surface)] px-5 py-2 text-xs font-semibold cursor-pointer"
              >
                <Upload className="h-3.5 w-3.5 text-[var(--accent)]" />
                <span>Elegir fotos ({photos.length}/4)</span>
              </button>

              {photos.length > 0 && (
                <div className="mt-5 grid grid-cols-2 gap-3 sm:grid-cols-4">
                  {photos.map((p, idx) => (
                    <div
                      key={p.url}
                      className="relative overflow-hidden rounded-xl bg-[var(--bg-surface)]"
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
                        className="absolute right-1.5 top-1.5 rounded-full bg-black/80 p-1.5 text-white hover:bg-red-500 cursor-pointer"
                      >
                        <Trash2 className="h-3 w-3" />
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </div>

            {/* Modelo 3D opcional */}
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl bg-[var(--bg-canvas)] p-4">
              <div className="flex items-center gap-3">
                <Box className="h-5 w-5 text-[var(--accent)] shrink-0" />
                <div>
                  <p className="text-xs font-semibold text-[var(--text-primary)]">
                    ¿Ya tenés un modelo 3D?
                  </p>
                  <p className="text-[11px] text-[var(--text-muted)]">
                    {modelFile
                      ? `${modelFile.name} (${(modelFile.size / (1024 * 1024)).toFixed(2)} MB)`
                      : 'Opcional · STL o 3MF · Hasta 25 MB'}
                  </p>
                </div>
              </div>
              <input
                ref={modelInputRef}
                type="file"
                accept=".stl,.3mf"
                onChange={handleModelSelect}
                className="hidden"
              />
              <div className="flex items-center gap-2">
                {modelFile && (
                  <button
                    type="button"
                    onClick={() => setModelFile(null)}
                    className="rounded-full bg-[var(--bg-surface)] px-3 py-1.5 text-xs text-red-400 cursor-pointer"
                  >
                    Quitar
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => modelInputRef.current?.click()}
                  className="matte-btn rounded-full bg-[var(--bg-surface)] px-4 py-2 text-xs font-semibold cursor-pointer"
                >
                  {modelFile ? 'Cambiar modelo' : 'Adjuntar modelo'}
                </button>
              </div>
            </div>

            {/* Descripción en lenguaje normal */}
            <div>
              <label
                htmlFor="quote-desc"
                className="mb-2 block text-xs font-semibold text-[var(--text-primary)]"
              >
                ¿Qué necesitás que hagamos?
              </label>
              <textarea
                id="quote-desc"
                rows={4}
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                placeholder="Ejemplo: se quebró la tapa de este estuche y necesito una igual que encaje a presión sin pegarse."
                className="w-full rounded-xl bg-[var(--bg-canvas)] p-3.5 text-sm text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:outline-none focus:ring-1 focus:ring-[var(--accent)]"
              />
            </div>

            <div className="flex justify-end">
              <button
                type="button"
                onClick={handleContinueToDetails}
                className="accent-btn inline-flex items-center gap-2 rounded-full px-6 py-3 text-sm font-semibold cursor-pointer"
              >
                <span>Continuar a los detalles</span>
                <ArrowRight className="h-4 w-4" />
              </button>
            </div>
          </div>

          {/* Guía visual derecha (abierta sobre el fondo) */}
          <aside className="lg:col-span-5 space-y-6" data-voice-block="true">
            <div className="overflow-hidden rounded-2xl bg-[var(--bg-surface)]">
              <img
                src="https://qbmeattcovfdrosroszz.supabase.co/storage/v1/object/public/catalog-media/products/estuche-beyblade-x-3-slots/02-vista.jpg"
                alt="Ejemplo de foto clara para cotización"
                className="aspect-[16/10] w-full object-cover"
              />
              <div className="p-5 space-y-3">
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

            <div className="space-y-2 px-1">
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

      {/* PASO 2 · DETALLES Y MEDIDAS */}
      {step === 2 && (
        <div className="mt-8 max-w-3xl rounded-2xl bg-[var(--bg-surface)] p-6 space-y-6">
          <div>
            <h2 className="font-display text-xl font-bold text-[var(--text-primary)]">
              Completá los detalles
            </h2>
            <p className="mt-1 text-xs text-[var(--text-secondary)]">
              Agregá las medidas aproximadas que conozcás. El taller confirma el resto.
            </p>
          </div>

          <div className="rounded-2xl bg-[var(--bg-canvas)] p-4">
            <p className="text-[11px] font-semibold uppercase tracking-wider text-[var(--accent)]">
              Guía de la pieza
            </p>
            <p className="mt-1 text-sm font-medium text-[var(--text-primary)]">{guideQuestion}</p>
            <input
              type="text"
              value={guideAnswer}
              onChange={(e) => setGuideAnswer(e.target.value)}
              placeholder="Opcional: escribí aquí tu respuesta para el taller"
              className="mt-3 w-full rounded-xl bg-[var(--bg-surface)] px-3.5 py-2.5 text-sm text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:outline-none focus:ring-1 focus:ring-[var(--accent)]"
            />
          </div>

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div>
              <label className="mb-2 block text-xs font-semibold text-[var(--text-secondary)]">
                Material preferido (opcional)
              </label>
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
                onChange={(e) => setQuantity(e.target.value.replace(/[^0-9]/g, ''))}
                className="w-full rounded-xl bg-[#161820] px-3.5 py-2.5 text-sm text-[var(--text-primary)] focus:outline-none focus:ring-1 focus:ring-[var(--accent)]"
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
                    className="w-full rounded-xl bg-[var(--bg-canvas)] py-2.5 pl-3.5 pr-9 text-sm text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:outline-none focus:ring-1 focus:ring-[var(--accent)]"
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
      )}

      {/* PASO 3 · REVISIÓN Y ENVÍO */}
      {step === 3 && (
        <div className="mt-8 max-w-3xl rounded-2xl bg-[var(--bg-surface)] p-6 space-y-6">
          <div>
            <h2 className="font-display text-xl font-bold text-[var(--text-primary)]">
              Revisá tu solicitud
            </h2>
            <p className="mt-1 text-xs text-[var(--text-secondary)]">
              Esto es exactamente lo que verá nuestro equipo en el taller.
            </p>
          </div>

          <dl className="divide-y divide-[var(--hairline)] text-sm">
            <div className="py-3">
              <dt className="text-xs text-[var(--text-muted)]">Descripción</dt>
              <dd className="mt-1 text-[var(--text-primary)]">{description}</dd>
            </div>
            {guideAnswer.trim() && (
              <div className="py-3">
                <dt className="text-xs text-[var(--text-muted)]">Detalle adicional</dt>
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
                <dt className="text-xs text-[var(--text-muted)]">Archivo 3D</dt>
                <dd className="mt-1 font-semibold text-[var(--text-primary)]">
                  {modelFile ? modelFile.name : 'Sin modelo'}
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

          <div className="rounded-2xl bg-[var(--bg-canvas)] p-4">
            <p className="text-xs font-semibold text-[var(--accent)]">
              El precio lo prepara el taller
            </p>
            <p className="mt-1 text-xs leading-relaxed text-[var(--text-secondary)]">
              Tu solicitud queda registrada como Recibida (sin monto inventado). Apenas el taller
              calcule material y tiempo real de máquina, podrás aprobar o rechazar la cotización.
            </p>
          </div>

          {!user ? (
            <div className="rounded-2xl bg-[var(--accent-soft)] p-5 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
              <div>
                <p className="text-sm font-semibold text-[var(--text-primary)]">
                  Iniciá sesión para enviar esta solicitud al taller
                </p>
                <p className="text-xs text-[var(--text-secondary)]">
                  Así recibís el código de seguimiento y la cotización formal directo en tu cuenta.
                </p>
              </div>
              <Link
                to="/acceso"
                className="accent-btn inline-flex shrink-0 items-center gap-2 rounded-full px-5 py-2.5 text-xs font-semibold"
              >
                <LogIn className="h-4 w-4" />
                <span>Iniciar sesión</span>
              </Link>
            </div>
          ) : (
            <div className="flex items-center justify-between gap-3 pt-2">
              <button
                type="button"
                onClick={() => setStep(2)}
                className="matte-btn inline-flex items-center gap-2 rounded-full bg-[var(--bg-canvas)] px-5 py-2.5 text-xs font-semibold cursor-pointer"
              >
                <ArrowLeft className="h-3.5 w-3.5" />
                <span>Editar detalles</span>
              </button>
              <button
                type="button"
                disabled={submitting}
                onClick={() => void handleSubmitQuote()}
                className="accent-btn inline-flex items-center gap-2 rounded-full px-6 py-3 text-sm font-semibold cursor-pointer disabled:opacity-50"
              >
                <span>{submitting ? 'Enviando al taller...' : 'Enviar al taller'}</span>
                <ArrowRight className="h-4 w-4" />
              </button>
            </div>
          )}
        </div>
      )}

      {/* PASO 4 · RECIBIDA */}
      {step === 4 && createdQuote && (
        <div className="mt-8 max-w-2xl rounded-2xl bg-[var(--bg-surface)] p-8 text-center space-y-4">
          <CheckCircle2 className="mx-auto h-10 w-10 text-emerald-400" />
          <h2 className="font-display text-2xl font-bold text-[var(--text-primary)]">
            Tu solicitud quedó recibida
          </h2>
          <p className="text-sm text-[var(--text-secondary)]">
            El equipo de planta revisará tus referencias y preparará el presupuesto formal.
          </p>
          <div className="mx-auto max-w-sm rounded-2xl bg-[var(--bg-canvas)] p-4">
            <p className="font-display text-xl font-bold text-[var(--accent)]">
              {createdQuote.code}
            </p>
            <p className="mt-1 text-xs text-[var(--text-muted)]">
              Estado actual: Recibida · Pendiente de cotización humana
            </p>
          </div>
          <div className="flex flex-wrap justify-center gap-3 pt-3">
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
