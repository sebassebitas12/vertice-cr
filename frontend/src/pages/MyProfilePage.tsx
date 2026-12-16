import { Claims, ConsentCenter } from '../components/LegalControls';
import { useEffect, useMemo, useState, type FormEvent } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import {
  AlertCircle,
  CheckCircle2,
  Download,
  Eye,
  EyeOff,
  KeyRound,
  Lock,
  LogOut,
  MapPin,
  Monitor,
  Plus,
  ShieldCheck,
  Smartphone,
  Trash2,
  User,
} from 'lucide-react';
import CustomSelect from '../components/ui/CustomSelect';
import PasswordStrength from '../components/auth/PasswordStrength';
import { useAuth } from '../context/AuthContext';
import {
  changeAccountPassword,
  confirmMfaTotp,
  createMyAddress,
  deleteMyAddress,
  disableMfaTotp,
  fetchCrGeo,
  fetchMyProfileDetail,
  listActiveSessions,
  listMyAddresses,
  requestPrivacyDeletion,
  revokeOtherSessions,
  setAccountPassword,
  setDefaultMyAddress,
  setupMfaTotp,
  updateMyAddress,
  updateMyProfile,
  type ActiveSessionDto,
  type CrProvince,
  type UserAddress,
} from '../api/clientAreaApi';
import { ApiError } from '../api/client';

type ProfileTab = 'personal' | 'addresses' | 'security' | 'privacy';

const HASH_TO_TAB: Record<string, ProfileTab> = {
  '#datos': 'personal',
  '#direcciones': 'addresses',
  '#seguridad': 'security',
  '#privacidad': 'privacy',
};

function normalizePhoneCrInput(raw: string): string {
  const digits = raw.replace(/\D/g, '');
  if (digits.length > 8 && digits.startsWith('506')) {
    return digits.slice(3, 11);
  }
  return digits.slice(0, 8);
}

function formatDeviceName(ua?: string | null): string {
  const raw = String(ua || '').trim();
  if (!raw || raw.toLowerCase() === 'node') return 'Dispositivo conectado';
  const browser = raw.includes('Edg/')
    ? 'Edge'
    : raw.includes('Chrome/')
      ? 'Chrome'
      : raw.includes('Firefox/')
        ? 'Firefox'
        : raw.includes('Safari/')
          ? 'Safari'
          : 'Navegador web';
  const os = raw.includes('Windows')
    ? 'Windows'
    : raw.includes('iPhone') || raw.includes('iPad')
      ? 'iPhone / iPad'
      : raw.includes('Android')
        ? 'Android'
        : raw.includes('Mac OS')
          ? 'Mac'
          : raw.includes('Linux')
            ? 'Linux'
            : '';
  return os ? `${browser} en ${os}` : browser;
}

function formatDeviceDate(iso?: string | null): string {
  if (!iso) return 'Actividad reciente';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return 'Actividad reciente';
  return d.toLocaleString('es-CR', {
    day: '2-digit',
    month: 'short',
    hour: '2-digit',
    minute: '2-digit',
  });
}

function getInitials(name?: string | null): string {
  const parts = String(name || 'VC')
    .trim()
    .split(/\s+/)
    .filter(Boolean);
  if (parts.length === 0) return 'VC';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0]}${parts[1][0]}`.toUpperCase();
}

export default function MyProfilePage() {
  const location = useLocation();
  const navigate = useNavigate();
  const { user, loading: authLoading, refreshUser, signOut } = useAuth();

  const [activeTab, setActiveTab] = useState<ProfileTab>(
    () => HASH_TO_TAB[location.hash.toLowerCase()] || 'personal'
  );

  const [fullName, setFullName] = useState('');
  const [phoneCr, setPhoneCr] = useState('');
  const [authProvider, setAuthProvider] = useState<string>('LOCAL');
  const [emailVerified, setEmailVerified] = useState(false);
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
  const [editingAddrWasDefault, setEditingAddrWasDefault] = useState(false);
  const [addrLabel, setAddrLabel] = useState('Casa');
  const [addrRecipient, setAddrRecipient] = useState('');
  const [addrPhone, setAddrPhone] = useState('');
  const [addrProvince, setAddrProvince] = useState('San José');
  const [addrCanton, setAddrCanton] = useState('Desamparados');
  const [addrDistrict, setAddrDistrict] = useState('Desamparados');
  const [addrDetails, setAddrDetails] = useState('');
  const [addrPostal, setAddrPostal] = useState('');
  const [addrFieldErrors, setAddrFieldErrors] = useState<{
    label?: string;
    recipient?: string;
    phone?: string;
    details?: string;
  }>({});

  // Verificación en dos pasos
  const [mfaSetup, setMfaSetup] = useState<{ qrDataUrl: string; manualKey: string } | null>(null);
  const [mfaCode, setMfaCode] = useState('');
  const [backupCodes, setBackupCodes] = useState<string[] | null>(null);
  const [showDisableMfa, setShowDisableMfa] = useState(false);
  const [disableMfaCode, setDisableMfaCode] = useState('');
  const [disableMfaPassword, setDisableMfaPassword] = useState('');
  const [showDisableMfaPw, setShowDisableMfaPw] = useState(false);

  // Confirmaciones de acciones destructivas
  const [confirmDeleteAddrId, setConfirmDeleteAddrId] = useState<string | null>(null);
  const [confirmRevokeOthers, setConfirmRevokeOthers] = useState(false);

  // Contraseña
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [showCurrentPw, setShowCurrentPw] = useState(false);
  const [showNewPw, setShowNewPw] = useState(false);

  // Eliminación de cuenta
  const [showDeleteBox, setShowDeleteBox] = useState(false);
  const [deleteConfirmText, setDeleteConfirmText] = useState('');
  const [deletePassword, setDeletePassword] = useState('');
  const [showDeletePw, setShowDeletePw] = useState(false);

  useEffect(() => {
    const mapped = HASH_TO_TAB[location.hash.toLowerCase()];
    if (mapped) {
      setActiveTab(mapped);
    }
  }, [location.hash]);

  useEffect(() => {
    const prev = document.title;
    document.title = 'Mi perfil y seguridad · Vértice CR';
    return () => {
      document.title = prev;
    };
  }, []);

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
      setEmailVerified(Boolean(u.emailVerified));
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

  const lastActivityLabel = useMemo(() => {
    if (sessions.length === 0) return 'En este dispositivo';
    const sorted = [...sessions].sort(
      (a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime()
    );
    return formatDeviceDate(sorted[0]?.createdAt);
  }, [sessions]);

  const openNewAddressForm = () => {
    setEditingAddrId(null);
    setEditingAddrWasDefault(false);
    setAddrLabel('Casa');
    setAddrRecipient(fullName);
    setAddrPhone(phoneCr);
    setAddrProvince('San José');
    setAddrCanton('Desamparados');
    setAddrDistrict('Desamparados');
    setAddrDetails('');
    setAddrPostal('');
    setAddrFieldErrors({});
    setShowAddrForm(true);
  };

  const openEditAddressForm = (a: UserAddress) => {
    setEditingAddrId(a.id);
    setEditingAddrWasDefault(Boolean(a.isDefault));
    setAddrLabel(a.label);
    setAddrRecipient(a.recipientName);
    setAddrPhone(a.phoneCr);
    setAddrProvince(a.province);
    setAddrCanton(a.canton);
    setAddrDistrict(a.district);
    setAddrDetails(a.addressDetails);
    setAddrPostal(a.postalCode || '');
    setAddrFieldErrors({});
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
    const nextErrs: { label?: string; recipient?: string; phone?: string; details?: string } = {};
    if (!addrLabel.trim()) nextErrs.label = 'Indicá una etiqueta (ej. Casa u Oficina).';
    if (addrRecipient.trim().length < 2) nextErrs.recipient = 'Escribí el nombre de quien recibe.';
    if (!/^[0-9]{8}$/.test(addrPhone.trim())) {
      nextErrs.phone = 'Ingresá un teléfono CR de 8 dígitos.';
    }
    if (addrDetails.trim().length < 5) {
      nextErrs.details = 'Las señas exactas deben tener al menos 5 caracteres.';
    }
    setAddrFieldErrors(nextErrs);
    if (Object.keys(nextErrs).length > 0) {
      setError('Completá los campos obligatorios marcados en rojo.');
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
        isDefault: editingAddrId ? editingAddrWasDefault : addresses.length === 0,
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
    setError(null);
    setNotice(null);
    setBusy(true);
    try {
      await setDefaultMyAddress(id);
      setNotice('Dirección marcada como principal.');
      await loadAll();
    } catch (err) {
      setError(
        err instanceof ApiError ? err.message : 'No pudimos actualizar la dirección principal.'
      );
    } finally {
      setBusy(false);
    }
  };

  const handleDeleteAddress = async (id: string) => {
    setError(null);
    setNotice(null);
    setBusy(true);
    try {
      await deleteMyAddress(id);
      setConfirmDeleteAddrId(null);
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
    setNotice(null);
    setBusy(true);
    try {
      const res = await setupMfaTotp();
      setMfaSetup({ qrDataUrl: res.qrDataUrl, manualKey: res.manualKey });
    } catch (err) {
      setError(
        err instanceof ApiError ? err.message : 'No pudimos iniciar la verificación en dos pasos.'
      );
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
      setNotice('Verificación en dos pasos activada. Guardá tus códigos de recuperación.');
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'El código de 6 dígitos no es válido.');
    } finally {
      setBusy(false);
    }
  };

  const handleDisableMfa = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    setNotice(null);
    if (!disableMfaCode.trim()) {
      setError('Ingresá tu código de 6 dígitos o uno de tus códigos de respaldo.');
      return;
    }
    setBusy(true);
    try {
      await disableMfaTotp({
        code: disableMfaCode.trim(),
        currentPassword: authProvider === 'LOCAL' ? disableMfaPassword : null,
      });
      setMfaEnabled(false);
      setBackupCodes(null);
      setShowDisableMfa(false);
      setDisableMfaCode('');
      setDisableMfaPassword('');
      setShowDisableMfaPw(false);
      await refreshUser();
      setNotice('Verificación en dos pasos desactivada en tu cuenta.');
    } catch (err) {
      setError(
        err instanceof ApiError ? err.message : 'No pudimos desactivar la verificación en dos pasos.'
      );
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
      setNotice('Contraseña actualizada. Cerramos el acceso en otros dispositivos por seguridad.');
      await loadAll();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'No pudimos cambiar la contraseña.');
    } finally {
      setBusy(false);
    }
  };

  const handleSetInitialPassword = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    setNotice(null);
    setBusy(true);
    try {
      await setAccountPassword(newPassword);
      setNewPassword('');
      setAuthProvider('LOCAL');
      setNotice('Contraseña creada. Ahora podés iniciar sesión con Google o con correo y contraseña.');
      await refreshUser();
      await loadAll();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'No pudimos crear la contraseña.');
    } finally {
      setBusy(false);
    }
  };

  const handleRevokeOthers = async () => {
    setError(null);
    setNotice(null);
    setBusy(true);
    try {
      await revokeOtherSessions();
      setConfirmRevokeOthers(false);
      setNotice('Cerramos tu cuenta en los demás dispositivos.');
      await loadAll();
    } catch (err) {
      setError(
        err instanceof ApiError ? err.message : 'No pudimos cerrar los otros dispositivos.'
      );
    } finally {
      setBusy(false);
    }
  };

  const handleDeleteAccount = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    if (deleteConfirmText.trim().toUpperCase() !== 'ELIMINAR') {
      setError('Escribí exactamente ELIMINAR para confirmar.');
      return;
    }
    setBusy(true);
    try {
      await requestPrivacyDeletion({
        confirmationText: 'ELIMINAR',
        currentPassword: authProvider === 'LOCAL' ? deletePassword : null,
      });
      await signOut();
      navigate('/');
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'No pudimos completar la solicitud.');
    } finally {
      setBusy(false);
    }
  };

  if (authLoading) {
    return (
      <main className="mx-auto max-w-6xl px-4 py-12 sm:px-6">
        <div className="matte-card h-72 rounded-2xl animate-pulse" />
      </main>
    );
  }

  if (!user) {
    return (
      <main className="mx-auto max-w-xl px-4 py-16 sm:px-6">
        <section className="matte-card rounded-2xl p-8 text-center space-y-4">
          <User className="mx-auto h-10 w-10 text-[var(--accent)]" />
          <h1 className="font-display text-2xl font-bold text-[var(--text-primary)]">
            Iniciá sesión para ver tu perfil
          </h1>
          <p className="text-sm text-[var(--text-secondary)]">
            Desde aquí administrás tus datos, direcciones de envío en Costa Rica, seguridad de
            acceso y privacidad.
          </p>
          <Link
            to={`/acceso?next=${encodeURIComponent(location.pathname + location.hash)}`}
            className="inline-flex items-center gap-2 rounded-full bg-[var(--accent)] px-6 py-3 text-sm font-semibold text-white hover:bg-[var(--accent-hover)]"
          >
            Iniciar sesión
          </Link>
        </section>
      </main>
    );
  }

  const navItems: Array<{
    id: ProfileTab;
    label: string;
    shortLabel: string;
    icon: typeof User;
    meta?: string;
  }> = [
    { id: 'personal', label: 'Datos personales', shortLabel: 'Datos', icon: User },
    {
      id: 'addresses',
      label: 'Direcciones',
      shortLabel: 'Direcciones',
      icon: MapPin,
      meta: `${addresses.length}`,
    },
    {
      id: 'security',
      label: 'Seguridad',
      shortLabel: 'Seguridad',
      icon: ShieldCheck,
      meta: mfaEnabled ? 'Activa' : 'Básica',
    },
    { id: 'privacy', label: 'Privacidad', shortLabel: 'Privacidad', icon: Lock },
  ];

  return (
    <main className="mx-auto max-w-6xl px-4 py-8 sm:px-6 sm:py-10">
      {/* Encabezado */}
      <header className="mb-6 flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className="font-display text-2xl font-bold text-[var(--text-primary)] sm:text-3xl">
            Mi perfil, seguridad y privacidad
          </h1>
          <p className="mt-1 text-sm text-[var(--text-secondary)]">
            Administrá tus datos personales, tus direcciones de envío en Costa Rica y el cuidado de
            tu cuenta.
          </p>
        </div>

        <button
          type="button"
          onClick={async () => {
            await signOut();
            navigate('/');
          }}
          className="inline-flex items-center gap-1.5 self-start rounded-xl border border-[var(--hairline)] bg-[var(--bg-surface)] px-3.5 py-2 text-xs font-semibold text-[var(--text-secondary)] transition hover:bg-[var(--bg-surface-hover)] hover:text-[var(--text-primary)] sm:self-auto cursor-pointer"
        >
          <LogOut className="h-3.5 w-3.5" />
          Cerrar sesión
        </button>
      </header>

      {error && (
        <div
          role="alert"
          className="alert-danger mb-5 flex items-center gap-2 rounded-xl border px-4 py-3 text-sm"
        >
          <AlertCircle className="h-4 w-4 shrink-0" />
          <span>{error}</span>
        </div>
      )}
      {notice && (
        <div
          role="status"
          className="alert-success mb-5 flex items-center gap-2 rounded-xl border px-4 py-3 text-sm"
        >
          <CheckCircle2 className="h-4 w-4 shrink-0" />
          <span>{notice}</span>
        </div>
      )}

      {loading ? (
        <div className="matte-card h-80 rounded-2xl animate-pulse" />
      ) : (
        <div className="flex flex-col gap-6 lg:flex-row lg:items-start">
          {/* Navegación lateral en escritorio */}
          <aside className="hidden w-[240px] shrink-0 space-y-4 lg:block">
            <div className="matte-card rounded-2xl p-4 space-y-3">
              <div className="flex items-center gap-3">
                <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-[var(--accent)] font-display text-sm font-bold text-white">
                  {getInitials(fullName || user.fullName)}
                </div>
                <div className="min-w-0">
                  <p className="truncate text-sm font-semibold text-[var(--text-primary)]">
                    {fullName || user.fullName}
                  </p>
                  <p className="truncate text-xs text-[var(--text-muted)]">{user.email}</p>
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-2 border-t border-[var(--hairline)] pt-3 text-[11px]">
                <span
                  className={`${mfaEnabled ? 'badge-success' : 'badge-warn'} rounded-full px-2.5 py-0.5 font-semibold`}
                >
                  {mfaEnabled ? 'Verificación en 2 pasos activa' : 'Verificación en 2 pasos inactiva'}
                </span>
              </div>
              <p className="text-[11px] text-[var(--text-muted)]">
                Último acceso: <span className="text-[var(--text-secondary)]">{lastActivityLabel}</span>
              </p>
            </div>

            <nav
              aria-label="Secciones de mi cuenta"
              className="matte-card rounded-2xl p-2 space-y-1"
            >
              {navItems.map((item) => {
                const Icon = item.icon;
                const active = activeTab === item.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => {
                      setActiveTab(item.id);
                      setError(null);
                      setNotice(null);
                    }}
                    className={`flex w-full items-center gap-3 rounded-xl px-3 py-2.5 text-sm font-medium transition cursor-pointer ${
                      active
                        ? 'bg-[var(--accent)] text-white'
                        : 'text-[var(--text-secondary)] hover:bg-[var(--bg-surface-hover)] hover:text-[var(--text-primary)]'
                    }`}
                  >
                    <Icon className="h-4 w-4 shrink-0" />
                    <span className="flex-1 text-left">{item.label}</span>
                    {item.meta && (
                      <span
                        className={`rounded-full px-2 py-0.5 text-[11px] font-semibold ${
                          active
                            ? 'bg-white/20 text-white'
                            : 'bg-[var(--bg-elevated)] text-[var(--text-muted)]'
                        }`}
                      >
                        {item.meta}
                      </span>
                    )}
                  </button>
                );
              })}
            </nav>
          </aside>

          {/* Resumen compacto + pestañas en el mismo lugar para móvil (< lg) */}
          <div className="space-y-4 lg:hidden">
            <div className="matte-card flex items-center gap-3 rounded-2xl p-4">
              <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-[var(--accent)] font-display text-sm font-bold text-white">
                {getInitials(fullName || user.fullName)}
              </div>
              <div className="min-w-0 flex-1">
                <p className="truncate text-sm font-semibold text-[var(--text-primary)]">
                  {fullName || user.fullName}
                </p>
                <p className="truncate text-xs text-[var(--text-muted)]">{user.email}</p>
              </div>
              <span
                className={`${mfaEnabled ? 'badge-success' : 'badge-warn'} shrink-0 rounded-full px-2.5 py-0.5 text-[11px] font-semibold`}
              >
                {mfaEnabled ? 'Protegida' : 'Básica'}
              </span>
            </div>

            <nav
              aria-label="Secciones de mi cuenta"
              className="grid grid-cols-2 gap-1.5 rounded-2xl border border-[var(--hairline)] bg-[var(--bg-surface)] p-1.5 sm:grid-cols-4"
            >
              {navItems.map((item) => {
                const active = activeTab === item.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => {
                      setActiveTab(item.id);
                      setError(null);
                      setNotice(null);
                    }}
                    className={`rounded-xl px-2 py-2 text-xs font-semibold transition cursor-pointer ${
                      active
                        ? 'bg-[var(--accent)] text-white'
                        : 'text-[var(--text-secondary)] hover:bg-[var(--bg-surface-hover)]'
                    }`}
                  >
                    {item.shortLabel}
                  </button>
                );
              })}
            </nav>
          </div>

          {/* Panel de contenido activo */}
          <div className="min-w-0 flex-1 space-y-6">
            {/* 1. DATOS PERSONALES */}
            {activeTab === 'personal' && (
              <section className="matte-card rounded-2xl p-6 space-y-5">
                <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--hairline)] pb-4">
                  <div>
                    <h2 className="font-display text-lg font-bold text-[var(--text-primary)]">
                      Datos personales
                    </h2>
                    <p className="mt-0.5 text-xs text-[var(--text-secondary)]">
                      Usamos tu nombre y teléfono para coordinar entregas y avisos de tus pedidos.
                    </p>
                  </div>
                  <span
                    className={`${emailVerified ? 'badge-success' : 'badge-warn'} rounded-full px-2.5 py-1 text-xs font-semibold`}
                  >
                    {emailVerified ? 'Correo verificado' : 'Pendiente de verificar'}
                  </span>
                </div>

                <form onSubmit={handleSaveProfile} className="space-y-4">
                  <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                    <div>
                      <label className="mb-1.5 block text-xs font-medium text-[var(--text-secondary)]">
                        Nombre completo
                      </label>
                      <input
                        type="text"
                        required
                        minLength={2}
                        value={fullName}
                        onChange={(e) => setFullName(e.target.value)}
                        className="w-full rounded-xl border border-[var(--hairline)] bg-[var(--bg-canvas)] px-3.5 py-2.5 text-sm text-[var(--text-primary)] focus:border-[var(--accent)] focus:outline-none"
                      />
                    </div>
                    <div>
                      <label className="mb-1.5 block text-xs font-medium text-[var(--text-secondary)]">
                        Teléfono Costa Rica (8 dígitos)
                      </label>
                      <input
                        type="tel"
                        inputMode="numeric"
                        maxLength={16}
                        value={phoneCr}
                        onChange={(e) => setPhoneCr(normalizePhoneCrInput(e.target.value))}
                        placeholder="00000000"
                        className="w-full rounded-xl border border-[var(--hairline)] bg-[var(--bg-canvas)] px-3.5 py-2.5 text-sm text-[var(--text-primary)] focus:border-[var(--accent)] focus:outline-none"
                      />
                    </div>
                  </div>

                  <div>
                    <label className="mb-1.5 block text-xs font-medium text-[var(--text-secondary)]">
                      Correo electrónico principal
                    </label>
                    <div className="flex items-center justify-between rounded-xl border border-[var(--hairline)] bg-[var(--bg-elevated)] px-3.5 py-2.5 text-sm text-[var(--text-secondary)]">
                      <span className="truncate">{user.email}</span>
                      <span
                        className={`ml-3 shrink-0 text-xs font-semibold ${
                          emailVerified
                            ? 'text-emerald-600 dark:text-emerald-400'
                            : 'text-amber-600 dark:text-amber-400'
                        }`}
                      >
                        {emailVerified ? 'Verificado' : 'Sin verificar'}
                      </span>
                    </div>
                    <p className="mt-1.5 text-xs text-[var(--text-muted)]">
                      Acceso actual:{' '}
                      {authProvider === 'GOOGLE'
                        ? 'Cuenta de Google'
                        : 'Correo y contraseña'}
                    </p>
                  </div>

                  <div className="flex justify-end pt-2">
                    <button
                      type="submit"
                      disabled={busy}
                      className="rounded-xl bg-[var(--accent)] px-5 py-2.5 text-sm font-semibold text-white transition hover:bg-[var(--accent-hover)] disabled:opacity-50 cursor-pointer"
                    >
                      {busy ? 'Guardando...' : 'Guardar cambios'}
                    </button>
                  </div>
                </form>
              </section>
            )}

            {/* 2. DIRECCIONES */}
            {activeTab === 'addresses' && (
              <section className="matte-card rounded-2xl p-6 space-y-5">
                <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[var(--hairline)] pb-4">
                  <div>
                    <h2 className="font-display text-lg font-bold text-[var(--text-primary)]">
                      Mis direcciones de envío
                    </h2>
                    <p className="mt-0.5 text-xs text-[var(--text-secondary)]">
                      Elegí cualquiera de estas direcciones al finalizar tu compra con Correos de
                      Costa Rica.
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={openNewAddressForm}
                    className="inline-flex items-center gap-1.5 rounded-xl bg-[var(--accent)] px-4 py-2 text-xs font-semibold text-white transition hover:bg-[var(--accent-hover)] cursor-pointer"
                  >
                    <Plus className="h-3.5 w-3.5" />
                    Agregar dirección
                  </button>
                </div>

                {addresses.length === 0 && !showAddrForm ? (
                  <div className="rounded-xl border border-dashed border-[var(--hairline)] bg-[var(--bg-canvas)] p-6 text-center space-y-2">
                    <MapPin className="mx-auto h-6 w-6 text-[var(--accent)]" />
                    <p className="text-sm font-medium text-[var(--text-primary)]">
                      Todavía no tenés direcciones guardadas
                    </p>
                    <p className="text-xs text-[var(--text-secondary)]">
                      Guardá tu casa o lugar de trabajo para completar tus compras más rápido.
                    </p>
                  </div>
                ) : (
                  <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-2">
                    {addresses.map((a) => (
                      <article
                        key={a.id}
                        className="flex flex-col justify-between rounded-xl border border-[var(--hairline)] bg-[var(--bg-canvas)] p-4 text-xs space-y-3"
                      >
                        <div className="space-y-1">
                          <div className="flex items-center gap-2">
                            <MapPin className="h-3.5 w-3.5 shrink-0 text-[var(--accent)]" />
                            <span className="text-sm font-semibold text-[var(--text-primary)]">
                              {a.label}
                            </span>
                            {a.isDefault && (
                              <span className="badge-info ml-auto rounded-full px-2.5 py-0.5 text-[10px] font-semibold">
                                Principal
                              </span>
                            )}
                          </div>
                          <p className="text-[var(--text-secondary)]">
                            {a.recipientName} · {a.phoneCr}
                          </p>
                          <p className="text-[var(--text-secondary)]">
                            {a.province}, {a.canton}, {a.district}
                            {a.postalCode ? ` (${a.postalCode})` : ''}
                          </p>
                          <p className="text-[var(--text-muted)]">{a.addressDetails}</p>
                        </div>

                        <div className="flex flex-wrap items-center gap-3 border-t border-[var(--hairline)] pt-3">
                          <button
                            type="button"
                            onClick={() => openEditAddressForm(a)}
                            className="font-semibold text-[var(--text-primary)] hover:text-[var(--accent)] cursor-pointer"
                          >
                            Editar
                          </button>
                          {!a.isDefault && (
                            <button
                              type="button"
                              onClick={() => handleSetDefault(a.id)}
                              className="font-medium text-[var(--text-secondary)] hover:text-[var(--text-primary)] cursor-pointer"
                            >
                              Hacer principal
                            </button>
                          )}
                          {confirmDeleteAddrId === a.id ? (
                            <div className="ml-auto inline-flex items-center gap-2">
                              <button
                                type="button"
                                disabled={busy}
                                onClick={() => void handleDeleteAddress(a.id)}
                                className="rounded-lg bg-red-600 px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-red-700 disabled:opacity-50 cursor-pointer"
                              >
                                Confirmar
                              </button>
                              <button
                                type="button"
                                onClick={() => setConfirmDeleteAddrId(null)}
                                className="text-[11px] font-medium text-[var(--text-secondary)] hover:text-[var(--text-primary)] cursor-pointer"
                              >
                                Cancelar
                              </button>
                            </div>
                          ) : (
                            <button
                              type="button"
                              onClick={() => setConfirmDeleteAddrId(a.id)}
                              className="ml-auto inline-flex items-center gap-1 font-medium text-red-600 dark:text-red-400 hover:underline cursor-pointer"
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                              Quitar
                            </button>
                          )}
                        </div>
                      </article>
                    ))}
                  </div>
                )}

                {showAddrForm && (
                  <form
                    noValidate
                    onSubmit={handleSaveAddress}
                    className="rounded-xl border border-[var(--accent)]/40 bg-[var(--bg-canvas)] p-5 space-y-4"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <p className="text-sm font-semibold text-[var(--text-primary)]">
                        {editingAddrId ? 'Editar dirección guardada' : 'Nueva dirección de envío'}
                      </p>
                      <span className="text-[11px] text-[var(--text-muted)]">
                        Campos con <span className="font-semibold text-[var(--accent)]">*</span> son obligatorios
                      </span>
                    </div>
                    <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                      <div>
                        <label className="mb-1 block text-xs text-[var(--text-secondary)]">
                          Etiqueta <span className="font-semibold text-[var(--accent)]">*</span>
                        </label>
                        <input
                          type="text"
                          required
                          aria-invalid={Boolean(addrFieldErrors.label)}
                          value={addrLabel}
                          onChange={(e) => {
                            setAddrLabel(e.target.value);
                            if (addrFieldErrors.label) setAddrFieldErrors((p) => ({ ...p, label: undefined }));
                          }}
                          placeholder="Casa, Oficina..."
                          className={`w-full rounded-xl border bg-[var(--bg-surface)] px-3 py-2.5 text-xs text-[var(--text-primary)] focus:outline-none ${
                            addrFieldErrors.label
                              ? 'border-red-500 ring-1 ring-red-500/40'
                              : 'border-[var(--hairline)] focus:border-[var(--accent)]'
                          }`}
                        />
                        {addrFieldErrors.label && (
                          <p className="mt-1 text-[11px] font-medium text-red-500">{addrFieldErrors.label}</p>
                        )}
                      </div>
                      <div>
                        <label className="mb-1 block text-xs text-[var(--text-secondary)]">
                          Nombre quien recibe <span className="font-semibold text-[var(--accent)]">*</span>
                        </label>
                        <input
                          type="text"
                          required
                          aria-invalid={Boolean(addrFieldErrors.recipient)}
                          value={addrRecipient}
                          onChange={(e) => {
                            setAddrRecipient(e.target.value);
                            if (addrFieldErrors.recipient) setAddrFieldErrors((p) => ({ ...p, recipient: undefined }));
                          }}
                          placeholder="Ej. Andrea Mora"
                          className={`w-full rounded-xl border bg-[var(--bg-surface)] px-3 py-2.5 text-xs text-[var(--text-primary)] focus:outline-none ${
                            addrFieldErrors.recipient
                              ? 'border-red-500 ring-1 ring-red-500/40'
                              : 'border-[var(--hairline)] focus:border-[var(--accent)]'
                          }`}
                        />
                        {addrFieldErrors.recipient && (
                          <p className="mt-1 text-[11px] font-medium text-red-500">{addrFieldErrors.recipient}</p>
                        )}
                      </div>
                      <div>
                        <label className="mb-1 block text-xs text-[var(--text-secondary)]">
                          Teléfono CR (8 dígitos) <span className="font-semibold text-[var(--accent)]">*</span>
                        </label>
                        <input
                          type="tel"
                          inputMode="numeric"
                          required
                          maxLength={16}
                          aria-invalid={Boolean(addrFieldErrors.phone)}
                          value={addrPhone}
                          onChange={(e) => {
                            setAddrPhone(normalizePhoneCrInput(e.target.value));
                            if (addrFieldErrors.phone) setAddrFieldErrors((p) => ({ ...p, phone: undefined }));
                          }}
                          placeholder="00000000"
                          className={`w-full rounded-xl border bg-[var(--bg-surface)] px-3 py-2.5 text-xs text-[var(--text-primary)] focus:outline-none ${
                            addrFieldErrors.phone
                              ? 'border-red-500 ring-1 ring-red-500/40'
                              : 'border-[var(--hairline)] focus:border-[var(--accent)]'
                          }`}
                        />
                        {addrFieldErrors.phone && (
                          <p className="mt-1 text-[11px] font-medium text-red-500">{addrFieldErrors.phone}</p>
                        )}
                      </div>
                    </div>

                    <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                      <div>
                        <label className="mb-1 block text-xs text-[var(--text-secondary)]">
                          Provincia <span className="font-semibold text-[var(--accent)]">*</span>
                        </label>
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
                      </div>
                      <div>
                        <label className="mb-1 block text-xs text-[var(--text-secondary)]">
                          Cantón <span className="font-semibold text-[var(--accent)]">*</span>
                        </label>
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
                      </div>
                      <div>
                        <label className="mb-1 block text-xs text-[var(--text-secondary)]">
                          Distrito <span className="font-semibold text-[var(--accent)]">*</span>
                        </label>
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
                    </div>

                    <div className="grid grid-cols-1 gap-3 sm:grid-cols-4">
                      <div className="sm:col-span-3">
                        <label className="mb-1 block text-xs text-[var(--text-secondary)]">
                          Señas exactas (mín. 5 caracteres){' '}
                          <span className="font-semibold text-[var(--accent)]">*</span>
                        </label>
                        <input
                          type="text"
                          required
                          minLength={5}
                          aria-invalid={Boolean(addrFieldErrors.details)}
                          value={addrDetails}
                          onChange={(e) => {
                            setAddrDetails(e.target.value);
                            if (addrFieldErrors.details) setAddrFieldErrors((p) => ({ ...p, details: undefined }));
                          }}
                          placeholder="150 m norte de la iglesia, portón gris"
                          className={`w-full rounded-xl border bg-[var(--bg-surface)] px-3 py-2.5 text-xs text-[var(--text-primary)] focus:outline-none ${
                            addrFieldErrors.details
                              ? 'border-red-500 ring-1 ring-red-500/40'
                              : 'border-[var(--hairline)] focus:border-[var(--accent)]'
                          }`}
                        />
                        {addrFieldErrors.details && (
                          <p className="mt-1 text-[11px] font-medium text-red-500">{addrFieldErrors.details}</p>
                        )}
                      </div>
                      <div>
                        <label className="mb-1 block text-xs text-[var(--text-secondary)]">
                          Código postal <span className="text-[var(--text-muted)]">(opcional)</span>
                        </label>
                        <input
                          type="text"
                          maxLength={10}
                          value={addrPostal}
                          onChange={(e) => setAddrPostal(e.target.value)}
                          placeholder="10301"
                          className="w-full rounded-xl border border-[var(--hairline)] bg-[var(--bg-surface)] px-3 py-2.5 text-xs text-[var(--text-primary)] focus:border-[var(--accent)] focus:outline-none"
                        />
                      </div>
                    </div>

                    <div className="flex flex-wrap gap-2">
                      <button
                        type="submit"
                        disabled={busy}
                        className="rounded-xl bg-[var(--accent)] px-4 py-2 text-xs font-semibold text-white hover:bg-[var(--accent-hover)] disabled:opacity-50 cursor-pointer"
                      >
                        Guardar dirección
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setShowAddrForm(false);
                          setAddrFieldErrors({});
                        }}
                        className="rounded-xl border border-[var(--hairline)] px-4 py-2 text-xs font-medium text-[var(--text-secondary)] hover:bg-[var(--bg-surface-hover)] cursor-pointer"
                      >
                        Cancelar
                      </button>
                    </div>
                  </form>
                )}
              </section>
            )}

            {/* 3. SEGURIDAD */}
            {activeTab === 'security' && (
              <div className="space-y-5">
                {/* Verificación en 2 pasos */}
                <section className="matte-card rounded-2xl p-6 space-y-4">
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div className="flex items-start gap-3">
                      <Smartphone className="mt-0.5 h-5 w-5 shrink-0 text-[var(--accent)]" />
                      <div>
                        <h2 className="font-display text-lg font-bold text-[var(--text-primary)]">
                          Verificación en dos pasos
                        </h2>
                        <p className="mt-0.5 text-xs text-[var(--text-secondary)]">
                          Agregá un código temporal desde una app en tu celular (como Google
                          Authenticator o Authy) cada vez que entrés a tu cuenta.
                        </p>
                      </div>
                    </div>
                    <span
                      className={`${mfaEnabled ? 'badge-success' : 'badge-warn'} rounded-full px-3 py-1 text-xs font-semibold`}
                    >
                      {mfaEnabled ? 'Activa' : 'Inactiva'}
                    </span>
                  </div>

                  {!mfaEnabled && !mfaSetup && (
                    <div>
                      <button
                        type="button"
                        disabled={busy}
                        onClick={handleStartMfa}
                        className="rounded-xl bg-[var(--accent)] px-4 py-2.5 text-xs font-semibold text-white transition hover:bg-[var(--accent-hover)] disabled:opacity-50 cursor-pointer"
                      >
                        Activar verificación en dos pasos
                      </button>
                    </div>
                  )}

                  {mfaSetup && (
                    <form
                      onSubmit={handleConfirmMfa}
                      className="rounded-xl border border-[var(--accent)]/40 bg-[var(--bg-canvas)] p-4 space-y-4"
                    >
                      <div className="flex flex-col gap-4 sm:flex-row sm:items-center">
                        <img
                          src={mfaSetup.qrDataUrl}
                          alt="Código QR para app de verificación"
                          className="h-36 w-36 rounded-xl bg-white p-2"
                        />
                        <div className="space-y-2 text-xs">
                          <p className="font-semibold text-[var(--text-primary)]">
                            1. Escaneá el código con tu app de verificación
                          </p>
                          <p className="text-[var(--text-secondary)]">
                            Si no podés usar la cámara, ingresá esta clave manual:
                          </p>
                          <p className="inline-block rounded-lg border border-[var(--hairline)] bg-[var(--bg-surface)] px-3 py-1.5 font-mono text-xs font-semibold text-[var(--text-primary)]">
                            {mfaSetup.manualKey}
                          </p>
                        </div>
                      </div>

                      <div className="flex flex-wrap items-center gap-2.5">
                        <input
                          type="text"
                          inputMode="numeric"
                          maxLength={6}
                          required
                          value={mfaCode}
                          onChange={(e) => setMfaCode(e.target.value.replace(/\D/g, '').slice(0, 6))}
                          placeholder="Código de 6 dígitos"
                          className="w-44 rounded-xl border border-[var(--hairline)] bg-[var(--bg-surface)] px-3.5 py-2 text-sm tracking-widest text-[var(--text-primary)] focus:border-[var(--accent)] focus:outline-none"
                        />
                        <button
                          type="submit"
                          disabled={busy || mfaCode.length !== 6}
                          className="rounded-xl bg-[var(--accent)] px-4 py-2 text-xs font-semibold text-white hover:bg-[var(--accent-hover)] disabled:opacity-50 cursor-pointer"
                        >
                          Confirmar y activar
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setMfaSetup(null);
                            setMfaCode('');
                          }}
                          className="rounded-xl border border-[var(--hairline)] px-3.5 py-2 text-xs text-[var(--text-secondary)] cursor-pointer"
                        >
                          Cancelar
                        </button>
                      </div>
                    </form>
                  )}

                  {mfaEnabled && !mfaSetup && (
                    <div className="space-y-3">
                      {!showDisableMfa ? (
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => {
                            setShowDisableMfa(true);
                            setError(null);
                          }}
                          className="rounded-xl border border-red-500/35 bg-red-500/10 px-4 py-2 text-xs font-semibold text-red-600 dark:text-red-400 transition hover:bg-red-500/20 disabled:opacity-50 cursor-pointer"
                        >
                          Desactivar verificación en dos pasos
                        </button>
                      ) : (
                        <form
                          onSubmit={handleDisableMfa}
                          className="rounded-xl border border-red-500/30 bg-red-500/5 p-4 space-y-3"
                        >
                          <p className="text-xs text-[var(--text-secondary)]">
                            Para desactivar la verificación en dos pasos, confirmá tu identidad con
                            un código temporal de 6 dígitos (o un código de respaldo)
                            {authProvider === 'LOCAL' ? ' y tu contraseña actual' : ''}.
                          </p>
                          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                            {authProvider === 'LOCAL' && (
                              <div className="relative">
                                <input
                                  type={showDisableMfaPw ? 'text' : 'password'}
                                  required
                                  value={disableMfaPassword}
                                  onChange={(e) => setDisableMfaPassword(e.target.value)}
                                  placeholder="Tu contraseña actual"
                                  className="w-full rounded-xl border border-red-500/30 bg-[var(--bg-surface)] px-3.5 py-2 pr-10 text-xs text-[var(--text-primary)] focus:border-red-500 focus:outline-none"
                                />
                                <button
                                  type="button"
                                  onClick={() => setShowDisableMfaPw((v) => !v)}
                                  aria-label={
                                    showDisableMfaPw ? 'Ocultar contraseña' : 'Mostrar contraseña'
                                  }
                                  className="absolute right-2.5 top-1/2 -translate-y-1/2 text-[var(--text-muted)] hover:text-[var(--text-primary)] cursor-pointer"
                                >
                                  {showDisableMfaPw ? (
                                    <EyeOff className="h-4 w-4" />
                                  ) : (
                                    <Eye className="h-4 w-4" />
                                  )}
                                </button>
                              </div>
                            )}
                            <input
                              type="text"
                              required
                              maxLength={12}
                              value={disableMfaCode}
                              onChange={(e) =>
                                setDisableMfaCode(e.target.value.toUpperCase().replace(/[^0-9A-F-]/g, ''))
                              }
                              placeholder="Código de 6 dígitos o respaldo"
                              className="w-full rounded-xl border border-red-500/30 bg-[var(--bg-surface)] px-3.5 py-2 font-mono text-xs text-[var(--text-primary)] focus:border-red-500 focus:outline-none"
                            />
                          </div>
                          <div className="flex flex-wrap gap-2">
                            <button
                              type="submit"
                              disabled={busy || !disableMfaCode.trim()}
                              className="rounded-xl bg-red-600 px-4 py-2 text-xs font-semibold text-white hover:bg-red-700 disabled:opacity-50 cursor-pointer"
                            >
                              {busy ? 'Desactivando...' : 'Confirmar desactivación'}
                            </button>
                            <button
                              type="button"
                              onClick={() => {
                                setShowDisableMfa(false);
                                setDisableMfaCode('');
                                setDisableMfaPassword('');
                                setShowDisableMfaPw(false);
                              }}
                              className="rounded-xl border border-[var(--hairline)] px-3.5 py-2 text-xs text-[var(--text-secondary)] hover:bg-[var(--bg-surface-hover)] cursor-pointer"
                            >
                              Cancelar
                            </button>
                          </div>
                        </form>
                      )}
                    </div>
                  )}

                  {backupCodes && backupCodes.length > 0 && (
                    <div className="rounded-xl border border-[var(--hairline)] bg-[var(--bg-canvas)] p-4 space-y-3">
                      <div className="space-y-1">
                        <p className="text-xs font-bold text-[var(--text-primary)]">
                          Códigos de emergencia (respaldo)
                        </p>
                        <p className="text-xs leading-relaxed text-[var(--text-secondary)]">
                          Para iniciar sesión normalmente (con correo o con Google) usarás el código temporal de <strong>6 dígitos</strong> de tu app (Google Authenticator / Authy). Estos 8 códigos <strong>no</strong> se piden cada vez: son solo de emergencia por si perdés o cambiás el celular (cada uno sirve una sola vez).
                        </p>
                      </div>
                      <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
                        {backupCodes.map((c) => (
                          <span
                            key={c}
                            className="rounded-lg border border-[var(--hairline)] bg-[var(--bg-surface)] px-2.5 py-1.5 text-center font-mono text-xs text-[var(--text-primary)]"
                          >
                            {c}
                          </span>
                        ))}
                      </div>
                      <div className="flex flex-wrap gap-2 pt-1">
                        <button
                          type="button"
                          onClick={() => {
                            navigator.clipboard?.writeText(backupCodes.join('\n')).catch(() => {});
                            setNotice('Códigos de respaldo copiados al portapapeles.');
                          }}
                          className="btn-ghost rounded-lg px-3 py-1.5 text-xs font-semibold"
                        >
                          Copiar códigos
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            const blob = new Blob(
                              [
                                'Vértice CR · Códigos de emergencia (Verificación en dos pasos)\n',
                                'Guardá este archivo en un lugar seguro. Cada código sirve una única vez.\n\n',
                                backupCodes.join('\n'),
                                '\n',
                              ],
                              { type: 'text/plain;charset=utf-8' }
                            );
                            const url = URL.createObjectURL(blob);
                            const a = document.createElement('a');
                            a.href = url;
                            a.download = 'vertice-cr-codigos-respaldo-2fa.txt';
                            a.click();
                            URL.revokeObjectURL(url);
                          }}
                          className="btn-ghost rounded-lg px-3 py-1.5 text-xs font-semibold"
                        >
                          Descargar .txt
                        </button>
                      </div>
                    </div>
                  )}
                </section>

                {/* Cambio de contraseña */}
                {authProvider === 'LOCAL' ? (
                  <section className="matte-card rounded-2xl p-6 space-y-4">
                    <div className="flex items-start gap-3">
                      <KeyRound className="mt-0.5 h-5 w-5 shrink-0 text-[var(--accent)]" />
                      <div>
                        <h2 className="font-display text-lg font-bold text-[var(--text-primary)]">
                          Contraseña
                        </h2>
                        <p className="mt-0.5 text-xs text-[var(--text-secondary)]">
                          Al cambiarla cerramos el acceso en cualquier otro dispositivo donde hayas
                          entrado antes.
                        </p>
                      </div>
                    </div>

                    <form onSubmit={handleChangePassword} className="space-y-3">
                      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                        <div>
                          <label className="mb-1 block text-xs text-[var(--text-secondary)]">
                            Contraseña actual
                          </label>
                          <div className="relative">
                            <input
                              type={showCurrentPw ? 'text' : 'password'}
                              required
                              value={currentPassword}
                              onChange={(e) => setCurrentPassword(e.target.value)}
                              className="w-full rounded-xl border border-[var(--hairline)] bg-[var(--bg-canvas)] px-3.5 py-2.5 pr-10 text-sm text-[var(--text-primary)] focus:border-[var(--accent)] focus:outline-none"
                            />
                            <button
                              type="button"
                              onClick={() => setShowCurrentPw((v) => !v)}
                              aria-label={showCurrentPw ? 'Ocultar contraseña' : 'Mostrar contraseña'}
                              className="absolute right-3 top-1/2 -translate-y-1/2 text-[var(--text-muted)] hover:text-[var(--text-primary)] cursor-pointer"
                            >
                              {showCurrentPw ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                            </button>
                          </div>
                        </div>
                        <div>
                          <label className="mb-1 block text-xs text-[var(--text-secondary)]">
                            Contraseña nueva
                          </label>
                          <div className="relative">
                            <input
                              type={showNewPw ? 'text' : 'password'}
                              required
                              value={newPassword}
                              onChange={(e) => setNewPassword(e.target.value)}
                              className="w-full rounded-xl border border-[var(--hairline)] bg-[var(--bg-canvas)] px-3.5 py-2.5 pr-10 text-sm text-[var(--text-primary)] focus:border-[var(--accent)] focus:outline-none"
                            />
                            <button
                              type="button"
                              onClick={() => setShowNewPw((v) => !v)}
                              aria-label={showNewPw ? 'Ocultar contraseña' : 'Mostrar contraseña'}
                              className="absolute right-3 top-1/2 -translate-y-1/2 text-[var(--text-muted)] hover:text-[var(--text-primary)] cursor-pointer"
                            >
                              {showNewPw ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                            </button>
                          </div>
                        </div>
                      </div>

                      {newPassword.length > 0 && <PasswordStrength password={newPassword} />}

                      <div className="flex justify-end pt-1">
                        <button
                          type="submit"
                          disabled={busy}
                          className="rounded-xl bg-[var(--accent)] px-4 py-2 text-xs font-semibold text-white hover:bg-[var(--accent-hover)] disabled:opacity-50 cursor-pointer"
                        >
                          Actualizar contraseña
                        </button>
                      </div>
                    </form>
                  </section>
                ) : (
                  <section className="matte-card rounded-2xl p-6 space-y-4">
                    <div className="flex items-start gap-3">
                      <KeyRound className="mt-0.5 h-5 w-5 shrink-0 text-[var(--accent)]" />
                      <div>
                        <h2 className="font-display text-lg font-bold text-[var(--text-primary)]">
                          Crear contraseña
                        </h2>
                        <p className="mt-0.5 text-xs text-[var(--text-secondary)]">
                          Hoy entrás con Google. Si creás una contraseña, también podrás iniciar
                          sesión con tu correo y clave cuando querás.
                        </p>
                      </div>
                    </div>

                    <form onSubmit={handleSetInitialPassword} className="space-y-3">
                      <div>
                        <label className="mb-1 block text-xs text-[var(--text-secondary)]">
                          Contraseña nueva
                        </label>
                        <div className="relative">
                          <input
                            type={showNewPw ? 'text' : 'password'}
                            required
                            value={newPassword}
                            onChange={(e) => setNewPassword(e.target.value)}
                            placeholder="Mínimo 8 caracteres, mayúscula, número y símbolo"
                            className="w-full rounded-xl border border-[var(--hairline)] bg-[var(--bg-canvas)] px-3.5 py-2.5 pr-10 text-sm text-[var(--text-primary)] focus:border-[var(--accent)] focus:outline-none"
                          />
                          <button
                            type="button"
                            onClick={() => setShowNewPw((v) => !v)}
                            aria-label={showNewPw ? 'Ocultar contraseña' : 'Mostrar contraseña'}
                            className="absolute right-3 top-1/2 -translate-y-1/2 text-[var(--text-muted)] hover:text-[var(--text-primary)] cursor-pointer"
                          >
                            {showNewPw ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                          </button>
                        </div>
                      </div>

                      {newPassword.length > 0 && <PasswordStrength password={newPassword} />}

                      <div className="flex justify-end pt-1">
                        <button
                          type="submit"
                          disabled={busy}
                          className="rounded-xl bg-[var(--accent)] px-4 py-2 text-xs font-semibold text-white hover:bg-[var(--accent-hover)] disabled:opacity-50 cursor-pointer"
                        >
                          Crear contraseña
                        </button>
                      </div>
                    </form>
                  </section>
                )}

                {/* Dispositivos conectados */}
                <section className="matte-card rounded-2xl p-6 space-y-4">
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div className="flex items-start gap-3">
                      <Monitor className="mt-0.5 h-5 w-5 shrink-0 text-[var(--accent)]" />
                      <div>
                        <h2 className="font-display text-lg font-bold text-[var(--text-primary)]">
                          Dispositivos con acceso activo
                        </h2>
                        <p className="mt-0.5 text-xs text-[var(--text-secondary)]">
                          Último ingreso registrado: {lastActivityLabel.replace(/\.$/, '')}. Si no reconocés un
                          dispositivo, cerrá los demás accesos en un clic.
                        </p>
                      </div>
                    </div>
                    {confirmRevokeOthers ? (
                      <div className="inline-flex items-center gap-2">
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => void handleRevokeOthers()}
                          className="rounded-xl bg-red-600 px-3.5 py-2 text-xs font-semibold text-white transition hover:bg-red-700 disabled:opacity-50 cursor-pointer"
                        >
                          Sí, cerrar los demás
                        </button>
                        <button
                          type="button"
                          onClick={() => setConfirmRevokeOthers(false)}
                          className="rounded-xl border border-[var(--hairline)] px-3 py-2 text-xs font-medium text-[var(--text-secondary)] hover:bg-[var(--bg-surface-hover)] cursor-pointer"
                        >
                          Cancelar
                        </button>
                      </div>
                    ) : (
                      <button
                        type="button"
                        disabled={busy || sessions.length <= 1}
                        title={
                          sessions.length <= 1
                            ? 'Solo tenés este dispositivo conectado actualmente'
                            : 'Cerrar sesión en el resto de tus dispositivos'
                        }
                        onClick={() => setConfirmRevokeOthers(true)}
                        className="rounded-xl border border-[var(--hairline)] bg-[var(--bg-canvas)] px-3.5 py-2 text-xs font-semibold text-[var(--text-primary)] transition hover:bg-[var(--bg-surface-hover)] disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer"
                      >
                        Cerrar otros dispositivos
                      </button>
                    )}
                  </div>

                  {sessions.length > 0 && (
                    <div className="space-y-2">
                      {sessions.slice(0, 5).map((s) => (
                        <div
                          key={s.id}
                          className="flex items-center justify-between gap-3 rounded-xl border border-[var(--hairline)] bg-[var(--bg-canvas)] px-4 py-3 text-xs"
                        >
                          <div className="min-w-0">
                            <p className="truncate font-medium text-[var(--text-primary)]">
                              {formatDeviceName(s.userAgent)}
                            </p>
                            <p className="text-[var(--text-muted)]">
                              Inicio: {formatDeviceDate(s.createdAt)}
                            </p>
                          </div>
                          {s.isCurrent && (
                            <span className="badge-success shrink-0 rounded-full px-2.5 py-0.5 text-[11px] font-semibold">
                              Actual
                            </span>
                          )}
                        </div>
                      ))}
                    </div>
                  )}
                </section>
              </div>
            )}

            {/* 4. PRIVACIDAD */}
            {activeTab === 'privacy' && (
              <section className="matte-card rounded-2xl p-6 space-y-5">
<ConsentCenter profile /><Claims />
                <div className="border-b border-[var(--hairline)] pb-4">
                  <h2 className="font-display text-lg font-bold text-[var(--text-primary)]">
                    Privacidad y control de tus datos
                  </h2>
                  <p className="mt-1 text-xs text-[var(--text-secondary)]">
                    Podés descargar una copia de tu perfil, direcciones e historial de compras, o
                    pedir la eliminación permanente de tu cuenta en cualquier momento.
                  </p>
                </div>

                <div className="space-y-3">
                  <div className="flex flex-col gap-3 rounded-xl border border-[var(--hairline)] bg-[var(--bg-canvas)] p-4 sm:flex-row sm:items-center sm:justify-between">
                    <div>
                      <p className="text-sm font-semibold text-[var(--text-primary)]">
                        Descargar copia de mis datos
                      </p>
                      <p className="mt-0.5 text-xs text-[var(--text-secondary)]">
                        Incluye tu perfil, direcciones guardadas, cotizaciones y pedidos.
                      </p>
                    </div>
                    <a
                      href="/api/v1/me/privacy/export"
                      className="inline-flex items-center justify-center gap-2 rounded-xl border border-[var(--hairline)] bg-[var(--bg-surface)] px-4 py-2.5 text-xs font-semibold text-[var(--text-primary)] transition hover:bg-[var(--bg-surface-hover)]"
                    >
                      <Download className="h-4 w-4 text-[var(--accent)]" />
                      Solicitar copia
                    </a>
                  </div>

                  <div className="rounded-xl border border-red-500/30 bg-red-500/5 p-4 space-y-4">
                    <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                      <div>
                        <p className="text-sm font-semibold text-[var(--text-primary)]">
                          Eliminar mi cuenta
                        </p>
                        <p className="mt-0.5 text-xs text-[var(--text-secondary)]">
                          Perdés el acceso y se borran tus direcciones guardadas. Limpiamos las fotos, modelos y vistas 3D de cotizaciones cerradas. Si hay pedidos o reclamos abiertos, la limpieza espera a que se resuelvan.
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={() => {
                          setShowDeleteBox((prev) => {
                            if (prev) {
                              setDeleteConfirmText('');
                              setDeletePassword('');
                              setShowDeletePw(false);
                            }
                            return !prev;
                          });
                        }}
                        className="inline-flex items-center justify-center gap-1.5 rounded-xl border border-red-500/40 bg-red-500/10 px-4 py-2.5 text-xs font-semibold text-red-600 dark:text-red-400 transition hover:bg-red-500/20 cursor-pointer"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                        Eliminar cuenta
                      </button>
                    </div>

                    {showDeleteBox && (
                      <form
                        onSubmit={handleDeleteAccount}
                        className="space-y-3 border-t border-red-500/20 pt-4 [&_button]:scroll-mb-24"
                      >
                        <p className="text-xs text-[var(--text-secondary)]">
                          Esta acción no se puede deshacer. Descargá primero lo que necesités. La baja no cancela pedidos ni solicitudes abiertas. Los comprobantes y el historial se revisan por separado. Escribí{' '}
                          <strong className="text-[var(--text-primary)]">ELIMINAR</strong> para
                          confirmar.
                        </p>
                        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                          <input
                            type="text"
                            required
                            value={deleteConfirmText}
                            onChange={(e) => setDeleteConfirmText(e.target.value)}
                            aria-label="Escribí ELIMINAR para confirmar la baja"
                            placeholder="Escribí ELIMINAR"
                            className="rounded-xl border border-red-500/35 bg-[var(--bg-surface)] px-3.5 py-2.5 text-xs text-[var(--text-primary)] focus:border-red-500 focus:outline-none"
                          />
                          {authProvider === 'LOCAL' && (
                            <div className="relative">
                              <input
                                type={showDeletePw ? 'text' : 'password'}
                                required autoComplete="current-password" aria-label="Contraseña actual"
                                value={deletePassword}
                                onChange={(e) => setDeletePassword(e.target.value)}
                                placeholder="Tu contraseña actual"
                                className="w-full rounded-xl border border-red-500/35 bg-[var(--bg-surface)] px-3.5 py-2.5 pr-10 text-xs text-[var(--text-primary)] focus:border-red-500 focus:outline-none"
                              />
                              <button
                                type="button"
                                onClick={() => setShowDeletePw((v) => !v)}
                                aria-label={showDeletePw ? 'Ocultar contraseña' : 'Mostrar contraseña'}
                                className="absolute right-2.5 top-1/2 -translate-y-1/2 text-[var(--text-muted)] hover:text-[var(--text-primary)] cursor-pointer"
                              >
                                {showDeletePw ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                              </button>
                            </div>
                          )}
                        </div>
                        <div className="flex gap-2">
                          <button
                            type="submit"
                            disabled={busy || deleteConfirmText.trim().toUpperCase() !== 'ELIMINAR' || (authProvider === 'LOCAL' && !deletePassword)}
                            className="rounded-xl bg-red-600 px-4 py-2 text-xs font-semibold text-white hover:bg-red-700 disabled:opacity-50 cursor-pointer"
                          >
                            Confirmar eliminación
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              setShowDeleteBox(false);
                              setDeleteConfirmText('');
                              setDeletePassword('');
                              setShowDeletePw(false);
                            }}
                            className="rounded-xl border border-[var(--hairline)] px-4 py-2 text-xs font-medium text-[var(--text-secondary)] hover:bg-[var(--bg-surface-hover)] cursor-pointer"
                          >
                            Cancelar
                          </button>
                        </div>
                      </form>
                    )}
                  </div>
                </div>
              </section>
            )}
          </div>
        </div>
      )}
    </main>
  );
}
