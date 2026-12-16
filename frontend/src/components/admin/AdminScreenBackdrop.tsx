import { usePreferences } from '../../context/PreferencesContext';

export type AdminBackdropKind =
  | 'home'
  | 'quotes'
  | 'catalog'
  | 'suppliers'
  | 'reports'
  | 'campaigns'
  | 'agents'
  | 'settings'
  | 'audit';

export function resolveAdminBackdrop(pathname: string): AdminBackdropKind {
  if (pathname.startsWith('/panel/cotizaciones')) return 'quotes';
  if (pathname.startsWith('/panel/catalogo')) return 'catalog';
  if (pathname.startsWith('/panel/proveedores')) return 'suppliers';
  if (pathname.startsWith('/panel/reportes')) return 'reports';
  if (pathname.startsWith('/panel/campanas')) return 'campaigns';
  if (pathname.startsWith('/panel/agentes')) return 'agents';
  if (pathname.startsWith('/panel/configuracion')) return 'settings';
  if (pathname.startsWith('/panel/auditoria')) return 'audit';
  return 'home';
}

export default function AdminScreenBackdrop({ kind }: { kind: AdminBackdropKind }) {
  const { resolvedTheme } = usePreferences();
  const isLight = resolvedTheme === 'light';
  const strokeMain = isLight ? '#ea580c' : '#ff6a1f';
  const strokeSub = isLight ? '#64748b' : '#52525b';
  const opacityClass = isLight ? 'opacity-[0.07]' : 'opacity-[0.11]';

  return (
    <div
      aria-hidden="true"
      className={`pointer-events-none absolute inset-0 z-0 overflow-hidden ${opacityClass}`}
    >
      {kind === 'home' && (
        /* 10 · Malla poligonal 3D */
        <svg className="h-full w-full" xmlns="http://www.w3.org/2000/svg">
          <defs>
            <pattern id="pat-poly" width="120" height="104" patternUnits="userSpaceOnUse">
              <path d="M0 52 L60 0 L120 52 L60 104 Z" fill="none" stroke={strokeSub} strokeWidth="0.8" />
              <path d="M60 0 L60 104 M0 52 L120 52" fill="none" stroke={strokeMain} strokeWidth="0.45" />
            </pattern>
          </defs>
          <rect width="100%" height="100%" fill="url(#pat-poly)" />
        </svg>
      )}

      {kind === 'quotes' && (
        /* 11 · Relleno hexagonal 3D */
        <svg className="h-full w-full" xmlns="http://www.w3.org/2000/svg">
          <defs>
            <pattern id="pat-hex" width="56" height="96" patternUnits="userSpaceOnUse">
              <path
                d="M28 0 L56 16 L56 48 L28 64 L0 48 L0 16 Z M28 64 L28 96"
                fill="none"
                stroke={strokeMain}
                strokeWidth="0.7"
              />
            </pattern>
          </defs>
          <rect width="100%" height="100%" fill="url(#pat-hex)" />
        </svg>
      )}

      {kind === 'catalog' && (
        /* 12 · Cubos isométricos 3D */
        <svg className="h-full w-full" xmlns="http://www.w3.org/2000/svg">
          <defs>
            <pattern id="pat-iso" width="64" height="74" patternUnits="userSpaceOnUse">
              <path d="M32 0 L64 18.5 L64 55.5 L32 74 L0 55.5 L0 18.5 Z" fill="none" stroke={strokeSub} strokeWidth="0.8" />
              <path d="M32 37 L32 74 M32 37 L64 18.5 M32 37 L0 18.5" fill="none" stroke={strokeMain} strokeWidth="0.55" />
            </pattern>
          </defs>
          <rect width="100%" height="100%" fill="url(#pat-iso)" />
        </svg>
      )}

      {kind === 'suppliers' && (
        /* 13 · Escaneo óptico de facturas */
        <svg className="h-full w-full" xmlns="http://www.w3.org/2000/svg">
          <defs>
            <pattern id="pat-scan" width="80" height="40" patternUnits="userSpaceOnUse">
              <line x1="0" y1="20" x2="80" y2="20" stroke={strokeSub} strokeWidth="0.6" />
              <line x1="0" y1="39" x2="80" y2="39" stroke={strokeMain} strokeWidth="0.4" strokeDasharray="6 10" />
            </pattern>
          </defs>
          <rect width="100%" height="100%" fill="url(#pat-scan)" />
        </svg>
      )}

      {kind === 'reports' && (
        /* 14 · Ondas financieras */
        <svg className="h-full w-full" viewBox="0 0 1440 900" preserveAspectRatio="none">
          <path d="M0 180 Q 360 90 720 180 T 1440 160" fill="none" stroke={strokeMain} strokeWidth="1.4" />
          <path d="M0 240 Q 360 150 720 240 T 1440 220" fill="none" stroke={strokeSub} strokeWidth="1" />
          <path d="M0 740 Q 420 650 840 740 T 1440 700" fill="none" stroke={strokeMain} strokeWidth="1.4" />
        </svg>
      )}

      {kind === 'campaigns' && (
        /* 15 · Prismas áureos */
        <svg className="h-full w-full" xmlns="http://www.w3.org/2000/svg">
          <defs>
            <pattern id="pat-prism" width="90" height="90" patternUnits="userSpaceOnUse">
              <polygon points="45,4 86,45 45,86 4,45" fill="none" stroke={strokeMain} strokeWidth="0.65" />
              <polygon points="45,22 68,45 45,68 22,45" fill="none" stroke={strokeSub} strokeWidth="0.5" />
            </pattern>
          </defs>
          <rect width="100%" height="100%" fill="url(#pat-prism)" />
        </svg>
      )}

      {kind === 'agents' && (
        /* 16 · Circuitos DAG */
        <svg className="h-full w-full" xmlns="http://www.w3.org/2000/svg">
          <defs>
            <pattern id="pat-dag" width="120" height="80" patternUnits="userSpaceOnUse">
              <path d="M10 40 H50 L70 20 H110 M50 40 L70 60 H110" fill="none" stroke={strokeSub} strokeWidth="0.75" />
              <circle cx="10" cy="40" r="2.2" fill={strokeMain} />
              <circle cx="70" cy="20" r="2.2" fill={strokeMain} />
              <circle cx="70" cy="60" r="2" fill={strokeSub} />
            </pattern>
          </defs>
          <rect width="100%" height="100%" fill="url(#pat-dag)" />
        </svg>
      )}

      {kind === 'settings' && (
        /* 17 · Calibración Vernier */
        <svg className="h-full w-full" xmlns="http://www.w3.org/2000/svg">
          <defs>
            <pattern id="pat-vernier" width="100" height="60" patternUnits="userSpaceOnUse">
              <line x1="0" y1="59" x2="100" y2="59" stroke={strokeSub} strokeWidth="0.6" />
              <line x1="0" y1="45" x2="0" y2="60" stroke={strokeMain} strokeWidth="0.8" />
              <line x1="25" y1="52" x2="25" y2="60" stroke={strokeSub} strokeWidth="0.6" />
              <line x1="50" y1="48" x2="50" y2="60" stroke={strokeMain} strokeWidth="0.7" />
              <line x1="75" y1="52" x2="75" y2="60" stroke={strokeSub} strokeWidth="0.6" />
            </pattern>
          </defs>
          <rect width="100%" height="100%" fill="url(#pat-vernier)" />
        </svg>
      )}

      {kind === 'audit' && (
        /* 18 · Trama criptográfica */
        <svg className="h-full w-full" xmlns="http://www.w3.org/2000/svg">
          <defs>
            <pattern id="pat-crypto" width="44" height="44" patternUnits="userSpaceOnUse">
              <circle cx="22" cy="22" r="1.4" fill={strokeMain} />
              <path d="M0 22 H44 M22 0 V44" fill="none" stroke={strokeSub} strokeWidth="0.35" strokeDasharray="2 6" />
            </pattern>
          </defs>
          <rect width="100%" height="100%" fill="url(#pat-crypto)" />
        </svg>
      )}
    </div>
  );
}
