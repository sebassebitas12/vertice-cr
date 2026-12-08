import { lazy, Suspense, useEffect } from 'react';
import { BrowserRouter, Navigate, Route, Routes, useLocation } from 'react-router-dom';
import Navbar from './components/layout/Navbar';
import Footer from './components/layout/Footer';
import CartDrawer from './components/shop/CartDrawer';
import ErrorBoundary from './components/ui/ErrorBoundary';
import ScreenBackdrop, { type BackdropVariant } from './components/ui/ScreenBackdrop';
import VoiceReaderOverlay from './components/ui/VoiceReaderOverlay';
import { AuthProvider } from './context/AuthContext';
import { CartProvider, useCart } from './context/CartContext';
import { PreferencesProvider } from './context/PreferencesContext';
import ComingNextPage from './pages/ComingNextPage';

const HomePage = lazy(() => import('./pages/HomePage'));
const ShopPage = lazy(() => import('./pages/ShopPage'));
const ProductDetailPage = lazy(() => import('./pages/ProductDetailPage'));
const QuotePage = lazy(() => import('./pages/QuotePage'));
const CartPage = lazy(() => import('./pages/CartPage'));
const CheckoutPage = lazy(() => import('./pages/CheckoutPage'));
const AuthPage = lazy(() => import('./pages/AuthPage'));
const LegalPage = lazy(() => import('./pages/LegalPage'));
const MyOrdersPage = lazy(() => import('./pages/MyOrdersPage'));
const MyProfilePage = lazy(() => import('./pages/MyProfilePage'));
const AdminHomeOrdersPage = lazy(() => import('./pages/admin/AdminHomeOrdersPage'));
const AdminQuotesPage = lazy(() => import('./pages/admin/AdminQuotesPage'));
const AdminCatalogPage = lazy(() => import('./pages/admin/AdminCatalogPage'));
const AdminUpcomingModulePage = lazy(() => import('./pages/admin/AdminUpcomingModulePage'));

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

function CartToast() {
  const { toastMessage } = useCart();
  if (!toastMessage) return null;
  return (
    <div
      role="status"
      aria-live="polite"
      className="fixed bottom-20 right-4 z-50 rounded-full bg-[var(--bg-elevated)] px-5 py-2.5 text-xs font-semibold text-[var(--text-primary)] shadow-[var(--shadow-soft)] md:bottom-6"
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
              <Route path="/panel" element={<AdminHomeOrdersPage mode="overview" />} />
              <Route path="/panel/pedidos" element={<AdminHomeOrdersPage mode="orders" />} />
              <Route path="/panel/cotizaciones" element={<AdminQuotesPage />} />
              <Route path="/panel/catalogo" element={<AdminCatalogPage />} />
              <Route
                path="/panel/proveedores"
                element={
                  <AdminUpcomingModulePage
                    title="Proveedores y facturas"
                    phaseLabel="Fase 3 · Próxima entrega"
                    description="Aquí se integrará el lector de Factura Electrónica Hacienda CR v4.4 y fotos con Elena (AG-04) para sumar compras directo a bodega."
                  />
                }
              />
              <Route
                path="/panel/reportes"
                element={
                  <AdminUpcomingModulePage
                    title="Costos y reportes"
                    phaseLabel="Fase 3 · Próxima entrega"
                    description="Aquí se integrarán las gráficas de ventas, IVA 13 %, margen por categoría, exportaciones CSV/PDF y el análisis de Valeria (AG-06)."
                  />
                }
              />
              <Route
                path="/panel/campanas"
                element={
                  <AdminUpcomingModulePage
                    title="Campañas y cupones"
                    phaseLabel="Fase 3 · Próxima entrega"
                    description="Aquí se gestionarán campañas con rastreo UTM, cupones de tienda y la ficha lista para Meta Ads con Lucas (AG-07)."
                  />
                }
              />
              <Route
                path="/panel/agentes"
                element={
                  <AdminUpcomingModulePage
                    title="IA y Seguridad"
                    phaseLabel="Fase 4 · Próxima entrega"
                    description="Aquí vivirán el control del equipo completo de 8 agentes IA, el presupuesto mensual y el escudo activo de Dante (AG-08)."
                  />
                }
              />
              <Route
                path="/panel/configuracion"
                element={
                  <AdminUpcomingModulePage
                    title="Configuración del taller"
                    phaseLabel="Fase 4 · Próxima entrega"
                    description="Aquí se ajustarán tarifas 3D, datos SINPE, envíos Correos CR, invitaciones de equipo y correos automáticos."
                  />
                }
              />
              <Route
                path="/panel/auditoria"
                element={
                  <AdminUpcomingModulePage
                    title="Auditoría inmutable"
                    phaseLabel="Fase 4 · Próxima entrega"
                    description="Aquí se consultará el historial de solo lectura OWASP A09, bloqueos de seguridad y reenvío de webhooks."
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
                  <ComingNextPage
                    blockLabel="Vértice CR"
                    title="Página no encontrada"
                    description="La ruta que abriste no existe en la tienda."
                  />
                }
              />
            </Routes>
          </Suspense>
        </ErrorBoundary>
        </div>
      </div>
      <Footer />
      <CartDrawer />
      <VoiceReaderOverlay />
      <CartToast />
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
