-- Vértice CR · Migración 002: Cierre de brechas de producción (21 -> 30 tablas 3FN)
-- 100 % idempotente y no destructiva sobre el esquema 001 en PostgreSQL / Supabase.

-- ============================================================================
-- 1. Extensión pgvector (detección segura de schema en Supabase / Postgres)
-- ============================================================================
DO $$
DECLARE
  vec_schema TEXT;
BEGIN
  SELECT n.nspname INTO vec_schema
  FROM pg_extension e
  JOIN pg_namespace n ON n.oid = e.extnamespace
  WHERE e.extname = 'vector';

  IF vec_schema IS NULL THEN
    IF EXISTS (SELECT 1 FROM pg_namespace WHERE nspname = 'extensions') THEN
      CREATE EXTENSION IF NOT EXISTS vector WITH SCHEMA extensions;
    ELSE
      CREATE EXTENSION IF NOT EXISTS vector WITH SCHEMA public;
    END IF;
  END IF;
END $$;

-- ============================================================================
-- 2. users & refresh_tokens (seguridad de cuentas y rotación con family_id)
-- ============================================================================
ALTER TABLE public.users
  ADD COLUMN IF NOT EXISTS phone_cr TEXT,
  ADD COLUMN IF NOT EXISTS email_verified BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS failed_login_attempts SMALLINT NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS locked_until TIMESTAMPTZ;

ALTER TABLE public.refresh_tokens
  ADD COLUMN IF NOT EXISTS family_id UUID NOT NULL DEFAULT gen_random_uuid(),
  ADD COLUMN IF NOT EXISTS replaced_by_token_id UUID REFERENCES public.refresh_tokens(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS ip_masked TEXT;

CREATE INDEX IF NOT EXISTS refresh_tokens_family_id_idx ON public.refresh_tokens (family_id);
CREATE INDEX IF NOT EXISTS refresh_tokens_replaced_by_idx ON public.refresh_tokens (replaced_by_token_id);

-- ============================================================================
-- 3. quote_requests & request_attachments (SPEC-FUNCIONAL-COTIZACIONES)
-- ============================================================================
ALTER TABLE public.quote_requests
  ADD COLUMN IF NOT EXISTS quantity INTEGER NOT NULL DEFAULT 1,
  ADD COLUMN IF NOT EXISTS rejection_reason TEXT;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conrelid = 'public.quote_requests'::regclass
      AND conname = 'quote_requests_quantity_check'
  ) THEN
    ALTER TABLE public.quote_requests
      ADD CONSTRAINT quote_requests_quantity_check CHECK (quantity BETWEEN 1 AND 99);
  END IF;
END $$;

ALTER TABLE public.request_attachments
  ADD COLUMN IF NOT EXISTS original_filename TEXT,
  ADD COLUMN IF NOT EXISTS parsed_meta JSONB NOT NULL DEFAULT '{}'::jsonb;

-- ============================================================================
-- 4. quotes (desglose contable exacto al colón + vínculo a bobina)
-- ============================================================================
ALTER TABLE public.quotes
  ADD COLUMN IF NOT EXISTS supply_id UUID REFERENCES public.supplies(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS quantity INTEGER NOT NULL DEFAULT 1,
  ADD COLUMN IF NOT EXISTS tax_iva_crc NUMERIC(12,2) NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS net_profit_crc NUMERIC(12,2) NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS calc_params JSONB NOT NULL DEFAULT '{}'::jsonb,
  ADD COLUMN IF NOT EXISTS client_note TEXT NOT NULL DEFAULT '';

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conrelid = 'public.quotes'::regclass
      AND conname = 'quotes_quantity_check'
  ) THEN
    ALTER TABLE public.quotes
      ADD CONSTRAINT quotes_quantity_check CHECK (quantity BETWEEN 1 AND 99);
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conrelid = 'public.quotes'::regclass
      AND conname = 'quotes_tax_iva_crc_check'
  ) THEN
    ALTER TABLE public.quotes
      ADD CONSTRAINT quotes_tax_iva_crc_check CHECK (tax_iva_crc >= 0);
  END IF;
END $$;

CREATE INDEX IF NOT EXISTS quotes_supply_id_idx ON public.quotes (supply_id);

-- ============================================================================
-- 5. supplies (costo real de compra + alias de SKU de proveedor)
-- ============================================================================
ALTER TABLE public.supplies
  ADD COLUMN IF NOT EXISTS cost_crc NUMERIC(12,2) NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS supplier_sku_aliases JSONB NOT NULL DEFAULT '[]'::jsonb;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conrelid = 'public.supplies'::regclass
      AND conname = 'supplies_cost_crc_check'
  ) THEN
    ALTER TABLE public.supplies
      ADD CONSTRAINT supplies_cost_crc_check CHECK (cost_crc >= 0);
  END IF;
END $$;

-- ============================================================================
-- 6. products_3d (SKU, costo unitario, modo de stock, variantes y destacados)
-- ============================================================================
ALTER TABLE public.products_3d
  ADD COLUMN IF NOT EXISTS sku TEXT,
  ADD COLUMN IF NOT EXISTS unit_cost_crc NUMERIC(12,2) NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS stock_mode TEXT NOT NULL DEFAULT 'ON_DEMAND',
  ADD COLUMN IF NOT EXISTS stock_qty INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS variants JSONB NOT NULL DEFAULT '[]'::jsonb,
  ADD COLUMN IF NOT EXISTS is_featured BOOLEAN NOT NULL DEFAULT false;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conrelid = 'public.products_3d'::regclass
      AND conname = 'products_3d_unit_cost_crc_check'
  ) THEN
    ALTER TABLE public.products_3d
      ADD CONSTRAINT products_3d_unit_cost_crc_check CHECK (unit_cost_crc >= 0);
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conrelid = 'public.products_3d'::regclass
      AND conname = 'products_3d_stock_mode_check'
  ) THEN
    ALTER TABLE public.products_3d
      ADD CONSTRAINT products_3d_stock_mode_check CHECK (stock_mode IN ('ON_DEMAND', 'STOCK'));
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conrelid = 'public.products_3d'::regclass
      AND conname = 'products_3d_stock_qty_check'
  ) THEN
    ALTER TABLE public.products_3d
      ADD CONSTRAINT products_3d_stock_qty_check CHECK (stock_qty >= 0);
  END IF;
END $$;

CREATE UNIQUE INDEX IF NOT EXISTS products_3d_sku_uidx
  ON public.products_3d (sku)
  WHERE sku IS NOT NULL;

-- ============================================================================
-- 7. inventory_movements (reason_code cerrado para Kardex inmutable)
-- ============================================================================
ALTER TABLE public.inventory_movements
  ADD COLUMN IF NOT EXISTS reason_code TEXT NOT NULL DEFAULT 'PHYSICAL_COUNT';

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conrelid = 'public.inventory_movements'::regclass
      AND conname = 'inventory_movements_reason_code_check'
  ) THEN
    ALTER TABLE public.inventory_movements
      ADD CONSTRAINT inventory_movements_reason_code_check CHECK (
        reason_code IN (
          'SUPPLIER_RESTOCK',
          'PRODUCTION_CONSUMPTION',
          'DAMAGED_SPOILED',
          'CUSTOMER_RETURN',
          'PHYSICAL_COUNT',
          'INTERNAL_CALIBRATION',
          'ORDER_SALE',
          'ORDER_CANCEL_RESTORE'
        )
      );
  END IF;
END $$;

CREATE INDEX IF NOT EXISTS inventory_movements_created_at_idx ON public.inventory_movements (created_at DESC);
CREATE INDEX IF NOT EXISTS inventory_movements_reason_code_idx ON public.inventory_movements (reason_code);

-- ============================================================================
-- 8. campaigns, orders, payments & supplier_invoices
-- ============================================================================
ALTER TABLE public.campaigns
  ADD COLUMN IF NOT EXISTS name TEXT NOT NULL DEFAULT 'Campaña web',
  ADD COLUMN IF NOT EXISTS slug TEXT,
  ADD COLUMN IF NOT EXISTS destination_path TEXT NOT NULL DEFAULT '/',
  ADD COLUMN IF NOT EXISTS budget_crc NUMERIC(12,2) NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS coupon_code TEXT,
  ADD COLUMN IF NOT EXISTS discount_pct NUMERIC(5,2) NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS max_uses INTEGER,
  ADD COLUMN IF NOT EXISTS uses_count INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS clicks_count INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS tokens_used INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS cost_usd NUMERIC(10,6) NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS approved_by UUID REFERENCES public.users(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS starts_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS ends_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS updated_at TIMESTAMPTZ NOT NULL DEFAULT now();

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conrelid = 'public.campaigns'::regclass AND conname = 'campaigns_budget_crc_check'
  ) THEN
    ALTER TABLE public.campaigns ADD CONSTRAINT campaigns_budget_crc_check CHECK (budget_crc >= 0);
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conrelid = 'public.campaigns'::regclass AND conname = 'campaigns_discount_pct_check'
  ) THEN
    ALTER TABLE public.campaigns ADD CONSTRAINT campaigns_discount_pct_check CHECK (discount_pct >= 0 AND discount_pct <= 100);
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conrelid = 'public.campaigns'::regclass AND conname = 'campaigns_max_uses_check'
  ) THEN
    ALTER TABLE public.campaigns ADD CONSTRAINT campaigns_max_uses_check CHECK (max_uses IS NULL OR max_uses > 0);
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conrelid = 'public.campaigns'::regclass AND conname = 'campaigns_uses_count_check'
  ) THEN
    ALTER TABLE public.campaigns ADD CONSTRAINT campaigns_uses_count_check CHECK (uses_count >= 0);
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conrelid = 'public.campaigns'::regclass AND conname = 'campaigns_clicks_count_check'
  ) THEN
    ALTER TABLE public.campaigns ADD CONSTRAINT campaigns_clicks_count_check CHECK (clicks_count >= 0);
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conrelid = 'public.campaigns'::regclass AND conname = 'campaigns_tokens_used_check'
  ) THEN
    ALTER TABLE public.campaigns ADD CONSTRAINT campaigns_tokens_used_check CHECK (tokens_used >= 0);
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conrelid = 'public.campaigns'::regclass AND conname = 'campaigns_cost_usd_check'
  ) THEN
    ALTER TABLE public.campaigns ADD CONSTRAINT campaigns_cost_usd_check CHECK (cost_usd >= 0);
  END IF;
END $$;

CREATE UNIQUE INDEX IF NOT EXISTS campaigns_slug_uidx ON public.campaigns (slug) WHERE slug IS NOT NULL;
CREATE UNIQUE INDEX IF NOT EXISTS campaigns_coupon_code_uidx ON public.campaigns (coupon_code) WHERE coupon_code IS NOT NULL;
CREATE INDEX IF NOT EXISTS campaigns_approved_by_idx ON public.campaigns (approved_by);

-- Actualizar constraint de orders.delivery_method (solo RETIRO_TALLER y CORREOS_CR)
UPDATE public.orders
SET delivery_method = 'CORREOS_CR'
WHERE delivery_method = 'MENSAJERIA_GAM';

DO $$
DECLARE
  c_name TEXT;
BEGIN
  FOR c_name IN
    SELECT conname
    FROM pg_constraint
    WHERE conrelid = 'public.orders'::regclass
      AND contype = 'c'
      AND pg_get_constraintdef(oid) ILIKE '%delivery_method%'
      AND conname <> 'orders_delivery_method_v2_check'
  LOOP
    EXECUTE format('ALTER TABLE public.orders DROP CONSTRAINT IF EXISTS %I', c_name);
  END LOOP;

  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conrelid = 'public.orders'::regclass
      AND conname = 'orders_delivery_method_v2_check'
  ) THEN
    ALTER TABLE public.orders
      ADD CONSTRAINT orders_delivery_method_v2_check CHECK (delivery_method IN ('RETIRO_TALLER', 'CORREOS_CR'));
  END IF;
END $$;

ALTER TABLE public.orders
  ADD COLUMN IF NOT EXISTS shipping_address JSONB NOT NULL DEFAULT '{}'::jsonb,
  ADD COLUMN IF NOT EXISTS tracking_code TEXT,
  ADD COLUMN IF NOT EXISTS campaign_id UUID REFERENCES public.campaigns(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS discount_crc NUMERIC(12,2) NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS subtotal_crc NUMERIC(12,2) NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS tax_iva_crc NUMERIC(12,2) NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS coupon_code TEXT;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conrelid = 'public.orders'::regclass AND conname = 'orders_discount_crc_check'
  ) THEN
    ALTER TABLE public.orders ADD CONSTRAINT orders_discount_crc_check CHECK (discount_crc >= 0);
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conrelid = 'public.orders'::regclass AND conname = 'orders_subtotal_crc_check'
  ) THEN
    ALTER TABLE public.orders ADD CONSTRAINT orders_subtotal_crc_check CHECK (subtotal_crc >= 0);
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conrelid = 'public.orders'::regclass AND conname = 'orders_tax_iva_crc_check'
  ) THEN
    ALTER TABLE public.orders ADD CONSTRAINT orders_tax_iva_crc_check CHECK (tax_iva_crc >= 0);
  END IF;
END $$;

CREATE INDEX IF NOT EXISTS orders_campaign_id_idx ON public.orders (campaign_id);

-- payments
ALTER TABLE public.payments
  ADD COLUMN IF NOT EXISTS rejection_reason TEXT;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conrelid = 'public.payments'::regclass
      AND conname = 'payments_rejection_reason_check'
  ) THEN
    ALTER TABLE public.payments
      ADD CONSTRAINT payments_rejection_reason_check CHECK (
        rejection_reason IS NULL OR rejection_reason IN (
          'Comprobante ilegible',
          'Monto no coincide',
          'Comprobante duplicado',
          'No reflejado en SINPE',
          'Cuenta destino incorrecta'
        )
      );
  END IF;
END $$;

-- supplier_invoices
ALTER TABLE public.supplier_invoices
  ADD COLUMN IF NOT EXISTS invoice_number TEXT,
  ADD COLUMN IF NOT EXISTS currency TEXT NOT NULL DEFAULT 'CRC',
  ADD COLUMN IF NOT EXISTS discount_crc NUMERIC(12,2) NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS exchange_rate_used NUMERIC(10,4);

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conrelid = 'public.supplier_invoices'::regclass AND conname = 'supplier_invoices_currency_check'
  ) THEN
    ALTER TABLE public.supplier_invoices ADD CONSTRAINT supplier_invoices_currency_check CHECK (currency IN ('CRC', 'USD'));
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conrelid = 'public.supplier_invoices'::regclass AND conname = 'supplier_invoices_discount_crc_check'
  ) THEN
    ALTER TABLE public.supplier_invoices ADD CONSTRAINT supplier_invoices_discount_crc_check CHECK (discount_crc >= 0);
  END IF;
END $$;

-- ============================================================================
-- 9. ai_agent_logs & n8n_webhook_logs (métricas LLM + idempotencia)
-- ============================================================================
ALTER TABLE public.ai_agent_logs
  ADD COLUMN IF NOT EXISTS tokens_in INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS tokens_out INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS cost_usd NUMERIC(10,6) NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS steps_count SMALLINT NOT NULL DEFAULT 1,
  ADD COLUMN IF NOT EXISTS session_id TEXT,
  ADD COLUMN IF NOT EXISTS metadata JSONB NOT NULL DEFAULT '{}'::jsonb;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conrelid = 'public.ai_agent_logs'::regclass AND conname = 'ai_agent_logs_tokens_in_check'
  ) THEN
    ALTER TABLE public.ai_agent_logs ADD CONSTRAINT ai_agent_logs_tokens_in_check CHECK (tokens_in >= 0);
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conrelid = 'public.ai_agent_logs'::regclass AND conname = 'ai_agent_logs_tokens_out_check'
  ) THEN
    ALTER TABLE public.ai_agent_logs ADD CONSTRAINT ai_agent_logs_tokens_out_check CHECK (tokens_out >= 0);
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conrelid = 'public.ai_agent_logs'::regclass AND conname = 'ai_agent_logs_cost_usd_check'
  ) THEN
    ALTER TABLE public.ai_agent_logs ADD CONSTRAINT ai_agent_logs_cost_usd_check CHECK (cost_usd >= 0);
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conrelid = 'public.ai_agent_logs'::regclass AND conname = 'ai_agent_logs_steps_count_check'
  ) THEN
    ALTER TABLE public.ai_agent_logs ADD CONSTRAINT ai_agent_logs_steps_count_check CHECK (steps_count >= 0);
  END IF;
END $$;

CREATE INDEX IF NOT EXISTS ai_agent_logs_agent_created_idx ON public.ai_agent_logs (agent_code, created_at DESC);
CREATE INDEX IF NOT EXISTS ai_agent_logs_status_created_idx ON public.ai_agent_logs (status, created_at DESC);

ALTER TABLE public.n8n_webhook_logs
  ADD COLUMN IF NOT EXISTS event_id TEXT;

CREATE INDEX IF NOT EXISTS n8n_webhook_logs_event_id_idx ON public.n8n_webhook_logs (event_id);

-- ============================================================================
-- 10. Nuevas tablas de producción (22..30)
-- ============================================================================

-- 22. user_addresses
CREATE TABLE IF NOT EXISTS public.user_addresses (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
  label TEXT NOT NULL CHECK (char_length(label) BETWEEN 1 AND 50),
  recipient_name TEXT NOT NULL CHECK (char_length(recipient_name) BETWEEN 2 AND 120),
  phone_cr TEXT NOT NULL CHECK (phone_cr ~ '^[0-9]{8}$'),
  province TEXT NOT NULL,
  canton TEXT NOT NULL,
  district TEXT NOT NULL,
  address_details TEXT NOT NULL CHECK (char_length(address_details) >= 10),
  postal_code TEXT,
  is_default BOOLEAN NOT NULL DEFAULT false,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS user_addresses_user_id_idx ON public.user_addresses (user_id);

-- 23. user_passkeys
CREATE TABLE IF NOT EXISTS public.user_passkeys (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
  credential_id TEXT NOT NULL UNIQUE,
  public_key TEXT NOT NULL,
  counter BIGINT NOT NULL DEFAULT 0 CHECK (counter >= 0),
  device_name TEXT NOT NULL DEFAULT 'Dispositivo',
  transports JSONB NOT NULL DEFAULT '[]'::jsonb,
  last_used_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS user_passkeys_user_id_idx ON public.user_passkeys (user_id);

-- 24. mfa_backup_codes
CREATE TABLE IF NOT EXISTS public.mfa_backup_codes (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
  code_hash TEXT NOT NULL,
  used_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS mfa_backup_codes_user_id_idx ON public.mfa_backup_codes (user_id);

-- 25. team_invitations
CREATE TABLE IF NOT EXISTS public.team_invitations (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  email TEXT NOT NULL CHECK (char_length(email) <= 160),
  role_id SMALLINT NOT NULL REFERENCES public.roles(id) ON DELETE RESTRICT,
  token_hash TEXT NOT NULL UNIQUE,
  invited_by UUID REFERENCES public.users(id) ON DELETE SET NULL,
  expires_at TIMESTAMPTZ NOT NULL,
  accepted_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS team_invitations_role_id_idx ON public.team_invitations (role_id);
CREATE INDEX IF NOT EXISTS team_invitations_invited_by_idx ON public.team_invitations (invited_by);

-- 26. workshop_settings (singleton de configuración operativa)
CREATE TABLE IF NOT EXISTS public.workshop_settings (
  id SMALLINT PRIMARY KEY DEFAULT 1 CHECK (id = 1),
  machine_rate_crc_hour NUMERIC(10,2) NOT NULL DEFAULT 1800.00 CHECK (machine_rate_crc_hour >= 0),
  default_margin_pct NUMERIC(5,2) NOT NULL DEFAULT 35.00 CHECK (default_margin_pct >= 0),
  default_waste_pct NUMERIC(5,2) NOT NULL DEFAULT 10.00 CHECK (default_waste_pct >= 0),
  quote_validity_days SMALLINT NOT NULL DEFAULT 7 CHECK (quote_validity_days BETWEEN 1 AND 30),
  min_order_crc NUMERIC(12,2) NOT NULL DEFAULT 3500.00 CHECK (min_order_crc >= 0),
  polymer_rates_crc JSONB NOT NULL DEFAULT '{"PLA": 18, "PLA+": 20, "PETG": 22, "ABS": 23, "ASA": 26, "TPU": 30, "RESINA": 42}'::jsonb,
  sinpe_phone TEXT NOT NULL DEFAULT '88452190',
  sinpe_holder TEXT NOT NULL DEFAULT 'Vértice CR Taller 3D',
  workshop_hours TEXT NOT NULL DEFAULT 'Lunes a viernes 8:00 a. m. – 5:30 p. m. · Sábados 9:00 a. m. – 1:00 p. m.',
  shipping_gam_crc NUMERIC(10,2) NOT NULL DEFAULT 2500.00 CHECK (shipping_gam_crc >= 0),
  shipping_outside_gam_crc NUMERIC(10,2) NOT NULL DEFAULT 3800.00 CHECK (shipping_outside_gam_crc >= 0),
  ai_monthly_budget_usd NUMERIC(8,2) NOT NULL DEFAULT 15.00 CHECK (ai_monthly_budget_usd >= 0),
  ai_commercial_paused BOOLEAN NOT NULL DEFAULT false,
  notify_weekly_report BOOLEAN NOT NULL DEFAULT true,
  notify_security_alerts BOOLEAN NOT NULL DEFAULT true,
  notify_low_stock BOOLEAN NOT NULL DEFAULT true,
  updated_by UUID REFERENCES public.users(id) ON DELETE SET NULL,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- 27. audit_logs (inmutable OWASP A09: solo INSERT y SELECT permitidos)
CREATE TABLE IF NOT EXISTS public.audit_logs (
  id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  event_code TEXT NOT NULL,
  entity_type TEXT NOT NULL,
  entity_id TEXT,
  actor_id UUID REFERENCES public.users(id) ON DELETE SET NULL,
  actor_role TEXT,
  ip_masked TEXT,
  before_data JSONB,
  after_data JSONB,
  metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS audit_logs_created_at_idx ON public.audit_logs (created_at DESC);
CREATE INDEX IF NOT EXISTS audit_logs_event_created_idx ON public.audit_logs (event_code, created_at DESC);
CREATE INDEX IF NOT EXISTS audit_logs_actor_id_idx ON public.audit_logs (actor_id);

CREATE OR REPLACE FUNCTION public.prevent_audit_logs_mutation()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
BEGIN
  RAISE EXCEPTION 'audit_logs is immutable (OWASP A09): UPDATE and DELETE are forbidden';
END;
$$;

DROP TRIGGER IF EXISTS trg_audit_logs_immutable ON public.audit_logs;
CREATE TRIGGER trg_audit_logs_immutable
  BEFORE UPDATE OR DELETE ON public.audit_logs
  FOR EACH ROW
  EXECUTE FUNCTION public.prevent_audit_logs_mutation();

-- 28. knowledge_chunks (RAG pgvector usando el schema detectado dinámicamente)
DO $$
DECLARE
  vec_schema TEXT;
BEGIN
  SELECT n.nspname INTO vec_schema
  FROM pg_extension e
  JOIN pg_namespace n ON n.oid = e.extnamespace
  WHERE e.extname = 'vector';

  IF vec_schema IS NULL THEN
    vec_schema := 'public';
  END IF;

  EXECUTE format(
    'CREATE TABLE IF NOT EXISTS public.knowledge_chunks (
      id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
      source_type TEXT NOT NULL CHECK (source_type IN (''PRODUCT_3D'', ''SUPPLY'', ''POLICY'', ''FAQ'')),
      source_id TEXT NOT NULL,
      title TEXT NOT NULL,
      content TEXT NOT NULL,
      metadata JSONB NOT NULL DEFAULT ''{}''::jsonb,
      embedding %I.vector(768),
      updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
    )',
    vec_schema
  );
END $$;
CREATE INDEX IF NOT EXISTS knowledge_chunks_source_idx ON public.knowledge_chunks (source_type, source_id);

-- 29. product_reviews (reseñas verificadas de compra)
CREATE TABLE IF NOT EXISTS public.product_reviews (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  product_3d_id UUID REFERENCES public.products_3d(id) ON DELETE CASCADE,
  supply_id UUID REFERENCES public.supplies(id) ON DELETE CASCADE,
  user_id UUID NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
  order_id UUID NOT NULL REFERENCES public.orders(id) ON DELETE CASCADE,
  rating SMALLINT NOT NULL CHECK (rating BETWEEN 1 AND 5),
  comment TEXT NOT NULL CHECK (char_length(comment) BETWEEN 5 AND 1000),
  is_verified_purchase BOOLEAN NOT NULL DEFAULT true,
  is_published BOOLEAN NOT NULL DEFAULT true,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CHECK ((product_3d_id IS NOT NULL)::int + (supply_id IS NOT NULL)::int = 1)
);
CREATE INDEX IF NOT EXISTS product_reviews_product_3d_id_idx ON public.product_reviews (product_3d_id);
CREATE INDEX IF NOT EXISTS product_reviews_supply_id_idx ON public.product_reviews (supply_id);
CREATE INDEX IF NOT EXISTS product_reviews_user_id_idx ON public.product_reviews (user_id);
CREATE INDEX IF NOT EXISTS product_reviews_order_id_idx ON public.product_reviews (order_id);

-- 30. product_questions (Q&A moderada con is_published = false por defecto)
CREATE TABLE IF NOT EXISTS public.product_questions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  product_3d_id UUID REFERENCES public.products_3d(id) ON DELETE CASCADE,
  supply_id UUID REFERENCES public.supplies(id) ON DELETE CASCADE,
  user_id UUID NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
  question_text TEXT NOT NULL CHECK (char_length(question_text) BETWEEN 5 AND 600),
  answer_text TEXT,
  answered_by UUID REFERENCES public.users(id) ON DELETE SET NULL,
  is_published BOOLEAN NOT NULL DEFAULT false,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  answered_at TIMESTAMPTZ,
  CHECK ((product_3d_id IS NOT NULL)::int + (supply_id IS NOT NULL)::int = 1)
);
CREATE INDEX IF NOT EXISTS product_questions_product_3d_id_idx ON public.product_questions (product_3d_id);
CREATE INDEX IF NOT EXISTS product_questions_supply_id_idx ON public.product_questions (supply_id);
CREATE INDEX IF NOT EXISTS product_questions_user_id_idx ON public.product_questions (user_id);
CREATE INDEX IF NOT EXISTS product_questions_answered_by_idx ON public.product_questions (answered_by);
