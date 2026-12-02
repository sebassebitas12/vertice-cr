-- Vértice CR · Migración 004: galería múltiple en insumos (supplies.gallery_urls)
ALTER TABLE public.supplies
  ADD COLUMN IF NOT EXISTS gallery_urls JSONB NOT NULL DEFAULT '[]'::jsonb;
