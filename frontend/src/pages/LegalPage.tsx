import { CookieSettings } from '../components/LegalControls';
import { useEffect, useState } from 'react';
import { Link, useLocation, useSearchParams } from 'react-router-dom';
import { ArrowLeft, ArrowRight, Printer } from 'lucide-react';
import { fetchPublicSettings, type PublicWorkshopSettings } from '../api/clientAreaApi';
import { formatCrc } from '../utils/format';

type LegalDocId = 'privacidad' | 'terminos' | 'garantias' | 'cookies';

const DOC_ORDER: { id: LegalDocId; to: string; label: string }[] = [
  { id: 'privacidad', to: '/privacidad', label: 'Política de Privacidad' },
  { id: 'terminos', to: '/terminos', label: 'Términos de Servicio' },
  { id: 'garantias', to: '/garantias', label: 'Garantías y Devoluciones' },
  { id: 'cookies', to: '/cookies', label: 'Política de Cookies' },
];

const PRIMARY_DOCS: {
  id: LegalDocId;
  to: string;
  title: string;
  description: string;
}[] = [
  {
    id: 'privacidad',
    to: '/privacidad',
    title: 'Política de Privacidad',
    description:
      'Cómo recopilamos, usamos y protegemos tus datos personales y archivos 3D en Costa Rica (Ley N.° 8968).',
  },
  {
    id: 'terminos',
    to: '/terminos',
    title: 'Términos de Servicio',
    description:
      'Reglas de compra, precios finales con IVA 13 %, cotizaciones a medida y propiedad intelectual.',
  },
  {
    id: 'garantias',
    to: '/garantias',
    title: 'Garantías y Devoluciones',
    description:
      'Garantía legal de 30 días hábiles, derecho de retracto y condiciones de entrega con Correos de CR.',
  },
];

const EXTRA_POLICIES: {
  to: string;
  title: string;
  description: string;
}[] = [
  {
    to: '/cookies',
    title: 'Política de Cookies',
    description:
      'Qué cookies esenciales usamos para mantener tu sesión segura y recordar tus preferencias en este dispositivo.',
  },
  {
    to: '/mi-perfil#privacidad',
    title: 'Tus derechos sobre tus datos',
    description:
      'Accedé, descargá una copia, corregí o solicitá la eliminación de tu cuenta directo desde tu perfil.',
  },
];

const DOC_META: Record<
  LegalDocId,
  {
    title: string;
    pageTitle: string;
    description: string;
    effectiveDate: string;
    framework: string;
    sections: { id: string; label: string }[];
  }
> = {
  privacidad: {
    title: 'Política de Privacidad',
    pageTitle: 'Política de Privacidad · Vértice CR',
    description:
      'Conocé cómo Taller Vértice CR recopila, protege y conserva tus datos personales y archivos 3D en Costa Rica bajo la Ley N.° 8968.',
    effectiveDate: '15 DIC 2026',
    framework: 'Ley N.° 8968 · Decreto 37554-JP',
    sections: [
      { id: 'priv-responsable', label: '1. Responsable de la base de datos' },
      { id: 'priv-datos', label: '2. Datos que recopilamos y conservación' },
      { id: 'priv-derechos', label: '3. Consentimiento y control sobre tus datos' },
      { id: 'priv-seguridad', label: '4. Seguridad y retención fiscal' },
    ],
  },
  terminos: {
    title: 'Términos de Servicio',
    pageTitle: 'Términos de Servicio · Vértice CR',
    description:
      'Condiciones de compra, precios con IVA 13 %, cotizaciones a medida y propiedad intelectual de archivos 3D en Vértice CR.',
    effectiveDate: '15 DIC 2026',
    framework: 'Ley N.° 7472 · Decreto 37899-MEIC',
    sections: [
      { id: 'term-precios', label: '1. Precios, IVA 13 % y pagos' },
      { id: 'term-cotizaciones', label: '2. Cotizaciones a medida' },
      { id: 'term-propiedad', label: '3. Propiedad intelectual y uso permitido' },
    ],
  },
  garantias: {
    title: 'Garantías y Devoluciones',
    pageTitle: 'Garantías y Devoluciones · Vértice CR',
    description:
      'Garantía legal de 30 días hábiles, derecho de retracto y condiciones de retiro en taller o envío con Correos de Costa Rica.',
    effectiveDate: '15 DIC 2026',
    framework: 'Ley N.° 7472 · Defensa del Consumidor',
    sections: [
      { id: 'gar-legal', label: '1. Garantía legal (30 días hábiles)' },
      { id: 'gar-retracto', label: '2. Derecho de retracto y excepciones' },
      { id: 'gar-envios', label: '3. Retiro en taller y Correos de CR' },
    ],
  },
  cookies: {
    title: 'Política de Cookies',
    pageTitle: 'Política de Cookies · Vértice CR',
    description:
      'Detalle de las cookies esenciales que utiliza Vértice CR para mantener tu sesión y preferencias de forma segura.',
    effectiveDate: '15 DIC 2026',
    framework: 'Decreto 37554-JP · Reglamento Ley N.° 8968',
    sections: [
      { id: 'cook-tipos', label: '1. Qué cookies utilizamos' },
      { id: 'cook-gestion', label: '2. Cómo administrarlas' },
    ],
  },
};

const PRIVACY_ROWS = [
  {
    category: 'Cuenta y envío',
    purpose:
      'Nombre, correo, teléfono y dirección para gestionar pedidos y entregas vía Correos de Costa Rica.',
    retention: 'Mientras la cuenta esté activa.',
  },
  {
    category: 'Fotos y archivos 3D',
    purpose:
      'Imágenes de referencia y modelos .STL / .3MF para cotizar e imprimir tu pieza. Nunca se revenden ni publican.',
    retention: 'Podés solicitar su eliminación. La baja del perfil no borra automáticamente los adjuntos.',
  },
  {
    category: 'Pagos y facturación',
    purpose:
      'Referencias SINPE Móvil o PayPal para confirmar cobro y emitir comprobante. Nunca guardamos números de tarjeta.',
    retention: 'Plazo legal del Ministerio de Hacienda CR.',
  },
];

const COOKIE_ROWS = [
  {
    category: 'Sesión, seguridad y carrito',
    purpose:
      'Acceso por 15 minutos, renovación y protección de formularios por siete días. El acceso con Google y la verificación adicional usan cookies de hasta diez minutos. El carrito y tu decisión se guardan en el dispositivo. El borrador y la entrega duran la sesión de la pestaña.',
    status: 'Esenciales',
  },
  {
    category: 'Preferencias locales',
    purpose:
      'Recordar tema, idioma y accesibilidad hasta que retirés el permiso o borrés los datos.',
    status: 'Opcionales',
  },
];

function scrollToSection(id: string) {
  const el = document.getElementById(id);
  if (el) {
    el.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }
}

export default function LegalPage() {
  const { pathname } = useLocation();
  const [searchParams] = useSearchParams();
  const [contact,setContact] = useState<PublicWorkshopSettings["legal"]>();
  const [legalRates, setLegalRates] = useState({
    shippingGamCrc: 2500,
    shippingOutsideGamCrc: 3500,
    quoteValidityDays: 7,
  });

  useEffect(() => {
    let active = true;
    fetchPublicSettings()
      .then((s) => {
        if (!active) return;
        setContact(s.legal);
        setLegalRates({
          shippingGamCrc: s.shippingGamCrc ?? 2500,
          shippingOutsideGamCrc: s.shippingOutsideGamCrc ?? 3500,
          quoteValidityDays: s.quoteValidityDays ?? 7,
        });
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, []);

  const tabParam = searchParams.get('tab') as LegalDocId | null;
  const activeDoc: LegalDocId | null =
    pathname === '/privacidad'
      ? 'privacidad'
      : pathname === '/terminos'
      ? 'terminos'
      : pathname === '/garantias'
      ? 'garantias'
      : pathname === '/cookies'
      ? 'cookies'
      : tabParam && ['privacidad', 'terminos', 'garantias', 'cookies'].includes(tabParam)
      ? tabParam
      : null;

  useEffect(() => {
    const prevTitle = document.title;
    const metaDesc = document.querySelector('meta[name="description"]');
    const prevDesc = metaDesc?.getAttribute('content') ?? '';

    if (!activeDoc) {
      document.title = 'Legal · Vértice CR';
      if (metaDesc) {
        metaDesc.setAttribute(
          'content',
          'Centro legal de Taller Vértice CR: política de privacidad, términos de servicio, garantías y política de cookies en Costa Rica.'
        );
      }
    } else {
      const meta = DOC_META[activeDoc];
      document.title = meta.pageTitle;
      if (metaDesc) {
        metaDesc.setAttribute('content', meta.description);
      }
    }

    return () => {
      document.title = prevTitle;
      if (metaDesc && prevDesc) {
        metaDesc.setAttribute('content', prevDesc);
      }
    };
  }, [activeDoc]);

  // Vista Hub (/legal)
  if (!activeDoc) {
    return (
      <main className="mx-auto flex min-h-[calc(100vh-160px)] max-w-5xl flex-col justify-between px-4 py-12 sm:px-6 sm:py-16">
        <div>
          <header className="max-w-2xl">
            <h1 className="font-display text-4xl font-bold tracking-tight text-[var(--text-primary)] sm:text-5xl">
              Legal
            </h1>
            <p className="mt-3 text-base leading-relaxed text-[var(--text-secondary)]">
              Condiciones claras sobre privacidad, compras, garantías y entregas de Taller Vértice CR
              en Costa Rica.
            </p>
          </header>

          <div className="mt-10 grid grid-cols-1 gap-5 md:grid-cols-3">
            {PRIMARY_DOCS.map((doc) => (
              <Link
                key={doc.id}
                to={doc.to}
                className="group flex min-h-[210px] flex-col justify-between rounded-2xl border border-[var(--hairline)] bg-[var(--bg-surface)] p-6 transition hover:border-[var(--accent)]/50"
              >
                <div>
                  <h2 className="font-display text-lg font-semibold text-[var(--text-primary)]">
                    {doc.title}
                  </h2>
                  <p className="mt-3 text-sm leading-relaxed text-[var(--text-secondary)]">
                    {doc.description}
                  </p>
                </div>
                <span className="mt-6 inline-flex items-center gap-1.5 text-sm font-medium text-[var(--text-primary)] transition group-hover:text-[var(--accent)]">
                  <span>Leer</span>
                  <ArrowRight className="h-4 w-4 transition-transform group-hover:translate-x-0.5" />
                </span>
              </Link>
            ))}
          </div>

          <section className="mt-12 border-t border-[var(--hairline)] pt-10">
            <h2 className="text-xs font-semibold uppercase tracking-[0.14em] text-[var(--text-secondary)]">
              Políticas adicionales
            </h2>
            <div className="mt-6 grid grid-cols-1 gap-6 sm:grid-cols-2">
              {EXTRA_POLICIES.map((item) => (
                <Link
                  key={item.to}
                  to={item.to}
                  className="group rounded-2xl border border-[var(--hairline)] bg-[var(--bg-surface)] p-5 transition hover:border-[var(--accent)]/50"
                >
                  <h3 className="text-base font-semibold text-[var(--text-primary)] transition group-hover:text-[var(--accent)]">
                    {item.title}
                  </h3>
                  <p className="mt-1.5 text-sm leading-relaxed text-[var(--text-secondary)]">
                    {item.description}
                  </p>
                </Link>
              ))}
            </div>
          </section>
        </div>

        <section className="mt-12 flex flex-wrap items-center justify-between gap-4 border-t border-[var(--hairline)] pt-6 text-sm text-[var(--text-secondary)]">
          <span>¿Dudas sobre estas políticas? Consultá al taller.</span>
          <div className="flex flex-wrap items-center gap-5">
            <Link className="underline" to="/mi-perfil#privacidad">Consultas, reclamos y seguimiento</Link>

          </div>
        </section>
      </main>
    );
  }

  // Vista Documento Individual (/privacidad, /terminos, /garantias, /cookies)
  const meta = DOC_META[activeDoc];
  const currentIdx = DOC_ORDER.findIndex((d) => d.id === activeDoc);
  const prevDoc = currentIdx > 0 ? DOC_ORDER[currentIdx - 1] : null;
  const nextDoc = currentIdx < DOC_ORDER.length - 1 ? DOC_ORDER[currentIdx + 1] : null;

  return (
    <main className="mx-auto max-w-2xl px-4 py-12 sm:px-6 sm:py-16">
      <div className="mb-8 flex items-center justify-between print:hidden">
        <Link
          to="/legal"
          className="inline-flex items-center gap-1.5 text-sm font-medium text-[var(--text-secondary)] transition hover:text-[var(--text-primary)]"
        >
          <ArrowLeft className="h-4 w-4" />
          <span>Volver a Legal</span>
        </Link>
        <button
          type="button"
          onClick={() => window.print()}
          className="inline-flex items-center gap-1.5 text-sm font-medium text-[var(--text-secondary)] transition hover:text-[var(--text-primary)] cursor-pointer"
        >
          <Printer className="h-4 w-4" />
          <span>Imprimir</span>
        </button>
      </div>

      <article className="space-y-8 text-[15px] leading-7 text-[var(--text-secondary)]">
        <header className="space-y-2.5 border-b border-[var(--hairline)] pb-6">
          <h1 className="font-display text-3xl font-bold tracking-tight text-[var(--text-primary)] sm:text-5xl">
            {meta.title}
          </h1>
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1 font-mono text-xs uppercase tracking-[0.08em] text-[var(--text-secondary)]">
            <span className="whitespace-nowrap">Vigente: {meta.effectiveDate}</span>
            <span aria-hidden="true">·</span>
            <span>
              {meta.framework} (<span className="whitespace-nowrap">Costa Rica</span>)
            </span>
          </div>
        </header>

        {/* Índice de secciones */}
        {meta.sections.length > 0 && (
          <nav
            aria-label="En este documento"
            className="rounded-2xl border border-[var(--hairline)] bg-[var(--bg-surface)] p-4 sm:p-5 print:hidden"
          >
            <p className="text-xs font-semibold uppercase tracking-[0.12em] text-[var(--text-secondary)]">
              En este documento
            </p>
            <ul className="mt-2.5 grid grid-cols-1 gap-1.5 sm:grid-cols-2">
              {meta.sections.map((sec) => (
                <li key={sec.id}>
                  <a
                    href={`#${sec.id}`}
                    onClick={(e) => {
                      e.preventDefault();
                      scrollToSection(sec.id);
                    }}
                    className="text-sm text-[var(--text-primary)] transition hover:text-[var(--accent)]"
                  >
                    {sec.label}
                  </a>
                </li>
              ))}
            </ul>
          </nav>
        )}

        {activeDoc === 'privacidad' && (
          <>
            <p>
              En <strong className="text-[var(--text-primary)]">Taller Vértice CR</strong>{' '}
              (Desamparados, San José, <span className="whitespace-nowrap">Costa Rica</span>)
              tratamos tus datos personales con estricta confidencialidad conforme a la Ley N.° 8968
              y su reglamento (Decreto 37554-JP).{' '}
              <strong className="text-[var(--text-primary)]">
                Necesitamos datos de cuenta y contacto para gestionar tus solicitudes. Sin ellos no podremos completar esas gestiones. Las ofertas y el análisis externo de fotos son opcionales.
              </strong>{' '}
              El uso del sitio también está sujeto a nuestros{' '}
              <Link
                to="/terminos"
                className="text-[var(--text-primary)] underline underline-offset-4 hover:text-[var(--accent)]"
              >
                Términos de Servicio
              </Link>
              .
            </p>

            <section className="space-y-2.5">
              <h2
                id="priv-responsable"
                className="scroll-mt-24 font-display text-lg font-semibold text-[var(--text-primary)]"
              >
                1. Responsable de la base de datos
              </h2>
              <p>
                La base de datos de clientes, cotizaciones y pedidos es administrada por Taller
                Vértice CR, ubicado en Desamparados, San José,{' '}
                <span className="whitespace-nowrap">Costa Rica</span>. Podés comunicarte para
                consultas de privacidad desde tu perfil. <Link className="underline" to="/mi-perfil#privacidad">Consultas, reclamos y seguimiento</Link>.
              </p>
            </section>

            <section className="space-y-3">
              <h2
                id="priv-datos"
                className="scroll-mt-24 font-display text-lg font-semibold text-[var(--text-primary)]"
              >
                2. Datos que recopilamos y conservación
              </h2>
              <p>
                Solo solicitamos la información necesaria para fabricar tus piezas, coordinar la
                entrega y emitir tu comprobante:
              </p>

              {/* Tarjetas apiladas en móvil (< 640 px) */}
              <div className="space-y-3 sm:hidden">
                {PRIVACY_ROWS.map((row) => (
                  <div
                    key={row.category}
                    className="rounded-2xl border border-[var(--hairline)] bg-[var(--bg-surface)] p-4 space-y-2 text-sm"
                  >
                    <p className="font-semibold text-[var(--text-primary)]">{row.category}</p>
                    <p className="text-[var(--text-secondary)]">{row.purpose}</p>
                    <p className="text-xs font-medium text-[var(--text-secondary)]">
                      Conservación: <span className="text-[var(--text-primary)]">{row.retention}</span>
                    </p>
                  </div>
                ))}
              </div>

              {/* Tabla en escritorio (>= 640 px) con texto de 14 px */}
              <div className="hidden overflow-x-auto border-y border-[var(--hairline)] sm:block">
                <table className="w-full text-left text-sm">
                  <thead>
                    <tr className="border-b border-[var(--hairline)] text-xs uppercase tracking-wider text-[var(--text-secondary)]">
                      <th className="py-3 pr-4 font-semibold">Dato</th>
                      <th className="py-3 pr-4 font-semibold">Finalidad y destinatarios</th>
                      <th className="py-3 font-semibold">Plazo</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[var(--hairline)]">
                    {PRIVACY_ROWS.map((row) => (
                      <tr key={row.category}>
                        <td className="py-3.5 pr-4 align-top font-medium text-[var(--text-primary)]">
                          {row.category}
                        </td>
                        <td className="py-3.5 pr-4 align-top">{row.purpose}</td>
                        <td className="py-3.5 align-top">{row.retention}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </section>

            <section className="space-y-2.5">
              <h2
                id="priv-derechos"
                className="scroll-mt-24 font-display text-lg font-semibold text-[var(--text-primary)]"
              >
                3. Consentimiento y control sobre tus datos
              </h2>
              <p>
                Podés retirar permisos opcionales desde el perfil. Esto no deshace tratamientos anteriores. La guía puede analizar texto con IA y solo envía fotos a Google Gemini con tu permiso. La vista 3D requiere autorización aparte para Hugging Face y sus proveedores. El procesamiento puede ocurrir fuera de Costa Rica. Evitá subir material confidencial. La baja anonimiza el perfil y retira permisos futuros. Pedidos, comprobantes, reclamos y adjuntos requieren revisión separada. Tenés derecho a{' '}
                <strong className="text-[var(--text-primary)]">
                  acceder, corregir, eliminar u oponerte al uso de tus datos personales
                </strong>{' '}
                de forma gratuita desde{' '}
                <Link
                  to="/mi-perfil#privacidad"
                  className="text-[var(--text-primary)] underline underline-offset-4 hover:text-[var(--accent)]"
                >
                  Mi perfil
                </Link>{' '}
                o por el canal de reclamos. Atendemos cada solicitud en un plazo máximo de 5 días hábiles y podés
                acudir ante la Agencia de Protección de Datos (PRODHAB) en caso de desacuerdo.
              </p>
            </section>

            <section className="space-y-2.5">
              <h2
                id="priv-seguridad"
                className="scroll-mt-24 font-display text-lg font-semibold text-[var(--text-primary)]"
              >
                4. Seguridad y retención fiscal
              </h2>
              <p>
                Protegemos el acceso a tu perfil. La baja elimina tus direcciones guardadas y anonimiza el perfil. Las copias en pedidos, comprobantes, reclamos y archivos requieren una revisión separada.
              </p>
            </section>
          </>
        )}

        {activeDoc === 'terminos' && (
          <>
            <p>
              Estos Términos de Servicio regulan el acceso y uso de la tienda en línea y el servicio
              de impresión 3D a medida de{' '}
              <strong className="text-[var(--text-primary)]">Taller Vértice CR</strong>{' '}
              (Desamparados, San José, <span className="whitespace-nowrap">Costa Rica</span>). Solicitar una cotización no te obliga a comprar. Antes de pagar podés revisar y corregir tu pedido, la entrega y el precio final.
            </p>

            <section className="space-y-2.5">
              <h2
                id="term-precios"
                className="scroll-mt-24 font-display text-lg font-semibold text-[var(--text-primary)]"
              >
                1. Precios, IVA 13 % y pagos
              </h2>
              <p>
                Todos los precios publicados en colones costarricenses (₡) incluyen el 13 % de IVA.
                Las tarifas de envío (₡0 retiro en taller, {formatCrc(legalRates.shippingGamCrc)}{' '}
                GAM, {formatCrc(legalRates.shippingOutsideGamCrc)} fuera del GAM) se informan antes
                de confirmar la compra. Para pagos mediante PayPal se aplica el tipo de cambio de
                venta oficial del Ministerio de Hacienda de Costa Rica.
              </p>
            </section>

            <section className="space-y-2.5">
              <h2
                id="term-cotizaciones"
                className="scroll-mt-24 font-display text-lg font-semibold text-[var(--text-primary)]"
              >
                2. Cotizaciones a medida
              </h2>
              <p>
                Cada cotización emitida por el taller mantiene su precio bloqueado durante{' '}
                {legalRates.quoteValidityDays} días naturales. Ninguna pieza entra a producción hasta
                que aprobés el presupuesto y se verifique el pago por SINPE Móvil o PayPal.
              </p>
            </section>

            <section className="space-y-2.5">
              <h2
                id="term-propiedad"
                className="scroll-mt-24 font-display text-lg font-semibold text-[var(--text-primary)]"
              >
                3. Propiedad intelectual y uso permitido
              </h2>
              <p>
                Al subir fotos o modelos confirmás que podés usarlos. Sus titulares conservan sus derechos. Autorizás el uso necesario para cotizar y fabricar tu pieza. Una vista 3D conceptual no acredita dimensiones ni aptitud para imprimir. No
                fabricamos armas, piezas ilegales ni componentes médicos o estructurales críticos no
                certificados. El taller puede rechazar una solicitud indicando el motivo claro al
                cliente.
              </p>
            </section>
          </>
        )}

        {activeDoc === 'garantias' && (
          <>
            <p>
              En <strong className="text-[var(--text-primary)]">Taller Vértice CR</strong> cumplimos
              íntegramente con la Ley N.° 7472 (Promoción de la Competencia y Defensa Efectiva del
              Consumidor) y su reglamento del MEIC.
            </p>

            <section className="space-y-2.5">
              <h2
                id="gar-legal"
                className="scroll-mt-24 font-display text-lg font-semibold text-[var(--text-primary)]"
              >
                1. Garantía legal (30 días hábiles)
              </h2>
              <p>
                Todos los filamentos, repuestos y piezas impresas en 3D cuentan con un mínimo de 30 días hábiles
                de garantía legal ante defectos de fabricación, errores dimensionales o daños
                sufridos durante el envío. Podés solicitar reparación, cambio o devolución según corresponda. Presentá tu reclamo en Mi perfil con el número de pedido y una descripción del problema.
              </p>
            </section>

            <section className="space-y-2.5">
              <h2
                id="gar-retracto"
                className="scroll-mt-24 font-display text-lg font-semibold text-[var(--text-primary)]"
              >
                2. Derecho de retracto y excepciones
              </h2>
              <p>
                Cuando corresponda, podés ejercer el retracto en ocho días hábiles por el canal de reclamos del perfil. Indicá el pedido y tu decisión de retirarte de la compra. Para piezas a medida puede aplicar una excepción si el taller demuestra que ya las había elaborado o preparado al recibir tu aviso. La personalización no elimina la garantía por defectos.
              </p>
            </section>

            <section className="space-y-2.5">
              <h2
                id="gar-envios"
                className="scroll-mt-24 font-display text-lg font-semibold text-[var(--text-primary)]"
              >
                3. Retiro en taller y envíos con Correos de CR
              </h2>
              <p>
                Podés retirar sin costo en Desamparados al recibir el aviso de disponibilidad o elegir Correos de Costa Rica. Revisá el costo de entrega antes de pagar y consultá el avance en Mis pedidos.
              </p>
            </section>
          </>
        )}

        {activeDoc === 'cookies' && (
          <>
            <p>
              Esta política explica qué cookies y datos locales utiliza{' '}
              <strong className="text-[var(--text-primary)]">Taller Vértice CR</strong> para operar
              la tienda de forma segura. Al cargar las tipografías, tu navegador se conecta a Google Fonts y transmite datos de conexión como tu dirección IP. Google y PayPal pueden usar sus propias cookies al acceder a sus servicios.
            </p>

            <section className="space-y-3">
              <h2
                id="cook-tipos"
                className="scroll-mt-24 font-display text-lg font-semibold text-[var(--text-primary)]"
              >
                1. Qué cookies utilizamos
              </h2>
              <CookieSettings />
              <p>Las fuentes se solicitan a Google. Al ingresar con Google o habilitar PayPal, esos proveedores pueden recibir información técnica de tu dispositivo.</p>

              {/* Tarjetas apiladas en móvil (< 640 px) */}
              <div className="space-y-3 sm:hidden">
                {COOKIE_ROWS.map((row) => (
                  <div
                    key={row.category}
                    className="rounded-2xl border border-[var(--hairline)] bg-[var(--bg-surface)] p-4 space-y-2 text-sm"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <p className="font-semibold text-[var(--text-primary)]">{row.category}</p>
                      <span className="text-xs font-medium text-[var(--text-secondary)]">
                        {row.status}
                      </span>
                    </div>
                    <p className="text-[var(--text-secondary)]">{row.purpose}</p>
                  </div>
                ))}
              </div>

              {/* Tabla en escritorio (>= 640 px) con texto de 14 px */}
              <div className="hidden overflow-x-auto border-y border-[var(--hairline)] sm:block">
                <table className="w-full text-left text-sm">
                  <thead>
                    <tr className="border-b border-[var(--hairline)] text-xs uppercase tracking-wider text-[var(--text-secondary)]">
                      <th className="py-3 pr-4 font-semibold">Categoría</th>
                      <th className="py-3 pr-4 font-semibold">Propósito</th>
                      <th className="py-3 font-semibold">Estado</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[var(--hairline)]">
                    {COOKIE_ROWS.map((row) => (
                      <tr key={row.category}>
                        <td className="py-3.5 pr-4 align-top font-medium text-[var(--text-primary)]">
                          {row.category}
                        </td>
                        <td className="py-3.5 pr-4 align-top">{row.purpose}</td>
                        <td className="py-3.5 align-top">{row.status}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </section>

            <section className="space-y-2.5">
              <h2
                id="cook-gestion"
                className="scroll-mt-24 font-display text-lg font-semibold text-[var(--text-primary)]"
              >
                2. Cómo administrarlas
              </h2>
              <p>
                Podés borrar o bloquear cookies desde la configuración de tu navegador en cualquier
                momento; tené en cuenta que deshabilitar las cookies esenciales impedirá mantener tu
                sesión iniciada o completar compras.
              </p>
            </section>
          </>
        )}

        {/* Bloque de contacto */}
        <section className="rounded-2xl border border-[var(--hairline)] bg-[var(--bg-surface)] p-5 space-y-2 text-sm">
          <p className="font-semibold text-[var(--text-primary)]">Contacto legal y privacidad</p>
          <div className="break-words">
            {contact?.name && <p>{contact.name}</p>}
            {contact?.identification && <p>Identificación · {contact.identification}</p>}
            {contact?.address && <p>{contact.address}</p>}
            {contact?.email && <p><a className="underline" href={'mailto:'+contact.email}>{contact.email}</a></p>}
            {contact?.phone && <p><a className="underline" href={'tel:'+contact.phone}>{contact.phone}</a></p>}
            {contact?.responseTime && <p>Plazo de respuesta a reclamos · {contact.responseTime}</p>}
          </div>
          <p className="text-[var(--text-secondary)]">
            Si tenés consultas sobre este documento o querés ejercer tus derechos sobre tus datos,
            contactá al taller desde tu perfil.
          </p>
          <div className="flex flex-wrap items-center gap-x-6 gap-y-2 pt-1">
            <Link className="underline" to="/mi-perfil#privacidad">Consultas, reclamos y seguimiento</Link>

          </div>
        </section>

        {/* Navegación Anterior / Siguiente */}
        <nav
          aria-label="Navegación entre documentos legales"
          className="grid grid-cols-1 gap-3 border-t border-[var(--hairline)] pt-6 sm:grid-cols-2 print:hidden"
        >
          <div>
            {prevDoc && (
              <Link
                to={prevDoc.to}
                className="group flex flex-col rounded-xl border border-[var(--hairline)] bg-[var(--bg-surface)] p-4 transition hover:border-[var(--accent)]/50"
              >
                <span className="text-xs text-[var(--text-secondary)]">Anterior</span>
                <span className="mt-1 inline-flex items-center gap-1.5 text-sm font-semibold text-[var(--text-primary)] group-hover:text-[var(--accent)]">
                  <ArrowLeft className="h-3.5 w-3.5 shrink-0" />
                  <span>{prevDoc.label}</span>
                </span>
              </Link>
            )}
          </div>
          <div>
            {nextDoc && (
              <Link
                to={nextDoc.to}
                className="group flex flex-col items-end rounded-xl border border-[var(--hairline)] bg-[var(--bg-surface)] p-4 text-right transition hover:border-[var(--accent)]/50"
              >
                <span className="text-xs text-[var(--text-secondary)]">Siguiente</span>
                <span className="mt-1 inline-flex items-center gap-1.5 text-sm font-semibold text-[var(--text-primary)] group-hover:text-[var(--accent)]">
                  <span>{nextDoc.label}</span>
                  <ArrowRight className="h-3.5 w-3.5 shrink-0" />
                </span>
              </Link>
            )}
          </div>
        </nav>
      </article>
    </main>
  );
}
