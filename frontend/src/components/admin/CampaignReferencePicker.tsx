import { useState } from 'react';
import { X } from 'lucide-react';
import { fetchProducts, fetchSupplies } from '../../api/catalogApi';
import type { CampaignPhotoReference } from '../../api/adminApi';

export interface ReferencePhoto extends CampaignPhotoReference {
  name: string;
  url: string;
}

interface Props {
  selected: ReferencePhoto[];
  onChange: (photos: ReferencePhoto[]) => void;
  disabled: boolean;
}

function photoKey(photo: CampaignPhotoReference) {
  return [photo.kind, photo.itemId, photo.photoIndex].join(':');
}

export default function CampaignReferencePicker({ selected, onChange, disabled }: Props) {
  const [photos, setPhotos] = useState<ReferencePhoto[] | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState(false);
  const [filter, setFilter] = useState('');
  const [open, setOpen] = useState(false);

  async function toggle() {
    setOpen(!open);
    if (open || photos || loading) return;
    setLoading(true);
    setError(false);
    try {
      const [products, supplies] = await Promise.all([fetchProducts(), fetchSupplies()]);
      const items = [
        ...products.items.map((item) => ({ ...item, kind: 'product' as const })),
        ...supplies.items.map((item) => ({ ...item, kind: 'supply' as const })),
      ];
      setPhotos(items.flatMap((item) =>
        [...new Set([item.imageUrl, ...(item.galleryUrls || [])].filter((url): url is string => Boolean(url)))].map(
          (url, photoIndex) => ({ url, name: item.name, kind: item.kind, itemId: item.id, photoIndex })
        )
      ));
    } catch {
      setError(true);
    } finally {
      setLoading(false);
    }
  }

  const visible = (photos || []).filter(({ name }) => name.toLocaleLowerCase().includes(filter.trim().toLocaleLowerCase()));
  const selectedKeys = new Set(selected.map(photoKey));

  return (
    <div className="space-y-2 border-t border-[var(--hairline)] pt-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h4 className="text-sm font-semibold">Fotos del catálogo</h4>
        <span className="text-xs text-[var(--text-secondary)]">{selected.length} de 3</span>
      </div>
      {selected.length > 0 && (
        <ul className="flex flex-wrap gap-2">
          {selected.map((photo) => (
            <li key={photoKey(photo)} className="relative">
              <img src={photo.url} alt={photo.name} className="h-14 w-14 rounded-lg object-cover" />
              <button type="button" onClick={() => onChange(selected.filter((p) => photoKey(p) !== photoKey(photo)))} disabled={disabled}
                aria-label={'Quitar foto de ' + photo.name} className="absolute right-0 top-0 rounded bg-black p-1 text-white">
                <X className="h-3.5 w-3.5" />
              </button>
            </li>
          ))}
        </ul>
      )}
      <button type="button" disabled={disabled} aria-expanded={open} onClick={() => void toggle()} className="btn-ghost w-full rounded-lg px-3 py-2 text-sm font-semibold">
        {open ? 'Cerrar catálogo' : 'Elegir fotos de referencia'}
      </button>
      {open && (
        <div className="space-y-2">
          <input type="search" value={filter} onChange={(event) => setFilter(event.target.value)} placeholder="Buscar pieza o insumo"
            aria-label="Buscar pieza o insumo" className="input-matte w-full rounded-lg px-3 py-2 text-sm" />
          {loading && <p role="status" className="text-sm">Cargando fotos…</p>}
          {error && <p role="alert" className="text-sm">No pudimos cargar el catálogo. Cerralo y volvé a abrirlo.</p>}
          {photos && !visible.length && <p className="text-sm">No encontramos fotos.</p>}
          <div className="grid max-h-64 grid-cols-2 gap-2 overflow-y-auto p-1">
            {visible.map((photo) => {
              const key = photoKey(photo);
              const active = selectedKeys.has(key);
              return (
                <button key={key} type="button" aria-pressed={active} disabled={disabled || (!active && selected.length >= 3)}
                  onClick={() => onChange(active ? selected.filter((p) => photoKey(p) !== key) : [...selected, photo])}
                  className={'min-w-0 rounded-lg border p-1 text-left disabled:opacity-50 ' + (active ? 'border-[var(--accent)]' : 'border-[var(--hairline)]')}>
                  <img src={photo.url} alt="" loading="lazy" className="aspect-square w-full rounded object-cover" />
                  <span className="block break-words p-1 text-xs">{photo.name} · Foto {photo.photoIndex + 1}</span>
                </button>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
}
