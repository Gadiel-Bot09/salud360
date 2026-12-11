'use server'

import { createClient as createAdminClient } from '@supabase/supabase-js'
import { getCurrentInstitutionModuleContext } from '@/lib/modules-server'
import {
  computeClinicalAuditReport,
  type ClinicalAuditReportBundle,
  type RawAuditRequestRow,
  type RawDeliveryLinkMetricRow,
} from '@/lib/clinical-audit-metrics'
import { isClinicalHistoryAuditTarget } from '@/lib/clinical-audit'

function getAdminClient() {
  return createAdminClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.SUPABASE_SERVICE_ROLE_KEY!
  )
}

export async function fetchClinicalAuditReport(
  from?: string,
  to?: string
): Promise<ClinicalAuditReportBundle> {
  const ctx = await getCurrentInstitutionModuleContext()

  const emptyBundle = (migrationMissing = false): ClinicalAuditReportBundle => ({
    ...computeClinicalAuditReport({
      requests: [],
      deliveryLinks: [],
      userNameMap: {},
      slaAlertDays: ctx.moduleSettings.sla_alert_days,
    }),
    migrationMissing,
  })

  if (!ctx.userId || !ctx.modules.clinical_history_audit) {
    return emptyBundle(false)
  }

  const sb = getAdminClient()

  let reqQuery = sb
    .from('requests')
    .select(
      'id, radicado, type, status, created_at, updated_at, patient_document_number, patient_data_json, audit_status, assigned_auditor_id, audit_assigned_at, audit_decided_at, direct_delivery_without_audit, delivered_at, partial_delivered_at, pending_documents_notes, audit_return_count'
    )
    .order('created_at', { ascending: false })

  if (!ctx.isGlobalSuperAdmin && ctx.institutionId) {
    reqQuery = reqQuery.eq('institution_id', ctx.institutionId)
  }
  if (from) reqQuery = reqQuery.gte('created_at', `${from}T00:00:00`)
  if (to) reqQuery = reqQuery.lte('created_at', `${to}T23:59:59`)

  let linksQuery = sb
    .from('request_delivery_links')
    .select('id, request_id, total_size_bytes, download_count, revoked')

  if (!ctx.isGlobalSuperAdmin && ctx.institutionId) {
    linksQuery = linksQuery.eq('institution_id', ctx.institutionId)
  }
  if (from) linksQuery = linksQuery.gte('created_at', `${from}T00:00:00`)
  if (to) linksQuery = linksQuery.lte('created_at', `${to}T23:59:59`)

  const usersQuery = sb.from('users').select('id, full_name, email')

  const [reqResInitial, linksRes, usersRes] = await Promise.all([reqQuery, linksQuery, usersQuery])
  let reqRes = reqResInitial

  // Fallback retrocompatible si aún no se aplica el SQL de Fase 3B
  if (
    reqRes.error &&
    (reqRes.error.message?.toLowerCase().includes('pending_documents_notes') ||
      reqRes.error.message?.toLowerCase().includes('audit_return_count'))
  ) {
    let fallbackQuery = sb
      .from('requests')
      .select(
        'id, radicado, type, status, created_at, updated_at, patient_document_number, patient_data_json, audit_status, assigned_auditor_id, audit_assigned_at, audit_decided_at, direct_delivery_without_audit, delivered_at'
      )
      .order('created_at', { ascending: false })
    if (!ctx.isGlobalSuperAdmin && ctx.institutionId) {
      fallbackQuery = fallbackQuery.eq('institution_id', ctx.institutionId)
    }
    if (from) fallbackQuery = fallbackQuery.gte('created_at', `${from}T00:00:00`)
    if (to) fallbackQuery = fallbackQuery.lte('created_at', `${to}T23:59:59`)
    reqRes = (await fallbackQuery) as any
  }

  if (reqRes.error) {
    if (reqRes.error.message?.toLowerCase().includes('audit_status')) {
      return emptyBundle(true)
    }
    console.error('fetchClinicalAuditReport error:', reqRes.error)
    return emptyBundle(false)
  }

  const userNameMap: Record<string, string> = {}
  for (const u of (usersRes.data || []) as any[]) {
    userNameMap[u.id] = u.full_name || u.email || 'Auditor'
  }

  const deliveryLinks: RawDeliveryLinkMetricRow[] =
    !linksRes.error && Array.isArray(linksRes.data)
      ? (linksRes.data as RawDeliveryLinkMetricRow[])
      : []

  const rawRequestRows = (reqRes.data || []) as RawAuditRequestRow[]
  // En clínicas mixtas Suite Completa (ej. ODIECO: Citas + HC), los indicadores de Auditoría HC
  // filtran solo trámites de Historia Clínica (o casos auditados) para no mezclar citas odontológicas.
  const requestRows = ctx.modules.appointments
    ? rawRequestRows.filter(r => {
        const pJson = (r.patient_data_json || {}) as Record<string, any>
        const svc = pJson['Tipo de Solicitud'] || pJson['Tipo de Cita'] || pJson['Servicio'] || null
        return isClinicalHistoryAuditTarget({
          appointmentsModuleEnabled: true,
          type: r.type,
          service: svc,
          auditStatus: r.audit_status,
          assignedAuditorId: r.assigned_auditor_id,
          directDeliveryWithoutAudit: r.direct_delivery_without_audit,
          status: r.status,
        })
      })
    : rawRequestRows
  const requestIdSet = new Set(requestRows.map(r => r.id))

  // Contar entregas registradas por canales externos (sin migración SQL extra, desde request_history)
  let externalEmailDeliveriesCount = 0
  let inPersonDeliveriesCount = 0
  if (requestIdSet.size > 0) {
    let histQuery = sb
      .from('request_history')
      .select('request_id, action')
      .or('action.ilike.%Correo Corporativo Externo%,action.ilike.%Entrega Presencial / Ventanilla%')

    if (from) histQuery = histQuery.gte('created_at', `${from}T00:00:00`)
    if (to) histQuery = histQuery.lte('created_at', `${to}T23:59:59`)

    const histRes = await histQuery
    if (!histRes.error && Array.isArray(histRes.data)) {
      const extSet = new Set<string>()
      const inPersonSet = new Set<string>()
      for (const h of histRes.data as Array<{ request_id: string; action: string }>) {
        if (!requestIdSet.has(h.request_id)) continue
        if (h.action?.includes('Correo Corporativo Externo')) extSet.add(h.request_id)
        if (h.action?.includes('Entrega Presencial / Ventanilla')) inPersonSet.add(h.request_id)
      }
      externalEmailDeliveriesCount = extSet.size
      inPersonDeliveriesCount = inPersonSet.size
    }
  }

  return computeClinicalAuditReport({
    requests: requestRows,
    deliveryLinks,
    userNameMap,
    slaAlertDays: ctx.moduleSettings.sla_alert_days,
    externalEmailDeliveriesCount,
    inPersonDeliveriesCount,
  })
}
