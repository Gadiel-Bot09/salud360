import { createClient } from '@/lib/supabase/server'
import { createClient as createAdminClient } from '@supabase/supabase-js'
import { redirect } from 'next/navigation'
import { getCurrentInstitutionModuleContext } from '@/lib/modules-server'
import { ModuleDisabledState } from '@/components/admin/module-disabled-state'
import { AuditQueueTable, type AuditQueueRow } from '@/components/admin/audit-queue-table'
import { AuditAreasManager } from '@/components/admin/audit-areas-manager'
import type { AuditorCandidate } from '@/components/admin/clinical-audit-panel'
import { normalizeAuditStatus, filterEligibleAuditors, isClinicalHistoryAuditTarget } from '@/lib/clinical-audit'
import { extractRequestedDocuments, getAuditConfirmedDocuments } from '@/lib/requested-documents'
import { extractAuditAreaAssignment, resolveInstitutionAuditAreas } from '@/lib/audit-areas'
import { ClipboardCheck, Building2 } from 'lucide-react'

export const dynamic = 'force-dynamic'

export default async function ClinicalAuditQueuePage({
  searchParams,
}: {
  searchParams?: { inst?: string }
}) {
  const sb = await createClient()
  const { data: { user } } = await sb.auth.getUser()
  if (!user) redirect('/login')

  const moduleCtx = await getCurrentInstitutionModuleContext()

  if (!moduleCtx.modules.clinical_history_audit) {
    return (
      <ModuleDisabledState
        moduleName="Bandeja de Auditoría Médica/Legal HC"
        description="Este módulo es exclusivo para instituciones con flujo de Auditoría de Historia Clínica y Gestión Documental activo."
        isSuperAdmin={moduleCtx.isSuperAdmin}
      />
    )
  }

  const admin = createAdminClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.SUPABASE_SERVICE_ROLE_KEY!
  )

  const [{ data: callerRaw }, { data: institutionsList }] = await Promise.all([
    admin.from('users').select('id, institution_id, roles(name, permissions)').eq('id', user.id).single(),
    moduleCtx.isGlobalSuperAdmin
      ? admin.from('institutions').select('id, name, settings_json').order('name')
      : Promise.resolve({ data: [] }),
  ])

  const caller = callerRaw as any
  const roleName: string = caller?.roles?.name || ''
  const perms: string[] = caller?.roles?.permissions || []
  const canAssign =
    moduleCtx.isSuperAdmin ||
    roleName === 'Admin Institución' ||
    perms.includes('*') ||
    perms.includes('audit.assign') ||
    perms.includes('requests.edit') ||
    perms.includes('documental.deliver')
  const canDecide =
    moduleCtx.isSuperAdmin ||
    roleName === 'Admin Institución' ||
    roleName === 'Auditor' ||
    perms.includes('*') ||
    perms.includes('audit.decide')

  const targetInstitutionId: string | null = moduleCtx.isGlobalSuperAdmin
    ? (searchParams?.inst || (institutionsList as any[])?.[0]?.id || null)
    : moduleCtx.institutionId

  if (!targetInstitutionId) {
    return (
      <div className="p-8 text-center text-slate-500">
        No se encontró una institución asociada para cargar la bandeja de auditoría.
      </div>
    )
  }

  const [reqResInitial, { data: instUsers }, { data: targetInstSettingsRow }] = await Promise.all([
    admin
      .from('requests')
      .select(
        'id, radicado, type, status, created_at, patient_document_number, patient_data_json, audit_status, assigned_auditor_id, audit_authorized_scope, audit_decision_notes, direct_delivery_without_audit, delivered_at, partial_delivered_at, pending_documents_notes, audit_return_reason, audit_return_count'
      )
      .eq('institution_id', targetInstitutionId)
      .order('created_at', { ascending: false })
      .limit(1000),
    admin
      .from('users')
      .select('id, full_name, email, active, roles(name, permissions)')
      .eq('institution_id', targetInstitutionId)
      .eq('active', true)
      .order('full_name'),
    admin
      .from('institutions')
      .select('settings_json')
      .eq('id', targetInstitutionId)
      .single(),
  ])

  const institutionAuditAreas = resolveInstitutionAuditAreas((targetInstSettingsRow as any)?.settings_json)

  let reqRows: any[] = (reqResInitial.data || []) as any[]
  let reqErr = reqResInitial.error
  let phase3bMissing = false

  // Fallback seguro si la clínica tiene Fase 3 pero aún no corre el SQL aditivo de Fase 3B
  if (
    reqErr &&
    (reqErr.message?.toLowerCase().includes('pending_documents_notes') ||
      reqErr.message?.toLowerCase().includes('audit_return_reason'))
  ) {
    phase3bMissing = true
    const fallbackRes = await admin
      .from('requests')
      .select(
        'id, radicado, type, status, created_at, patient_document_number, patient_data_json, audit_status, assigned_auditor_id, audit_authorized_scope, audit_decision_notes, direct_delivery_without_audit, delivered_at'
      )
      .eq('institution_id', targetInstitutionId)
      .order('created_at', { ascending: false })
      .limit(1000)
    reqRows = (fallbackRes.data || []) as any[]
    reqErr = fallbackRes.error
  }

  const allInstUsers = (instUsers || []) as any[]
  const auditors: AuditorCandidate[] = filterEligibleAuditors(allInstUsers)

  const userNameMap = new Map<string, string>(
    allInstUsers.map(u => [u.id, u.full_name || u.email])
  )

  const migrationMissing = Boolean(
    reqErr && reqErr.message?.toLowerCase().includes('audit_status')
  )

  const targetInstRow = moduleCtx.isGlobalSuperAdmin
    ? (institutionsList as any[])?.find(i => i.id === targetInstitutionId)
    : null
  const targetAppointmentsEnabled = moduleCtx.isGlobalSuperAdmin
    ? Boolean(targetInstRow?.settings_json?.modules?.appointments ?? true)
    : moduleCtx.modules.appointments

  const rows: AuditQueueRow[] = reqRows
    .filter(r => {
      const pJson = (r.patient_data_json || {}) as Record<string, any>
      const svc = pJson['Tipo de Solicitud'] || pJson['Tipo de Cita'] || pJson['Servicio'] || null
      return isClinicalHistoryAuditTarget({
        appointmentsModuleEnabled: targetAppointmentsEnabled,
        type: r.type,
        service: svc,
        auditStatus: r.audit_status,
        assignedAuditorId: r.assigned_auditor_id,
        directDeliveryWithoutAudit: r.direct_delivery_without_audit,
        status: r.status,
      })
    })
    .map(r => {
    const pJson = (r.patient_data_json || {}) as Record<string, any>
    const areaAssignment = extractAuditAreaAssignment(pJson)
    const confirmedDocs = getAuditConfirmedDocuments(extractRequestedDocuments(pJson))
    return {
      id: r.id,
      radicado: r.radicado,
      type: r.type,
      status: r.status,
      created_at: r.created_at,
      patientName: pJson.fullName || pJson['Nombre Completo'] || 'Sin nombre',
      patientDocument: r.patient_document_number || '—',
      applicantType: pJson['Tipo de Solicitante'] || null,
      requestedDocuments: confirmedDocs,
      assignedAreaId: areaAssignment?.areaId || null,
      assignedAreaName: areaAssignment?.areaName || null,
      auditStatus: normalizeAuditStatus(r.audit_status),
      assignedAuditorId: r.assigned_auditor_id || null,
      assignedAuditorName: r.assigned_auditor_id ? (userNameMap.get(r.assigned_auditor_id) || 'Auditor') : null,
      auditAuthorizedScope: r.audit_authorized_scope || null,
      directDeliveryWithoutAudit: Boolean(r.direct_delivery_without_audit),
      deliveredAt: r.delivered_at || null,
      partialDeliveredAt: r.partial_delivered_at || null,
      pendingDocumentsNotes: r.pending_documents_notes || null,
      auditReturnReason: r.audit_return_reason || null,
      auditReturnCount: Number(r.audit_return_count || 0),
    }
  })

  return (
    <div className="p-6 md:p-8 max-w-[1600px] mx-auto space-y-6">
      <div className="flex flex-col md:flex-row md:items-end justify-between gap-4">
        <div className="flex items-center gap-3">
          <div className="w-12 h-12 rounded-2xl bg-gradient-to-br from-purple-700 to-indigo-800 flex items-center justify-center shadow-lg shadow-purple-700/25">
            <ClipboardCheck className="w-6 h-6 text-white" />
          </div>
          <div>
            <h1 className="text-3xl font-bold text-slate-800 tracking-tight">
              Auditoría HC y Gestión Documental
            </h1>
            <p className="text-sm text-slate-500 mt-0.5">
              Asignación por áreas clínicas, toma por auditores con registro histórico, dictámenes y alertas SLA (+{moduleCtx.moduleSettings.sla_alert_days} días).
            </p>
          </div>
        </div>

        <div className="flex items-center gap-3 flex-wrap">
          {canAssign && (
            <AuditAreasManager
              institutionId={targetInstitutionId}
              initialAreas={institutionAuditAreas}
              auditors={auditors}
            />
          )}

          {moduleCtx.isGlobalSuperAdmin && (institutionsList as any[])?.length > 0 && (
            <div className="bg-white p-2.5 border border-slate-200 rounded-xl shadow-sm space-y-1">
              <label className="text-[10px] font-bold uppercase tracking-wider text-slate-500 flex items-center gap-1">
                <Building2 className="w-3 h-3 text-purple-600" /> Institución
              </label>
              <select
                className="flex h-9 w-60 rounded-md border border-slate-300 bg-white px-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-purple-600"
                defaultValue={targetInstitutionId}
              >
                {(institutionsList as any[]).map(i => (
                  <option key={i.id} value={i.id}>{i.name}</option>
                ))}
              </select>
              <script
                dangerouslySetInnerHTML={{
                  __html: `
                    document.currentScript.previousElementSibling.addEventListener('change', function(e) {
                      window.location.href = '/admin/audit?inst=' + e.target.value;
                    });
                  `,
                }}
              />
            </div>
          )}
        </div>
      </div>

      {migrationMissing ? (
        <div className="rounded-2xl border border-amber-200 bg-amber-50 p-6 space-y-2 text-amber-950">
          <h2 className="text-base font-bold">Migración SQL de Fase 3 pendiente en esta base de datos</h2>
          <p className="text-sm leading-relaxed">
            Para activar las columnas de auditoría médica/legal y enlaces seguros, ejecuta el script aditivo{' '}
            <code className="bg-white px-1.5 py-0.5 rounded border border-amber-200 font-mono text-xs">
              supabase/migrations/20261206_clinical_audit_and_hybrid_delivery.sql
            </code>{' '}
            en la base de datos de esta clínica.
          </p>
        </div>
      ) : (
        <>
          {phase3bMissing && (
            <div className="rounded-xl border border-orange-200 bg-orange-50 px-4 py-3 text-xs text-orange-950">
              <strong>Actualización SQL pendiente (Fase 3B):</strong> ejecuta{' '}
              <code className="bg-white px-1.5 py-0.5 rounded border border-orange-200 font-mono">
                supabase/migrations/20261209_partial_delivery_and_audit_return.sql
              </code>{' '}
              en la BD de esta clínica para habilitar <strong>Entrega Parcial</strong> y <strong>Devolución a Auditoría</strong>.
            </div>
          )}
          <AuditQueueTable
            rows={rows}
            auditors={auditors}
            auditAreas={institutionAuditAreas}
            currentUserId={user.id}
            canAssign={canAssign}
            canDecide={canDecide}
            slaAlertDays={moduleCtx.moduleSettings.sla_alert_days}
          />
        </>
      )}
    </div>
  )
}
