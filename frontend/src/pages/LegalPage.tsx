import { Link, useLocation, useSearchParams } from 'react-router-dom';
import { ArrowRight, FileCheck2, Shield, Truck } from 'lucide-react';

type LegalTab = 'privacidad' | 'terminos' | 'garantias';

export default function LegalPage() {
  const { pathname } = useLocation();
  const [searchParams, setSearchParams] = useSearchParams();

  const resolvedTab: LegalTab =
    pathname === '/terminos'
      ? 'terminos'
      : pathname === '/garantias'
      ? 'garantias'
      : (searchParams.get('tab') as LegalTab) || 'privacidad';

  const activeTab: LegalTab = ['privacidad', 'terminos', 'garantias'].includes(resolvedTab)
    ? resolvedTab
    : 'privacidad';

  const selectTab = (tab: LegalTab) => {
    setSearchParams({ tab }, { replace: true });
  };

  return (
    <main className="mx-auto max-w-4xl px-4 py-10 sm:px-6">
      <div className="mb-8">
        <p className="text-xs font-semibold uppercase tracking-wider text-[var(--accent)]">
          Transparencia y cumplimiento en Costa Rica
        </p>
        <h1 className="mt-1 font-display text-2xl font-bold text-[var(--text-primary)] sm:text-3xl">
          Privacidad, términos y garantías
        </h1>
        <p className="mt-1.5 text-sm text-[var(--text-secondary)]">
          Reglas claras en español cotidiano sobre cómo cuidamos tus datos, pedidos y entregas.
        </p>
      </div>

      <div className="mb-6 flex flex-wrap gap-2 rounded-2xl bg-[var(--bg-surface)] p-1.5 border border-[var(--hairline)]">
        {[
          { id: 'privacidad' as LegalTab, label: 'Privacidad (Ley 8968)', icon: Shield },
          { id: 'terminos' as LegalTab, label: 'Términos de servicio', icon: FileCheck2 },
          { id: 'garantias' as LegalTab, label: 'Garantías y envíos (Ley 7472)', icon: Truck },
        ].map((t) => {
          const Icon = t.icon;
          const isCurrent = activeTab === t.id;
          return (
            <button
              key={t.id}
              type="button"
              onClick={() => selectTab(t.id)}
              className={`flex flex-1 min-w-40 items-center justify-center gap-2 rounded-xl px-4 py-2.5 text-xs font-semibold transition cursor-pointer ${
                isCurrent
                  ? 'bg-[var(--accent)] text-white'
                  : 'text-[var(--text-secondary)] hover:bg-[var(--bg-surface-hover)] hover:text-white'
              }`}
            >
              <Icon className="h-4 w-4" />
              <span>{t.label}</span>
            </button>
          );
        })}
      </div>

      <article className="matte-card rounded-2xl p-6 sm:p-8 space-y-6 text-sm leading-relaxed text-[var(--text-secondary)]">
        {activeTab === 'privacidad' && (
          <>
            <section className="space-y-2">
              <h2 className="font-display text-lg font-bold text-[var(--text-primary)]">
                1. Protección de tus datos personales (Ley N.° 8968)
              </h2>
              <p>
                En Vértice CR (Desamparados, San José) solo recopilamos los datos estrictamente
                necesarios para fabricar tus piezas, emitir tu comprobante y coordinar tu entrega
                por retiro o Correos de Costa Rica: nombre, correo, teléfono, direcciones guardadas
                y las fotos o archivos 3D que vos subás al solicitar una cotización.
              </p>
            </section>

            <section className="space-y-2">
              <h2 className="font-display text-lg font-bold text-[var(--text-primary)]">
                2. Uso de tus archivos y comprobantes
              </h2>
              <p>
                Las fotos, archivos `.STL`/`.3MF` y comprobantes SINPE se almacenan en espacios
                privados de acceso restringido únicamente para tu cuenta y el equipo del taller. No
                vendemos ni compartimos tu información con terceros para publicidad.
              </p>
            </section>

            <section className="space-y-2">
              <h2 className="font-display text-lg font-bold text-[var(--text-primary)]">
                3. Control total sobre tu cuenta
              </h2>
              <p>
                En cualquier momento podés descargar una copia de tus datos o solicitar la
                eliminación y anonimización de tu cuenta desde tu perfil. Atendemos toda solicitud
                en un plazo máximo de <strong>5 días hábiles</strong> conforme a la normativa
                costarricense (conservando únicamente los registros fiscales obligatorios por ley
                tributaria).
              </p>
            </section>

            <div className="flex flex-wrap items-center justify-between gap-4 rounded-xl bg-[var(--bg-canvas)] p-4 border border-[var(--hairline)]">
              <div>
                <p className="font-semibold text-[var(--text-primary)]">
                  Gestioná tus datos sin formularios largos
                </p>
                <p className="text-xs text-[var(--text-muted)]">
                  Descargá tu copia o solicitá el borrado directo desde Mi perfil.
                </p>
              </div>
              <Link
                to="/mi-perfil#privacidad"
                className="inline-flex items-center gap-2 rounded-xl bg-[var(--accent)] px-4 py-2.5 text-xs font-semibold text-white hover:bg-[var(--accent-hover)]"
              >
                Ir a Mi perfil
                <ArrowRight className="h-3.5 w-3.5" />
              </Link>
            </div>
          </>
        )}

        {activeTab === 'terminos' && (
          <>
            <section className="space-y-2">
              <h2 className="font-display text-lg font-bold text-[var(--text-primary)]">
                1. Precios, impuestos y pagos
              </h2>
              <p>
                Todos los precios publicados en colones costarricenses (`₡`) ya incluyen el 13 % de
                IVA. Para pagos con PayPal se aplica la conversión oficial de venta publicada por el
                Ministerio de Hacienda de Costa Rica.
              </p>
            </section>

            <section className="space-y-2">
              <h2 className="font-display text-lg font-bold text-[var(--text-primary)]">
                2. Cotizaciones a medida
              </h2>
              <p>
                Cada cotización personalizada emitida por el taller mantiene su precio bloqueado
                durante <strong>7 días naturales</strong>. Las piezas se fabrican únicamente después
                de que aprobés el presupuesto y confirmés el pago por SINPE Móvil o PayPal.
              </p>
            </section>

            <section className="space-y-2">
              <h2 className="font-display text-lg font-bold text-[var(--text-primary)]">
                3. Uso responsable del servicio
              </h2>
              <p>
                No fabricamos piezas ilegales, peligrosas ni componentes críticos de seguridad
                médica o estructural no certificados. El taller puede rechazar una solicitud
                indicando el motivo claro al cliente.
              </p>
            </section>
          </>
        )}

        {activeTab === 'garantias' && (
          <>
            <section className="space-y-2">
              <h2 className="font-display text-lg font-bold text-[var(--text-primary)]">
                1. Garantía legal en Costa Rica (Ley N.° 7472)
              </h2>
              <p>
                Todos nuestros filamentos, insumos y piezas 3D cuentan con{' '}
                <strong>30 días hábiles de garantía legal</strong> ante defectos de fabricación,
                problemas dimensionales o daños sufridos durante el traslado. Si una pieza llega con
                defecto, la reponemos 1 a 1 sin costo adicional.
              </p>
            </section>

            <section className="space-y-2">
              <h2 className="font-display text-lg font-bold text-[var(--text-primary)]">
                2. Derecho de retracto y excepciones claras
              </h2>
              <p>
                Los filamentos sellados al vacío, boquillas y camas PEI sin abrir pueden devolverse
                dentro de los primeros <strong>8 días hábiles</strong>. Las piezas impresas a medida
                según fotos o archivos específicos del cliente no aplican para devolución por cambio
                de opinión una vez iniciada la fabricación, salvo defecto de calidad.
              </p>
            </section>

            <section className="space-y-2">
              <h2 className="font-display text-lg font-bold text-[var(--text-primary)]">
                3. Retiro en Desamparados y envíos con Correos de CR
              </h2>
              <p>
                Podés retirar gratis (`₡0`) en nuestro taller en Desamparados de lunes a sábado
                (9:00 a. m. – 6:00 p. m.) o recibir en todo el país mediante Correos de Costa Rica
                con número de guía rastreable (`1–2` días hábiles en GAM, `2–3` días hábiles fuera
                del GAM).
              </p>
            </section>
          </>
        )}
      </article>
    </main>
  );
}
