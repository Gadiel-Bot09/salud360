'use server'

import { createClient as createAdminClient } from '@supabase/supabase-js'
import { getCurrentInstitutionModuleContext } from '@/lib/modules-server'
import {
  computeClinicalAuditReport,
  type ClinicalAuditReportBundle,
  type RawAuditRequestRow,
  type RawDeliveryLinkMetricRow,
} from '@/lib/clinical-audit-metrics'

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

  return computeClinicalAuditReport({
    requests: (reqRes.data || []) as RawAuditRequestRow[],
    deliveryLinks,
    userNameMap,
    slaAlertDays: ctx.moduleSettings.sla_alert_days,
  })
}
