import { Link, useLocation } from 'react-router-dom';
import { useAuth } from '../../context/AuthContext';
import { usePreferences } from '../../context/PreferencesContext';

const MINIMAL_FOOTER_PREFIXES = [
  '/cotizar',
  '/checkout',
  '/acceso',
  '/legal',
  '/privacidad',
  '/terminos',
  '/garantias',
  '/cookies',
  '/mis-pedidos',
  '/mi-perfil',
  '/cuenta/pedidos',
  '/cuenta/perfil',
];

export default function Footer() {
  const { pathname } = useLocation();
  const { user } = useAuth();
  const { locale, resolvedTheme } = usePreferences();
  const isEs = locale === 'es';

  const isMinimal = MINIMAL_FOOTER_PREFIXES.some((prefix) => pathname.startsWith(prefix));
  const isStaff =
    Boolean(user?.roles?.includes('taller')) ||
    Boolean(user?.roles?.includes('admin')) ||
    Boolean(user?.roles?.includes('auditor'));

  if (isMinimal) {
    return (
      <footer className="relative z-10 mt-16 border-t border-[var(--hairline)] bg-[var(--bg-canvas)]/90 py-5 pb-24 backdrop-blur-xs md:py-6 md:pb-6">
        <div className="mx-auto flex max-w-6xl flex-col gap-2 px-4 text-[11px] text-[var(--text-muted)] sm:px-6 sm:text-xs md:flex-row md:items-center md:justify-between md:gap-4">
          <span className="truncate">
            © 2026 Vértice CR · Desamparados, San José, Costa Rica
          </span>
          <div className="flex flex-wrap items-center gap-x-3.5 gap-y-1 md:shrink-0 md:gap-x-5">
            <Link to="/privacidad" className="whitespace-nowrap hover:text-[var(--text-primary)]">
              {isEs ? 'Privacidad' : 'Privacy'}
            </Link>
            <Link to="/terminos" className="whitespace-nowrap hover:text-[var(--text-primary)]">
              {isEs ? 'Términos' : 'Terms'}
            </Link>
            <Link to="/garantias" className="whitespace-nowrap hover:text-[var(--text-primary)]">
              {isEs ? 'Garantías' : 'Warranties'}
            </Link>
            <Link to="/cookies" className="whitespace-nowrap hover:text-[var(--text-primary)]">
              Cookies
            </Link>
            <Link to="/tienda" className="whitespace-nowrap hover:text-[var(--text-primary)]">
              {isEs ? 'Tienda' : 'Store'}
            </Link>
          </div>
        </div>
      </footer>
    );
  }

  return (
    <footer className="relative z-10 mt-24 border-t border-[var(--hairline)] bg-[var(--bg-canvas)]/95 pt-14 pb-28 md:pb-10 overflow-hidden">
      <div className="mx-auto max-w-6xl px-4 sm:px-6">
        <div className="grid grid-cols-1 gap-10 sm:grid-cols-2 lg:grid-cols-4">
          <div className="space-y-4">
            <img
              src={resolvedTheme === 'light' ? '/brand/vertice-logo-light.png' : '/brand/vertice-logo-flat.png'}
              alt="Vértice CR"
              className="h-7 w-auto object-contain"
            />
            <p className="text-sm leading-relaxed text-[var(--text-secondary)]">
              {isEs
                ? 'Taller costarricense de impresión 3D FDM bajo pedido y tienda de filamentos e insumos con inventario real.'
                : 'Costa Rican on-demand 3D printing workshop and filament supply store with verified local stock.'}
            </p>
            <div className="space-y-1 text-xs text-[var(--text-muted)]">
              <p>Desamparados, San José · Retiro en taller y envíos a todo Costa Rica</p>
              <p>
                {isEs
                  ? 'Lunes a sábado · 9:00 a. m. – 6:00 p. m.'
                  : 'Monday to Saturday · 9:00 AM – 6:00 PM'}
              </p>
            </div>
          </div>

          <div>
            <h3 className="mb-4 text-sm font-semibold text-[var(--text-primary)]">
              {isEs ? 'Tienda' : 'Shop'}
            </h3>
            <ul className="space-y-2.5 text-sm text-[var(--text-secondary)]">
              <li>
                <Link to="/tienda?tipo=piezas" className="hover:text-[var(--accent)] transition">
                  {isEs ? 'Piezas 3D bajo pedido' : '3D printed parts'}
                </Link>
              </li>
              <li>
                <Link
                  to="/tienda?tipo=filamentos"
                  className="hover:text-[var(--accent)] transition"
                >
                  {isEs ? 'Filamentos 1.75 mm' : 'Filaments 1.75 mm'}
                </Link>
              </li>
              <li>
                <Link to="/tienda?tipo=insumos" className="hover:text-[var(--accent)] transition">
                  {isEs ? 'Boquillas, camas PEI y repuestos' : 'Nozzles, PEI sheets & parts'}
                </Link>
              </li>
              <li>
                <Link to="/cotizar" className="hover:text-[var(--accent)] transition">
                  {isEs ? 'Cotizar pieza a medida' : 'Request custom quote'}
                </Link>
              </li>
            </ul>
          </div>

          <div>
            <h3 className="mb-4 text-sm font-semibold text-[var(--text-primary)]">
              {isEs ? 'Ayuda y envíos' : 'Support & shipping'}
            </h3>
            <ul className="space-y-2.5 text-sm text-[var(--text-secondary)]">
              <li>
                <Link to="/tienda?tipo=filamentos" className="hover:text-[var(--accent)] transition">
                  {isEs ? 'Guía de materiales' : 'Materials guide'}
                </Link>
              </li>
              <li>
                <Link to="/cotizar" className="hover:text-[var(--accent)] transition">
                  {isEs ? 'Cómo tomar fotos con regla' : 'How to submit photo quotes'}
                </Link>
              </li>
              <li>
                <Link to="/garantias" className="hover:text-[var(--accent)] transition">
                  {isEs ? 'Envíos y retiro' : 'Shipping & pickup'}
                </Link>
              </li>
              {user && (
                <li>
                  <Link to="/mis-pedidos" className="hover:text-[var(--accent)] transition">
                    {isEs ? 'Mis pedidos y cotizaciones' : 'My orders & quotes'}
                  </Link>
                </li>
              )}
              {isStaff && (
                <li>
                  <Link to="/panel" className="hover:text-[var(--accent)] transition">
                    {isEs ? 'Panel operativo del taller' : 'Workshop operations'}
                  </Link>
                </li>
              )}
            </ul>
          </div>

          <div>
            <h3 className="mb-4 text-sm font-semibold text-[var(--text-primary)]">
              {isEs ? 'Legal' : 'Legal'}
            </h3>
            <ul className="space-y-2.5 text-sm text-[var(--text-secondary)]">
              <li>
                <Link to="/privacidad" className="hover:text-[var(--accent)] transition">
                  {isEs ? 'Política de privacidad' : 'Privacy policy'}
                </Link>
              </li>
              <li>
                <Link to="/terminos" className="hover:text-[var(--accent)] transition">
                  {isEs ? 'Términos y condiciones' : 'Terms of service'}
                </Link>
              </li>
              <li>
                <Link to="/garantias" className="hover:text-[var(--accent)] transition">
                  {isEs ? 'Garantías y devoluciones' : 'Warranty & returns'}
                </Link>
              </li>
              <li>
                <Link to="/cookies" className="hover:text-[var(--accent)] transition">
                  {isEs ? 'Política de cookies' : 'Cookie policy'}
                </Link>
              </li>
            </ul>
          </div>
        </div>

        <div
          aria-hidden="true"
          className="mt-12 select-none text-center font-display text-[clamp(3.6rem,14vw,9.5rem)] font-bold leading-none tracking-[0.18em] text-transparent"
          style={{
            WebkitTextStroke: '1px rgba(255, 106, 31, 0.20)',
          }}
        >
          VÉRTICE
        </div>

        <div className="mt-6 flex flex-wrap items-center justify-between gap-3 pt-4 border-t border-[var(--hairline)] text-xs text-[var(--text-muted)]">
          <span>© 2026 Vértice CR · Desamparados, Costa Rica</span>
          <span>PayPal · SINPE Móvil · Envíos en todo CR</span>
        </div>
      </div>
    </footer>
  );
}
