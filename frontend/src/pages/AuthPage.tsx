import { useEffect, useState, type FormEvent } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { AlertCircle, ArrowRight, CheckCircle2, Eye, EyeOff, KeyRound, ShieldCheck } from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import {
  confirmPasswordReset,
  loginWithPassword,
  registerAccount,
  requestPasswordReset,
  verifyMfaCode,
} from '../api/clientAreaApi';
import { ApiError } from '../api/client';

type AuthMode = 'login' | 'register' | 'mfa' | 'reset';

export default function AuthPage() {
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const nextPath = searchParams.get('next') || '/tienda';
  const oauthError = searchParams.get('error');

  const { user, refreshUser } = useAuth();

  const [mode, setMode] = useState<AuthMode>(
    searchParams.get('modo') === 'registro' ? 'register' : 'login'
  );
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [fullName, setFullName] = useState('');
  const [phoneCr, setPhoneCr] = useState('');
  const [acceptLegal, setAcceptLegal] = useState(false);
  const [showPassword, setShowPassword] = useState(false);

  const [mfaCode, setMfaCode] = useState('');
  const [resetEmail, setResetEmail] = useState('');
  const [resetToken, setResetToken] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [resetSent, setResetSent] = useState(false);

  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(
    oauthError ? 'No pudimos completar el inicio de sesión con Google. Intentá de nuevo.' : null
  );
  const [info, setInfo] = useState<string | null>(null);

  useEffect(() => {
    if (user && mode !== 'mfa') {
      const safeNext = nextPath.startsWith('/') ? nextPath : '/tienda';
      navigate(safeNext, { replace: true });
    }
  }, [user, mode, nextPath, navigate]);

  const handleLogin = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    setInfo(null);
    setSubmitting(true);
    try {
      const res = await loginWithPassword({ email: email.trim(), password });
      if (res.mfaRequired) {
        setMode('mfa');
        setInfo('Ingresá el código de 6 dígitos de tu app autenticadora o un código de respaldo.');
      } else {
        await refreshUser();
        navigate(nextPath.startsWith('/') ? nextPath : '/tienda', { replace: true });
      }
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Correo o contraseña incorrectos.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleRegister = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    setInfo(null);
    if (!acceptLegal) {
      setError('Aceptá la política de privacidad y los términos para crear tu cuenta.');
      return;
    }
    if (phoneCr.trim() && !/^[0-9]{8}$/.test(phoneCr.trim())) {
      setError('El teléfono de Costa Rica debe tener 8 dígitos.');
      return;
    }
    setSubmitting(true);
    try {
      await registerAccount({
        fullName: fullName.trim(),
        email: email.trim(),
        password,
        phoneCr: phoneCr.trim() || null,
        acceptPrivacy: true,
        acceptTerms: true,
      });
      await refreshUser();
      navigate(nextPath.startsWith('/') ? nextPath : '/tienda', { replace: true });
    } catch (err) {
      setError(
        err instanceof ApiError ? err.message : 'No pudimos crear tu cuenta. Revisá los datos.'
      );
    } finally {
      setSubmitting(false);
    }
  };

  const handleMfaVerify = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    setSubmitting(true);
    try {
      await verifyMfaCode(mfaCode.trim());
      await refreshUser();
      navigate(nextPath.startsWith('/') ? nextPath : '/tienda', { replace: true });
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Código incorrecto o expirado.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleRequestReset = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    setInfo(null);
    setSubmitting(true);
    try {
      const res = await requestPasswordReset(resetEmail.trim());
      setResetSent(true);
      setInfo(
        res.message ||
          'Si el correo está registrado, enviamos un enlace temporal para restablecer tu clave.'
      );
      if (res.devResetToken) {
        setResetToken(res.devResetToken);
      }
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'No pudimos procesar la solicitud.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleConfirmReset = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    setInfo(null);
    setSubmitting(true);
    try {
      await confirmPasswordReset({ token: resetToken.trim(), newPassword });
      setMode('login');
      setResetSent(false);
      setResetToken('');
      setNewPassword('');
      setInfo('Listo: tu contraseña se actualizó. Ya podés iniciar sesión.');
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'El código de recuperación expiró o no es válido.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <main className="relative flex min-h-[calc(100vh-140px)] items-center justify-center overflow-hidden px-4 py-12">
      {/* Fondo 3D oficial */}
      <img
        src="/brand/bg-login-wave-3d.jpg"
        alt=""
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 h-full w-full object-cover opacity-35"
      />
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 bg-gradient-to-b from-[#161618]/75 via-[#161618]/65 to-[#161618]"
      />

      <section className="relative z-10 w-full max-w-md rounded-2xl border border-[var(--hairline)] bg-[#1c1d22]/92 p-7 shadow-2xl backdrop-blur-md">
        <div className="mb-6 flex flex-col items-center text-center">
          <img
            src="/brand/vertice-isotipo-v-flat.png"
            alt="Vértice CR"
            className="mb-3 h-10 w-auto object-contain"
          />
          <h1 className="font-display text-2xl font-bold text-[var(--text-primary)]">
            {mode === 'login' && 'Iniciá sesión en Vértice'}
            {mode === 'register' && 'Creá tu cuenta en Vértice'}
            {mode === 'mfa' && 'Verificación en dos pasos'}
            {mode === 'reset' && 'Recuperar contraseña'}
          </h1>
          <p className="mt-1 text-xs text-[var(--text-secondary)]">
            {mode === 'login' && 'Accedé a tus pedidos, direcciones y cotizaciones 3D.'}
            {mode === 'register' && 'Comprá insumos, guardá direcciones y seguí tus piezas.'}
            {mode === 'mfa' && 'Confirmá que sos vos con tu app autenticadora.'}
            {mode === 'reset' && 'Te ayudamos a volver a entrar de forma segura.'}
          </p>
        </div>

        {(mode === 'login' || mode === 'register') && (
          <>
            <div className="mb-5 grid grid-cols-2 rounded-xl bg-[#14151a] p-1 border border-[var(--hairline)]">
              <button
                type="button"
                onClick={() => {
                  setMode('login');
                  setError(null);
                  setInfo(null);
                }}
                className={`rounded-lg py-2 text-xs font-semibold transition cursor-pointer ${
                  mode === 'login'
                    ? 'bg-[var(--bg-surface-hover)] text-white'
                    : 'text-[var(--text-secondary)] hover:text-white'
                }`}
              >
                Iniciar sesión
              </button>
              <button
                type="button"
                onClick={() => {
                  setMode('register');
                  setError(null);
                  setInfo(null);
                }}
                className={`rounded-lg py-2 text-xs font-semibold transition cursor-pointer ${
                  mode === 'register'
                    ? 'bg-[var(--bg-surface-hover)] text-white'
                    : 'text-[var(--text-secondary)] hover:text-white'
                }`}
              >
                Crear cuenta
              </button>
            </div>

            <a
              href={`/api/v1/auth/google/start?next=${encodeURIComponent(nextPath)}`}
              className="mb-4 flex w-full items-center justify-center gap-2.5 rounded-xl border border-[var(--hairline)] bg-[#252730] px-4 py-2.5 text-sm font-medium text-white transition hover:bg-[#2d303b]"
            >
              <svg className="h-4 w-4" viewBox="0 0 24 24" aria-hidden="true">
                <path
                  fill="#4285F4"
                  d="M23.5 12.3c0-.8-.1-1.6-.2-2.3H12v4.5h6.5c-.3 1.5-1.1 2.7-2.4 3.6v3h3.9c2.3-2.1 3.5-5.2 3.5-8.8z"
                />
                <path
                  fill="#34A853"
                  d="M12 24c3.2 0 6-1.1 8-3l-3.9-3c-1.1.7-2.5 1.2-4.1 1.2-3.2 0-5.9-2.1-6.9-5H1.1v3.1C3.1 21.3 7.2 24 12 24z"
                />
                <path
                  fill="#FBBC05"
                  d="M5.1 14.2c-.2-.7-.4-1.4-.4-2.2s.1-1.5.4-2.2V6.7H1.1C.4 8.3 0 10.1 0 12s.4 3.7 1.1 5.3l4-3.1z"
                />
                <path
                  fill="#EA4335"
                  d="M12 4.8c1.8 0 3.4.6 4.6 1.8l3.5-3.5C18 1.1 15.2 0 12 0 7.2 0 3.1 2.7 1.1 6.7l4 3.1c1-2.9 3.7-5 6.9-5z"
                />
              </svg>
              Continuar con Google
            </a>

            <div className="my-4 flex items-center gap-3 text-[11px] text-[var(--text-muted)]">
              <span className="h-px flex-1 bg-[var(--hairline)]" />
              <span>o ingresá con tu correo</span>
              <span className="h-px flex-1 bg-[var(--hairline)]" />
            </div>
          </>
        )}

        {error && (
          <div className="mb-4 flex items-start gap-2 rounded-xl border border-red-500/30 bg-red-500/10 p-3 text-xs text-red-200">
            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
            <span>{error}</span>
          </div>
        )}

        {info && (
          <div className="mb-4 flex items-start gap-2 rounded-xl border border-emerald-500/30 bg-emerald-500/10 p-3 text-xs text-emerald-200">
            <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" />
            <span>{info}</span>
          </div>
        )}

        {mode === 'login' && (
          <form onSubmit={handleLogin} className="space-y-4">
            <div>
              <label className="mb-1 block text-xs text-[var(--text-secondary)]">
                Correo electrónico
              </label>
              <input
                type="email"
                required
                autoComplete="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="tu.correo@ejemplo.cr"
                className="w-full rounded-xl border border-[var(--hairline)] bg-[#14151a] px-3.5 py-2.5 text-sm text-white focus:border-[var(--accent)] focus:outline-none"
              />
            </div>

            <div>
              <div className="mb-1 flex items-center justify-between text-xs">
                <label className="text-[var(--text-secondary)]">Contraseña</label>
                <button
                  type="button"
                  onClick={() => {
                    setMode('reset');
                    setResetEmail(email);
                    setError(null);
                    setInfo(null);
                  }}
                  className="font-medium text-[var(--accent)] hover:underline cursor-pointer"
                >
                  ¿La olvidaste?
                </button>
              </div>
              <div className="relative">
                <input
                  type={showPassword ? 'text' : 'password'}
                  required
                  autoComplete="current-password"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="••••••••••••"
                  className="w-full rounded-xl border border-[var(--hairline)] bg-[#14151a] px-3.5 py-2.5 pr-10 text-sm text-white focus:border-[var(--accent)] focus:outline-none"
                />
                <button
                  type="button"
                  onClick={() => setShowPassword((s) => !s)}
                  aria-label="Mostrar u ocultar contraseña"
                  className="absolute right-3 top-2.5 text-[var(--text-muted)] hover:text-white cursor-pointer"
                >
                  {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                </button>
              </div>
            </div>

            <button
              type="submit"
              disabled={submitting}
              className="flex w-full items-center justify-center gap-2 rounded-xl bg-[var(--accent)] px-4 py-3 text-sm font-semibold text-white transition hover:bg-[var(--accent-hover)] disabled:opacity-50 cursor-pointer"
            >
              {submitting ? 'Ingresando...' : 'Iniciar sesión'}
              <ArrowRight className="h-4 w-4" />
            </button>
          </form>
        )}

        {mode === 'register' && (
          <form onSubmit={handleRegister} className="space-y-3.5">
            <div>
              <label className="mb-1 block text-xs text-[var(--text-secondary)]">
                Nombre completo
              </label>
              <input
                type="text"
                required
                minLength={2}
                value={fullName}
                onChange={(e) => setFullName(e.target.value)}
                placeholder="Ej. Andrea Mora Solís"
                className="w-full rounded-xl border border-[var(--hairline)] bg-[#14151a] px-3.5 py-2.5 text-sm text-white focus:border-[var(--accent)] focus:outline-none"
              />
            </div>

            <div>
              <label className="mb-1 block text-xs text-[var(--text-secondary)]">
                Correo electrónico
              </label>
              <input
                type="email"
                required
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="tu.correo@ejemplo.cr"
                className="w-full rounded-xl border border-[var(--hairline)] bg-[#14151a] px-3.5 py-2.5 text-sm text-white focus:border-[var(--accent)] focus:outline-none"
              />
            </div>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div>
                <label className="mb-1 block text-xs text-[var(--text-secondary)]">
                  Teléfono CR (opcional)
                </label>
                <input
                  type="tel"
                  inputMode="numeric"
                  maxLength={8}
                  value={phoneCr}
                  onChange={(e) => setPhoneCr(e.target.value.replace(/\D/g, '').slice(0, 8))}
                  placeholder="88452190"
                  className="w-full rounded-xl border border-[var(--hairline)] bg-[#14151a] px-3.5 py-2.5 text-sm text-white focus:border-[var(--accent)] focus:outline-none"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs text-[var(--text-secondary)]">
                  Contraseña (mín. 8)
                </label>
                <input
                  type={showPassword ? 'text' : 'password'}
                  required
                  minLength={8}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="Mínimo 8 caracteres"
                  className="w-full rounded-xl border border-[var(--hairline)] bg-[#14151a] px-3.5 py-2.5 text-sm text-white focus:border-[var(--accent)] focus:outline-none"
                />
              </div>
            </div>

            <label className="flex items-start gap-2.5 pt-1 text-xs text-[var(--text-secondary)] cursor-pointer">
              <input
                type="checkbox"
                checked={acceptLegal}
                onChange={(e) => setAcceptLegal(e.target.checked)}
                className="mt-0.5 accent-[#ff6a1f]"
              />
              <span>
                Acepto la{' '}
                <Link to="/legal" className="text-[var(--accent)] hover:underline">
                  Política de privacidad
                </Link>{' '}
                y los{' '}
                <Link to="/legal?tab=terminos" className="text-[var(--accent)] hover:underline">
                  Términos de servicio
                </Link>{' '}
                de Vértice CR.
              </span>
            </label>

            <button
              type="submit"
              disabled={submitting}
              className="flex w-full items-center justify-center gap-2 rounded-xl bg-[var(--accent)] px-4 py-3 text-sm font-semibold text-white transition hover:bg-[var(--accent-hover)] disabled:opacity-50 cursor-pointer"
            >
              {submitting ? 'Creando cuenta...' : 'Crear mi cuenta'}
              <ArrowRight className="h-4 w-4" />
            </button>
          </form>
        )}

        {mode === 'mfa' && (
          <form onSubmit={handleMfaVerify} className="space-y-4">
            <div className="flex items-center gap-2.5 rounded-xl bg-[#14151a] p-3 text-xs text-[var(--text-secondary)]">
              <ShieldCheck className="h-5 w-5 shrink-0 text-[var(--accent)]" />
              <span>Abrí tu app autenticadora y escribí el código de 6 dígitos (o un código de respaldo).</span>
            </div>

            <input
              type="text"
              required
              autoFocus
              value={mfaCode}
              onChange={(e) => setMfaCode(e.target.value)}
              placeholder="Ej. 482910"
              className="w-full rounded-xl border border-[var(--hairline)] bg-[#14151a] px-4 py-3 text-center font-display text-xl tracking-widest text-white focus:border-[var(--accent)] focus:outline-none"
            />

            <button
              type="submit"
              disabled={submitting}
              className="w-full rounded-xl bg-[var(--accent)] px-4 py-3 text-sm font-semibold text-white hover:bg-[var(--accent-hover)] disabled:opacity-50 cursor-pointer"
            >
              {submitting ? 'Verificando...' : 'Confirmar código'}
            </button>

            <button
              type="button"
              onClick={() => {
                setMode('login');
                setMfaCode('');
              }}
              className="w-full text-center text-xs text-[var(--text-muted)] hover:text-white cursor-pointer"
            >
              Volver al inicio de sesión
            </button>
          </form>
        )}

        {mode === 'reset' && (
          <div className="space-y-4">
            {!resetSent ? (
              <form onSubmit={handleRequestReset} className="space-y-4">
                <div>
                  <label className="mb-1 block text-xs text-[var(--text-secondary)]">
                    Tu correo registrado
                  </label>
                  <input
                    type="email"
                    required
                    value={resetEmail}
                    onChange={(e) => setResetEmail(e.target.value)}
                    placeholder="tu.correo@ejemplo.cr"
                    className="w-full rounded-xl border border-[var(--hairline)] bg-[#14151a] px-3.5 py-2.5 text-sm text-white focus:border-[var(--accent)] focus:outline-none"
                  />
                </div>
                <button
                  type="submit"
                  disabled={submitting}
                  className="flex w-full items-center justify-center gap-2 rounded-xl bg-[var(--accent)] px-4 py-3 text-sm font-semibold text-white hover:bg-[var(--accent-hover)] disabled:opacity-50 cursor-pointer"
                >
                  <KeyRound className="h-4 w-4" />
                  {submitting ? 'Enviando...' : 'Solicitar recuperación'}
                </button>
              </form>
            ) : (
              <form onSubmit={handleConfirmReset} className="space-y-3.5">
                <div>
                  <label className="mb-1 block text-xs text-[var(--text-secondary)]">
                    Código de recuperación
                  </label>
                  <input
                    type="text"
                    required
                    value={resetToken}
                    onChange={(e) => setResetToken(e.target.value)}
                    placeholder="Pegá el código recibido"
                    className="w-full rounded-xl border border-[var(--hairline)] bg-[#14151a] px-3.5 py-2.5 text-xs text-white focus:border-[var(--accent)] focus:outline-none"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs text-[var(--text-secondary)]">
                    Nueva contraseña (mín. 8 caracteres)
                  </label>
                  <input
                    type="password"
                    required
                    minLength={8}
                    value={newPassword}
                    onChange={(e) => setNewPassword(e.target.value)}
                    placeholder="••••••••••••"
                    className="w-full rounded-xl border border-[var(--hairline)] bg-[#14151a] px-3.5 py-2.5 text-sm text-white focus:border-[var(--accent)] focus:outline-none"
                  />
                </div>
                <button
                  type="submit"
                  disabled={submitting}
                  className="w-full rounded-xl bg-[var(--accent)] px-4 py-3 text-sm font-semibold text-white hover:bg-[var(--accent-hover)] disabled:opacity-50 cursor-pointer"
                >
                  {submitting ? 'Guardando...' : 'Cambiar contraseña'}
                </button>
              </form>
            )}

            <button
              type="button"
              onClick={() => {
                setMode('login');
                setResetSent(false);
                setError(null);
              }}
              className="w-full text-center text-xs text-[var(--text-muted)] hover:text-white cursor-pointer"
            >
              Volver a iniciar sesión
            </button>
          </div>
        )}
      </section>
    </main>
  );
}
