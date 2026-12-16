import { useEffect, useRef, useState } from 'react';
import { X } from 'lucide-react';
import { fetchProducts, fetchSupplies } from '../../api/catalogApi';
import { campaignImageReferenceUrl, type CampaignImageReferencePhoto, type CampaignPhotoReference } from '../../api/adminApi';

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
  restoreImageId: string;
  restoreReferences: CampaignImageReferencePhoto[];
  restoreNames: string[];
}

function photoKey(photo: CampaignPhotoReference) {
  return [photo.kind, photo.itemId, photo.photoIndex].join(':');
}

function itemKey(photo: Pick<CampaignPhotoReference, 'kind' | 'itemId'>) {
  return [photo.kind, photo.itemId].join(':');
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
  const referenceItems = new Set(references
    .filter((reference) => reference.itemId)
    .map((reference) => [reference.kind, reference.itemId].join(':')));
  const distinctNames = new Set(names.map((name) => name.trim()).filter(Boolean));
  if (referenceItems.size > 1 || (!referenceItems.size && distinctNames.size > 1)) return [];

  const restored: ReferencePhoto[] = [];
  const seen = new Set<string>();

  for (const reference of references) {
    if (restored.length >= 3) break;
    if (!reference.itemId || !Number.isInteger(reference.photoIndex)) continue;
    const match = available.find((photo) =>
      photo.kind === reference.kind &&
      photo.itemId === reference.itemId &&
      photo.photoIndex === reference.photoIndex
    );
    if (!match || (restored.length && itemKey(match) !== itemKey(restored[0]))) continue;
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
    if (!match || (restored.length && itemKey(match) !== itemKey(restored[0]))) continue;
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
  restoreImageId,
  restoreReferences,
  restoreNames,
}: Props) {
  const [photos, setPhotos] = useState<ReferencePhoto[] | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState(false);
  const [filter, setFilter] = useState('');
  const [open, setOpen] = useState(false);
  const [recoveryState, setRecoveryState] = useState<{ key: string; message: string; error?: boolean } | null>(null);
  const recoveredKey = useRef('');
  const restoreSignature = JSON.stringify({ references: restoreReferences, names: restoreNames });
  const recoveryKey = restoreKey + ':' + restoreSignature;
  const recovery = recoveryState?.key === restoreKey ? recoveryState : null;
  const restoring = Boolean(
    restoreKey &&
    !selected.length &&
    (restoreNames.length > 0 || restoreReferences.length > 0) &&
    !photos &&
    !recovery
  );

  useEffect(() => {
    if (!restoreKey || selected.length || recoveredKey.current === recoveryKey) return;
    recoveredKey.current = recoveryKey;

    const restoreData = JSON.parse(restoreSignature) as {
      references: CampaignImageReferencePhoto[];
      names: string[];
    };
    if (!restoreData.references.length && !restoreData.names.length) return;

    let cancelled = false;
    const recover = async () => {
      try {
        const savedPhotos: ReferencePhoto[] = restoreData.references
          .filter((reference) => Boolean(reference.itemId) && Number.isInteger(reference.photoIndex) && Number.isInteger(reference.index))
          .map((reference) => ({
            kind: reference.kind,
            itemId: reference.itemId as string,
            photoIndex: reference.photoIndex as number,
            name: reference.name,
            url: campaignImageReferenceUrl(campaignId, restoreImageId, reference.index),
          }));
        let restored = savedPhotos;
        if (!restored.length && restoreData.names.length) {
          const available = photos ?? await fetchCatalogReferencePhotos();
          await Promise.resolve();
          if (cancelled) return;
          if (!photos) setPhotos(available);
          restored = restorePreviousPhotos(available, restoreData.references, restoreData.names);
        }
        if (cancelled) return;
        const previousSelectionMixed = new Set(restoreData.references
          .filter((reference) => reference.itemId)
          .map((reference) => [reference.kind, reference.itemId].join(':'))).size > 1 ||
          (!restoreData.references.length && new Set(restoreData.names.map((name) => name.trim()).filter(Boolean)).size > 1);
        const message = previousSelectionMixed
          ? 'La variante anterior mezclaba productos distintos. Elegí de nuevo un solo producto para crear el anuncio.'
          : savedPhotos.length === restored.length && restored.length
          ? restored.length === 1
            ? 'Recuperamos la copia exacta de la foto usada en esta variante.'
            : 'Recuperamos las copias exactas de las fotos usadas en esta variante.'
          : restored.length === 1
            ? 'Recuperamos la foto del catálogo usada en esta variante.'
            : restored.length > 1
              ? 'Recuperamos las fotos del catálogo usadas en esta variante.'
              : 'La foto anterior ya no está disponible en el catálogo. Elegí otra para generar el anuncio.';
        if (restored.length) onChange(restored);
        setRecoveryState({ key: restoreKey, message });
      } catch {
        if (!cancelled) {
          setRecoveryState({
            key: restoreKey,
            message: 'No pudimos recuperar la foto anterior. Abrí el catálogo y elegí una foto.',
            error: true,
          });
        }
      }
    };

    void recover();
    return () => {
      cancelled = true;
    };
  }, [campaignId, restoreImageId, restoreKey, recoveryKey, restoreSignature, selected.length, photos, onChange]);

  async function toggle() {
    const nextOpen = !open;
    setOpen(nextOpen);
    if (!nextOpen || photos || loading || restoring) return;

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

  const selectedKeys = new Set(selected.map(photoKey));
  const selectedItemKey = selected[0] ? itemKey(selected[0]) : null;
  const visible = (photos || []).filter((photo) =>
    photo.name.toLocaleLowerCase().includes(filter.trim().toLocaleLowerCase()) &&
    (!selectedItemKey || itemKey(photo) === selectedItemKey)
  );

  return (
    <div className="space-y-2 border-t border-[var(--hairline)] pt-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h4 className="text-sm font-semibold">Fotos del catálogo</h4>
        <span className="text-xs text-[var(--text-secondary)]">{selected.length} de 3</span>
      </div>
      {selected.length > 0 && (
        <p className="text-xs leading-relaxed text-[var(--text-secondary)]">
          Este anuncio muestra <strong className="text-[var(--text-primary)]">{selected[0].name}</strong>. Podés sumar hasta tres fotos de este mismo producto.
          Para elegir otro, quitá primero las fotos actuales.
        </p>
      )}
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
      {restoring && (
        <p role="status" className="text-xs text-[var(--text-secondary)]">Buscando la foto anterior en el catálogo…</p>
      )}
      {recovery?.message && <p role={recovery.error ? 'alert' : 'status'} className="text-xs text-[var(--text-secondary)]">{recovery.message}</p>}
      <button type="button" disabled={disabled} aria-expanded={open} onClick={() => void toggle()} className="btn-ghost w-full rounded-lg px-3 py-2 text-sm font-semibold">
        {open ? 'Cerrar catálogo' : selected.length ? 'Agregar otra vista del mismo producto' : 'Elegir producto del catálogo'}
      </button>
      {open && (
        <div className="space-y-2">
          <input type="search" value={filter} onChange={(event) => setFilter(event.target.value)} placeholder={selected.length ? 'Buscar otra vista de este producto' : 'Buscar pieza o insumo'}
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
                  <span className="block break-words p-1 text-xs">{photo.name} · Vista {photo.photoIndex + 1}</span>
                </button>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
}
