import { differenceInDays, differenceInMinutes, startOfDay } from 'date-fns'
import {
  normalizeAuditStatus,
  isRequestOpenForAudit,
  isPendingForAuditor,
  type AuditStatus,
} from '@/lib/clinical-audit'
import { extractAuditAreaAssignment } from '@/lib/audit-areas'

export interface RawAuditRequestRow {
  id: string
  radicado: string
  type: string
  status: string
  created_at: string
  updated_at?: string | null
  patient_document_number?: string | null
  patient_data_json?: Record<string, any> | null
  audit_status?: string | null
  assigned_auditor_id?: string | null
  audit_assigned_at?: string | null
  audit_decided_at?: string | null
  direct_delivery_without_audit?: boolean | null
  delivered_at?: string | null
  partial_delivered_at?: string | null
  pending_documents_notes?: string | null
  audit_return_count?: number | null
}

export interface RawDeliveryLinkMetricRow {
  id: string
  request_id: string
  total_size_bytes: number
  download_count: number
  revoked: boolean
}

export interface AuditExecutiveSummary {
  totalRequests: number
  openRequests: number
  deliveredRequests: number
  inAuditCount: number
  returnedToAuditCount: number
  partialDeliveryOpenCount: number
  deniedOpenCount: number
  totalAuditReturns: number
  unassignedOpenCount: number
  approvedTotalCount: number
  approvedPartialCount: number
  deniedCount: number
  directDeliveryCount: number
  criticalCount: number
  slaAlertDays: number
  avgAuditHours: number | null
  avgDeliveryHours: number | null
  approvalRatePercent: number
  secureLinksCount: number
  totalSecureDownloads: number
  totalSecureBytes: number
  externalEmailDeliveriesCount: number
  inPersonDeliveriesCount: number
}

export interface AuditorProductivityRow {
  auditorId: string
  auditorName: string
  totalAssigned: number
  inProgress: number
  returnedCount: number
  pendingPartialCount: number
  approvedTotal: number
  approvedPartial: number
  denied: number
  decidedCount: number
  approvalRatePercent: number
  avgDecisionHours: number | null
}

export interface ApplicantTypeBreakdownRow {
  applicantType: string
  total: number
  open: number
  critical: number
  approvedTotal: number
  approvedPartial: number
  denied: number
  directDeliveries: number
}

export interface SlaWatchlistRow {
  id: string
  radicado: string
  patientName: string
  patientDocument: string
  applicantType: string
  status: string
  auditStatus: AuditStatus
  assignedAuditorName: string
  pendingDocumentsNotes: string | null
  createdAt: string
  daysOpen: number
  severity: 'critical' | 'warning' | 'ok'
}

export interface ClinicalAuditReportBundle {
  summary: AuditExecutiveSummary
  byAuditor: AuditorProductivityRow[]
  byApplicantType: ApplicantTypeBreakdownRow[]
  slaWatchlist: SlaWatchlistRow[]
  migrationMissing?: boolean
}

function round1(val: number): number {
  return Math.round(val * 10) / 10
}

/**
 * Calcula todos los KPIs de Auditoría Médica/Legal, Gestión Documental,
 * Entrega Híbrida y Semáforo SLA de forma pura y determinística.
 */
export function computeClinicalAuditReport(params: {
  requests: RawAuditRequestRow[]
  deliveryLinks: RawDeliveryLinkMetricRow[]
  userNameMap: Record<string, string>
  slaAlertDays?: number
  now?: Date
  externalEmailDeliveriesCount?: number
  inPersonDeliveriesCount?: number
}): ClinicalAuditReportBundle {
  const slaAlertDays = Math.max(1, params.slaAlertDays || 5)
  const now = params.now || new Date()
  const todayStart = startOfDay(now)

  let openRequests = 0
  let deliveredRequests = 0
  let inAuditCount = 0
  let returnedToAuditCount = 0
  let partialDeliveryOpenCount = 0
  let deniedOpenCount = 0
  let totalAuditReturns = 0
  let unassignedOpenCount = 0
  let approvedTotalCount = 0
  let approvedPartialCount = 0
  let deniedCount = 0
  let directDeliveryCount = 0
  let criticalCount = 0

  const auditDurationHours: number[] = []
  const deliveryDurationHours: number[] = []

  const auditorMap = new Map<
    string,
    {
      auditorId: string
      auditorName: string
      totalAssigned: number
      inProgress: number
      returnedCount: number
      pendingPartialCount: number
      approvedTotal: number
      approvedPartial: number
      denied: number
      decisionHours: number[]
    }
  >()

  const applicantMap = new Map<string, ApplicantTypeBreakdownRow>()
  const slaWatchlist: SlaWatchlistRow[] = []

  for (const r of params.requests) {
    const auditStatus = normalizeAuditStatus(r.audit_status)
    const isOpen = isRequestOpenForAudit({ status: r.status, deliveredAt: r.delivered_at })
    const isDelivered = !isOpen
    const createdDate = new Date(r.created_at)
    const daysOpen = Math.max(0, differenceInDays(todayStart, startOfDay(createdDate)))

    totalAuditReturns += Math.max(0, Number(r.audit_return_count || 0))

    if (isOpen) {
      openRequests++
      if (auditStatus === 'not_required' || auditStatus === 'pending_assignment') {
        unassignedOpenCount++
      }
      if (r.status === 'partial_delivery' || auditStatus === 'approved_partial') {
        partialDeliveryOpenCount++
      }
      if (auditStatus === 'denied') {
        deniedOpenCount++
      }
      if (daysOpen >= slaAlertDays) {
        criticalCount++
      }
    } else {
      deliveredRequests++
      const endTs = r.delivered_at ? new Date(r.delivered_at) : (r.updated_at ? new Date(r.updated_at) : null)
      if (endTs && endTs.getTime() >= createdDate.getTime()) {
        const hrs = differenceInMinutes(endTs, createdDate) / 60
        deliveryDurationHours.push(hrs)
      }
    }

    if (auditStatus === 'in_audit' || auditStatus === 'returned_to_audit') inAuditCount++
    if (auditStatus === 'returned_to_audit') returnedToAuditCount++
    if (auditStatus === 'approved_total') approvedTotalCount++
    if (auditStatus === 'approved_partial') approvedPartialCount++
    if (auditStatus === 'denied') deniedCount++
    if (r.direct_delivery_without_audit) directDeliveryCount++

    // Tiempo de dictamen de auditoría (desde asignación hasta dictamen)
    let decisionHrs: number | null = null
    if (r.audit_assigned_at && r.audit_decided_at) {
      const aStart = new Date(r.audit_assigned_at)
      const aEnd = new Date(r.audit_decided_at)
      if (aEnd.getTime() >= aStart.getTime()) {
        decisionHrs = differenceInMinutes(aEnd, aStart) / 60
        auditDurationHours.push(decisionHrs)
      }
    }

    // Productividad por Auditor
    if (r.assigned_auditor_id) {
      const uid = r.assigned_auditor_id
      let entry = auditorMap.get(uid)
      if (!entry) {
        entry = {
          auditorId: uid,
          auditorName: params.userNameMap[uid] || 'Auditor',
          totalAssigned: 0,
          inProgress: 0,
          returnedCount: 0,
          pendingPartialCount: 0,
          approvedTotal: 0,
          approvedPartial: 0,
          denied: 0,
          decisionHours: [],
        }
        auditorMap.set(uid, entry)
      }
      entry.totalAssigned++
      if (isPendingForAuditor({ status: r.status, auditStatus, deliveredAt: r.delivered_at })) {
        entry.inProgress++
      }
      if (auditStatus === 'returned_to_audit') entry.returnedCount++
      if (isOpen && auditStatus === 'approved_partial') entry.pendingPartialCount++
      if (auditStatus === 'approved_total') entry.approvedTotal++
      if (auditStatus === 'approved_partial') entry.approvedPartial++
      if (auditStatus === 'denied') entry.denied++
      if (decisionHrs !== null) entry.decisionHours.push(decisionHrs)
    }

    // Desglose por Tipo de Solicitante (Titular / Tercero / Fallecido / Menor)
    const pJson = (r.patient_data_json || {}) as Record<string, any>
    const applicantType = (pJson['Tipo de Solicitante'] || 'No especificado').toString().trim() || 'No especificado'
    let appEntry = applicantMap.get(applicantType)
    if (!appEntry) {
      appEntry = {
        applicantType,
        total: 0,
        open: 0,
        critical: 0,
        approvedTotal: 0,
        approvedPartial: 0,
        denied: 0,
        directDeliveries: 0,
      }
      applicantMap.set(applicantType, appEntry)
    }
    appEntry.total++
    if (isOpen) {
      appEntry.open++
      if (daysOpen >= slaAlertDays) appEntry.critical++
    }
    if (auditStatus === 'approved_total') appEntry.approvedTotal++
    if (auditStatus === 'approved_partial') appEntry.approvedPartial++
    if (auditStatus === 'denied') appEntry.denied++
    if (r.direct_delivery_without_audit) appEntry.directDeliveries++

    // Watchlist de pendientes con semáforo SLA
    if (isOpen) {
      const severity: SlaWatchlistRow['severity'] =
        daysOpen >= slaAlertDays
          ? 'critical'
          : daysOpen >= Math.max(2, slaAlertDays - 2)
          ? 'warning'
          : 'ok'

      const areaAssignment = extractAuditAreaAssignment(pJson)
      const assignedDisplay = r.assigned_auditor_id
        ? `${params.userNameMap[r.assigned_auditor_id] || 'Auditor'}${areaAssignment ? ` (${areaAssignment.areaName})` : ''}`
        : areaAssignment
        ? `Área: ${areaAssignment.areaName} (Sin tomar)`
        : 'Sin asignar'

      slaWatchlist.push({
        id: r.id,
        radicado: r.radicado,
        patientName: pJson.fullName || pJson['Nombre Completo'] || 'Sin nombre',
        patientDocument: r.patient_document_number || '—',
        applicantType,
        status: r.status,
        auditStatus,
        assignedAuditorName: assignedDisplay,
        pendingDocumentsNotes: r.pending_documents_notes || null,
        createdAt: r.created_at,
        daysOpen,
        severity,
      })
    }
  }

  const totalDecided = approvedTotalCount + approvedPartialCount + deniedCount
  const approvalRatePercent =
    totalDecided > 0 ? Math.round(((approvedTotalCount + approvedPartialCount) / totalDecided) * 100) : 0

  const avgAuditHours =
    auditDurationHours.length > 0
      ? round1(auditDurationHours.reduce((a, b) => a + b, 0) / auditDurationHours.length)
      : null

  const avgDeliveryHours =
    deliveryDurationHours.length > 0
      ? round1(deliveryDurationHours.reduce((a, b) => a + b, 0) / deliveryDurationHours.length)
      : null

  const activeLinks = params.deliveryLinks.filter(l => !l.revoked)
  const totalSecureDownloads = params.deliveryLinks.reduce((s, l) => s + (l.download_count || 0), 0)
  const totalSecureBytes = params.deliveryLinks.reduce((s, l) => s + (l.total_size_bytes || 0), 0)

  const byAuditor: AuditorProductivityRow[] = Array.from(auditorMap.values())
    .map(a => {
      const decided = a.approvedTotal + a.approvedPartial + a.denied
      return {
        auditorId: a.auditorId,
        auditorName: a.auditorName,
        totalAssigned: a.totalAssigned,
        inProgress: a.inProgress,
        returnedCount: a.returnedCount,
        pendingPartialCount: a.pendingPartialCount,
        approvedTotal: a.approvedTotal,
        approvedPartial: a.approvedPartial,
        denied: a.denied,
        decidedCount: decided,
        approvalRatePercent: decided > 0 ? Math.round(((a.approvedTotal + a.approvedPartial) / decided) * 100) : 0,
        avgDecisionHours:
          a.decisionHours.length > 0
            ? round1(a.decisionHours.reduce((x, y) => x + y, 0) / a.decisionHours.length)
            : null,
      }
    })
    .sort((a, b) => b.totalAssigned - a.totalAssigned)

  const byApplicantType = Array.from(applicantMap.values()).sort((a, b) => b.total - a.total)

  // Ordenar watchlist por mayor antigüedad primero
  slaWatchlist.sort((a, b) => b.daysOpen - a.daysOpen)

  return {
    summary: {
      totalRequests: params.requests.length,
      openRequests,
      deliveredRequests,
      inAuditCount,
      returnedToAuditCount,
      partialDeliveryOpenCount,
      deniedOpenCount,
      totalAuditReturns,
      unassignedOpenCount,
      approvedTotalCount,
      approvedPartialCount,
      deniedCount,
      directDeliveryCount,
      criticalCount,
      slaAlertDays,
      avgAuditHours,
      avgDeliveryHours,
      approvalRatePercent,
      secureLinksCount: activeLinks.length,
      totalSecureDownloads,
      totalSecureBytes,
      externalEmailDeliveriesCount: Math.max(0, Number(params.externalEmailDeliveriesCount || 0)),
      inPersonDeliveriesCount: Math.max(0, Number(params.inPersonDeliveriesCount || 0)),
    },
    byAuditor,
    byApplicantType,
    slaWatchlist,
  }
}
