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
} from 'lucide-react'
import type { ResponseTemplate } from '@/app/admin/settings/template-actions'
import { CatalogManager } from './catalog-manager'
import type { Doctor, Specialty } from '@/app/admin/requests/catalog-actions'
import type { Branch } from '@/app/admin/requests/branches-actions'

interface Props {
  action: (fd: FormData) => void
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
  const [done, setDone]                           = useState(false)
  const [isLoading, setIsLoading]                 = useState(false)
  const [isTakingLong, setIsTakingLong]           = useState(false)
  const textareaRef  = useRef<HTMLTextAreaElement>(null)
  const fileInputRef = useRef<HTMLInputElement>(null)
  const formRef      = useRef<HTMLFormElement>(null)

  const hasAppointment = !!(apptDate && apptTime)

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
    }
    if (fileInputRef.current) fileInputRef.current.value = ''
  }

  const removeFile = (index: number) => {
    setSelectedFiles(prev => prev.filter((_, i) => i !== index))
  }

  const handleSubmit = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault()
    if (isLoading) return

    const fd = new FormData()
    fd.set('status',              status)
    fd.set('comment',             comment)
    fd.set('appt_date',           apptDate)
    fd.set('appt_time',           apptTime)
    fd.set('appt_doctor',         apptDoctor === 'none' ? '' : apptDoctor)
    fd.set('appt_specialty',      apptSpecialty === 'none' ? '' : apptSpecialty)
    fd.set('appt_branch_name',    apptBranch)
    fd.set('appt_branch_address', apptBranchAddress)

    for (const file of selectedFiles) {
      fd.append('attachments', file)
    }

    setIsLoading(true)
    setIsTakingLong(false)

    const longTimer = setTimeout(() => setIsTakingLong(true), 2000)

    try {
      await (action as (fd: FormData) => Promise<void>)(fd)
      setDone(true)
      setSelectedFiles([])
      setAutoSwitched(false)
      setTimeout(() => setDone(false), 3000)
    } finally {
      clearTimeout(longTimer)
      setIsLoading(false)
      setIsTakingLong(false)
    }
  }

  const submitLabel = () => {
    if (isLoading) {
      if (isTakingLong) return 'Enviando... por favor espere'
      return hasAppointment
        ? 'Guardando cita y notificando...'
        : 'Guardando y notificando...'
    }
    if (done) {
      return hasAppointment ? '¡Cita asignada y notificada!' : '¡Guardado y notificado!'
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
            <span className="inline-flex items-center gap-1 text-[10px] font-semibold text-teal-700 bg-teal-50 border border-teal-200 px-2 py-0.5 rounded-full">
              <Sparkles className="w-2.5 h-2.5" /> Auto: Respondida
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
            <SelectItem value="responded">✅ Respondida — Notifica al paciente</SelectItem>
            <SelectItem value="closed">🟢 Cerrada</SelectItem>
            <SelectItem value="escalated">🔴 Escalada</SelectItem>
          </SelectContent>
        </Select>
      </div>

      {/* ── 1. Appointment toggle ─────────────────────────────────────────── */}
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
          Adjuntar Archivos de Respuesta (PDF / Imágenes)
        </Label>
        <input
          ref={fileInputRef}
          type="file"
          multiple
          accept=".pdf,image/*"
          onChange={handleFilesSelected}
          className="hidden"
        />
        <button
          type="button"
          onClick={() => fileInputRef.current?.click()}
          className="w-full flex items-center justify-center gap-2 px-3 py-2.5 rounded-xl border border-dashed border-slate-300 bg-slate-50/70 hover:bg-teal-50/50 hover:border-teal-400 text-xs font-semibold text-slate-600 hover:text-teal-700 transition-colors"
        >
          <Upload className="h-4 w-4 text-teal-600" />
          <span>Seleccionar archivos para enviar al paciente</span>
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
                    {(file.size / 1024).toFixed(0)} KB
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
          </div>
        )}
      </div>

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
