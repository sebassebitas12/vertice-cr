-- 009_filament_subtypes.sql
-- Amplía la taxonomía de polímeros FDM (subtipos reales de PLA, PETG y Nylon PA-CF)
-- y actualiza tarifas base faltantes en workshop_settings sin sobrescribir las existentes.

ALTER TABLE public.products_3d
  DROP CONSTRAINT IF EXISTS products_3d_default_polymer_check;

ALTER TABLE public.products_3d
  ADD CONSTRAINT products_3d_default_polymer_check
  CHECK (
    default_polymer = ANY (
      ARRAY[
        'PLA'::text,
        'PLA+'::text,
        'PLA Silk'::text,
        'PLA Matte'::text,
        'PLA-CF'::text,
        'PLA High Speed'::text,
        'PLA Especial'::text,
        'PETG'::text,
        'PETG-CF'::text,
        'ABS'::text,
        'ASA'::text,
        'TPU'::text,
        'PA-CF'::text,
        'RESINA'::text
      ]
    )
  );

UPDATE public.workshop_settings
SET polymer_rates_crc = jsonb_build_object(
  'PLA', 18,
  'PLA+', 20,
  'PLA Silk', 22,
  'PLA Matte', 21,
  'PLA-CF', 28,
  'PLA High Speed', 21,
  'PLA Especial', 24,
  'PETG', 22,
  'PETG-CF', 30,
  'ABS', 23,
  'ASA', 28,
  'TPU', 30,
  'PA-CF', 42,
  'RESINA', 42
) || COALESCE(polymer_rates_crc, '{}'::jsonb)
WHERE id = 1;

-- Reclasificar carretes existentes que tenían subtipo real en el nombre pero quedaron forzados a PLA+ o PETG
UPDATE public.supplies
SET polymer = 'PLA-CF', updated_at = now()
WHERE sku = 'FIL-PLACF-BLK-1KG' AND polymer = 'PLA+';

UPDATE public.supplies
SET polymer = 'PLA Silk', updated_at = now()
WHERE sku = 'FIL-PLA-SLK-1KG' AND polymer = 'PLA+';

UPDATE public.supplies
SET polymer = 'PLA Matte', updated_at = now()
WHERE sku = 'FIL-PLA-BLK-1KG' AND polymer = 'PLA+';

UPDATE public.supplies
SET polymer = 'PETG-CF', updated_at = now()
WHERE sku = 'FIL-PETGCF-GRY-1KG' AND polymer = 'PETG';
