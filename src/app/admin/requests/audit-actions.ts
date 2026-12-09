'use server'

import { createClient } from '@/lib/supabase/server'
import { createClient as createAdminClient } from '@supabase/supabase-js'
import { revalidatePath } from 'next/cache'
import { sendStatusUpdateEmail } from '@/lib/brevo'
import { AUDIT_STATUS_META, canUserActAsAuditor, normalizeAuditStatus, type AuditDecision } from '@/lib/clinical-audit'

function getAdminSupabase() {
  return createAdminClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.SUPABASE_SERVICE_ROLE_KEY!
  )
}

async function getCallerAuthContext() {
  const sb = await createClient()
  const { data: { user } } = await sb.auth.getUser()
  if (!user) return null

  const admin = getAdminSupabase()
  const { data: profileRaw } = await admin
    .from('users')
    .select('id, full_name, email, institution_id, roles(name, permissions)')
    .eq('id', user.id)
    .single()

  const profile = profileRaw as any
  const roleName: string = profile?.roles?.name || ''
  const permissions: string[] = profile?.roles?.permissions || []
  const isSuperAdmin = roleName === 'Super Admin'
  const isInstAdmin = roleName === 'Admin Institución'

  return {
    userId: user.id,
    fullName: profile?.full_name || user.email || 'Usuario',
    institutionId: profile?.institution_id as string | null,
    roleName,
    permissions,
    isSuperAdmin,
    isInstAdmin,
    hasPerm: (perm: string) =>
      isSuperAdmin || isInstAdmin || permissions.includes('*') || permissions.includes(perm),
  }
}

export async function assignRequestToAuditor(params: {
  requestId: string
  auditorId: string
  notes?: string
}) {
  const caller = await getCallerAuthContext()
  if (!caller) return { success: false, error: 'Sesión no válida.' }

  if (!caller.hasPerm('audit.assign') && !caller.hasPerm('requests.edit') && !caller.hasPerm('documental.deliver')) {
    return { success: false, error: 'No tienes permisos para asignar solicitudes a Auditoría.' }
  }

  if (!params.auditorId) {
    return { success: false, error: 'Debes seleccionar un Auditor.' }
  }

  const admin = getAdminSupabase()
  const [{ data: reqRow }, { data: auditorRow }] = await Promise.all([
    admin
      .from('requests')
      .select('id, institution_id, status, radicado')
      .eq('id', params.requestId)
      .single(),
    admin
      .from('users')
      .select('id, full_name, email, institution_id, active, roles(name, permissions)')
      .eq('id', params.auditorId)
      .single(),
  ])

  if (!reqRow) return { success: false, error: 'Solicitud no encontrada.' }
  if (!caller.isSuperAdmin && caller.institutionId !== reqRow.institution_id) {
    return { success: false, error: 'Sin acceso a esta institución.' }
  }
  if (!auditorRow || (auditorRow.institution_id && auditorRow.institution_id !== reqRow.institution_id)) {
    return { success: false, error: 'El auditor seleccionado no pertenece a esta institución.' }
  }
  if (auditorRow.active === false) {
    return { success: false, error: 'El usuario seleccionado está inactivo.' }
  }
  const auditorRoleRaw = (auditorRow as any).roles
  const auditorRole = Array.isArray(auditorRoleRaw) ? auditorRoleRaw[0] : auditorRoleRaw
  if (!canUserActAsAuditor(auditorRole?.name, auditorRole?.permissions)) {
    return {
      success: false,
      error: 'El usuario seleccionado no tiene rol ni permiso de Auditoría (audit.decide).',
    }
  }

  const auditorName = auditorRow.full_name || auditorRow.email || 'Auditor'
  const nextStatus =
    reqRow.status === 'partial_delivery'
      ? 'partial_delivery'
      : reqRow.status === 'received' || reqRow.status === 'responded' || reqRow.status === 'closed'
      ? 'processing'
      : reqRow.status
  const nowIso = new Date().toISOString()

  const { error: updateErr } = await admin
    .from('requests')
    .update({
      audit_status: 'in_audit',
      assigned_auditor_id: auditorRow.id,
      audit_assigned_at: nowIso,
      audit_decided_at: null,
      audit_decision_notes: null,
      audit_authorized_scope: null,
      status: nextStatus,
      ...(nextStatus !== 'partial_delivery' ? { delivered_at: null } : {}),
      updated_at: nowIso,
    })
    .eq('id', reqRow.id)

  if (updateErr) {
    console.error('assignRequestToAuditor error:', updateErr)
    return {
      success: false,
      error: 'No se pudo asignar el auditor. Verifica que la migración SQL de Fase 3 esté aplicada en la base de datos.',
    }
  }

  await admin.from('request_history').insert({
    request_id: reqRow.id,
    action: `Asignada a Auditoría Médica/Legal (${auditorName})`,
    from_status: reqRow.status,
    to_status: nextStatus,
    user_id: caller.userId,
    comment: params.notes?.trim() || `Remitida a ${auditorName} para revisión y autorización de entrega.`,
  })

  revalidatePath(`/admin/requests/${reqRow.id}`)
  revalidatePath('/admin/requests')
  revalidatePath('/admin/audit')
  revalidatePath('/admin/reports')

  return { success: true }
}

/**
 * Permite a Gestión Documental / Admin devolver un expediente ya dictaminado
 * (Aprobado Total, Aprobado Parcial o Negado) de vuelta a Auditoría Médica/Legal
 * por anomalía en documentos, objeción a negativa errónea o llegada de documentos faltantes.
 */
export async function returnRequestToAuditor(params: {
  requestId: string
  auditorId?: string
  reason: string
}) {
  const caller = await getCallerAuthContext()
  if (!caller) return { success: false, error: 'Sesión no válida.' }

  if (!caller.hasPerm('audit.assign') && !caller.hasPerm('documental.deliver') && !caller.hasPerm('requests.edit')) {
    return { success: false, error: 'No tienes permisos para devolver expedientes a Auditoría.' }
  }

  const trimmedReason = (params.reason || '').trim()
  if (trimmedReason.length < 10) {
    return {
      success: false,
      error: 'Debes registrar el motivo de la devolución a Auditoría (mínimo 10 caracteres).',
    }
  }

  const admin = getAdminSupabase()
  const { data: reqRowRaw, error: reqFetchErr } = await admin
    .from('requests')
    .select('id, institution_id, status, radicado, audit_status, assigned_auditor_id, audit_return_count')
    .eq('id', params.requestId)
    .single()

  if (reqFetchErr && reqFetchErr.message?.toLowerCase().includes('audit_return_count')) {
    return {
      success: false,
      error: 'Falta aplicar la migración SQL de Fase 3B (20261209_partial_delivery_and_audit_return.sql) en la base de datos.',
    }
  }

  const reqRow = reqRowRaw as any
  if (!reqRow) return { success: false, error: 'Solicitud no encontrada.' }
  if (!caller.isSuperAdmin && caller.institutionId !== reqRow.institution_id) {
    return { success: false, error: 'Sin acceso a esta institución.' }
  }

  const targetAuditorId = params.auditorId || reqRow.assigned_auditor_id
  if (!targetAuditorId) {
    return { success: false, error: 'Debes seleccionar el Auditor al cual devolver el expediente.' }
  }

  const { data: auditorRow } = await admin
    .from('users')
    .select('id, full_name, email, institution_id, active, roles(name, permissions)')
    .eq('id', targetAuditorId)
    .single()

  if (!auditorRow || (auditorRow.institution_id && auditorRow.institution_id !== reqRow.institution_id)) {
    return { success: false, error: 'El auditor seleccionado no pertenece a esta institución.' }
  }
  if (auditorRow.active === false) {
    return { success: false, error: 'El auditor seleccionado está inactivo.' }
  }
  const auditorRoleRaw = (auditorRow as any).roles
  const auditorRole = Array.isArray(auditorRoleRaw) ? auditorRoleRaw[0] : auditorRoleRaw
  if (!canUserActAsAuditor(auditorRole?.name, auditorRole?.permissions)) {
    return {
      success: false,
      error: 'El usuario seleccionado no tiene rol ni permiso de Auditoría (audit.decide).',
    }
  }

  const auditorName = auditorRow.full_name || auditorRow.email || 'Auditor'
  const prevAuditStatus = normalizeAuditStatus(reqRow.audit_status)
  const prevAuditLabel = AUDIT_STATUS_META[prevAuditStatus].label
  const nextStatus = reqRow.status === 'partial_delivery' ? 'partial_delivery' : 'processing'
  const nowIso = new Date().toISOString()

  const { error: updateErr } = await admin
    .from('requests')
    .update({
      audit_status: 'returned_to_audit',
      assigned_auditor_id: auditorRow.id,
      audit_assigned_at: nowIso,
      audit_decided_at: null,
      audit_return_reason: trimmedReason,
      audit_returned_at: nowIso,
      audit_returned_by: caller.userId,
      audit_return_count: Number(reqRow.audit_return_count || 0) + 1,
      audit_previous_status: prevAuditStatus,
      status: nextStatus,
      ...(nextStatus !== 'partial_delivery' ? { delivered_at: null } : {}),
      updated_at: nowIso,
    })
    .eq('id', reqRow.id)

  if (updateErr) {
    console.error('returnRequestToAuditor error:', updateErr)
    return {
      success: false,
      error: 'No se pudo devolver el expediente a Auditoría. Verifica que la migración SQL 20261209_partial_delivery_and_audit_return.sql esté aplicada.',
    }
  }

  await admin.from('request_history').insert({
    request_id: reqRow.id,
    action: `Devuelta a Auditoría por Gestión Documental (${auditorName})`,
    from_status: reqRow.status,
    to_status: nextStatus,
    user_id: caller.userId,
    comment: `[Dictamen anterior: ${prevAuditLabel}]\nMotivo de devolución: ${trimmedReason}`,
  })

  revalidatePath(`/admin/requests/${reqRow.id}`)
  revalidatePath('/admin/requests')
  revalidatePath('/admin/audit')
  revalidatePath('/admin/reports')

  return { success: true }
}

export async function submitAuditDecision(params: {
  requestId: string
  decision: AuditDecision
  authorizedScope?: string
  notes?: string
  notifyPatientOnDeny?: boolean
}) {
  const caller = await getCallerAuthContext()
  if (!caller) return { success: false, error: 'Sesión no válida.' }

  const admin = getAdminSupabase()
  const { data: reqRow } = await admin
    .from('requests')
    .select('id, institution_id, status, radicado, patient_email, assigned_auditor_id')
    .eq('id', params.requestId)
    .single()

  if (!reqRow) return { success: false, error: 'Solicitud no encontrada.' }
  if (!caller.isSuperAdmin && caller.institutionId !== reqRow.institution_id) {
    return { success: false, error: 'Sin acceso a esta institución.' }
  }

  const isAssignedAuditor = reqRow.assigned_auditor_id === caller.userId
  const canDecide = caller.hasPerm('audit.decide') || caller.roleName === 'Auditor' || isAssignedAuditor
  if (!canDecide) {
    return { success: false, error: 'No tienes permisos para dictaminar auditoría en esta solicitud.' }
  }

  const trimmedNotes = (params.notes || '').trim()
  const trimmedScope = (params.authorizedScope || '').trim()

  if (params.decision === 'approved_partial' && trimmedScope.length < 4) {
    return {
      success: false,
      error: 'Para Aprobación Parcial debes especificar el alcance o folios autorizados.',
    }
  }

  if (params.decision === 'denied' && trimmedNotes.length < 8) {
    return {
      success: false,
      error: 'Para Negar la solicitud debes registrar la causal legal o motivo (mínimo 8 caracteres).',
    }
  }

  const nowIso = new Date().toISOString()
  const shouldNotifyDenial = params.decision === 'denied' && Boolean(params.notifyPatientOnDeny)
  const nextStatus = shouldNotifyDenial ? 'responded' : reqRow.status === 'received' ? 'processing' : reqRow.status

  const { error: updateErr } = await admin
    .from('requests')
    .update({
      audit_status: params.decision,
      assigned_auditor_id: reqRow.assigned_auditor_id || caller.userId,
      audit_decided_at: nowIso,
      audit_decision_notes: trimmedNotes || null,
      audit_authorized_scope: params.decision === 'approved_partial' ? trimmedScope : null,
      status: nextStatus,
      updated_at: nowIso,
    })
    .eq('id', reqRow.id)

  if (updateErr) {
    console.error('submitAuditDecision error:', updateErr)
    return { success: false, error: 'No se pudo registrar el dictamen de auditoría.' }
  }

  const meta = AUDIT_STATUS_META[params.decision]
  const historyCommentParts: string[] = []
  if (params.decision === 'approved_partial' && trimmedScope) {
    historyCommentParts.push(`Alcance autorizado: ${trimmedScope}`)
  }
  if (trimmedNotes) {
    historyCommentParts.push(`Observaciones del auditor: ${trimmedNotes}`)
  }
  if (shouldNotifyDenial) {
    historyCommentParts.push('Se notificó la negativa formal al solicitante por correo electrónico.')
  }

  await admin.from('request_history').insert({
    request_id: reqRow.id,
    action: `Dictamen de Auditoría: ${meta.label}`,
    from_status: reqRow.status,
    to_status: nextStatus,
    user_id: caller.userId,
    comment: historyCommentParts.join('\n') || `Dictamen registrado por ${caller.fullName}.`,
  })

  if (shouldNotifyDenial && reqRow.patient_email) {
    const { data: inst } = await admin
      .from('institutions')
      .select('name, logo_url, colors')
      .eq('id', reqRow.institution_id)
      .single()

    try {
      await sendStatusUpdateEmail(
        reqRow.patient_email,
        reqRow.radicado,
        'responded',
        `Resultado de revisión de Auditoría Médica/Legal:\n\nSu solicitud no pudo ser autorizada en esta oportunidad por el siguiente motivo:\n${trimmedNotes}`,
        [],
        inst as any
      )
    } catch (mailErr) {
      console.error('Error sending denial email:', mailErr)
    }
  }

  revalidatePath(`/admin/requests/${reqRow.id}`)
  revalidatePath('/admin/requests')
  revalidatePath('/admin/audit')
  revalidatePath('/admin/reports')

  return { success: true }
}

export async function revokeDeliveryLink(params: { linkId: string; requestId: string }) {
  const caller = await getCallerAuthContext()
  if (!caller) return { success: false, error: 'Sesión no válida.' }

  if (!caller.hasPerm('documental.deliver') && !caller.hasPerm('requests.edit')) {
    return { success: false, error: 'No tienes permisos para revocar enlaces de descarga.' }
  }

  const admin = getAdminSupabase()
  const { data: linkRow } = await admin
    .from('request_delivery_links')
    .select('id, institution_id, request_id')
    .eq('id', params.linkId)
    .single()

  if (!linkRow) return { success: false, error: 'Enlace no encontrado.' }
  if (!caller.isSuperAdmin && caller.institutionId !== linkRow.institution_id) {
    return { success: false, error: 'Sin acceso a esta institución.' }
  }

  const { error } = await admin
    .from('request_delivery_links')
    .update({ revoked: true })
    .eq('id', linkRow.id)

  if (error) {
    return { success: false, error: 'No se pudo revocar el enlace.' }
  }

  await admin.from('request_history').insert({
    request_id: params.requestId,
    action: 'Enlace seguro de descarga revocado',
    from_status: 'responded',
    to_status: 'responded',
    user_id: caller.userId,
    comment: `Enlace desactivado manualmente por ${caller.fullName}.`,
  })

  revalidatePath(`/admin/requests/${params.requestId}`)
  return { success: true }
}
