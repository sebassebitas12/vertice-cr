import { useEffect, useRef, useState } from 'react';
import { Link, useLocation } from 'react-router-dom';
import {
  Camera,
  ChevronDown,
  Contrast,
  EyeOff,
  Home,
  LogIn,
  LogOut,
  Package,
  ShoppingCart,
  SlidersHorizontal,
  Store,
  User,
  Volume2,
  Wrench,
} from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import { useCart } from '../../context/CartContext';
import { usePreferences, type ThemeMode } from '../../context/PreferencesContext';
import { getInitials } from '../../utils/format';

export default function Navbar() {
  const { pathname } = useLocation();
  const { user, signOut } = useAuth();
  const { totalCount, openDrawer } = useCart();
  const {
    theme,
    resolvedTheme,
    locale,
    fontScale,
    reducedMotion,
    highContrast,
    voiceMode,
    setTheme,
    setLocale,
    stepFontScale,
    toggleReducedMotion,
    toggleHighContrast,
    toggleVoiceMode,
  } = usePreferences();

  const [prefsOpen, setPrefsOpen] = useState(false);
  const [accountOpen, setAccountOpen] = useState(false);
  const rightAreaRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const handleOutside = (e: MouseEvent) => {
      if (rightAreaRef.current && !rightAreaRef.current.contains(e.target as Node)) {
        setPrefsOpen(false);
        setAccountOpen(false);
      }
    };
    document.addEventListener('mousedown', handleOutside);
    return () => document.removeEventListener('mousedown', handleOutside);
  }, []);

  const closeMenus = () => {
    setPrefsOpen(false);
    setAccountOpen(false);
  };

  const isEs = locale === 'es';
  const isStaff =
    Boolean(user?.roles?.includes('taller')) ||
    Boolean(user?.roles?.includes('admin')) ||
    Boolean(user?.roles?.includes('auditor'));

  const labels = {
    home: isEs ? 'Inicio' : 'Home',
    store: isEs ? 'Tienda' : 'Shop',
    quote: isEs ? 'Cotizar pieza' : 'Custom quote',
    quoteShort: isEs ? 'Cotizar' : 'Quote',
    signIn: isEs ? 'Iniciar sesión' : 'Sign in',
    signInShort: isEs ? 'Entrar' : 'Sign in',
    account: isEs ? 'Mi cuenta' : 'Account',
    orders: isEs ? 'Mis pedidos y cotizaciones' : 'My orders & quotes',
    profile: isEs ? 'Mi perfil y privacidad' : 'Profile & privacy',
    workshop: isEs ? 'Panel del taller' : 'Workshop panel',
    signOut: isEs ? 'Cerrar sesión' : 'Sign out',
    prefsTitle: isEs ? 'Preferencias y accesibilidad' : 'Preferences & accessibility',
    themeDark: isEs ? 'Oscuro' : 'Dark',
    themeLight: isEs ? 'Claro' : 'Light',
    themeAuto: isEs ? 'Sistema' : 'System',
    language: isEs ? 'Idioma' : 'Language',
    lessMotion: isEs ? 'Menos movimiento (3D)' : 'Reduced motion (3D)',
    contrast: isEs ? 'Alto contraste' : 'High contrast',
    voiceSection: isEs ? 'Lectura por secciones' : 'Section voice reader',
  };

  const navLinkClass = (active: boolean) =>
    `rounded-full px-4 py-1.5 text-sm font-medium transition whitespace-nowrap ${
      active
        ? 'bg-[var(--bg-surface-hover)] text-[var(--text-primary)]'
        : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
    }`;

  return (
    <>
      <header className="sticky top-0 z-40 w-full border-b border-[var(--hairline)] backdrop-blur-md bg-[color:var(--bg-canvas)]/88">
        <div className="mx-auto flex h-16 max-w-6xl items-center justify-between px-4 sm:px-6">
          <Link
            to="/"
            onClick={closeMenus}
            className="flex items-center gap-2.5 shrink-0"
            aria-label="Vértice CR Inicio"
          >
            <img
              src={resolvedTheme === 'light' ? '/brand/vertice-logo-light.png' : '/brand/vertice-logo-flat.png'}
              alt="Vértice CR"
              className="h-8 w-auto object-contain"
            />
          </Link>

          {/* Cápsula central mate solo en PC */}
          <nav
            aria-label="Navegación principal"
            className="hidden md:flex items-center gap-1 rounded-full border border-[var(--hairline)] bg-[var(--bg-surface)] p-1 shadow-xs"
          >
            <Link to="/" onClick={closeMenus} className={navLinkClass(pathname === '/')}>
              {labels.home}
            </Link>
            <Link
              to="/tienda"
              onClick={closeMenus}
              className={navLinkClass(
                pathname.startsWith('/tienda') ||
                  pathname.startsWith('/producto') ||
                  pathname.startsWith('/insumo')
              )}
            >
              {labels.store}
            </Link>
            <Link
              to="/cotizar"
              onClick={closeMenus}
              className={`rounded-full px-4 py-1.5 text-sm font-semibold transition whitespace-nowrap ${
                pathname === '/cotizar'
                  ? 'bg-[var(--accent-hover)] text-white'
                  : 'bg-[var(--accent)] text-white hover:bg-[var(--accent-hover)]'
              }`}
            >
              {labels.quote}
            </Link>
          </nav>

          {/* Derecha: Carrito + Preferencias + Iniciar sesión (invitado) o Cuenta (logueado) */}
          <div className="relative flex items-center gap-2" ref={rightAreaRef}>
            <button
              type="button"
              onClick={() => {
                closeMenus();
                openDrawer();
              }}
              aria-label="Abrir carrito"
              className="relative flex h-10 w-10 items-center justify-center rounded-full border border-[var(--hairline)] bg-[var(--bg-surface)] text-[var(--text-primary)] transition hover:bg-[var(--bg-surface-hover)] cursor-pointer"
            >
              <ShoppingCart className="h-4 w-4" />
              {totalCount > 0 && (
                <span className="absolute -right-1 -top-1 flex h-5 min-w-5 items-center justify-center rounded-full bg-[var(--accent)] px-1 text-[11px] font-bold text-white">
                  {totalCount > 99 ? '99+' : totalCount}
                </span>
              )}
            </button>

            <button
              type="button"
              onClick={() => {
                setPrefsOpen((prev) => !prev);
                setAccountOpen(false);
              }}
              aria-expanded={prefsOpen}
              aria-label={labels.prefsTitle}
              title={labels.prefsTitle}
              className={`flex h-10 w-10 items-center justify-center rounded-full border border-[var(--hairline)] transition cursor-pointer ${
                prefsOpen || voiceMode
                  ? 'bg-[var(--accent-soft)] text-[var(--accent)]'
                  : 'bg-[var(--bg-surface)] text-[var(--text-primary)] hover:bg-[var(--bg-surface-hover)]'
              }`}
            >
              <SlidersHorizontal className="h-4 w-4" />
            </button>

            {user ? (
              <button
                type="button"
                onClick={() => {
                  setAccountOpen((prev) => !prev);
                  setPrefsOpen(false);
                }}
                aria-expanded={accountOpen}
                aria-label={labels.account}
                className="flex items-center gap-2 rounded-full border border-[var(--hairline)] bg-[var(--bg-surface)] px-3 py-1.5 text-sm font-medium text-[var(--text-primary)] transition hover:bg-[var(--bg-surface-hover)] cursor-pointer"
              >
                <span className="flex h-6 w-6 items-center justify-center rounded-full bg-[var(--accent-soft)] text-xs font-bold text-[var(--accent)]">
                  {getInitials(user.fullName)}
                </span>
                <span className="hidden sm:inline max-w-[120px] truncate">
                  {user.fullName.split(' ')[0]}
                </span>
                <ChevronDown
                  className={`h-3.5 w-3.5 text-[var(--text-muted)] transition-transform ${
                    accountOpen ? 'rotate-180' : ''
                  }`}
                />
              </button>
            ) : (
              <Link
                to="/acceso"
                onClick={closeMenus}
                className="matte-btn inline-flex items-center gap-1.5 rounded-full px-3 py-2 text-xs font-semibold sm:gap-2 sm:px-4 sm:text-sm whitespace-nowrap"
              >
                <LogIn className="h-4 w-4 shrink-0 text-[var(--accent)]" />
                <span className="hidden sm:inline">{labels.signIn}</span>
                <span className="sm:hidden">{labels.signInShort}</span>
              </Link>
            )}

            {/* Desplegable de Preferencias y Accesibilidad */}
            {prefsOpen && (
              <div className="absolute right-0 top-13 z-50 w-76 max-w-[calc(100vw-2rem)] rounded-2xl border border-[var(--hairline)] bg-[var(--bg-dropdown)] p-4 shadow-[var(--shadow-soft)]">
                <p className="mb-3 text-[11px] font-semibold uppercase tracking-wider text-[var(--text-muted)]">
                  {labels.prefsTitle}
                </p>

                <div className="space-y-3">
                  <div className="grid grid-cols-3 gap-1 rounded-xl bg-[var(--bg-canvas)] p-1">
                    {(
                      [
                        { id: 'dark', label: labels.themeDark },
                        { id: 'light', label: labels.themeLight },
                        { id: 'system', label: labels.themeAuto },
                      ] as { id: ThemeMode; label: string }[]
                    ).map((opt) => (
                      <button
                        key={opt.id}
                        type="button"
                        onClick={() => setTheme(opt.id)}
                        className={`rounded-lg py-1.5 text-xs font-medium transition cursor-pointer ${
                          theme === opt.id
                            ? 'bg-[var(--bg-surface-hover)] text-[var(--text-primary)]'
                            : 'text-[var(--text-muted)] hover:text-[var(--text-primary)]'
                        }`}
                      >
                        {opt.label}
                      </button>
                    ))}
                  </div>

                  <div className="grid grid-cols-2 gap-2">
                    <div className="flex items-center justify-between rounded-xl bg-[var(--bg-surface)] px-2.5 py-1.5">
                      <span className="text-xs text-[var(--text-secondary)]">{labels.language}</span>
                      <div className="flex gap-1">
                        {(['es', 'en'] as const).map((code) => (
                          <button
                            key={code}
                            type="button"
                            onClick={() => setLocale(code)}
                            className={`rounded-md px-1.5 py-0.5 text-xs font-semibold uppercase cursor-pointer ${
                              locale === code
                                ? 'bg-[var(--accent)] text-white'
                                : 'text-[var(--text-muted)] hover:text-[var(--text-primary)]'
                            }`}
                          >
                            {code}
                          </button>
                        ))}
                      </div>
                    </div>

                    <div className="flex items-center justify-between rounded-xl bg-[var(--bg-surface)] px-2.5 py-1.5">
                      <button
                        type="button"
                        onClick={() => stepFontScale(-10)}
                        className="rounded px-1.5 py-0.5 text-xs font-semibold text-[var(--text-secondary)] hover:bg-[var(--bg-surface-hover)] cursor-pointer"
                        aria-label="Reducir texto"
                      >
                        A-
                      </button>
                      <span className="text-xs font-semibold text-[var(--text-primary)]">
                        {fontScale}%
                      </span>
                      <button
                        type="button"
                        onClick={() => stepFontScale(10)}
                        className="rounded px-1.5 py-0.5 text-xs font-semibold text-[var(--text-secondary)] hover:bg-[var(--bg-surface-hover)] cursor-pointer"
                        aria-label="Aumentar texto"
                      >
                        A+
                      </button>
                    </div>
                  </div>

                  <div className="space-y-1">
                    <button
                      type="button"
                      onClick={toggleReducedMotion}
                      className="flex w-full items-center justify-between rounded-xl px-2.5 py-2 text-xs text-[var(--text-secondary)] hover:bg-[var(--bg-surface)] cursor-pointer"
                    >
                      <span className="flex items-center gap-2">
                        <EyeOff className="h-3.5 w-3.5" />
                        {labels.lessMotion}
                      </span>
                      <span
                        className={`h-4 w-7 rounded-full p-0.5 transition ${
                          reducedMotion ? 'bg-[var(--accent)]' : 'bg-[var(--bg-surface-hover)]'
                        }`}
                      >
                        <span
                          className={`block h-3 w-3 rounded-full bg-white transition-transform ${
                            reducedMotion ? 'translate-x-3' : 'translate-x-0'
                          }`}
                        />
                      </span>
                    </button>

                    <button
                      type="button"
                      onClick={toggleHighContrast}
                      className="flex w-full items-center justify-between rounded-xl px-2.5 py-2 text-xs text-[var(--text-secondary)] hover:bg-[var(--bg-surface)] cursor-pointer"
                    >
                      <span className="flex items-center gap-2">
                        <Contrast className="h-3.5 w-3.5" />
                        {labels.contrast}
                      </span>
                      <span
                        className={`h-4 w-7 rounded-full p-0.5 transition ${
                          highContrast ? 'bg-[var(--accent)]' : 'bg-[var(--bg-surface-hover)]'
                        }`}
                      >
                        <span
                          className={`block h-3 w-3 rounded-full bg-white transition-transform ${
                            highContrast ? 'translate-x-3' : 'translate-x-0'
                          }`}
                        />
                      </span>
                    </button>

                    <button
                      type="button"
                      onClick={() => {
                        toggleVoiceMode();
                        setPrefsOpen(false);
                      }}
                      className="flex w-full items-center justify-between rounded-xl px-2.5 py-2 text-xs text-[var(--text-secondary)] hover:bg-[var(--bg-surface)] cursor-pointer"
                    >
                      <span className="flex items-center gap-2">
                        <Volume2 className="h-3.5 w-3.5" />
                        {labels.voiceSection}
                      </span>
                      <span
                        className={`h-4 w-7 rounded-full p-0.5 transition ${
                          voiceMode ? 'bg-[var(--accent)]' : 'bg-[var(--bg-surface-hover)]'
                        }`}
                      >
                        <span
                          className={`block h-3 w-3 rounded-full bg-white transition-transform ${
                            voiceMode ? 'translate-x-3' : 'translate-x-0'
                          }`}
                        />
                      </span>
                    </button>
                  </div>
                </div>
              </div>
            )}

            {/* Desplegable de Cuenta SOLO cuando hay sesión activa */}
            {user && accountOpen && (
              <div className="absolute right-0 top-13 z-50 w-72 max-w-[calc(100vw-2rem)] rounded-2xl border border-[var(--hairline)] bg-[var(--bg-dropdown)] p-3.5 shadow-[var(--shadow-soft)]">
                <div className="pb-3 mb-2 border-b border-[var(--hairline)] px-1">
                  <p className="text-sm font-semibold text-[var(--text-primary)] truncate">
                    {user.fullName}
                  </p>
                  <p className="text-xs text-[var(--text-muted)] truncate">{user.email}</p>
                </div>

                <div className="space-y-1">
                  <Link
                    to="/mis-pedidos"
                    onClick={closeMenus}
                    className="flex items-center gap-2.5 rounded-xl px-3 py-2 text-sm text-[var(--text-primary)] transition hover:bg-[var(--bg-surface-hover)]"
                  >
                    <Package className="h-4 w-4 text-[var(--accent)]" />
                    <span>{labels.orders}</span>
                  </Link>
                  <Link
                    to="/mi-perfil"
                    onClick={closeMenus}
                    className="flex items-center gap-2.5 rounded-xl px-3 py-2 text-sm text-[var(--text-primary)] transition hover:bg-[var(--bg-surface-hover)]"
                  >
                    <User className="h-4 w-4 text-[var(--text-secondary)]" />
                    <span>{labels.profile}</span>
                  </Link>
                  {isStaff && (
                    <Link
                      to="/panel"
                      onClick={closeMenus}
                      className="flex items-center gap-2.5 rounded-xl px-3 py-2 text-sm text-[var(--text-primary)] transition hover:bg-[var(--bg-surface-hover)]"
                    >
                      <Wrench className="h-4 w-4 text-[var(--accent)]" />
                      <span>{labels.workshop}</span>
                    </Link>
                  )}
                  <button
                    type="button"
                    onClick={() => {
                      closeMenus();
                      void signOut();
                    }}
                    className="flex w-full items-center gap-2.5 rounded-xl px-3 py-2 text-sm font-medium text-red-400 transition hover:bg-[var(--bg-surface-hover)] cursor-pointer"
                  >
                    <LogOut className="h-4 w-4" />
                    <span>{labels.signOut}</span>
                  </button>
                </div>
              </div>
            )}
          </div>
        </div>
      </header>

      {/* Barra inferior fija para celular (390 px) */}
      <nav
        aria-label="Navegación móvil"
        className="fixed bottom-0 left-0 right-0 z-40 grid grid-cols-4 bg-[var(--bg-surface)]/95 backdrop-blur-md px-2 py-2 md:hidden border-t border-[var(--hairline)]"
      >
        <Link
          to="/"
          onClick={closeMenus}
          className={`flex flex-col items-center gap-0.5 py-1 text-[11px] font-medium ${
            pathname === '/' ? 'text-[var(--accent)]' : 'text-[var(--text-secondary)]'
          }`}
        >
          <Home className="h-4 w-4" />
          <span>{labels.home}</span>
        </Link>
        <Link
          to="/tienda"
          onClick={closeMenus}
          className={`flex flex-col items-center gap-0.5 py-1 text-[11px] font-medium ${
            pathname.startsWith('/tienda') ? 'text-[var(--accent)]' : 'text-[var(--text-secondary)]'
          }`}
        >
          <Store className="h-4 w-4" />
          <span>{labels.store}</span>
        </Link>
        <Link
          to="/cotizar"
          onClick={closeMenus}
          className={`flex flex-col items-center gap-0.5 py-1 text-[11px] font-medium ${
            pathname === '/cotizar' ? 'text-[var(--accent)]' : 'text-[var(--text-secondary)]'
          }`}
        >
          <Camera className="h-4 w-4" />
          <span>{labels.quoteShort}</span>
        </Link>
        <Link
          to={user ? '/mis-pedidos' : '/acceso'}
          onClick={closeMenus}
          className={`flex flex-col items-center gap-0.5 py-1 text-[11px] font-medium ${
            pathname.startsWith('/acceso') ||
            pathname.startsWith('/mis-pedidos') ||
            pathname.startsWith('/mi-perfil')
              ? 'text-[var(--accent)]'
              : 'text-[var(--text-secondary)]'
          }`}
        >
          <User className="h-4 w-4" />
          <span>{user ? labels.account : labels.signInShort}</span>
        </Link>
      </nav>
    </>
  );
}
