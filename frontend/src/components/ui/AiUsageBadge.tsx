import { Cpu } from 'lucide-react';
import type { AiUsageInfo } from '../../api/adminApi';

export default function AiUsageBadge({
  usage,
  fallbackModel,
  fallbackTokens,
  fallbackCostUsd,
}: {
  usage?: AiUsageInfo | null;
  fallbackModel?: string | null;
  fallbackTokens?: number | null;
  fallbackCostUsd?: number | null;
}) {
  const model = usage?.model || fallbackModel;
  const hasUsage = Boolean(usage) || (fallbackTokens !== undefined && fallbackTokens !== null);
  if (!model && !hasUsage) return null;

  const tokensLabel = usage
    ? `${usage.totalTokens.toLocaleString('es-CR')} tokens (${usage.tokensIn.toLocaleString('es-CR')} in · ${usage.tokensOut.toLocaleString('es-CR')} out)`
    : `${Number(fallbackTokens || 0).toLocaleString('es-CR')} tokens`;

  const cost = usage ? usage.costUsd : Number(fallbackCostUsd || 0);

  return (
    <div className="inline-flex flex-wrap items-center gap-2 rounded-lg border border-[var(--hairline)] bg-[var(--bg-surface)] px-2.5 py-1 text-[11px] font-mono text-[var(--text-secondary)]">
      <span className="inline-flex items-center gap-1 font-semibold text-[var(--text-primary)]">
        <Cpu className="h-3 w-3 text-[var(--accent)]" />
        {model || 'deepseek-chat'}
      </span>
      <span className="text-[var(--text-muted)]">·</span>
      <span>{tokensLabel}</span>
      <span className="text-[var(--text-muted)]">·</span>
      <span>${cost.toFixed(4)} USD</span>
    </div>
  );
}
