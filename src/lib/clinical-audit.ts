/**
 * Salud360 — Dominio de Auditoría Médica/Legal HC y Entrega Híbrida Inteligente
 *
 * Módulo puro e isomórfico (seguro en Server Components, Server Actions y Client Components).
 */

export type AuditStatus =
  | 'not_required'
  | 'pending_assignment'
  | 'in_audit'
  | 'returned_to_audit'
  | 'approved_total'
  | 'approved_partial'
  | 'denied'

export type AuditDecision = 'approved_total' | 'approved_partial' | 'denied'

export type DeliveryChannel = 'platform' | 'external_email' | 'in_person'

export interface DeliveryChannelMeta {
  id: DeliveryChannel
  label: string
  shortLabel: string
  sendsAutomatedNotification: boolean
  historyTag: string
}

export const DELIVERY_CHANNEL_META: Record<DeliveryChannel, DeliveryChannelMeta> = {
  platform: {
    id: 'platform',
    label: 'Correo / Enlace Seguro desde Salud360',
    shortLabel: 'Plataforma',
    sendsAutomatedNotification: true,
    historyTag: 'Canal: Plataforma Salud360',
  },
  external_email: {
    id: 'external_email',
    label: 'Correo Corporativo Externo (Outlook / Gmail clínica)',
    shortLabel: 'Correo Externo',
    sendsAutomatedNotification: false,
    historyTag: 'Canal: Correo Corporativo Externo (sin envío automático)',
  },
  in_person: {
    id: 'in_person',
    label: 'Entrega Presencial / Ventanilla (física)',
    shortLabel: 'Presencial',
    sendsAutomatedNotification: false,
    historyTag: 'Canal: Entrega Presencial / Ventanilla (sin envío automático)',
  },
}

export function normalizeDeliveryChannel(raw?: string | null): DeliveryChannel {
  if (raw === 'external_email' || raw === 'in_person' || raw === 'platform') {
    return raw
  }
  return 'platform'
}

export function detectLatestDeliveryChannel(
  historyEntries: Array<{ action?: string | null; created_at?: string | null }>
): DeliveryChannel | null {
  const sorted = [...(historyEntries || [])].sort(
    (a, b) => new Date(b.created_at || 0).getTime() - new Date(a.created_at || 0).getTime()
  )
  for (const entry of sorted) {
    const action = entry.action || ''
    if (action.includes('Correo Corporativo Externo')) return 'external_email'
    if (action.includes('Entrega Presencial / Ventanilla')) return 'in_person'
    if (
      action.includes('Estado actualizado a Respondida') ||
      action.includes('Estado actualizado a Cerrada') ||
      action.includes('Estado actualizado a Entrega Parcial')
    ) {
      return 'platform'
    }
  }
  return null
}

export interface DeliveryFileDescriptor {
  key: string
  fileName: string
  fileType: string
  fileSize: number
}

export interface DeliveryLinkRecord {
  id: string
  request_id: string
  institution_id: string
  token: string
  files_json: DeliveryFileDescriptor[]
  total_size_bytes: number
  expires_at: string
  download_count: number
  last_downloaded_at: string | null
  revoked: boolean
  created_by: string | null
  created_at: string
}

export interface AuditStatusMeta {
  id: AuditStatus
  label: string
  shortLabel: string
  badgeClass: string
  dotClass: string
  description: string
}

export const AUDIT_STATUS_META: Record<AuditStatus, AuditStatusMeta> = {
  not_required: {
    id: 'not_required',
    label: 'Sin Auditoría Asignada',
    shortLabel: 'Sin asignar',
    badgeClass: 'bg-slate-100 text-slate-700 border-slate-200',
    dotClass: 'bg-slate-400',
    description: 'Puede enviarse a Auditoría Médica/Legal o entregarse directamente por Gestión Documental según protocolo.',
  },
  pending_assignment: {
    id: 'pending_assignment',
    label: 'Pendiente de Auditor',
    shortLabel: 'Por asignar',
    badgeClass: 'bg-sky-100 text-sky-800 border-sky-200',
    dotClass: 'bg-sky-500',
    description: 'En cola para asignación a un Auditor Médico/Legal.',
  },
  in_audit: {
    id: 'in_audit',
    label: 'En Revisión de Auditoría',
    shortLabel: 'En auditoría',
    badgeClass: 'bg-purple-100 text-purple-800 border-purple-200',
    dotClass: 'bg-purple-500',
    description: 'Asignada a un Auditor para validar soportes y dictaminar aprobación total, parcial o negativa.',
  },
  returned_to_audit: {
    id: 'returned_to_audit',
    label: 'Devuelta a Auditoría',
    shortLabel: 'Devuelta',
    badgeClass: 'bg-orange-100 text-orange-900 border-orange-300',
    dotClass: 'bg-orange-500',
    description: 'Gestión Documental devolvió el expediente a Auditoría por anomalía, objeción de negativa o aprobación de documentos faltantes.',
  },
  approved_total: {
    id: 'approved_total',
    label: 'Aprobación Total',
    shortLabel: 'Aprobada Total',
    badgeClass: 'bg-emerald-100 text-emerald-800 border-emerald-200',
    dotClass: 'bg-emerald-500',
    description: 'Auditoría autorizó la entrega completa de la Historia Clínica. Lista para envío por Gestión Documental.',
  },
  approved_partial: {
    id: 'approved_partial',
    label: 'Aprobación Parcial',
    shortLabel: 'Aprobada Parcial',
    badgeClass: 'bg-amber-100 text-amber-800 border-amber-200',
    dotClass: 'bg-amber-500',
    description: 'Auditoría autorizó entrega parcial. Gestión Documental debe enviar únicamente los folios/períodos autorizados.',
  },
  denied: {
    id: 'denied',
    label: 'Negada por Auditoría',
    shortLabel: 'Negada',
    badgeClass: 'bg-rose-100 text-rose-800 border-rose-200',
    dotClass: 'bg-rose-500',
    description: 'Auditoría negó la entrega con causal normativa. Notificar al solicitante sin adjuntar historia clínica.',
  },
}

export function normalizeAuditStatus(raw?: string | null): AuditStatus {
  if (raw && raw in AUDIT_STATUS_META) {
    return raw as AuditStatus
  }
  return 'not_required'
}

export interface HybridDeliveryDecision {
  mode: 'none' | 'attachment' | 'secure_link'
  totalBytes: number
  totalMB: number
  thresholdMB: number
  fileCount: number
}

/**
 * Evalúa automáticamente si los archivos de respuesta deben adjuntarse en el correo Brevo
 * (< thresholdMB) o entregarse mediante enlace seguro temporal en MinIO (>= thresholdMB).
 */
export function evaluateHybridDelivery(
  files: Array<{ size?: number; fileSize?: number }>,
  thresholdMB = 8,
  hybridEnabled = true
): HybridDeliveryDecision {
  const safeThreshold = Math.max(1, Math.min(20, Math.round(thresholdMB || 8)))
  const totalBytes = (files || []).reduce(
    (sum, f) => sum + Math.max(0, Number(f.size ?? f.fileSize ?? 0)),
    0
  )
  const totalMB = Math.round((totalBytes / (1024 * 1024)) * 100) / 100

  if (!files || files.length === 0 || totalBytes === 0) {
    return {
      mode: 'none',
      totalBytes: 0,
      totalMB: 0,
      thresholdMB: safeThreshold,
      fileCount: 0,
    }
  }

  const thresholdBytes = safeThreshold * 1024 * 1024
  const mode = hybridEnabled && totalBytes >= thresholdBytes ? 'secure_link' : 'attachment'

  return {
    mode,
    totalBytes,
    totalMB,
    thresholdMB: safeThreshold,
    fileCount: files.length,
  }
}

export interface DeliveryValidationResult {
  allowed: boolean
  mode: 'audit_approved' | 'direct_without_audit' | 'denial_notification' | 'blocked'
  error?: string
}

/**
 * Determina si una solicitud específica debe entrar al flujo de Auditoría HC / Gestión Documental:
 * - En clínicas exclusivas de HC (`appointmentsModuleEnabled = false`, ej. Traumas y Fracturas):
 *   TODAS las solicitudes pasan por el flujo de Auditoría HC.
 * - En instituciones mixtas Suite Completa (`appointmentsModuleEnabled = true`, ej. ODIECO):
 *   Solo las solicitudes de Historia Clínica / Epicrisis / Exámenes (o cualquier solicitud ya asignada
 *   manualmente a Auditoría) activan el bloqueo de auditoría, dejando las Citas Médicas 100% ágiles
 *   y sin mezclar miles de citas históricas en la bandeja de Auditoría HC.
 */
export function isClinicalHistoryAuditTarget(params: {
  appointmentsModuleEnabled: boolean
  type?: string | null
  service?: string | null
  auditStatus?: string | null
  assignedAuditorId?: string | null
  directDeliveryWithoutAudit?: boolean | null
  status?: string | null
}): boolean {
  if (!params.appointmentsModuleEnabled) return true

  const normAudit = normalizeAuditStatus(params.auditStatus)
  if (
    normAudit !== 'not_required' ||
    Boolean(params.assignedAuditorId) ||
    Boolean(params.directDeliveryWithoutAudit) ||
    params.status === 'partial_delivery'
  ) {
    return true
  }

  const combined = `${params.type || ''} ${params.service || ''}`
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()

  return /(historia\s*clinica|epicrisis|resumen\s*(de\s*atencion|clinico)|copia\s*(de\s*)?(hc|historia)|\bhc\b|examenes|imagenes\s*diagnosticas)/i.test(
    combined
  )
}

/**
 * Determina si una solicitud sigue ABIERTA para seguimiento de Auditoría HC y reloj SLA.
 * Nota: 'partial_delivery' (Entrega Parcial) SIEMPRE se considera ABIERTA hasta que se entregue
 * la totalidad de la documentación ('responded' / 'closed').
 */
export function isRequestOpenForAudit(params: {
  status: string
  deliveredAt?: string | null
}): boolean {
  if (params.status === 'responded' || params.status === 'closed') return false
  if (params.deliveredAt) return false
  return true
}

/**
 * Determina si una solicitud sigue apareciendo PENDIENTE en la cola del Auditor:
 * - En revisión inicial ('in_audit')
 * - Devuelta por Gestión Documental ('returned_to_audit')
 * - Aprobada Parcial ('approved_partial') mientras el expediente siga abierto (ej. falta aprobar Epicrisis)
 */
export function isPendingForAuditor(params: {
  status: string
  auditStatus: AuditStatus
  deliveredAt?: string | null
}): boolean {
  if (!isRequestOpenForAudit({ status: params.status, deliveredAt: params.deliveredAt })) {
    return false
  }
  return (
    params.auditStatus === 'in_audit' ||
    params.auditStatus === 'returned_to_audit' ||
    params.auditStatus === 'approved_partial'
  )
}

/**
 * Valida la regla dual de Gestión Documental cuando `clinical_history_audit` está activo:
 * - Si el Auditor aprobó (total o parcial): entrega autorizada (total o parcial).
 * - Si el Auditor negó: permite responder/notificar negativa SIN adjuntar documentos clínicos.
 * - Si está devuelta a Auditoría o sin aprobación: bloquea hasta nuevo dictamen (salvo envío directo documentado).
 * - Si el estado es `partial_delivery`: exige especificar qué documento(s) quedan pendientes para seguimiento.
 */
export function validateDocumentalDelivery(params: {
  auditModuleEnabled: boolean
  auditStatus: AuditStatus
  newStatus: string
  hasAttachments: boolean
  directWithoutAudit: boolean
  directReason?: string | null
  pendingDocumentsNotes?: string | null
  deliveryChannel?: DeliveryChannel
  externalDeliveryNotes?: string | null
}): DeliveryValidationResult {
  const {
    auditModuleEnabled,
    auditStatus,
    newStatus,
    hasAttachments,
    directWithoutAudit,
    directReason,
    pendingDocumentsNotes,
    deliveryChannel = 'platform',
    externalDeliveryNotes,
  } = params

  // Si el módulo de auditoría no está activo (ej. ODIECO), flujo clásico sin restricciones
  if (!auditModuleEnabled) {
    return { allowed: true, mode: 'audit_approved' }
  }

  const isPartialDelivery = newStatus === 'partial_delivery'

  // Cambios de estado internos (received / processing / escalated) sin adjuntos se permiten libremente
  const isDeliveryStatus = newStatus === 'responded' || newStatus === 'closed' || isPartialDelivery
  if (!isDeliveryStatus && !hasAttachments) {
    return { allowed: true, mode: 'audit_approved' }
  }

  // Si se entrega por correo corporativo externo o presencial, exigir constancia breve para trazabilidad legal
  if (isDeliveryStatus && deliveryChannel !== 'platform' && (externalDeliveryNotes || '').trim().length < 6) {
    return {
      allowed: false,
      mode: 'blocked',
      error:
        deliveryChannel === 'external_email'
          ? 'Para registrar una entrega por correo corporativo externo debes ingresar una constancia breve (ej. correo remitente y fecha/hora, mínimo 6 caracteres).'
          : 'Para registrar una entrega presencial/ventanilla debes ingresar una constancia breve (ej. recibido por titular con documento, mínimo 6 caracteres).',
    }
  }

  // Para Entrega Parcial exigir nota de faltantes (mínimo 4 caracteres) para asegurar seguimiento
  if (isPartialDelivery && (pendingDocumentsNotes || '').trim().length < 4) {
    return {
      allowed: false,
      mode: 'blocked',
      error: 'Para registrar una Entrega Parcial debes indicar qué documento(s) quedan pendientes (ej. "Epicrisis pendiente de cierre médico").',
    }
  }

  if (auditStatus === 'approved_total' || auditStatus === 'approved_partial') {
    return { allowed: true, mode: 'audit_approved' }
  }

  if (auditStatus === 'denied') {
    if (isPartialDelivery) {
      return {
        allowed: false,
        mode: 'blocked',
        error: 'Una solicitud NEGADA por Auditoría no puede marcarse como Entrega Parcial. Devuélvela a Auditoría para re-revisión o notifica la negativa como Respondida.',
      }
    }
    if (hasAttachments && deliveryChannel === 'platform') {
      return {
        allowed: false,
        mode: 'blocked',
        error: 'Esta solicitud fue NEGADA por Auditoría. No se pueden adjuntar documentos clínicos; envía solo la respuesta de negativa o devuélvela a Auditoría.',
      }
    }
    return { allowed: true, mode: 'denial_notification' }
  }

  if (auditStatus === 'returned_to_audit' && !directWithoutAudit) {
    return {
      allowed: false,
      mode: 'blocked',
      error: 'Este expediente fue devuelto a Auditoría y está pendiente de un nuevo dictamen. Espera la respuesta del Auditor o activa envío directo según protocolo.',
    }
  }

  // Estados sin aprobación previa: not_required, pending_assignment, in_audit, returned_to_audit
  if (!directWithoutAudit) {
    return {
      allowed: false,
      mode: 'blocked',
      error: 'Esta solicitud aún no cuenta con aprobación del Auditor. Asígnala a Auditoría o marca "Envío directo sin auditoría previa" indicando el protocolo autorizado.',
    }
  }

  const trimmedReason = (directReason || '').trim()
  if (trimmedReason.length < 8) {
    return {
      allowed: false,
      mode: 'blocked',
      error: 'Para realizar un envío directo sin auditoría previa debes registrar el motivo o protocolo interno (mínimo 8 caracteres).',
    }
  }

  return { allowed: true, mode: 'direct_without_audit' }
}

/**
 * Determina si un usuario pertenece exclusivamente al rol de Auditoría (sin permisos
 * administrativos ni de Gestión Documental / entrega al paciente).
 * Permite renderizar una vista limpia para el Auditor enfocada únicamente en lo remitido
 * por Gestión Documental para auditar, ocultando adjuntos originales del paciente y el
 * panel de respuesta/envío de Gestión Documental.
 */
export function isDedicatedAuditorView(
  roleName?: string | null,
  permissions?: string[] | null
): boolean {
  const perms = Array.isArray(permissions) ? permissions : []
  const normRole = (roleName || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .trim()

  if (
    normRole === 'super admin' ||
    normRole === 'admin institucion' ||
    perms.includes('*') ||
    perms.includes('documental.deliver') ||
    perms.includes('requests.edit') ||
    perms.includes('audit.assign')
  ) {
    return false
  }

  return normRole.includes('auditor') || perms.includes('audit.decide')
}

export function formatBytes(bytes: number): string {
  if (!bytes || bytes <= 0) return '0 KB'
  if (bytes < 1024) return `${bytes} B`
  const kb = bytes / 1024
  if (kb < 1024) return `${kb.toFixed(0)} KB`
  return `${(kb / 1024).toFixed(2)} MB`
}

// ── Elegibilidad y formato de Auditores Médicos/Legales ──────────────────────

export interface RawInstitutionUserRole {
  name?: string | null
  permissions?: string[] | null
}

export interface RawInstitutionUser {
  id: string
  full_name?: string | null
  email: string
  active?: boolean | null
  roles?: RawInstitutionUserRole | RawInstitutionUserRole[] | null
}

export interface EligibleAuditor {
  id: string
  full_name: string | null
  email: string
  role_name: string
  is_dedicated_auditor: boolean
}

function extractRoleInfo(
  roles?: RawInstitutionUserRole | RawInstitutionUserRole[] | null
): { name: string; permissions: string[] } {
  const roleObj = Array.isArray(roles) ? roles[0] : roles
  const name = (roleObj?.name || '').trim()
  const permissions = Array.isArray(roleObj?.permissions) ? roleObj!.permissions! : []
  return { name, permissions }
}

function isAdminRoleName(roleName: string): boolean {
  const normalized = roleName.trim().toLowerCase()
  return normalized === 'super admin' || normalized === 'admin institución' || normalized === 'admin institucion'
}

/**
 * Identifica si un rol corresponde a un Auditor dedicado (rol "Auditor", "Auditor Médico",
 * "Auditor Jurídico" o cualquier rol personalizado no-admin con permiso `audit.decide`).
 */
export function isDedicatedAuditorRole(roleName?: string | null, permissions?: string[] | null): boolean {
  const name = (roleName || '').trim()
  const perms = Array.isArray(permissions) ? permissions : []
  if (name.toLowerCase().includes('auditor')) return true
  if (perms.includes('audit.decide') && !isAdminRoleName(name)) return true
  return false
}

/**
 * Valida en servidor si un usuario tiene rol o permiso para recibir asignaciones de Auditoría HC.
 * Excluye explícitamente perfiles sin `audit.decide` (como "Gestión Documental").
 */
export function canUserActAsAuditor(roleName?: string | null, permissions?: string[] | null): boolean {
  const name = (roleName || '').trim()
  const perms = Array.isArray(permissions) ? permissions : []
  return (
    isDedicatedAuditorRole(name, perms) ||
    perms.includes('audit.decide') ||
    perms.includes('*') ||
    isAdminRoleName(name)
  )
}

/**
 * Filtra los usuarios activos de una institución para poblar el selector de Auditores:
 * - Si existen usuarios con rol Auditor dedicado (o rol personalizado con `audit.decide`),
 *   retorna ÚNICAMENTE esos usuarios (ocultando Gestión Documental y Admin Institución).
 * - Si aún no existen auditores dedicados creados, hace fallback a Admin Institución
 *   con permiso `audit.decide` (nunca incluye Gestión Documental ni roles sin permiso).
 */
export function filterEligibleAuditors(users: RawInstitutionUser[]): EligibleAuditor[] {
  const dedicated: EligibleAuditor[] = []
  const adminFallback: EligibleAuditor[] = []

  for (const u of users || []) {
    if (u.active === false) continue
    const { name, permissions } = extractRoleInfo(u.roles)
    if (!canUserActAsAuditor(name, permissions)) continue

    const isDedicated = isDedicatedAuditorRole(name, permissions)
    const candidate: EligibleAuditor = {
      id: u.id,
      full_name: u.full_name?.trim() || null,
      email: u.email,
      role_name: name || 'Auditor',
      is_dedicated_auditor: isDedicated,
    }

    if (isDedicated) {
      dedicated.push(candidate)
    } else {
      adminFallback.push(candidate)
    }
  }

  const sortByName = (a: EligibleAuditor, b: EligibleAuditor) =>
    (a.full_name || a.email).localeCompare(b.full_name || b.email, 'es', { sensitivity: 'base' })

  if (dedicated.length > 0) {
    return dedicated.sort(sortByName)
  }
  return adminFallback.sort(sortByName)
}

/**
 * Etiqueta inequívoca para cada opción del selector: muestra nombre real y correo electrónico
 * del usuario (agregando el nombre del rol solo cuando es distinto al rol estándar "Auditor").
 */
export function formatAuditorOptionLabel(auditor: {
  full_name?: string | null
  email: string
  role_name?: string | null
}): string {
  const name = auditor.full_name?.trim()
  const email = auditor.email.trim()
  const role = (auditor.role_name || '').trim()
  const showRoleSuffix = Boolean(role && role.toLowerCase() !== 'auditor')

  const identity = name && name.toLowerCase() !== email.toLowerCase()
    ? `${name} — ${email}`
    : email

  return showRoleSuffix ? `${identity} (${role})` : identity
}
