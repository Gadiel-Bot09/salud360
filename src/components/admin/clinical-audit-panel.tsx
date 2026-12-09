'use client'

import { useState, useTransition } from 'react'
import { useRouter } from 'next/navigation'
import Link from 'next/link'
import { Button } from '@/components/ui/button'
import { Label } from '@/components/ui/label'
import { Textarea } from '@/components/ui/textarea'
import { Input } from '@/components/ui/input'
import {
  assignRequestToAuditor,
  returnRequestToAuditor,
  submitAuditDecision,
  revokeDeliveryLink,
} from '@/app/admin/requests/audit-actions'
import {
  AUDIT_STATUS_META,
  DELIVERY_CHANNEL_META,
  formatBytes,
  formatAuditorOptionLabel,
  normalizeAuditStatus,
  isRequestOpenForAudit,
  type AuditDecision,
  type AuditStatus,
  type DeliveryChannel,
  type DeliveryLinkRecord,
} from '@/lib/clinical-audit'
import { formatCO } from '@/lib/utils'
import {
  ShieldCheck,
  UserCheck,
  CheckCircle2,
  AlertTriangle,
  XCircle,
  Loader2,
  Link2,
  Copy,
  Check,
  Ban,
  Download,
  FileCheck2,
  RotateCcw,
  PackageCheck,
} from 'lucide-react'

export interface AuditorCandidate {
  id: string
  full_name: string | null
  email: string
  role_name: string
  is_dedicated_auditor?: boolean
}

interface Props {
  requestId: string
  requestStatus?: string
  auditStatus: AuditStatus
  assignedAuditorId: string | null
  assignedAuditorName: string | null
  auditDecisionNotes: string | null
  auditAuthorizedScope: string | null
  auditAssignedAt: string | null
  auditDecidedAt: string | null
  directDeliveryWithoutAudit: boolean
  directDeliveryReason: string | null
  deliveredAt: string | null
  partialDeliveredAt?: string | null
  pendingDocumentsNotes?: string | null
  auditReturnReason?: string | null
  auditReturnedAt?: string | null
  auditReturnedByName?: string | null
  auditPreviousStatus?: string | null
  auditReturnCount?: number
  latestDeliveryChannel?: DeliveryChannel | null
  auditors: AuditorCandidate[]
  canAssign: boolean
  canDecide: boolean
  deliveryLinks: DeliveryLinkRecord[]
  appOrigin: string
}

export function ClinicalAuditPanel({
  requestId,
  requestStatus = 'received',
  auditStatus,
  assignedAuditorId,
  assignedAuditorName,
  auditDecisionNotes,
  auditAuthorizedScope,
  auditDecidedAt,
  directDeliveryWithoutAudit,
  directDeliveryReason,
  deliveredAt,
  partialDeliveredAt = null,
  pendingDocumentsNotes = null,
  auditReturnReason = null,
  auditReturnedAt = null,
  auditReturnedByName = null,
  auditPreviousStatus = null,
  auditReturnCount = 0,
  latestDeliveryChannel = null,
  auditors,
  canAssign,
  canDecide,
  deliveryLinks,
  appOrigin,
}: Props) {
  const router = useRouter()
  const [isPending, startTransition] = useTransition()

  // Assign form state
  const initialAuditorId = assignedAuditorId && auditors.some(a => a.id === assignedAuditorId)
    ? assignedAuditorId
    : ''
  const [selectedAuditor, setSelectedAuditor] = useState(initialAuditorId)
  const [assignNotes, setAssignNotes] = useState('')
  const [showAssignForm, setShowAssignForm] = useState(false)

  // Return to Audit form state (Gestión Documental -> Auditoría)
  const [showReturnForm, setShowReturnForm] = useState(false)
  const [returnAuditorId, setReturnAuditorId] = useState(initialAuditorId || auditors[0]?.id || '')
  const [returnReason, setReturnReason] = useState('')

  // Decision form state
  const [decision, setDecision] = useState<AuditDecision | null>(null)
  const [authorizedScope, setAuthorizedScope] = useState(auditAuthorizedScope || '')
  const [decisionNotes, setDecisionNotes] = useState(auditDecisionNotes || '')
  // Desmarcado por defecto para que Gestión Documental valide la negativa antes de notificar al paciente
  const [notifyPatientOnDeny, setNotifyPatientOnDeny] = useState(false)

  // Feedback
  const [feedback, setFeedback] = useState<{ type: 'ok' | 'err'; text: string } | null>(null)
  const [copiedId, setCopiedId] = useState<string | null>(null)

  const statusMeta = AUDIT_STATUS_META[auditStatus]
  const isOpen = isRequestOpenForAudit({ status: requestStatus, deliveredAt })
  const isPartialDelivery = requestStatus === 'partial_delivery'
  const canReturnToAudit =
    canAssign &&
    (auditStatus === 'approved_total' ||
      auditStatus === 'approved_partial' ||
      auditStatus === 'denied' ||
      isPartialDelivery)

  const step1Done = true
  const step2Done =
    auditStatus === 'approved_total' ||
    (auditStatus === 'approved_partial' && !isOpen) ||
    auditStatus === 'denied' ||
    directDeliveryWithoutAudit
  const step3Done = Boolean(deliveredAt) || requestStatus === 'responded' || requestStatus === 'closed'

  const handleAssign = () => {
    setFeedback(null)
    startTransition(async () => {
      const res = await assignRequestToAuditor({
        requestId,
        auditorId: selectedAuditor,
        notes: assignNotes,
      })
      if (!res.success) {
        setFeedback({ type: 'err', text: res.error || 'Error al asignar auditor.' })
        return
      }
      setFeedback({ type: 'ok', text: 'Solicitud asignada a Auditoría Médica/Legal correctamente.' })
      setShowAssignForm(false)
      setAssignNotes('')
      router.refresh()
    })
  }

  const handleReturnToAudit = () => {
    setFeedback(null)
    startTransition(async () => {
      const res = await returnRequestToAuditor({
        requestId,
        auditorId: returnAuditorId || assignedAuditorId || undefined,
        reason: returnReason,
      })
      if (!res.success) {
        setFeedback({ type: 'err', text: res.error || 'No se pudo devolver el expediente a Auditoría.' })
        return
      }
      setFeedback({
        type: 'ok',
        text: 'Expediente devuelto a Auditoría Médica/Legal para nueva revisión.',
      })
      setShowReturnForm(false)
      setReturnReason('')
      router.refresh()
    })
  }

  const handleDecision = () => {
    if (!decision) return
    setFeedback(null)
    startTransition(async () => {
      const res = await submitAuditDecision({
        requestId,
        decision,
        authorizedScope,
        notes: decisionNotes,
        notifyPatientOnDeny,
      })
      if (!res.success) {
        setFeedback({ type: 'err', text: res.error || 'No se pudo registrar el dictamen.' })
        return
      }
      setFeedback({
        type: 'ok',
        text: `Dictamen "${AUDIT_STATUS_META[decision].label}" registrado con éxito.`,
      })
      setDecision(null)
      router.refresh()
    })
  }

  const handleRevoke = (linkId: string) => {
    setFeedback(null)
    startTransition(async () => {
      const res = await revokeDeliveryLink({ linkId, requestId })
      if (!res.success) {
        setFeedback({ type: 'err', text: res.error || 'Error al revocar enlace.' })
        return
      }
      setFeedback({ type: 'ok', text: 'Enlace de descarga revocado por seguridad.' })
      router.refresh()
    })
  }

  const copyLink = async (id: string, url: string) => {
    try {
      await navigator.clipboard.writeText(url)
      setCopiedId(id)
      setTimeout(() => setCopiedId(null), 1800)
    } catch {
      /* ignore */
    }
  }

  return (
    <div className="bg-white rounded-2xl border border-purple-200 shadow-sm overflow-hidden">
      {/* Header */}
      <div className="px-6 py-4 bg-gradient-to-r from-purple-900 via-indigo-900 to-slate-900 text-white flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="flex items-center gap-2.5">
          <div className="w-9 h-9 rounded-xl bg-white/10 border border-white/20 flex items-center justify-center shrink-0">
            <ShieldCheck className="w-5 h-5 text-purple-200" />
          </div>
          <div>
            <h2 className="text-sm font-bold uppercase tracking-wider">
              Flujo de Auditoría Médica/Legal y Gestión Documental
            </h2>
            <p className="text-xs text-purple-200/90 mt-0.5">
              Control de autorización total, parcial, negativa o entrega directa con trazabilidad normativa
            </p>
          </div>
        </div>
        <span className={`inline-flex items-center gap-1.5 text-xs font-bold px-3 py-1 rounded-full border shrink-0 ${statusMeta.badgeClass}`}>
          <span className={`w-2 h-2 rounded-full ${statusMeta.dotClass}`} />
          {statusMeta.label}
        </span>
      </div>

      <div className="p-6 space-y-5">
        {/* 3-Step Visual Stepper */}
        <div className="grid grid-cols-3 gap-2">
          <div className={`rounded-xl border px-3 py-2.5 ${step1Done ? 'bg-teal-50/70 border-teal-200' : 'bg-slate-50 border-slate-200'}`}>
            <p className="text-[10px] font-bold uppercase tracking-wider text-teal-700">1. Radicación</p>
            <p className="text-xs font-semibold text-slate-800 mt-0.5">Soportes y formato recibidos</p>
          </div>
          <div
            className={`rounded-xl border px-3 py-2.5 ${
              auditStatus === 'denied'
                ? 'bg-rose-50/70 border-rose-200'
                : auditStatus === 'returned_to_audit'
                ? 'bg-orange-50 border-orange-300'
                : auditStatus === 'approved_partial'
                ? 'bg-amber-50/70 border-amber-200'
                : step2Done
                ? 'bg-emerald-50/70 border-emerald-200'
                : auditStatus === 'in_audit'
                ? 'bg-purple-50/70 border-purple-200'
                : 'bg-slate-50 border-slate-200'
            }`}
          >
            <p className="text-[10px] font-bold uppercase tracking-wider text-purple-700">2. Auditoría HC</p>
            <p className="text-xs font-semibold text-slate-800 mt-0.5 truncate">
              {directDeliveryWithoutAudit
                ? 'Envío directo (sin auditoría)'
                : auditStatus === 'returned_to_audit'
                ? `↩️ Devuelta${assignedAuditorName ? ` · ${assignedAuditorName}` : ''}`
                : auditStatus === 'approved_partial' && isOpen
                ? `Parcial · Falta aprobar resto`
                : assignedAuditorName
                ? `${statusMeta.shortLabel} · ${assignedAuditorName}`
                : statusMeta.shortLabel}
            </p>
          </div>
          <div
            className={`rounded-xl border px-3 py-2.5 ${
              step3Done
                ? 'bg-emerald-50/70 border-emerald-200'
                : isPartialDelivery
                ? 'bg-orange-50/80 border-orange-300'
                : 'bg-slate-50 border-slate-200'
            }`}
          >
            <p className="text-[10px] font-bold uppercase tracking-wider text-indigo-700">3. Gestión Documental</p>
            <p className="text-xs font-semibold text-slate-800 mt-0.5 truncate">
              {step3Done
                ? deliveredAt
                  ? `Entregada ${formatCO(new Date(deliveredAt), 'd MMM · HH:mm')}`
                  : 'Entregada / Cerrada'
                : isPartialDelivery
                ? `🟠 Parcial enviada · Falta resto`
                : auditStatus === 'approved_total' || auditStatus === 'approved_partial'
                ? 'Lista para envío →'
                : auditStatus === 'returned_to_audit'
                ? 'Esperando re-revisión'
                : 'Pendiente de envío'}
            </p>
            {latestDeliveryChannel && latestDeliveryChannel !== 'platform' && (step3Done || isPartialDelivery) && (
              <p className="text-[10px] font-bold text-indigo-700 mt-0.5 truncate">
                Canal: {DELIVERY_CHANNEL_META[latestDeliveryChannel].shortLabel} (sin correo auto)
              </p>
            )}
          </div>
        </div>

        {/* Returned to Audit Highlight Banner */}
        {auditStatus === 'returned_to_audit' && (
          <div className="rounded-xl border-2 border-orange-300 bg-orange-50 p-4 space-y-2">
            <div className="flex items-center justify-between gap-2 flex-wrap">
              <span className="text-xs font-extrabold uppercase tracking-wider text-orange-900 flex items-center gap-1.5">
                <RotateCcw className="w-4 h-4 text-orange-600" />
                Devuelta por Gestión Documental para Re-revisión
                {auditReturnCount > 0 && (
                  <span className="text-[10px] font-bold bg-orange-200/80 text-orange-950 px-2 py-0.5 rounded-full">
                    Devolución #{auditReturnCount}
                  </span>
                )}
              </span>
              {auditReturnedAt && (
                <span className="text-[11px] text-orange-800">
                  {auditReturnedByName ? `${auditReturnedByName} · ` : ''}
                  {formatCO(new Date(auditReturnedAt), 'd MMM yyyy · HH:mm')}
                </span>
              )}
            </div>
            {auditPreviousStatus && (
              <p className="text-[11px] font-semibold text-orange-800">
                Dictamen anterior: <span className="underline">{AUDIT_STATUS_META[normalizeAuditStatus(auditPreviousStatus)].label}</span>
              </p>
            )}
            {auditReturnReason && (
              <div className="bg-white/90 rounded-lg border border-orange-200 px-3 py-2 text-xs text-slate-800 whitespace-pre-wrap leading-relaxed">
                <span className="font-bold text-orange-900">Motivo / Anomalía reportada: </span>
                {auditReturnReason}
              </div>
            )}
          </div>
        )}

        {/* Active Partial Delivery Tracking Banner */}
        {isPartialDelivery && (
          <div className="rounded-xl border border-orange-300 bg-orange-50/70 px-4 py-3 text-xs text-orange-950 space-y-1">
            <div className="flex items-center justify-between gap-2 flex-wrap">
              <p className="font-bold flex items-center gap-1.5 text-orange-900">
                <PackageCheck className="w-4 h-4 text-orange-600" />
                Entrega Parcial enviada — Caso abierto en seguimiento
              </p>
              {partialDeliveredAt && (
                <span className="text-[11px] text-orange-700">
                  Último envío parcial: {formatCO(new Date(partialDeliveredAt), 'd MMM yyyy · HH:mm')}
                </span>
              )}
            </div>
            {pendingDocumentsNotes && (
              <p className="text-orange-900">
                <strong>Documentación pendiente:</strong> {pendingDocumentsNotes}
              </p>
            )}
            <p className="text-[11px] text-orange-800/90">
              Este expediente permanece visible en pendientes del Auditor y con reloj SLA activo hasta aprobar y entregar la totalidad del paquete.
            </p>
          </div>
        )}

        {/* Current Decision Summary Box */}
        {(auditStatus === 'approved_total' || auditStatus === 'approved_partial' || auditStatus === 'denied') && (
          <div
            className={`rounded-xl border p-4 space-y-2 ${
              auditStatus === 'approved_total'
                ? 'bg-emerald-50/70 border-emerald-200'
                : auditStatus === 'approved_partial'
                ? 'bg-amber-50/70 border-amber-200'
                : 'bg-rose-50/70 border-rose-200'
            }`}
          >
            <div className="flex items-center justify-between gap-2 flex-wrap">
              <span className="text-xs font-bold uppercase tracking-wider text-slate-800 flex items-center gap-1.5">
                {auditStatus === 'approved_total' && <CheckCircle2 className="w-4 h-4 text-emerald-600" />}
                {auditStatus === 'approved_partial' && <AlertTriangle className="w-4 h-4 text-amber-600" />}
                {auditStatus === 'denied' && <XCircle className="w-4 h-4 text-rose-600" />}
                Dictamen: {statusMeta.label}
              </span>
              {auditDecidedAt && (
                <span className="text-[11px] text-slate-500">
                  {assignedAuditorName ? `${assignedAuditorName} · ` : ''}
                  {formatCO(new Date(auditDecidedAt), 'd MMM yyyy · HH:mm')}
                </span>
              )}
            </div>
            {auditAuthorizedScope && (
              <div className="bg-white/80 rounded-lg border border-amber-200 px-3 py-2 text-xs text-slate-800">
                <span className="font-bold text-amber-800">Alcance / Folios Autorizados: </span>
                {auditAuthorizedScope}
              </div>
            )}
            {auditDecisionNotes && (
              <p className="text-xs text-slate-700 leading-relaxed whitespace-pre-wrap">{auditDecisionNotes}</p>
            )}
          </div>
        )}

        {/* Direct delivery without audit badge */}
        {directDeliveryWithoutAudit && (
          <div className="rounded-xl border border-sky-200 bg-sky-50/70 px-4 py-3 text-xs text-sky-900 space-y-1">
            <p className="font-bold flex items-center gap-1.5">
              <FileCheck2 className="w-4 h-4 text-sky-600" />
              Entregada directamente por Gestión Documental (sin auditoría previa)
            </p>
            {directDeliveryReason && (
              <p className="text-sky-800">Motivo registrado: {directDeliveryReason}</p>
            )}
          </div>
        )}

        {/* Action Row: Assign Auditor + Dictamen Buttons */}
        <div className="flex flex-wrap items-center gap-2.5 pt-1">
          {canAssign && (
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => {
                setShowAssignForm(prev => !prev)
                setShowReturnForm(false)
                setDecision(null)
              }}
              className="gap-1.5 border-purple-200 text-purple-800 bg-purple-50/50 hover:bg-purple-100"
            >
              <UserCheck className="w-4 h-4" />
              {assignedAuditorId ? 'Reasignar Auditor' : 'Asignar a Auditor'}
            </Button>
          )}

          {canReturnToAudit && (
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => {
                setShowReturnForm(prev => !prev)
                setShowAssignForm(false)
                setDecision(null)
              }}
              className="gap-1.5 border-orange-300 text-orange-900 bg-orange-50 hover:bg-orange-100 font-semibold"
            >
              <RotateCcw className="w-4 h-4" />
              Devolver a Auditoría
            </Button>
          )}

          {canDecide && (
            <>
              <Button
                type="button"
                size="sm"
                variant={decision === 'approved_total' ? 'default' : 'outline'}
                onClick={() => {
                  setDecision(decision === 'approved_total' ? null : 'approved_total')
                  setShowAssignForm(false)
                  setShowReturnForm(false)
                }}
                className={
                  decision === 'approved_total'
                    ? 'bg-emerald-600 hover:bg-emerald-700 text-white gap-1.5'
                    : 'border-emerald-200 text-emerald-700 hover:bg-emerald-50 gap-1.5'
                }
              >
                <CheckCircle2 className="w-4 h-4" />
                Aprobar Total
              </Button>

              <Button
                type="button"
                size="sm"
                variant={decision === 'approved_partial' ? 'default' : 'outline'}
                onClick={() => {
                  setDecision(decision === 'approved_partial' ? null : 'approved_partial')
                  setShowAssignForm(false)
                  setShowReturnForm(false)
                }}
                className={
                  decision === 'approved_partial'
                    ? 'bg-amber-600 hover:bg-amber-700 text-white gap-1.5'
                    : 'border-amber-200 text-amber-800 hover:bg-amber-50 gap-1.5'
                }
              >
                <AlertTriangle className="w-4 h-4" />
                Aprobar Parcial
              </Button>

              <Button
                type="button"
                size="sm"
                variant={decision === 'denied' ? 'default' : 'outline'}
                onClick={() => {
                  setDecision(decision === 'denied' ? null : 'denied')
                  setShowAssignForm(false)
                  setShowReturnForm(false)
                }}
                className={
                  decision === 'denied'
                    ? 'bg-rose-600 hover:bg-rose-700 text-white gap-1.5'
                    : 'border-rose-200 text-rose-700 hover:bg-rose-50 gap-1.5'
                }
              >
                <XCircle className="w-4 h-4" />
                Negar
              </Button>
            </>
          )}
        </div>

        {/* Assign Auditor Collapsible Form */}
        {showAssignForm && (
          <div className="rounded-xl border border-purple-200 bg-purple-50/40 p-4 space-y-3 animate-in fade-in">
            <div className="space-y-1.5">
              <Label className="text-xs font-bold text-purple-900">Seleccionar Auditor Médico / Legal</Label>
              {auditors.length === 0 ? (
                <div className="rounded-lg border border-amber-200 bg-amber-50 px-3 py-2.5 text-xs text-amber-900">
                  No hay usuarios activos con rol <strong>Auditor</strong> en esta institución.{' '}
                  <Link href="/admin/users" className="underline font-semibold hover:text-amber-950">
                    Crear usuario Auditor →
                  </Link>
                </div>
              ) : (
                <>
                  <select
                    value={selectedAuditor}
                    onChange={e => setSelectedAuditor(e.target.value)}
                    className="flex h-10 w-full rounded-lg border border-purple-200 bg-white px-3 text-sm focus:outline-none focus:ring-2 focus:ring-purple-600"
                  >
                    <option value="">— Seleccione un auditor —</option>
                    {auditors.map(a => (
                      <option key={a.id} value={a.id}>
                        {formatAuditorOptionLabel(a)}
                      </option>
                    ))}
                  </select>
                  {auditors.every(a => a.is_dedicated_auditor === false) && (
                    <p className="text-[11px] text-amber-700">
                      Aún no hay usuarios con rol <strong>Auditor</strong> creados; se muestran administradores habilitados como respaldo.
                    </p>
                  )}
                </>
              )}
            </div>
            <div className="space-y-1.5">
              <Label className="text-xs font-semibold text-slate-600">Nota de remisión (opcional)</Label>
              <Input
                value={assignNotes}
                onChange={e => setAssignNotes(e.target.value)}
                placeholder="Ej: Validar parentesco y certificado de defunción antes de entrega..."
                className="bg-white h-9 text-sm"
              />
            </div>
            <div className="flex justify-end gap-2">
              <Button type="button" variant="ghost" size="sm" onClick={() => setShowAssignForm(false)}>
                Cancelar
              </Button>
              <Button
                type="button"
                size="sm"
                disabled={isPending || !selectedAuditor}
                onClick={handleAssign}
                className="bg-purple-700 hover:bg-purple-800 text-white gap-1.5"
              >
                {isPending && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                Confirmar Asignación
              </Button>
            </div>
          </div>
        )}

        {/* Return to Audit Collapsible Form (Gestión Documental -> Auditoría) */}
        {showReturnForm && (
          <div className="rounded-xl border-2 border-orange-200 bg-orange-50/70 p-4 space-y-3 animate-in fade-in">
            <div className="space-y-0.5">
              <p className="text-xs font-extrabold uppercase tracking-wider text-orange-900 flex items-center gap-1.5">
                <RotateCcw className="w-3.5 h-3.5 text-orange-600" />
                Devolver Expediente a Auditoría para Re-revisión
              </p>
              <p className="text-[11px] text-orange-800">
                Usa esta opción si detectaste una anomalía en lo aprobado, una negativa errónea o si ya llegó el documento faltante para nueva autorización.
              </p>
            </div>
            <div className="space-y-1.5">
              <Label className="text-xs font-bold text-orange-950">Auditor destinatario</Label>
              {auditors.length === 0 ? (
                <div className="rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-900">
                  No hay auditores activos configurados en la institución.
                </div>
              ) : (
                <select
                  value={returnAuditorId}
                  onChange={e => setReturnAuditorId(e.target.value)}
                  className="flex h-10 w-full rounded-lg border border-orange-200 bg-white px-3 text-sm focus:outline-none focus:ring-2 focus:ring-orange-500"
                >
                  <option value="">— Seleccione el auditor —</option>
                  {auditors.map(a => (
                    <option key={a.id} value={a.id}>
                      {formatAuditorOptionLabel(a)}
                      {a.id === assignedAuditorId ? ' (Auditor actual)' : ''}
                    </option>
                  ))}
                </select>
              )}
            </div>
            <div className="space-y-1.5">
              <Label className="text-xs font-bold text-orange-950">
                Motivo de la devolución / Anomalía detectada <span className="text-red-500">*</span>
              </Label>
              <Textarea
                value={returnReason}
                onChange={e => setReturnReason(e.target.value)}
                placeholder="Ej: El poder autenticado sí viene adjunto en la página 3; se solicita reevaluar la negativa. / Anomalía en folios de la HC. / Ya fue cerrada la Epicrisis faltante para aprobación final."
                className="bg-white min-h-[84px] text-sm border-orange-200"
              />
            </div>
            <div className="flex justify-end gap-2">
              <Button type="button" variant="ghost" size="sm" onClick={() => setShowReturnForm(false)}>
                Cancelar
              </Button>
              <Button
                type="button"
                size="sm"
                disabled={isPending || !returnAuditorId || returnReason.trim().length < 10}
                onClick={handleReturnToAudit}
                className="bg-orange-600 hover:bg-orange-700 text-white gap-1.5"
              >
                {isPending && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                Confirmar Devolución a Auditoría
              </Button>
            </div>
          </div>
        )}

        {/* Auditor Verdict Collapsible Form */}
        {decision && (
          <div className="rounded-xl border border-slate-200 bg-slate-50/80 p-4 space-y-3 animate-in fade-in">
            <p className="text-xs font-bold uppercase tracking-wider text-slate-700">
              Registrar Dictamen: <span className="text-indigo-700">{AUDIT_STATUS_META[decision].label}</span>
            </p>

            {decision === 'approved_partial' && (
              <div className="space-y-1.5">
                <Label className="text-xs font-semibold text-amber-900">
                  Alcance / Folios o Períodos Autorizados <span className="text-red-500">*</span>
                </Label>
                <Input
                  value={authorizedScope}
                  onChange={e => setAuthorizedScope(e.target.value)}
                  placeholder="Ej: Autorizar únicamente epicrisis y laboratorios de enero 2026 (excluir notas de psicología)"
                  className="bg-white text-sm"
                />
              </div>
            )}

            <div className="space-y-1.5">
              <Label className="text-xs font-semibold text-slate-700">
                {decision === 'denied'
                  ? 'Causal legal / Motivo de la negativa *'
                  : decision === 'approved_partial'
                  ? 'Documentos faltantes / Observaciones para Gestión Documental'
                  : 'Observaciones del Auditor (instrucciones para Gestión Documental)'}
              </Label>
              <Textarea
                value={decisionNotes}
                onChange={e => setDecisionNotes(e.target.value)}
                placeholder={
                  decision === 'denied'
                    ? 'Ej: Documentación incompleta — falta carta de autorización autenticada por el titular (Res. 1995/1999).'
                    : decision === 'approved_partial'
                    ? 'Ej: Autorizada Historia Clínica; queda pendiente Epicrisis por cierre médico (enviar en Entrega Parcial).'
                    : 'Ej: Soportes verificados. Autorizado envío completo al correo registrado.'
                }
                className="bg-white min-h-[84px] text-sm"
              />
            </div>

            {decision === 'denied' && (
              <label className="flex items-start gap-2 text-xs text-slate-700 cursor-pointer bg-white/70 border border-slate-200 rounded-lg px-3 py-2">
                <input
                  type="checkbox"
                  checked={notifyPatientOnDeny}
                  onChange={e => setNotifyPatientOnDeny(e.target.checked)}
                  className="mt-0.5"
                />
                <span>
                  Notificar inmediatamente la negativa al solicitante por correo y cerrar como Respondida{' '}
                  <span className="text-slate-500">
                    (recomendado dejar sin marcar para que Gestión Documental valide primero y pueda devolvértelo si detecta alguna corrección)
                  </span>
                </span>
              </label>
            )}

            <div className="flex justify-end gap-2">
              <Button type="button" variant="ghost" size="sm" onClick={() => setDecision(null)}>
                Cancelar
              </Button>
              <Button
                type="button"
                size="sm"
                disabled={isPending}
                onClick={handleDecision}
                className={
                  decision === 'approved_total'
                    ? 'bg-emerald-600 hover:bg-emerald-700 text-white gap-1.5'
                    : decision === 'approved_partial'
                    ? 'bg-amber-600 hover:bg-amber-700 text-white gap-1.5'
                    : 'bg-rose-600 hover:bg-rose-700 text-white gap-1.5'
                }
              >
                {isPending && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                Guardar Dictamen
              </Button>
            </div>
          </div>
        )}

        {/* Feedback Banner */}
        {feedback && (
          <div
            className={`text-xs font-medium rounded-xl px-4 py-2.5 border ${
              feedback.type === 'ok'
                ? 'bg-emerald-50 text-emerald-800 border-emerald-200'
                : 'bg-rose-50 text-rose-800 border-rose-200'
            }`}
          >
            {feedback.text}
          </div>
        )}

        {/* Secure Delivery Links History */}
        {deliveryLinks.length > 0 && (
          <div className="pt-3 border-t border-slate-100 space-y-2.5">
            <h3 className="text-xs font-bold uppercase tracking-wider text-slate-500 flex items-center gap-1.5">
              <Link2 className="w-3.5 h-3.5 text-sky-600" />
              Enlaces Seguros de Descarga Emitidos ({deliveryLinks.length})
            </h3>
            <div className="space-y-2">
              {deliveryLinks.map(link => {
                const isExpired = new Date(link.expires_at).getTime() < Date.now()
                const isActive = !link.revoked && !isExpired
                const fullUrl = `${appOrigin.replace(/\/$/, '')}/descarga/${link.token}`
                const filesCount = Array.isArray(link.files_json) ? link.files_json.length : 0

                return (
                  <div
                    key={link.id}
                    className="rounded-xl border border-slate-200 bg-slate-50/70 px-4 py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                  >
                    <div className="space-y-1 min-w-0">
                      <div className="flex items-center gap-2 flex-wrap">
                        <span
                          className={`text-[10px] font-bold px-2 py-0.5 rounded-full border ${
                            link.revoked
                              ? 'bg-rose-50 text-rose-700 border-rose-200'
                              : isExpired
                              ? 'bg-amber-50 text-amber-700 border-amber-200'
                              : 'bg-emerald-50 text-emerald-700 border-emerald-200'
                          }`}
                        >
                          {link.revoked ? 'Revocado' : isExpired ? 'Expirado' : 'Activo'}
                        </span>
                        <span className="text-xs font-semibold text-slate-700">
                          {filesCount} archivo{filesCount === 1 ? '' : 's'} · {formatBytes(link.total_size_bytes)}
                        </span>
                        <span className="text-[11px] text-slate-500 inline-flex items-center gap-1">
                          <Download className="w-3 h-3" />
                          {link.download_count} descarga{link.download_count === 1 ? '' : 's'}
                        </span>
                      </div>
                      <p className="text-[11px] text-slate-400">
                        Vigente hasta: {formatCO(new Date(link.expires_at), 'd MMM yyyy · HH:mm')}
                        {link.last_downloaded_at &&
                          ` · Última descarga: ${formatCO(new Date(link.last_downloaded_at), 'd MMM · HH:mm')}`}
                      </p>
                    </div>

                    <div className="flex items-center gap-1.5 shrink-0">
                      {isActive && (
                        <>
                          <Button
                            type="button"
                            variant="outline"
                            size="sm"
                            onClick={() => copyLink(link.id, fullUrl)}
                            className="h-8 text-xs gap-1"
                          >
                            {copiedId === link.id ? (
                              <>
                                <Check className="w-3.5 h-3.5 text-emerald-600" /> Copiado
                              </>
                            ) : (
                              <>
                                <Copy className="w-3.5 h-3.5" /> Copiar Enlace
                              </>
                            )}
                          </Button>
                          <Button
                            type="button"
                            variant="ghost"
                            size="sm"
                            disabled={isPending}
                            onClick={() => handleRevoke(link.id)}
                            className="h-8 text-xs text-rose-600 hover:bg-rose-50 hover:text-rose-700 gap-1"
                          >
                            <Ban className="w-3.5 h-3.5" /> Revocar
                          </Button>
                        </>
                      )}
                    </div>
                  </div>
                )
              })}
            </div>
          </div>
        )}
      </div>
    </div>
  )
}
