import { createClient } from '@/lib/supabase/server'
import { createClient as createAdminClient } from '@supabase/supabase-js'
import { redirect } from 'next/navigation'
import { getCurrentInstitutionModuleContext } from '@/lib/modules-server'
import { ModuleDisabledState } from '@/components/admin/module-disabled-state'
import { AuditQueueTable, type AuditQueueRow } from '@/components/admin/audit-queue-table'
import type { AuditorCandidate } from '@/components/admin/clinical-audit-panel'
import { normalizeAuditStatus } from '@/lib/clinical-audit'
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

  const [{ data: reqRows, error: reqErr }, { data: instUsers }] = await Promise.all([
    admin
      .from('requests')
      .select(
        'id, radicado, type, status, created_at, patient_document_number, patient_data_json, audit_status, assigned_auditor_id, audit_authorized_scope, audit_decision_notes, direct_delivery_without_audit, delivered_at'
      )
      .eq('institution_id', targetInstitutionId)
      .order('created_at', { ascending: false })
      .limit(1000),
    admin
      .from('users')
      .select('id, full_name, email, roles(name)')
      .eq('institution_id', targetInstitutionId)
      .eq('active', true)
      .order('full_name'),
  ])

  const auditors: AuditorCandidate[] = ((instUsers || []) as any[]).map(u => ({
    id: u.id,
    full_name: u.full_name,
    email: u.email,
    role_name: u.roles?.name || 'Gestor',
  }))

  const userNameMap = new Map<string, string>(
    auditors.map(a => [a.id, a.full_name || a.email])
  )

  const migrationMissing = Boolean(
    reqErr && reqErr.message?.toLowerCase().includes('audit_status')
  )

  const rows: AuditQueueRow[] = ((reqRows || []) as any[]).map(r => {
    const pJson = (r.patient_data_json || {}) as Record<string, any>
    return {
      id: r.id,
      radicado: r.radicado,
      type: r.type,
      status: r.status,
      created_at: r.created_at,
      patientName: pJson.fullName || pJson['Nombre Completo'] || 'Sin nombre',
      patientDocument: r.patient_document_number || '—',
      applicantType: pJson['Tipo de Solicitante'] || null,
      auditStatus: normalizeAuditStatus(r.audit_status),
      assignedAuditorId: r.assigned_auditor_id || null,
      assignedAuditorName: r.assigned_auditor_id ? (userNameMap.get(r.assigned_auditor_id) || 'Auditor') : null,
      auditAuthorizedScope: r.audit_authorized_scope || null,
      directDeliveryWithoutAudit: Boolean(r.direct_delivery_without_audit),
      deliveredAt: r.delivered_at || null,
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
              Asignación a auditores, dictámenes totales/parciales, cola de entrega documental y alertas SLA (+{moduleCtx.moduleSettings.sla_alert_days} días).
            </p>
          </div>
        </div>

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
        <AuditQueueTable
          rows={rows}
          auditors={auditors}
          currentUserId={user.id}
          canAssign={canAssign}
          slaAlertDays={moduleCtx.moduleSettings.sla_alert_days}
        />
      )}
    </div>
  )
}
