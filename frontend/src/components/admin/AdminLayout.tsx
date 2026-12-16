import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { Link, NavLink, useLocation } from 'react-router-dom';
import {
  ArrowLeft,
  BarChart3,
  Bot,
  Boxes,
  ChevronsLeft,
  ChevronsRight,
  ClipboardList,
  FileSpreadsheet,
  LayoutDashboard,
  Lock,
  Megaphone,
  Menu,
  Moon,
  Package,
  Settings,
  ShieldCheck,
  Sun,
  X,
} from 'lucide-react';
import { fetchDashboardSummary } from '../../api/adminApi';
import AdminScreenBackdrop, { resolveAdminBackdrop } from './AdminScreenBackdrop';
import { useAuth } from '../../context/AuthContext';
import { usePreferences } from '../../context/PreferencesContext';
import { getInitials } from '../../utils/format';

interface AdminLayoutProps {
  title: string;
  headerCenter?: ReactNode;
  headerRight?: ReactNode;
  children: ReactNode;
}

interface NavItem {
  to: string;
  label: string;
  shortLabel?: string;
  icon: typeof LayoutDashboard;
  roles: Array<'taller' | 'admin' | 'auditor'>;
  badgeKey?: 'sinpe' | 'quotes';
  end?: boolean;
}

const GROUP_WORKSHOP: NavItem[] = [
  { to: '/panel', label: 'Inicio', shortLabel: 'Inicio', icon: LayoutDashboard, roles: ['taller', 'admin'], end: true },
  { to: '/panel/pedidos', label: 'Pedidos y pagos', shortLabel: 'Pedidos', icon: Package, roles: ['taller', 'admin'], badgeKey: 'sinpe' },
  { to: '/panel/cotizaciones', label: 'Cotizaciones', shortLabel: 'Cotizar', icon: ClipboardList, roles: ['taller', 'admin'], badgeKey: 'quotes' },
  { to: '/panel/catalogo', label: 'Catálogo e inventario', shortLabel: 'Stock', icon: Boxes, roles: ['taller', 'admin'] },
  { to: '/panel/proveedores', label: 'Proveedores y facturas', icon: FileSpreadsheet, roles: ['taller', 'admin'] },
];

const GROUP_FINANCE: NavItem[] = [
  { to: '/panel/reportes', label: 'Costos y reportes', icon: BarChart3, roles: ['admin'] },
  { to: '/panel/campanas', label: 'Campañas', icon: Megaphone, roles: ['admin'] },
  { to: '/panel/agentes', label: 'IA y Seguridad', icon: Bot, roles: ['admin', 'auditor'] },
];

const GROUP_SYSTEM: NavItem[] = [
  { to: '/panel/auditoria', label: 'Auditoría', icon: ShieldCheck, roles: ['admin', 'auditor'] },
  { to: '/panel/configuracion', label: 'Configuración', icon: Settings, roles: ['admin'] },
];

export default function AdminLayout({
  title,
  headerCenter,
  headerRight,
  children,
}: AdminLayoutProps) {
  const { user, loading } = useAuth();
  const { resolvedTheme, setTheme } = usePreferences();
  const { pathname } = useLocation();
  const [collapsed, setCollapsed] = useState(() => {
    try {
      return localStorage.getItem('vertice.admin.sidebarCollapsed') === 'true';
    } catch {
      return false;
    }
  });
  const toggleSidebar = () => {
    const next = !collapsed;
    setCollapsed(next);
    try {
      localStorage.setItem('vertice.admin.sidebarCollapsed', String(next));
    } catch {
      // La barra sigue respondiendo si el navegador bloquea el almacenamiento.
    }
  };
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [badges, setBadges] = useState<{ sinpe: number; quotes: number }>({
    sinpe: 0,
    quotes: 0,
  });

  const userRoles = useMemo(() => user?.roles || [], [user]);
  const isAdmin = userRoles.includes('admin');
  const isTaller = userRoles.includes('taller');
  const isAuditor = userRoles.includes('auditor');
  const canAccessPanel = isAdmin || isTaller || isAuditor;

  const roleLabel = isAdmin
    ? 'Admin · Taller'
    : isTaller
    ? 'Operador Taller'
    : isAuditor
    ? 'Auditor (lectura)'
    : 'Cliente';

  useEffect(() => {
    setMobileMenuOpen(false);
  }, [pathname]);

  useEffect(() => {
    if (!mobileMenuOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setMobileMenuOpen(false);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [mobileMenuOpen]);

  useEffect(() => {
    if (!canAccessPanel || (!isAdmin && !isTaller)) return;
    let active = true;
    fetchDashboardSummary('7d')
      .then((res) => {
        if (!active) return;
        setBadges({
          sinpe: res.kpis.shopSinpePendingCount || 0,
          quotes: (res.kpis.quotesPendingCount || 0) + (res.kpis.quoteSinpePendingCount || 0),
        });
      })
      .catch(() => {
        // Silencioso en el shell para no interrumpir la vista actual.
      });
    return () => {
      active = false;
    };
  }, [canAccessPanel, isAdmin, isTaller, pathname]);

  if (loading) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-[var(--bg-canvas)] p-6">
        <div className="matte-card h-56 w-full max-w-3xl animate-pulse rounded-2xl" />
      </div>
    );
  }

  if (!user || !canAccessPanel) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-[var(--bg-canvas)] px-4 py-12">
        <section className="matte-card max-w-lg rounded-2xl p-8 text-center">
          <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-full bg-[var(--accent-soft)] text-[var(--accent)]">
            <Lock className="h-5 w-5" />
          </div>
          <h1 className="mt-4 text-2xl font-bold text-[var(--text-primary)]">
            Acceso restringido al equipo
          </h1>
          <p className="mt-2 text-sm text-[var(--text-secondary)]">
            Esta zona interna requiere una cuenta con permiso de taller, administración o auditoría.
          </p>
          <div className="mt-6 flex flex-wrap justify-center gap-3">
            {!user && (
              <Link to="/acceso" className="btn-accent rounded-full px-5 py-2.5 text-sm font-semibold">
                Iniciar sesión
              </Link>
            )}
            <Link to="/tienda" className="btn-ghost rounded-full px-5 py-2.5 text-sm font-semibold">
              Volver a la tienda
            </Link>
          </div>
        </section>
      </div>
    );
  }

  const filterByRole = (items: NavItem[]) =>
    items.filter((item) => item.roles.some((r) => userRoles.includes(r)));

  const workshopNav = filterByRole(GROUP_WORKSHOP);
  const financeNav = filterByRole(GROUP_FINANCE);
  const systemNav = filterByRole(GROUP_SYSTEM);

  const mobileNav = workshopNav.slice(0, 4);

  const toggleTheme = () => {
    setTheme(resolvedTheme === 'dark' ? 'light' : 'dark');
  };

  const renderNavLink = (item: NavItem) => {
    const Icon = item.icon;
    const badgeCount =
      item.badgeKey === 'sinpe'
        ? badges.sinpe
        : item.badgeKey === 'quotes'
        ? badges.quotes
        : 0;

    return (
      <NavLink
        key={item.to}
        to={item.to}
        end={item.end}
        aria-label={item.label}
        title={collapsed ? item.label : undefined}
        className={({ isActive }) =>
          `group flex items-center justify-between gap-2.5 rounded-xl px-3 py-2.5 text-sm font-medium transition focus-visible:ring-2 focus-visible:ring-[var(--accent)] ${
            isActive
              ? 'border border-[var(--accent)]/40 bg-[var(--accent-soft)] font-semibold text-[var(--text-primary)]'
              : 'border border-transparent text-[var(--text-secondary)] hover:bg-[var(--bg-surface-hover)] hover:text-[var(--text-primary)]'
          }`
        }
      >
        {({ isActive }) => (
          <>
            <span className="relative flex min-w-0 items-center gap-2.5">
              <span className="relative shrink-0">
                <Icon
                  className={`h-4 w-4 ${
                    isActive
                      ? 'text-[var(--accent)]'
                      : 'text-[var(--text-secondary)] group-hover:text-[var(--text-primary)]'
                  }`}
                />
                {collapsed && badgeCount > 0 && (
                  <span
                    aria-label={`${badgeCount} pendientes`}
                    className="absolute -right-1 -top-1 h-2 w-2 rounded-full bg-[var(--accent)] ring-2 ring-[var(--bg-surface)]"
                  />
                )}
              </span>
              {!collapsed && <span className="truncate">{item.label}</span>}
            </span>
            {!collapsed && badgeCount > 0 && (
              <span
                className={`inline-flex min-w-[20px] items-center justify-center rounded-full px-1.5 py-0.5 text-[11px] font-bold ${
                  isActive
                    ? 'bg-[var(--accent)] text-white'
                    : 'bg-[var(--bg-elevated)] text-[var(--text-primary)] border border-[var(--hairline)]'
                }`}
              >
                {badgeCount}
              </span>
            )}
          </>
        )}
      </NavLink>
    );
  };

  return (
    <div className="admin-shell isolate flex min-h-screen bg-[var(--bg-canvas)] text-[var(--text-primary)]">
      {/* Sidebar escritorio (estándar Shopify Admin / MedusaJS · 244px <-> 68px, siempre fijo a 100vh) */}
      <aside
        aria-label="Menú del panel interno"
        className={`hidden lg:sticky lg:top-0 lg:flex lg:h-screen lg:flex-col lg:shrink-0 border-r border-[var(--hairline)] bg-[var(--bg-surface)] transition-[width] duration-200 ${
          collapsed ? 'w-[68px]' : 'w-[244px]'
        }`}
      >
        <div className="flex h-16 items-center justify-between border-b border-[var(--hairline)] px-3.5">
          <Link to="/" title="Volver a la tienda pública" className="flex items-center gap-2 overflow-hidden">
            {collapsed ? (
              <img
                src="/brand/vertice-isotipo-v-flat.png"
                alt="Vértice CR"
                className="h-7 w-7 object-contain"
              />
            ) : (
              <img
                src={
                  resolvedTheme === 'light'
                    ? '/brand/vertice-logo-light.png'
                    : '/brand/vertice-logo-flat.png'
                }
                alt="Vértice CR"
                className="h-7 w-auto object-contain"
              />
            )}
          </Link>
          <button
            type="button"
            onClick={toggleSidebar}
            aria-expanded={!collapsed}
            aria-label={collapsed ? 'Expandir menú lateral' : 'Contraer menú lateral'}
            className="flex h-7 w-7 items-center justify-center rounded-lg border border-[var(--hairline)] bg-[var(--bg-elevated)] text-[var(--text-muted)] transition hover:text-[var(--text-primary)]"
          >
            {collapsed ? (
              <ChevronsRight className="h-4 w-4" />
            ) : (
              <ChevronsLeft className="h-4 w-4" />
            )}
          </button>
        </div>

        <nav aria-label="Secciones del panel" className="flex-1 space-y-5 overflow-y-auto px-2.5 py-4">
          {workshopNav.length > 0 && (
            <div className="space-y-1">
              {!collapsed && (
                <p className="px-3 pb-1 text-[10px] font-semibold uppercase tracking-[0.14em] text-[var(--text-muted)]">
                  Tienda y taller
                </p>
              )}
              {workshopNav.map(renderNavLink)}
            </div>
          )}

          {financeNav.length > 0 && (
            <div className="space-y-1">
              {!collapsed && (
                <p className="px-3 pb-1 text-[10px] font-semibold uppercase tracking-[0.14em] text-[var(--text-muted)]">
                  Finanzas y crecimiento
                </p>
              )}
              {financeNav.map(renderNavLink)}
            </div>
          )}

          {systemNav.length > 0 && (
            <div className="space-y-1 border-t border-[var(--hairline)] pt-4">
              {systemNav.map(renderNavLink)}
            </div>
          )}
        </nav>

        <div className="border-t border-[var(--hairline)] p-2.5 space-y-2">
          <div
            className={`flex items-center gap-2.5 rounded-xl border border-[var(--hairline)] bg-[var(--bg-elevated)] p-2 ${
              collapsed ? 'justify-center' : ''
            }`}
          >
            <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-[var(--accent-soft)] text-xs font-bold text-[var(--accent)]">
              {getInitials(user.fullName)}
            </div>
            {!collapsed && (
              <div className="min-w-0 flex-1">
                <p className="truncate text-xs font-semibold text-[var(--text-primary)]">
                  {user.fullName}
                </p>
                <p className="truncate text-[11px] text-[var(--text-muted)]">{roleLabel}</p>
              </div>
            )}
            {!collapsed && (
              <button
                type="button"
                onClick={toggleTheme}
                aria-label="Cambiar tema claro u oscuro"
                className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg text-[var(--text-muted)] hover:bg-[var(--bg-surface-hover)] hover:text-[var(--text-primary)]"
              >
                {resolvedTheme === 'dark' ? (
                  <Sun className="h-3.5 w-3.5" />
                ) : (
                  <Moon className="h-3.5 w-3.5" />
                )}
              </button>
            )}
          </div>

          {collapsed && (
            <button
              type="button"
              onClick={toggleTheme}
              title="Cambiar tema claro u oscuro"
              aria-label="Cambiar tema claro u oscuro"
              className="flex w-full items-center justify-center rounded-xl border border-[var(--hairline)] bg-[var(--bg-elevated)] py-2 text-[var(--text-secondary)] transition hover:border-[var(--accent)]/50 hover:text-[var(--text-primary)]"
            >
              {resolvedTheme === 'dark' ? (
                <Sun className="h-3.5 w-3.5" />
              ) : (
                <Moon className="h-3.5 w-3.5" />
              )}
            </button>
          )}

          <Link
            to="/"
            title="Volver a la tienda pública"
            className={`flex items-center gap-2 rounded-xl border border-[var(--hairline)] bg-[var(--bg-canvas)] px-3 py-2 text-xs font-semibold text-[var(--text-secondary)] transition hover:border-[var(--accent)]/50 hover:text-[var(--text-primary)] ${
              collapsed ? 'justify-center px-2' : ''
            }`}
          >
            <ArrowLeft className="h-3.5 w-3.5 shrink-0 text-[var(--accent)]" />
            {!collapsed && <span>Volver a la tienda</span>}
          </Link>
        </div>
      </aside>

      {/* Columna principal */}
      <div className="relative flex min-w-0 flex-1 flex-col overflow-x-clip">
        <AdminScreenBackdrop kind={resolveAdminBackdrop(pathname)} />
        {/* Barra superior móvil */}
        <div className="relative z-20 flex items-center justify-between border-b border-[var(--hairline)] bg-[var(--bg-surface)] px-4 py-3 lg:hidden">
          <div className="flex items-center gap-2.5">
            <button
              type="button"
              onClick={() => setMobileMenuOpen(true)}
              aria-label="Abrir menú completo del panel"
              className="flex h-8 w-8 items-center justify-center rounded-lg border border-[var(--hairline)] bg-[var(--bg-elevated)] text-[var(--text-primary)]"
            >
              <Menu className="h-4 w-4" />
            </button>
            <Link to="/" title="Volver a la tienda pública" className="flex items-center gap-2">
              <img
                src={
                  resolvedTheme === 'light'
                    ? '/brand/vertice-logo-light.png'
                    : '/brand/vertice-logo-flat.png'
                }
                alt="Vértice CR"
                className="h-6 w-auto object-contain"
              />
            </Link>
          </div>
          <div className="flex items-center gap-2">
            <span className="hidden rounded-full border border-[var(--hairline)] bg-[var(--bg-elevated)] px-2.5 py-1 text-[11px] font-medium text-[var(--text-secondary)] sm:inline-flex">
              {roleLabel}
            </span>
            <button
              type="button"
              onClick={toggleTheme}
              aria-label="Cambiar tema"
              className="flex h-8 w-8 items-center justify-center rounded-full border border-[var(--hairline)] bg-[var(--bg-elevated)] text-[var(--text-secondary)]"
            >
              {resolvedTheme === 'dark' ? (
                <Sun className="h-4 w-4" />
              ) : (
                <Moon className="h-4 w-4" />
              )}
            </button>
            <Link
              to="/"
              aria-label="Ir a la tienda"
              className="rounded-full border border-[var(--hairline)] bg-[var(--bg-elevated)] px-2.5 py-1 text-[11px] font-medium text-[var(--text-secondary)]"
            >
              Tienda
            </Link>
          </div>
        </div>

        {/* Menú lateral deslizable móvil (acceso a todas las pantallas según rol) */}
        {mobileMenuOpen && (
          <div
            className="fixed inset-0 z-50 flex bg-black/60 backdrop-blur-xs lg:hidden"
            onClick={() => setMobileMenuOpen(false)}
          >
            <aside
              role="dialog"
              aria-modal="true"
              aria-label="Menú completo del panel"
              className="flex h-full w-72 max-w-[85vw] flex-col border-r border-[var(--hairline)] bg-[var(--bg-surface)] shadow-2xl"
              onClick={(e) => e.stopPropagation()}
            >
              <div className="flex h-14 items-center justify-between border-b border-[var(--hairline)] px-4">
                <span className="text-xs font-bold uppercase tracking-wider text-[var(--text-muted)]">
                  Panel · {roleLabel}
                </span>
                <button
                  type="button"
                  onClick={() => setMobileMenuOpen(false)}
                  aria-label="Cerrar menú"
                  className="flex h-8 w-8 items-center justify-center rounded-lg border border-[var(--hairline)] text-[var(--text-muted)]"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>
              <nav className="flex-1 space-y-5 overflow-y-auto px-3 py-4">
                {workshopNav.length > 0 && (
                  <div className="space-y-1">
                    <p className="px-3 pb-1 text-[10px] font-semibold uppercase tracking-[0.14em] text-[var(--text-muted)]">
                      Tienda y taller
                    </p>
                    {workshopNav.map((item) => {
                      const Icon = item.icon;
                      return (
                        <NavLink
                          key={item.to}
                          to={item.to}
                          end={item.end}
                          className={({ isActive }) =>
                            `flex items-center gap-2.5 rounded-xl px-3 py-2 text-xs font-medium ${
                              isActive
                                ? 'bg-[var(--accent-soft)] text-[var(--accent)] font-semibold'
                                : 'text-[var(--text-secondary)] hover:bg-[var(--bg-surface-hover)]'
                            }`
                          }
                        >
                          <Icon className="h-4 w-4 shrink-0" />
                          <span>{item.label}</span>
                        </NavLink>
                      );
                    })}
                  </div>
                )}
                {financeNav.length > 0 && (
                  <div className="space-y-1">
                    <p className="px-3 pb-1 text-[10px] font-semibold uppercase tracking-[0.14em] text-[var(--text-muted)]">
                      Finanzas y crecimiento
                    </p>
                    {financeNav.map((item) => {
                      const Icon = item.icon;
                      return (
                        <NavLink
                          key={item.to}
                          to={item.to}
                          end={item.end}
                          className={({ isActive }) =>
                            `flex items-center gap-2.5 rounded-xl px-3 py-2 text-xs font-medium ${
                              isActive
                                ? 'bg-[var(--accent-soft)] text-[var(--accent)] font-semibold'
                                : 'text-[var(--text-secondary)] hover:bg-[var(--bg-surface-hover)]'
                            }`
                          }
                        >
                          <Icon className="h-4 w-4 shrink-0" />
                          <span>{item.label}</span>
                        </NavLink>
                      );
                    })}
                  </div>
                )}
                {systemNav.length > 0 && (
                  <div className="space-y-1 border-t border-[var(--hairline)] pt-4">
                    {systemNav.map((item) => {
                      const Icon = item.icon;
                      return (
                        <NavLink
                          key={item.to}
                          to={item.to}
                          end={item.end}
                          className={({ isActive }) =>
                            `flex items-center gap-2.5 rounded-xl px-3 py-2 text-xs font-medium ${
                              isActive
                                ? 'bg-[var(--accent-soft)] text-[var(--accent)] font-semibold'
                                : 'text-[var(--text-secondary)] hover:bg-[var(--bg-surface-hover)]'
                            }`
                          }
                        >
                          <Icon className="h-4 w-4 shrink-0" />
                          <span>{item.label}</span>
                        </NavLink>
                      );
                    })}
                  </div>
                )}
              </nav>
              <div className="border-t border-[var(--hairline)] p-3">
                <Link
                  to="/"
                  className="flex items-center justify-center gap-2 rounded-xl border border-[var(--hairline)] bg-[var(--bg-canvas)] px-3 py-2 text-xs font-semibold text-[var(--text-primary)]"
                >
                  <ArrowLeft className="h-3.5 w-3.5 text-[var(--accent)]" />
                  Volver a la tienda
                </Link>
              </div>
            </aside>
          </div>
        )}

        {/* Encabezado contextual de pantalla */}
        <header className="sticky top-0 z-20 border-b border-[var(--hairline)] bg-[var(--bg-canvas)]">
          <div className="mx-auto flex max-w-[1440px] flex-wrap items-center justify-between gap-2.5 px-3.5 py-3 sm:gap-3 sm:px-6 sm:py-3.5">
            <div className="flex min-w-0 max-w-full flex-wrap items-center gap-2.5 sm:gap-3">
              <h1 className="text-base font-bold tracking-tight text-[var(--text-primary)] sm:text-xl">
                {title}
              </h1>
              {headerCenter && (
                <div className="max-w-full overflow-x-auto pb-0.5 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
                  {headerCenter}
                </div>
              )}
            </div>
            {headerRight && (
              <div className="flex max-w-full flex-wrap items-center gap-2">{headerRight}</div>
            )}
          </div>
        </header>

        {/* Contenido principal */}
        <main className="relative mx-auto w-full max-w-[1440px] flex-1 px-3.5 py-4 pb-24 sm:px-6 sm:py-5 lg:pb-8">
          {children}
        </main>
      </div>

      {/* Barra inferior móvil (4 acciones principales de planta) */}
      {mobileNav.length > 0 && (
        <nav
          aria-label="Navegación rápida móvil"
          className="fixed inset-x-0 bottom-0 z-30 border-t border-[var(--hairline)] bg-[var(--bg-surface)] lg:hidden"
        >
          <div className="grid grid-cols-4 px-2 py-1.5">
            {mobileNav.map((item) => {
              const Icon = item.icon;
              const badgeCount =
                item.badgeKey === 'sinpe'
                  ? badges.sinpe
                  : item.badgeKey === 'quotes'
                  ? badges.quotes
                  : 0;
              return (
                <NavLink
                  key={item.to}
                  to={item.to}
                  end={item.end}
                  className={({ isActive }) =>
                    `relative flex flex-col items-center justify-center gap-1 rounded-xl py-1.5 text-[11px] font-medium transition ${
                      isActive ? 'bg-[var(--accent-soft)] text-[var(--accent)]' : 'text-[var(--text-secondary)]'
                    }`
                  }
                >
                  <span className="relative">
                    <Icon className="h-4 w-4" />
                    {badgeCount > 0 && (
                      <span className="absolute -right-2.5 -top-1.5 flex h-4 min-w-[16px] items-center justify-center rounded-full bg-[var(--accent)] px-1 text-[9px] font-bold text-white">
                        {badgeCount}
                      </span>
                    )}
                  </span>
                  <span>{item.shortLabel || item.label}</span>
                </NavLink>
              );
            })}
          </div>
        </nav>
      )}
    </div>
  );
}
