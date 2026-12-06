#!/usr/bin/env bash
# ==============================================================================
# Salud360 — Bootstrap Automatizado de BD Dedicada para Clínica Enterprise (HC)
#
# Prepara una instancia NUEVA y VACÍA de Supabase Self-Hosted (en Coolify)
# para una clínica grande de Historia Clínica sin mezclar ni 1 fila de ODIECO:
#   1. Clona ÚNICAMENTE el esquema `public` (tablas, índices, funciones y RLS)
#      desde una instancia base de Salud360 (0 datos de otros clientes).
#   2. Aplica la migración aditiva de Fase 3 (Auditoría HC + Enlaces Seguros).
#   3. Aplica permisos estándar, límite PostgREST de 50,000 filas y tuning RAM/NVMe.
#
# USO (en SSH del VPS):
#   chmod +x 04-bootstrap-clinical-enterprise-db.sh
#   ./04-bootstrap-clinical-enterprise-db.sh <CONTENEDOR_ORIGEN_SCHEMA> <CONTENEDOR_DESTINO_CLINICA> <RUTA_MIGRACION_FASE3_SQL>
# ==============================================================================
set -euo pipefail

SOURCE_CONTAINER="${1:-}"
TARGET_CONTAINER="${2:-}"
PHASE3_SQL="${3:-/root/salud360-migration/20261206_clinical_audit_and_hybrid_delivery.sql}"

if [[ -z "$SOURCE_CONTAINER" || -z "$TARGET_CONTAINER" ]]; then
  echo "Uso: $0 <supabase-db-origen> <supabase-db-nueva-clinica> [ruta_sql_fase3]"
  echo ""
  echo "Contenedores supabase-db detectados actualmente:"
  docker ps --filter "name=supabase-db" --format "  - {{.Names}}"
  exit 1
fi

if [[ "$SOURCE_CONTAINER" == "$TARGET_CONTAINER" ]]; then
  echo "❌ ERROR: El contenedor origen y destino NO pueden ser el mismo."
  exit 1
fi

if [[ ! -f "$PHASE3_SQL" ]]; then
  echo "❌ ERROR: No se encontró la migración SQL de Fase 3 en: $PHASE3_SQL"
  exit 1
fi

WORK_DIR="/root/salud360-migration/enterprise-bootstrap_$(date +%Y%m%d_%H%M%S)"
mkdir -p "$WORK_DIR"

echo "=================================================================="
echo "  Salud360 Enterprise — Bootstrap BD Dedicada (0 datos de terceros)"
echo "  Origen esquema: $SOURCE_CONTAINER"
echo "  Destino clínica: $TARGET_CONTAINER"
echo "=================================================================="

echo "📦 [1/5] Exportando SOLO esquema public (0 filas) desde $SOURCE_CONTAINER..."
docker exec "$SOURCE_CONTAINER" pg_dump -U supabase_admin -d postgres \
  --schema=public --schema-only --no-owner --no-privileges \
  > "$WORK_DIR/01_base_public_schema.sql"

echo "🚀 [2/5] Aplicando esquema base en $TARGET_CONTAINER..."
docker exec -i "$TARGET_CONTAINER" psql -U postgres -d postgres -v ON_ERROR_STOP=1 <<'SQL'
DROP SCHEMA IF EXISTS public CASCADE;
SQL
docker exec -i "$TARGET_CONTAINER" psql -U postgres -d postgres -v ON_ERROR_STOP=1 < "$WORK_DIR/01_base_public_schema.sql" > /dev/null

echo "🩺 [3/5] Aplicando migración de Fase 3 (Auditoría HC + Enlaces Seguros)..."
docker exec -i "$TARGET_CONTAINER" psql -U supabase_admin -d postgres -v ON_ERROR_STOP=1 < "$PHASE3_SQL" > /dev/null

echo "🔐 [4/5] Configurando permisos Supabase, límite 50,000 filas y roles base..."
docker exec -i "$TARGET_CONTAINER" psql -U supabase_admin -d postgres -v ON_ERROR_STOP=1 <<'SQL'
GRANT USAGE ON SCHEMA public TO postgres, anon, authenticated, service_role;
GRANT ALL ON SCHEMA public TO postgres, service_role;
ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT ALL ON TABLES TO postgres, anon, authenticated, service_role;
ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT ALL ON FUNCTIONS TO postgres, anon, authenticated, service_role;
ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT ALL ON SEQUENCES TO postgres, anon, authenticated, service_role;
GRANT ALL ON ALL TABLES IN SCHEMA public TO postgres, anon, authenticated, service_role;
GRANT ALL ON ALL SEQUENCES IN SCHEMA public TO postgres, anon, authenticated, service_role;
GRANT ALL ON ALL FUNCTIONS IN SCHEMA public TO postgres, anon, authenticated, service_role;

-- Roles iniciales estándar + roles especializados de Clínica HC
INSERT INTO public.roles (name, permissions, is_system)
SELECT 'Super Admin', '["*"]'::jsonb, true
WHERE NOT EXISTS (SELECT 1 FROM public.roles WHERE name = 'Super Admin');

INSERT INTO public.roles (name, permissions, is_system)
SELECT 'Admin Institución', '["requests.view","requests.edit","audit.assign","audit.decide","documental.deliver","reports.view","forms.manage","templates.manage","users.manage","roles.manage","settings.manage"]'::jsonb, true
WHERE NOT EXISTS (SELECT 1 FROM public.roles WHERE name = 'Admin Institución');

INSERT INTO public.roles (name, permissions, is_system)
SELECT 'Auditor', '["requests.view","audit.decide","reports.view"]'::jsonb, true
WHERE NOT EXISTS (SELECT 1 FROM public.roles WHERE name = 'Auditor');

INSERT INTO public.roles (name, permissions, is_system)
SELECT 'Gestión Documental', '["requests.view","requests.edit","audit.assign","documental.deliver","reports.view"]'::jsonb, true
WHERE NOT EXISTS (SELECT 1 FROM public.roles WHERE name = 'Gestión Documental');

ALTER ROLE authenticator SET pgrst.db_max_rows = '50000';
NOTIFY pgrst, 'reload config';
NOTIFY pgrst, 'reload schema';
SQL

echo "⚡ [5/5] Optimizando RAM/NVMe en PostgreSQL y ejecutando VACUUM ANALYZE..."
docker exec "$TARGET_CONTAINER" psql -U supabase_admin -d postgres \
  -c "ALTER SYSTEM SET shared_buffers = '2GB';" \
  -c "ALTER SYSTEM SET effective_cache_size = '8GB';" \
  -c "ALTER SYSTEM SET work_mem = '32MB';" \
  -c "ALTER SYSTEM SET maintenance_work_mem = '512MB';" \
  -c "ALTER SYSTEM SET random_page_cost = '1.1';" > /dev/null

docker restart "$TARGET_CONTAINER" > /dev/null
sleep 5
docker exec "$TARGET_CONTAINER" psql -U supabase_admin -d postgres -c "VACUUM ANALYZE;" > /dev/null

echo ""
echo "🎉 ¡Base de datos dedicada lista para la nueva clínica Enterprise!"
echo "   Siguiente paso: crea el primer usuario Super Admin en Supabase Studio"
echo "   y enlázalo en public.users con el rol 'Super Admin'."
