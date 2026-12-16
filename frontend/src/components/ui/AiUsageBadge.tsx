import { Cpu } from 'lucide-react';
import type { AiUsageInfo } from '../../api/adminApi';

export default function AiUsageBadge({
  usage,
}: {
  usage?: AiUsageInfo | null;
}) {
  if (!usage) return null;
  const hasCount = usage.usageAvailable !== false;
  const tokensLabel = !hasCount ? 'Consumo no informado' : usage.model
    ? `${usage.totalTokens.toLocaleString('es-CR')} tokens (${usage.tokensIn.toLocaleString('es-CR')} entrada · ${usage.tokensOut.toLocaleString('es-CR')} salida)`
    : `${usage.totalTokens.toLocaleString('es-CR')} tokens`;

  return (
    <div className="inline-flex flex-wrap items-center gap-2 rounded-lg border border-[var(--hairline)] bg-[var(--bg-surface)] px-2.5 py-1 text-[11px] font-mono text-[var(--text-secondary)]">
      <span className="inline-flex items-center gap-1 font-semibold text-[var(--text-primary)]">
        <Cpu className="h-3 w-3 text-[var(--accent)]" />
        {usage.model || 'Sin IA'}
      </span>
      <span className="text-[var(--text-muted)]">·</span>
      <span>{tokensLabel}</span>
      {(hasCount || usage.costEstimated) && usage.model && (
        <>
          <span className="text-[var(--text-muted)]">·</span>
          <span>{usage.costEstimated ? 'Aprox. ' : ''}${usage.costUsd.toFixed(4)} USD</span>
        </>
      )}
    </div>
  );
}
