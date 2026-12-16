import { LegalChecks, VERSION } from '../components/LegalControls';
import { apiRequest } from '../api/client';
import { useEffect, useRef, useState, type FormEvent } from 'react';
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
import PasswordStrength from '../components/auth/PasswordStrength';

type AuthMode = 'login' | 'register' | 'mfa' | 'reset';

export default function AuthPage() {
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  const rawNext = searchParams.get('next') || '/tienda';
  const nextPath = rawNext.startsWith('/') && !rawNext.startsWith('//') ? rawNext : '/tienda';
  const oauthError = searchParams.get('error');

  const { user, refreshUser } = useAuth();

  const linkResetToken = searchParams.get('reset') || '';
  const mfaFromQuery = searchParams.get('mfa') === '1';
  const googleLegalFromQuery = searchParams.get('googleLegal') === '1';
  const [mode, setMode] = useState<AuthMode>(
    mfaFromQuery
      ? 'mfa'
      : linkResetToken
      ? 'reset'
      : searchParams.get('modo') === 'registro' || googleLegalFromQuery
      ? 'register'
      : 'login'
  );
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [fullName, setFullName] = useState('');
  const [phoneCr, setPhoneCr] = useState('');
  const [acceptPrivacy, setPrivacy] = useState(false);
  const [google, setGoogle] = useState(googleLegalFromQuery);
  const [acceptLegal, setAcceptLegal] = useState(false);
  const [showPassword, setShowPassword] = useState(false);
  const [showNewPassword, setShowNewPassword] = useState(false);

  const [mfaDigits, setMfaDigits] = useState<string[]>(['', '', '', '', '', '']);
  const [mfaCode, setMfaCode] = useState('');
  const [useBackupCode, setUseBackupCode] = useState(false);
  const mfaRefs = useRef<Array<HTMLInputElement | null>>([]);
  const [resetEmail, setResetEmail] = useState('');
  const [resetToken, setResetToken] = useState(linkResetToken);
  const [newPassword, setNewPassword] = useState('');
  const [resetSent, setResetSent] = useState(Boolean(linkResetToken));

  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(
    oauthError ? 'No pudimos completar el inicio de sesión con Google. Intentá de nuevo.' : null
  );
  const [info, setInfo] = useState<string | null>(
    mfaFromQuery
      ? 'Tu cuenta tiene verificación en dos pasos activa. Ingresá el código de 6 dígitos de tu app autenticadora (o un código de respaldo si no tenés el celular).'
      : googleLegalFromQuery
      ? 'Como es tu primera vez entrando con Google, aceptá la política de privacidad y los términos para crear tu cuenta.'
      : null
  );

  useEffect(() => {
    if (user && mode !== 'mfa' && mode !== 'reset') {
      navigate(nextPath, { replace: true });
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
        navigate(nextPath, { replace: true });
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
    if (!acceptLegal || !acceptPrivacy) {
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
        acceptPrivacy, acceptTerms: acceptLegal, policyVersion: VERSION,
      });
      await refreshUser();
      navigate(nextPath, { replace: true });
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
      const codeToSend = useBackupCode ? mfaCode.trim() : mfaDigits.join('');
      await verifyMfaCode(codeToSend);
      await refreshUser();
      navigate(nextPath, { replace: true });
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
      await requestPasswordReset(resetEmail.trim());
      setResetSent(true);
      setInfo(null);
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
      setSearchParams({}, { replace: true });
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
    <main className="relative flex min-h-[calc(100vh-140px)] items-center justify-center px-4 py-12">
      <section className="relative z-10 w-full max-w-md rounded-2xl border border-[var(--hairline)] bg-[var(--bg-surface)]/92 p-7 shadow-2xl backdrop-blur-md">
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
            <div className="mb-5 grid grid-cols-2 rounded-xl bg-[var(--bg-canvas)] p-1 border border-[var(--hairline)]">
              <button
                type="button"
                onClick={() => {
                  setMode('login');
                  setError(null);
                  setInfo(null);
                }}
                className={`rounded-lg py-2 text-xs font-semibold transition cursor-pointer ${
                  mode === 'login'
                    ? 'bg-[var(--bg-surface)] text-[var(--text-primary)] shadow-sm'
                    : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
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
                    ? 'bg-[var(--bg-surface)] text-[var(--text-primary)] shadow-sm'
                    : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                }`}
              >
                Crear cuenta
              </button>
            </div>

            <button
              type="button"
              disabled={submitting}
              onClick={async () => {
                if (mode === 'register') {
                  setGoogle((prev) => !prev);
                  return;
                }
                setError(null);
                setSubmitting(true);
                try {
                  const result = await apiRequest<{ authUrl: string }>(
                    '/auth/google/start?mode=json',
                    { method: 'GET' }
                  );
                  window.location.assign(result.authUrl);
                } catch {
                  setSubmitting(false);
                  setError('No pudimos iniciar el acceso con Google. Intentá de nuevo.');
                }
              }}
              className="mb-4 flex w-full items-center justify-center gap-2.5 rounded-xl border border-[var(--hairline)] bg-[var(--bg-canvas)] px-4 py-2.5 text-sm font-medium text-[var(--text-primary)] transition hover:border-[var(--accent)]/50 cursor-pointer disabled:opacity-50"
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
              {mode === 'register' ? 'Registrarse con Google' : 'Continuar con Google'}
            </button>
            {mode === 'register' && google && <div className="space-y-3 mb-4 p-4 matte-card">
              <LegalChecks privacy={acceptPrivacy} terms={acceptLegal} onPrivacy={setPrivacy} onTerms={setAcceptLegal}/>
              <button type="button" className="accent-btn rounded-xl px-4 py-2 disabled:opacity-50 cursor-pointer" disabled={!acceptLegal||!acceptPrivacy||submitting}
                onClick={async()=>{
                  setSubmitting(true);
                  try {
                    const result=await apiRequest<{authUrl:string}>('/auth/google/start?mode=json',{method:'POST',body:JSON.stringify({acceptTerms:acceptLegal,acceptPrivacy,policyVersion:VERSION})});
                    window.location.assign(result.authUrl);
                  } catch {setSubmitting(false);setError('No pudimos iniciar el acceso con Google. Revisá las condiciones e intentá de nuevo.');}
                }}>Ir a Google</button>
            </div>}

            <div className="my-4 flex items-center gap-3 text-[11px] text-[var(--text-muted)]">
              <span className="h-px flex-1 bg-[var(--hairline)]" />
              <span>o ingresá con tu correo</span>
              <span className="h-px flex-1 bg-[var(--hairline)]" />
            </div>
          </>
        )}

        {error && (
          <div className="mb-4 flex items-start gap-2 rounded-xl border border-red-500/30 bg-red-500/10 p-3 text-xs text-red-600 dark:text-red-300">
            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
            <span>{error}</span>
          </div>
        )}

        {info && (
          <div className="mb-4 flex items-start gap-2 rounded-xl border border-[var(--hairline)] bg-[var(--bg-canvas)] p-3 text-xs text-[var(--text-primary)]">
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
                className="w-full rounded-xl border border-[var(--hairline)] bg-[var(--bg-canvas)] px-3.5 py-2.5 text-sm text-[var(--text-primary)] focus:border-[var(--accent)] focus:outline-none"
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
                  className="w-full rounded-xl border border-[var(--hairline)] bg-[var(--bg-canvas)] px-3.5 py-2.5 pr-10 text-sm text-[var(--text-primary)] focus:border-[var(--accent)] focus:outline-none"
                />
                <button
                  type="button"
                  onClick={() => setShowPassword((s) => !s)}
                  aria-label="Mostrar u ocultar contraseña"
                  className="absolute right-3 top-2.5 text-[var(--text-muted)] hover:text-[var(--text-primary)] cursor-pointer"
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
                className="w-full rounded-xl border border-[var(--hairline)] bg-[var(--bg-canvas)] px-3.5 py-2.5 text-sm text-[var(--text-primary)] focus:border-[var(--accent)] focus:outline-none"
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
                className="w-full rounded-xl border border-[var(--hairline)] bg-[var(--bg-canvas)] px-3.5 py-2.5 text-sm text-[var(--text-primary)] focus:border-[var(--accent)] focus:outline-none"
              />
            </div>

            <div className="grid grid-cols-1 gap-3">
              <div>
                <label className="mb-1 block text-xs text-[var(--text-secondary)]">
                  Teléfono CR (opcional)
                </label>
                <input
                  type="tel"
                  inputMode="numeric"
                  maxLength={16}
                  value={phoneCr}
                  onChange={(e) => {
                    const cleaned = e.target.value
                      .replace(/\D/g, '')
                      .replace(/^506(?=[0-9]{8}$)/, '')
                      .slice(0, 8);
                    setPhoneCr(cleaned);
                  }}
                  placeholder="00000000"
                  className="w-full rounded-xl border border-[var(--hairline)] bg-[var(--bg-canvas)] px-3.5 py-2.5 text-sm text-[var(--text-primary)] focus:border-[var(--accent)] focus:outline-none"
                />
              </div>
            </div>

            <div>
              <label className="mb-1 block text-xs text-[var(--text-secondary)]">Contraseña</label>
              <div className="relative">
                <input
                  type={showPassword ? 'text' : 'password'}
                  required
                  autoComplete="new-password"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="Creá una contraseña segura"
                  className="w-full rounded-xl border border-[var(--hairline)] bg-[var(--bg-canvas)] px-3.5 py-2.5 pr-10 text-sm text-[var(--text-primary)] focus:border-[var(--accent)] focus:outline-none"
                />
                <button
                  type="button"
                  onClick={() => setShowPassword((s) => !s)}
                  aria-label="Mostrar u ocultar contraseña"
                  className="absolute right-3 top-2.5 text-[var(--text-muted)] hover:text-[var(--text-primary)] cursor-pointer"
                >
                  {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                </button>
              </div>
              <PasswordStrength password={password} email={email} fullName={fullName} />
            </div>

            {!google && <LegalChecks privacy={acceptPrivacy} terms={acceptLegal} onPrivacy={setPrivacy} onTerms={setAcceptLegal}/>}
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
            <div className="flex items-center gap-2.5 rounded-xl bg-[var(--bg-canvas)] p-3 text-xs text-[var(--text-secondary)]">
              <ShieldCheck className="h-5 w-5 shrink-0 text-[var(--accent)]" />
              <span>
                {useBackupCode
                  ? 'Escribí uno de tus códigos de respaldo de un solo uso.'
                  : 'Abrí tu app autenticadora y escribí el código de 6 dígitos.'}
              </span>
            </div>

            {!useBackupCode ? (
              <div className="grid grid-cols-6 gap-2">
                {Array.from({ length: 6 }).map((_, idx) => {
                  const char = mfaDigits[idx] || '';
                  return (
                    <input
                      key={idx}
                      ref={(el) => {
                        mfaRefs.current[idx] = el;
                      }}
                      type="text"
                      inputMode="numeric"
                      autoComplete={idx === 0 ? 'one-time-code' : 'off'}
                      maxLength={1}
                      autoFocus={idx === 0}
                      value={char}
                      onChange={(e) => {
                        const digit = e.target.value.replace(/\D/g, '').slice(-1);
                        setMfaDigits((prev) => {
                          const next = [...prev];
                          next[idx] = digit;
                          return next;
                        });
                        if (digit && idx < 5) {
                          mfaRefs.current[idx + 1]?.focus();
                        }
                      }}
                      onKeyDown={(e) => {
                        if (e.key === 'Backspace') {
                          if (char) {
                            e.preventDefault();
                            setMfaDigits((prev) => {
                              const next = [...prev];
                              next[idx] = '';
                              return next;
                            });
                          } else if (idx > 0) {
                            e.preventDefault();
                            setMfaDigits((prev) => {
                              const next = [...prev];
                              next[idx - 1] = '';
                              return next;
                            });
                            mfaRefs.current[idx - 1]?.focus();
                          }
                        }
                      }}
                      onPaste={(e) => {
                        e.preventDefault();
                        const pasted = e.clipboardData
                          .getData('text')
                          .replace(/\D/g, '')
                          .slice(0, 6);
                        if (pasted) {
                          const next = Array.from({ length: 6 }, (_, i) => pasted[i] || '');
                          setMfaDigits(next);
                          const focusIdx = Math.min(pasted.length, 5);
                          mfaRefs.current[focusIdx]?.focus();
                        }
                      }}
                      aria-label={`Dígito ${idx + 1} del código`}
                      className="h-12 w-full rounded-xl border border-[var(--hairline)] bg-[var(--bg-canvas)] text-center font-display text-lg font-bold text-[var(--text-primary)] focus:border-[var(--accent)] focus:outline-none"
                    />
                  );
                })}
              </div>
            ) : (
              <input
                type="text"
                required
                autoFocus
                value={mfaCode}
                onChange={(e) => setMfaCode(e.target.value)}
                placeholder="Ej. ABCD-1234"
                className="w-full rounded-xl border border-[var(--hairline)] bg-[var(--bg-canvas)] px-4 py-3 text-center font-display text-base tracking-widest text-[var(--text-primary)] focus:border-[var(--accent)] focus:outline-none"
              />
            )}

            <button
              type="submit"
              disabled={submitting || (!useBackupCode && mfaDigits.join('').length < 6)}
              className="w-full rounded-xl bg-[var(--accent)] px-4 py-3 text-sm font-semibold text-white hover:bg-[var(--accent-hover)] disabled:opacity-50 cursor-pointer"
            >
              {submitting ? 'Verificando...' : 'Confirmar código'}
            </button>

            <div className="flex items-center justify-between text-xs">
              <button
                type="button"
                onClick={() => {
                  setUseBackupCode((v) => !v);
                  setMfaCode('');
                  setMfaDigits(['', '', '', '', '', '']);
                  setError(null);
                }}
                className="font-medium text-[var(--accent)] hover:underline cursor-pointer"
              >
                {useBackupCode ? 'Usar código de 6 dígitos' : 'Usar código de respaldo'}
              </button>
              <button
                type="button"
                onClick={() => {
                  setMode('login');
                  setMfaCode('');
                  setMfaDigits(['', '', '', '', '', '']);
                  setUseBackupCode(false);
                }}
                className="text-[var(--text-muted)] hover:text-[var(--text-primary)] cursor-pointer"
              >
                Volver
              </button>
            </div>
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
                    className="w-full rounded-xl border border-[var(--hairline)] bg-[var(--bg-canvas)] px-3.5 py-2.5 text-sm text-[var(--text-primary)] focus:border-[var(--accent)] focus:outline-none"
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
            ) : !linkResetToken ? (
              <div className="space-y-3 py-2 text-center">
                <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-full bg-[var(--accent-soft)] text-[var(--accent)]">
                  <KeyRound className="h-5 w-5" />
                </div>
                <p className="text-sm font-semibold text-[var(--text-primary)]">Revisá tu correo</p>
                <p className="text-xs leading-relaxed text-[var(--text-secondary)]">
                  Si <strong className="text-[var(--text-primary)]">{resetEmail}</strong> está
                  registrado, te enviamos un enlace para crear una contraseña nueva. Vence en 15
                  minutos; revisá también spam.
                </p>
                <button
                  type="button"
                  onClick={() => {
                    setResetSent(false);
                    setInfo(null);
                  }}
                  className="text-xs font-semibold text-[var(--accent)] hover:underline cursor-pointer"
                >
                  Usar otro correo o reenviar
                </button>
              </div>
            ) : (
              <form onSubmit={handleConfirmReset} className="space-y-3.5">
                <div>
                  <label className="mb-1 block text-xs text-[var(--text-secondary)]">
                    Nueva contraseña
                  </label>
                  <div className="relative">
                    <input
                      type={showNewPassword ? 'text' : 'password'}
                      required
                      minLength={8}
                      autoComplete="new-password"
                      value={newPassword}
                      onChange={(e) => setNewPassword(e.target.value)}
                      placeholder="Creá una contraseña segura"
                      className="w-full rounded-xl border border-[var(--hairline)] bg-[var(--bg-canvas)] px-3.5 py-2.5 pr-10 text-sm text-[var(--text-primary)] focus:border-[var(--accent)] focus:outline-none"
                    />
                    <button
                      type="button"
                      onClick={() => setShowNewPassword((v) => !v)}
                      aria-label="Mostrar u ocultar nueva contraseña"
                      className="absolute right-3 top-2.5 text-[var(--text-muted)] hover:text-[var(--text-primary)] cursor-pointer"
                    >
                      {showNewPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                    </button>
                  </div>
                  <PasswordStrength password={newPassword} />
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
              className="w-full text-center text-xs text-[var(--text-muted)] hover:text-[var(--text-primary)] cursor-pointer"
            >
              Volver a iniciar sesión
            </button>
          </div>
        )}

        {(mode === 'login' || mode === 'register') && (
          <p className="mt-5 text-center text-xs text-[var(--text-secondary)]">
            ¿Solo querés comprar rápido?{' '}
            <Link to="/tienda" className="font-semibold text-[var(--text-primary)] underline underline-offset-2">
              Seguir como invitado
            </Link>
          </p>
        )}
      </section>
    </main>
  );
}



