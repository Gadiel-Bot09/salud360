'use client'

import { useState, useMemo, useTransition } from 'react'
import { useRouter } from 'next/navigation'
import Link from 'next/link'
import { differenceInDays, startOfDay } from 'date-fns'
import { formatCO } from '@/lib/utils'
import {
  AUDIT_STATUS_META,
  formatAuditorOptionLabel,
  isRequestOpenForAudit,
  isPendingForAuditor,
  type AuditStatus,
} from '@/lib/clinical-audit'
import {
  assignRequestToAuditArea,
  assignRequestToAuditor,
  claimAuditRequest,
} from '@/app/admin/requests/audit-actions'
import type { RequestedDocumentItem } from '@/lib/requested-documents'
import { getUserAuditAreaIds, type AuditArea } from '@/lib/audit-areas'
import type { AuditorCandidate } from '@/components/admin/clinical-audit-panel'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table'
import {
  Search,
  UserCheck,
  AlertTriangle,
  CheckCircle2,
  XCircle,
  Clock,
  ExternalLink,
  Loader2,
  Filter,
  RotateCcw,
  PackageCheck,
  Building2,
  Hand,
} from 'lucide-react'

export interface AuditQueueRow {
  id: string
  radicado: string
  type: string
  status: string
  created_at: string
  patientName: string
  patientDocument: string
  applicantType: string | null
  requestedDocuments?: RequestedDocumentItem[]
  assignedAreaId?: string | null
  assignedAreaName?: string | null
  auditStatus: AuditStatus
  assignedAuditorId: string | null
  assignedAuditorName: string | null
  auditAuthorizedScope: string | null
  directDeliveryWithoutAudit: boolean
  deliveredAt: string | null
  partialDeliveredAt?: string | null
  pendingDocumentsNotes?: string | null
  auditReturnReason?: string | null
  auditReturnCount?: number
}

type QueueTab =
  | 'unassigned'
  | 'in_audit'
  | 'returned'
  | 'partial'
  | 'ready_for_delivery'
  | 'denied'
  | 'critical'
  | 'all'

export function AuditQueueTable({
  rows,
  auditors,
  auditAreas = [],
  currentUserId,
  canAssign,
  canDecide = false,
  slaAlertDays,
}: {
  rows: AuditQueueRow[]
  auditors: AuditorCandidate[]
  auditAreas?: AuditArea[]
  currentUserId: string
  canAssign: boolean
  canDecide?: boolean
  slaAlertDays: number
}) {
  const router = useRouter()
  const [activeTab, setActiveTab] = useState<QueueTab>('in_audit')
  const [onlyMine, setOnlyMine] = useState(false)
  const [areaFilter, setAreaFilter] = useState<string>('all')
  const [search, setSearch] = useState('')
  const [quickAssignMap, setQuickAssignMap] = useState<Record<string, string>>({})
  const [assigningId, setAssigningId] = useState<string | null>(null)
  const [claimingId, setClaimingId] = useState<string | null>(null)
  const [isPending, startTransition] = useTransition()
  const [errMsg, setErrMsg] = useState<string | null>(null)

  const activeAreas = auditAreas.filter(a => a.active)
  const useAreaMode = activeAreas.length > 0
  const myAreaIds = useMemo(() => getUserAuditAreaIds(activeAreas, currentUserId), [activeAreas, currentUserId])

  const todayStart = startOfDay(new Date())

  const isOpen = (r: AuditQueueRow) =>
    isRequestOpenForAudit({ status: r.status, deliveredAt: r.deliveredAt })

  const isAuditorPending = (r: AuditQueueRow) =>
    isPendingForAuditor({ status: r.status, auditStatus: r.auditStatus, deliveredAt: r.deliveredAt })

  const daysOpenOf = (r: AuditQueueRow) =>
    Math.max(0, differenceInDays(todayStart, startOfDay(new Date(r.created_at))))

  const kpis = useMemo(() => {
    let unassigned = 0
    let inAudit = 0
    let returned = 0
    let partial = 0
    let myAssigned = 0
    let readyForDelivery = 0
    let denied = 0
    let critical = 0

    for (const r of rows) {
      const open = isOpen(r)
      const pendingForAuditor = isAuditorPending(r)
      const days = daysOpenOf(r)

      if (open && (r.auditStatus === 'not_required' || r.auditStatus === 'pending_assignment')) {
        unassigned++
      }
      if (pendingForAuditor) {
        inAudit++
        const matchesMyScope =
          r.assignedAuditorId === currentUserId ||
          (!r.assignedAuditorId && Boolean(r.assignedAreaId) && myAreaIds.includes(r.assignedAreaId!))
        if (matchesMyScope) myAssigned++
      } else if (open && r.auditStatus === 'denied' && r.assignedAuditorId === currentUserId) {
        myAssigned++
      }
      if (open && r.auditStatus === 'returned_to_audit') {
        returned++
      }
      if (open && (r.status === 'partial_delivery' || r.auditStatus === 'approved_partial')) {
        partial++
      }
      if (open && (r.auditStatus === 'approved_total' || r.auditStatus === 'approved_partial')) {
        readyForDelivery++
      }
      if (r.auditStatus === 'denied') {
        denied++
      }
      if (open && days >= slaAlertDays) {
        critical++
      }
    }

    return { unassigned, inAudit, returned, partial, myAssigned, readyForDelivery, denied, critical, all: rows.length }
  }, [rows, currentUserId, slaAlertDays, myAreaIds])

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase()
    const matched = rows.filter(r => {
      if (onlyMine) {
        const matchesMine =
          r.assignedAuditorId === currentUserId ||
          (!r.assignedAuditorId && Boolean(r.assignedAreaId) && myAreaIds.includes(r.assignedAreaId!))
        if (!matchesMine) return false
      }

      if (areaFilter !== 'all') {
        if (areaFilter === '__unassigned__') {
          if (r.assignedAreaId) return false
        } else if (r.assignedAreaId !== areaFilter) {
          return false
        }
      }

      const open = isOpen(r)
      if (activeTab === 'unassigned') {
        if (!open || (r.auditStatus !== 'not_required' && r.auditStatus !== 'pending_assignment')) return false
      } else if (activeTab === 'in_audit') {
        if (!isAuditorPending(r)) return false
      } else if (activeTab === 'returned') {
        if (!open || r.auditStatus !== 'returned_to_audit') return false
      } else if (activeTab === 'partial') {
        if (!open || (r.status !== 'partial_delivery' && r.auditStatus !== 'approved_partial')) return false
      } else if (activeTab === 'ready_for_delivery') {
        if (!open || (r.auditStatus !== 'approved_total' && r.auditStatus !== 'approved_partial')) return false
      } else if (activeTab === 'denied') {
        if (r.auditStatus !== 'denied') return false
      } else if (activeTab === 'critical') {
        if (!open || daysOpenOf(r) < slaAlertDays) return false
      }

      if (!q) return true
      return (
        r.radicado.toLowerCase().includes(q) ||
        r.patientName.toLowerCase().includes(q) ||
        r.patientDocument.toLowerCase().includes(q) ||
        (r.applicantType || '').toLowerCase().includes(q) ||
        (r.assignedAuditorName || '').toLowerCase().includes(q) ||
        (r.assignedAreaName || '').toLowerCase().includes(q) ||
        (r.pendingDocumentsNotes || '').toLowerCase().includes(q) ||
        (r.requestedDocuments || []).some(d => d.label.toLowerCase().includes(q))
      )
    })

    // Priorizar devueltas y luego mayor antigüedad en colas activas
    if (activeTab === 'in_audit' || activeTab === 'returned' || activeTab === 'partial' || activeTab === 'critical') {
      return [...matched].sort((a, b) => {
        const aRet = a.auditStatus === 'returned_to_audit' ? 1 : 0
        const bRet = b.auditStatus === 'returned_to_audit' ? 1 : 0
        if (aRet !== bRet) return bRet - aRet
        return new Date(a.created_at).getTime() - new Date(b.created_at).getTime()
      })
    }
    return matched
  }, [rows, activeTab, onlyMine, areaFilter, search, currentUserId, slaAlertDays, myAreaIds])

  const handleQuickAssign = (requestId: string) => {
    const targetId = quickAssignMap[requestId]
    if (!targetId) return
    setErrMsg(null)
    setAssigningId(requestId)
    startTransition(async () => {
      const res = useAreaMode
        ? await assignRequestToAuditArea({ requestId, areaId: targetId })
        : await assignRequestToAuditor({ requestId, auditorId: targetId })
      setAssigningId(null)
      if (!res.success) {
        setErrMsg(res.error || 'No se pudo asignar la solicitud.')
        return
      }
      router.refresh()
    })
  }

  const handleQuickClaim = (requestId: string) => {
    setErrMsg(null)
    setClaimingId(requestId)
    startTransition(async () => {
      const res = await claimAuditRequest({ requestId })
      setClaimingId(null)
      if (!res.success) {
        setErrMsg(res.error || 'No se pudo tomar la solicitud.')
        return
      }
      router.refresh()
    })
  }

  const tabs: Array<{ id: QueueTab; label: string; count: number; color: string; icon: React.ElementType }> = [
    { id: 'in_audit', label: 'Pendientes Auditoría', count: kpis.inAudit, color: 'border-purple-200 bg-purple-50/70 text-purple-900', icon: UserCheck },
    { id: 'returned', label: 'Devueltas', count: kpis.returned, color: 'border-orange-300 bg-orange-50 text-orange-950', icon: RotateCcw },
    { id: 'partial', label: 'Entregas Parciales', count: kpis.partial, color: 'border-amber-300 bg-amber-50/80 text-amber-950', icon: PackageCheck },
    { id: 'unassigned', label: 'Por Asignar', count: kpis.unassigned, color: 'border-sky-200 bg-sky-50/70 text-sky-900', icon: Clock },
    { id: 'ready_for_delivery', label: 'Listas para Envío', count: kpis.readyForDelivery, color: 'border-emerald-200 bg-emerald-50/70 text-emerald-900', icon: CheckCircle2 },
    { id: 'denied', label: 'Negadas', count: kpis.denied, color: 'border-rose-200 bg-rose-50/70 text-rose-900', icon: XCircle },
    { id: 'critical', label: `Críticas (+${slaAlertDays}d)`, count: kpis.critical, color: 'border-red-300 bg-red-50 text-red-900', icon: AlertTriangle },
    { id: 'all', label: 'Todas', count: kpis.all, color: 'border-slate-200 bg-white text-slate-800', icon: Filter },
  ]

  return (
    <div className="space-y-5">
      {/* KPI Filter Cards */}
      <div className="grid grid-cols-2 sm:grid-cols-4 xl:grid-cols-8 gap-2.5">
        {tabs.map(t => {
          const Icon = t.icon
          const active = activeTab === t.id
          return (
            <button
              key={t.id}
              type="button"
              onClick={() => setActiveTab(t.id)}
              className={`text-left rounded-2xl border p-4 transition-all ${t.color} ${
                active ? 'ring-2 ring-indigo-600 shadow-md -translate-y-0.5' : 'opacity-85 hover:opacity-100'
              }`}
            >
              <div className="flex items-center justify-between gap-2">
                <Icon className="w-4 h-4 opacity-75" />
                <span className="text-2xl font-black tabular-nums">{t.count}</span>
              </div>
              <p className="text-xs font-bold mt-2 leading-tight">{t.label}</p>
            </button>
          )
        })}
      </div>

      {/* Toolbar */}
      <div className="bg-white rounded-2xl border border-slate-200 shadow-sm p-4 flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-3">
        <div className="relative flex-1 max-w-md">
          <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
          <Input
            value={search}
            onChange={e => setSearch(e.target.value)}
            placeholder="Buscar por radicado, paciente, documento, área, auditor..."
            className="pl-9 h-9 text-sm"
          />
        </div>

        <div className="flex items-center gap-2.5 flex-wrap">
          {activeAreas.length > 0 && (
            <div className="flex items-center gap-1.5">
              <Building2 className="w-3.5 h-3.5 text-indigo-600 shrink-0" />
              <select
                value={areaFilter}
                onChange={e => setAreaFilter(e.target.value)}
                className="h-9 rounded-xl border border-indigo-200 bg-indigo-50/40 px-2.5 text-xs font-semibold text-indigo-900 focus:outline-none focus:ring-2 focus:ring-indigo-500"
              >
                <option value="all">Todas las áreas</option>
                {activeAreas.map(a => (
                  <option key={a.id} value={a.id}>
                    Área: {a.name}
                  </option>
                ))}
                <option value="__unassigned__">Sin área asignada</option>
              </select>
            </div>
          )}
          <label className="inline-flex items-center gap-2 text-xs font-semibold text-purple-900 bg-purple-50 border border-purple-200 px-3 py-1.5 rounded-xl cursor-pointer">
            <input
              type="checkbox"
              checked={onlyMine}
              onChange={e => setOnlyMine(e.target.checked)}
            />
            {myAreaIds.length > 0 ? `Mis áreas y pendientes (${kpis.myAssigned})` : `Solo mis pendientes (${kpis.myAssigned})`}
          </label>
          <span className="text-xs text-slate-400 font-medium">
            Mostrando {filtered.length} expediente{filtered.length === 1 ? '' : 's'}
          </span>
        </div>
      </div>

      {errMsg && (
        <div className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-2.5 text-xs font-medium text-rose-800">
          {errMsg}
        </div>
      )}

      {/* Table */}
      <div className="bg-white rounded-2xl border border-slate-200 shadow-sm overflow-hidden">
        <Table>
          <TableHeader>
            <TableRow className="bg-slate-50/80">
              <TableHead>Radicado / Fecha</TableHead>
              <TableHead>Paciente y Solicitante</TableHead>
              <TableHead>Estado Auditoría</TableHead>
              <TableHead>{useAreaMode ? 'Área / Auditor' : 'Auditor Asignado'}</TableHead>
              <TableHead>SLA</TableHead>
              <TableHead className="text-right">Gestión</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {filtered.length === 0 ? (
              <TableRow>
                <TableCell colSpan={6} className="text-center py-12 text-slate-400 text-sm">
                  No hay solicitudes en esta bandeja con los filtros actuales.
                </TableCell>
              </TableRow>
            ) : (
              filtered.map(r => {
                const meta = AUDIT_STATUS_META[r.auditStatus]
                const days = daysOpenOf(r)
                const open = isOpen(r)
                const isCritical = open && days >= slaAlertDays
                const isWarn = open && days >= Math.max(2, slaAlertDays - 2) && !isCritical

                return (
                  <TableRow key={r.id} className={isCritical ? 'bg-rose-50/35' : undefined}>
                    <TableCell className="align-top">
                      <p className="font-mono text-xs font-bold text-teal-800">{r.radicado}</p>
                      <p className="text-[11px] text-slate-400 mt-0.5">
                        {formatCO(new Date(r.created_at), 'd MMM yyyy · HH:mm')}
                      </p>
                    </TableCell>

                    <TableCell className="align-top">
                      <p className="text-sm font-semibold text-slate-800 leading-tight">{r.patientName}</p>
                      <p className="text-xs text-slate-500">Doc: {r.patientDocument}</p>
                      {r.applicantType && (
                        <span className="inline-block mt-1 text-[10px] font-bold px-2 py-0.5 rounded-md bg-indigo-50 text-indigo-700 border border-indigo-200">
                          {r.applicantType}
                        </span>
                      )}
                      {r.requestedDocuments && r.requestedDocuments.length > 0 && (
                        <div
                          className="flex flex-wrap gap-1 mt-1.5 max-w-[230px]"
                          title={r.requestedDocuments.map(d => d.label).join(' · ')}
                        >
                          {r.requestedDocuments.slice(0, 3).map(d => (
                            <span
                              key={d.id}
                              className="inline-block text-[10px] font-medium px-1.5 py-0.5 rounded bg-slate-100 text-slate-700 border border-slate-200 truncate max-w-[130px]"
                            >
                              {d.label}
                            </span>
                          ))}
                          {r.requestedDocuments.length > 3 && (
                            <span className="inline-block text-[10px] font-bold px-1.5 py-0.5 rounded bg-indigo-50 text-indigo-700 border border-indigo-200">
                              +{r.requestedDocuments.length - 3}
                            </span>
                          )}
                        </div>
                      )}
                    </TableCell>

                    <TableCell className="align-top space-y-1">
                      <div className="flex items-center gap-1.5 flex-wrap">
                        <span className={`inline-flex items-center gap-1.5 text-[11px] font-bold px-2.5 py-0.5 rounded-full border ${meta.badgeClass}`}>
                          <span className={`w-1.5 h-1.5 rounded-full ${meta.dotClass}`} />
                          {meta.shortLabel}
                        </span>
                        {r.status === 'partial_delivery' && (
                          <span className="inline-flex items-center gap-1 text-[10px] font-extrabold px-2 py-0.5 rounded-full bg-orange-100 text-orange-900 border border-orange-300">
                            🟠 Entrega Parcial
                          </span>
                        )}
                        {r.auditStatus === 'denied' && open && (
                          <span className="inline-flex items-center gap-1 text-[10px] font-bold px-2 py-0.5 rounded-full bg-rose-50 text-rose-700 border border-rose-200">
                            Pendiente cierre
                          </span>
                        )}
                      </div>
                      {r.auditStatus === 'returned_to_audit' && r.auditReturnReason && (
                        <p className="text-[11px] text-orange-900 bg-orange-50 border border-orange-200 rounded px-2 py-1 max-w-xs line-clamp-2">
                          <strong>Devuelta:</strong> {r.auditReturnReason}
                        </p>
                      )}
                      {r.pendingDocumentsNotes && open && (
                        <p className="text-[11px] text-orange-800 font-semibold max-w-xs line-clamp-2">
                          Falta entregar: {r.pendingDocumentsNotes}
                        </p>
                      )}
                      {r.auditAuthorizedScope && (
                        <p className="text-[11px] text-amber-800 max-w-xs line-clamp-2">
                          Autorizado: {r.auditAuthorizedScope}
                        </p>
                      )}
                      {r.auditStatus === 'approved_partial' && open && (
                        <p className="text-[10px] font-semibold text-purple-700">
                          Pendiente aprobar totalidad del paquete
                        </p>
                      )}
                      {r.directDeliveryWithoutAudit && (
                        <p className="text-[10px] font-semibold text-sky-700">
                          Envío directo Gestión Doc.
                        </p>
                      )}
                    </TableCell>

                    <TableCell className="align-top">
                      {r.assignedAreaName ? (
                        <div className="space-y-1.5">
                          <span className="inline-flex items-center gap-1 text-[11px] font-bold px-2.5 py-0.5 rounded-full bg-indigo-100 text-indigo-800 border border-indigo-200">
                            <Building2 className="w-3 h-3" />
                            {r.assignedAreaName}
                          </span>
                          {r.assignedAuditorName ? (
                            <p className="text-xs font-semibold text-slate-700">
                              Auditor: {r.assignedAuditorName}
                            </p>
                          ) : open ? (
                            <div className="flex items-center gap-1.5 flex-wrap">
                              <span className="text-[11px] font-medium text-amber-700">Sin tomar</span>
                              {canDecide && (
                                <Button
                                  type="button"
                                  size="sm"
                                  variant="outline"
                                  disabled={isPending && claimingId === r.id}
                                  onClick={() => handleQuickClaim(r.id)}
                                  className="h-6 px-2 text-[11px] gap-1 border-indigo-300 bg-indigo-50 text-indigo-800 hover:bg-indigo-100 font-semibold"
                                >
                                  {isPending && claimingId === r.id ? (
                                    <Loader2 className="w-3 h-3 animate-spin" />
                                  ) : (
                                    <Hand className="w-3 h-3" />
                                  )}
                                  Tomar
                                </Button>
                              )}
                            </div>
                          ) : null}
                        </div>
                      ) : r.assignedAuditorName ? (
                        <span className="text-xs font-semibold text-slate-700">
                          {r.assignedAuditorName}
                        </span>
                      ) : canAssign && open ? (
                        <div className="flex items-center gap-1.5">
                          {useAreaMode ? (
                            <select
                              value={quickAssignMap[r.id] || ''}
                              onChange={e =>
                                setQuickAssignMap(prev => ({ ...prev, [r.id]: e.target.value }))
                              }
                              className="h-8 rounded-lg border border-slate-200 bg-white px-2 text-xs max-w-[190px]"
                            >
                              <option value="">Asignar área...</option>
                              {activeAreas.map(area => (
                                <option key={area.id} value={area.id}>
                                  {area.name}
                                </option>
                              ))}
                            </select>
                          ) : (
                            <select
                              value={quickAssignMap[r.id] || ''}
                              onChange={e =>
                                setQuickAssignMap(prev => ({ ...prev, [r.id]: e.target.value }))
                              }
                              disabled={auditors.length === 0}
                              className="h-8 rounded-lg border border-slate-200 bg-white px-2 text-xs max-w-[190px] disabled:opacity-60"
                            >
                              <option value="">{auditors.length === 0 ? 'Sin auditores' : 'Asignar auditor...'}</option>
                              {auditors.map(a => (
                                <option key={a.id} value={a.id}>
                                  {formatAuditorOptionLabel(a)}
                                </option>
                              ))}
                            </select>
                          )}
                          <Button
                            type="button"
                            size="sm"
                            disabled={!quickAssignMap[r.id] || (isPending && assigningId === r.id)}
                            onClick={() => handleQuickAssign(r.id)}
                            className="h-8 px-2.5 text-xs bg-purple-700 hover:bg-purple-800 text-white"
                          >
                            {isPending && assigningId === r.id ? (
                              <Loader2 className="w-3.5 h-3.5 animate-spin" />
                            ) : (
                              'OK'
                            )}
                          </Button>
                        </div>
                      ) : (
                        <span className="text-xs text-slate-400">Sin asignar</span>
                      )}
                    </TableCell>

                    <TableCell className="align-top">
                      {!open ? (
                        <span className="text-[11px] font-semibold text-emerald-700 bg-emerald-50 border border-emerald-200 px-2 py-0.5 rounded-full">
                          Entregada
                        </span>
                      ) : isCritical ? (
                        <span className="inline-flex items-center gap-1 text-[11px] font-extrabold text-rose-700 bg-rose-100 border border-rose-300 px-2 py-0.5 rounded-full">
                          <AlertTriangle className="w-3 h-3" /> {days}d crítico
                        </span>
                      ) : isWarn ? (
                        <span className="text-[11px] font-bold text-amber-800 bg-amber-100 border border-amber-200 px-2 py-0.5 rounded-full">
                          {days}d alerta
                        </span>
                      ) : (
                        <span className="text-[11px] font-semibold text-teal-700 bg-teal-50 border border-teal-200 px-2 py-0.5 rounded-full">
                          {days}d a tiempo
                        </span>
                      )}
                    </TableCell>

                    <TableCell className="text-right align-top">
                      <Link
                        href={`/admin/requests/${r.id}`}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-indigo-50 hover:bg-indigo-100 text-indigo-700 border border-indigo-200 text-xs font-semibold transition-colors"
                      >
                        Revisar <ExternalLink className="w-3 h-3" />
                      </Link>
                    </TableCell>
                  </TableRow>
                )
              })
            )}
          </TableBody>
        </Table>
      </div>
    </div>
  )
}
