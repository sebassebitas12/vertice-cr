import { Suspense, useEffect, useState } from 'react';
import { usePreferences } from '../../context/PreferencesContext';
import { lazyWithRetry } from '../../utils/lazyWithRetry';

const Ps3HeroWave = lazyWithRetry(() => import('../three/Ps3HeroWave'));

export type BackdropVariant =
  | 'portada'
  | 'tienda'
  | 'producto'
  | 'cotizar'
  | 'carrito'
  | 'checkout'
  | 'legal'
  | 'acceso'
  | 'pedidos'
  | 'perfil'
  | 'taller'
  | 'not-found';

interface VariantConfig {
  imageSrc: string;
  darkOpacityClass: string;
  veilClass: string;
}

const VARIANT_CONFIG: Record<BackdropVariant, VariantConfig> = {
  // 3 imágenes oficiales aprobadas en assets/brand/ (estáticas, a baja opacidad, con velo de lectura)
  acceso: {
    imageSrc: '/brand/bg-login-wave-3d.jpg',
    darkOpacityClass: 'opacity-75',
    veilClass: 'bg-[var(--bg-canvas)]/35',
  },
  pedidos: {
    imageSrc: '/brand/bg-pedidos-3d.jpg',
    darkOpacityClass: 'opacity-26',
    veilClass: 'bg-[var(--bg-canvas)]/62',
  },
  perfil: {
    imageSrc: '/brand/bg-perfil-3d.jpg',
    darkOpacityClass: 'opacity-26',
    veilClass: 'bg-[var(--bg-canvas)]/62',
  },
  portada: {
    imageSrc: '/brand/bg-login-wave-3d.jpg',
    darkOpacityClass: 'opacity-18',
    veilClass: 'bg-[var(--bg-canvas)]/72',
  },
  tienda: {
    imageSrc: '/brand/bg-login-wave-3d.jpg',
    darkOpacityClass: 'opacity-45',
    veilClass: 'bg-[var(--bg-canvas)]/48',
  },
  producto: {
    imageSrc: '/brand/bg-login-wave-3d.jpg',
    darkOpacityClass: 'opacity-16',
    veilClass: 'bg-[var(--bg-canvas)]/72',
  },
  cotizar: {
    imageSrc: '/brand/bg-pedidos-3d.jpg',
    darkOpacityClass: 'opacity-22',
    veilClass: 'bg-[var(--bg-canvas)]/66',
  },
  carrito: {
    imageSrc: '/brand/bg-login-wave-3d.jpg',
    darkOpacityClass: 'opacity-16',
    veilClass: 'bg-[var(--bg-canvas)]/72',
  },
  checkout: {
    imageSrc: '/brand/bg-login-wave-3d.jpg',
    darkOpacityClass: 'opacity-14',
    veilClass: 'bg-[var(--bg-canvas)]/76',
  },
  legal: {
    imageSrc: '/brand/bg-perfil-3d.jpg',
    darkOpacityClass: 'opacity-14',
    veilClass: 'bg-[var(--bg-canvas)]/78',
  },
  taller: {
    imageSrc: '/brand/bg-pedidos-3d.jpg',
    darkOpacityClass: 'opacity-20',
    veilClass: 'bg-[var(--bg-canvas)]/70',
  },
  'not-found': {
    imageSrc: '/brand/bg-login-wave-3d.jpg',
    darkOpacityClass: 'opacity-16',
    veilClass: 'bg-[var(--bg-canvas)]/74',
  },
};

export default function ScreenBackdrop({
  variant,
  animated = false,
}: {
  variant: BackdropVariant;
  animated?: boolean;
}) {
  const { resolvedTheme, reducedMotion } = usePreferences();
  const [useStaticFallback, setUseStaticFallback] = useState(true);

  useEffect(() => {
    const check = () => {
      const isNarrow = window.matchMedia('(max-width: 767px)').matches;
      const prefersReduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
      const lowCores =
        typeof navigator !== 'undefined' &&
        typeof navigator.hardwareConcurrency === 'number' &&
        navigator.hardwareConcurrency <= 2;
      setUseStaticFallback(isNarrow || prefersReduced || lowCores || reducedMotion);
    };
    check();
    const mq = window.matchMedia('(max-width: 767px)');
    mq.addEventListener('change', check);
    return () => mq.removeEventListener('change', check);
  }, [reducedMotion]);

  const cfg = VARIANT_CONFIG[variant];
  const isLight = resolvedTheme === 'light';
  const showAnimatedWave = animated && !useStaticFallback;
  const imgThemeClass = variant === 'acceso' ? 'auth-wave' : 'orders-bg-art';

  return (
    <div
      aria-hidden="true"
      className="pointer-events-none absolute inset-0 z-0 overflow-hidden select-none md:fixed"
    >
      {showAnimatedWave ? (
        <Suspense fallback={null}>
          <Ps3HeroWave lightMode={isLight} reducedMotion={reducedMotion} intensity={0.4} lowPower />
        </Suspense>
      ) : (
        <>
          <img
            src={cfg.imageSrc}
            alt=""
            className={`${imgThemeClass} h-full w-full object-cover object-top ${cfg.darkOpacityClass}`}
          />
          <div className={`absolute inset-0 ${cfg.veilClass}`} />
        </>
      )}
    </div>
  );
}
