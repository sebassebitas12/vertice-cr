import { Check, Circle, X } from 'lucide-react';

const MIN_LEN = 8;

function norm(s: string): string {
  return s
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]/g, '');
}

function isPattern(pw: string): boolean {
  const n = norm(pw);
  if (n.length < 6) return false;
  for (let size = 1; size <= 4; size += 1) {
    const unit = n.slice(0, size);
    if (unit.repeat(Math.ceil(n.length / size)).slice(0, n.length) === n) return true;
  }
  const seqs = ['01234567890123456789', 'abcdefghijklmnopqrstuvwxyz', 'qwertyuiopasdfghjklzxcvbnm'];
  return seqs.some((s) => {
    const rev = [...s].reverse().join('');
    let covered = 0;
    for (let i = 0; i <= n.length - 4; i += 1) {
      const c = n.slice(i, i + 4);
      if (s.includes(c) || rev.includes(c)) covered += 1;
    }
    return covered / Math.max(1, n.length - 3) > 0.7;
  });
}

export function evaluateClientPassword(pw: string, email = '', fullName = '') {
  const n = norm(pw);
  const emailLocal = norm(email.split('@')[0] ?? '');
  const nameTokens = fullName
    .split(/\s+/)
    .map(norm)
    .filter((t) => t.length >= 4);

  const basicChecks = [
    { ok: pw.length >= MIN_LEN, label: `Mínimo ${MIN_LEN} caracteres` },
    { ok: /[A-ZÁÉÍÓÚÑ]/.test(pw), label: '1 mayúscula (A-Z)' },
    { ok: /[a-záéíóúñ]/.test(pw), label: '1 minúscula (a-z)' },
    { ok: /[0-9]/.test(pw), label: '1 número (0-9)' },
    { ok: /[^A-Za-z0-9ÁÉÍÓÚÑáéíóúñ\s]/.test(pw), label: '1 símbolo (! @ # $)' },
  ];

  const warnings: string[] = [];
  if (pw.length > 0) {
    if ((emailLocal.length >= 4 && n.includes(emailLocal)) || nameTokens.some((t) => n.includes(t))) {
      warnings.push('No uses tu nombre ni tu correo dentro de la contraseña.');
    }
    if (isPattern(pw) || n.includes('vertice')) {
      warnings.push('Evitá secuencias como 1234, abcabc o el nombre de la tienda.');
    }
  }

  const passedCount = basicChecks.filter((c) => c.ok).length;
  const unique = new Set(pw).size;
  let score = 0;
  if (pw.length > 0) {
    if (passedCount <= 2) score = 1;
    else if (passedCount <= 4) score = 2;
    else if (pw.length >= 12 && unique >= 8 && warnings.length === 0) score = 4;
    else if (warnings.length === 0) score = 3;
    else score = 1;
  }

  const valid = passedCount === basicChecks.length && warnings.length === 0;
  return { basicChecks, warnings, score, valid };
}

const LABELS = ['', 'Débil', 'Media', 'Fuerte', 'Excelente'];
const BAR_COLORS = [
  'bg-[var(--hairline)]',
  'bg-red-500',
  'bg-amber-500',
  'bg-emerald-500',
  'bg-emerald-500',
];

export default function PasswordStrength({
  password,
  email = '',
  fullName = '',
}: {
  password: string;
  email?: string;
  fullName?: string;
}) {
  const hasTyped = password.length > 0;
  const { basicChecks, warnings, score } = evaluateClientPassword(password, email, fullName);

  return (
    <div className="mt-2.5 space-y-2" aria-live="polite">
      {hasTyped && (
        <div className="flex items-center gap-2">
          <div className="flex flex-1 gap-1">
            {[0, 1, 2, 3].map((i) => (
              <span
                key={i}
                className={`h-1 flex-1 rounded-full transition-colors ${
                  i < score ? BAR_COLORS[score] : 'bg-[var(--hairline)]'
                }`}
              />
            ))}
          </div>
          <span
            className={`text-[11px] font-semibold ${
              score <= 1
                ? 'text-red-500 dark:text-red-400'
                : score === 2
                ? 'text-amber-600 dark:text-amber-400'
                : 'text-emerald-600 dark:text-emerald-400'
            }`}
          >
            {LABELS[score]}
          </span>
        </div>
      )}

      <ul className="grid grid-cols-2 gap-x-3 gap-y-1">
        {basicChecks.map((c) => {
          const isMissing = hasTyped && !c.ok;
          return (
            <li
              key={c.label}
              className={`flex items-center gap-1.5 text-[11px] transition-colors ${
                c.ok
                  ? 'text-[var(--text-primary)]'
                  : isMissing
                  ? 'font-medium text-red-500 dark:text-red-400'
                  : 'text-[var(--text-muted)]'
              }`}
            >
              {c.ok ? (
                <Check className="h-3.5 w-3.5 shrink-0 text-emerald-500" />
              ) : isMissing ? (
                <X className="h-3.5 w-3.5 shrink-0 text-red-500" />
              ) : (
                <Circle className="h-3 w-3 shrink-0 opacity-60" />
              )}
              <span>{c.label}</span>
            </li>
          );
        })}
      </ul>

      {warnings.map((w) => (
        <p key={w} className="flex items-center gap-1.5 text-[11px] font-medium text-red-500 dark:text-red-400">
          <X className="h-3.5 w-3.5 shrink-0" />
          <span>{w}</span>
        </p>
      ))}
    </div>
  );
}
