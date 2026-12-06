# Salud360 — Arquitectura Modular Enterprise (Clínica de Historia Clínica y Auditoría)

> **Rama de desarrollo aislada:** `feat/modular-clinica-hc` *(sin afectar `main` ni a ODIECO)*  
> **Modelo arquitectónico:** **1 solo repositorio modular (Feature Flags por institución) + Infraestructura física dedicada por clínica Enterprise** (instancia propia de Supabase Self-Hosted en Coolify + bucket exclusivo en MinIO + proyecto propio en Vercel).

---

## 1. Principio Rector: Cero Impacto en ODIECO

Todas las capacidades nuevas se controlan mediante `institutions.settings_json.modules` y `institutions.settings_json.module_settings`:

- **Instituciones existentes (como ODIECO):** Si no tienen `settings_json.modules`, resuelven automáticamente al perfil `standard_ips` (`appointments: true`, `whatsapp: true`, `circular1552: true`, `clinical_history_audit: false`, `conditional_forms: false`, `hybrid_delivery: false`). **No requieren migración de datos ni cambios operativos.**
- **Clínica de Historia Clínica (perfil `clinical_history_enterprise`):**
  - **Desactivado:** `appointments: false`, `circular1552: false`, `whatsapp: false` *(opcional)*.
  - **Activado:** `legal_templates: true`, `conditional_forms: true`, `clinical_history_audit: true`, `hybrid_delivery: true`, `presencial_channel: true`.
  - **Parámetros por defecto:** Alerta SLA `5` días · Entrega híbrida umbral `8 MB` (<8 MB adjunto en Brevo / ≥8 MB enlace seguro temporal MinIO) · Vigencia de enlace `15` días.

---

## 2. Hoja de Ruta de Implementación por Fases

### Fase 1 — Motor Modular de Feature Flags *(Completada ✅)*
- Motor tipado y retrocompatible en `src/lib/modules.ts` y helper de servidor `src/lib/modules-server.ts`.
- Gestor visual en **`/admin/institutions`** (solo Super Admin): perfiles rápidos de 1 clic, switches por categoría y parámetros de SLA/entrega híbrida con merge no destructivo en `settings_json`.
- Control real en toda la plataforma:
  - **Sidebar (`AdminLayout`):** oculta Citas, WhatsApp y Plantillas cuando están apagados; evita consultas innecesarias y apaga el watchdog de WhatsApp si `whatsapp: false`.
  - **Rutas directas:** `/admin/appointments`, `/admin/whatsapp-logs`, `/admin/whatsapp-manager` y `/admin/templates` muestran estado bloqueado limpio si el módulo está desactivado.
  - **Detalle de solicitud (`/admin/requests/[id]`):** oculta "Asignar Cita Médica", tarjeta de citas asociadas y evita envíos de WhatsApp cuando están desactivados.
  - **Reportes (`/admin/reports`):** oculta Circular 1552 si `circular1552` o `appointments` están apagados.
  - **Configuración (`/admin/settings`):** oculta la conexión de WhatsApp si `whatsapp: false`.

---

### Fase 2 — Plantillas Legales en MinIO + PDF Oficial + Formularios Condicionales *(Completada ✅)*
1. **Almacenamiento unificado en MinIO S3:** `uploadLegalTemplateDocx` y `deleteLegalTemplate` en `src/app/admin/templates/[id]/actions.ts` suben/eliminan `.docx` directamente en MinIO (`legal-templates/<institutionId>/...`), eliminando el desajuste con Supabase Storage y añadiendo soporte multi-institución para Super Admin.
2. **Motor de PDF Oficial Inalterable con Firma Digital (`src/lib/legal-pdf.ts`):**
   - Las plantillas creadas en el Editor Web se renderizan automáticamente a **PDF oficial (`.pdf`)** con membrete corporativo, radicado, trazabilidad digital, interpolación tolerante a tildes/mayúsculas y **firma PNG real incrustada** (se corrigió el bug en `submit/route.ts` que descartaba la firma Base64 antes de generar el documento).
   - Incluye **4 formatos legales colombianos preconfigurados de 1 clic** (`src/lib/legal-template-presets.ts`): *Titular*, *Tercero Autorizado*, *Paciente Fallecido (Sentencia T-158A/08)* y *Menor de Edad / Representante Legal*.
3. **Motor de Formularios Condicionales (`conditional_forms`):**
   - `CLINICAL_HISTORY_TEMPLATE` en `src/lib/form-template.ts` + botón de 1 clic en `FormBuilder` cuando `conditional_forms` está activo.
   - Etiquetado automático (`filelabel__`) y soporte de firma en sub-campos condicionales dentro de `request-form.tsx`.

---

### Fase 3 — Flujo Auditoría Médica/Legal + Gestión Documental + Entrega Híbrida *(Completada ✅)*
1. **Migración SQL aditiva (`supabase/migrations/20261206_clinical_audit_and_hybrid_delivery.sql`):**
   - Columnas aditivas en `public.requests` (`audit_status`, `assigned_auditor_id`, `audit_decision_notes`, `audit_authorized_scope`, `audit_assigned_at`, `audit_decided_at`, `direct_delivery_without_audit`, `direct_delivery_reason`, `delivered_at`) + índices para alto volumen.
   - Nueva tabla `public.request_delivery_links` con RLS y seguimiento de descargas (`token`, `files_json`, `total_size_bytes`, `expires_at`, `download_count`, `last_downloaded_at`, `revoked`).
   - Nuevos permisos granulares en `src/components/admin/role-form.tsx`: `audit.assign`, `audit.decide`, `documental.deliver`.
2. **Flujo operativo dual (`src/lib/clinical-audit.ts`, `audit-actions.ts`, `clinical-audit-panel.tsx`, `/admin/audit`):**
   - **Bandeja dedicada `/admin/audit`** (visible en el sidebar solo si `clinical_history_audit = true`): KPIs en vivo (*Por Asignar*, *En Auditoría*, *Listas para Envío*, *Negadas*, *Críticas +SLA*), filtro *"Solo mis asignadas"* y asignación rápida a Auditor.
   - **Panel en `/admin/requests/[id]`:** asignación/reasignación a Auditor, dictamen **Aprobación Total**, **Aprobación Parcial** (con alcance/folios obligatorios) o **Negada** (con causal normativa y notificación opcional), historial de enlaces emitidos y revocación manual.
   - **Gestión Documental dual:** entrega tras aprobación del Auditor **o envío directo sin auditoría previa** con motivo obligatorio registrado en BD e historial.
3. **Entrega Híbrida Inteligente (`hybrid_delivery`):**
   - Endpoint autenticado `/api/admin/requests/presign` (subida directa a MinIO hasta **100 MB/archivo**, evitando el límite de 4.5 MB de Vercel).
   - **< 8 MB** *(configurable)*: adjunto directo en el correo Brevo.
   - **≥ 8 MB**: genera enlace cifrado en `request_delivery_links`, envía botón de descarga segura en Brevo y atiende en **`/descarga/[token]`** + `/api/delivery/[token]/file` (contabilizando cada descarga y validando vigencia/revocación).

---

### Fase 4 — Control de Tiempos (SLA +5 días), Indicadores y Despliegue Dedicado *(Completada ✅)*
1. **Tablero de Productividad y Alertas HC (`src/lib/clinical-audit-metrics.ts`, `audit-metrics-actions.ts`, `clinical-audit-report.tsx`):**
   - Integrado de forma condicional en **`/admin/reports`** (solo visible cuando `clinical_history_audit = true`).
   - Indicadores por **Auditor** (asignadas, en curso, Aprobación Total / Parcial / Negada, % aprobación y horas promedio de dictamen), desglose por **Tipo de Solicitante** (*Titular / Tercero / Fallecido / Menor*), **Gestión Documental** (entregas directas y enlaces seguros MinIO con descargas verificadas) y **Semáforo SLA (+5 días)**.
   - Exportación directa a **Excel multi-hoja (`.xlsx`)** y **PDF oficial**.
2. **Despliegue Dedicado Enterprise listo para ejecutar en 15 minutos:**
   - Script automatizado de inicialización de BD limpia: `scripts/migration/04-bootstrap-clinical-enterprise-db.sh`.
   - Guía paso a paso (DNS → 2do Supabase en Coolify + GZIP → Bootstrap DB → MinIO exclusivo + cron backup → 2do proyecto Vercel → Configuración sin código): `docs/GUIA_DESPLIEGUE_CLINICA_ENTERPRISE.md`.
