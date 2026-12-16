-- Guarda una sola vista de referencia por solicitud. Permanece privada hasta publicar el presupuesto.
ALTER TABLE public.request_attachments
  DROP CONSTRAINT IF EXISTS request_attachments_file_kind_check;

ALTER TABLE public.request_attachments
  ADD CONSTRAINT request_attachments_file_kind_check
  CHECK (file_kind IN ('PHOTO', 'MODEL_3D', 'PREVIEW_3D'));

CREATE UNIQUE INDEX IF NOT EXISTS request_attachments_quote_preview_idx
  ON public.request_attachments (request_id)
  WHERE file_kind = 'PREVIEW_3D';

DROP POLICY IF EXISTS rls_request_attachments_owner ON public.request_attachments;
CREATE POLICY rls_request_attachments_owner ON public.request_attachments
  FOR SELECT TO authenticated
  USING (
    EXISTS (
      SELECT 1 FROM public.quote_requests qr
      WHERE qr.id = request_id AND qr.user_id = (select auth.uid())
        AND (file_kind <> 'PREVIEW_3D' OR qr.status IN ('COTIZADA', 'APROBADA'))
    )
  );
