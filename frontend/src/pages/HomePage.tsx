import { lazy, Suspense, useEffect, useMemo, useState, type MouseEvent } from 'react';
import { Link } from 'react-router-dom';
import { ArrowRight, ChevronLeft, ChevronRight, Plus, RotateCcw } from 'lucide-react';
import {
  fetchExchangeRate,
  fetchProducts,
  fetchSupplies,
} from '../api/catalogApi';
import {
  getCachedExchangeRate,
  getCachedProducts,
  getCachedSupplies,
} from '../api/catalogCache';
import { useCart } from '../context/CartContext';
import { usePreferences } from '../context/PreferencesContext';
import type { ExchangeRate, Product3D, Supply } from '../types/catalog';
import { formatCrc, formatSupplyTypeLabel, formatUsdFromCrc } from '../utils/format';

const Ps3HeroWave = lazy(() => import('../components/three/Ps3HeroWave'));

interface SpotlightSlide {
  badge: string;
  title: string;
  meta: string;
  priceCrc: number;
  statusLabel: string;
  imageUrl: string;
  href: string;
}

const POLYMER_CARDS = [
  { key: 'ASA', subtitleEs: 'Exterior y sol UV', subtitleEn: 'Outdoor & UV resistant' },
  { key: 'PETG', subtitleEs: 'Esfuerzo mecánico', subtitleEn: 'Mechanical strength' },
  { key: 'PLA+', subtitleEs: 'Detalle y rigidez', subtitleEn: 'Sharp detail & rigid' },
  { key: 'ABS', subtitleEs: 'Alta temperatura', subtitleEn: 'High temperature' },
  { key: 'TPU', subtitleEs: 'Elástico e impacto', subtitleEn: 'Flexible & impact' },
] as const;

export default function HomePage() {
  const { locale, reducedMotion, resolvedTheme } = usePreferences();
  const { addItem } = useCart();
  const isEs = locale === 'es';

  const [products, setProducts] = useState<Product3D[]>(() => getCachedProducts() ?? []);
  const [supplies, setSupplies] = useState<Supply[]>(() => getCachedSupplies() ?? []);
  const [exchangeRate, setExchangeRate] = useState<ExchangeRate | null>(() =>
    getCachedExchangeRate()
  );
  const [loading, setLoading] = useState(
    () => !(getCachedProducts() && getCachedSupplies())
  );
  const [loadError, setLoadError] = useState<string | null>(null);

  const [activeSlideIdx, setActiveSlideIdx] = useState(0);
  const [hoverPause, setHoverPause] = useState(false);
  const [tilt, setTilt] = useState({ rx: 0, ry: 0 });
  const [selectedPolymer, setSelectedPolymer] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    async function load() {
      const hasWarmCache = Boolean(getCachedProducts() && getCachedSupplies());
      if (!hasWarmCache) setLoading(true);
      setLoadError(null);
      try {
        const [prodRes, supRes, rateRes] = await Promise.all([
          fetchProducts({ limit: 100 }),
          fetchSupplies({ limit: 100 }),
          fetchExchangeRate(),
        ]);
        if (cancelled) return;
        setProducts(prodRes.items);
        setSupplies(supRes.items);
        setExchangeRate(rateRes);
      } catch (err) {
        if (!cancelled) {
          setLoadError(err instanceof Error ? err.message : 'No pudimos cargar el catálogo');
        }
      } finally {
        if (!cancelled) setLoading(false);
      }
    }
    void load();
    return () => {
      cancelled = true;
    };
  }, []);

  const spotlightSlides = useMemo<SpotlightSlide[]>(() => {
    const heroProducts = [
      'estuche-beyblade-x-3-slots',
      'carcasa-raspberry-pi-5-ventilador',
      'base-exhibicion-control-ps5-dualsense',
      'elevador-laptop-ventilado-15',
    ];
    const list: SpotlightSlide[] = [];

    const firstProd = products.find((p) => p.slug === heroProducts[0]) ?? products[0];
    if (firstProd) {
      list.push({
        badge: `${firstProd.defaultPolymer} · ${isEs ? 'Pieza 3D' : '3D Part'}`,
        title: firstProd.name,
        meta: `${firstProd.estHours.toFixed(1)} h · ${isEs ? 'Tolerancia probada' : 'Tested tolerance'}`,
        priceCrc: firstProd.basePriceCrc,
        statusLabel: isEs ? 'Bajo pedido' : 'Made to order',
        imageUrl: firstProd.imageUrl ?? '',
        href: `/producto/${firstProd.slug}`,
      });
    }

    const filamentStar =
      supplies.find((s) => s.sku === 'FIL-PETG-BLK-1KG') ??
      supplies.find((s) => s.supplyType === 'FILAMENTO') ??
      supplies[0];
    if (filamentStar) {
      list.push({
        badge: `${filamentStar.polymer ?? 'PETG'} · 1.75 mm`,
        title: filamentStar.name,
        meta: `${filamentStar.stockQty} ${isEs ? 'carretes disponibles en planta' : 'spools in stock'}`,
        priceCrc: filamentStar.priceCrc,
        statusLabel: isEs ? 'Stock real' : 'In stock',
        imageUrl: filamentStar.imageUrl ?? '',
        href: `/insumo/${filamentStar.sku}`,
      });
    }

    for (const slug of heroProducts.slice(1)) {
      const p = products.find((item) => item.slug === slug);
      if (p) {
        list.push({
          badge: `${p.defaultPolymer} · ${p.category}`,
          title: p.name,
          meta: `${p.estHours.toFixed(1)} h · ${isEs ? 'Acabado de planta' : 'Workshop finish'}`,
          priceCrc: p.basePriceCrc,
          statusLabel: isEs ? 'Bajo pedido' : 'Made to order',
          imageUrl: p.imageUrl ?? '',
          href: `/producto/${p.slug}`,
        });
      }
    }

    return list.slice(0, 5);
  }, [products, supplies, isEs]);

  useEffect(() => {
    if (reducedMotion || hoverPause || spotlightSlides.length < 2) return;
    const timer = window.setInterval(() => {
      setActiveSlideIdx((prev) => (prev + 1) % spotlightSlides.length);
    }, 3000);
    return () => window.clearInterval(timer);
  }, [reducedMotion, hoverPause, spotlightSlides.length]);

  const featuredThreeProducts = useMemo(() => {
    const preferredSlugs = [
      'soporte-audifonos-ergonomico',
      'organizador-cables-escritorio',
      'maceta-geometrica-lowpoly',
    ];
    const picked: Product3D[] = [];
    for (const slug of preferredSlugs) {
      const match = products.find((p) => p.slug === slug);
      if (match) picked.push(match);
    }
    for (const p of products) {
      if (picked.length >= 3) break;
      if (
        p.isFeatured &&
        p.slug !== 'estuche-beyblade-x-3-slots' &&
        !picked.some((x) => x.id === p.id)
      ) {
        picked.push(p);
      }
    }
    return picked.slice(0, 3);
  }, [products]);

  const polymerCounts = useMemo(() => {
    const map: Record<string, number> = { ASA: 0, PETG: 0, 'PLA+': 0, ABS: 0, TPU: 0 };
    for (const s of supplies) {
      if (s.polymer && s.polymer in map) {
        map[s.polymer] += 1;
      }
    }
    return map;
  }, [supplies]);

  const visibleSupplies = useMemo(() => {
    if (selectedPolymer) {
      return supplies.filter((s) => s.polymer === selectedPolymer).slice(0, 4);
    }
    const defaultSkus = [
      'FIL-PETG-BLK-1KG',
      'FIL-PLA-GRY-1KG',
      'FIL-PLA-BLK-1KG',
      'FIL-PLA-BLU-1KG',
    ];
    const picked: Supply[] = [];
    for (const sku of defaultSkus) {
      const match = supplies.find((s) => s.sku === sku);
      if (match) picked.push(match);
    }
    for (const s of supplies) {
      if (picked.length >= 4) break;
      if (s.supplyType === 'FILAMENTO' && !picked.some((x) => x.id === s.id)) {
        picked.push(s);
      }
    }
    return picked.slice(0, 4);
  }, [supplies, selectedPolymer]);

  const sellRate = exchangeRate?.sellRate ?? 512;
  const totalCatalogCount = products.length + supplies.length;

  const handleCardMove = (e: MouseEvent<HTMLDivElement>) => {
    if (reducedMotion) return;
    const rect = e.currentTarget.getBoundingClientRect();
    const x = (e.clientX - rect.left) / rect.width - 0.5;
    const y = (e.clientY - rect.top) / rect.height - 0.5;
    setTilt({ rx: -y * 5, ry: x * 6 });
  };

  const resetTilt = () => {
    setTilt({ rx: 0, ry: 0 });
    setHoverPause(false);
  };

  return (
    <main className="pb-12">
      {/* BLOQUE 1 · HERO CON ONDA 3D PS3 DIFUMINADA + CARRUSEL DE 5 PRODUCTOS */}
      <section className="relative overflow-hidden pt-12 pb-20 sm:pt-16 sm:pb-24 lg:pt-20 lg:pb-28">
        <Suspense fallback={null}>
          <Ps3HeroWave
            reducedMotion={reducedMotion}
            lightMode={resolvedTheme === 'light'}
          />
        </Suspense>
        {/* Degradado inferior suave para eliminar cualquier línea recta de corte */}
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-x-0 bottom-0 z-[1] h-40 bg-gradient-to-t from-[var(--bg-canvas)] via-[var(--bg-canvas)]/75 to-transparent"
        />

        <div className="relative z-10 mx-auto grid max-w-6xl grid-cols-1 items-center gap-10 px-4 sm:px-6 lg:grid-cols-12">
          <div className="lg:col-span-6 space-y-6" data-voice-block="true">
            <p className="text-xs font-semibold uppercase tracking-[0.18em] text-[var(--accent)]">
              —{' '}
              {isEs
                ? 'Taller de impresión 3D y tienda de filamentos en Costa Rica'
                : 'On-demand 3D printing workshop & filament store in Costa Rica'}
            </p>

            <h1 className="font-display text-4xl font-bold leading-[1.06] tracking-tight text-[var(--text-primary)] sm:text-5xl lg:text-[3.35rem]">
              {isEs ? 'Piezas diseñadas para ' : 'Parts engineered to '}
              <span className="text-[var(--accent)]">
                {isEs ? 'cumplir una función real.' : 'serve a real purpose.'}
              </span>
            </h1>

            <p className="max-w-xl text-base leading-relaxed text-[var(--text-secondary)]">
              {isEs
                ? 'Elegí modelos probados en planta, subí fotos de un repuesto quebrado con una regla a la par para recibir guía clara sin tecnicismos, o comprá filamentos e insumos con inventario real.'
                : 'Choose workshop-tested 3D models, upload photos of a broken part next to a ruler for clear non-technical guidance, or order filaments and supplies with verified local stock.'}
            </p>

            <div className="flex flex-wrap items-center gap-3 pt-1">
              <Link
                to="/cotizar"
                className="accent-btn inline-flex items-center gap-2 rounded-full px-6 py-3 text-sm font-semibold"
              >
                <span>{isEs ? 'Cotizar una pieza' : 'Request a custom quote'}</span>
                <ArrowRight className="h-4 w-4" />
              </Link>
              <Link
                to="/tienda"
                className="matte-btn inline-flex items-center gap-2 rounded-full px-6 py-3 text-sm font-semibold"
              >
                <span>{isEs ? 'Explorar tienda completa' : 'Explore full catalog'}</span>
              </Link>
            </div>
          </div>

          {/* Derecha: Carrusel automático fluido de 5 productos (3s por imagen) */}
          <div className="lg:col-span-6">
            {spotlightSlides.length > 0 ? (
              <div
                onMouseEnter={() => setHoverPause(true)}
                onMouseMove={handleCardMove}
                onMouseLeave={resetTilt}
                style={{
                  transform: reducedMotion
                    ? undefined
                    : `perspective(1000px) rotateX(${tilt.rx}deg) rotateY(${tilt.ry}deg)`,
                  transition: 'transform 220ms ease-out',
                }}
                className="relative overflow-hidden rounded-2xl bg-[var(--bg-surface)] shadow-[var(--shadow-soft)]"
              >
                <div className="overflow-hidden aspect-[16/11] w-full">
                  <div
                    className="flex h-full w-full transition-transform duration-500 ease-out"
                    style={{ transform: `translateX(-${activeSlideIdx * 100}%)` }}
                  >
                    {spotlightSlides.map((slide) => (
                      <Link
                        key={slide.href}
                        to={slide.href}
                        className="group relative block h-full w-full shrink-0"
                      >
                        <img
                          src={slide.imageUrl}
                          alt={slide.title}
                          className="h-full w-full object-cover transition duration-500 group-hover:scale-[1.02]"
                        />
                        <div className="absolute inset-0 bg-gradient-to-t from-black/92 via-black/40 to-black/15" />

                        <span className="absolute left-4 top-4 rounded-full bg-black/75 px-3 py-1 text-[11px] font-semibold text-white backdrop-blur-sm">
                          {slide.badge}
                        </span>

                        <span className="absolute right-4 top-4 inline-flex items-center gap-1 rounded-full bg-black/75 px-3.5 py-1.5 text-xs font-semibold text-white backdrop-blur-sm group-hover:bg-[var(--accent)] transition">
                          <span>{isEs ? 'Ver ficha' : 'View item'}</span>
                          <ArrowRight className="h-3.5 w-3.5" />
                        </span>

                        <div className="absolute inset-x-0 bottom-4 px-5">
                          <div className="flex flex-col gap-2 sm:flex-row sm:items-end sm:justify-between">
                            <div>
                              <h2 className="font-display text-lg sm:text-xl font-bold leading-snug text-white group-hover:underline">
                                {slide.title}
                              </h2>
                              <p className="mt-0.5 text-xs text-zinc-300">{slide.meta}</p>
                            </div>
                            <div className="shrink-0 sm:text-right">
                              <p className="font-display text-2xl font-bold leading-none text-[#ff6a1f]">
                                {formatCrc(slide.priceCrc)}
                              </p>
                              <p className="mt-1 text-[11px] text-zinc-300">
                                {slide.statusLabel}
                              </p>
                            </div>
                          </div>
                        </div>
                      </Link>
                    ))}
                  </div>
                </div>

                {/* Flechas laterales para recorrer el carrusel */}
                {spotlightSlides.length > 1 && (
                  <>
                    <button
                      type="button"
                      aria-label={isEs ? 'Producto anterior' : 'Previous product'}
                      onClick={(e) => {
                        e.preventDefault();
                        e.stopPropagation();
                        setActiveSlideIdx((prev) =>
                          prev === 0 ? spotlightSlides.length - 1 : prev - 1
                        );
                      }}
                      className="absolute left-3 top-1/2 z-10 flex h-9 w-9 -translate-y-1/2 items-center justify-center rounded-full border border-white/20 bg-black/55 text-white backdrop-blur-sm transition hover:border-[var(--accent)] hover:bg-[var(--accent)] cursor-pointer"
                    >
                      <ChevronLeft className="h-5 w-5" />
                    </button>
                    <button
                      type="button"
                      aria-label={isEs ? 'Siguiente producto' : 'Next product'}
                      onClick={(e) => {
                        e.preventDefault();
                        e.stopPropagation();
                        setActiveSlideIdx((prev) => (prev + 1) % spotlightSlides.length);
                      }}
                      className="absolute right-3 top-1/2 z-10 flex h-9 w-9 -translate-y-1/2 items-center justify-center rounded-full border border-white/20 bg-black/55 text-white backdrop-blur-sm transition hover:border-[var(--accent)] hover:bg-[var(--accent)] cursor-pointer"
                    >
                      <ChevronRight className="h-5 w-5" />
                    </button>
                  </>
                )}
              </div>
            ) : (
              <div className="matte-card aspect-[16/11] w-full rounded-2xl animate-pulse" />
            )}
          </div>
        </div>
      </section>

      {loadError && (
        <div className="mx-auto mt-6 max-w-6xl px-4 sm:px-6">
          <div className="alert-danger text-sm">
            {loadError}
          </div>
        </div>
      )}

      {/* BLOQUE 2 · 3 PIEZAS ESTRELLA BAJO PEDIDO */}
      <section className="mx-auto mt-14 max-w-6xl px-4 sm:px-6">
        <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-end">
          <div data-voice-block="true">
            <p className="text-xs font-semibold uppercase tracking-[0.18em] text-[var(--accent)]">
              — {isEs ? 'Catálogo de piezas 3D bajo pedido' : 'On-demand 3D printed catalog'}
            </p>
            <h2 className="mt-2 font-display text-3xl font-bold text-[var(--text-primary)] sm:text-4xl">
              {isEs ? 'Piezas de línea, listas para producir' : 'Shop designs, ready to print'}
            </h2>
            <p className="mt-2 max-w-2xl text-sm text-[var(--text-secondary)]">
              {isEs
                ? `${products.length || 28} diseños probados en tolerancias, resistencia y acabado. Si pedís tal cual va directo al carrito; si ocupás cambios de medida pasa a cotización humana.`
                : `${products.length || 28} workshop-tested designs. Standard orders go straight to cart; custom sizing goes through human quote review.`}
            </p>
          </div>
          <Link
            to="/tienda"
            className="inline-flex shrink-0 items-center gap-1.5 text-sm font-semibold text-[var(--accent)] hover:underline"
          >
            <span>
              {isEs
                ? `Abrir tienda unificada (${totalCatalogCount || 110} productos)`
                : `Open full catalog (${totalCatalogCount || 110} items)`}
            </span>
            <ArrowRight className="h-4 w-4" />
          </Link>
        </div>

        <div className="mt-8 grid grid-cols-1 gap-6 md:grid-cols-3">
          {loading && featuredThreeProducts.length === 0
            ? [1, 2, 3].map((k) => (
                <div key={k} className="matte-card h-96 rounded-2xl animate-pulse" />
              ))
            : featuredThreeProducts.map((product) => (
                <article
                  key={product.id}
                  data-voice-block="true"
                  className="matte-card flex flex-col overflow-hidden rounded-2xl hover:-translate-y-0.5"
                >
                  <Link
                    to={`/producto/${product.slug}`}
                    className="relative block aspect-[16/10] overflow-hidden bg-[var(--bg-canvas)]"
                  >
                    {product.imageUrl && (
                      <img
                        src={product.imageUrl}
                        alt={product.name}
                        loading="lazy"
                        className="h-full w-full object-cover transition duration-300 hover:scale-[1.03]"
                      />
                    )}
                    <span className="absolute left-3 top-3 rounded-full bg-black/80 px-2.5 py-1 text-[11px] font-semibold text-white backdrop-blur-sm">
                      {product.defaultPolymer}
                    </span>
                  </Link>

                  <div className="flex flex-1 flex-col justify-between p-5">
                    <div>
                      <Link to={`/producto/${product.slug}`}>
                        <h3 className="font-display text-lg font-bold text-[var(--text-primary)] transition hover:text-[var(--accent)]">
                          {product.name}
                        </h3>
                      </Link>
                      <p className="mt-1.5 line-clamp-2 text-xs leading-relaxed text-[var(--text-secondary)]">
                        {product.description}
                      </p>
                    </div>

                    <div className="mt-5 flex items-end justify-between gap-3">
                      <div>
                        <p className="font-display text-xl font-bold text-[var(--accent)]">
                          {formatCrc(product.basePriceCrc)}
                        </p>
                        <p className="text-[11px] text-[var(--text-muted)]">
                          {formatUsdFromCrc(product.basePriceCrc, sellRate)} ·{' '}
                          {isEs ? 'Bajo pedido' : 'Made to order'}
                        </p>
                      </div>
                      <Link
                        to={`/producto/${product.slug}`}
                        className="rounded-full bg-[var(--bg-canvas)] px-4 py-2 text-xs font-semibold text-[var(--text-primary)] transition hover:bg-[var(--accent)] hover:text-white"
                      >
                        {isEs ? 'Ver ficha →' : 'Details →'}
                      </Link>
                    </div>
                  </div>
                </article>
              ))}
        </div>
      </section>

      {/* BLOQUE 3 · SECCIÓN EDITORIAL ABIERTA */}
      <section className="mx-auto mt-24 max-w-6xl px-4 sm:px-6">
        <div className="grid grid-cols-1 gap-12 lg:grid-cols-12 lg:items-start">
          <div className="lg:col-span-5 space-y-5" data-voice-block="true">
            <p className="text-xs font-semibold uppercase tracking-[0.18em] text-[var(--accent)]">
              — {isEs ? 'Servicio de impresión a medida' : 'Custom 3D printing service'}
            </p>
            <h2 className="font-display text-3xl font-bold leading-tight text-[var(--text-primary)] sm:text-4xl">
              {isEs
                ? '¿Se te quebró un repuesto? Así lo fabricamos.'
                : 'Broke a mechanical part? Here is how we remake it.'}
            </h2>
            <p className="text-sm leading-relaxed text-[var(--text-secondary)]">
              {isEs
                ? 'No necesitás saber de diseño 3D ni de plásticos. En tres pasos claros pasamos de una foto tomada con tu teléfono a la pieza física probada en planta.'
                : 'You do not need CAD experience or polymer knowledge. In three simple steps we turn your phone photos into a functional printed part.'}
            </p>
            <div className="pt-2">
              <Link
                to="/cotizar"
                className="accent-btn inline-flex items-center gap-2 rounded-full px-6 py-3 text-sm font-semibold"
              >
                <span>{isEs ? 'Cotizar mi pieza con foto' : 'Quote my part with photos'}</span>
                <ArrowRight className="h-4 w-4" />
              </Link>
              <p className="mt-3 text-xs text-[var(--text-muted)]">
                {isEs
                  ? 'Sin compromiso · Solo pagás si aprobás la cotización formal del taller'
                  : 'No commitment · Pay only after approving the workshop quote'}
              </p>
            </div>
          </div>

          <div className="lg:col-span-7 divide-y divide-[var(--hairline)]">
            {[
              {
                num: '01',
                title: isEs
                  ? 'Subís fotos con una regla a la par'
                  : 'Upload photos next to a ruler',
                body: isEs
                  ? 'Cargás de 1 a 4 fotos claras desde tu celular (o un archivo STL/3MF si ya lo tenés) y contás en tus palabras para qué la vas a usar.'
                  : 'Attach 1 to 4 clear photos from your phone (or an STL/3MF file if ready) and explain the real use case.',
                note: isEs
                  ? 'Fotos JPG/PNG/WEBP o modelos 3D hasta 25 MB'
                  : 'JPG/PNG/WEBP photos or 3D files up to 25 MB',
              },
              {
                num: '02',
                title: isEs
                  ? 'Guía sin tecnicismos y cotización humana'
                  : 'Plain-language guidance & human quote',
                body: isEs
                  ? 'Te ayudamos a definir el uso y resistencia necesarios, y una persona del taller revisa el caso para preparar tu presupuesto real en colones.'
                  : 'We suggest the right strength and heat tolerance, and a workshop specialist prepares a clear price in CRC.',
                note: isEs
                  ? 'Revisión real en taller · Jamás inventamos precios automáticos'
                  : 'Reviewed by our workshop · Never auto-priced at ₡0',
              },
              {
                num: '03',
                title: isEs
                  ? 'Aprobás, imprimimos y entregamos en CR'
                  : 'Approve, print & deliver across Costa Rica',
                body: isEs
                  ? 'Al aprobar pagás con PayPal o SINPE Móvil, verificamos tolerancias en planta y retirás en taller o recibís envío a cualquier parte del país.'
                  : 'Approve and pay via PayPal or SINPE Móvil, inspect finished tolerances, and pick up or ship nationwide.',
                note: isEs
                  ? 'Seguimiento etapa por etapa al iniciar sesión'
                  : 'Step-by-step tracking once signed in',
              },
            ].map((step) => (
              <div
                key={step.num}
                data-voice-block="true"
                className="flex gap-5 py-6 first:pt-0 last:pb-0"
              >
                <span className="font-display text-3xl font-bold text-[var(--accent)] leading-none shrink-0">
                  {step.num}
                </span>
                <div>
                  <h3 className="font-display text-lg font-bold text-[var(--text-primary)]">
                    {step.title}
                  </h3>
                  <p className="mt-1.5 text-sm leading-relaxed text-[var(--text-secondary)]">
                    {step.body}
                  </p>
                  <p className="mt-2 text-xs text-[var(--text-muted)]">{step.note}</p>
                </div>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* BLOQUE 4 · FILAMENTOS E INSUMOS EN STOCK REAL */}
      <section className="mx-auto mt-24 max-w-6xl px-4 sm:px-6">
        <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-end">
          <div data-voice-block="true">
            <p className="text-xs font-semibold uppercase tracking-[0.18em] text-[var(--accent)]">
              — {isEs ? 'Filamentos e insumos en stock real' : 'Filaments & supplies in real stock'}
            </p>
            <h2 className="mt-2 font-display text-3xl font-bold text-[var(--text-primary)] sm:text-4xl">
              {isEs ? 'Con qué imprimimos y suplimos hoy' : 'Materials & hardware ready today'}
            </h2>
            <p className="mt-2 max-w-2xl text-sm text-[var(--text-secondary)]">
              {isEs
                ? 'Inventario real descontado al confirmar cada compra. Tocá cualquier polímero para filtrar los carretes disponibles hoy.'
                : 'Real inventory tracked per movement. Select any polymer below to filter available spools.'}
            </p>
          </div>
          <Link
            to="/tienda?tipo=insumos"
            className="inline-flex shrink-0 items-center gap-1.5 text-sm font-semibold text-[var(--accent)] hover:underline"
          >
            <span>
              {isEs
                ? `Ver los ${supplies.length || 45} insumos en Tienda`
                : `Browse all ${supplies.length || 45} supplies`}
            </span>
            <ArrowRight className="h-4 w-4" />
          </Link>
        </div>

        {/* 5 tarjetas selectoras por polímero */}
        <div className="mt-8 flex flex-wrap items-center justify-between gap-3">
          <span className="text-xs text-[var(--text-muted)]">
            {isEs ? 'Filtrar vista rápida por polímero:' : 'Quick filter by polymer:'}
          </span>
          {selectedPolymer ? (
            <button
              type="button"
              onClick={() => setSelectedPolymer(null)}
              className="matte-btn inline-flex items-center gap-1.5 rounded-full px-3.5 py-1.5 text-xs font-semibold cursor-pointer"
            >
              <RotateCcw className="h-3 w-3 text-[var(--accent)]" />
              <span>
                {isEs ? `Mostrando: ${selectedPolymer} (Ver todos)` : `Showing: ${selectedPolymer} (Reset)`}
              </span>
            </button>
          ) : (
            <span className="rounded-full bg-[var(--bg-surface)] px-3.5 py-1.5 text-xs text-[var(--text-secondary)]">
              {isEs ? 'Mostrando: Destacados en stock' : 'Showing: Featured in stock'}
            </span>
          )}
        </div>

        <div className="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-5">
          {POLYMER_CARDS.map((poly) => {
            const active = selectedPolymer === poly.key;
            const count = polymerCounts[poly.key] ?? 0;
            return (
              <button
                key={poly.key}
                type="button"
                onClick={() => setSelectedPolymer((prev) => (prev === poly.key ? null : poly.key))}
                className={`rounded-2xl border p-4 text-center transition cursor-pointer ${
                  active
                    ? 'border-[var(--accent)] bg-[var(--bg-surface-hover)] ring-1 ring-[var(--accent)]'
                    : 'border-[var(--hairline)] bg-[var(--bg-surface)] hover:bg-[var(--bg-surface-hover)]'
                }`}
              >
                <p className="font-display text-lg font-bold text-[var(--accent)]">{poly.key}</p>
                <p className="mt-1 text-xs font-medium text-[var(--text-primary)]">
                  {isEs ? poly.subtitleEs : poly.subtitleEn}
                </p>
                <p className="mt-1 text-[11px] text-[var(--text-muted)]">
                  {count} {isEs ? 'disponibles' : 'items'}
                </p>
                <span className="mt-2 inline-block text-[11px] font-semibold text-[var(--accent)]">
                  {active ? (isEs ? 'Activo ✓' : 'Active ✓') : isEs ? 'Filtrar →' : 'Filter →'}
                </span>
              </button>
            );
          })}
        </div>

        {/* 4 tarjetas de insumos con stock real */}
        <div className="mt-6 grid grid-cols-1 gap-5 sm:grid-cols-2 lg:grid-cols-4">
          {loading && visibleSupplies.length === 0 ? (
            [1, 2, 3, 4].map((k) => (
              <div key={k} className="matte-card h-80 rounded-2xl animate-pulse" />
            ))
          ) : visibleSupplies.length === 0 ? (
            <div className="matte-card col-span-full rounded-2xl p-8 text-center">
              <p className="text-sm font-semibold text-[var(--text-primary)]">
                No hay carretes de {selectedPolymer} disponibles en este momento.
              </p>
              <button
                type="button"
                onClick={() => setSelectedPolymer(null)}
                className="matte-btn mt-3 inline-flex items-center gap-1.5 rounded-full px-4 py-2 text-xs font-semibold"
              >
                <RotateCcw className="h-3.5 w-3.5 text-[var(--accent)]" />
                Ver todos los insumos
              </button>
            </div>
          ) : (
            visibleSupplies.map((supply) => {
              const outOfStock = supply.stockQty <= 0;
              const lowStock = !outOfStock && supply.stockQty <= supply.minStock;
              return (
                <article
                  key={supply.id}
                  data-voice-block="true"
                  className="matte-card flex flex-col overflow-hidden rounded-2xl hover:-translate-y-0.5"
                >
                  <Link
                    to={`/insumo/${supply.sku}`}
                    className="relative block aspect-[16/10] overflow-hidden bg-[var(--bg-canvas)]"
                  >
                    {supply.imageUrl && (
                      <img
                        src={supply.imageUrl}
                        alt={supply.name}
                        loading="lazy"
                        className="h-full w-full object-cover transition duration-300 hover:scale-[1.03]"
                      />
                    )}
                    <span className="absolute left-3 top-3 rounded-full bg-black/80 px-2.5 py-0.5 text-[11px] font-semibold text-white backdrop-blur-sm">
                      {supply.polymer ?? formatSupplyTypeLabel(supply.supplyType)}
                    </span>
                    <span
                      className={`absolute right-3 top-3 rounded-full bg-black/82 px-2.5 py-0.5 text-[11px] font-semibold backdrop-blur-sm ${
                        outOfStock
                          ? 'text-red-300'
                          : lowStock
                          ? 'text-amber-300'
                          : 'text-emerald-300'
                      }`}
                    >
                      {outOfStock
                        ? 'Agotado'
                        : lowStock
                        ? `Quedan ${supply.stockQty}`
                        : `${supply.stockQty} en stock`}
                    </span>
                  </Link>

                  <div className="flex flex-1 flex-col justify-between p-4">
                    <div>
                      <Link to={`/insumo/${supply.sku}`}>
                        <h3 className="font-display text-base font-bold leading-snug text-[var(--text-primary)] transition hover:text-[var(--accent)]">
                          {supply.name}
                        </h3>
                      </Link>
                      <p className="mt-1 text-xs text-[var(--text-muted)]">
                        {supply.diameterMm ? `${supply.diameterMm.toFixed(2)} mm · ` : ''}
                        {supply.colorName ?? formatSupplyTypeLabel(supply.supplyType)}
                      </p>
                    </div>

                    <div className="mt-4 flex items-end justify-between gap-2">
                      <div>
                        <p className="font-display text-lg font-bold text-[var(--text-primary)]">
                          {formatCrc(supply.priceCrc)}
                        </p>
                        <p className="text-[11px] text-[var(--text-muted)]">
                          {formatUsdFromCrc(supply.priceCrc, sellRate)}
                        </p>
                      </div>

                      <button
                        type="button"
                        disabled={outOfStock}
                        onClick={() =>
                          addItem({
                            key: `SUPPLY:${supply.sku}`,
                            kind: 'SUPPLY',
                            id: supply.id,
                            slugOrSku: supply.sku,
                            name: supply.name,
                            imageUrl: supply.imageUrl,
                            polymer: supply.polymer,
                            unitPriceCrc: supply.priceCrc,
                            maxStock: supply.stockQty,
                          })
                        }
                        className="inline-flex items-center gap-1 rounded-full bg-[var(--bg-canvas)] px-3.5 py-2 text-xs font-semibold text-[var(--text-primary)] transition hover:bg-[var(--accent)] hover:text-white disabled:cursor-not-allowed disabled:opacity-45 cursor-pointer"
                      >
                        {!outOfStock && <Plus className="h-3.5 w-3.5" />}
                        <span>{outOfStock ? 'Agotado' : 'Carrito'}</span>
                      </button>
                    </div>
                  </div>
                </article>
              );
            })
          )}
        </div>
      </section>
    </main>
  );
}
