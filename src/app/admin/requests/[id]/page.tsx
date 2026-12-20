/* eslint-disable @typescript-eslint/no-explicit-any */
import { createClient } from '@/lib/supabase/server'
import { createClient as createAdminClient } from '@supabase/supabase-js'
import { Button } from '@/components/ui/button'
import { formatCO } from '@/lib/utils'
import { differenceInDays, startOfDay } from 'date-fns'
import {
  ArrowLeft,
  Send,
  User,
  Mail,
  Phone,
  FileText,
  Clock,
  CheckCircle2,
  AlertTriangle,
  Tag,
  Globe,
  ShieldCheck,
  Stethoscope,
  Building2,
  Calendar,
  MapPin,
  MessageCircle,
  ExternalLink,
  Flame,
} from 'lucide-react'
import Link from 'next/link'
import { headers } from 'next/headers'
import { revalidatePath } from 'next/cache'
import { sendStatusUpdateEmail, sendAppointmentConfirmationEmail, type SecureDeliveryEmailInfo } from '@/lib/brevo'
import { sendWhatsAppMessage, checkEvolutionConnection } from '@/lib/evolution'
import { getResponseTemplates } from '@/app/admin/settings/template-actions'
import { S3Client, GetObjectCommand, PutObjectCommand } from '@aws-sdk/client-s3'
import { getSignedUrl } from '@aws-sdk/s3-request-presigner'
import { StatusManagementForm } from '@/components/admin/status-management-form'
import { RequestAttachmentsViewer } from '@/components/admin/request-attachments-viewer'
import { RegenerateLegalPdfButton } from '@/components/admin/regenerate-legal-pdf-button'
import { ClinicalAuditPanel, type AuditorCandidate } from '@/components/admin/clinical-audit-panel'
import { RequestedDocumentsCard } from '@/components/admin/requested-documents-card'
import { CopyButton } from '@/components/admin/copy-button'
import { getBranches } from '@/app/admin/requests/branches-actions'
import { resolveInstitutionModules, resolveModuleSettings } from '@/lib/modules'
import {
  normalizeAuditStatus,
  evaluateHybridDelivery,
  validateDocumentalDelivery,
  isClinicalHistoryAuditTarget,
  isDedicatedAuditorView,
  filterEligibleAuditors,
  normalizeDeliveryChannel,
  detectLatestDeliveryChannel,
  DELIVERY_CHANNEL_META,
  formatBytes,
  type DeliveryFileDescriptor,
  type DeliveryLinkRecord,
} from '@/lib/clinical-audit'
import { createSecureDeliveryLink, downloadMinioObjectBuffer } from '@/lib/delivery-links'
import {
  DEFAULT_CLINICAL_DOCUMENT_OPTIONS,
  extractDocumentCurationMeta,
  extractRequestedDocuments,
  isRequestedDocumentsLabelKey,
} from '@/lib/requested-documents'
import { extractAuditAreaAssignment, resolveInstitutionAuditAreas } from '@/lib/audit-areas'
import { parseTemplate } from '@/lib/form-template'

// ── Helpers ───────────────────────────────────────────────────────────────────

// Campos técnicos o ya mostrados en bloques dedicados (no repetir como texto plano)
const EXCLUDED_DYNAMIC_KEYS = new Set([
  'fullName',
  'phone',
  'documentType',
  'documentNumber',
  'email',
  'requestType',
  'institutionId',
  'privacy_policy',
  'canal',
  'Tipo de Solicitud',
  'Entidad / EPS',
  'Detalle de la Solicitud',
])

const STATUS_MAP: Record<string, { label: string; color: string; dotColor: string; icon: any }> = {
  received:         { label: 'Recibida',        color: 'bg-blue-100 text-blue-800 border-blue-200',          dotColor: 'bg-blue-500',    icon: Clock },
  processing:       { label: 'En Trámite',      color: 'bg-amber-100 text-amber-800 border-amber-200',       dotColor: 'bg-amber-500',   icon: AlertTriangle },
  partial_delivery: { label: 'Entrega Parcial', color: 'bg-orange-100 text-orange-800 border-orange-300',    dotColor: 'bg-orange-500',  icon: Clock },
  responded:        { label: 'Respondida',      color: 'bg-teal-100 text-teal-800 border-teal-200',          dotColor: 'bg-teal-500',    icon: Send },
  closed:           { label: 'Cerrada',         color: 'bg-emerald-100 text-emerald-800 border-emerald-200', dotColor: 'bg-emerald-500', icon: CheckCircle2 },
  escalated:        { label: 'Escalada',        color: 'bg-red-100 text-red-800 border-red-200',             dotColor: 'bg-red-500',     icon: AlertTriangle },
}

function FieldValue({ label, value }: { label: string; value: string }) {
  if (!value) return null
  return (
    <div className="space-y-1">
      <p className="text-[11px] font-semibold text-slate-400 uppercase tracking-wider">{label}</p>
      <p className="text-sm font-medium text-slate-800 break-words">{value || '—'}</p>
    </div>
  )
}

// ── Page ──────────────────────────────────────────────────────────────────────

export default async function RequestDetailPage({ params }: { params: { id: string } }) {
  const supabaseAdmin = createAdminClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.SUPABASE_SERVICE_ROLE_KEY!
  )

  // Fetch request with related data using the Admin client to bypass RLS restrictions on attachments
  const { data: requestRaw, error } = await supabaseAdmin
    .from('requests')
    .select('*, request_history(*), request_attachments(*)')
    .eq('id', params.id)
    .single()

  if (error || !requestRaw) {
    return (
      <div className="p-8 text-center">
        <AlertTriangle className="h-12 w-12 text-red-400 mx-auto mb-3" />
        <p className="text-lg font-semibold text-slate-700">Solicitud no encontrada</p>
        <Link href="/admin/requests" className="text-teal-600 text-sm hover:underline mt-2 block">← Volver a solicitudes</Link>
      </div>
    )
  }

  // Parallel fetches: users map, templates, institution, catalogs, branches, and associated appointments
  const [usersRes, templates, institutionResult, specialtiesRes, doctorsRes, branches, appointmentsRes] = await Promise.all([
    supabaseAdmin.from('users').select('id, full_name'),
    getResponseTemplates(),
    supabaseAdmin.from('institutions').select('name, logo_url, colors, evolution_connected, evolution_instance_name, settings_json').eq('id', requestRaw.institution_id).single(),
    supabaseAdmin.from('specialties').select('*').eq('institution_id', requestRaw.institution_id).eq('active', true),
    supabaseAdmin.from('doctors').select('*').eq('institution_id', requestRaw.institution_id).eq('active', true),
    getBranches(),
    supabaseAdmin
      .from('appointments')
      .select('id, appointment_date, appointment_time, doctor_name, specialty, branch_name, attended, cancelled, cancellation_reason, rescheduled, rescheduled_reason, created_at')
      .eq('request_id', requestRaw.id)
      .order('created_at', { ascending: false }),
  ])

  const userMap = (usersRes.data || []).reduce((acc, u) => ({ ...acc, [u.id]: u.full_name }), {} as Record<string, string>)
  const instModules = resolveInstitutionModules((institutionResult.data as any)?.settings_json)
  const instModuleSettings = resolveModuleSettings((institutionResult.data as any)?.settings_json)
  const currentAuditStatus = normalizeAuditStatus((requestRaw as any).audit_status)

  // En instituciones mixtas Suite Completa (ej. ODIECO: Citas + HC), el bloqueo de Auditoría HC
  // aplica únicamente a solicitudes de Historia Clínica (las citas médicas siguen 100% ágiles).
  const rawJsonForAudit = (requestRaw.patient_data_json || {}) as Record<string, any>
  const rawServiceForAudit =
    rawJsonForAudit['Tipo de Solicitud'] || rawJsonForAudit['Tipo de Cita'] || rawJsonForAudit['Servicio'] || null
  const isClinicalAuditTarget =
    instModules.clinical_history_audit &&
    isClinicalHistoryAuditTarget({
      appointmentsModuleEnabled: instModules.appointments,
      type: requestRaw.type,
      service: rawServiceForAudit,
      auditStatus: currentAuditStatus,
      assignedAuditorId: (requestRaw as any).assigned_auditor_id || null,
      directDeliveryWithoutAudit: Boolean((requestRaw as any).direct_delivery_without_audit),
      status: requestRaw.status,
    })

  // Datos exclusivos de Auditoría HC y Enlaces Seguros (solo si el módulo está activo — 0 consultas extra para ODIECO)
  let auditorCandidates: AuditorCandidate[] = []
  let deliveryLinks: DeliveryLinkRecord[] = []
  let canAssignAudit = false
  let canDecideAudit = false
  let isAuditorOnlyView = false
  let currentAuthUserId: string | null = null
  let documentCatalogOptions: string[] = [...DEFAULT_CLINICAL_DOCUMENT_OPTIONS]
  let appOrigin = process.env.NEXT_PUBLIC_APP_URL || 'https://salud360.sinuhub.com'

  const institutionAuditAreas = resolveInstitutionAuditAreas((institutionResult.data as any)?.settings_json)

  if (instModules.clinical_history_audit || instModules.hybrid_delivery) {
    try {
      const hdrs = await headers()
      const host = hdrs.get('host')
      if (host) {
        const proto = host.includes('localhost') || host.startsWith('127.') ? 'http' : 'https'
        appOrigin = `${proto}://${host}`
      }
    } catch { /* fallback to NEXT_PUBLIC_APP_URL */ }

    const sbUser = await createClient()
    const { data: { user: authUser } } = await sbUser.auth.getUser()
    currentAuthUserId = authUser?.id || null

    const [callerProfileRes, instUsersRes, linksRes, formTplRes] = await Promise.all([
      authUser
        ? supabaseAdmin.from('users').select('id, roles(name, permissions)').eq('id', authUser.id).single()
        : Promise.resolve({ data: null }),
      instModules.clinical_history_audit
        ? supabaseAdmin
            .from('users')
            .select('id, full_name, email, active, roles(name, permissions)')
            .eq('institution_id', requestRaw.institution_id)
            .eq('active', true)
            .order('full_name')
        : Promise.resolve({ data: [] }),
      supabaseAdmin
        .from('request_delivery_links')
        .select('*')
        .eq('request_id', requestRaw.id)
        .order('created_at', { ascending: false }),
      supabaseAdmin
        .from('form_templates')
        .select('fields_json')
        .eq('institution_id', requestRaw.institution_id)
        .single(),
    ])

    if (formTplRes.data?.fields_json) {
      const parsedTpl = parseTemplate(formTplRes.data.fields_json)
      const mainChk = parsedTpl.fields.find(f => f.type === 'checkbox_group' && Array.isArray(f.options))
      const rtChk = parsedTpl.requestTypes
        .flatMap(rt => rt.conditionalFields || [])
        .find(cf => cf.type === 'checkbox_group' && Array.isArray(cf.options))
      const foundOpts = (mainChk?.options || rtChk?.options || []).map(o => o.trim()).filter(Boolean)
      if (foundOpts.length > 0) {
        documentCatalogOptions = foundOpts
      }
    }

    const callerRoleName = (callerProfileRes.data as any)?.roles?.name || ''
    const callerPerms: string[] = (callerProfileRes.data as any)?.roles?.permissions || []
    const isAdminCaller = callerRoleName === 'Super Admin' || callerRoleName === 'Admin Institución' || callerPerms.includes('*')
    isAuditorOnlyView = isDedicatedAuditorView(callerRoleName, callerPerms)
    canAssignAudit = isAdminCaller || callerPerms.includes('audit.assign') || callerPerms.includes('requests.edit') || callerPerms.includes('documental.deliver')
    canDecideAudit =
      isAdminCaller ||
      callerPerms.includes('audit.decide') ||
      callerRoleName === 'Auditor' ||
      (Boolean(authUser?.id) && (requestRaw as any).assigned_auditor_id === authUser?.id)

    auditorCandidates = filterEligibleAuditors((instUsersRes.data || []) as any[])

    if (!linksRes.error && Array.isArray(linksRes.data)) {
      deliveryLinks = linksRes.data as DeliveryLinkRecord[]
    }
  }

  const request = {
    ...requestRaw,
    request_history: (requestRaw.request_history || []).map((h: any) => ({
      ...h,
      users: h.user_id && userMap[h.user_id] ? { full_name: userMap[h.user_id] } : null
    }))
  }

  // Setup S3 Client for Minio
  const s3 = new S3Client({
    region: 'us-east-1',
    endpoint: process.env.MINIO_ENDPOINT,
    credentials: {
      accessKeyId: process.env.MINIO_ACCESS_KEY!,
      secretAccessKey: process.env.MINIO_SECRET_KEY!
    },
    forcePathStyle: true
  })
  const bucketName = process.env.MINIO_BUCKET_NAME!

  // Generate signed URLs from MinIO (skip patient attachments for dedicated Auditor view for privacy & performance)
  const attachmentsToSign = isAuditorOnlyView
    ? (request.request_attachments || []).filter((att: any) => String(att.file_path || '').includes('/admin/'))
    : (request.request_attachments || [])

  const attachmentsWithUrls = await Promise.all(
    attachmentsToSign.map(async (att: any) => {
      try {
        const isPdf = att.file_type === 'application/pdf' || att.file_name?.toLowerCase().endsWith('.pdf')
        const url = await getSignedUrl(s3, new GetObjectCommand({
          Bucket: bucketName,
          Key: att.file_path,
          ResponseContentDisposition: 'inline',
          ...(isPdf ? { ResponseContentType: 'application/pdf' } : att.file_type ? { ResponseContentType: att.file_type } : {}),
        }), { expiresIn: 3600 })
        return { ...att, signedUrl: url }
      } catch (e) {
        console.error('Error signing URL from Minio:', e)
        return { ...att, signedUrl: null }
      }
    })
  )

  // Extract structured fields from patient_data_json
  const json = request.patient_data_json || {}
  const fullName        = json.fullName || json['Nombre Completo'] || '—'
  const phone           = json.phone || json.celular || json.telefono || '—'
  const cleanPhone      = phone !== '—' ? String(phone).replace(/\D/g, '') : ''
  const servicio        = json['Tipo de Solicitud'] || json['Tipo de Cita'] || json['Servicio'] || null
  const eps             = json['Entidad / EPS'] || json['entidad_eps'] || json['eps'] || null
  const detailText      = json['Detalle de la Solicitud'] || json['detalle'] || null
  const privacyAccepted = json['privacy_policy'] === 'on' || json['privacy_policy'] === true
  const canal           = (request.canal === 'presencial' || json['canal'] === 'presencial') ? 'presencial' : 'online'

  const requestedDocuments = extractRequestedDocuments(json)
  const documentsCurationMeta = extractDocumentCurationMeta(json)
  const areaAssignment = extractAuditAreaAssignment(json)

  const otherDynamicFields = Object.entries(json).filter(([key, val]) => {
    if (key.startsWith('_')) return false
    if (EXCLUDED_DYNAMIC_KEYS.has(key)) return false
    if (requestedDocuments.length > 0 && isRequestedDocumentsLabelKey(key)) return false
    if (val === null || val === undefined || typeof val === 'object') return false
    const strVal = String(val).trim()
    if (strVal === '') return false
    // En vista limpia de Auditor, ocultar placeholders de firma adjunta (no ve adjuntos del paciente)
    if (isAuditorOnlyView && strVal.includes('[Firma adjunta')) return false
    return true
  })

  // SLA / waiting days calculation for open requests
  const isPendingStatus = ['received', 'processing', 'partial_delivery', 'escalated'].includes(request.status)
  const daysOpen = Math.max(0, differenceInDays(startOfDay(new Date()), startOfDay(new Date(request.created_at))))

  const statusInfo = STATUS_MAP[request.status] || {
    label: request.status,
    color: 'bg-slate-100 text-slate-700 border-slate-200',
    dotColor: 'bg-slate-400',
    icon: Tag,
  }
  const StatusIcon = statusInfo.icon

  const patientAttachments = attachmentsWithUrls.filter((a: any) => !a.file_path.includes('/admin/'))
  const adminAttachments   = attachmentsWithUrls.filter((a: any) =>  a.file_path.includes('/admin/'))
  const associatedAppts    = appointmentsRes.data || []

  const institutionName = institutionResult.data?.name || 'Salud360'
  const specialties     = specialtiesRes.data || []
  const doctors         = doctorsRes.data || []

  // Server Action
  async function updateStatus(formData: FormData): Promise<{ success?: boolean; error?: string } | void> {
    'use server'
    const newStatus           = formData.get('status') as string
    const comment             = formData.get('comment') as string
    const fileEntries         = formData.getAll('attachments') as File[]
    const validFiles          = fileEntries.filter(f => f.size > 0)
    const preUploadedRaw      = (formData.get('pre_uploaded_attachments') as string) || ''
    const directWithoutAudit  = formData.get('direct_without_audit') === 'true'
    const directDeliveryReason = ((formData.get('direct_delivery_reason') as string) || '').trim()
    const pendingDocumentsNotes = ((formData.get('pending_documents_notes') as string) || '').trim()
    const deliveryChannel     = normalizeDeliveryChannel(formData.get('delivery_channel') as string)
    const externalDeliveryNotes = ((formData.get('external_delivery_notes') as string) || '').trim()
    const apptDate            = formData.get('appt_date') as string
    const apptTime            = formData.get('appt_time') as string
    const apptDoctor          = formData.get('appt_doctor') as string
    const apptSpecialty       = formData.get('appt_specialty') as string
    const apptBranchName      = formData.get('appt_branch_name') as string

    let preUploadedFiles: DeliveryFileDescriptor[] = []
    if (preUploadedRaw) {
      try {
        const parsed = JSON.parse(preUploadedRaw)
        if (Array.isArray(parsed)) preUploadedFiles = parsed
      } catch {
        return { success: false, error: 'Metadatos de archivos pre-cargados inválidos.' }
      }
    }

    const totalUploadedCount = validFiles.length + preUploadedFiles.length

    // Doble validación en servidor de la regla dual de Auditoría HC / Gestión Documental
    const deliveryValidation = validateDocumentalDelivery({
      auditModuleEnabled: isClinicalAuditTarget,
      auditStatus: currentAuditStatus,
      newStatus,
      hasAttachments: totalUploadedCount > 0,
      directWithoutAudit,
      directReason: directDeliveryReason,
      pendingDocumentsNotes,
      deliveryChannel,
      externalDeliveryNotes,
    })

    if (!deliveryValidation.allowed) {
      return { success: false, error: deliveryValidation.error }
    }

    const CUPS_MAP: Record<string, string> = {
      'Cirugia':         '890222',
      'Cirugía':         '890222',
      'Endodoncia':      '890218',
      'Odontopediatría': '890220',
      'Odontopediatria': '890220',
      'Rehabilitación':  '890224',
      'Rehabilitacion':  '890224',
      'Primera Vez':     '890203',
      'Periodoncia':     '890221',
      'Ortodoncia':      '890223',
      'Prótesis':        '',
      'Protesis':        '',
    }
    const codigoCups = apptSpecialty ? (CUPS_MAP[apptSpecialty] ?? '') : ''

    const sbAdm = createAdminClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.SUPABASE_SERVICE_ROLE_KEY!)
    const sbRLS = await createClient()
    const { data: { user } } = await sbRLS.auth.getUser()

    // Protección en servidor: un Auditor puro no puede despachar entregas ni modificar el estado de Gestión Documental
    if (user?.id) {
      const { data: actorProfile } = await sbAdm
        .from('users')
        .select('roles(name, permissions)')
        .eq('id', user.id)
        .single()
      const actorRoleRaw = (actorProfile as any)?.roles
      const actorRole = Array.isArray(actorRoleRaw) ? actorRoleRaw[0] : actorRoleRaw
      if (isDedicatedAuditorView(actorRole?.name, actorRole?.permissions)) {
        return {
          success: false,
          error: 'Tu rol de Auditor solo registra dictámenes de auditoría; la gestión de estado y envío al paciente corresponde a Gestión Documental.',
        }
      }
    }

    const resendAttachments: Array<{ filename: string; content: Buffer }> = []
    const uploadedDescriptors: DeliveryFileDescriptor[] = []
    const inMemoryBuffers = new Map<string, Buffer>()

    // ── 1. Registrar archivos ya subidos directamente a MinIO (Entrega Híbrida / 10-100 MB) ─
    for (const pf of preUploadedFiles) {
      await sbAdm.from('request_attachments').insert({
        request_id: request.id,
        file_name: pf.fileName,
        file_path: pf.key,
        file_type: pf.fileType || 'application/pdf',
        file_size: pf.fileSize || 0,
      })
      uploadedDescriptors.push(pf)
    }

    // ── 2. Subir archivos recibidos vía FormData clásico (ODIECO / adjuntos livianos) ─
    if (validFiles.length > 0) {
      const s3Client = new S3Client({
        region: 'us-east-1',
        endpoint: process.env.MINIO_ENDPOINT,
        credentials: { accessKeyId: process.env.MINIO_ACCESS_KEY!, secretAccessKey: process.env.MINIO_SECRET_KEY! },
        forcePathStyle: true
      })
      for (const file of validFiles) {
        const ext        = file.name.split('.').pop()
        const safeName   = `${Math.random().toString(36).substring(7)}.${ext}`
        const uploadPath = `${request.institution_id}/${request.id}/admin/${safeName}`
        try {
          const buffer = Buffer.from(await file.arrayBuffer())
          await s3Client.send(new PutObjectCommand({ Bucket: process.env.MINIO_BUCKET_NAME!, Key: uploadPath, Body: buffer, ContentType: file.type }))
          await sbAdm.from('request_attachments').insert({ request_id: request.id, file_name: file.name, file_path: uploadPath, file_type: file.type, file_size: file.size })
          uploadedDescriptors.push({ key: uploadPath, fileName: file.name, fileType: file.type, fileSize: file.size })
          inMemoryBuffers.set(uploadPath, buffer)
        } catch (e) { console.error('Admin file upload fail:', e) }
      }
    }

    // ── 3. Decisión automática de Entrega Híbrida (< umbral MB adjunto / >= umbral MB enlace seguro MinIO) ─
    // Solo cuando el canal es 'platform' (si es correo corporativo externo o presencial, los adjuntos quedan como evidencia interna en MinIO)
    const isExternalDelivery = deliveryChannel !== 'platform'
    const hybridEval = evaluateHybridDelivery(
      uploadedDescriptors,
      instModuleSettings.hybrid_threshold_mb,
      instModules.hybrid_delivery
    )

    let secureDeliveryInfo: SecureDeliveryEmailInfo | null = null

    if (!isExternalDelivery && hybridEval.mode === 'secure_link' && uploadedDescriptors.length > 0) {
      const createdLink = await createSecureDeliveryLink({
        requestId: request.id,
        institutionId: request.institution_id,
        files: uploadedDescriptors,
        expiryDays: instModuleSettings.delivery_link_expiry_days,
        createdBy: user?.id || null,
        baseUrl: appOrigin,
      })
      if (createdLink) {
        secureDeliveryInfo = {
          url: createdLink.publicUrl,
          expiresAtFormatted: formatCO(new Date(createdLink.record.expires_at), "d 'de' MMMM 'de' yyyy · HH:mm"),
          totalSizeLabel: formatBytes(hybridEval.totalBytes),
          fileCount: uploadedDescriptors.length,
        }
      }
    } else if (!isExternalDelivery && hybridEval.mode === 'attachment' && uploadedDescriptors.length > 0) {
      for (const desc of uploadedDescriptors) {
        const buf = inMemoryBuffers.get(desc.key) || (await downloadMinioObjectBuffer(desc.key))
        if (buf) {
          resendAttachments.push({ filename: desc.fileName, content: buf })
        }
      }
    }

    // ── Save appointment if provided ────────────────────────────────────────
    if (instModules.appointments && apptDate && apptTime) {
      await sbAdm.from('appointments').insert({
        request_id: request.id, appointment_date: apptDate, appointment_time: apptTime,
        doctor_name: apptDoctor || null, specialty: apptSpecialty || null,
        branch_name: apptBranchName || null,
        codigo_cups: codigoCups || null,
        attendance_status: 'pending',
        reminder_24h_sent: false, reminder_2h_sent: false
      })
      const { data: inst } = await sbAdm.from('institutions').select('name').eq('id', request.institution_id).single()
      const patientName = request.patient_data_json?.fullName || 'Paciente'

      let apptBranchAddress: string | null = null
      if (apptBranchName) {
        const { data: branchRow } = await sbAdm
          .from('branches')
          .select('address')
          .eq('name', apptBranchName)
          .limit(1)
          .single()
        apptBranchAddress = branchRow?.address || null
      }

      await sendAppointmentConfirmationEmail(
        request.patient_email, patientName, request.radicado,
        {
          date: apptDate, time: apptTime,
          doctor: apptDoctor || '', specialty: apptSpecialty || '',
          institution: inst?.name || 'Salud360',
          branch: apptBranchName || undefined,
          branchAddress: apptBranchAddress || undefined,
        },
        institutionResult.data
      )
    }

    // ── Update status + history ─────────────────────────────────────────────
    const nowIso = new Date().toISOString()
    const requestUpdatePayload: Record<string, any> = {
      status: newStatus,
      updated_at: nowIso,
    }

    // Solo escribir columnas aditivas de Fase 3/3B en instituciones con el módulo activo (0 riesgo para ODIECO)
    if (instModules.clinical_history_audit || instModules.hybrid_delivery) {
      if (deliveryValidation.mode === 'direct_without_audit') {
        requestUpdatePayload.direct_delivery_without_audit = true
        requestUpdatePayload.direct_delivery_reason = directDeliveryReason
      }
      if (newStatus === 'partial_delivery') {
        requestUpdatePayload.partial_delivered_at = nowIso
        requestUpdatePayload.pending_documents_notes = pendingDocumentsNotes || null
      }
      if (['responded', 'closed'].includes(newStatus)) {
        requestUpdatePayload.delivered_at = nowIso
        if (requestRaw.status === 'partial_delivery' || (requestRaw as any).pending_documents_notes) {
          requestUpdatePayload.pending_documents_notes = null
        }
      }
    }

    const { error: reqUpdateErr } = await sbAdm.from('requests').update(requestUpdatePayload).eq('id', request.id)
    if (reqUpdateErr) {
      console.error('updateStatus error:', reqUpdateErr)
      if (newStatus === 'partial_delivery') {
        return {
          success: false,
          error: 'No se pudo guardar Entrega Parcial. Verifica que la migración SQL 20261209_partial_delivery_and_audit_return.sql esté aplicada en la base de datos.',
        }
      }
      return { success: false, error: 'No se pudo actualizar el estado de la solicitud.' }
    }

    const actionSuffixParts: string[] = []
    if (apptDate) {
      actionSuffixParts.push(`Cita: ${apptDate} ${apptTime}${apptBranchName ? ` · Sede: ${apptBranchName}` : ''}`)
    }
    if (isExternalDelivery && ['partial_delivery', 'responded', 'closed'].includes(newStatus)) {
      actionSuffixParts.push(DELIVERY_CHANNEL_META[deliveryChannel].historyTag)
    }
    if (newStatus === 'partial_delivery' && pendingDocumentsNotes) {
      actionSuffixParts.push(`Pendiente: ${pendingDocumentsNotes}`)
    }
    if (deliveryValidation.mode === 'direct_without_audit') {
      actionSuffixParts.push('Envío directo Gestión Documental (sin auditoría)')
    }
    if (secureDeliveryInfo) {
      actionSuffixParts.push(`Enlace Seguro MinIO (${secureDeliveryInfo.totalSizeLabel})`)
    }

    const historyComment = [
      comment || '',
      isExternalDelivery && externalDeliveryNotes
        ? `[Constancia ${DELIVERY_CHANNEL_META[deliveryChannel].shortLabel}]: ${externalDeliveryNotes}`
        : '',
      newStatus === 'partial_delivery' && pendingDocumentsNotes
        ? `[Entrega Parcial] Documentos pendientes por entregar: ${pendingDocumentsNotes}`
        : '',
      deliveryValidation.mode === 'direct_without_audit' && directDeliveryReason
        ? `[Envío directo sin auditoría] Motivo: ${directDeliveryReason}`
        : '',
    ]
      .filter(Boolean)
      .join('\n') || null

    await sbAdm.from('request_history').insert({
      request_id: request.id,
      action: `Estado actualizado a ${STATUS_MAP[newStatus]?.label || newStatus}${actionSuffixParts.length > 0 ? ` · ${actionSuffixParts.join(' · ')}` : ''}`,
      from_status: request.status, to_status: newStatus,
      user_id: user?.id, comment: historyComment
    })

    const shouldSendAutomatedNotification =
      !isExternalDelivery && ['partial_delivery', 'responded', 'closed', 'escalated'].includes(newStatus)

    if (shouldSendAutomatedNotification) {
      await sendStatusUpdateEmail(
        request.patient_email,
        request.radicado,
        newStatus,
        comment,
        resendAttachments,
        institutionResult.data,
        secureDeliveryInfo,
        newStatus === 'partial_delivery' ? pendingDocumentsNotes : null
      )

      const evoInstance  = institutionResult.data?.evolution_instance_name
      const patientPhone = request.patient_data_json?.phone
        || request.patient_data_json?.celular
        || request.patient_data_json?.telefono

      if (instModules.whatsapp && evoInstance && patientPhone) {
        const isReallyConnected = await checkEvolutionConnection(evoInstance)

        if (isReallyConnected) {
          const patientName = request.patient_data_json?.fullName || 'Paciente'
          const instName    = institutionResult.data?.name || 'Salud360'
          const statusLabel = newStatus === 'partial_delivery' ? 'entregada parcialmente'
            : newStatus === 'responded' ? 'respondida'
            : newStatus === 'closed' ? 'cerrada'
            : newStatus === 'escalated' ? 'escalada' : newStatus

          const wpText = comment
            ? `Hola ${patientName}, tu solicitud *${request.radicado}* ha sido *${statusLabel}* por ${instName}:\n\n“${comment}”\n\nRevisa tu correo para ver adjuntos o más detalles.`
            : `Hola ${patientName}, el estado de tu solicitud *${request.radicado}* ha cambiado a *${statusLabel}* en ${instName}.\n\nRevisa tu correo para más información.`

          const wpRes = await sendWhatsAppMessage(evoInstance, { number: patientPhone, text: wpText })

          await sbAdm.from('whatsapp_logs').insert({
            institution_id: request.institution_id,
            request_id:     request.id,
            patient_phone:  patientPhone,
            message_content: wpText,
            status:        wpRes ? 'sent' : 'failed',
            error_message: wpRes ? null : 'Error al conectar con Evolution API o número inválido'
          })
        }
      }
    }
    revalidatePath(`/admin/requests/${request.id}`)
    revalidatePath('/admin/requests')
    revalidatePath('/admin/audit')
    revalidatePath('/admin/reports')
    return { success: true }
  }

  // Sorted history (newest first)
  const history = [...(request.request_history || [])].sort(
    (a: any, b: any) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime()
  )
  const latestDeliveryChannel = detectLatestDeliveryChannel(history)

  return (
    <div className="min-h-screen bg-slate-50">
      <div className="max-w-7xl mx-auto p-5 md:p-8 space-y-6">

        {/* ── Enhanced Header ── */}
        <div className="bg-white rounded-2xl border border-slate-200 shadow-sm p-5 flex flex-col md:flex-row items-start md:items-center justify-between gap-4">
          <div className="flex items-start gap-3.5 min-w-0">
            <Button asChild variant="outline" size="icon" className="shrink-0 rounded-xl mt-0.5 border-slate-200 hover:bg-slate-50">
              <Link href="/admin/requests" title="Volver a Solicitudes">
                <ArrowLeft className="h-4 w-4" />
              </Link>
            </Button>
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <h1 className="text-xl md:text-2xl font-bold text-slate-800 tracking-tight">Solicitud</h1>
                <div className="inline-flex items-center gap-1 bg-teal-50 border border-teal-200 rounded-full pl-3 pr-1.5 py-0.5">
                  <span className="font-mono text-sm md:text-base font-bold text-teal-800">
                    {request.radicado}
                  </span>
                  <CopyButton value={request.radicado} label="Copiar radicado" />
                </div>
                <span className={`inline-flex items-center gap-1.5 text-xs font-semibold px-3 py-1 rounded-full border ${statusInfo.color}`}>
                  <StatusIcon className="h-3.5 w-3.5" />
                  {statusInfo.label}
                </span>
                {canal === 'presencial' ? (
                  <span className="inline-flex items-center gap-1 text-xs font-bold px-2.5 py-1 rounded-full bg-orange-50 text-orange-700 border border-orange-200">
                    🏥 Presencial
                  </span>
                ) : (
                  <span className="inline-flex items-center gap-1 text-xs font-medium px-2.5 py-1 rounded-full bg-slate-100 text-slate-600 border border-slate-200">
                    <Globe className="h-3 w-3" /> Portal Online
                  </span>
                )}
              </div>

              <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-slate-500 mt-1.5">
                <span>
                  Radicada el <strong className="text-slate-700">{formatCO(new Date(request.created_at), "d 'de' MMMM, yyyy 'a las' HH:mm")}</strong>
                </span>
                <span>·</span>
                <span>{request.type}</span>
                {privacyAccepted && (
                  <>
                    <span>·</span>
                    <span className="inline-flex items-center gap-1 text-emerald-700 font-medium">
                      <ShieldCheck className="h-3.5 w-3.5" /> Ley 1581 aceptada
                    </span>
                  </>
                )}
              </div>
            </div>
          </div>

          {/* SLA / Aging Badge on the right */}
          {isPendingStatus && (
            <div className="shrink-0">
              {daysOpen >= 10 ? (
                <span className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-red-600 text-white text-xs font-bold shadow-sm">
                  <Flame className="h-3.5 w-3.5" /> Muy Crítica · {daysOpen} días abierta
                </span>
              ) : daysOpen >= 5 ? (
                <span className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-rose-50 text-rose-700 border border-rose-200 text-xs font-bold">
                  <AlertTriangle className="h-3.5 w-3.5 text-rose-600" /> Crítica · {daysOpen} días sin respuesta
                </span>
              ) : daysOpen >= 3 ? (
                <span className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-amber-50 text-amber-800 border border-amber-200 text-xs font-semibold">
                  <Clock className="h-3.5 w-3.5" /> Por vencer · {daysOpen} días abierta
                </span>
              ) : (
                <span className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-emerald-50 text-emerald-700 border border-emerald-200 text-xs font-semibold">
                  <CheckCircle2 className="h-3.5 w-3.5" /> En tiempo · {daysOpen === 0 ? 'Hoy' : `${daysOpen} día(s)`}
                </span>
              )}
            </div>
          )}
        </div>

        {/* ── Main Grid ── */}
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-6 items-start">

          {/* LEFT — Patient Info + Requirement + Appointments + Documents */}
          <div className="lg:col-span-2 space-y-6">

            {/* 1. Patient Identity Card (with 1-Click Copy & WhatsApp) */}
            <div className="bg-white rounded-2xl border border-slate-200 shadow-sm overflow-hidden">
              <div className="px-6 py-3.5 border-b border-slate-100 flex items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <User className="h-4 w-4 text-teal-600" />
                  <h2 className="text-sm font-bold text-slate-700 uppercase tracking-wider">Información del Paciente</h2>
                </div>
                {cleanPhone && !isAuditorOnlyView && (
                  <a
                    href={`https://wa.me/57${cleanPhone}`}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1.5 text-xs font-semibold text-emerald-700 bg-emerald-50 hover:bg-emerald-100 border border-emerald-200 px-3 py-1 rounded-lg transition-colors"
                  >
                    <MessageCircle className="h-3.5 w-3.5" /> Escribir por WhatsApp
                  </a>
                )}
              </div>

              <div className="px-6 py-5 grid grid-cols-1 sm:grid-cols-2 gap-x-8 gap-y-4">
                <div className="space-y-1">
                  <p className="text-[11px] font-semibold text-slate-400 uppercase tracking-wider">Nombre Completo</p>
                  <div className="flex items-center gap-1.5">
                    <p className="text-sm font-bold text-slate-900">{fullName}</p>
                    <CopyButton value={fullName} label="Copiar nombre" />
                  </div>
                </div>

                <div className="space-y-1">
                  <p className="text-[11px] font-semibold text-slate-400 uppercase tracking-wider">Documento</p>
                  <div className="flex items-center gap-1.5 flex-wrap">
                    <p className="text-sm font-semibold text-slate-800">
                      <span className="text-slate-500 font-normal">{request.patient_document_type}</span>{' '}
                      <span className="font-mono font-bold text-slate-900">{request.patient_document_number}</span>
                    </p>
                    <CopyButton value={request.patient_document_number || ''} label="Copiar número de documento" />
                  </div>
                </div>

                <div className="space-y-1">
                  <p className="text-[11px] font-semibold text-slate-400 uppercase tracking-wider flex items-center gap-1">
                    <Mail className="h-3 w-3" /> Correo Electrónico
                  </p>
                  <div className="flex items-center gap-1.5">
                    <a href={`mailto:${request.patient_email}`} className="text-sm font-medium text-teal-700 hover:underline break-all">
                      {request.patient_email}
                    </a>
                    <CopyButton value={request.patient_email || ''} label="Copiar correo" />
                  </div>
                </div>

                <div className="space-y-1">
                  <p className="text-[11px] font-semibold text-slate-400 uppercase tracking-wider flex items-center gap-1">
                    <Phone className="h-3 w-3" /> Teléfono
                  </p>
                  <div className="flex items-center gap-1.5">
                    <p className="text-sm font-mono font-semibold text-slate-800">{phone}</p>
                    <CopyButton value={cleanPhone || phone} label="Copiar teléfono" />
                  </div>
                </div>
              </div>
            </div>

            {/* 2. Highlighted Requirement Details (Clean, zero technical noise) */}
            <div className="bg-white rounded-2xl border border-slate-200 shadow-sm overflow-hidden">
              <div className="px-6 py-3.5 border-b border-slate-100 flex items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <FileText className="h-4 w-4 text-teal-600" />
                  <h2 className="text-sm font-bold text-slate-700 uppercase tracking-wider">Detalle del Requerimiento</h2>
                </div>
                <span className="text-xs bg-slate-100 text-slate-600 font-medium px-2.5 py-0.5 rounded-full">
                  {request.type}
                </span>
              </div>

              <div className="px-6 py-5 space-y-4">
                {/* Key Clinical Summary Chips: Servicio + EPS */}
                {(servicio || eps) && (
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    {servicio && (
                      <div className="rounded-xl bg-teal-50/70 border border-teal-200/80 px-4 py-3 flex items-center gap-3">
                        <div className="w-9 h-9 rounded-lg bg-teal-600 text-white flex items-center justify-center shrink-0">
                          <Stethoscope className="h-4 w-4" />
                        </div>
                        <div className="min-w-0">
                          <p className="text-[10px] font-bold uppercase tracking-wider text-teal-700">Servicio Solicitado</p>
                          <p className="text-sm font-bold text-teal-950 truncate">{servicio}</p>
                        </div>
                      </div>
                    )}
                    {eps && (
                      <div className="rounded-xl bg-slate-50 border border-slate-200 px-4 py-3 flex items-center gap-3">
                        <div className="w-9 h-9 rounded-lg bg-slate-700 text-white flex items-center justify-center shrink-0">
                          <Building2 className="h-4 w-4" />
                        </div>
                        <div className="min-w-0">
                          <p className="text-[10px] font-bold uppercase tracking-wider text-slate-500">Entidad / EPS</p>
                          <p className="text-sm font-bold text-slate-800 truncate">{eps}</p>
                        </div>
                      </div>
                    )}
                  </div>
                )}

                {/* Requested Clinical Documents Checklist (Interactive Curation + Auditor View) */}
                {requestedDocuments.length > 0 && (
                  <RequestedDocumentsCard
                    requestId={request.id}
                    items={requestedDocuments}
                    curationMeta={documentsCurationMeta}
                    assignedAreaName={areaAssignment?.areaName || null}
                    canEditDocuments={canAssignAudit}
                    hideExcludedForAuditor={isAuditorOnlyView}
                    catalogOptions={documentCatalogOptions}
                  />
                )}

                {/* Main Request Detail Highlight */}
                {detailText && (
                  <div className="rounded-xl bg-slate-50/90 border border-slate-200/80 p-4 space-y-1">
                    <p className="text-[11px] font-bold text-slate-400 uppercase tracking-wider">Detalle / Motivo de la Solicitud</p>
                    <p className="text-sm font-semibold text-slate-800 whitespace-pre-wrap leading-relaxed">
                      {String(detailText)}
                    </p>
                  </div>
                )}

                {/* Other Dynamic Form Fields */}
                {otherDynamicFields.length > 0 && (
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-x-8 gap-y-4 pt-1">
                    {otherDynamicFields.map(([key, value]) => {
                      const stringValue = String(value || '—')
                      return (
                        <div key={key} className={stringValue.length > 80 ? 'sm:col-span-2' : ''}>
                          <FieldValue label={key} value={stringValue} />
                        </div>
                      )
                    })}
                  </div>
                )}
              </div>
            </div>

            {/* 3. Associated Appointments Card (if any and module enabled) */}
            {instModules.appointments && associatedAppts.length > 0 && (
              <div className="bg-white rounded-2xl border border-teal-200 shadow-sm overflow-hidden">
                <div className="px-6 py-3.5 border-b border-teal-100 bg-teal-50/40 flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <Calendar className="h-4 w-4 text-teal-700" />
                    <h2 className="text-sm font-bold text-teal-900 uppercase tracking-wider">
                      Citas Asociadas a esta Solicitud
                    </h2>
                  </div>
                  <span className="text-xs font-semibold bg-teal-100 text-teal-800 px-2.5 py-0.5 rounded-full">
                    {associatedAppts.length} cita{associatedAppts.length !== 1 ? 's' : ''}
                  </span>
                </div>
                <div className="divide-y divide-slate-100">
                  {associatedAppts.map((appt: any) => {
                    const isCancelled = !!appt.cancelled
                    const isRescheduled = !!appt.rescheduled && !isCancelled
                    return (
                      <div key={appt.id} className="px-6 py-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                        <div className="space-y-1">
                          <div className="flex items-center gap-2 flex-wrap">
                            <span className={`font-bold text-sm ${isCancelled || isRescheduled ? 'text-slate-400 line-through' : 'text-slate-900'}`}>
                              📅 {appt.appointment_date} · 🕐 {appt.appointment_time?.slice(0, 5)}
                            </span>
                            {isCancelled ? (
                              <span className="text-[11px] font-bold px-2 py-0.5 rounded-full bg-rose-100 text-rose-800 border border-rose-200">
                                🚫 Cancelada
                              </span>
                            ) : isRescheduled ? (
                              <span className="text-[11px] font-bold px-2 py-0.5 rounded-full bg-amber-100 text-amber-800 border border-amber-200">
                                🔄 Reprogramada
                              </span>
                            ) : appt.attended === true ? (
                              <span className="text-[11px] font-bold px-2 py-0.5 rounded-full bg-emerald-100 text-emerald-800 border border-emerald-200">
                                ✅ Asistió
                              </span>
                            ) : appt.attended === false ? (
                              <span className="text-[11px] font-bold px-2 py-0.5 rounded-full bg-red-100 text-red-800 border border-red-200">
                                ❌ No Asistió
                              </span>
                            ) : (
                              <span className="text-[11px] font-bold px-2 py-0.5 rounded-full bg-teal-100 text-teal-800 border border-teal-200">
                                ⏳ Programada
                              </span>
                            )}
                          </div>
                          <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-slate-500">
                            {appt.doctor_name && (
                              <span className="flex items-center gap-1"><Stethoscope className="h-3 w-3" /> {appt.doctor_name}</span>
                            )}
                            {appt.specialty && (
                              <span className="flex items-center gap-1"><Building2 className="h-3 w-3" /> {appt.specialty}</span>
                            )}
                            {appt.branch_name && (
                              <span className="flex items-center gap-1 text-teal-700 font-medium"><MapPin className="h-3 w-3" /> {appt.branch_name}</span>
                            )}
                          </div>
                        </div>
                        <Link
                          href={`/admin/appointments?date=${appt.appointment_date}`}
                          className="inline-flex items-center gap-1 text-xs font-semibold text-teal-700 bg-teal-50 hover:bg-teal-100 border border-teal-200 px-3 py-1.5 rounded-lg transition-colors shrink-0"
                        >
                          Ver en agenda <ExternalLink className="h-3 w-3" />
                        </Link>
                      </div>
                    )
                  })}
                </div>
              </div>
            )}

            {/* 3B. Clinical History Audit & Documental Governance Panel (only when module enabled and request applies) */}
            {isClinicalAuditTarget && (
              <ClinicalAuditPanel
                requestId={request.id}
                institutionId={request.institution_id}
                currentUserId={currentAuthUserId}
                requestStatus={request.status}
                auditStatus={currentAuditStatus}
                assignedAuditorId={(requestRaw as any).assigned_auditor_id || null}
                assignedAuditorName={
                  (requestRaw as any).assigned_auditor_id
                    ? (userMap[(requestRaw as any).assigned_auditor_id] || 'Auditor')
                    : null
                }
                auditAreas={institutionAuditAreas}
                areaAssignment={areaAssignment}
                requestedDocuments={requestedDocuments}
                documentCatalogOptions={documentCatalogOptions}
                auditDecisionNotes={(requestRaw as any).audit_decision_notes || null}
                auditAuthorizedScope={(requestRaw as any).audit_authorized_scope || null}
                auditAssignedAt={(requestRaw as any).audit_assigned_at || null}
                auditDecidedAt={(requestRaw as any).audit_decided_at || null}
                directDeliveryWithoutAudit={Boolean((requestRaw as any).direct_delivery_without_audit)}
                directDeliveryReason={(requestRaw as any).direct_delivery_reason || null}
                deliveredAt={(requestRaw as any).delivered_at || null}
                partialDeliveredAt={(requestRaw as any).partial_delivered_at || null}
                pendingDocumentsNotes={(requestRaw as any).pending_documents_notes || null}
                auditReturnReason={(requestRaw as any).audit_return_reason || null}
                auditReturnedAt={(requestRaw as any).audit_returned_at || null}
                auditReturnedByName={
                  (requestRaw as any).audit_returned_by
                    ? (userMap[(requestRaw as any).audit_returned_by] || 'Gestión Documental')
                    : null
                }
                auditPreviousStatus={(requestRaw as any).audit_previous_status || null}
                auditReturnCount={Number((requestRaw as any).audit_return_count || 0)}
                latestDeliveryChannel={latestDeliveryChannel}
                auditors={auditorCandidates}
                canAssign={canAssignAudit}
                canDecide={canDecideAudit}
                deliveryLinks={isAuditorOnlyView ? [] : deliveryLinks}
                appOrigin={appOrigin}
              />
            )}

            {/* 4. Patient Documents (Hidden for dedicated Auditor role to keep workspace clean and focused on Gestión Doc. assignment) */}
            {!isAuditorOnlyView && (
              patientAttachments.length > 0 ? (
                <RequestAttachmentsViewer
                  title="Documentos del Paciente"
                  attachments={patientAttachments}
                  variant="patient"
                  headerAction={
                    canAssignAudit && instModules.legal_templates ? (
                      <RegenerateLegalPdfButton requestId={request.id} />
                    ) : undefined
                  }
                />
              ) : canAssignAudit && instModules.legal_templates ? (
                <div className="rounded-2xl border border-slate-200 bg-white px-6 py-4 flex items-center justify-between gap-3 shadow-sm">
                  <div>
                    <p className="text-sm font-bold text-slate-700 uppercase tracking-wider">Documentos del Paciente</p>
                    <p className="text-xs text-slate-400 mt-0.5">Sin adjuntos del solicitante aún. Puedes generar el formato legal oficial en PDF.</p>
                  </div>
                  <RegenerateLegalPdfButton requestId={request.id} />
                </div>
              ) : null
            )}

            {/* 5. Clinic Response Attachments (Only renders if Gestión Documental uploaded files) */}
            <RequestAttachmentsViewer
              title={isAuditorOnlyView ? 'Archivos Remitidos por Gestión Documental' : 'Adjuntos de Respuesta (Clínica)'}
              attachments={adminAttachments}
              variant="admin"
            />
          </div>

          {/* RIGHT — Sticky Status Management (Gestión Documental/Admin only) + History */}
          <div className="space-y-6 lg:sticky lg:top-6">

            {/* Status Management — Solo Gestión Documental / Admin (oculto para el rol Auditor puro) */}
            {isAuditorOnlyView ? (
              <div className="bg-white rounded-2xl border border-purple-200 shadow-sm overflow-hidden">
                <div className="px-6 py-4 bg-gradient-to-r from-purple-800 to-indigo-900">
                  <h2 className="text-sm font-bold text-white uppercase tracking-wider flex items-center gap-2">
                    <ShieldCheck className="w-4 h-4 text-purple-200" />
                    Vista de Auditoría
                  </h2>
                  <p className="text-purple-200 text-xs mt-0.5">
                    Revisa los documentos confirmados y registra tu dictamen en el panel de Auditoría.
                  </p>
                </div>
                <div className="px-6 py-4 space-y-2 text-xs text-slate-600">
                  <p>
                    Los soportes originales del solicitante y el despacho final al paciente son administrados exclusivamente por <strong>Gestión Documental</strong>.
                  </p>
                  <Link
                    href="/admin/audit"
                    className="inline-flex items-center gap-1.5 text-xs font-semibold text-indigo-700 hover:text-indigo-900 hover:underline pt-1"
                  >
                    ← Volver a la Bandeja de Auditoría
                  </Link>
                </div>
              </div>
            ) : (
              <div className="bg-white rounded-2xl border border-teal-200 shadow-sm overflow-hidden">
                <div className="px-6 py-4 bg-gradient-to-r from-teal-700 to-teal-900">
                  <h2 className="text-sm font-bold text-white uppercase tracking-wider">Gestión de Estado</h2>
                  <p className="text-teal-200 text-xs mt-0.5">
                    {instModules.clinical_history_audit
                      ? 'Notificación automática o registro por correo corporativo / presencial'
                      : instModules.whatsapp
                      ? 'El paciente será notificado por correo y WhatsApp al responder'
                      : 'El paciente será notificado por correo electrónico al responder'}
                  </p>
                </div>
                <div className="px-6 py-5">
                  <StatusManagementForm
                    action={updateStatus}
                    templates={templates}
                    currentStatus={request.status}
                    defaultService={servicio}
                    enableAppointments={instModules.appointments}
                    requestId={request.id}
                    enableClinicalAudit={isClinicalAuditTarget}
                    auditStatus={currentAuditStatus}
                    auditAuthorizedScope={(requestRaw as any).audit_authorized_scope || null}
                    auditDecisionNotes={(requestRaw as any).audit_decision_notes || null}
                    existingPendingDocumentsNotes={(requestRaw as any).pending_documents_notes || null}
                    enableHybridDelivery={instModules.hybrid_delivery}
                    hybridThresholdMB={instModuleSettings.hybrid_threshold_mb}
                    deliveryLinkExpiryDays={instModuleSettings.delivery_link_expiry_days}
                    requestData={{
                      patientName: fullName,
                      radicado: request.radicado,
                      institution: institutionName,
                      institutionId: request.institution_id
                    }}
                    doctors={doctors}
                    specialties={specialties}
                    branches={branches}
                  />
                </div>
              </div>
            )}

            {/* History Timeline */}
            <div className="bg-white rounded-2xl border border-slate-200 shadow-sm overflow-hidden">
              <div className="px-6 py-3.5 border-b border-slate-100 flex items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <Clock className="h-4 w-4 text-slate-500" />
                  <h2 className="text-sm font-bold text-slate-700 uppercase tracking-wider">Historial</h2>
                </div>
                <span className="text-[11px] font-semibold text-slate-400">
                  {history.length} evento{history.length !== 1 ? 's' : ''}
                </span>
              </div>
              <div className="px-6 py-5 max-h-[420px] overflow-y-auto">
                {history.length === 0 ? (
                  <p className="text-sm text-slate-400 text-center py-4">Sin historial aún.</p>
                ) : (
                  <ol className="relative border-l-2 border-slate-200 space-y-5 ml-1.5">
                    {history.map((hist: any) => {
                      const histStatus = STATUS_MAP[hist.to_status]
                      const dotClass = histStatus?.dotColor || 'bg-teal-500'
                      return (
                        <li key={hist.id} className="ml-4">
                          <div className={`absolute -left-[7px] mt-1.5 w-3 h-3 rounded-full ${dotClass} border-2 border-white shadow-sm`} />
                          <div className="flex justify-between items-start gap-2 mb-1">
                            <span className="text-xs font-bold text-slate-800 leading-snug">
                              {hist.action}
                            </span>
                            <span className="text-[11px] text-slate-400 whitespace-nowrap shrink-0">
                              {formatCO(new Date(hist.created_at), "d MMM yyyy · HH:mm")}
                            </span>
                          </div>
                          {hist.users?.full_name && (
                            <span className="inline-flex items-center gap-1 text-[11px] text-slate-600 font-medium bg-slate-100 px-2 py-0.5 rounded-md mb-1">
                              <User className="h-2.5 w-2.5 text-slate-500" />
                              {hist.users.full_name}
                            </span>
                          )}
                          {hist.comment && (
                            <p className="text-xs text-slate-600 bg-slate-50 border border-slate-100 rounded-lg px-3 py-2 mt-1 whitespace-pre-wrap leading-relaxed">
                              {hist.comment}
                            </p>
                          )}
                        </li>
                      )
                    })}
                  </ol>
                )}
              </div>
            </div>

          </div>
        </div>
      </div>
    </div>
  )
}
