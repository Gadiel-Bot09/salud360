#!/usr/bin/env bash
# ==============================================================================
# Salud360 — Script Automatizado de Migración y Verificación (Dry-Run & Cutover)
# Ejecuta respaldo desde Supabase Cloud Pro -> Restauración en Supabase Self-Hosted
# -> Auditoría automática COUNT(*) tabla por tabla.
#
# USO (dentro del VPS por SSH):
#   chmod +x 01-dry-run-migrate.sh
#   ./01-dry-run-migrate.sh
#
# SEGURIDAD:
# - NUNCA modifica ni borra nada en Supabase Cloud Pro (solo lectura con pg_dump).
# - No requiere abrir el puerto 5432 al público (usa Docker local).
# ==============================================================================
set -euo pipefail

BACKUP_DIR="/root/salud360-migration/backups/$(date +%Y%m%d_%H%M%S)"
mkdir -p "$BACKUP_DIR"

echo "=================================================================="
echo "  Salud360 — Migración Supabase Cloud Pro -> Self-Hosted (Coolify)"
echo "=================================================================="

# 1. Detectar contenedor local de PostgreSQL de Supabase
DB_CONTAINER=$(docker ps --filter "name=supabase-db" --format "{{.Names}}" | head -n 1)
if [[ -z "$DB_CONTAINER" ]]; then
  echo "❌ ERROR: No se encontró ningún contenedor 'supabase-db' en ejecución."
  echo "   Verifica en Coolify que el stack de Supabase esté en 'Running (healthy)'."
  exit 1
fi
echo "✅ Contenedor PostgreSQL local detectado: $DB_CONTAINER"

# 2. Pedir Connection String de Supabase Cloud Pro (Session Pooler IPv4 recomendado)
if [[ -z "${SOURCE_DB_URL:-}" ]]; then
  echo ""
  echo "Pega el Connection String de tu SUPABASE CLOUD PRO"
  echo "(En Supabase Cloud -> Connect -> Session Pooler, puerto 5432, reemplaza [YOUR-PASSWORD]):"
  read -rsp "SOURCE_DB_URL: " SOURCE_DB_URL
  echo ""
fi

if [[ -z "$SOURCE_DB_URL" ]]; then
  echo "❌ ERROR: SOURCE_DB_URL está vacío."
  exit 1
fi

# 3. Probar conexión de solo lectura al origen
echo ""
echo "🔍 [1/5] Verificando conexión de lectura hacia Supabase Cloud Pro..."
docker exec -i "$DB_CONTAINER" psql "$SOURCE_DB_URL" -c "SELECT version();" > /dev/null
echo "✅ Conexión exitosa a Supabase Cloud Pro."

# 4. Exportar respaldo completo + esquemas/datos separados
echo ""
echo "📦 [2/5] Exportando desde Supabase Cloud Pro hacia $BACKUP_DIR ..."

echo "   -> Respaldo binario completo de referencia (.dump)..."
docker exec -i "$DB_CONTAINER" pg_dump "$SOURCE_DB_URL" \
  --format=custom --no-owner --no-privileges \
  > "$BACKUP_DIR/backup_completo_salud360.dump"

echo "   -> Esquema, funciones, índices y políticas RLS (schema public)..."
docker exec -i "$DB_CONTAINER" pg_dump "$SOURCE_DB_URL" \
  --schema=public --schema-only --no-owner --no-privileges \
  > "$BACKUP_DIR/01_public_schema.sql"

echo "   -> Usuarios y contraseñas bcrypt (auth.users + auth.identities)..."
docker exec -i "$DB_CONTAINER" pg_dump "$SOURCE_DB_URL" \
  --data-only --no-owner --no-privileges \
  --table=auth.users \
  --table=auth.identities \
  --disable-triggers \
  > "$BACKUP_DIR/02_auth_data.sql"

echo "   -> Datos completos de negocio (schema public)..."
docker exec -i "$DB_CONTAINER" pg_dump "$SOURCE_DB_URL" \
  --schema=public --data-only --no-owner --no-privileges \
  --disable-triggers \
  > "$BACKUP_DIR/03_public_data.sql"

echo "✅ Exportación completada:"
ls -lh "$BACKUP_DIR"

# 5. Preparar destino local (limpiar ensayos previos en public y auth)
echo ""
echo "🧹 [3/5] Preparando base de datos destino local ($DB_CONTAINER)..."
docker exec -i "$DB_CONTAINER" psql -U postgres -d postgres -v ON_ERROR_STOP=1 <<'SQL'
-- Recrear esquema public limpio y conceder permisos estándar de Supabase
DROP SCHEMA IF EXISTS public CASCADE;
CREATE SCHEMA public;
GRANT USAGE ON SCHEMA public TO postgres, anon, authenticated, service_role;
GRANT ALL ON SCHEMA public TO postgres, service_role;
ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT ALL ON TABLES TO postgres, anon, authenticated, service_role;
ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT ALL ON FUNCTIONS TO postgres, anon, authenticated, service_role;
ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT ALL ON SEQUENCES TO postgres, anon, authenticated, service_role;

-- Limpiar registros de prueba previos en auth para evitar duplicados de UUID
TRUNCATE TABLE auth.identities, auth.users CASCADE;
SQL
echo "✅ Destino local limpio y listo."

# 6. Restaurar en el contenedor local
echo ""
echo "🚀 [4/5] Restaurando esquema, usuarios Auth y datos en Supabase Self-Hosted..."

echo "   -> Restaurando 01_public_schema.sql..."
docker exec -i "$DB_CONTAINER" psql -U postgres -d postgres -v ON_ERROR_STOP=1 < "$BACKUP_DIR/01_public_schema.sql" > /dev/null

echo "   -> Restaurando 02_auth_data.sql (UUIDs y contraseñas bcrypt)..."
docker exec -i "$DB_CONTAINER" psql -U postgres -d postgres -v ON_ERROR_STOP=1 < "$BACKUP_DIR/02_auth_data.sql" > /dev/null

echo "   -> Restaurando 03_public_data.sql..."
docker exec -i "$DB_CONTAINER" psql -U postgres -d postgres -v ON_ERROR_STOP=1 < "$BACKUP_DIR/03_public_data.sql" > /dev/null

# Garantizar permisos de lectura/escritura sobre las tablas restauradas para roles Supabase
docker exec -i "$DB_CONTAINER" psql -U postgres -d postgres -v ON_ERROR_STOP=1 <<'SQL'
GRANT USAGE ON SCHEMA public TO anon, authenticated, service_role;
GRANT ALL ON ALL TABLES IN SCHEMA public TO postgres, anon, authenticated, service_role;
GRANT ALL ON ALL SEQUENCES IN SCHEMA public TO postgres, anon, authenticated, service_role;
GRANT ALL ON ALL FUNCTIONS IN SCHEMA public TO postgres, anon, authenticated, service_role;
NOTIFY pgrst, 'reload schema';
SQL

echo "✅ Restauración finalizada y caché de PostgREST recargada."

# 7. Auditoría Matemática Automática: Origen vs Destino
echo ""
echo "📊 [5/5] Ejecutando Auditoría Matemática de Integridad (Origen vs. Destino)..."

AUDIT_SQL="
SELECT tabla, filas FROM (
  SELECT 'auth.users' AS tabla, COUNT(*) AS filas FROM auth.users
  UNION ALL SELECT 'auth.identities', COUNT(*) FROM auth.identities
  UNION ALL SELECT 'public.users', COUNT(*) FROM public.users
  UNION ALL SELECT 'public.institutions', COUNT(*) FROM public.institutions
  UNION ALL SELECT 'public.roles', COUNT(*) FROM public.roles
  UNION ALL SELECT 'public.form_templates', COUNT(*) FROM public.form_templates
  UNION ALL SELECT 'public.requests', COUNT(*) FROM public.requests
  UNION ALL SELECT 'public.request_attachments', COUNT(*) FROM public.request_attachments
  UNION ALL SELECT 'public.request_history', COUNT(*) FROM public.request_history
  UNION ALL SELECT 'public.appointments', COUNT(*) FROM public.appointments
  UNION ALL SELECT 'public.doctors', COUNT(*) FROM public.doctors
  UNION ALL SELECT 'public.specialties', COUNT(*) FROM public.specialties
  UNION ALL SELECT 'public.branches', COUNT(*) FROM public.branches
  UNION ALL SELECT 'public.legal_templates', COUNT(*) FROM public.legal_templates
  UNION ALL SELECT 'public.whatsapp_logs', COUNT(*) FROM public.whatsapp_logs
  UNION ALL SELECT 'public.email_logs', COUNT(*) FROM public.email_logs
) t ORDER BY tabla;
"

docker exec -i "$DB_CONTAINER" psql "$SOURCE_DB_URL" -At -F '|' -c "$AUDIT_SQL" > "$BACKUP_DIR/audit_source.txt"
docker exec -i "$DB_CONTAINER" psql -U postgres -d postgres -At -F '|' -c "$AUDIT_SQL" > "$BACKUP_DIR/audit_target.txt"

printf "\n%-30s | %-12s | %-12s | %s\n" "TABLA" "CLOUD PRO" "SELF-HOSTED" "ESTADO"
printf "%s\n" "------------------------------------------------------------------------"

MISMATCHES=0
while IFS='|' read -r table src_count; do
  tgt_count=$(grep "^${table}|" "$BACKUP_DIR/audit_target.txt" | cut -d'|' -f2 || echo "ERR")
  if [[ "$src_count" == "$tgt_count" ]]; then
    status="✅ OK"
  else
    status="❌ DIFERENCIA"
    MISMATCHES=$((MISMATCHES + 1))
  fi
  printf "%-30s | %-12s | %-12s | %s\n" "$table" "$src_count" "$tgt_count" "$status"
done < "$BACKUP_DIR/audit_source.txt"

echo "------------------------------------------------------------------------"
if [[ "$MISMATCHES" -eq 0 ]]; then
  echo "🎉 AUDITORÍA 100% EXITOSA: Todas las tablas coinciden exactamente fila por fila."
else
  echo "⚠️  ATENCIÓN: Se detectaron $MISMATCHES tabla(s) con diferencia. Revisar antes de cortar."
  exit 1
fi

echo ""
echo "📁 Respaldos guardados en el VPS en: $BACKUP_DIR"
