import { Link } from 'react-router-dom';
import { ArrowRight, Layers } from 'lucide-react';
import AdminLayout from '../../components/admin/AdminLayout';

interface AdminUpcomingModulePageProps {
  title: string;
  phaseLabel: string;
  description: string;
}

export default function AdminUpcomingModulePage({
  title,
  phaseLabel,
  description,
}: AdminUpcomingModulePageProps) {
  return (
    <AdminLayout title={title}>
      <section className="matte-card mx-auto max-w-2xl rounded-2xl p-6 sm:p-8">
        <div className="inline-flex items-center gap-2 rounded-full border border-[var(--accent)]/40 bg-[var(--accent-soft)] px-3 py-1 text-xs font-semibold text-[var(--accent)]">
          <Layers className="h-3.5 w-3.5" />
          {phaseLabel}
        </div>
        <h2 className="mt-4 text-xl font-bold text-[var(--text-primary)]">{title}</h2>
        <p className="mt-2 text-sm leading-relaxed text-[var(--text-secondary)]">{description}</p>
        <div className="mt-6 flex flex-wrap gap-3">
          <Link
            to="/panel"
            className="btn-accent inline-flex items-center gap-1.5 rounded-full px-4 py-2 text-xs font-semibold"
          >
            Volver al inicio del taller
            <ArrowRight className="h-3.5 w-3.5" />
          </Link>
          <Link
            to="/panel/cotizaciones"
            className="btn-ghost rounded-full border border-[var(--hairline)] px-4 py-2 text-xs font-semibold"
          >
            Ir a cotizaciones
          </Link>
        </div>
      </section>
    </AdminLayout>
  );
}
