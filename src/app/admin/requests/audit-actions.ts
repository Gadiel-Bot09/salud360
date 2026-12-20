'use server'

import { createClient } from '@/lib/supabase/server'
import { createClient as createAdminClient } from '@supabase/supabase-js'
import { revalidatePath } from 'next/cache'
import { headers } from 'next/headers'
import { S3Client, GetObjectCommand, DeleteObjectCommand } from '@aws-sdk/client-s3'
import { sendStatusUpdateEmail } from '@/lib/brevo'
import { AUDIT_STATUS_META, canUserActAsAuditor, isDedicatedAuditorView, normalizeAuditStatus, type AuditDecision } from '@/lib/clinical-audit'
import { generateLegalDocuments } from '@/lib/document-generator'
import { inspectImageBuffer } from '@/lib/legal-pdf'
import {
  AUDIT_ASSIGNMENT_JSON_KEY,
  extractAuditAreaAssignment,
  resolveInstitutionAuditAreas,
  slugifyAuditAreaId,
  type AuditArea,
  type AuditAreaAssignment,
} from '@/lib/audit-areas'
import {
  DOCUMENTS_CURATION_META_JSON_KEY,
  REQUESTED_DOCUMENTS_JSON_KEY,
  applyDocumentCuration,
  extractRequestedDocuments,
} from '@/lib/requested-documents'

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

/**
 * Guarda el catálogo configurable de Áreas Clínicas de Auditoría en `institutions.settings_json.audit_areas`
 * (sin modificar los módulos ni parámetros existentes de la institución).
 */
export async function saveInstitutionAuditAreas(params: {
  institutionId: string
  areas: AuditArea[]
}) {
  const caller = await getCallerAuthContext()
  if (!caller) return { success: false, error: 'Sesión no válida.' }

  if (!caller.hasPerm('audit.assign') && !caller.hasPerm('requests.edit') && !caller.hasPerm('documental.deliver')) {
    return { success: false, error: 'No tienes permisos para administrar las áreas de auditoría.' }
  }

  if (!caller.isSuperAdmin && caller.institutionId !== params.institutionId) {
    return { success: false, error: 'Sin acceso a esta institución.' }
  }

  const admin = getAdminSupabase()
  const { data: instRow, error: fetchErr } = await admin
    .from('institutions')
    .select('id, settings_json')
    .eq('id', params.institutionId)
    .single()

  if (fetchErr || !instRow) {
    return { success: false, error: 'Institución no encontrada.' }
  }

  const seenIds = new Set<string>()
  const sanitizedAreas: AuditArea[] = []
  for (const raw of params.areas || []) {
    const name = String(raw?.name || '').trim()
    if (!name) continue
    let id = String(raw?.id || '').trim() || slugifyAuditAreaId(name)
    let suffix = 2
    while (seenIds.has(id)) {
      id = `${slugifyAuditAreaId(name)}_${suffix++}`
    }
    seenIds.add(id)
    sanitizedAreas.push({
      id,
      name,
      active: typeof raw.active === 'boolean' ? raw.active : true,
      memberIds: Array.isArray(raw.memberIds) ? Array.from(new Set(raw.memberIds.map(String).filter(Boolean))) : [],
    })
  }

  const currentSettings =
    instRow.settings_json && typeof instRow.settings_json === 'object' ? instRow.settings_json : {}

  const nextSettings = {
    ...currentSettings,
    audit_areas: sanitizedAreas,
  }

  const { error: updateErr } = await admin
    .from('institutions')
    .update({ settings_json: nextSettings })
    .eq('id', instRow.id)

  if (updateErr) {
    console.error('saveInstitutionAuditAreas error:', updateErr)
    return { success: false, error: 'No se pudieron guardar las áreas de auditoría.' }
  }

  revalidatePath('/admin/audit')
  revalidatePath('/admin/requests')
  revalidatePath('/admin/settings')

  return { success: true, areas: sanitizedAreas }
}

/**
 * Asigna una solicitud a un ÁREA responsable (UCI, Urgencias, Admisiones, Hospitalización 2° Piso, etc.)
 * y opcionalmente aplica la curaduría de documentos confirmados por Gestión Documental
 * para que el Auditor vea únicamente los documentos que realmente requiere el paciente.
 */
export async function assignRequestToAuditArea(params: {
  requestId: string
  areaId: string
  selectedDocuments?: string[]
  notes?: string
}) {
  const caller = await getCallerAuthContext()
  if (!caller) return { success: false, error: 'Sesión no válida.' }

  if (!caller.hasPerm('audit.assign') && !caller.hasPerm('requests.edit') && !caller.hasPerm('documental.deliver')) {
    return { success: false, error: 'No tienes permisos para asignar solicitudes a Auditoría.' }
  }

  if (!params.areaId) {
    return { success: false, error: 'Debes seleccionar el Área responsable.' }
  }

  const admin = getAdminSupabase()
  const { data: reqRow } = await admin
    .from('requests')
    .select('id, institution_id, status, radicado, patient_data_json')
    .eq('id', params.requestId)
    .single()

  if (!reqRow) return { success: false, error: 'Solicitud no encontrada.' }
  if (!caller.isSuperAdmin && caller.institutionId !== reqRow.institution_id) {
    return { success: false, error: 'Sin acceso a esta institución.' }
  }

  const { data: instRow } = await admin
    .from('institutions')
    .select('settings_json')
    .eq('id', reqRow.institution_id)
    .single()

  const areas = resolveInstitutionAuditAreas((instRow as any)?.settings_json)
  const targetArea = areas.find(a => a.id === params.areaId && a.active)
  if (!targetArea) {
    return { success: false, error: 'El área seleccionada no existe o se encuentra inactiva.' }
  }

  const nowIso = new Date().toISOString()
  const currentJson =
    reqRow.patient_data_json && typeof reqRow.patient_data_json === 'object'
      ? { ...(reqRow.patient_data_json as Record<string, any>) }
      : {}

  const historyLines: string[] = []
  if (params.notes?.trim()) {
    historyLines.push(`Nota de remisión: ${params.notes.trim()}`)
  }

  // Aplicar curaduría de documentos si Gestión Documental los ajustó al asignar
  if (Array.isArray(params.selectedDocuments)) {
    const existingDocs = extractRequestedDocuments(currentJson)
    if (params.selectedDocuments.filter(s => String(s || '').trim()).length === 0 && existingDocs.length > 0) {
      return {
        success: false,
        error: 'Debes mantener marcado al menos un documento clínico para enviar a Auditoría.',
      }
    }

    const curated = applyDocumentCuration({
      existingItems: existingDocs,
      selectedLabels: params.selectedDocuments,
      curatedById: caller.userId,
      curatedByName: caller.fullName,
      nowIso,
    })

    if (curated.items.length > 0) {
      currentJson[REQUESTED_DOCUMENTS_JSON_KEY] = curated.items
      currentJson[DOCUMENTS_CURATION_META_JSON_KEY] = curated.meta

      if (curated.confirmedLabels.length > 0) {
        historyLines.push(`Documentos solicitados al área: ${curated.confirmedLabels.join(', ')}`)
      }
      if (curated.excludedLabels.length > 0) {
        historyLines.push(`Descartados por Gestión Documental (no aplican): ${curated.excludedLabels.join(', ')}`)
      }
      if (curated.addedLabels.length > 0) {
        historyLines.push(`Agregados por Gestión Documental: ${curated.addedLabels.join(', ')}`)
      }
    }
  }

  const areaAssignment: AuditAreaAssignment = {
    areaId: targetArea.id,
    areaName: targetArea.name,
    assignedAt: nowIso,
    assignedById: caller.userId,
    assignedByName: caller.fullName,
    takenById: null,
    takenByName: null,
    takenAt: null,
    notes: params.notes?.trim() || null,
  }
  currentJson[AUDIT_ASSIGNMENT_JSON_KEY] = areaAssignment

  const nextStatus =
    reqRow.status === 'partial_delivery'
      ? 'partial_delivery'
      : reqRow.status === 'received' || reqRow.status === 'responded' || reqRow.status === 'closed'
      ? 'processing'
      : reqRow.status

  const { error: updateErr } = await admin
    .from('requests')
    .update({
      audit_status: 'in_audit',
      assigned_auditor_id: null,
      audit_assigned_at: nowIso,
      audit_decided_at: null,
      audit_decision_notes: null,
      audit_authorized_scope: null,
      patient_data_json: currentJson,
      status: nextStatus,
      ...(nextStatus !== 'partial_delivery' ? { delivered_at: null } : {}),
      updated_at: nowIso,
    })
    .eq('id', reqRow.id)

  if (updateErr) {
    console.error('assignRequestToAuditArea error:', updateErr)
    return {
      success: false,
      error: 'No se pudo asignar la solicitud al área seleccionada.',
    }
  }

  await admin.from('request_history').insert({
    request_id: reqRow.id,
    action: `Asignada a Área de Auditoría: ${targetArea.name}`,
    from_status: reqRow.status,
    to_status: nextStatus,
    user_id: caller.userId,
    comment:
      historyLines.join('\n') ||
      `Remitida al área ${targetArea.name} por ${caller.fullName} para toma y dictamen de auditoría.`,
  })

  revalidatePath(`/admin/requests/${reqRow.id}`)
  revalidatePath('/admin/requests')
  revalidatePath('/admin/audit')
  revalidatePath('/admin/reports')

  return { success: true }
}

/**
 * Permite a Gestión Documental modificar los documentos seleccionados por el paciente
 * (desmarcar documentos que no existen o agregar faltantes) en cualquier momento,
 * preservando intacta la selección original del paciente para auditoría legal.
 */
export async function updateRequestDocumentsCuration(params: {
  requestId: string
  selectedDocuments: string[]
  notes?: string
}) {
  const caller = await getCallerAuthContext()
  if (!caller) return { success: false, error: 'Sesión no válida.' }

  if (!caller.hasPerm('audit.assign') && !caller.hasPerm('requests.edit') && !caller.hasPerm('documental.deliver')) {
    return { success: false, error: 'No tienes permisos para modificar los documentos solicitados.' }
  }

  const cleanList = (params.selectedDocuments || []).map(s => String(s || '').trim()).filter(Boolean)
  if (cleanList.length === 0) {
    return { success: false, error: 'Debes seleccionar al menos un documento clínico.' }
  }

  const admin = getAdminSupabase()
  const { data: reqRow } = await admin
    .from('requests')
    .select('id, institution_id, status, patient_data_json')
    .eq('id', params.requestId)
    .single()

  if (!reqRow) return { success: false, error: 'Solicitud no encontrada.' }
  if (!caller.isSuperAdmin && caller.institutionId !== reqRow.institution_id) {
    return { success: false, error: 'Sin acceso a esta institución.' }
  }

  const nowIso = new Date().toISOString()
  const currentJson =
    reqRow.patient_data_json && typeof reqRow.patient_data_json === 'object'
      ? { ...(reqRow.patient_data_json as Record<string, any>) }
      : {}

  const existingDocs = extractRequestedDocuments(currentJson)
  const curated = applyDocumentCuration({
    existingItems: existingDocs,
    selectedLabels: cleanList,
    curatedById: caller.userId,
    curatedByName: caller.fullName,
    nowIso,
  })

  currentJson[REQUESTED_DOCUMENTS_JSON_KEY] = curated.items
  currentJson[DOCUMENTS_CURATION_META_JSON_KEY] = curated.meta

  const { error: updateErr } = await admin
    .from('requests')
    .update({
      patient_data_json: currentJson,
      updated_at: nowIso,
    })
    .eq('id', reqRow.id)

  if (updateErr) {
    console.error('updateRequestDocumentsCuration error:', updateErr)
    return { success: false, error: 'No se pudieron actualizar los documentos solicitados.' }
  }

  const lines: string[] = [
    `Documentos confirmados para auditoría: ${curated.confirmedLabels.join(', ')}`,
  ]
  if (curated.excludedLabels.length > 0) {
    lines.push(`Descartados (no aplican): ${curated.excludedLabels.join(', ')}`)
  }
  if (curated.addedLabels.length > 0) {
    lines.push(`Agregados por Gestión Documental: ${curated.addedLabels.join(', ')}`)
  }
  if (params.notes?.trim()) {
    lines.push(`Observación: ${params.notes.trim()}`)
  }

  await admin.from('request_history').insert({
    request_id: reqRow.id,
    action: 'Documentos clínicos ajustados por Gestión Documental',
    from_status: reqRow.status,
    to_status: reqRow.status,
    user_id: caller.userId,
    comment: lines.join('\n'),
  })

  revalidatePath(`/admin/requests/${reqRow.id}`)
  revalidatePath('/admin/requests')
  revalidatePath('/admin/audit')

  return { success: true }
}

/**
 * Permite a un Auditor del área TOMAR la solicitud asignada a un Área Clínica,
 * dejando registrado su usuario exacto en `assigned_auditor_id`, `_audit_assignment`
 * y en el historial (`request_history`).
 */
export async function claimAuditRequest(params: { requestId: string }) {
  const caller = await getCallerAuthContext()
  if (!caller) return { success: false, error: 'Sesión no válida.' }

  const canAudit =
    caller.hasPerm('audit.decide') ||
    caller.roleName === 'Auditor' ||
    caller.isSuperAdmin ||
    caller.isInstAdmin

  if (!canAudit) {
    return { success: false, error: 'No tienes permisos de Auditoría para tomar esta solicitud.' }
  }

  const admin = getAdminSupabase()
  const { data: reqRow } = await admin
    .from('requests')
    .select('id, institution_id, status, audit_status, assigned_auditor_id, patient_data_json')
    .eq('id', params.requestId)
    .single()

  if (!reqRow) return { success: false, error: 'Solicitud no encontrada.' }
  if (!caller.isSuperAdmin && caller.institutionId !== reqRow.institution_id) {
    return { success: false, error: 'Sin acceso a esta institución.' }
  }

  if (reqRow.assigned_auditor_id === caller.userId) {
    return { success: true, alreadyClaimedByMe: true }
  }

  const nowIso = new Date().toISOString()
  const currentJson =
    reqRow.patient_data_json && typeof reqRow.patient_data_json === 'object'
      ? { ...(reqRow.patient_data_json as Record<string, any>) }
      : {}

  const existingArea = extractAuditAreaAssignment(currentJson)
  const prevAuditorName = existingArea?.takenByName || null

  if (existingArea) {
    currentJson[AUDIT_ASSIGNMENT_JSON_KEY] = {
      ...existingArea,
      takenById: caller.userId,
      takenByName: caller.fullName,
      takenAt: nowIso,
    }
  }

  const currentAuditStatus = normalizeAuditStatus(reqRow.audit_status)
  const nextAuditStatus =
    currentAuditStatus === 'not_required' || currentAuditStatus === 'pending_assignment'
      ? 'in_audit'
      : currentAuditStatus
  const nextStatus = reqRow.status === 'received' ? 'processing' : reqRow.status

  const { error: updateErr } = await admin
    .from('requests')
    .update({
      assigned_auditor_id: caller.userId,
      audit_status: nextAuditStatus,
      status: nextStatus,
      patient_data_json: currentJson,
      updated_at: nowIso,
    })
    .eq('id', reqRow.id)

  if (updateErr) {
    console.error('claimAuditRequest error:', updateErr)
    return { success: false, error: 'No se pudo tomar la solicitud.' }
  }

  const areaTag = existingArea?.areaName ? ` · Área: ${existingArea.areaName}` : ''
  const commentText = prevAuditorName
    ? `Relevo de auditoría (anterior: ${prevAuditorName}). ${caller.fullName} asumió la revisión${existingArea?.areaName ? ` del área ${existingArea.areaName}` : ''}.`
    : `${caller.fullName} tomó la solicitud${existingArea?.areaName ? ` asignada al área ${existingArea.areaName}` : ''} para revisión y dictamen.`

  await admin.from('request_history').insert({
    request_id: reqRow.id,
    action: `Solicitud tomada por Auditor (${caller.fullName})${areaTag}`,
    from_status: reqRow.status,
    to_status: nextStatus,
    user_id: caller.userId,
    comment: commentText,
  })

  revalidatePath(`/admin/requests/${reqRow.id}`)
  revalidatePath('/admin/requests')
  revalidatePath('/admin/audit')
  revalidatePath('/admin/reports')

  return { success: true }
}

/**
 * Asignación directa a un Auditor específico (retrocompatible para instituciones sin áreas
 * configuradas, con soporte opcional de curaduría de documentos).
 */
export async function assignRequestToAuditor(params: {
  requestId: string
  auditorId: string
  selectedDocuments?: string[]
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
      .select('id, institution_id, status, radicado, patient_data_json')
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

  const currentJson =
    reqRow.patient_data_json && typeof reqRow.patient_data_json === 'object'
      ? { ...(reqRow.patient_data_json as Record<string, any>) }
      : {}
  const historyLines: string[] = []
  if (params.notes?.trim()) historyLines.push(params.notes.trim())

  if (Array.isArray(params.selectedDocuments)) {
    const existingDocs = extractRequestedDocuments(currentJson)
    if (params.selectedDocuments.filter(s => String(s || '').trim()).length === 0 && existingDocs.length > 0) {
      return {
        success: false,
        error: 'Debes mantener marcado al menos un documento clínico para enviar a Auditoría.',
      }
    }
    const curated = applyDocumentCuration({
      existingItems: existingDocs,
      selectedLabels: params.selectedDocuments,
      curatedById: caller.userId,
      curatedByName: caller.fullName,
      nowIso,
    })
    if (curated.items.length > 0) {
      currentJson[REQUESTED_DOCUMENTS_JSON_KEY] = curated.items
      currentJson[DOCUMENTS_CURATION_META_JSON_KEY] = curated.meta
      if (curated.confirmedLabels.length > 0) {
        historyLines.push(`Documentos a auditar: ${curated.confirmedLabels.join(', ')}`)
      }
      if (curated.excludedLabels.length > 0) {
        historyLines.push(`Descartados por Gestión Documental: ${curated.excludedLabels.join(', ')}`)
      }
    }
  }

  const { error: updateErr } = await admin
    .from('requests')
    .update({
      audit_status: 'in_audit',
      assigned_auditor_id: auditorRow.id,
      audit_assigned_at: nowIso,
      audit_decided_at: null,
      audit_decision_notes: null,
      audit_authorized_scope: null,
      patient_data_json: currentJson,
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
    comment: historyLines.join('\n') || `Remitida a ${auditorName} para revisión y autorización de entrega.`,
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
 * por Área (ej. UCI / Urgencias) o a un Auditor específico.
 */
export async function returnRequestToAuditor(params: {
  requestId: string
  areaId?: string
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
    .select('id, institution_id, status, radicado, audit_status, assigned_auditor_id, audit_return_count, patient_data_json')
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

  const nowIso = new Date().toISOString()
  const currentJson =
    reqRow.patient_data_json && typeof reqRow.patient_data_json === 'object'
      ? { ...(reqRow.patient_data_json as Record<string, any>) }
      : {}
  const prevAuditStatus = normalizeAuditStatus(reqRow.audit_status)
  const prevAuditLabel = AUDIT_STATUS_META[prevAuditStatus].label
  const nextStatus = reqRow.status === 'partial_delivery' ? 'partial_delivery' : 'processing'

  // Modo 1: Devolución por Área Clínica
  if (params.areaId) {
    const { data: instRow } = await admin
      .from('institutions')
      .select('settings_json')
      .eq('id', reqRow.institution_id)
      .single()
    const areas = resolveInstitutionAuditAreas((instRow as any)?.settings_json)
    const targetArea = areas.find(a => a.id === params.areaId && a.active)
    if (!targetArea) {
      return { success: false, error: 'El área seleccionada para devolución no existe o está inactiva.' }
    }

    currentJson[AUDIT_ASSIGNMENT_JSON_KEY] = {
      areaId: targetArea.id,
      areaName: targetArea.name,
      assignedAt: nowIso,
      assignedById: caller.userId,
      assignedByName: caller.fullName,
      takenById: null,
      takenByName: null,
      takenAt: null,
      notes: trimmedReason,
    } satisfies AuditAreaAssignment

    const { error: updateErr } = await admin
      .from('requests')
      .update({
        audit_status: 'returned_to_audit',
        assigned_auditor_id: null,
        audit_assigned_at: nowIso,
        audit_decided_at: null,
        audit_return_reason: trimmedReason,
        audit_returned_at: nowIso,
        audit_returned_by: caller.userId,
        audit_return_count: Number(reqRow.audit_return_count || 0) + 1,
        audit_previous_status: prevAuditStatus,
        patient_data_json: currentJson,
        status: nextStatus,
        ...(nextStatus !== 'partial_delivery' ? { delivered_at: null } : {}),
        updated_at: nowIso,
      })
      .eq('id', reqRow.id)

    if (updateErr) {
      console.error('returnRequestToAuditor (area) error:', updateErr)
      return {
        success: false,
        error: 'No se pudo devolver el expediente al área de Auditoría.',
      }
    }

    await admin.from('request_history').insert({
      request_id: reqRow.id,
      action: `Devuelta a Auditoría por Gestión Documental (Área: ${targetArea.name})`,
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

  // Modo 2: Devolución a un Auditor específico (retrocompatible)
  const targetAuditorId = params.auditorId || reqRow.assigned_auditor_id
  if (!targetAuditorId) {
    return { success: false, error: 'Debes seleccionar el Área o Auditor al cual devolver el expediente.' }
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
    .select('id, institution_id, status, radicado, patient_email, assigned_auditor_id, patient_data_json')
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

  const currentJson =
    reqRow.patient_data_json && typeof reqRow.patient_data_json === 'object'
      ? { ...(reqRow.patient_data_json as Record<string, any>) }
      : {}
  const existingArea = extractAuditAreaAssignment(currentJson)
  if (existingArea) {
    currentJson[AUDIT_ASSIGNMENT_JSON_KEY] = {
      ...existingArea,
      takenById: caller.userId,
      takenByName: caller.fullName,
      takenAt: existingArea.takenAt || nowIso,
    }
  }

  const { error: updateErr } = await admin
    .from('requests')
    .update({
      audit_status: params.decision,
      // Registra SIEMPRE el usuario exacto del auditor que dictamina/toma la solicitud
      assigned_auditor_id: caller.userId,
      audit_decided_at: nowIso,
      audit_decision_notes: trimmedNotes || null,
      audit_authorized_scope: params.decision === 'approved_partial' ? trimmedScope : null,
      patient_data_json: currentJson,
      status: nextStatus,
      updated_at: nowIso,
    })
    .eq('id', reqRow.id)

  if (updateErr) {
    console.error('submitAuditDecision error:', updateErr)
    return { success: false, error: 'No se pudo registrar el dictamen de auditoría.' }
  }

  const meta = AUDIT_STATUS_META[params.decision]
  const areaSuffix = existingArea?.areaName ? ` · Área: ${existingArea.areaName}` : ''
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
    action: `Dictamen de Auditoría: ${meta.label}${areaSuffix}`,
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

/**
 * Regenera el PDF Oficial Legal (formato controlado ISO/SOGC con logotipo, ficha estructurada,
 * huella SHA-256 y código QR) para una solicitud ya radicada, recuperando la firma manuscrita
 * original desde MinIO S3 y conservando la fecha/hora exacta de radicación.
 */
export async function regenerateOfficialLegalPdf(params: { requestId: string }) {
  const caller = await getCallerAuthContext()
  if (!caller) return { success: false, error: 'Sesión no válida.' }

  if (isDedicatedAuditorView(caller.roleName, caller.permissions)) {
    return { success: false, error: 'Solo Gestión Documental o Administradores pueden regenerar el PDF oficial.' }
  }

  if (
    !caller.hasPerm('audit.assign') &&
    !caller.hasPerm('requests.edit') &&
    !caller.hasPerm('documental.deliver')
  ) {
    return { success: false, error: 'No tienes permisos para regenerar documentos legales.' }
  }

  const admin = getAdminSupabase()
  const { data: reqRow, error: reqErr } = await admin
    .from('requests')
    .select(
      'id, institution_id, radicado, type, status, canal, created_at, patient_document_type, patient_document_number, patient_email, patient_data_json, request_attachments(id, file_name, file_path, file_type)'
    )
    .eq('id', params.requestId)
    .single()

  if (reqErr || !reqRow) {
    return { success: false, error: 'Solicitud no encontrada.' }
  }

  if (!caller.isSuperAdmin && caller.institutionId !== reqRow.institution_id) {
    return { success: false, error: 'Sin acceso a esta institución.' }
  }

  const s3 = new S3Client({
    region: 'us-east-1',
    endpoint: process.env.MINIO_ENDPOINT,
    credentials: {
      accessKeyId: process.env.MINIO_ACCESS_KEY!,
      secretAccessKey: process.env.MINIO_SECRET_KEY!,
    },
    forcePathStyle: true,
  })
  const bucketName = process.env.MINIO_BUCKET_NAME!

  const allAttachments = Array.isArray((reqRow as any).request_attachments)
    ? ((reqRow as any).request_attachments as Array<{
        id: string
        file_name: string
        file_path: string
        file_type: string | null
      }>)
    : []

  // 1. Recuperar firma manuscrita original del solicitante almacenada en MinIO S3
  const signatures: Record<string, string> = {}
  const signatureAttachments = allAttachments.filter(att => {
    if (!att.file_path || att.file_path.includes('/admin/')) return false
    if (att.file_name?.startsWith('[Formato Oficial]')) return false
    const normName = (att.file_name || '')
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .toLowerCase()
    const isImg =
      (att.file_type || '').startsWith('image/') ||
      /\.(png|jpe?g)$/i.test(att.file_name || '')
    return isImg && (normName.includes('firma') || normName.includes('signature'))
  })

  for (const sigAtt of signatureAttachments) {
    try {
      const s3Res = await s3.send(new GetObjectCommand({ Bucket: bucketName, Key: sigAtt.file_path }))
      const bytes = await s3Res.Body?.transformToByteArray()
      if (!bytes || bytes.length < 24) continue
      const buf = Buffer.from(bytes)
      const info = inspectImageBuffer(buf)
      if (!info.format) continue
      const mime = info.format === 'JPEG' ? 'image/jpeg' : 'image/png'
      const labelMatch = sigAtt.file_name.match(/^\[([^\]]+)\]/)
      const sigLabel = labelMatch ? labelMatch[1].trim() : 'Firma Digital del Solicitante'
      signatures[sigLabel] = `data:${mime};base64,${buf.toString('base64')}`
    } catch (sigErr) {
      console.warn('Could not load signature from MinIO for PDF regeneration:', sigErr)
    }
  }

  // 2. Identificar formatos legales previos para reemplazarlos solo SI el nuevo genera con éxito
  const oldOfficialAttachments = allAttachments.filter(
    att => !att.file_path?.includes('/admin/') && (att.file_name || '').startsWith('[Formato Oficial]')
  )

  let appOrigin = process.env.NEXT_PUBLIC_APP_URL || ''
  try {
    const hdrs = await headers()
    const host = hdrs.get('x-forwarded-host') || hdrs.get('host')
    if (host) {
      const proto = hdrs.get('x-forwarded-proto') || (host.includes('localhost') || host.startsWith('127.') ? 'http' : 'https')
      appOrigin = `${proto}://${host}`
    }
  } catch { /* fallback to NEXT_PUBLIC_APP_URL */ }

  const pJson = (reqRow.patient_data_json || {}) as Record<string, any>
  const fullName = pJson.fullName || pJson['Nombre Completo'] || ''
  const phone = pJson.phone || pJson['Teléfono de Contacto'] || ''
  const canal: 'online' | 'presencial' = reqRow.canal === 'presencial' || pJson.canal === 'presencial' ? 'presencial' : 'online'

  const genRes = await generateLegalDocuments(
    reqRow.institution_id,
    reqRow.id,
    pJson,
    reqRow.type || 'Solicitud de Copia de Historia Clínica',
    {
      radicado: reqRow.radicado,
      documentType: reqRow.patient_document_type || '',
      documentNumber: reqRow.patient_document_number || '',
      email: reqRow.patient_email || '',
      phone: String(phone || ''),
      fullName: String(fullName || ''),
      canal,
      appOrigin,
      referenceDate: reqRow.created_at,
      signatures,
    }
  )

  if (!genRes || genRes.generatedCount === 0) {
    return {
      success: false,
      error: 'No se encontró ninguna plantilla legal coincidente para esta solicitud. Verifica tus Plantillas Legales.',
    }
  }

  // 3. Limpiar PDFs oficiales anteriores reemplazados para evitar duplicados
  if (oldOfficialAttachments.length > 0) {
    const oldIds = oldOfficialAttachments.map(a => a.id)
    await admin.from('request_attachments').delete().in('id', oldIds)
    for (const oldAtt of oldOfficialAttachments) {
      if (!oldAtt.file_path) continue
      try {
        await s3.send(new DeleteObjectCommand({ Bucket: bucketName, Key: oldAtt.file_path }))
      } catch { /* non-critical cleanup */ }
    }
  }

  await admin.from('request_history').insert({
    request_id: reqRow.id,
    action: 'PDF Oficial regenerado con formato ISO/SOGC',
    from_status: reqRow.status,
    to_status: reqRow.status,
    user_id: caller.userId,
    comment: `Formato legal actualizado por ${caller.fullName} (${genRes.generatedNames.join(', ')}) conservando fecha original de radicación y firma electrónica del solicitante.`,
  })

  revalidatePath(`/admin/requests/${reqRow.id}`)
  return { success: true, generatedNames: genRes.generatedNames }
}
