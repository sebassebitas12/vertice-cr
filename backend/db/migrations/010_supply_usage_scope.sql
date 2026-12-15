-- 010_supply_usage_scope.sql
-- Separa insumos disponibles para venta en tienda pública vs insumos de uso interno del taller.

ALTER TABLE public.supplies
  ADD COLUMN IF NOT EXISTS usage_scope TEXT NOT NULL DEFAULT 'VENTA_Y_TALLER';

ALTER TABLE public.supplies
  DROP CONSTRAINT IF EXISTS supplies_usage_scope_check;

ALTER TABLE public.supplies
  ADD CONSTRAINT supplies_usage_scope_check
  CHECK (usage_scope = ANY (ARRAY['VENTA_Y_TALLER'::text, 'SOLO_TALLER'::text]));
