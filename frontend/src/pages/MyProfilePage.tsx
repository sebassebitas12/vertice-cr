import { useEffect, useMemo, useState, type FormEvent } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import {
  AlertCircle,
  CheckCircle2,
  Download,
  KeyRound,
  LogOut,
  MapPin,
  Plus,
  ShieldCheck,
  Trash2,
  User,
} from 'lucide-react';
import CustomSelect from '../components/ui/CustomSelect';
import { useAuth } from '../context/AuthContext';
import {
  changeAccountPassword,
  confirmMfaTotp,
  createMyAddress,
  deleteMyAddress,
  fetchCrGeo,
  fetchMyProfileDetail,
  listActiveSessions,
  listMyAddresses,
  requestPrivacyDeletion,
  revokeOtherSessions,
  setDefaultMyAddress,
  setupMfaTotp,
  updateMyAddress,
  updateMyProfile,
  type ActiveSessionDto,
  type CrProvince,
  type UserAddress,
} from '../api/clientAreaApi';
import { ApiError } from '../api/client';

export default function MyProfilePage() {
  const navigate = useNavigate();
  const { user, loading: authLoading, refreshUser, signOut } = useAuth();

  const [fullName, setFullName] = useState('');
  const [phoneCr, setPhoneCr] = useState('');
  const [authProvider, setAuthProvider] = useState<string>('LOCAL');
  const [mfaEnabled, setMfaEnabled] = useState(false);

  const [provinces, setProvinces] = useState<CrProvince[]>([]);
  const [addresses, setAddresses] = useState<UserAddress[]>([]);
  const [sessions, setSessions] = useState<ActiveSessionDto[]>([]);
  const [loading, setLoading] = useState(true);

  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  // Formulario de dirección
  const [showAddrForm, setShowAddrForm] = useState(false);
  const [editingAddrId, setEditingAddrId] = useState<string | null>(null);
  const [addrLabel, setAddrLabel] = useState('Casa');
  const [addrRecipient, setAddrRecipient] = useState('');
  const [addrPhone, setAddrPhone] = useState('');
  const [addrProvince, setAddrProvince] = useState('San José');
  const [addrCanton, setAddrCanton] = useState('Desamparados');
  const [addrDistrict, setAddrDistrict] = useState('Desamparados');
  const [addrDetails, setAddrDetails] = useState('');
  const [addrPostal, setAddrPostal] = useState('');

  // MFA
  const [mfaSetup, setMfaSetup] = useState<{ qrDataUrl: string; manualKey: string } | null>(null);
  const [mfaCode, setMfaCode] = useState('');
  const [backupCodes, setBackupCodes] = useState<string[] | null>(null);

  // Contraseña
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');

  // Eliminación Ley 8968
  const [showDeleteBox, setShowDeleteBox] = useState(false);
  const [deleteConfirmText, setDeleteConfirmText] = useState('');
  const [deletePassword, setDeletePassword] = useState('');

  const loadAll = async () => {
    setLoading(true);
    try {
      const [profRes, addrRes, geoRes, sessRes] = await Promise.all([
        fetchMyProfileDetail(),
        listMyAddresses(),
        fetchCrGeo(),
        listActiveSessions().catch(() => ({
          sessions: [] as ActiveSessionDto[],
          items: [] as ActiveSessionDto[],
        })),
      ]);
      const u = profRes.user;
      setFullName(u.fullName || '');
      setPhoneCr(u.phoneCr || '');
      setAuthProvider(u.authProvider || 'LOCAL');
      setMfaEnabled(Boolean(u.mfaEnabled));
      setAddresses(addrRes.items || []);
      setProvinces(geoRes.provinces || []);
      setSessions(sessRes.sessions || sessRes.items || []);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'No pudimos cargar tu perfil.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (!authLoading && user) {
      void loadAll();
    } else if (!authLoading) {
      setLoading(false);
    }
  }, [authLoading, user]);

  const currentProvince = useMemo(
    () => provinces.find((p) => p.name === addrProvince) || provinces[0],
    [provinces, addrProvince]
  );
  const currentCanton = useMemo(
    () =>
      currentProvince?.cantons.find((c) => c.name === addrCanton) ||
      currentProvince?.cantons[0],
    [currentProvince, addrCanton]
  );

  const openNewAddressForm = () => {
    setEditingAddrId(null);
    setAddrLabel('Casa');
    setAddrRecipient(fullName);
    setAddrPhone(phoneCr);
    setAddrProvince('San José');
    setAddrCanton('Desamparados');
    setAddrDistrict('Desamparados');
    setAddrDetails('');
    setAddrPostal('');
    setShowAddrForm(true);
  };

  const openEditAddressForm = (a: UserAddress) => {
    setEditingAddrId(a.id);
    setAddrLabel(a.label);
    setAddrRecipient(a.recipientName);
    setAddrPhone(a.phoneCr);
    setAddrProvince(a.province);
    setAddrCanton(a.canton);
    setAddrDistrict(a.district);
    setAddrDetails(a.addressDetails);
    setAddrPostal(a.postalCode || '');
    setShowAddrForm(true);
  };

  const handleSaveProfile = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    setNotice(null);
    if (phoneCr.trim() && !/^[0-9]{8}$/.test(phoneCr.trim())) {
      setError('El teléfono de Costa Rica debe tener 8 dígitos.');
      return;
    }
    setBusy(true);
    try {
      await updateMyProfile({
        fullName: fullName.trim(),
        phoneCr: phoneCr.trim() || null,
      });
      await refreshUser();
      setNotice('Datos personales actualizados.');
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'No pudimos guardar tus datos.');
    } finally {
      setBusy(false);
    }
  };

  const handleSaveAddress = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    setNotice(null);
    if (!/^[0-9]{8}$/.test(addrPhone.trim())) {
      setError('Ingresá un teléfono CR de 8 dígitos para la entrega.');
      return;
    }
    if (addrDetails.trim().length < 10) {
      setError('Las señas exactas deben tener al menos 10 caracteres.');
      return;
    }
    setBusy(true);
    try {
      const payload = {
        label: addrLabel.trim() || 'Dirección',
        recipientName: addrRecipient.trim(),
        phoneCr: addrPhone.trim(),
        province: addrProvince,
        canton: addrCanton,
        district: addrDistrict,
        addressDetails: addrDetails.trim(),
        postalCode: addrPostal.trim() || null,
        isDefault: addresses.length === 0,
      };
      if (editingAddrId) {
        await updateMyAddress(editingAddrId, payload);
        setNotice('Dirección actualizada.');
      } else {
        await createMyAddress(payload);
        setNotice('Dirección agregada a tu libreta.');
      }
      setShowAddrForm(false);
      await loadAll();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'No pudimos guardar la dirección.');
    } finally {
      setBusy(false);
    }
  };

  const handleSetDefault = async (id: string) => {
    setBusy(true);
    try {
      await setDefaultMyAddress(id);
      setNotice('Dirección marcada como principal.');
      await loadAll();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'No pudimos actualizar la dirección principal.');
    } finally {
      setBusy(false);
    }
  };

  const handleDeleteAddress = async (id: string) => {
    setBusy(true);
    try {
      await deleteMyAddress(id);
      setNotice('Dirección eliminada.');
      await loadAll();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'No pudimos eliminar la dirección.');
    } finally {
      setBusy(false);
    }
  };

  const handleStartMfa = async () => {
    setError(null);
    setBusy(true);
    try {
      const res = await setupMfaTotp();
      setMfaSetup({ qrDataUrl: res.qrDataUrl, manualKey: res.manualKey });
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'No pudimos iniciar la configuración.');
    } finally {
      setBusy(false);
    }
  };

  const handleConfirmMfa = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    setBusy(true);
    try {
      const res = await confirmMfaTotp(mfaCode.trim());
      setBackupCodes(res.backupCodes || []);
      setMfaEnabled(true);
      setMfaSetup(null);
      setMfaCode('');
      await refreshUser();
      setNotice('Verificación en dos pasos activada. Guardá tus 8 códigos de respaldo.');
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Código de 6 dígitos incorrecto.');
    } finally {
      setBusy(false);
    }
  };

  const handleChangePassword = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    setNotice(null);
    setBusy(true);
    try {
      await changeAccountPassword({ currentPassword, newPassword });
      setCurrentPassword('');
      setNewPassword('');
      setNotice('Contraseña actualizada con éxito.');
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'No pudimos cambiar la contraseña.');
    } finally {
      setBusy(false);
    }
  };

  const handleRevokeOthers = async () => {
    setBusy(true);
    setError(null);
    try {
      await revokeOtherSessions();
      setNotice('Cerramos el resto de sesiones activas en otros dispositivos.');
      await loadAll();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'No pudimos cerrar las demás sesiones.');
    } finally {
      setBusy(false);
    }
  };

  const handleDeleteAccount = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    if (deleteConfirmText.trim() !== 'ELIMINAR') {
      setError('Escribí exactamente ELIMINAR para confirmar.');
      return;
    }
    setBusy(true);
    try {
      await requestPrivacyDeletion({
        confirmationText: 'ELIMINAR',
        currentPassword: deletePassword || null,
      });
      await signOut();
      navigate('/legal?tab=privacidad', { replace: true });
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'No pudimos procesar el borrado.');
    } finally {
      setBusy(false);
    }
  };

  if (!authLoading && !user) {
    return (
      <main className="mx-auto max-w-xl px-4 py-16 text-center">
        <div className="matte-card rounded-2xl p-8 space-y-4">
          <User className="mx-auto h-10 w-10 text-[var(--accent)]" />
          <h1 className="font-display text-2xl font-bold">Iniciá sesión para gestionar tu perfil</h1>
          <Link
            to="/acceso?next=/mi-perfil"
            className="inline-flex rounded-xl bg-[var(--accent)] px-6 py-3 text-sm font-semibold text-white"
          >
            Iniciar sesión
          </Link>
        </div>
      </main>
    );
  }

  return (
    <main className="relative min-h-[calc(100vh-140px)] overflow-hidden">
      <img
        src="/brand/bg-perfil-3d.jpg"
        alt=""
        aria-hidden="true"
        className="pointer-events-none absolute inset-x-0 top-0 h-80 w-full object-cover opacity-22"
      />
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-x-0 top-0 h-80 bg-gradient-to-b from-[#161618]/65 to-[#161618]"
      />

      <div className="relative z-10 mx-auto max-w-5xl px-4 py-10 sm:px-6 space-y-6">
        <div>
          <h1 className="font-display text-2xl font-bold text-[var(--text-primary)] sm:text-3xl">
            Mi perfil y seguridad
          </h1>
          <p className="mt-1 text-sm text-[var(--text-secondary)]">
            Tus datos de contacto, libreta de direcciones en Costa Rica y control de privacidad.
          </p>
        </div>

        {error && (
          <div className="flex items-center gap-2 rounded-xl border border-red-500/30 bg-red-500/10 px-4 py-3 text-xs text-red-200">
            <AlertCircle className="h-4 w-4 shrink-0" />
            <span>{error}</span>
          </div>
        )}

        {notice && (
          <div className="flex items-center gap-2 rounded-xl border border-emerald-500/30 bg-emerald-500/10 px-4 py-3 text-xs text-emerald-200">
            <CheckCircle2 className="h-4 w-4 shrink-0" />
            <span>{notice}</span>
          </div>
        )}

        {loading ? (
          <div className="matte-card h-72 rounded-2xl animate-pulse" />
        ) : (
          <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
            {/* Datos personales */}
            <section className="matte-card rounded-2xl p-6 space-y-4">
              <div className="flex items-center gap-2">
                <User className="h-4 w-4 text-[var(--accent)]" />
                <h2 className="font-display text-lg font-bold">Datos personales</h2>
              </div>
              <form onSubmit={handleSaveProfile} className="space-y-3.5">
                <div>
                  <label className="mb-1 block text-xs text-[var(--text-secondary)]">
                    Nombre completo
                  </label>
                  <input
                    type="text"
                    required
                    value={fullName}
                    onChange={(e) => setFullName(e.target.value)}
                    className="w-full rounded-xl border border-[var(--hairline)] bg-[#14151a] px-3.5 py-2.5 text-sm text-white focus:border-[var(--accent)] focus:outline-none"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs text-[var(--text-secondary)]">
                    Correo electrónico
                  </label>
                  <input
                    type="email"
                    disabled
                    value={user?.email || ''}
                    className="w-full rounded-xl border border-[var(--hairline)] bg-[#111216] px-3.5 py-2.5 text-sm text-[var(--text-muted)]"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs text-[var(--text-secondary)]">
                    Teléfono CR (8 dígitos)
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
                <button
                  type="submit"
                  disabled={busy}
                  className="rounded-xl bg-[var(--accent)] px-5 py-2.5 text-xs font-semibold text-white hover:bg-[var(--accent-hover)] disabled:opacity-50 cursor-pointer"
                >
                  Guardar cambios
                </button>
              </form>
            </section>

            {/* Seguridad: MFA y sesiones */}
            <section className="matte-card rounded-2xl p-6 space-y-5">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <ShieldCheck className="h-4 w-4 text-[var(--accent)]" />
                  <h2 className="font-display text-lg font-bold">Seguridad</h2>
                </div>
                <span
                  className={`rounded-full px-2.5 py-1 text-[11px] font-semibold ${
                    mfaEnabled
                      ? 'bg-emerald-500/15 text-emerald-300'
                      : 'bg-white/10 text-[var(--text-secondary)]'
                  }`}
                >
                  {mfaEnabled ? '2 pasos activo' : '2 pasos inactivo'}
                </span>
              </div>

              {!mfaEnabled && !mfaSetup && (
                <div className="rounded-xl bg-[var(--bg-canvas)] p-4 border border-[var(--hairline)] space-y-2.5">
                  <p className="text-xs text-[var(--text-secondary)]">
                    Protegé tu cuenta con códigos temporales desde tu celular (Google Authenticator,
                    Authy o Microsoft Authenticator).
                  </p>
                  <button
                    type="button"
                    disabled={busy}
                    onClick={handleStartMfa}
                    className="rounded-xl bg-[var(--bg-surface-hover)] px-4 py-2 text-xs font-semibold text-white hover:bg-[var(--accent)] cursor-pointer"
                  >
                    Activar verificación en dos pasos
                  </button>
                </div>
              )}

              {mfaSetup && (
                <form
                  onSubmit={handleConfirmMfa}
                  className="rounded-xl bg-[var(--bg-canvas)] p-4 border border-[var(--hairline)] space-y-3"
                >
                  <div className="flex flex-col items-center gap-3 sm:flex-row">
                    <img
                      src={mfaSetup.qrDataUrl}
                      alt="Código QR para app autenticadora"
                      className="h-32 w-32 rounded-lg bg-white p-1.5"
                    />
                    <div className="space-y-1.5 text-xs">
                      <p className="font-semibold text-white">
                        Escaneá el QR o ingresá esta clave manual:
                      </p>
                      <code className="block break-all rounded-lg bg-[#14151a] px-2.5 py-1.5 text-[11px] text-[var(--accent)]">
                        {mfaSetup.manualKey}
                      </code>
                    </div>
                  </div>
                  <div className="flex gap-2">
                    <input
                      type="text"
                      required
                      maxLength={6}
                      value={mfaCode}
                      onChange={(e) => setMfaCode(e.target.value.replace(/\D/g, '').slice(0, 6))}
                      placeholder="Código de 6 dígitos"
                      className="flex-1 rounded-xl border border-[var(--hairline)] bg-[#14151a] px-3 py-2 text-sm text-white"
                    />
                    <button
                      type="submit"
                      disabled={busy}
                      className="rounded-xl bg-[var(--accent)] px-4 py-2 text-xs font-semibold text-white cursor-pointer"
                    >
                      Confirmar
                    </button>
                  </div>
                </form>
              )}

              {backupCodes && backupCodes.length > 0 && (
                <div className="rounded-xl border border-amber-500/30 bg-amber-500/10 p-4 space-y-2">
                  <p className="text-xs font-semibold text-amber-100">
                    Guardá estos 8 códigos de respaldo en un lugar seguro (se usan una sola vez):
                  </p>
                  <div className="grid grid-cols-2 gap-1.5 font-mono text-xs text-amber-200">
                    {backupCodes.map((c) => (
                      <span key={c} className="rounded bg-black/30 px-2 py-1 text-center">
                        {c}
                      </span>
                    ))}
                  </div>
                </div>
              )}

              {authProvider === 'LOCAL' && (
                <form onSubmit={handleChangePassword} className="space-y-2.5 border-t border-[var(--hairline)] pt-4">
                  <p className="flex items-center gap-1.5 text-xs font-semibold text-[var(--text-primary)]">
                    <KeyRound className="h-3.5 w-3.5 text-[var(--accent)]" />
                    Cambiar contraseña
                  </p>
                  <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                    <input
                      type="password"
                      required
                      value={currentPassword}
                      onChange={(e) => setCurrentPassword(e.target.value)}
                      placeholder="Contraseña actual"
                      className="rounded-xl border border-[var(--hairline)] bg-[#14151a] px-3 py-2 text-xs text-white"
                    />
                    <input
                      type="password"
                      required
                      minLength={8}
                      value={newPassword}
                      onChange={(e) => setNewPassword(e.target.value)}
                      placeholder="Nueva (mín. 8 caracteres)"
                      className="rounded-xl border border-[var(--hairline)] bg-[#14151a] px-3 py-2 text-xs text-white"
                    />
                  </div>
                  <button
                    type="submit"
                    disabled={busy}
                    className="rounded-xl border border-[var(--hairline)] bg-[var(--bg-canvas)] px-4 py-2 text-xs font-semibold text-white hover:bg-[var(--bg-surface-hover)] cursor-pointer"
                  >
                    Actualizar contraseña
                  </button>
                </form>
              )}

              <div className="flex items-center justify-between border-t border-[var(--hairline)] pt-4 text-xs">
                <span className="text-[var(--text-secondary)]">
                  Sesiones activas registradas: <strong>{Math.max(1, sessions.length)}</strong>
                </span>
                <button
                  type="button"
                  disabled={busy}
                  onClick={handleRevokeOthers}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-white/5 px-3 py-1.5 font-semibold text-[var(--text-primary)] hover:bg-white/10 cursor-pointer"
                >
                  <LogOut className="h-3.5 w-3.5" />
                  Cerrar otras sesiones
                </button>
              </div>
            </section>

            {/* Libreta de múltiples direcciones CR */}
            <section className="matte-card rounded-2xl p-6 space-y-4 lg:col-span-2">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="flex items-center gap-2">
                  <MapPin className="h-4 w-4 text-[var(--accent)]" />
                  <h2 className="font-display text-lg font-bold">
                    Direcciones de envío (Correos de CR)
                  </h2>
                </div>
                <button
                  type="button"
                  onClick={openNewAddressForm}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-[var(--accent)] px-3.5 py-2 text-xs font-semibold text-white hover:bg-[var(--accent-hover)] cursor-pointer"
                >
                  <Plus className="h-3.5 w-3.5" />
                  Agregar dirección
                </button>
              </div>

              {addresses.length === 0 && !showAddrForm ? (
                <p className="text-xs text-[var(--text-secondary)]">
                  Todavía no guardaste direcciones. Agregá tu casa u oficina para comprar en 1 clic.
                </p>
              ) : (
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  {addresses.map((a) => (
                    <div
                      key={a.id}
                      className="flex flex-col justify-between rounded-xl border border-[var(--hairline)] bg-[var(--bg-canvas)] p-4 text-xs space-y-3"
                    >
                      <div>
                        <div className="flex items-center gap-2">
                          <span className="font-semibold text-[var(--text-primary)]">{a.label}</span>
                          {a.isDefault && (
                            <span className="rounded-full bg-[var(--accent)]/15 px-2 py-0.5 text-[10px] font-semibold text-[var(--accent)]">
                              Principal
                            </span>
                          )}
                        </div>
                        <p className="mt-1 text-[var(--text-secondary)]">
                          {a.recipientName} · {a.phoneCr}
                        </p>
                        <p className="text-[var(--text-secondary)]">
                          {a.province}, {a.canton}, {a.district}
                          {a.postalCode ? ` · ${a.postalCode}` : ''}
                        </p>
                        <p className="mt-0.5 text-[var(--text-muted)]">{a.addressDetails}</p>
                      </div>

                      <div className="flex flex-wrap items-center gap-2 border-t border-[var(--hairline)] pt-2.5">
                        <button
                          type="button"
                          onClick={() => openEditAddressForm(a)}
                          className="text-[var(--text-primary)] hover:text-[var(--accent)] font-medium cursor-pointer"
                        >
                          Editar
                        </button>
                        {!a.isDefault && (
                          <button
                            type="button"
                            onClick={() => handleSetDefault(a.id)}
                            className="text-[var(--text-secondary)] hover:text-white font-medium cursor-pointer"
                          >
                            Hacer principal
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => handleDeleteAddress(a.id)}
                          className="ml-auto inline-flex items-center gap-1 text-red-400 hover:text-red-300 cursor-pointer"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                          Quitar
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              )}

              {showAddrForm && (
                <form
                  onSubmit={handleSaveAddress}
                  className="rounded-xl border border-[var(--accent)]/40 bg-[var(--bg-canvas)] p-4 space-y-3"
                >
                  <p className="text-xs font-semibold text-white">
                    {editingAddrId ? 'Editar dirección guardada' : 'Nueva dirección de envío'}
                  </p>
                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                    <input
                      type="text"
                      required
                      value={addrLabel}
                      onChange={(e) => setAddrLabel(e.target.value)}
                      placeholder="Etiqueta (Casa, Oficina...)"
                      className="rounded-xl border border-[var(--hairline)] bg-[#14151a] px-3 py-2 text-xs text-white"
                    />
                    <input
                      type="text"
                      required
                      value={addrRecipient}
                      onChange={(e) => setAddrRecipient(e.target.value)}
                      placeholder="Nombre quien recibe"
                      className="rounded-xl border border-[var(--hairline)] bg-[#14151a] px-3 py-2 text-xs text-white"
                    />
                    <input
                      type="tel"
                      required
                      maxLength={8}
                      value={addrPhone}
                      onChange={(e) => setAddrPhone(e.target.value.replace(/\D/g, '').slice(0, 8))}
                      placeholder="Teléfono (8 dígitos)"
                      className="rounded-xl border border-[var(--hairline)] bg-[#14151a] px-3 py-2 text-xs text-white"
                    />
                  </div>

                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                    <CustomSelect
                      value={addrProvince}
                      onChange={(val) => {
                        setAddrProvince(val);
                        const p = provinces.find((x) => x.name === val);
                        const c = p?.cantons[0];
                        setAddrCanton(c?.name || '');
                        setAddrDistrict(c?.districts[0] || '');
                      }}
                      options={provinces.map((p) => ({ value: p.name, label: p.name }))}
                      ariaLabel="Provincia"
                    />
                    <CustomSelect
                      value={addrCanton}
                      onChange={(val) => {
                        setAddrCanton(val);
                        const c = currentProvince?.cantons.find((x) => x.name === val);
                        setAddrDistrict(c?.districts[0] || '');
                      }}
                      options={(currentProvince?.cantons || []).map((c) => ({
                        value: c.name,
                        label: c.name,
                      }))}
                      ariaLabel="Cantón"
                    />
                    <CustomSelect
                      value={addrDistrict}
                      onChange={setAddrDistrict}
                      options={(currentCanton?.districts || []).map((d) => ({
                        value: d,
                        label: d,
                      }))}
                      ariaLabel="Distrito"
                    />
                  </div>

                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-4">
                    <input
                      type="text"
                      required
                      minLength={10}
                      value={addrDetails}
                      onChange={(e) => setAddrDetails(e.target.value)}
                      placeholder="Señas exactas (mín. 10 caracteres)"
                      className="sm:col-span-3 rounded-xl border border-[var(--hairline)] bg-[#14151a] px-3 py-2 text-xs text-white"
                    />
                    <input
                      type="text"
                      maxLength={10}
                      value={addrPostal}
                      onChange={(e) => setAddrPostal(e.target.value)}
                      placeholder="Código postal"
                      className="rounded-xl border border-[var(--hairline)] bg-[#14151a] px-3 py-2 text-xs text-white"
                    />
                  </div>

                  <div className="flex gap-2">
                    <button
                      type="submit"
                      disabled={busy}
                      className="rounded-xl bg-[var(--accent)] px-4 py-2 text-xs font-semibold text-white cursor-pointer"
                    >
                      Guardar dirección
                    </button>
                    <button
                      type="button"
                      onClick={() => setShowAddrForm(false)}
                      className="rounded-xl border border-[var(--hairline)] px-4 py-2 text-xs text-[var(--text-secondary)] cursor-pointer"
                    >
                      Cancelar
                    </button>
                  </div>
                </form>
              )}
            </section>

            {/* Privacidad y control de datos (Ley 8968) */}
            <section
              id="privacidad"
              className="matte-card rounded-2xl p-6 space-y-4 lg:col-span-2"
            >
              <div>
                <h2 className="font-display text-lg font-bold text-[var(--text-primary)]">
                  Privacidad y control de tus datos
                </h2>
                <p className="mt-1 text-xs text-[var(--text-secondary)]">
                  De acuerdo con la Ley N.° 8968 de Costa Rica, podés descargar una copia de tu
                  información o solicitar el borrado de tu cuenta en cualquier momento (plazo máximo
                  5 días hábiles).
                </p>
              </div>

              <div className="flex flex-wrap gap-3">
                <a
                  href="/api/v1/me/privacy/export"
                  className="inline-flex items-center gap-2 rounded-xl border border-[var(--hairline)] bg-[var(--bg-canvas)] px-4 py-2.5 text-xs font-semibold text-white hover:bg-[var(--bg-surface-hover)]"
                >
                  <Download className="h-4 w-4 text-[var(--accent)]" />
                  Descargar copia de mis datos
                </a>

                <button
                  type="button"
                  onClick={() => setShowDeleteBox((prev) => !prev)}
                  className="inline-flex items-center gap-2 rounded-xl border border-red-500/35 bg-red-500/10 px-4 py-2.5 text-xs font-semibold text-red-200 hover:bg-red-500/20 cursor-pointer"
                >
                  <Trash2 className="h-4 w-4" />
                  Eliminar mi cuenta
                </button>
              </div>

              {showDeleteBox && (
                <form
                  onSubmit={handleDeleteAccount}
                  className="rounded-xl border border-red-500/35 bg-red-500/10 p-4 space-y-3"
                >
                  <p className="text-xs text-red-100">
                    Esta acción anonimiza tu perfil, direcciones y fotos privadas (se conservan solo
                    los comprobantes fiscales por ley tributaria CR). Escribí{' '}
                    <strong>ELIMINAR</strong> para confirmar.
                  </p>
                  <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                    <input
                      type="text"
                      required
                      value={deleteConfirmText}
                      onChange={(e) => setDeleteConfirmText(e.target.value)}
                      placeholder="Escribí ELIMINAR"
                      className="rounded-xl border border-red-400/40 bg-[#14151a] px-3 py-2 text-xs text-white"
                    />
                    {authProvider === 'LOCAL' && (
                      <input
                        type="password"
                        value={deletePassword}
                        onChange={(e) => setDeletePassword(e.target.value)}
                        placeholder="Tu contraseña actual"
                        className="rounded-xl border border-red-400/40 bg-[#14151a] px-3 py-2 text-xs text-white"
                      />
                    )}
                  </div>
                  <div className="flex gap-2">
                    <button
                      type="submit"
                      disabled={busy}
                      className="rounded-xl bg-red-600 px-4 py-2 text-xs font-semibold text-white hover:bg-red-700 cursor-pointer"
                    >
                      Confirmar eliminación
                    </button>
                    <button
                      type="button"
                      onClick={() => setShowDeleteBox(false)}
                      className="rounded-xl border border-white/15 px-4 py-2 text-xs text-zinc-200 cursor-pointer"
                    >
                      Cancelar
                    </button>
                  </div>
                </form>
              )}
            </section>
          </div>
        )}
      </div>
    </main>
  );
}
