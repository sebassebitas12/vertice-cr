-- Imágenes de anuncios guardadas en Storage privado. Esta columna solo guarda referencias y selección.
ALTER TABLE public.campaigns
  ADD COLUMN IF NOT EXISTS creative_assets JSONB NOT NULL DEFAULT '{"images":[],"selectedId":null}'::jsonb;
