ALTER TABLE public.quote_requests ADD COLUMN IF NOT EXISTS submission_key uuid;
CREATE UNIQUE INDEX IF NOT EXISTS quote_requests_user_submission_key_uidx
  ON public.quote_requests (user_id, submission_key) WHERE submission_key IS NOT NULL;
