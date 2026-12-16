import { CookieNotice, ConsentCenter } from './components/LegalControls';
import { Suspense, useEffect, type ReactElement } from 'react';
import { BrowserRouter, Link, Navigate, Route, Routes, useLocation } from 'react-router-dom';
import Navbar from './components/layout/Navbar';
import Footer from './components/layout/Footer';
import CartDrawer from './components/shop/CartDrawer';
import ShopChatbotWidget from './components/shop/ShopChatbotWidget';
import ErrorBoundary from './components/ui/ErrorBoundary';
import ScreenBackdrop, { type BackdropVariant } from './components/ui/ScreenBackdrop';
import VoiceReaderOverlay from './components/ui/VoiceReaderOverlay';
import { AuthProvider, useAuth } from './context/AuthContext';
import { CartProvider, useCart } from './context/CartContext';
import { PreferencesProvider } from './context/PreferencesContext';
import { lazyWithRetry } from './utils/lazyWithRetry';

const HomePage = lazyWithRetry(() => import('./pages/HomePage'));
const ShopPage = lazyWithRetry(() => import('./pages/ShopPage'));
const ProductDetailPage = lazyWithRetry(() => import('./pages/ProductDetailPage'));
const QuotePage = lazyWithRetry(() => import('./pages/QuotePage'));
const CartPage = lazyWithRetry(() => import('./pages/CartPage'));
const CheckoutPage = lazyWithRetry(() => import('./pages/CheckoutPage'));
const AuthPage = lazyWithRetry(() => import('./pages/AuthPage'));
const LegalPage = lazyWithRetry(() => import('./pages/LegalPage'));
const MyOrdersPage = lazyWithRetry(() => import('./pages/MyOrdersPage'));
const MyProfilePage = lazyWithRetry(() => import('./pages/MyProfilePage'));
const AdminHomeOrdersPage = lazyWithRetry(() => import('./pages/admin/AdminHomeOrdersPage'));
const AdminQuotesPage = lazyWithRetry(() => import('./pages/admin/AdminQuotesPage'));
const AdminCatalogPage = lazyWithRetry(() => import('./pages/admin/AdminCatalogPage'));
const AdminSuppliersPage = lazyWithRetry(() => import('./pages/admin/AdminSuppliersPage'));
const AdminReportsPage = lazyWithRetry(() => import('./pages/admin/AdminReportsPage'));
const AdminCampaignsPage = lazyWithRetry(() => import('./pages/admin/AdminCampaignsPage'));
const AdminAgentsPage = lazyWithRetry(() => import('./pages/admin/AdminAgentsPage'));
const AdminSettingsPage = lazyWithRetry(() => import('./pages/admin/AdminSettingsPage'));
const AdminAuditPage = lazyWithRetry(() => import('./pages/admin/AdminAuditPage'));

function ScrollToTop() {
  const { pathname } = useLocation();
  useEffect(() => {
    window.scrollTo({ top: 0, behavior: 'instant' as ScrollBehavior });
  }, [pathname]);
  return null;
}

function PageFallback() {
  return (
    <main className="mx-auto max-w-6xl px-4 py-10 sm:px-6">
      <div className="matte-card h-80 rounded-2xl animate-pulse" />
    </main>
  );
}

function AdminRouteGuard({
  allowedRoles,
  element,
}: {
  allowedRoles: Array<'admin' | 'taller' | 'auditor'>;
  element: ReactElement;
}) {
  const { user, loading } = useAuth();
  if (loading) return <PageFallback />;
  if (!user) return element; // AdminLayout muestra acceso restringido con botón de login
  const roles = user.roles || [];
  const isStaff = roles.some((r) => r === 'admin' || r === 'taller' || r === 'auditor');
  if (!isStaff) return element; // AdminLayout muestra pantalla de acceso restringido
  const hasPermission = allowedRoles.some((r) => roles.includes(r));
  if (hasPermission) return element;
  const fallback =
    roles.includes('auditor') && !roles.includes('taller') && !roles.includes('admin')
      ? '/panel/auditoria'
      : '/panel';
  return <Navigate to={fallback} replace />;
}

function SessionExpiredBanner() {
  const { sessionExpiredNotice, dismissSessionExpiredNotice } = useAuth();
  if (!sessionExpiredNotice) return null;
  return (
    <div
      role="status"
      className="fixed bottom-20 left-4 z-50 flex items-center gap-3 rounded-xl border border-amber-500/40 bg-[var(--bg-elevated)] px-4 py-2.5 text-xs font-medium text-[var(--text-primary)] shadow-[var(--shadow-soft)] md:bottom-6"
    >
      <span>{sessionExpiredNotice}</span>
      <Link
        to="/acceso"
        onClick={dismissSessionExpiredNotice}
        className="font-semibold text-[var(--accent)] hover:underline"
      >
        Entrar
      </Link>
      <button
        type="button"
        onClick={dismissSessionExpiredNotice}
        className="text-[var(--text-muted)] hover:text-[var(--text-primary)] cursor-pointer"
        aria-label="Cerrar aviso"
      >
        ×
      </button>
    </div>
  );
}

function CartToast() {
  const { toastMessage } = useCart();
  if (!toastMessage) return null;
  return (
    <div
      role="status"
      aria-live="polite"
      className="fixed top-20 right-4 z-50 rounded-full bg-[var(--bg-elevated)] px-5 py-2.5 text-xs font-semibold text-[var(--text-primary)] shadow-[var(--shadow-soft)]"
    >
      {toastMessage}
    </div>
  );
}

function resolveBackdropVariant(pathname: string): BackdropVariant {
  if (pathname === '/') return 'portada';
  if (pathname.startsWith('/tienda')) return 'tienda';
  if (pathname.startsWith('/producto') || pathname.startsWith('/insumo')) return 'producto';
  if (pathname.startsWith('/cotizar')) return 'cotizar';
  if (pathname.startsWith('/carrito')) return 'carrito';
  if (pathname.startsWith('/checkout')) return 'checkout';
  if (
    pathname.startsWith('/legal') ||
    pathname.startsWith('/privacidad') ||
    pathname.startsWith('/terminos') ||
    pathname.startsWith('/garantias') ||
    pathname.startsWith('/cookies')
  ) {
    return 'legal';
  }
  if (pathname.startsWith('/acceso')) return 'acceso';
  if (pathname.startsWith('/mis-pedidos') || pathname.startsWith('/cuenta/pedidos')) return 'pedidos';
  if (pathname.startsWith('/mi-perfil') || pathname.startsWith('/cuenta/perfil')) return 'perfil';
  if (pathname.startsWith('/taller') || pathname.startsWith('/panel')) return 'taller';
  return 'not-found';
}

function AppShell() {
  const { pathname } = useLocation();
  const isAdminPanel = pathname.startsWith('/panel');
  const backdropVariant = resolveBackdropVariant(pathname);

  if (isAdminPanel) {
    return (
      <div className="min-h-screen bg-[var(--bg-canvas)] text-[var(--text-primary)]">
        <ScrollToTop />
        <ErrorBoundary key={pathname}>
          <Suspense fallback={<PageFallback />}>
            <Routes>
              <Route
                path="/panel"
                element={
                  <AdminRouteGuard
                    allowedRoles={['taller', 'admin']}
                    element={<AdminHomeOrdersPage mode="overview" />}
                  />
                }
              />
              <Route
                path="/panel/pedidos"
                element={
                  <AdminRouteGuard
                    allowedRoles={['taller', 'admin']}
                    element={<AdminHomeOrdersPage mode="orders" />}
                  />
                }
              />
              <Route
                path="/panel/cotizaciones"
                element={
                  <AdminRouteGuard
                    allowedRoles={['taller', 'admin']}
                    element={<AdminQuotesPage />}
                  />
                }
              />
              <Route
                path="/panel/catalogo"
                element={
                  <AdminRouteGuard
                    allowedRoles={['taller', 'admin']}
                    element={<AdminCatalogPage />}
                  />
                }
              />
              <Route
                path="/panel/proveedores"
                element={
                  <AdminRouteGuard
                    allowedRoles={['taller', 'admin']}
                    element={<AdminSuppliersPage />}
                  />
                }
              />
              <Route
                path="/panel/reportes"
                element={
                  <AdminRouteGuard
                    allowedRoles={['admin']}
                    element={<AdminReportsPage />}
                  />
                }
              />
              <Route
                path="/panel/campanas"
                element={
                  <AdminRouteGuard
                    allowedRoles={['admin']}
                    element={<AdminCampaignsPage />}
                  />
                }
              />
              <Route
                path="/panel/agentes"
                element={
                  <AdminRouteGuard
                    allowedRoles={['admin', 'auditor']}
                    element={<AdminAgentsPage />}
                  />
                }
              />
              <Route
                path="/panel/configuracion"
                element={
                  <AdminRouteGuard
                    allowedRoles={['admin']}
                    element={<AdminSettingsPage />}
                  />
                }
              />
              <Route
                path="/panel/auditoria"
                element={
                  <AdminRouteGuard
                    allowedRoles={['admin', 'auditor']}
                    element={<AdminAuditPage />}
                  />
                }
              />
              <Route path="/panel/*" element={<Navigate to="/panel" replace />} />
            </Routes>
          </Suspense>
        </ErrorBoundary>
      </div>
    );
  }

  return (
    <div className="flex min-h-screen flex-col bg-[var(--bg-canvas)] text-[var(--text-primary)]">
      <a
        href="#main-content"
        className="sr-only focus:not-sr-only focus:fixed focus:left-4 focus:top-4 focus:z-[100] focus:rounded-lg focus:bg-[var(--accent)] focus:px-4 focus:py-2 focus:text-sm focus:font-semibold focus:text-white"
      >
        Ir al contenido
      </a>
      <ScrollToTop />
      <Navbar />
      <div id="main-content" className="relative flex-1 overflow-x-clip">
        <ScreenBackdrop variant={backdropVariant} animated={false} />
        <div className="relative z-10">
        <ErrorBoundary key={pathname}>
          <Suspense fallback={<PageFallback />}>
            <Routes>
              <Route path="/" element={<HomePage />} />
              <Route path="/tienda" element={<ShopPage />} />
              <Route
                path="/producto/:slug"
                element={<ProductDetailPage key="mode-product" mode="product" />}
              />
              <Route
                path="/insumo/:sku"
                element={<ProductDetailPage key="mode-supply" mode="supply" />}
              />
              <Route path="/cotizar" element={<QuotePage />} />
              <Route path="/carrito" element={<CartPage />} />
              <Route path="/checkout" element={<CheckoutPage />} />
              <Route path="/acceso" element={<AuthPage />} />
              <Route path="/mis-pedidos" element={<MyOrdersPage />} />
              <Route path="/cuenta/pedidos" element={<MyOrdersPage />} />
              <Route path="/mi-perfil" element={<MyProfilePage />} />
              <Route path="/cuenta/perfil" element={<MyProfilePage />} />
              <Route path="/legal" element={<LegalPage />} />
              <Route path="/privacidad" element={<LegalPage />} />
              <Route path="/terminos" element={<LegalPage />} />
              <Route path="/garantias" element={<LegalPage />} />
          <Route path="/cookies" element={<LegalPage />} />
              <Route path="/taller" element={<Navigate to="/panel" replace />} />
              <Route
                path="*"
                element={
                  <main className="mx-auto flex min-h-[60vh] max-w-xl flex-col items-center justify-center px-4 py-16 text-center">
                    <div className="matte-card w-full rounded-2xl p-8">
                      <p className="text-xs font-semibold uppercase tracking-[0.14em] text-[var(--accent)]">
                        Error 404 · Vértice CR
                      </p>
                      <h1 className="mt-2 font-display text-2xl font-bold text-[var(--text-primary)]">
                        Página no encontrada
                      </h1>
                      <p className="mt-2 text-sm text-[var(--text-secondary)]">
                        La ruta que abriste no existe en la tienda o fue movida.
                      </p>
                      <div className="mt-6 flex justify-center gap-3">
                        <Link
                          to="/tienda"
                          className="btn-accent rounded-full px-5 py-2.5 text-sm font-semibold"
                        >
                          Ir a la tienda
                        </Link>
                        <Link
                          to="/"
                          className="btn-ghost rounded-full px-5 py-2.5 text-sm font-semibold"
                        >
                          Inicio
                        </Link>
                      </div>
                    </div>
                  </main>
                }
              />
            </Routes>
          </Suspense>
        </ErrorBoundary>
        </div>
      </div>
      <Footer />
      <CookieNotice />
      <ConsentCenter />
      <CartDrawer />
      {backdropVariant !== 'perfil' && <ShopChatbotWidget />}
      <VoiceReaderOverlay />
      <CartToast />
      <SessionExpiredBanner />
    </div>
  );
}

export default function App() {
  return (
    <PreferencesProvider>
      <AuthProvider>
        <CartProvider>
          <BrowserRouter>
            <AppShell />
          </BrowserRouter>
        </CartProvider>
      </AuthProvider>
    </PreferencesProvider>
  );
}
