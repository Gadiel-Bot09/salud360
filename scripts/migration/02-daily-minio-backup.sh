#!/usr/bin/env bash
# ==============================================================================
# Salud360 — Backup Diario Cifrado (AES-256) de PostgreSQL -> Contabo MinIO S3
# Retención automática: 30 días en MinIO + copia local de los últimos 7 días.
#
# Instalación como cron diario (2:00 AM hora Colombia):
#   crontab -e
#   0 2 * * * /root/salud360-migration/02-daily-minio-backup.sh >> /var/log/salud360-backup.log 2>&1
# ==============================================================================
set -euo pipefail

# Cargar variables secretas desde archivo local protegido (chmod 600)
ENV_FILE="/root/salud360-migration/.backup.env"
if [[ ! -f "$ENV_FILE" ]]; then
  echo "❌ Falta el archivo $ENV_FILE. Créalo con MINIO_ENDPOINT, MINIO_ACCESS_KEY, MINIO_SECRET_KEY, MINIO_BACKUP_BUCKET y BACKUP_ENCRYPTION_KEY."
  exit 1
fi
source "$ENV_FILE"

TIMESTAMP=$(date +%Y-%m-%d_%H-%M)
LOCAL_DIR="/root/salud360-migration/daily-backups"
mkdir -p "$LOCAL_DIR"

DB_CONTAINER=$(docker ps --filter "name=supabase-db" --format "{{.Names}}" | head -n 1)
if [[ -z "$DB_CONTAINER" ]]; then
  echo "❌ [$TIMESTAMP] No se encontró contenedor supabase-db."
  exit 1
fi

OUT_FILE="$LOCAL_DIR/salud360_db_${TIMESTAMP}.dump.gz.enc"

echo "🔄 [$TIMESTAMP] Iniciando backup cifrado de $DB_CONTAINER..."

# Dump completo (public + auth) -> compresión gzip -> cifrado simétrico AES-256-CBC (PBKDF2)
docker exec "$DB_CONTAINER" pg_dump -U postgres -d postgres --format=custom --no-owner --no-privileges \
  | gzip -9 \
  | openssl enc -aes-256-cbc -pbkdf2 -iter 100000 -salt -pass "pass:${BACKUP_ENCRYPTION_KEY}" \
  > "$OUT_FILE"

FILE_SIZE=$(du -h "$OUT_FILE" | cut -f1)
echo "✅ [$TIMESTAMP] Archivo cifrado creado: $OUT_FILE ($FILE_SIZE)"

# Subir al bucket privado en Contabo MinIO S3 usando imagen oficial minio/mc
docker run --rm \
  -v "$LOCAL_DIR:/backups:ro" \
  -e "MC_HOST_minio=https://${MINIO_ACCESS_KEY}:${MINIO_SECRET_KEY}@${MINIO_ENDPOINT#https://}" \
  minio/mc cp "/backups/$(basename "$OUT_FILE")" "minio/${MINIO_BACKUP_BUCKET}/"

# Retención: borrar en MinIO respaldos mayores a 30 días y en local mayores a 7 días
docker run --rm \
  -e "MC_HOST_minio=https://${MINIO_ACCESS_KEY}:${MINIO_SECRET_KEY}@${MINIO_ENDPOINT#https://}" \
  minio/mc rm --recursive --force --older-than 30d "minio/${MINIO_BACKUP_BUCKET}/" || true

find "$LOCAL_DIR" -name "salud360_db_*.dump.gz.enc" -mtime +7 -delete

echo "🎉 [$TIMESTAMP] Backup subido a MinIO (${MINIO_BACKUP_BUCKET}) y retención aplicada."
