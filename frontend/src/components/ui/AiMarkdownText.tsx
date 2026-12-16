import type { ReactNode } from 'react';

function renderInline(text: string): ReactNode[] {
  const parts = text.split(/(\*\*[^*]+\*\*|`[^`]+`)/g);
  return parts.map((part, idx) => {
    if (part.startsWith('**') && part.endsWith('**') && part.length > 4) {
      return (
        <strong key={idx} className="font-semibold text-[var(--text-primary)]">
          {part.slice(2, -2)}
        </strong>
      );
    }
    if (part.startsWith('`') && part.endsWith('`') && part.length > 2) {
      return (
        <code
          key={idx}
          className="rounded bg-[var(--bg-elevated)] px-1 py-0.5 font-mono text-[0.9em]"
        >
          {part.slice(1, -1)}
        </code>
      );
    }
    return part;
  });
}

export default function AiMarkdownText({
  content,
  className = 'text-xs leading-relaxed text-[var(--text-secondary)]',
}: {
  content: string | null | undefined;
  className?: string;
}) {
  const raw = String(content || '').trim();
  if (!raw) return null;

  const lines = raw.split(/\r?\n/);

  return (
    <div className={`space-y-1.5 ${className}`}>
      {lines.map((line, i) => {
        const trimmed = line.trim();
        if (!trimmed) return <div key={i} className="h-1" />;

        if (/^#{1,3}\s+/.test(trimmed)) {
          const cleanHeading = trimmed.replace(/^#{1,3}\s+/, '');
          return (
            <p key={i} className="font-semibold text-[var(--text-primary)]">
              {renderInline(cleanHeading)}
            </p>
          );
        }

        const bulletMatch = trimmed.match(/^[-*•]\s+(.+)$/);
        if (bulletMatch) {
          return (
            <div key={i} className="flex items-start gap-2 pl-1">
              <span className="mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full bg-[var(--accent)]" />
              <span>{renderInline(bulletMatch[1])}</span>
            </div>
          );
        }

        const orderedMatch = trimmed.match(/^(\d+[.)])\s+(.+)$/);
        if (orderedMatch) {
          return (
            <div key={i} className="flex items-start gap-2 pl-1">
              <span className="shrink-0 font-semibold text-[var(--accent)]">
                {orderedMatch[1]}
              </span>
              <span>{renderInline(orderedMatch[2])}</span>
            </div>
          );
        }

        return <p key={i}>{renderInline(trimmed)}</p>;
      })}
    </div>
  );
}
