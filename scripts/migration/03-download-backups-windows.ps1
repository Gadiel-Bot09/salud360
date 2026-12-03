# ==============================================================================
# Salud360 — Descarga Local de Backups desde MinIO S3 a tu PC / Disco Externo
# Cumplimiento Regla 3-2-1 (Copia Local Offline)
#
# Requisito único (una sola vez):
#   winget install MinIO.Client
#   mc alias set minio-salud360 https://TU-ENDPOINT-MINIO TU_ACCESS_KEY TU_SECRET_KEY
#
# Luego ejecuta este script con clic derecho -> "Ejecutar con PowerShell"
# ==============================================================================

$BucketName = "salud360-db-backups"
$LocalFolder = "$env:USERPROFILE\Documents\Backups_Salud360\DB"

New-Item -ItemType Directory -Force -Path $LocalFolder | Out-Null

Write-Host "🔄 Sincronizando backups cifrados de Salud360 desde MinIO..." -ForegroundColor Cyan
mc mirror --overwrite "minio-salud360/$BucketName" $LocalFolder

if ($LASTEXITCODE -eq 0) {
    Write-Host "✅ ¡Backups descargados correctamente en: $LocalFolder" -ForegroundColor Green
    Get-ChildItem $LocalFolder | Sort-Object LastWriteTime -Descending | Select-Object -First 5 Name, Length, LastWriteTime | Format-Table
} else {
    Write-Host "❌ Error al sincronizar. Verifica tu conexión o el alias 'minio-salud360'." -ForegroundColor Red
}
