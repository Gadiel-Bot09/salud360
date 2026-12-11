-- ==============================================================================
-- Salud360 — Radicado Personalizado por Institución con Consecutivo Anual Atómico
--
-- Ejemplos generados:
--   - ODIECO (2026): ODI-26-0001, ODI-26-0002 ... -> en 2027: ODI-27-0001
--   - Traumas y Fracturas (2026): TYF-26-0001, TYF-26-0002 ... -> en 2027: TYF-27-0001
--
-- SEGURIDAD Y RETROCOMPATIBILIDAD:
-- - 100% aditivo: NO modifica ni renombra ninguna solicitud existente (RAD-...).
-- - Concurrencia segura en PostgreSQL mediante bloqueo por fila (ON CONFLICT DO UPDATE).
-- - Cambio de año 100% automático: cada año calendario usa su propio registro
--   (institution_id, counter_year) iniciando limpiamente en 0001.
-- ==============================================================================

CREATE TABLE IF NOT EXISTS public.institution_radicado_counters (
  institution_id UUID NOT NULL REFERENCES public.institutions(id) ON DELETE CASCADE,
  counter_year INTEGER NOT NULL DEFAULT 0,
  last_number BIGINT NOT NULL DEFAULT 0,
  updated_at TIMESTAMP WITH TIME ZONE DEFAULT timezone('utc'::text, now()) NOT NULL,
  PRIMARY KEY (institution_id, counter_year)
);

ALTER TABLE public.institution_radicado_counters ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Service role and super admins manage radicado counters" ON public.institution_radicado_counters;
CREATE POLICY "Service role and super admins manage radicado counters"
ON public.institution_radicado_counters FOR ALL
USING (
  EXISTS (
    SELECT 1 FROM public.users
    JOIN public.roles ON users.role_id = roles.id
    WHERE users.id = auth.uid() AND roles.name = 'Super Admin'
  )
);

CREATE OR REPLACE FUNCTION public.next_radicado_number(
  p_institution_id UUID,
  p_year INTEGER DEFAULT 0
)
RETURNS BIGINT
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_next BIGINT;
BEGIN
  INSERT INTO public.institution_radicado_counters (institution_id, counter_year, last_number, updated_at)
  VALUES (p_institution_id, COALESCE(p_year, 0), 1, timezone('utc'::text, now()))
  ON CONFLICT (institution_id, counter_year)
  DO UPDATE SET
    last_number = public.institution_radicado_counters.last_number + 1,
    updated_at = timezone('utc'::text, now())
  RETURNING last_number INTO v_next;

  RETURN v_next;
END;
$$;

GRANT ALL ON TABLE public.institution_radicado_counters TO postgres, service_role;
GRANT SELECT ON TABLE public.institution_radicado_counters TO authenticated;
GRANT EXECUTE ON FUNCTION public.next_radicado_number(UUID, INTEGER) TO postgres, anon, authenticated, service_role;

NOTIFY pgrst, 'reload schema';
