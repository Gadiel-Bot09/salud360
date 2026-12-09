'use client'

import { useState } from 'react'
import Link from 'next/link'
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
import { AUDIT_STATUS_META, formatBytes } from '@/lib/clinical-audit'
import type { ClinicalAuditReportBundle } from '@/lib/clinical-audit-metrics'
import { formatCO } from '@/lib/utils'
import {
  ShieldCheck,
  AlertTriangle,
  CheckCircle2,
  XCircle,
  Clock,
  FileSpreadsheet,
  FileText,
  Loader2,
  RefreshCw,
  Link2,
  Users,
  ExternalLink,
  FileCheck2,
} from 'lucide-react'

interface Props {
  initialData: ClinicalAuditReportBundle
  onFilter: (from: string, to: string) => Promise<ClinicalAuditReportBundle>
}

export function ClinicalAuditReport({ initialData, onFilter }: Props) {
  const [data, setData] = useState<ClinicalAuditReportBundle>(initialData)
  const [from, setFrom] = useState('')
  const [to, setTo] = useState('')
  const [loading, setLoading] = useState(false)
  const [onlyCriticalWatchlist, setOnlyCriticalWatchlist] = useState(false)

  const handleApplyFilter = async () => {
    setLoading(true)
    try {
      const fresh = await onFilter(from, to)
      setData(fresh)
    } finally {
      setLoading(false)
    }
  }

  const handleClear = async () => {
    setFrom('')
    setTo('')
    setLoading(true)
    try {
      const fresh = await onFilter('', '')
      setData(fresh)
    } finally {
      setLoading(false)
    }
  }

  const handleExportExcel = async () => {
    const XLSX = await import('xlsx')
    const wb = XLSX.utils.book_new()
    const s = data.summary

    const summaryRows = [
      { Indicador: 'Total Solicitudes', Valor: s.totalRequests },
      { Indicador: 'Abiertas (Pendientes)', Valor: s.openRequests },
      { Indicador: 'Entregadas / Respondidas', Valor: s.deliveredRequests },
      { Indicador: 'En Revisión / Devueltas Auditoría', Valor: s.inAuditCount },
      { Indicador: 'Devueltas a Auditoría (activas)', Valor: s.returnedToAuditCount },
      { Indicador: 'Total Devoluciones Registradas', Valor: s.totalAuditReturns },
      { Indicador: 'Entregas Parciales Abiertas (con faltante)', Valor: s.partialDeliveryOpenCount },
      { Indicador: 'Aprobación Total', Valor: s.approvedTotalCount },
      { Indicador: 'Aprobación Parcial', Valor: s.approvedPartialCount },
      { Indicador: 'Negadas por Auditoría', Valor: s.deniedCount },
      { Indicador: 'Negadas Abiertas (pendientes de cierre)', Valor: s.deniedOpenCount },
      { Indicador: 'Entregas Directas (Sin Auditoría)', Valor: s.directDeliveryCount },
      { Indicador: `Críticas (+${s.slaAlertDays} días)`, Valor: s.criticalCount },
      { Indicador: '% Aprobación Auditoría', Valor: `${s.approvalRatePercent}%` },
      { Indicador: 'Tiempo Promedio Auditoría (horas)', Valor: s.avgAuditHours ?? 'N/A' },
      { Indicador: 'Tiempo Promedio Entrega Total (horas)', Valor: s.avgDeliveryHours ?? 'N/A' },
      { Indicador: 'Enlaces Seguros MinIO Emitidos', Valor: s.secureLinksCount },
      { Indicador: 'Descargas Seguras Registradas', Valor: s.totalSecureDownloads },
      { Indicador: 'Entregas por Correo Corporativo Externo', Valor: s.externalEmailDeliveriesCount },
      { Indicador: 'Entregas Presenciales / Ventanilla', Valor: s.inPersonDeliveriesCount },
    ]

    const auditorRows = data.byAuditor.map(a => ({
      Auditor: a.auditorName,
      Asignadas: a.totalAssigned,
      'En Curso': a.inProgress,
      'Aprobación Total': a.approvedTotal,
      'Aprobación Parcial': a.approvedPartial,
      Negadas: a.denied,
      '% Aprobación': `${a.approvalRatePercent}%`,
      'Promedio Dictamen (h)': a.avgDecisionHours ?? '—',
    }))

    const applicantRows = data.byApplicantType.map(t => ({
      'Tipo de Solicitante': t.applicantType,
      Total: t.total,
      Abiertas: t.open,
      [`Críticas (+${s.slaAlertDays}d)`]: t.critical,
      'Aprob. Total': t.approvedTotal,
      'Aprob. Parcial': t.approvedPartial,
      Negadas: t.denied,
      'Envío Directo': t.directDeliveries,
    }))

    const slaRows = data.slaWatchlist.map(w => ({
      Radicado: w.radicado,
      Paciente: w.patientName,
      Documento: w.patientDocument,
      Solicitante: w.applicantType,
      'Estado Auditoría': AUDIT_STATUS_META[w.auditStatus].shortLabel,
      Auditor: w.assignedAuditorName,
      'Días Abierta': w.daysOpen,
      Semáforo: w.severity === 'critical' ? 'CRÍTICO' : w.severity === 'warning' ? 'ALERTA' : 'A TIEMPO',
    }))

    XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(summaryRows), 'Resumen KPI')
    XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(auditorRows.length ? auditorRows : [{ Mensaje: 'Sin datos' }]), 'Productividad Auditores')
    XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(applicantRows.length ? applicantRows : [{ Mensaje: 'Sin datos' }]), 'Por Solicitante')
    XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(slaRows.length ? slaRows : [{ Mensaje: 'Sin pendientes' }]), 'Alertas SLA')

    const suffix = from || to ? `_${from || 'inicio'}_${to || 'hoy'}` : ''
    XLSX.writeFile(wb, `Indicadores_Auditoria_HC${suffix}.xlsx`)
  }

  const handleExportPdf = async () => {
    const { jsPDF } = await import('jspdf')
    const autoTable = (await import('jspdf-autotable')).default
    const doc = new jsPDF({ orientation: 'landscape', unit: 'mm', format: 'letter' })
    const s = data.summary

    doc.setFont('helvetica', 'bold')
    doc.setFontSize(14)
    doc.setTextColor(76, 29, 149)
    doc.text('Salud360 — Reporte de Auditoría Médica/Legal HC e Indicadores SLA', 14, 15)

    doc.setFont('helvetica', 'normal')
    doc.setFontSize(9)
    doc.setTextColor(100, 116, 139)
    doc.text(
      `Período: ${from || 'Histórico'} a ${to || 'Actual'} · Total: ${s.totalRequests} · Críticas (+${s.slaAlertDays}d): ${s.criticalCount} · Aprobación: ${s.approvalRatePercent}%`,
      14,
      21
    )

    autoTable(doc, {
      startY: 26,
      head: [['Auditor', 'Asignadas', 'En Curso', 'Aprob. Total', 'Aprob. Parcial', 'Negadas', '% Aprob.', 'Prom. Dictamen (h)']],
      body: data.byAuditor.length
        ? data.byAuditor.map(a => [
            a.auditorName,
            a.totalAssigned,
            a.inProgress,
            a.approvedTotal,
            a.approvedPartial,
            a.denied,
            `${a.approvalRatePercent}%`,
            a.avgDecisionHours !== null ? `${a.avgDecisionHours} h` : '—',
          ])
        : [['Sin dictámenes registrados en el período', '', '', '', '', '', '', '']],
      headStyles: { fillColor: [91, 33, 182] },
      styles: { fontSize: 8.5 },
    })

    const nextY = ((doc as any).lastAutoTable?.finalY || 70) + 8
    autoTable(doc, {
      startY: nextY,
      head: [['Radicado', 'Paciente', 'Solicitante', 'Estado Auditoría', 'Auditor', 'Días', 'Semáforo']],
      body: data.slaWatchlist.slice(0, 40).map(w => [
        w.radicado,
        w.patientName,
        w.applicantType,
        AUDIT_STATUS_META[w.auditStatus].shortLabel,
        w.assignedAuditorName,
        `${w.daysOpen} d`,
        w.severity === 'critical' ? 'CRÍTICO' : w.severity === 'warning' ? 'ALERTA' : 'A TIEMPO',
      ]),
      headStyles: { fillColor: [15, 118, 110] },
      styles: { fontSize: 8 },
    })

    doc.save('Reporte_Auditoria_HC_SLA.pdf')
  }

  if (data.migrationMissing) {
    return (
      <div className="rounded-xl border border-amber-200 bg-amber-50 p-6 text-sm text-amber-950 space-y-2">
        <p className="font-bold">Migración SQL de Fase 3 pendiente en esta base de datos</p>
        <p>
          Ejecuta <code className="bg-white px-1.5 py-0.5 rounded font-mono text-xs">supabase/migrations/20261206_clinical_audit_and_hybrid_delivery.sql</code> en la instancia dedicada de esta clínica para habilitar los indicadores de auditoría HC.
        </p>
      </div>
    )
  }

  const s = data.summary
  const totalVerdicts = s.approvedTotalCount + s.approvedPartialCount + s.deniedCount + s.directDeliveryCount
  const pct = (n: number) => (totalVerdicts > 0 ? Math.round((n / totalVerdicts) * 100) : 0)

  const visibleWatchlist = onlyCriticalWatchlist
    ? data.slaWatchlist.filter(w => w.severity === 'critical')
    : data.slaWatchlist

  return (
    <div className="space-y-6">
      {/* Filter & Export Bar */}
      <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-4 bg-slate-50 border border-slate-200 rounded-xl p-4">
        <div className="flex flex-wrap items-end gap-3">
          <div className="space-y-1">
            <label className="text-[11px] font-bold uppercase text-slate-500">Desde</label>
            <Input type="date" value={from} onChange={e => setFrom(e.target.value)} className="h-9 bg-white text-sm w-40" />
          </div>
          <div className="space-y-1">
            <label className="text-[11px] font-bold uppercase text-slate-500">Hasta</label>
            <Input type="date" value={to} onChange={e => setTo(e.target.value)} className="h-9 bg-white text-sm w-40" />
          </div>
          <Button type="button" size="sm" onClick={handleApplyFilter} disabled={loading} className="h-9 bg-purple-700 hover:bg-purple-800 text-white gap-1.5">
            {loading ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <RefreshCw className="w-3.5 h-3.5" />}
            Actualizar
          </Button>
          {(from || to) && (
            <Button type="button" variant="ghost" size="sm" onClick={handleClear} disabled={loading} className="h-9 text-xs">
              Limpiar
            </Button>
          )}
        </div>

        <div className="flex items-center gap-2 flex-wrap">
          <Button type="button" variant="outline" size="sm" onClick={handleExportExcel} className="h-9 gap-1.5 border-emerald-200 text-emerald-700 hover:bg-emerald-50">
            <FileSpreadsheet className="w-4 h-4" />
            Exportar Excel
          </Button>
          <Button type="button" variant="outline" size="sm" onClick={handleExportPdf} className="h-9 gap-1.5 border-rose-200 text-rose-700 hover:bg-rose-50">
            <FileText className="w-4 h-4" />
            Exportar PDF
          </Button>
        </div>
      </div>

      {/* Executive KPI Cards */}
      <div className="grid grid-cols-2 md:grid-cols-4 gap-3.5">
        <div className="rounded-2xl border border-purple-200 bg-purple-50/50 p-4 space-y-1">
          <div className="flex items-center justify-between text-purple-700">
            <span className="text-[11px] font-bold uppercase tracking-wider">En Auditoría / Abiertas</span>
            <ShieldCheck className="w-4 h-4" />
          </div>
          <p className="text-3xl font-black text-purple-950 tabular-nums">
            {s.inAuditCount} <span className="text-sm font-semibold text-purple-600">/ {s.openRequests}</span>
          </p>
          <p className="text-[11px] text-purple-700">
            {s.unassignedOpenCount} sin asignar · {s.returnedToAuditCount} devueltas · {s.partialDeliveryOpenCount} parciales abiertas
          </p>
        </div>

        <div className="rounded-2xl border border-emerald-200 bg-emerald-50/50 p-4 space-y-1">
          <div className="flex items-center justify-between text-emerald-700">
            <span className="text-[11px] font-bold uppercase tracking-wider">Aprobación Auditoría</span>
            <CheckCircle2 className="w-4 h-4" />
          </div>
          <p className="text-3xl font-black text-emerald-900 tabular-nums">{s.approvalRatePercent}%</p>
          <p className="text-[11px] text-emerald-700">
            {s.approvedTotalCount} totales · {s.approvedPartialCount} parciales · {s.deniedCount} negadas · {s.totalAuditReturns} devol.
          </p>
        </div>

        <div className="rounded-2xl border border-sky-200 bg-sky-50/50 p-4 space-y-1">
          <div className="flex items-center justify-between text-sky-700">
            <span className="text-[11px] font-bold uppercase tracking-wider">Entregas y Enlaces HC</span>
            <Link2 className="w-4 h-4" />
          </div>
          <p className="text-3xl font-black text-sky-950 tabular-nums">{s.deliveredRequests}</p>
          <p className="text-[11px] text-sky-800">
            {s.directDeliveryCount} directas · {s.secureLinksCount} enlaces ({s.totalSecureDownloads} descargas · {formatBytes(s.totalSecureBytes)})
            {(s.externalEmailDeliveriesCount > 0 || s.inPersonDeliveriesCount > 0) && (
              <> · {s.externalEmailDeliveriesCount} correo ext. · {s.inPersonDeliveriesCount} presencial</>
            )}
          </p>
        </div>

        <div className={`rounded-2xl border p-4 space-y-1 ${s.criticalCount > 0 ? 'border-rose-300 bg-rose-50' : 'border-slate-200 bg-white'}`}>
          <div className={`flex items-center justify-between ${s.criticalCount > 0 ? 'text-rose-700' : 'text-slate-500'}`}>
            <span className="text-[11px] font-bold uppercase tracking-wider">Críticas (+{s.slaAlertDays} días)</span>
            <AlertTriangle className="w-4 h-4" />
          </div>
          <p className={`text-3xl font-black tabular-nums ${s.criticalCount > 0 ? 'text-rose-700' : 'text-slate-800'}`}>
            {s.criticalCount}
          </p>
          <p className="text-[11px] text-slate-600">
            Prom. entrega total: {s.avgDeliveryHours !== null ? `${s.avgDeliveryHours} h` : '—'}
          </p>
        </div>
      </div>

      {/* Distribution Bar */}
      {totalVerdicts > 0 && (
        <div className="rounded-2xl border border-slate-200 bg-white p-4 space-y-2.5">
          <div className="flex items-center justify-between text-xs font-bold text-slate-700">
            <span>Distribución de Resoluciones (Auditoría + Gestión Documental)</span>
            <span className="text-slate-400 font-medium">{totalVerdicts} resoluciones</span>
          </div>
          <div className="w-full h-3.5 rounded-full overflow-hidden flex bg-slate-100">
            {s.approvedTotalCount > 0 && <div className="bg-emerald-500 h-full" style={{ width: `${pct(s.approvedTotalCount)}%` }} title={`Aprobación Total: ${s.approvedTotalCount}`} />}
            {s.approvedPartialCount > 0 && <div className="bg-amber-400 h-full" style={{ width: `${pct(s.approvedPartialCount)}%` }} title={`Aprobación Parcial: ${s.approvedPartialCount}`} />}
            {s.directDeliveryCount > 0 && <div className="bg-sky-500 h-full" style={{ width: `${pct(s.directDeliveryCount)}%` }} title={`Envío Directo: ${s.directDeliveryCount}`} />}
            {s.deniedCount > 0 && <div className="bg-rose-500 h-full" style={{ width: `${pct(s.deniedCount)}%` }} title={`Negadas: ${s.deniedCount}`} />}
          </div>
          <div className="flex flex-wrap gap-4 text-[11px] text-slate-600">
            <span className="inline-flex items-center gap-1.5"><span className="w-2.5 h-2.5 rounded-full bg-emerald-500" /> Aprob. Total ({s.approvedTotalCount} · {pct(s.approvedTotalCount)}%)</span>
            <span className="inline-flex items-center gap-1.5"><span className="w-2.5 h-2.5 rounded-full bg-amber-400" /> Aprob. Parcial ({s.approvedPartialCount} · {pct(s.approvedPartialCount)}%)</span>
            <span className="inline-flex items-center gap-1.5"><span className="w-2.5 h-2.5 rounded-full bg-sky-500" /> Envío Directo Gestión Doc. ({s.directDeliveryCount} · {pct(s.directDeliveryCount)}%)</span>
            <span className="inline-flex items-center gap-1.5"><span className="w-2.5 h-2.5 rounded-full bg-rose-500" /> Negadas ({s.deniedCount} · {pct(s.deniedCount)}%)</span>
          </div>
        </div>
      )}

      {/* Two-column Tables: Productivity by Auditor + Breakdown by Applicant Type */}
      <div className="grid grid-cols-1 xl:grid-cols-2 gap-6">
        {/* Productividad por Auditor */}
        <div className="rounded-2xl border border-slate-200 bg-white overflow-hidden">
          <div className="px-5 py-3.5 border-b border-slate-100 bg-slate-50/80 flex items-center gap-2">
            <Users className="w-4 h-4 text-purple-600" />
            <h3 className="text-sm font-bold text-slate-800">Productividad por Auditor</h3>
          </div>
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Auditor</TableHead>
                <TableHead className="text-center">Asig.</TableHead>
                <TableHead className="text-center">Total</TableHead>
                <TableHead className="text-center">Parcial</TableHead>
                <TableHead className="text-center">Neg.</TableHead>
                <TableHead className="text-right">Prom. (h)</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {data.byAuditor.length === 0 ? (
                <TableRow>
                  <TableCell colSpan={6} className="text-center py-8 text-xs text-slate-400">
                    Sin solicitudes asignadas a auditores en este período.
                  </TableCell>
                </TableRow>
              ) : (
                data.byAuditor.map(a => (
                  <TableRow key={a.auditorId}>
                    <TableCell className="font-semibold text-xs text-slate-800">
                      {a.auditorName}
                      {a.inProgress > 0 && (
                        <span className="ml-1.5 text-[10px] font-bold px-1.5 py-0.5 rounded bg-purple-100 text-purple-700">
                          {a.inProgress} pend.
                        </span>
                      )}
                      {a.returnedCount > 0 && (
                        <span className="ml-1 text-[10px] font-bold px-1.5 py-0.5 rounded bg-orange-100 text-orange-800">
                          {a.returnedCount} dev.
                        </span>
                      )}
                    </TableCell>
                    <TableCell className="text-center text-xs font-bold">{a.totalAssigned}</TableCell>
                    <TableCell className="text-center text-xs text-emerald-700 font-semibold">{a.approvedTotal}</TableCell>
                    <TableCell className="text-center text-xs text-amber-700 font-semibold">{a.approvedPartial}</TableCell>
                    <TableCell className="text-center text-xs text-rose-700 font-semibold">{a.denied}</TableCell>
                    <TableCell className="text-right text-xs font-mono text-slate-600">
                      {a.avgDecisionHours !== null ? `${a.avgDecisionHours} h` : '—'}
                    </TableCell>
                  </TableRow>
                ))
              )}
            </TableBody>
          </Table>
        </div>

        {/* Desglose por Tipo de Solicitante */}
        <div className="rounded-2xl border border-slate-200 bg-white overflow-hidden">
          <div className="px-5 py-3.5 border-b border-slate-100 bg-slate-50/80 flex items-center gap-2">
            <FileCheck2 className="w-4 h-4 text-indigo-600" />
            <h3 className="text-sm font-bold text-slate-800">Desglose por Tipo de Solicitante</h3>
          </div>
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Solicitante</TableHead>
                <TableHead className="text-center">Total</TableHead>
                <TableHead className="text-center">Abiertas</TableHead>
                <TableHead className="text-center">Críticas</TableHead>
                <TableHead className="text-center">Directas</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {data.byApplicantType.length === 0 ? (
                <TableRow>
                  <TableCell colSpan={5} className="text-center py-8 text-xs text-slate-400">
                    Sin solicitudes en este período.
                  </TableCell>
                </TableRow>
              ) : (
                data.byApplicantType.map(t => (
                  <TableRow key={t.applicantType}>
                    <TableCell className="font-semibold text-xs text-slate-800">{t.applicantType}</TableCell>
                    <TableCell className="text-center text-xs font-bold">{t.total}</TableCell>
                    <TableCell className="text-center text-xs text-slate-600">{t.open}</TableCell>
                    <TableCell className="text-center">
                      {t.critical > 0 ? (
                        <span className="text-[11px] font-bold px-2 py-0.5 rounded-full bg-rose-100 text-rose-700">
                          {t.critical}
                        </span>
                      ) : (
                        <span className="text-xs text-slate-400">0</span>
                      )}
                    </TableCell>
                    <TableCell className="text-center text-xs text-sky-700 font-semibold">{t.directDeliveries}</TableCell>
                  </TableRow>
                ))
              )}
            </TableBody>
          </Table>
        </div>
      </div>

      {/* SLA Watchlist Table */}
      <div className="rounded-2xl border border-slate-200 bg-white overflow-hidden">
        <div className="px-5 py-3.5 border-b border-slate-100 bg-slate-50/80 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Clock className="w-4 h-4 text-rose-600" />
            <h3 className="text-sm font-bold text-slate-800">
              Semáforo SLA de Solicitudes Pendientes ({visibleWatchlist.length})
            </h3>
          </div>
          <label className="inline-flex items-center gap-2 text-xs font-semibold text-rose-800 bg-rose-50 border border-rose-200 px-3 py-1 rounded-lg cursor-pointer">
            <input
              type="checkbox"
              checked={onlyCriticalWatchlist}
              onChange={e => setOnlyCriticalWatchlist(e.target.checked)}
            />
            Mostrar solo críticas (+{s.slaAlertDays} días)
          </label>
        </div>

        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Radicado / Fecha</TableHead>
              <TableHead>Paciente y Solicitante</TableHead>
              <TableHead>Auditoría</TableHead>
              <TableHead>Auditor</TableHead>
              <TableHead>Antigüedad SLA</TableHead>
              <TableHead className="text-right">Acción</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {visibleWatchlist.length === 0 ? (
              <TableRow>
                <TableCell colSpan={6} className="text-center py-8 text-xs text-slate-400">
                  {onlyCriticalWatchlist
                    ? `¡Excelente! No hay solicitudes vencidas con más de ${s.slaAlertDays} días.`
                    : 'No hay solicitudes abiertas pendientes.'}
                </TableCell>
              </TableRow>
            ) : (
              visibleWatchlist.slice(0, 100).map(w => {
                const meta = AUDIT_STATUS_META[w.auditStatus]
                return (
                  <TableRow key={w.id} className={w.severity === 'critical' ? 'bg-rose-50/40' : undefined}>
                    <TableCell>
                      <p className="font-mono text-xs font-bold text-teal-800">{w.radicado}</p>
                      <p className="text-[11px] text-slate-400">
                        {formatCO(new Date(w.createdAt), 'd MMM yyyy')}
                      </p>
                    </TableCell>
                    <TableCell>
                      <p className="text-xs font-semibold text-slate-800">{w.patientName}</p>
                      <p className="text-[11px] text-slate-500">{w.applicantType}</p>
                    </TableCell>
                    <TableCell className="space-y-1">
                      <div className="flex items-center gap-1 flex-wrap">
                        <span className={`inline-flex items-center gap-1 text-[10px] font-bold px-2 py-0.5 rounded-full border ${meta.badgeClass}`}>
                          {meta.shortLabel}
                        </span>
                        {w.status === 'partial_delivery' && (
                          <span className="inline-flex items-center text-[10px] font-bold px-1.5 py-0.5 rounded-full bg-orange-100 text-orange-900 border border-orange-300">
                            Parcial
                          </span>
                        )}
                      </div>
                      {w.pendingDocumentsNotes && (
                        <p className="text-[10px] text-orange-800 max-w-[180px] truncate" title={w.pendingDocumentsNotes}>
                          Falta: {w.pendingDocumentsNotes}
                        </p>
                      )}
                    </TableCell>
                    <TableCell className="text-xs text-slate-600">{w.assignedAuditorName}</TableCell>
                    <TableCell>
                      {w.severity === 'critical' ? (
                        <span className="inline-flex items-center gap-1 text-[11px] font-extrabold text-rose-700 bg-rose-100 border border-rose-300 px-2 py-0.5 rounded-full">
                          <AlertTriangle className="w-3 h-3" /> {w.daysOpen}d crítico
                        </span>
                      ) : w.severity === 'warning' ? (
                        <span className="text-[11px] font-bold text-amber-800 bg-amber-100 border border-amber-200 px-2 py-0.5 rounded-full">
                          {w.daysOpen}d alerta
                        </span>
                      ) : (
                        <span className="text-[11px] font-semibold text-teal-700 bg-teal-50 border border-teal-200 px-2 py-0.5 rounded-full">
                          {w.daysOpen}d a tiempo
                        </span>
                      )}
                    </TableCell>
                    <TableCell className="text-right">
                      <Link
                        href={`/admin/requests/${w.id}`}
                        className="inline-flex items-center gap-1 text-xs font-semibold text-indigo-700 hover:underline"
                      >
                        Abrir <ExternalLink className="w-3 h-3" />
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
