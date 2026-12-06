# Salud360 Enterprise — Guía de Despliegue Dedicado para Clínica de Historia Clínica

> **Arquitectura (Opción B):** 1 solo repositorio modular (`Salud360`) + **Infraestructura física 100% dedicada** para la clínica de alto volumen (Supabase Self-Hosted propio en tu `Cloud VPS 8`, bucket MinIO exclusivo y proyecto propio en Vercel).  
> **Impacto sobre ODIECO:** **0%** (procesos, BD, disco de archivos y despliegues totalmente aislados).

---

## Paso 1 — DNS en Hostinger (2 minutos)
Crea 2 registros en el DNS de `sinuhub.com` (o en el dominio propio de la clínica):
- `A` → `db-<slug-clinica>` → `144.126.159.139` *(tu Contabo Cloud VPS 8 — tiene 24 GB RAM, solo usas 16% hoy)*
- `CNAME` → `hc-<slug-clinica>` *(o dominio del cliente)* → `cname.vercel-dns.com`

---

## Paso 2 — Levantar 2da Instancia de Supabase Self-Hosted en Coolify (5 minutos)
1. Entra a `https://coolify.sinuhub.com` → crea un nuevo proyecto (ej. **`Salud360 - Clínica HC`**).
2. Clic en **+ New Resource → Supabase**.
3. Configura:
   - Dominio de **Kong**: `https://db-<slug-clinica>.sinuhub.com`
   - `GOTRUE_SITE_URL`: `https://<dominio-portal-clinica>`
   - `ADDITIONAL_REDIRECT_URLS`: `https://<dominio-portal-clinica>/**`
   - `DISABLE_SIGNUP`: `true`
4. En **Edit Compose File → `supabase-kong:` → `environment:`**, añade las 5 líneas de compresión GZIP real:
   ```yaml
      - 'KONG_NGINX_HTTP_GZIP=on'
      - 'KONG_NGINX_HTTP_GZIP_COMP_LEVEL=5'
      - 'KONG_NGINX_HTTP_GZIP_MIN_LENGTH=1024'
      - 'KONG_NGINX_HTTP_GZIP_PROXIED=any'
      - 'KONG_NGINX_HTTP_GZIP_TYPES=application/json text/plain text/css application/javascript text/xml application/xml'
   ```
5. Guarda y despliega (**Deploy**) hasta que todos los contenedores estén en verde.

---

## Paso 3 — Inicializar Base de Datos Limpia + Módulo Auditoría HC (2 minutos)
Copia `supabase/migrations/20261206_clinical_audit_and_hybrid_delivery.sql` y `scripts/migration/04-bootstrap-clinical-enterprise-db.sh` al VPS y ejecuta:

```bash
docker ps --filter "name=supabase-db" --format "{{.Names}}"
# Identifica: <DB_ODIECO> (solo lectura de esquema) y <DB_CLINICA_NUEVA> (destino limpio)

/root/salud360-migration/04-bootstrap-clinical-enterprise-db.sh <DB_ODIECO> <DB_CLINICA_NUEVA>
```

El script clona **únicamente la estructura vacía** (0 datos de ODIECO), crea la migración de Fase 3 (`audit_status`, `request_delivery_links`), inserta los 4 roles base (`Super Admin`, `Admin Institución`, `Auditor`, `Gestión Documental`), sube el límite PostgREST a **50,000 filas** y optimiza PostgreSQL para NVMe.

---

## Paso 4 — Buckets Exclusivos en MinIO + Backup Diario Independiente (3 minutos)
1. En tu consola de **MinIO** crea 2 buckets privados exclusivos para esta clínica:
   - `<slug-clinica>-hc-files` *(para Historias Clínicas PDF de 10–80 MB y formatos firmados)*
   - `<slug-clinica>-db-backups` *(para backups diarios cifrados AES-256)*
2. *(Recomendado para PDFs pesados)* En MinIO → bucket `<slug-clinica>-hc-files` → **Lifecycle**, puedes definir una política opcional de retención/purga si la clínica pide borrar archivos tras 90 o 180 días.
3. Duplica `/root/salud360-migration/02-daily-minio-backup.sh` con un `.backup-<slug>.env` apuntando al contenedor `<DB_CLINICA_NUEVA>` y al bucket `<slug-clinica>-db-backups`, y programa su `cron` diario a las **2:30 AM COT**.

---

## Paso 5 — Proyecto Propio en Vercel (3 minutos)
1. En **Vercel → Add New Project**, selecciona el **mismo repositorio GitHub de Salud360**.
2. Configura las variables de entorno exclusivas de esta clínica:
   - `NEXT_PUBLIC_SUPABASE_URL` = `https://db-<slug-clinica>.sinuhub.com`
   - `NEXT_PUBLIC_SUPABASE_ANON_KEY` = *(Anon Key de la 2da instancia en Coolify)*
   - `SUPABASE_SERVICE_ROLE_KEY` = *(Service Role Key de la 2da instancia en Coolify)*
   - `NEXT_PUBLIC_APP_URL` = `https://<dominio-portal-clinica>`
   - `MINIO_ENDPOINT`, `MINIO_ACCESS_KEY`, `MINIO_SECRET_KEY`
   - `MINIO_BUCKET_NAME` = `<slug-clinica>-hc-files`
   - `BREVO_API_KEY`, `BREVO_FROM_EMAIL`
3. Asigna su dominio personalizado y despliega.

---

## Paso 6 — Configuración Funcional en 5 Minutos (Sin Código)
Al ingresar al panel de la nueva clínica como Super Admin:
1. **`/admin/institutions`:** Crea la clínica eligiendo el perfil **"Clínica Alta Complejidad — Historia Clínica"** *(apaga Citas/Circular 1552/WhatsApp; enciende Plantillas Legales, Formularios Condicionales, Auditoría HC y Entrega Híbrida 8 MB / 15 días)*.
2. **`/admin/forms`:** Haz clic en **"⚡ Cargar Plantilla Historia Clínica"** → revisa las 4 ramas (*Titular, Tercero, Fallecido, Menor*) y pulsa **Publicar Cambios**.
3. **`/admin/templates`:** Crea las 4 plantillas legales usando los **4 botones de 1 clic** (*Titular, Tercero, Fallecido, Menor*) — o sube los `.docx` oficiales de la clínica directo a MinIO.
4. **`/admin/users`:** Crea los usuarios de **Auditores** (rol `Auditor`) y del equipo de **Gestión Documental** (rol `Gestión Documental`).
5. ¡Listo para operar a gran volumen!
