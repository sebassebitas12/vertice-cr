import { lazy, Suspense, useEffect } from 'react';
import { BrowserRouter, Route, Routes, useLocation } from 'react-router-dom';
import Navbar from './components/layout/Navbar';
import Footer from './components/layout/Footer';
import ErrorBoundary from './components/ui/ErrorBoundary';
import VoiceReaderOverlay from './components/ui/VoiceReaderOverlay';
import { AuthProvider } from './context/AuthContext';
import { CartProvider, useCart } from './context/CartContext';
import { PreferencesProvider } from './context/PreferencesContext';
import ComingNextPage from './pages/ComingNextPage';

const HomePage = lazy(() => import('./pages/HomePage'));
const ShopPage = lazy(() => import('./pages/ShopPage'));
const ProductDetailPage = lazy(() => import('./pages/ProductDetailPage'));
const QuotePage = lazy(() => import('./pages/QuotePage'));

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

function AppShell() {
  const { pathname } = useLocation();

  return (
    <div className="flex min-h-screen flex-col bg-[var(--bg-canvas)] text-[var(--text-primary)]">
      <ScrollToTop />
      <Navbar />
      <div className="flex-1">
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
              <Route
                path="/carrito"
                element={
                  <ComingNextPage
                    blockLabel="Bloque 3"
                    title="Carrito de compras"
                    description="Resumen de piezas e insumos elegidos con ajuste de cantidades y pase a pago. Se arma en el Bloque 3."
                  />
                }
              />
              <Route
                path="/checkout"
                element={
                  <ComingNextPage
                    blockLabel="Bloque 3"
                    title="Finalizar compra"
                    description="Pago con PayPal o SINPE Móvil, direcciones de envío en Costa Rica y generación de factura. Se arma en el Bloque 3."
                  />
                }
              />
              <Route
                path="/acceso"
                element={
                  <ComingNextPage
                    blockLabel="Bloque 3"
                    title="Acceso y registro"
                    description="Inicio de sesión seguro con contraseña, Google o verificación en dos pasos. Se arma en el Bloque 3."
                  />
                }
              />
              <Route
                path="/mis-pedidos"
                element={
                  <ComingNextPage
                    blockLabel="Bloque 3"
                    title="Mis pedidos y cotizaciones"
                    description="Seguimiento de pedidos, aprobación de presupuestos de taller y descarga de factura PDF. Se arma en el Bloque 3."
                  />
                }
              />
              <Route
                path="/mi-perfil"
                element={
                  <ComingNextPage
                    blockLabel="Bloque 3"
                    title="Mi perfil y privacidad"
                    description="Gestión de datos personales, direcciones de envío y exportación o eliminación de cuenta. Se arma en el Bloque 3."
                  />
                }
              />
              <Route
                path="/legal"
                element={
                  <ComingNextPage
                    blockLabel="Bloque 3"
                    title="Información legal y garantías"
                    description="Política de privacidad, términos de servicio y garantías de impresión en Costa Rica. Se arma en el Bloque 3."
                  />
                }
              />
              <Route
                path="/taller"
                element={
                  <ComingNextPage
                    blockLabel="Bloque 4"
                    title="Panel operativo del taller"
                    description="Gestión de colas de impresión, respuesta a cotizaciones e inventario de filamentos e insumos. Se arma en el Bloque 4."
                  />
                }
              />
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
      <Footer />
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
