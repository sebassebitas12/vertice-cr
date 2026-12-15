import { useState } from 'react';
import { formatCrc } from '../../utils/format';

export interface DonutSlice {
  key: string;
  label: string;
  value: number;
  color: string;
  sublabel?: string;
}

interface DonutPieChartProps {
  title: string;
  subtitle?: string;
  slices: DonutSlice[];
  centerLabel: string;
  centerValue: string;
  activeKey?: string | null;
  onSelectSlice?: (key: string) => void;
  emptyText?: string;
}

export function DonutPieChart({
  title,
  subtitle,
  slices,
  centerLabel,
  centerValue,
  activeKey = null,
  onSelectSlice,
  emptyText = 'Sin datos suficientes en este período.',
}: DonutPieChartProps) {
  const [hoveredKey, setHoveredKey] = useState<string | null>(null);
  const positiveSlices = slices.filter((s) => s.value > 0);
  const total = positiveSlices.reduce((sum, s) => sum + s.value, 0);

  const radius = 56;
  const strokeWidth = 22;
  const circumference = 2 * Math.PI * radius;

  const focusedSlice =
    positiveSlices.find((s) => s.key === hoveredKey) ||
    positiveSlices.find((s) => s.key === activeKey) ||
    null;

  const focusedPct =
    focusedSlice && total > 0 ? Math.round((focusedSlice.value / total) * 1000) / 10 : null;

  return (
    <section className="matte-card flex flex-col justify-between rounded-2xl p-5">
      <div>
        <h2 className="text-sm font-bold text-[var(--text-primary)]">{title}</h2>
        {subtitle && <p className="mt-0.5 text-[11px] text-[var(--text-muted)]">{subtitle}</p>}
      </div>

      {total <= 0 ? (
        <div className="my-6 rounded-xl border border-dashed border-[var(--hairline)] p-8 text-center text-xs text-[var(--text-muted)]">
          {emptyText}
        </div>
      ) : (
        <div className="mt-4 flex flex-col items-center gap-4 sm:flex-row sm:items-center">
          <div className="relative h-40 w-40 shrink-0">
            <svg viewBox="0 0 160 160" className="h-full w-full -rotate-90" role="img" aria-label={title}>
              <circle
                cx="80"
                cy="80"
                r={radius}
                fill="none"
                stroke="var(--bg-elevated)"
                strokeWidth={strokeWidth}
              />
              {positiveSlices.reduce<{ offset: number; elements: React.ReactNode[] }>(
                (acc, slice) => {
                  const pct = slice.value / total;
                  const segLen = Math.max(2, pct * circumference - (positiveSlices.length > 1 ? 2 : 0));
                  const isHighlighted = hoveredKey === slice.key || activeKey === slice.key;
                  const dimmed = Boolean((hoveredKey || activeKey) && !isHighlighted);
                  acc.elements.push(
                    <circle
                      key={slice.key}
                      cx="80"
                      cy="80"
                      r={radius}
                      fill="none"
                      stroke={slice.color}
                      strokeWidth={isHighlighted ? strokeWidth + 4 : strokeWidth}
                      strokeDasharray={`${segLen} ${circumference}`}
                      strokeDashoffset={-acc.offset}
                      strokeLinecap="butt"
                      opacity={dimmed ? 0.42 : 1}
                      className={onSelectSlice ? 'cursor-pointer transition-all duration-200' : 'transition-all duration-200'}
                      onMouseEnter={() => setHoveredKey(slice.key)}
                      onMouseLeave={() => setHoveredKey(null)}
                      onClick={() => onSelectSlice?.(slice.key)}
                    />
                  );
                  acc.offset += pct * circumference;
                  return acc;
                },
                { offset: 0, elements: [] }
              ).elements}
            </svg>
            <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center px-3 text-center">
              <span className="max-w-[92px] truncate text-[10px] font-medium text-[var(--text-muted)]">
                {focusedSlice ? focusedSlice.label : centerLabel}
              </span>
              <span className="mt-0.5 text-sm font-bold text-[var(--text-primary)]">
                {focusedSlice && focusedPct !== null ? `${focusedPct} %` : centerValue}
              </span>
              {focusedSlice && (
                <span className="text-[10px] font-semibold text-[var(--text-secondary)]">
                  {formatCrc(focusedSlice.value)}
                </span>
              )}
            </div>
          </div>

          <div className="w-full min-w-0 flex-1 space-y-2">
            {slices.map((slice) => {
              const pct = total > 0 ? Math.round((slice.value / total) * 1000) / 10 : 0;
              const isSelected = activeKey === slice.key;
              const Tag = onSelectSlice ? 'button' : 'div';
              return (
                <Tag
                  key={slice.key}
                  {...(onSelectSlice
                    ? {
                        type: 'button' as const,
                        onClick: () => onSelectSlice(slice.key),
                      }
                    : {})}
                  onMouseEnter={() => setHoveredKey(slice.key)}
                  onMouseLeave={() => setHoveredKey(null)}
                  className={`flex w-full items-center justify-between gap-2 rounded-xl border px-2.5 py-2 text-left text-xs transition ${
                    isSelected
                      ? 'border-[var(--accent)] bg-[var(--accent-soft)]/25'
                      : hoveredKey === slice.key
                      ? 'border-[var(--hairline-strong)] bg-[var(--bg-elevated)]'
                      : 'border-[var(--hairline)] bg-[var(--bg-elevated)]/40'
                  } ${onSelectSlice ? 'cursor-pointer' : ''}`}
                >
                  <div className="flex min-w-0 items-center gap-2">
                    <span
                      className="h-2.5 w-2.5 shrink-0 rounded-full"
                      style={{ backgroundColor: slice.color }}
                    />
                    <div className="min-w-0">
                      <p className="truncate font-semibold text-[var(--text-primary)]">{slice.label}</p>
                      {slice.sublabel && (
                        <p className="truncate text-[10px] text-[var(--text-muted)]">{slice.sublabel}</p>
                      )}
                    </div>
                  </div>
                  <div className="shrink-0 text-right">
                    <p className="font-bold text-[var(--text-primary)]">{pct} %</p>
                    <p className="text-[10px] text-[var(--text-muted)]">{formatCrc(slice.value)}</p>
                  </div>
                </Tag>
              );
            })}
          </div>
        </div>
      )}
    </section>
  );
}
