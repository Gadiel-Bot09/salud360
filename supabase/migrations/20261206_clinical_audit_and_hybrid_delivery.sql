-- ==============================================================================
-- Salud360 — Fase 3: Auditoría Médica/Legal HC + Gestión Documental + Entrega Híbrida
--
-- MIGRACIÓN 100% ADITIVA Y RETROCOMPATIBLE:
-- - No modifica ni elimina ninguna columna existente.
-- - Las solicitudes existentes (ej. ODIECO) conservan audit_status = 'not_required'
--   y direct_delivery_without_audit = false sin impacto operativo.
-- ==============================================================================

-- 1. Columnas aditivas de Auditoría Médica/Legal y Entrega en public.requests
ALTER TABLE public.requests
  ADD COLUMN IF NOT EXISTS audit_status TEXT NOT NULL DEFAULT 'not_required',
  ADD COLUMN IF NOT EXISTS assigned_auditor_id UUID REFERENCES public.users(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS audit_decision_notes TEXT,
  ADD COLUMN IF NOT EXISTS audit_authorized_scope TEXT,
  ADD COLUMN IF NOT EXISTS audit_assigned_at TIMESTAMP WITH TIME ZONE,
  ADD COLUMN IF NOT EXISTS audit_decided_at TIMESTAMP WITH TIME ZONE,
  ADD COLUMN IF NOT EXISTS direct_delivery_without_audit BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS direct_delivery_reason TEXT,
  ADD COLUMN IF NOT EXISTS delivered_at TIMESTAMP WITH TIME ZONE;

-- Constraint seguro de valores permitidos para audit_status
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'requests_audit_status_check'
  ) THEN
    ALTER TABLE public.requests
      ADD CONSTRAINT requests_audit_status_check
      CHECK (audit_status IN (
        'not_required',
        'pending_assignment',
        'in_audit',
        'approved_total',
        'approved_partial',
        'denied'
      ));
  END IF;
END $$;

-- Índices para alto volumen de solicitudes en clínicas grandes
CREATE INDEX IF NOT EXISTS idx_requests_inst_audit_status
  ON public.requests (institution_id, audit_status, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_requests_assigned_auditor
  ON public.requests (assigned_auditor_id, audit_status)
  WHERE assigned_auditor_id IS NOT NULL;

-- 2. Tabla de Enlaces Seguros Temporales para Entrega Híbrida (Historias Clínicas pesadas >= 8 MB)
CREATE TABLE IF NOT EXISTS public.request_delivery_links (
  id UUID DEFAULT uuid_generate_v4() PRIMARY KEY,
  request_id UUID NOT NULL REFERENCES public.requests(id) ON DELETE CASCADE,
  institution_id UUID NOT NULL REFERENCES public.institutions(id) ON DELETE CASCADE,
  token TEXT NOT NULL UNIQUE,
  files_json JSONB NOT NULL DEFAULT '[]'::jsonb,
  total_size_bytes BIGINT NOT NULL DEFAULT 0,
  expires_at TIMESTAMP WITH TIME ZONE NOT NULL,
  download_count INTEGER NOT NULL DEFAULT 0,
  last_downloaded_at TIMESTAMP WITH TIME ZONE,
  revoked BOOLEAN NOT NULL DEFAULT false,
  created_by UUID REFERENCES public.users(id) ON DELETE SET NULL,
  created_at TIMESTAMP WITH TIME ZONE DEFAULT timezone('utc'::text, now()) NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_delivery_links_request
  ON public.request_delivery_links (request_id, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_delivery_links_token
  ON public.request_delivery_links (token);

-- Habilitar RLS en request_delivery_links
ALTER TABLE public.request_delivery_links ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Super admin can do all on request_delivery_links" ON public.request_delivery_links;
CREATE POLICY "Super admin can do all on request_delivery_links"
ON public.request_delivery_links FOR ALL
USING (
  EXISTS (
    SELECT 1 FROM public.users
    JOIN public.roles ON users.role_id = roles.id
    WHERE users.id = auth.uid() AND roles.name = 'Super Admin'
  )
);

DROP POLICY IF EXISTS "Institution users can view their request_delivery_links" ON public.request_delivery_links;
CREATE POLICY "Institution users can view their request_delivery_links"
ON public.request_delivery_links FOR SELECT
USING (
  EXISTS (
    SELECT 1 FROM public.users
    WHERE users.id = auth.uid() AND users.institution_id = request_delivery_links.institution_id
  )
);

DROP POLICY IF EXISTS "Institution managers can insert and update request_delivery_links" ON public.request_delivery_links;
CREATE POLICY "Institution managers can insert and update request_delivery_links"
ON public.request_delivery_links FOR ALL
USING (
  EXISTS (
    SELECT 1 FROM public.users
    JOIN public.roles ON users.role_id = roles.id
    WHERE users.id = auth.uid()
      AND users.institution_id = request_delivery_links.institution_id
      AND (
        roles.permissions @> '["*"]'::jsonb
        OR roles.permissions @> '["requests.edit"]'::jsonb
        OR roles.permissions @> '["documental.deliver"]'::jsonb
      )
  )
);

-- Permisos estándar de Supabase sobre la tabla nueva
GRANT ALL ON TABLE public.request_delivery_links TO postgres, anon, authenticated, service_role;
NOTIFY pgrst, 'reload schema';
