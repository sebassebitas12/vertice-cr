import { Link } from 'react-router-dom';
import { ArrowLeft } from 'lucide-react';

interface ComingNextPageProps {
  title: string;
  description: string;
  blockLabel: string;
}

export default function ComingNextPage({
  title,
  description,
  blockLabel,
}: ComingNextPageProps) {
  return (
    <main className="mx-auto flex min-h-[60vh] max-w-4xl flex-col items-start justify-center px-4 py-16 sm:px-6">
      <span className="mb-3 text-xs font-semibold uppercase tracking-[0.2em] text-[var(--accent)]">
        — {blockLabel}
      </span>
      <h1 className="font-display text-3xl font-bold tracking-tight text-[var(--text-primary)] sm:text-4xl">
        {title}
      </h1>
      <p className="mt-4 max-w-xl text-base leading-relaxed text-[var(--text-secondary)]">
        {description}
      </p>
      <Link
        to="/"
        className="accent-btn mt-8 inline-flex items-center gap-2 rounded-full px-6 py-3 text-sm font-semibold"
      >
        <ArrowLeft className="h-4 w-4" />
        <span>Volver a portada</span>
      </Link>
    </main>
  );
}
