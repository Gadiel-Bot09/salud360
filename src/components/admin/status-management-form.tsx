'use client'

import { useState, useRef } from 'react'
import { Button } from '@/components/ui/button'
import { Label } from '@/components/ui/label'
import { Input } from '@/components/ui/input'
import { Textarea } from '@/components/ui/textarea'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import {
  Send,
  FileText,
  CalendarPlus,
  ChevronDown,
  ChevronUp,
  Loader2,
  CheckCircle2,
  Upload,
  X,
  Sparkles,
  ShieldCheck,
  AlertTriangle,
  Link2,
  Paperclip,
  Mail,
  Building2,
  UserCheck,
  BellOff,
} from 'lucide-react'
import type { ResponseTemplate } from '@/app/admin/settings/template-actions'
import { CatalogManager } from './catalog-manager'
import type { Doctor, Specialty } from '@/app/admin/requests/catalog-actions'
import type { Branch } from '@/app/admin/requests/branches-actions'
import {
  evaluateHybridDelivery,
  validateDocumentalDelivery,
  formatBytes,
  type AuditStatus,
  type DeliveryChannel,
} from '@/lib/clinical-audit'

interface Props {
  action: (fd: FormData) => Promise<{ success?: boolean; error?: string } | void> | void
  templates: ResponseTemplate[]
  currentStatus: string
  defaultService?: string | null
  requestData: {
    patientName: string
    radicado: string
    institution: string
    institutionId: string
  }
  doctors: Doctor[]
  specialties: Specialty[]
  branches: Branch[]
  enableAppointments?: boolean
  requestId?: string
  enableClinicalAudit?: boolean
  auditStatus?: AuditStatus
  auditAuthorizedScope?: string | null
  auditDecisionNotes?: string | null
  existingPendingDocumentsNotes?: string | null
  enableHybridDelivery?: boolean
  hybridThresholdMB?: number
  deliveryLinkExpiryDays?: number
}

export function StatusManagementForm({
  action,
  templates,
  currentStatus,
  defaultService,
  requestData,
  doctors,
  specialties,
  branches,
  enableAppointments = true,
  requestId,
  enableClinicalAudit = false,
  auditStatus = 'not_required',
  auditAuthorizedScope = null,
  auditDecisionNotes = null,
  existingPendingDocumentsNotes = null,
  enableHybridDelivery = false,
  hybridThresholdMB = 8,
  deliveryLinkExpiryDays = 15,
}: Props) {
  // Match initial specialty automatically if the requested service matches a configured specialty
  const matchedSpecialty = defaultService
    ? specialties.find(s => s.name.trim().toLowerCase() === defaultService.trim().toLowerCase())?.name || ''
    : ''

  const [status, setStatus]                       = useState(currentStatus)
  const [autoSwitched, setAutoSwitched]           = useState(false)
  const [comment, setComment]                     = useState('')
  const [showAppt, setShowAppt]                   = useState(false)
  const [apptDate, setApptDate]                   = useState('')
  const [apptTime, setApptTime]                   = useState('')
  const [apptDoctor, setApptDoctor]               = useState('')
  const [apptSpecialty, setApptSpec]              = useState(matchedSpecialty)
  const [apptBranch, setApptBranch]               = useState('')
  const [apptBranchAddress, setApptBranchAddress] = useState('')
  const [apptBranchId, setApptBranchId]           = useState('')
  const [selectedFiles, setSelectedFiles]         = useState<File[]>([])
  const [directWithoutAudit, setDirectWithoutAudit] = useState(false)
  const [directReason, setDirectReason]           = useState('')
  const [deliveryChannel, setDeliveryChannel]     = useState<DeliveryChannel>('platform')
  const [externalDeliveryNotes, setExternalDeliveryNotes] = useState('')
  const [pendingDocumentsNotes, setPendingDocumentsNotes] = useState(
    existingPendingDocumentsNotes || (auditStatus === 'approved_partial' && auditDecisionNotes ? auditDecisionNotes : '')
  )
  const [formError, setFormError]                 = useState<string | null>(null)
  const [uploadProgress, setUploadProgress]       = useState<string | null>(null)
  const [done, setDone]                           = useState(false)
  const [isLoading, setIsLoading]                 = useState(false)
  const [isTakingLong, setIsTakingLong]           = useState(false)
  const textareaRef  = useRef<HTMLTextAreaElement>(null)
  const fileInputRef = useRef<HTMLInputElement>(null)
  const formRef      = useRef<HTMLFormElement>(null)

  const hasAppointment = !!(apptDate && apptTime)
  const isDeliveryStatus = status === 'partial_delivery' || status === 'responded' || status === 'closed'
  const isExternalChannel = enableClinicalAudit && isDeliveryStatus && deliveryChannel !== 'platform'
  const hybridEval = evaluateHybridDelivery(selectedFiles, hybridThresholdMB, enableHybridDelivery)
  const needsAuditOrDirect =
    enableClinicalAudit &&
    auditStatus !== 'approved_total' &&
    auditStatus !== 'approved_partial' &&
    auditStatus !== 'denied'

  const maybeAutoSwitchToResponded = () => {
    if (status === 'received') {
      setStatus('responded')
      setAutoSwitched(true)
    }
  }

  const liveReplace = (placeholder: string, value: string) => {
    if (!value || value === 'none') return
    setComment(prev => prev.split(placeholder).join(value))
  }

  const handleDateChange = (val: string) => {
    setApptDate(val)
    liveReplace('{{fecha_cita}}', val)
    if (val && apptTime) maybeAutoSwitchToResponded()
  }

  const handleTimeChange = (val: string) => {
    setApptTime(val)
    liveReplace('{{hora_cita}}', val)
    if (apptDate && val) maybeAutoSwitchToResponded()
  }

  const handleDoctorChange = (val: string) => { setApptDoctor(val); liveReplace('{{doctor}}', val) }
  const handleSpecChange   = (val: string) => { setApptSpec(val);   liveReplace('{{especialidad}}', val) }

  const handleBranchChange = (val: string) => {
    setApptBranchId(val)
    if (val === 'none' || !val) {
      setApptBranch('')
      setApptBranchAddress('')
      return
    }
    const branch = branches.find(b => b.id === val)
    const name   = branch?.name    || ''
    const addr   = branch?.address || ''
    setApptBranch(name)
    setApptBranchAddress(addr)
    if (name) liveReplace('{{sede}}', name)
    if (addr) liveReplace('{{direccion_sede}}', addr)
  }

  const applyTemplate = (tmpl: ResponseTemplate) => {
    let body = tmpl.body
    body = body.replace(/{{nombre_paciente}}/g, requestData.patientName)
    body = body.replace(/{{radicado}}/g, requestData.radicado)
    body = body.replace(/{{institucion}}/g, requestData.institution)
    body = body.replace(/{{fecha_cita}}/g,   apptDate      || '{{fecha_cita}}')
    body = body.replace(/{{hora_cita}}/g,    apptTime      || '{{hora_cita}}')
    body = body.replace(/{{doctor}}/g,       apptDoctor    || '{{doctor}}')
    body = body.replace(/{{especialidad}}/g, apptSpecialty || '{{especialidad}}')
    body = body.replace(/{{sede}}/g,          (apptBranch && apptBranch !== 'none') ? apptBranch : '{{sede}}')
    body = body.replace(/{{direccion_sede}}/g, apptBranchAddress ? apptBranchAddress : '{{direccion_sede}}')
    setComment(body)
    maybeAutoSwitchToResponded()
    textareaRef.current?.focus()
  }

  const handleFilesSelected = (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(e.target.files || [])
    if (files.length > 0) {
      setSelectedFiles(prev => [...prev, ...files])
      if (enableClinicalAudit && auditStatus === 'approved_partial' && (status === 'received' || status === 'processing')) {
        setStatus('partial_delivery')
        setAutoSwitched(true)
      }
    }
    if (fileInputRef.current) fileInputRef.current.value = ''
  }

  const removeFile = (index: number) => {
    setSelectedFiles(prev => prev.filter((_, i) => i !== index))
  }

  const handleSubmit = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault()
    if (isLoading) return
    setFormError(null)

    // Validación de gobernanza de Auditoría HC / Gestión Documental
    const deliveryCheck = validateDocumentalDelivery({
      auditModuleEnabled: enableClinicalAudit,
      auditStatus,
      newStatus: status,
      hasAttachments: selectedFiles.length > 0,
      directWithoutAudit,
      directReason,
      pendingDocumentsNotes,
      deliveryChannel: enableClinicalAudit && isDeliveryStatus ? deliveryChannel : 'platform',
      externalDeliveryNotes,
    })

    if (!deliveryCheck.allowed) {
      setFormError(deliveryCheck.error || 'Acción bloqueada por las reglas de auditoría.')
      return
    }

    const fd = new FormData()
    fd.set('status',              status)
    fd.set('comment',             comment)
    fd.set('appt_date',           apptDate)
    fd.set('appt_time',           apptTime)
    fd.set('appt_doctor',         apptDoctor === 'none' ? '' : apptDoctor)
    fd.set('appt_specialty',      apptSpecialty === 'none' ? '' : apptSpecialty)
    fd.set('appt_branch_name',    apptBranch)
    fd.set('appt_branch_address', apptBranchAddress)
    fd.set('direct_without_audit', directWithoutAudit ? 'true' : 'false')
    fd.set('direct_delivery_reason', directReason.trim())
    fd.set('pending_documents_notes', status === 'partial_delivery' ? pendingDocumentsNotes.trim() : '')
    fd.set('delivery_channel', enableClinicalAudit && isDeliveryStatus ? deliveryChannel : 'platform')
    fd.set('external_delivery_notes', isExternalChannel ? externalDeliveryNotes.trim() : '')

    setIsLoading(true)
    setIsTakingLong(false)
    setUploadProgress(null)

    const longTimer = setTimeout(() => setIsTakingLong(true), 2500)

    try {
      // Si Entrega Híbrida está activa y hay archivos, subir directo a MinIO vía Presigned PUT
      // para soportar Historias Clínicas pesadas (10-100 MB) sin chocar con el límite 4.5 MB de Vercel
      if (enableHybridDelivery && requestId && selectedFiles.length > 0) {
        setUploadProgress(`Autorizando subida segura de ${selectedFiles.length} archivo(s)...`)
        const presignRes = await fetch('/api/admin/requests/presign', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            requestId,
            files: selectedFiles.map((f, idx) => ({
              id: String(idx),
              name: f.name,
              type: f.type || 'application/pdf',
              size: f.size,
            })),
          }),
        })

        const presignData = await presignRes.json()
        if (!presignRes.ok || !presignData.success) {
          throw new Error(presignData.error || 'No se pudo autorizar la subida directa a MinIO.')
        }

        const preUploaded: Array<{
          key: string
          fileName: string
          fileType: string
          fileSize: number
        }> = []

        for (let i = 0; i < presignData.files.length; i++) {
          const item = presignData.files[i]
          const rawFile = selectedFiles[i]
          setUploadProgress(`Subiendo a MinIO (${i + 1}/${selectedFiles.length}): ${rawFile.name}...`)
          const putRes = await fetch(item.uploadUrl, {
            method: 'PUT',
            headers: { 'Content-Type': item.fileType },
            body: rawFile,
          })
          if (!putRes.ok) {
            throw new Error(`Fallo al subir "${rawFile.name}" al almacenamiento seguro MinIO.`)
          }
          preUploaded.push({
            key: item.key,
            fileName: item.fileName,
            fileType: item.fileType,
            fileSize: item.fileSize,
          })
        }

        fd.set('pre_uploaded_attachments', JSON.stringify(preUploaded))
        setUploadProgress('Registrando entrega y enviando notificación...')
      } else {
        for (const file of selectedFiles) {
          fd.append('attachments', file)
        }
      }

      const res = await (action as (fd: FormData) => Promise<{ success?: boolean; error?: string } | void>)(fd)
      if (res && typeof res === 'object' && res.error) {
        setFormError(res.error)
        return
      }
      setDone(true)
      setSelectedFiles([])
      setAutoSwitched(false)
      setDirectWithoutAudit(false)
      setDirectReason('')
      setExternalDeliveryNotes('')
      setTimeout(() => setDone(false), 3000)
    } catch (err: any) {
      setFormError(err?.message || 'Ocurrió un error al procesar el envío.')
    } finally {
      clearTimeout(longTimer)
      setIsLoading(false)
      setIsTakingLong(false)
      setUploadProgress(null)
    }
  }

  const submitLabel = () => {
    if (isLoading) {
      if (uploadProgress) return uploadProgress
      if (isTakingLong) return isExternalChannel ? 'Registrando entrega...' : 'Enviando... por favor espere'
      if (isExternalChannel) return 'Registrando entrega sin correo...'
      return hasAppointment
        ? 'Guardando cita y notificando...'
        : 'Guardando y notificando...'
    }
    if (done) {
      if (isExternalChannel) return '¡Entrega registrada en auditoría!'
      return hasAppointment ? '¡Cita asignada y notificada!' : '¡Guardado y notificado!'
    }
    if (isExternalChannel) {
      if (status === 'partial_delivery') return 'Registrar Entrega Parcial (sin correo)'
      return deliveryChannel === 'in_person'
        ? 'Registrar Entrega Presencial (sin correo)'
        : 'Registrar Entrega Externa (sin correo)'
    }
    if (enableHybridDelivery && hybridEval.mode === 'secure_link') {
      return status === 'partial_delivery'
        ? 'Emitir Enlace Parcial y Notificar'
        : 'Emitir Enlace Seguro y Notificar'
    }
    if (status === 'partial_delivery') {
      return 'Enviar Entrega Parcial y Notificar'
    }
    return hasAppointment ? 'Guardar Cita y Notificar' : 'Guardar y Notificar'
  }

  return (
    <form ref={formRef} onSubmit={handleSubmit} className="space-y-4">
      {/* Status selector */}
      <div className="space-y-1.5">
        <div className="flex items-center justify-between gap-2">
          <Label className="text-xs font-semibold text-slate-500 uppercase tracking-wider">Nuevo Estado</Label>
          {autoSwitched && (
            <span className={`inline-flex items-center gap-1 text-[10px] font-semibold px-2 py-0.5 rounded-full border ${
              status === 'partial_delivery'
                ? 'text-orange-800 bg-orange-50 border-orange-200'
                : 'text-teal-700 bg-teal-50 border-teal-200'
            }`}>
              <Sparkles className="w-2.5 h-2.5" /> Auto: {status === 'partial_delivery' ? 'Entrega Parcial' : 'Respondida'}
            </span>
          )}
        </div>
        <Select
          name="status"
          value={status}
          onValueChange={val => {
            setStatus(val)
            setAutoSwitched(false)
          }}
        >
          <SelectTrigger className="border-slate-200 bg-white">
            <SelectValue placeholder="Seleccione..." />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="received">🔵 Recibida</SelectItem>
            <SelectItem value="processing">🟡 En Trámite</SelectItem>
            {(enableClinicalAudit || currentStatus === 'partial_delivery') && (
              <SelectItem value="partial_delivery">🟠 Entrega Parcial — Notifica y deja pendiente</SelectItem>
            )}
            <SelectItem value="responded">✅ Respondida — Notifica y cierra</SelectItem>
            <SelectItem value="closed">🟢 Cerrada</SelectItem>
            <SelectItem value="escalated">🔴 Escalada</SelectItem>
          </SelectContent>
        </Select>

        {status === 'partial_delivery' && (
          <div className="rounded-xl border border-orange-300 bg-orange-50/80 p-3 space-y-1.5 mt-2">
            <Label className="text-xs font-bold text-orange-950">
              Documento(s) pendiente(s) por entregar <span className="text-red-500">*</span>
            </Label>
            <Input
              value={pendingDocumentsNotes}
              onChange={e => setPendingDocumentsNotes(e.target.value)}
              placeholder="Ej: Epicrisis de hospitalización (pendiente cierre médico)"
              className="h-9 text-xs bg-white border-orange-200"
            />
            <p className="text-[11px] text-orange-800 leading-snug">
              El caso <strong>seguirá abierto</strong> con alertas SLA y pendiente en Auditoría hasta entregar el faltante.
            </p>
          </div>
        )}

        {/* ── Selector de Canal de Entrega (solo con módulo de Auditoría HC activo) ─ */}
        {enableClinicalAudit && isDeliveryStatus && (
          <div className="rounded-xl border border-slate-200 bg-slate-50/80 p-3 space-y-2.5 mt-2">
            <Label className="text-[11px] font-bold uppercase tracking-wider text-slate-600 block">
              Canal de Entrega / Notificación
            </Label>
            <div className="grid grid-cols-1 gap-1.5">
              <button
                type="button"
                onClick={() => setDeliveryChannel('platform')}
                className={`flex items-center gap-2.5 px-3 py-2 rounded-lg border text-left text-xs transition-all ${
                  deliveryChannel === 'platform'
                    ? 'bg-teal-50 border-teal-400 text-teal-950 font-bold shadow-xs'
                    : 'bg-white border-slate-200 text-slate-600 hover:bg-slate-50'
                }`}
              >
                <Mail className={`w-4 h-4 shrink-0 ${deliveryChannel === 'platform' ? 'text-teal-600' : 'text-slate-400'}`} />
                <div className="min-w-0">
                  <p className="leading-tight">Enviar por Salud360 (correo / enlace seguro)</p>
                  <p className="text-[10px] font-normal text-slate-500">Envía correo automático al solicitante con adjunto o enlace cifrado</p>
                </div>
              </button>

              <button
                type="button"
                onClick={() => setDeliveryChannel('external_email')}
                className={`flex items-center gap-2.5 px-3 py-2 rounded-lg border text-left text-xs transition-all ${
                  deliveryChannel === 'external_email'
                    ? 'bg-indigo-50 border-indigo-400 text-indigo-950 font-bold shadow-xs'
                    : 'bg-white border-slate-200 text-slate-600 hover:bg-slate-50'
                }`}
              >
                <Building2 className={`w-4 h-4 shrink-0 ${deliveryChannel === 'external_email' ? 'text-indigo-600' : 'text-slate-400'}`} />
                <div className="min-w-0">
                  <p className="leading-tight">Correo corporativo externo de la clínica</p>
                  <p className="text-[10px] font-normal text-slate-500">Enviado desde Outlook/Gmail institucional · Salud360 NO envía correo</p>
                </div>
              </button>

              <button
                type="button"
                onClick={() => setDeliveryChannel('in_person')}
                className={`flex items-center gap-2.5 px-3 py-2 rounded-lg border text-left text-xs transition-all ${
                  deliveryChannel === 'in_person'
                    ? 'bg-sky-50 border-sky-400 text-sky-950 font-bold shadow-xs'
                    : 'bg-white border-slate-200 text-slate-600 hover:bg-slate-50'
                }`}
              >
                <UserCheck className={`w-4 h-4 shrink-0 ${deliveryChannel === 'in_person' ? 'text-sky-600' : 'text-slate-400'}`} />
                <div className="min-w-0">
                  <p className="leading-tight">Entrega presencial / ventanilla (física)</p>
                  <p className="text-[10px] font-normal text-slate-500">Entregado en mano / CD / físico · Salud360 NO envía correo</p>
                </div>
              </button>
            </div>

            {isExternalChannel && (
              <div className="rounded-lg border border-indigo-200 bg-white p-2.5 space-y-2">
                <div className="flex items-center gap-1.5 text-[11px] font-bold text-indigo-800">
                  <BellOff className="w-3.5 h-3.5 text-indigo-600 shrink-0" />
                  <span>Sin correo automático — control de auditoría y SLA activos</span>
                </div>
                <div className="space-y-1">
                  <Label className="text-[11px] font-semibold text-slate-700">
                    Constancia de entrega {deliveryChannel === 'in_person' ? 'presencial' : 'por correo corporativo'}{' '}
                    <span className="text-red-500">*</span>
                  </Label>
                  <Input
                    value={externalDeliveryNotes}
                    onChange={e => setExternalDeliveryNotes(e.target.value)}
                    placeholder={
                      deliveryChannel === 'in_person'
                        ? 'Ej: Entregado en ventanilla al titular con firma de recibido'
                        : 'Ej: Enviado desde archivo@clinica.com el 09/12 a las 18:10'
                    }
                    className="h-8 text-xs bg-slate-50 border-indigo-200"
                  />
                </div>
              </div>
            )}
          </div>
        )}
      </div>

      {/* ── 1. Appointment toggle (only when appointments module is enabled) ─ */}
      {enableAppointments && (
      <>
      <button
        type="button"
        onClick={() => setShowAppt(!showAppt)}
        className={`w-full flex items-center justify-between px-4 py-2.5 rounded-xl border text-sm font-semibold transition-colors ${
          showAppt
            ? 'bg-teal-700 text-white border-teal-700 shadow-sm'
            : 'bg-teal-50 text-teal-700 border-teal-200 hover:bg-teal-100'
        }`}
      >
        <span className="flex items-center gap-2">
          <CalendarPlus className="w-4 h-4" />
          Asignar Cita Médica
          {hasAppointment && (
            <span className="ml-1 text-[10px] font-bold bg-white/20 border border-white/30 px-1.5 py-0.5 rounded-full">
              {apptDate} {apptTime}
            </span>
          )}
        </span>
        {showAppt ? <ChevronUp className="w-4 h-4" /> : <ChevronDown className="w-4 h-4" />}
      </button>

      {showAppt && (
        <div className="bg-teal-50/80 border border-teal-200 rounded-xl p-4 space-y-3 animate-in fade-in slide-in-from-top-2 duration-200">
          <p className="text-[11px] text-teal-700 font-bold uppercase tracking-wider">
            📅 Detalles de la Cita — se enviará confirmación automática
          </p>
          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-1">
              <Label className="text-xs font-semibold text-slate-600">Fecha *</Label>
              <Input
                type="date"
                value={apptDate}
                onChange={e => handleDateChange(e.target.value)}
                className="h-9 text-sm border-teal-200 bg-white"
                min={new Date().toISOString().split('T')[0]}
              />
            </div>
            <div className="space-y-1">
              <Label className="text-xs font-semibold text-slate-600">Hora *</Label>
              <Input
                type="time"
                value={apptTime}
                onChange={e => handleTimeChange(e.target.value)}
                className="h-9 text-sm border-teal-200 bg-white"
              />
            </div>
          </div>
          <div className="space-y-1">
            <div className="flex justify-between items-end">
              <Label className="text-xs font-semibold text-slate-600">Doctor / Médico</Label>
              <CatalogManager institutionId={requestData.institutionId} doctors={doctors} specialties={specialties} />
            </div>
            <Select value={apptDoctor} onValueChange={handleDoctorChange}>
              <SelectTrigger className="h-9 text-sm border-teal-200 bg-white">
                <SelectValue placeholder="Seleccione un médico..." />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="none" disabled className="hidden">Seleccione...</SelectItem>
                {doctors.map(d => (
                  <SelectItem key={d.id} value={d.name}>{d.name}</SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <div className="space-y-1">
            <Label className="text-xs font-semibold text-slate-600">Especialidad</Label>
            <Select value={apptSpecialty} onValueChange={handleSpecChange}>
              <SelectTrigger className="h-9 text-sm border-teal-200 bg-white">
                <SelectValue placeholder="Seleccione una especialidad..." />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="none" disabled className="hidden">Seleccione...</SelectItem>
                {specialties.map(s => (
                  <SelectItem key={s.id} value={s.name}>{s.name}</SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          {branches.length > 0 && (
            <div className="space-y-1">
              <Label className="text-xs font-semibold text-slate-600">Sede / Sucursal</Label>
              <Select value={apptBranchId} onValueChange={handleBranchChange}>
                <SelectTrigger className="h-9 text-sm border-teal-200 bg-white">
                  <SelectValue placeholder="Seleccione la sede..." />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="none">Sin sede específica</SelectItem>
                  {branches.filter(b => b.active).map(b => (
                    <SelectItem key={b.id} value={b.id}>
                      {b.name} — {b.address}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          )}
          {apptDate && (
            <p className="text-[11px] text-teal-700 flex items-center gap-1.5">
              ⏰ Se programarán recordatorios automáticos 24h y 2h antes de la cita.
            </p>
          )}
        </div>
      )}
      </>
      )}

      {/* ── 2. Template picker ────────────────────────────────────────────── */}
      {templates.length > 0 && (
        <div className="space-y-1.5">
          <Label className="text-xs font-semibold text-slate-500 uppercase tracking-wider flex items-center gap-1">
            <FileText className="w-3.5 h-3.5" /> Plantilla de Respuesta
          </Label>
          <select
            onChange={e => {
              const tmpl = templates.find(t => t.id === e.target.value)
              if (tmpl) applyTemplate(tmpl)
              e.target.value = ''
            }}
            defaultValue=""
            className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm text-slate-700 focus:outline-none focus:ring-2 focus:ring-teal-600"
          >
            <option value="" disabled>— Seleccionar plantilla —</option>
            {templates.map(t => (
              <option key={t.id} value={t.id}>{t.name}</option>
            ))}
          </select>
          <p className="text-[11px] text-slate-400">
            Completa automáticamente variables del paciente
            {hasAppointment && <span className="text-teal-600 font-medium"> y de la cita asignada</span>}.
          </p>
        </div>
      )}

      {/* ── 3. Comment / Response ─────────────────────────────────────────── */}
      <div className="space-y-1.5">
        <Label className="text-xs font-semibold text-slate-500 uppercase tracking-wider">
          Respuesta / Comentario Interno
        </Label>
        <Textarea
          ref={textareaRef}
          name="comment"
          value={comment}
          onChange={e => setComment(e.target.value)}
          placeholder="Escriba la respuesta o seleccione una plantilla arriba..."
          className="min-h-[120px] border-slate-200 text-sm resize-y bg-white"
        />
      </div>

      {/* ── 4. Modern File Attachments Picker ─────────────────────────────── */}
      <div className="space-y-2">
        <Label className="text-xs font-semibold text-slate-500 uppercase tracking-wider">
          {isExternalChannel
            ? 'Evidencia Interna Opcional (Pantallazo correo / Acta firmada)'
            : enableHybridDelivery
            ? 'Documentos de Respuesta (PDF / HC hasta 100 MB)'
            : 'Adjuntar Archivos de Respuesta (PDF / Imágenes)'}
        </Label>
        <input
          ref={fileInputRef}
          type="file"
          multiple
          accept=".pdf,image/*,.zip,.docx"
          onChange={handleFilesSelected}
          className="hidden"
        />
        <button
          type="button"
          onClick={() => fileInputRef.current?.click()}
          className="w-full flex items-center justify-center gap-2 px-3 py-2.5 rounded-xl border border-dashed border-slate-300 bg-slate-50/70 hover:bg-teal-50/50 hover:border-teal-400 text-xs font-semibold text-slate-600 hover:text-teal-700 transition-colors"
        >
          <Upload className="h-4 w-4 text-teal-600" />
          <span>
            {isExternalChannel
              ? 'Adjuntar soporte interno opcional (NO se envía por correo)'
              : 'Seleccionar archivos para enviar al paciente'}
          </span>
        </button>

        {selectedFiles.length > 0 && (
          <div className="space-y-1.5 pt-1">
            {selectedFiles.map((file, idx) => (
              <div
                key={`${file.name}-${idx}`}
                className="flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-lg bg-teal-50 border border-teal-200 text-xs"
              >
                <span className="truncate font-medium text-teal-900" title={file.name}>
                  📎 {file.name}
                </span>
                <div className="flex items-center gap-1.5 shrink-0">
                  <span className="text-[10px] text-teal-600">
                    {formatBytes(file.size)}
                  </span>
                  <button
                    type="button"
                    onClick={() => removeFile(idx)}
                    className="text-teal-600 hover:text-rose-600 transition-colors"
                    title="Quitar archivo"
                  >
                    <X className="h-3.5 w-3.5" />
                  </button>
                </div>
              </div>
            ))}

            {/* Indicador automático de Entrega Híbrida (solo cuando se envía por plataforma) */}
            {enableHybridDelivery && !isExternalChannel && (
              <div
                className={`rounded-xl border px-3 py-2 text-[11px] font-medium flex items-start gap-2 ${
                  hybridEval.mode === 'secure_link'
                    ? 'bg-sky-50 border-sky-200 text-sky-900'
                    : 'bg-emerald-50 border-emerald-200 text-emerald-900'
                }`}
              >
                {hybridEval.mode === 'secure_link' ? (
                  <>
                    <Link2 className="w-3.5 h-3.5 text-sky-600 shrink-0 mt-0.5" />
                    <span>
                      <strong>Entrega Híbrida → Enlace Seguro MinIO:</strong> {formatBytes(hybridEval.totalBytes)} (≥ {hybridThresholdMB} MB). Se enviará un enlace cifrado vigente por {deliveryLinkExpiryDays} días.
                    </span>
                  </>
                ) : (
                  <>
                    <Paperclip className="w-3.5 h-3.5 text-emerald-600 shrink-0 mt-0.5" />
                    <span>
                      <strong>Entrega Híbrida → Adjunto en Correo:</strong> {formatBytes(hybridEval.totalBytes)} ({'<'} {hybridThresholdMB} MB). Se adjuntará directo en el correo Brevo.
                    </span>
                  </>
                )}
              </div>
            )}
          </div>
        )}
      </div>

      {/* ── 5. Gobernanza de Auditoría HC / Envío Directo por Gestión Documental ─ */}
      {enableClinicalAudit && (
        <div className="space-y-2">
          {auditStatus === 'approved_total' && (
            <div className="rounded-xl border border-emerald-200 bg-emerald-50 px-3 py-2 text-[11px] text-emerald-800 flex items-center gap-2 font-medium">
              <ShieldCheck className="w-4 h-4 text-emerald-600 shrink-0" />
              <span>Aprobación Total del Auditor — Autorizada para envío por Gestión Documental.</span>
            </div>
          )}
          {auditStatus === 'approved_partial' && (
            <div className="rounded-xl border border-amber-200 bg-amber-50 px-3 py-2 text-[11px] text-amber-900 space-y-1">
              <p className="font-bold flex items-center gap-1.5">
                <AlertTriangle className="w-3.5 h-3.5 text-amber-600 shrink-0" />
                Aprobación Parcial del Auditor
              </p>
              {auditAuthorizedScope && <p className="leading-snug">Enviar solo: {auditAuthorizedScope}</p>}
              <p className="text-[10px] text-amber-800 leading-snug">
                Si queda un documento pendiente (ej. Epicrisis), selecciona <strong>🟠 Entrega Parcial</strong> para notificar al paciente sin cerrar el seguimiento.
              </p>
            </div>
          )}
          {auditStatus === 'returned_to_audit' && (
            <div className="rounded-xl border border-orange-300 bg-orange-50 px-3 py-2 text-[11px] text-orange-900 flex items-start gap-2">
              <AlertTriangle className="w-4 h-4 text-orange-600 shrink-0 mt-0.5" />
              <span>Devuelta a Auditoría — espera el nuevo dictamen del Auditor antes de enviar documentos al paciente.</span>
            </div>
          )}
          {auditStatus === 'denied' && (
            <div className="rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 text-[11px] text-rose-800 flex items-start gap-2">
              <AlertTriangle className="w-4 h-4 text-rose-600 shrink-0 mt-0.5" />
              <span>Negada por Auditoría — solo se permite notificar la respuesta de negativa (sin adjuntar historia clínica).</span>
            </div>
          )}
          {needsAuditOrDirect && (
            <div className="rounded-xl border border-purple-200 bg-purple-50/60 p-3 space-y-2">
              <label className="flex items-start gap-2 text-xs font-semibold text-purple-950 cursor-pointer">
                <input
                  type="checkbox"
                  checked={directWithoutAudit}
                  onChange={e => setDirectWithoutAudit(e.target.checked)}
                  className="mt-0.5"
                />
                <span>Envío directo por Gestión Documental (sin auditoría previa)</span>
              </label>
              {directWithoutAudit ? (
                <Input
                  value={directReason}
                  onChange={e => setDirectReason(e.target.value)}
                  placeholder="Motivo / protocolo (ej: Titular verificado en ventanilla) *"
                  className="h-8 text-xs bg-white border-purple-200"
                />
              ) : (
                <p className="text-[11px] text-purple-800/80 leading-snug">
                  Para responder o enviar documentos debes esperar aprobación del Auditor o activar el envío directo según protocolo interno.
                </p>
              )}
            </div>
          )}
        </div>
      )}

      {formError && (
        <div className="rounded-xl border border-rose-200 bg-rose-50 px-3 py-2.5 text-xs text-rose-800 font-medium flex items-start gap-2">
          <AlertTriangle className="w-4 h-4 text-rose-600 shrink-0 mt-0.5" />
          <span>{formError}</span>
        </div>
      )}

      {/* Submit button */}
      <Button
        type="submit"
        disabled={isLoading}
        className={`w-full font-semibold h-10 rounded-xl shadow-sm transition-all duration-200 ${
          done
            ? 'bg-emerald-600 hover:bg-emerald-700'
            : hasAppointment
            ? 'bg-teal-600 hover:bg-teal-700'
            : 'bg-teal-700 hover:bg-teal-800'
        }`}
      >
        {isLoading ? (
          <Loader2 className="w-4 h-4 mr-2 animate-spin" />
        ) : done ? (
          <CheckCircle2 className="w-4 h-4 mr-2" />
        ) : (
          <Send className="w-4 h-4 mr-2" />
        )}
        {submitLabel()}
      </Button>
    </form>
  )
}
