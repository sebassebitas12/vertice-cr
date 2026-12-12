import { useEffect, useRef, useState } from 'react';
import { X } from 'lucide-react';
import { fetchProducts, fetchSupplies } from '../../api/catalogApi';
import type { CampaignImageReferencePhoto, CampaignPhotoReference } from '../../api/adminApi';

export interface ReferencePhoto extends CampaignPhotoReference {
  name: string;
  url: string;
}

interface Props {
  campaignId: string;
  selected: ReferencePhoto[];
  onChange: (photos: ReferencePhoto[]) => void;
  disabled: boolean;
  restoreKey: string;
  restoreReferences: CampaignImageReferencePhoto[];
  restoreNames: string[];
}

function photoKey(photo: CampaignPhotoReference) {
  return [photo.kind, photo.itemId, photo.photoIndex].join(':');
}

async function fetchCatalogReferencePhotos(): Promise<ReferencePhoto[]> {
  const [products, supplies] = await Promise.all([fetchProducts(), fetchSupplies()]);
  const items = [
    ...products.items.map((item) => ({ ...item, kind: 'product' as const })),
    ...supplies.items.map((item) => ({ ...item, kind: 'supply' as const })),
  ];
  return items.flatMap((item) =>
    [...new Set([item.imageUrl, ...(item.galleryUrls || [])].filter((url): url is string => Boolean(url)))].map(
      (url, photoIndex) => ({ url, name: item.name, kind: item.kind, itemId: item.id, photoIndex })
    )
  );
}

function restorePreviousPhotos(
  available: ReferencePhoto[],
  references: CampaignImageReferencePhoto[],
  names: string[]
) {
  const restored: ReferencePhoto[] = [];
  const seen = new Set<string>();

  for (const reference of references) {
    if (!reference.itemId || !Number.isInteger(reference.photoIndex)) continue;
    const match = available.find((photo) =>
      photo.kind === reference.kind &&
      photo.itemId === reference.itemId &&
      photo.photoIndex === reference.photoIndex
    );
    if (!match) continue;
    const key = photoKey(match);
    if (!seen.has(key)) {
      restored.push(match);
      seen.add(key);
    }
  }

  for (const name of names) {
    if (restored.length >= 3) break;
    const match = available.find((photo) => photo.name === name && photo.photoIndex === 0)
      || available.find((photo) => photo.name === name);
    if (!match) continue;
    const key = photoKey(match);
    if (!seen.has(key)) {
      restored.push(match);
      seen.add(key);
    }
  }

  return restored.slice(0, 3);
}

export default function CampaignReferencePicker({
  campaignId,
  selected,
  onChange,
  disabled,
  restoreKey,
  restoreReferences,
  restoreNames,
}: Props) {
  const [photos, setPhotos] = useState<ReferencePhoto[] | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState(false);
  const [filter, setFilter] = useState('');
  const [open, setOpen] = useState(false);
  const [recoveryMessage, setRecoveryMessage] = useState('');
  const recoveredKey = useRef('');
  const onChangeRef = useRef(onChange);
  onChangeRef.current = onChange;
  const restoreSignature = JSON.stringify({ references: restoreReferences, names: restoreNames });

  useEffect(() => {
    recoveredKey.current = '';
    setLoading(false);
    setError(false);
    setRecoveryMessage('');
  }, [campaignId, restoreKey]);

  useEffect(() => {
    const restoreData = JSON.parse(restoreSignature) as {
      references: CampaignImageReferencePhoto[];
      names: string[];
    };
    if (
      !restoreKey ||
      selected.length ||
      (!restoreData.references.length && !restoreData.names.length) ||
      recoveredKey.current === restoreKey
    ) return;

    if (photos) {
      const restored = restorePreviousPhotos(photos, restoreData.references, restoreData.names);
      recoveredKey.current = restoreKey;
      if (restored.length) {
        onChangeRef.current(restored);
        setRecoveryMessage(
          restored.length === 1
            ? 'Recuperamos la foto del catálogo usada en esta variante.'
            : 'Recuperamos las fotos del catálogo usadas en esta variante.'
        );
      } else {
        setRecoveryMessage('La foto anterior ya no está disponible en el catálogo. Elegí otra para generar el anuncio.');
      }
      return;
    }

    let cancelled = false;
    setLoading(true);
    setError(false);
    void fetchCatalogReferencePhotos()
      .then((loaded) => {
        if (cancelled) return;
        setPhotos(loaded);
      })
      .catch(() => {
        if (!cancelled) {
          setError(true);
          setRecoveryMessage('No pudimos recuperar la foto anterior. Abrí el catálogo y elegí una foto.');
        }
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [campaignId, restoreKey, restoreSignature, selected.length, photos]);

  async function toggle() {
    const nextOpen = !open;
    setOpen(nextOpen);
    if (!nextOpen || photos || loading) return;

    setLoading(true);
    setError(false);
    try {
      setPhotos(await fetchCatalogReferencePhotos());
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
            <li key={photoKey(photo)} className="relative w-20">
              <img src={photo.url} alt={photo.name} className="h-14 w-14 rounded-lg object-cover" />
              <span className="block truncate text-[10px] text-[var(--text-secondary)]" title={photo.name}>{photo.name}</span>
              <button type="button" onClick={() => onChange(selected.filter((p) => photoKey(p) !== photoKey(photo)))} disabled={disabled}
                aria-label={'Quitar foto de ' + photo.name} className="absolute right-0 top-0 rounded bg-black p-1 text-white">
                <X className="h-3.5 w-3.5" />
              </button>
            </li>
          ))}
        </ul>
      )}
      {loading && !open && selected.length === 0 && (restoreNames.length > 0 || restoreReferences.length > 0) && (
        <p role="status" className="text-xs text-[var(--text-secondary)]">Buscando la foto anterior en el catálogo…</p>
      )}
      {recoveryMessage && <p role="status" className="text-xs text-[var(--text-secondary)]">{recoveryMessage}</p>}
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
