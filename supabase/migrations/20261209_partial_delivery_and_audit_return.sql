-- ==============================================================================
-- Salud360 — Fase 3B: Entrega Parcial con Seguimiento + Devolución a Auditoría
--
-- MIGRACIÓN 100% ADITIVA Y RETROCOMPATIBLE (aplicar únicamente en clínicas
-- con módulo de Auditoría HC activo, ej. Traumas y Fracturas — sin tocar ODIECO):
--   1. Habilita status = 'partial_delivery' en public.requests.
--   2. Habilita audit_status = 'returned_to_audit' en public.requests.
--   3. Agrega columnas de seguimiento de faltantes y trazabilidad de devoluciones.
-- ==============================================================================

-- 1. Ampliar CHECK constraint de public.requests.status para incluir 'partial_delivery'
DO $$
DECLARE
  c_name TEXT;
BEGIN
  FOR c_name IN
    SELECT con.conname
    FROM pg_constraint con
    JOIN pg_class rel ON rel.oid = con.conrelid
    JOIN pg_namespace nsp ON nsp.oid = rel.relnamespace
    WHERE nsp.nspname = 'public'
      AND rel.relname = 'requests'
      AND con.contype = 'c'
      AND pg_get_constraintdef(con.oid) ~* '\bstatus\b'
      AND pg_get_constraintdef(con.oid) !~* '\baudit_status\b'
  LOOP
    EXECUTE format('ALTER TABLE public.requests DROP CONSTRAINT %I', c_name);
  END LOOP;

  ALTER TABLE public.requests
    ADD CONSTRAINT requests_status_check
    CHECK (status IN (
      'received',
      'processing',
      'partial_delivery',
      'responded',
      'closed',
      'escalated'
    ));
END $$;

-- 2. Ampliar CHECK constraint de public.requests.audit_status para incluir 'returned_to_audit'
DO $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'requests_audit_status_check'
  ) THEN
    ALTER TABLE public.requests DROP CONSTRAINT requests_audit_status_check;
  END IF;

  ALTER TABLE public.requests
    ADD CONSTRAINT requests_audit_status_check
    CHECK (audit_status IN (
      'not_required',
      'pending_assignment',
      'in_audit',
      'returned_to_audit',
      'approved_total',
      'approved_partial',
      'denied'
    ));
END $$;

-- 3. Columnas aditivas de seguimiento de Entrega Parcial y Devolución a Auditoría
ALTER TABLE public.requests
  ADD COLUMN IF NOT EXISTS partial_delivered_at TIMESTAMP WITH TIME ZONE,
  ADD COLUMN IF NOT EXISTS pending_documents_notes TEXT,
  ADD COLUMN IF NOT EXISTS audit_return_reason TEXT,
  ADD COLUMN IF NOT EXISTS audit_returned_at TIMESTAMP WITH TIME ZONE,
  ADD COLUMN IF NOT EXISTS audit_returned_by UUID REFERENCES public.users(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS audit_return_count INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS audit_previous_status TEXT;

-- 4. Índice rápido para seguimiento de entregas parciales y devueltas
CREATE INDEX IF NOT EXISTS idx_requests_partial_and_returned
  ON public.requests (institution_id, status, audit_status, created_at DESC)
  WHERE status = 'partial_delivery' OR audit_status = 'returned_to_audit';

NOTIFY pgrst, 'reload schema';
