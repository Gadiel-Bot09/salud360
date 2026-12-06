/**
 * Salud360 — Dominio de Auditoría Médica/Legal HC y Entrega Híbrida Inteligente
 *
 * Módulo puro e isomórfico (seguro en Server Components, Server Actions y Client Components).
 */

export type AuditStatus =
  | 'not_required'
  | 'pending_assignment'
  | 'in_audit'
  | 'approved_total'
  | 'approved_partial'
  | 'denied'

export type AuditDecision = 'approved_total' | 'approved_partial' | 'denied'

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
 * Valida la regla dual de Gestión Documental cuando `clinical_history_audit` está activo:
 * - Si el Auditor aprobó (total o parcial): entrega autorizada.
 * - Si el Auditor negó: permite responder/notificar negativa SIN adjuntar documentos clínicos.
 * - Si aún no tiene aprobación de Auditor: exige marcar explícitamente envío directo
 *   con motivo de protocolo (mínimo 8 caracteres) cuando se adjuntan archivos o se responde.
 */
export function validateDocumentalDelivery(params: {
  auditModuleEnabled: boolean
  auditStatus: AuditStatus
  newStatus: string
  hasAttachments: boolean
  directWithoutAudit: boolean
  directReason?: string | null
}): DeliveryValidationResult {
  const {
    auditModuleEnabled,
    auditStatus,
    newStatus,
    hasAttachments,
    directWithoutAudit,
    directReason,
  } = params

  // Si el módulo de auditoría no está activo (ej. ODIECO), flujo clásico sin restricciones
  if (!auditModuleEnabled) {
    return { allowed: true, mode: 'audit_approved' }
  }

  // Cambios de estado internos (received / processing / escalated) sin adjuntos se permiten libremente
  const isDeliveryStatus = newStatus === 'responded' || newStatus === 'closed'
  if (!isDeliveryStatus && !hasAttachments) {
    return { allowed: true, mode: 'audit_approved' }
  }

  if (auditStatus === 'approved_total' || auditStatus === 'approved_partial') {
    return { allowed: true, mode: 'audit_approved' }
  }

  if (auditStatus === 'denied') {
    if (hasAttachments) {
      return {
        allowed: false,
        mode: 'blocked',
        error: 'Esta solicitud fue NEGADA por Auditoría. No se pueden adjuntar documentos clínicos; envía solo la respuesta de negativa o reasígnala a Auditoría.',
      }
    }
    return { allowed: true, mode: 'denial_notification' }
  }

  // Estados sin aprobación previa: not_required, pending_assignment, in_audit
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

export function formatBytes(bytes: number): string {
  if (!bytes || bytes <= 0) return '0 KB'
  if (bytes < 1024) return `${bytes} B`
  const kb = bytes / 1024
  if (kb < 1024) return `${kb.toFixed(0)} KB`
  return `${(kb / 1024).toFixed(2)} MB`
}
