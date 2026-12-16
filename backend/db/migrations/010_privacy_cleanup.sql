-- El ejecutor usa una transacción. Las bajas históricas no se procesan automáticamente.
ALTER TABLE public.account_deletion_requests
  ADD COLUMN IF NOT EXISTS cleanup_requested BOOLEAN NOT NULL DEFAULT false;
CREATE INDEX IF NOT EXISTS pending_account_cleanup
  ON public.account_deletion_requests (created_at) WHERE cleanup_requested AND status = 'REQUESTED';
