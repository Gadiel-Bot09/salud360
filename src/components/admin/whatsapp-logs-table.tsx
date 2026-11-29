'use client'

import { useState, useMemo, useEffect } from 'react'
import Link from 'next/link'
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  DialogFooter,
} from '@/components/ui/dialog'
import {
  Search,
  MessageSquare,
  CheckCircle2,
  XCircle,
  Clock,
  CalendarClock,
  Phone,
  Eye,
  X,
  ChevronDown,
  ChevronUp,
  ChevronLeft,
  ChevronRight,
  ChevronsLeft,
  ChevronsRight,
  ExternalLink,
  Copy,
  Check,
  AlertCircle,
} from 'lucide-react'
import { formatCO } from '@/lib/utils'

const PAGE_SIZE = 25

type StatusFilter = 'all' | 'sent' | 'failed'

/** Render WhatsApp *bold* markdown cleanly into React nodes */
function renderWhatsAppText(text: string) {
  if (!text) return null
  const parts = text.split(/(\*[^*\n]+\*)/g)
  return parts.map((part, i) => {
    if (part.startsWith('*') && part.endsWith('*') && part.length > 2) {
      return (
        <strong key={i} className="font-semibold text-slate-900">
          {part.slice(1, -1)}
        </strong>
      )
    }
    return <span key={i}>{part}</span>
  })
}

export function WhatsAppLogsTable({ initialData }: { initialData: any[] }) {
  const [search, setSearch]             = useState('')
  const [statusFilter, setStatusFilter] = useState<StatusFilter>('all')
  const [expandedIds, setExpandedIds]   = useState<Record<string, boolean>>({})
  const [selectedIndex, setSelectedIndex] = useState<number | null>(null)
  const [copiedId, setCopiedId]         = useState<string | null>(null)
  const [page, setPage]                 = useState(1)

  useEffect(() => {
    setPage(1)
  }, [search, statusFilter])

  const counts = useMemo(() => {
    let sent = 0
    let failed = 0
    for (const log of initialData) {
      if (log.status === 'sent') sent++
      else failed++
    }
    return { all: initialData.length, sent, failed }
  }, [initialData])

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase()
    return initialData.filter(log => {
      if (statusFilter === 'sent' && log.status !== 'sent') return false
      if (statusFilter === 'failed' && log.status === 'sent') return false
      if (!q) return true
      return (
        log.patient_phone?.toLowerCase().includes(q) ||
        log.requests?.radicado?.toLowerCase().includes(q) ||
        log.message_content?.toLowerCase().includes(q) ||
        log.error_message?.toLowerCase().includes(q)
      )
    })
  }, [initialData, search, statusFilter])

  const totalPages = Math.max(1, Math.ceil(filtered.length / PAGE_SIZE))
  const safePage   = Math.min(page, totalPages)
  const paginated  = filtered.slice((safePage - 1) * PAGE_SIZE, safePage * PAGE_SIZE)

  const selectedLog = selectedIndex !== null ? filtered[selectedIndex] : null

  const toggleExpand = (id: string) => {
    setExpandedIds(prev => ({ ...prev, [id]: !prev[id] }))
  }

  const handleCopyText = async (id: string, text: string) => {
    try {
      await navigator.clipboard.writeText(text)
      setCopiedId(id)
      setTimeout(() => setCopiedId(null), 1800)
    } catch { /* ignore */ }
  }

  const goPrevLog = () => {
    if (selectedIndex === null) return
    setSelectedIndex(selectedIndex > 0 ? selectedIndex - 1 : filtered.length - 1)
  }

  const goNextLog = () => {
    if (selectedIndex === null) return
    setSelectedIndex(selectedIndex < filtered.length - 1 ? selectedIndex + 1 : 0)
  }

  return (
    <div className="space-y-4">
      {/* Toolbar: Search + Status Filter Pills */}
      <div className="flex flex-col md:flex-row gap-3 items-start md:items-center justify-between">
        <div className="relative w-full md:w-80">
          <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-slate-400" />
          <Input
            placeholder="Buscar por teléfono, radicado o mensaje..."
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            className="pl-9 pr-8 h-9 text-sm border-slate-200"
          />
          {search && (
            <button
              type="button"
              onClick={() => setSearch('')}
              className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          )}
        </div>

        {/* Status Filter Pills */}
        <div className="flex flex-wrap items-center gap-2">
          {[
            { id: 'all' as StatusFilter,    label: 'Todos',      count: counts.all,    activeClass: 'bg-slate-800 text-white border-slate-800' },
            { id: 'sent' as StatusFilter,   label: '✅ Enviados', count: counts.sent,   activeClass: 'bg-emerald-600 text-white border-emerald-600' },
            { id: 'failed' as StatusFilter, label: '❌ Con Error', count: counts.failed, activeClass: 'bg-rose-600 text-white border-rose-600' },
          ].map(pill => {
            const isActive = statusFilter === pill.id
            return (
              <button
                key={pill.id}
                type="button"
                onClick={() => setStatusFilter(pill.id)}
                className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-semibold border transition-all ${
                  isActive
                    ? `${pill.activeClass} shadow-sm`
                    : 'bg-white text-slate-600 border-slate-200 hover:border-teal-300 hover:bg-slate-50'
                }`}
              >
                <span>{pill.label}</span>
                <span className={`px-1.5 py-0.5 rounded-full text-[10px] font-bold ${isActive ? 'bg-white/20 text-white' : 'bg-slate-100 text-slate-500'}`}>
                  {pill.count}
                </span>
              </button>
            )
          })}
        </div>
      </div>

      {/* Table */}
      <div className="rounded-xl border border-slate-200 overflow-hidden bg-white">
        <Table>
          <TableHeader className="bg-slate-50">
            <TableRow>
              <TableHead className="font-semibold text-slate-700 w-[165px]">Fecha</TableHead>
              <TableHead className="font-semibold text-slate-700 w-[145px]">Destinatario</TableHead>
              <TableHead className="font-semibold text-slate-700 w-[180px]">Contexto</TableHead>
              <TableHead className="font-semibold text-slate-700 w-[125px]">Estado</TableHead>
              <TableHead className="font-semibold text-slate-700">Mensaje</TableHead>
              <TableHead className="font-semibold text-slate-700 text-right w-[110px]">Acción</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {paginated.length === 0 ? (
              <TableRow>
                <TableCell colSpan={6} className="text-center py-12 text-slate-400">
                  No se encontraron registros de WhatsApp con los filtros aplicados.
                </TableCell>
              </TableRow>
            ) : (
              paginated.map((log, pageIdx) => {
                const globalIdx  = (safePage - 1) * PAGE_SIZE + pageIdx
                const isExpanded = Boolean(expandedIds[log.id])
                const cleanPhone = log.patient_phone ? String(log.patient_phone).replace(/\D/g, '') : ''
                const isLong     = (log.message_content?.length || 0) > 130

                return (
                  <TableRow
                    key={log.id}
                    className="hover:bg-slate-50/80 transition-colors align-top"
                  >
                    {/* Date */}
                    <TableCell className="text-slate-600 whitespace-nowrap pt-3.5">
                      <div className="flex items-center gap-1.5 text-xs font-medium">
                        <Clock className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                        {formatCO(new Date(log.created_at), 'd MMM yyyy, HH:mm')}
                      </div>
                    </TableCell>

                    {/* Phone */}
                    <TableCell className="pt-3.5">
                      <a
                        href={cleanPhone ? `https://wa.me/57${cleanPhone}` : undefined}
                        target="_blank"
                        rel="noopener noreferrer"
                        title="Abrir chat en WhatsApp"
                        className="inline-flex items-center gap-1.5 font-mono text-xs font-semibold text-slate-800 hover:text-emerald-700 transition-colors"
                      >
                        <Phone className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
                        {log.patient_phone}
                      </a>
                    </TableCell>

                    {/* Context */}
                    <TableCell className="pt-3">
                      <div className="flex flex-col gap-1">
                        {log.request_id && log.requests?.radicado ? (
                          <Link
                            href={`/admin/requests/${log.request_id}`}
                            className="inline-flex items-center gap-1.5 text-xs font-mono font-semibold text-teal-700 bg-teal-50 hover:bg-teal-100 border border-teal-200 px-2 py-0.5 rounded-md w-fit transition-colors"
                            title="Abrir detalle de la solicitud"
                          >
                            <MessageSquare className="w-3 h-3 text-teal-600 shrink-0" />
                            {log.requests.radicado}
                          </Link>
                        ) : null}
                        {log.appointment_id && (
                          <span className="inline-flex items-center gap-1 text-[11px] font-medium text-amber-700 bg-amber-50 border border-amber-200 px-2 py-0.5 rounded-md w-fit">
                            <CalendarClock className="w-3 h-3 shrink-0" />
                            {log.appointments?.appointment_date
                              ? `Cita ${log.appointments.appointment_date} ${log.appointments.appointment_time?.slice(0, 5) || ''}`
                              : 'Recordatorio de cita'}
                          </span>
                        )}
                        {!log.request_id && !log.appointment_id && (
                          <span className="text-slate-400 text-xs">—</span>
                        )}
                      </div>
                    </TableCell>

                    {/* Status */}
                    <TableCell className="pt-3">
                      {log.status === 'sent' ? (
                        <Badge variant="secondary" className="bg-emerald-50 text-emerald-700 border border-emerald-200 font-semibold">
                          <CheckCircle2 className="w-3 h-3 mr-1" /> Enviado
                        </Badge>
                      ) : (
                        <div className="flex flex-col gap-1">
                          <Badge variant="destructive" className="w-fit text-[11px]">
                            <XCircle className="w-3 h-3 mr-1" /> Error
                          </Badge>
                          {log.error_message && (
                            <span className="text-[11px] text-rose-600 line-clamp-1 max-w-[160px]" title={log.error_message}>
                              {log.error_message}
                            </span>
                          )}
                        </div>
                      )}
                    </TableCell>

                    {/* Message (Persistent Toggle + Click to Open Modal — NO flaky hover collapse!) */}
                    <TableCell className="pt-2.5">
                      <div className="rounded-xl bg-slate-50 border border-slate-200/80 p-2.5 space-y-1.5 transition-colors hover:border-teal-300/80">
                        <div
                          onClick={() => setSelectedIndex(globalIdx)}
                          className={`text-xs text-slate-700 leading-relaxed whitespace-pre-wrap cursor-pointer ${
                            isExpanded ? '' : 'line-clamp-2'
                          }`}
                          title="Clic para abrir el mensaje completo"
                        >
                          {renderWhatsAppText(log.message_content || '')}
                        </div>

                        {isLong && (
                          <div className="flex items-center justify-between pt-1 border-t border-slate-200/60">
                            <button
                              type="button"
                              onClick={() => toggleExpand(log.id)}
                              className="inline-flex items-center gap-1 text-[11px] font-semibold text-teal-700 hover:text-teal-900 transition-colors"
                            >
                              {isExpanded ? (
                                <>
                                  <ChevronUp className="w-3.5 h-3.5" /> Contraer
                                </>
                              ) : (
                                <>
                                  <ChevronDown className="w-3.5 h-3.5" /> Desplegar aquí
                                </>
                              )}
                            </button>
                            <button
                              type="button"
                              onClick={() => setSelectedIndex(globalIdx)}
                              className="text-[11px] font-medium text-slate-400 hover:text-teal-700 transition-colors"
                            >
                              Abrir en ventana →
                            </button>
                          </div>
                        )}
                      </div>
                    </TableCell>

                    {/* Action */}
                    <TableCell className="text-right pt-3">
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        onClick={() => setSelectedIndex(globalIdx)}
                        className="h-8 px-2.5 text-xs font-semibold text-teal-700 border-teal-200 bg-teal-50/60 hover:bg-teal-100 hover:text-teal-900 rounded-lg"
                      >
                        <Eye className="w-3.5 h-3.5 mr-1" /> Ver
                      </Button>
                    </TableCell>
                  </TableRow>
                )
              })
            )}
          </TableBody>
        </Table>
      </div>

      {/* Pagination + Footer */}
      <div className="flex flex-col sm:flex-row items-center justify-between gap-3 pt-1">
        <p className="text-xs text-slate-400">
          {filtered.length === 0
            ? 'Sin registros'
            : `Mostrando ${(safePage - 1) * PAGE_SIZE + 1}–${Math.min(safePage * PAGE_SIZE, filtered.length)} de ${filtered.length} registros`}
        </p>

        {totalPages > 1 && (
          <div className="flex items-center gap-1">
            <button
              type="button"
              onClick={() => setPage(1)}
              disabled={safePage === 1}
              className="p-1.5 rounded-lg border border-slate-200 text-slate-500 hover:bg-slate-50 disabled:opacity-40"
              title="Primera página"
            >
              <ChevronsLeft className="w-4 h-4" />
            </button>
            <button
              type="button"
              onClick={() => setPage(p => Math.max(1, p - 1))}
              disabled={safePage === 1}
              className="p-1.5 rounded-lg border border-slate-200 text-slate-500 hover:bg-slate-50 disabled:opacity-40"
              title="Página anterior"
            >
              <ChevronLeft className="w-4 h-4" />
            </button>
            <span className="px-2.5 text-xs font-semibold text-slate-600">
              Página {safePage} de {totalPages}
            </span>
            <button
              type="button"
              onClick={() => setPage(p => Math.min(totalPages, p + 1))}
              disabled={safePage === totalPages}
              className="p-1.5 rounded-lg border border-slate-200 text-slate-500 hover:bg-slate-50 disabled:opacity-40"
              title="Página siguiente"
            >
              <ChevronRight className="w-4 h-4" />
            </button>
            <button
              type="button"
              onClick={() => setPage(totalPages)}
              disabled={safePage === totalPages}
              className="p-1.5 rounded-lg border border-slate-200 text-slate-500 hover:bg-slate-50 disabled:opacity-40"
              title="Última página"
            >
              <ChevronsRight className="w-4 h-4" />
            </button>
          </div>
        )}
      </div>

      {/* WhatsApp-Style Full Message Detail Modal */}
      <Dialog open={selectedIndex !== null} onOpenChange={open => { if (!open) setSelectedIndex(null) }}>
        <DialogContent className="sm:max-w-[580px] p-0 overflow-hidden gap-0">
          {selectedLog && (
            <>
              <DialogHeader className="px-6 py-4 bg-gradient-to-r from-emerald-700 to-teal-800 text-white">
                <div className="flex items-center justify-between gap-3 pr-6">
                  <div className="flex items-center gap-3 min-w-0">
                    <div className="w-10 h-10 rounded-full bg-white/15 border border-white/25 flex items-center justify-center shrink-0">
                      <MessageSquare className="w-5 h-5 text-white" />
                    </div>
                    <div className="min-w-0">
                      <DialogTitle className="text-base font-bold text-white flex items-center gap-2">
                        <span>WhatsApp · {selectedLog.patient_phone}</span>
                      </DialogTitle>
                      <DialogDescription className="text-emerald-100 text-xs mt-0.5">
                        {formatCO(new Date(selectedLog.created_at), "d 'de' MMMM yyyy 'a las' HH:mm")}
                      </DialogDescription>
                    </div>
                  </div>

                  {selectedLog.status === 'sent' ? (
                    <span className="inline-flex items-center gap-1 text-xs font-bold bg-emerald-500/30 text-white border border-emerald-300/40 px-2.5 py-1 rounded-full shrink-0">
                      <CheckCircle2 className="w-3.5 h-3.5" /> Enviado
                    </span>
                  ) : (
                    <span className="inline-flex items-center gap-1 text-xs font-bold bg-rose-500 text-white px-2.5 py-1 rounded-full shrink-0">
                      <XCircle className="w-3.5 h-3.5" /> Error
                    </span>
                  )}
                </div>
              </DialogHeader>

              {/* Context Bar (Radicado + Cita) */}
              {(selectedLog.request_id || selectedLog.appointment_id) && (
                <div className="px-6 py-2.5 bg-slate-50 border-b border-slate-200 flex flex-wrap items-center justify-between gap-2 text-xs">
                  <div className="flex flex-wrap items-center gap-2">
                    {selectedLog.request_id && selectedLog.requests?.radicado && (
                      <Link
                        href={`/admin/requests/${selectedLog.request_id}`}
                        className="inline-flex items-center gap-1 font-mono font-bold text-teal-700 bg-teal-50 hover:bg-teal-100 border border-teal-200 px-2.5 py-1 rounded-lg transition-colors"
                      >
                        📋 {selectedLog.requests.radicado}
                        <ExternalLink className="w-3 h-3" />
                      </Link>
                    )}
                    {selectedLog.appointment_id && selectedLog.appointments?.appointment_date && (
                      <Link
                        href={`/admin/appointments?date=${selectedLog.appointments.appointment_date}`}
                        className="inline-flex items-center gap-1 font-semibold text-amber-800 bg-amber-50 hover:bg-amber-100 border border-amber-200 px-2.5 py-1 rounded-lg transition-colors"
                      >
                        📅 Cita: {selectedLog.appointments.appointment_date} · {selectedLog.appointments.appointment_time?.slice(0, 5)}
                        <ExternalLink className="w-3 h-3" />
                      </Link>
                    )}
                  </div>

                  {filtered.length > 1 && (
                    <span className="text-[11px] font-semibold text-slate-400">
                      Registro {(selectedIndex ?? 0) + 1} de {filtered.length}
                    </span>
                  )}
                </div>
              )}

              {/* Error Banner if failed */}
              {selectedLog.status !== 'sent' && selectedLog.error_message && (
                <div className="mx-6 mt-4 p-3 rounded-xl bg-rose-50 border border-rose-200 flex items-start gap-2.5 text-xs text-rose-800">
                  <AlertCircle className="w-4 h-4 text-rose-600 shrink-0 mt-0.5" />
                  <div>
                    <p className="font-bold text-rose-900">Detalle del error de envío:</p>
                    <p className="mt-0.5 break-words">{selectedLog.error_message}</p>
                  </div>
                </div>
              )}

              {/* WhatsApp Chat Bubble Preview */}
              <div className="p-6 bg-[#EFEAE2]/80 max-h-[55vh] overflow-y-auto">
                <div className="ml-auto max-w-[92%] rounded-2xl rounded-tr-sm bg-[#D9FDD3] border border-emerald-200/80 shadow-sm px-4 py-3 text-[13.5px] text-slate-800 leading-relaxed whitespace-pre-wrap">
                  {renderWhatsAppText(selectedLog.message_content || '')}
                  <div className="flex items-center justify-end gap-1 mt-2 text-[10px] text-emerald-800/70 font-medium">
                    <span>{formatCO(new Date(selectedLog.created_at), 'HH:mm')}</span>
                    {selectedLog.status === 'sent' && <span>✓✓</span>}
                  </div>
                </div>
              </div>

              {/* Footer Actions */}
              <DialogFooter className="px-6 py-3.5 bg-white border-t border-slate-200 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2">
                <div className="flex items-center gap-2">
                  {filtered.length > 1 && (
                    <div className="inline-flex items-center rounded-lg border border-slate-200 bg-slate-50 p-0.5">
                      <Button type="button" variant="ghost" size="sm" onClick={goPrevLog} className="h-7 px-2 text-xs text-slate-600">
                        <ChevronLeft className="w-4 h-4 mr-0.5" /> Anterior
                      </Button>
                      <Button type="button" variant="ghost" size="sm" onClick={goNextLog} className="h-7 px-2 text-xs text-slate-600">
                        Siguiente <ChevronRight className="w-4 h-4 ml-0.5" />
                      </Button>
                    </div>
                  )}
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={() => handleCopyText(selectedLog.id, selectedLog.message_content || '')}
                    className="h-8 text-xs font-semibold"
                  >
                    {copiedId === selectedLog.id ? (
                      <>
                        <Check className="w-3.5 h-3.5 mr-1 text-emerald-600" /> Copiado
                      </>
                    ) : (
                      <>
                        <Copy className="w-3.5 h-3.5 mr-1" /> Copiar texto
                      </>
                    )}
                  </Button>
                </div>

                <div className="flex items-center gap-2">
                  {selectedLog.patient_phone && (
                    <a
                      href={`https://wa.me/57${String(selectedLog.patient_phone).replace(/\D/g, '')}`}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1.5 h-8 px-3 rounded-lg text-xs font-semibold bg-emerald-600 hover:bg-emerald-700 text-white transition-colors"
                    >
                      <Phone className="w-3.5 h-3.5" /> Abrir WhatsApp
                    </a>
                  )}
                  <Button type="button" variant="outline" size="sm" onClick={() => setSelectedIndex(null)} className="h-8 text-xs">
                    Cerrar
                  </Button>
                </div>
              </DialogFooter>
            </>
          )}
        </DialogContent>
      </Dialog>
    </div>
  )
}
