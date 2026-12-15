-- runMigrations executes each file in a transaction. Preserve historical decisions.
ALTER TABLE public.legal_consents DROP CONSTRAINT IF EXISTS legal_consents_doc_type_check;
ALTER TABLE public.legal_consents
 ADD COLUMN IF NOT EXISTS source TEXT NOT NULL DEFAULT 'legacy',
 ADD COLUMN IF NOT EXISTS resource_id UUID,
 ADD COLUMN IF NOT EXISTS revoked_at TIMESTAMPTZ,
 ADD CONSTRAINT legal_consents_doc_type_check CHECK (doc_type IN ('PRIVACY','TERMS','PURCHASE','PHOTO_3D','VISION','MARKETING'));
CREATE INDEX IF NOT EXISTS consent_lookup ON public.legal_consents(user_id, doc_type, resource_id, policy_version);
CREATE TABLE IF NOT EXISTS public.customer_claims (
 id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
 user_id UUID NOT NULL REFERENCES public.users(id),
 message TEXT NOT NULL, response TEXT,
 created_at TIMESTAMPTZ NOT NULL DEFAULT now(), answered_at TIMESTAMPTZ
);
ALTER TABLE public.customer_claims ENABLE ROW LEVEL SECURITY;
CREATE INDEX IF NOT EXISTS claims_owner ON public.customer_claims(user_id,created_at);
