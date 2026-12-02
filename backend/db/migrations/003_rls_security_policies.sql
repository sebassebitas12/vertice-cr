-- Vértice CR · Migración 003: Row Level Security (RLS) en las 30 tablas + schema_migrations
-- Defensa en profundidad para Supabase PostgREST (anon / authenticated) sin bloquear
-- al servidor Express/Sequelize que opera con rol propietario.

-- 1. Activar RLS en todas las tablas del esquema público
ALTER TABLE public.users ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.roles ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.user_roles ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.refresh_tokens ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.password_reset_tokens ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.products_3d ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.supplies ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.inventory_movements ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.quote_requests ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.request_attachments ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.quotes ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.orders ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.order_items ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.payments ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.supplier_invoices ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.exchange_rates ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.campaigns ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.ai_agent_logs ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.n8n_webhook_logs ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.legal_consents ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.account_deletion_requests ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.user_addresses ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.user_passkeys ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.mfa_backup_codes ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.team_invitations ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.workshop_settings ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.audit_logs ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.knowledge_chunks ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.product_reviews ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.product_questions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.schema_migrations ENABLE ROW LEVEL SECURITY;

-- 2. Políticas de catálogo público (solo lectura de ítems publicados/activos)
DROP POLICY IF EXISTS rls_products_3d_public_read ON public.products_3d;
CREATE POLICY rls_products_3d_public_read ON public.products_3d
  FOR SELECT TO anon, authenticated
  USING (is_published = true);

DROP POLICY IF EXISTS rls_supplies_public_read ON public.supplies;
CREATE POLICY rls_supplies_public_read ON public.supplies
  FOR SELECT TO anon, authenticated
  USING (is_active = true);

DROP POLICY IF EXISTS rls_exchange_rates_public_read ON public.exchange_rates;
CREATE POLICY rls_exchange_rates_public_read ON public.exchange_rates
  FOR SELECT TO anon, authenticated
  USING (true);

DROP POLICY IF EXISTS rls_product_reviews_public_read ON public.product_reviews;
CREATE POLICY rls_product_reviews_public_read ON public.product_reviews
  FOR SELECT TO anon, authenticated
  USING (is_published = true);

DROP POLICY IF EXISTS rls_product_questions_public_read ON public.product_questions;
CREATE POLICY rls_product_questions_public_read ON public.product_questions
  FOR SELECT TO anon, authenticated
  USING (is_published = true);

-- 3. Políticas de aislamiento por dueño (solo registros propios para authenticated)
DROP POLICY IF EXISTS rls_users_owner_read ON public.users;
CREATE POLICY rls_users_owner_read ON public.users
  FOR SELECT TO authenticated
  USING (id = (select auth.uid()));

DROP POLICY IF EXISTS rls_user_addresses_owner ON public.user_addresses;
CREATE POLICY rls_user_addresses_owner ON public.user_addresses
  FOR SELECT TO authenticated
  USING (user_id = (select auth.uid()));

DROP POLICY IF EXISTS rls_user_passkeys_owner ON public.user_passkeys;
CREATE POLICY rls_user_passkeys_owner ON public.user_passkeys
  FOR SELECT TO authenticated
  USING (user_id = (select auth.uid()));

DROP POLICY IF EXISTS rls_orders_owner ON public.orders;
CREATE POLICY rls_orders_owner ON public.orders
  FOR SELECT TO authenticated
  USING (user_id = (select auth.uid()));

DROP POLICY IF EXISTS rls_order_items_owner ON public.order_items;
CREATE POLICY rls_order_items_owner ON public.order_items
  FOR SELECT TO authenticated
  USING (
    EXISTS (
      SELECT 1 FROM public.orders o
      WHERE o.id = order_id AND o.user_id = (select auth.uid())
    )
  );

DROP POLICY IF EXISTS rls_payments_owner ON public.payments;
CREATE POLICY rls_payments_owner ON public.payments
  FOR SELECT TO authenticated
  USING (
    EXISTS (
      SELECT 1 FROM public.orders o
      WHERE o.id = order_id AND o.user_id = (select auth.uid())
    )
  );

DROP POLICY IF EXISTS rls_quote_requests_owner ON public.quote_requests;
CREATE POLICY rls_quote_requests_owner ON public.quote_requests
  FOR SELECT TO authenticated
  USING (user_id = (select auth.uid()));

DROP POLICY IF EXISTS rls_request_attachments_owner ON public.request_attachments;
CREATE POLICY rls_request_attachments_owner ON public.request_attachments
  FOR SELECT TO authenticated
  USING (
    EXISTS (
      SELECT 1 FROM public.quote_requests qr
      WHERE qr.id = request_id AND qr.user_id = (select auth.uid())
    )
  );

DROP POLICY IF EXISTS rls_quotes_owner ON public.quotes;
CREATE POLICY rls_quotes_owner ON public.quotes
  FOR SELECT TO authenticated
  USING (
    EXISTS (
      SELECT 1 FROM public.quote_requests qr
      WHERE qr.id = request_id AND qr.user_id = (select auth.uid())
    )
  );

DROP POLICY IF EXISTS rls_legal_consents_owner ON public.legal_consents;
CREATE POLICY rls_legal_consents_owner ON public.legal_consents
  FOR SELECT TO authenticated
  USING (user_id = (select auth.uid()));

DROP POLICY IF EXISTS rls_deletion_requests_owner ON public.account_deletion_requests;
CREATE POLICY rls_deletion_requests_owner ON public.account_deletion_requests
  FOR SELECT TO authenticated
  USING (user_id = (select auth.uid()));

-- 4. Revocación de privilegios directos de escritura/lectura sensible para roles cliente PostgREST
REVOKE INSERT, UPDATE, DELETE ON public.audit_logs FROM anon, authenticated;
REVOKE ALL ON public.refresh_tokens FROM anon, authenticated;
REVOKE ALL ON public.password_reset_tokens FROM anon, authenticated;
REVOKE ALL ON public.mfa_backup_codes FROM anon, authenticated;
REVOKE ALL ON public.team_invitations FROM anon, authenticated;
REVOKE ALL ON public.ai_agent_logs FROM anon, authenticated;
REVOKE ALL ON public.n8n_webhook_logs FROM anon, authenticated;
REVOKE ALL ON public.supplier_invoices FROM anon, authenticated;
REVOKE ALL ON public.inventory_movements FROM anon, authenticated;
REVOKE ALL ON public.workshop_settings FROM anon, authenticated;
REVOKE ALL ON public.schema_migrations FROM anon, authenticated;
