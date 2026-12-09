import { describe, it, expect } from 'vitest'
import { computeClinicalAuditReport } from '../clinical-audit-metrics'

describe('Clinical Audit KPIs & SLA Watchlist (src/lib/clinical-audit-metrics.ts)', () => {
  const fixedNow = new Date('2026-12-06T18:00:00Z')

  it('calcula correctamente productividad por auditor, tasas de aprobación, entregas directas, enlaces y semáforo SLA', () => {
    const result = computeClinicalAuditReport({
      now: fixedNow,
      slaAlertDays: 5,
      userNameMap: {
        aud1: 'Dra. Carolina Méndez',
        aud2: 'Dr. Javier Rojas',
      },
      requests: [
        // 1. Aprobada total y entregada en 12h (auditoría duró 4h)
        {
          id: 'r1',
          radicado: 'RAD-1',
          type: 'Historia Clínica',
          status: 'responded',
          created_at: '2026-12-05T00:00:00Z',
          patient_document_number: '1001',
          patient_data_json: { fullName: 'Paciente Uno', 'Tipo de Solicitante': 'Titular (Paciente)' },
          audit_status: 'approved_total',
          assigned_auditor_id: 'aud1',
          audit_assigned_at: '2026-12-05T02:00:00Z',
          audit_decided_at: '2026-12-05T06:00:00Z',
          delivered_at: '2026-12-05T12:00:00Z',
        },
        // 2. Aprobada parcial y aún abierta con 6 días (CRÍTICA >= 5d)
        {
          id: 'r2',
          radicado: 'RAD-2',
          type: 'Historia Clínica',
          status: 'processing',
          created_at: '2026-11-30T10:00:00Z',
          patient_document_number: '1002',
          patient_data_json: { fullName: 'Paciente Dos', 'Tipo de Solicitante': 'Familiar de Paciente Fallecido' },
          audit_status: 'approved_partial',
          assigned_auditor_id: 'aud1',
          audit_assigned_at: '2026-12-01T10:00:00Z',
          audit_decided_at: '2026-12-01T16:00:00Z',
        },
        // 3. Negada por aud2 y respondida
        {
          id: 'r3',
          radicado: 'RAD-3',
          type: 'Historia Clínica',
          status: 'responded',
          created_at: '2026-12-04T10:00:00Z',
          patient_document_number: '1003',
          patient_data_json: { fullName: 'Paciente Tres', 'Tipo de Solicitante': 'Tercero Autorizado' },
          audit_status: 'denied',
          assigned_auditor_id: 'aud2',
          audit_assigned_at: '2026-12-04T12:00:00Z',
          audit_decided_at: '2026-12-04T14:00:00Z',
          delivered_at: '2026-12-04T16:00:00Z',
        },
        // 4. Envío directo por Gestión Documental sin auditoría previa
        {
          id: 'r4',
          radicado: 'RAD-4',
          type: 'Historia Clínica',
          status: 'responded',
          created_at: '2026-12-06T10:00:00Z',
          patient_document_number: '1004',
          patient_data_json: { fullName: 'Paciente Cuatro', 'Tipo de Solicitante': 'Titular (Paciente)' },
          audit_status: 'not_required',
          direct_delivery_without_audit: true,
          delivered_at: '2026-12-06T12:00:00Z',
        },
        // 5. En auditoría abierta con 3 días (WARNING)
        {
          id: 'r5',
          radicado: 'RAD-5',
          type: 'Historia Clínica',
          status: 'processing',
          created_at: '2026-12-03T10:00:00Z',
          patient_document_number: '1005',
          patient_data_json: { fullName: 'Paciente Cinco', 'Tipo de Solicitante': 'Familiar de Paciente Fallecido' },
          audit_status: 'in_audit',
          assigned_auditor_id: 'aud2',
          audit_assigned_at: '2026-12-04T08:00:00Z',
        },
      ],
      deliveryLinks: [
        { id: 'l1', request_id: 'r1', total_size_bytes: 25 * 1024 * 1024, download_count: 3, revoked: false },
        { id: 'l2', request_id: 'r4', total_size_bytes: 10 * 1024 * 1024, download_count: 1, revoked: true },
      ],
    })

    // Resumen ejecutivo
    expect(result.summary.totalRequests).toBe(5)
    expect(result.summary.openRequests).toBe(2)
    expect(result.summary.deliveredRequests).toBe(3)
    expect(result.summary.approvedTotalCount).toBe(1)
    expect(result.summary.approvedPartialCount).toBe(1)
    expect(result.summary.deniedCount).toBe(1)
    expect(result.summary.directDeliveryCount).toBe(1)
    expect(result.summary.inAuditCount).toBe(1)
    expect(result.summary.criticalCount).toBe(1) // r2 tiene 6 días
    expect(result.summary.approvalRatePercent).toBe(67) // 2 de 3 dictaminadas
    expect(result.summary.avgAuditHours).toBe(4) // (4 + 6 + 2) / 3 = 4.0h
    expect(result.summary.secureLinksCount).toBe(1) // solo activos no revocados
    expect(result.summary.totalSecureDownloads).toBe(4)

    // Productividad por auditor
    const aud1 = result.byAuditor.find(a => a.auditorId === 'aud1')!
    expect(aud1.auditorName).toBe('Dra. Carolina Méndez')
    expect(aud1.totalAssigned).toBe(2)
    expect(aud1.approvedTotal).toBe(1)
    expect(aud1.approvedPartial).toBe(1)
    expect(aud1.approvalRatePercent).toBe(100)
    expect(aud1.avgDecisionHours).toBe(5) // (4 + 6) / 2

    const aud2 = result.byAuditor.find(a => a.auditorId === 'aud2')!
    expect(aud2.denied).toBe(1)
    expect(aud2.inProgress).toBe(1)
    expect(aud2.approvalRatePercent).toBe(0)

    // Watchlist SLA ordenada por antigüedad
    expect(result.slaWatchlist.length).toBe(2)
    expect(result.slaWatchlist[0].radicado).toBe('RAD-2')
    expect(result.slaWatchlist[0].severity).toBe('critical')
    expect(result.slaWatchlist[1].radicado).toBe('RAD-5')
    expect(result.slaWatchlist[1].severity).toBe('warning')
  })

  it('mantiene las Entregas Parciales y Devueltas en pendientes del Auditor, KPIs de calidad y Watchlist SLA', () => {
    const result = computeClinicalAuditReport({
      now: fixedNow,
      slaAlertDays: 5,
      userNameMap: { aud1: 'Dr. Auditor' },
      deliveryLinks: [],
      requests: [
        {
          id: 'p1',
          radicado: 'RAD-PARCIAL',
          type: 'Historia Clínica',
          status: 'partial_delivery',
          created_at: '2026-11-29T10:00:00Z',
          patient_document_number: '2001',
          patient_data_json: { fullName: 'Paciente Parcial', 'Tipo de Solicitante': 'Titular (Paciente)' },
          audit_status: 'approved_partial',
          assigned_auditor_id: 'aud1',
          pending_documents_notes: 'Epicrisis de hospitalización',
          partial_delivered_at: '2026-12-02T10:00:00Z',
        },
        {
          id: 'p2',
          radicado: 'RAD-DEVUELTA',
          type: 'Historia Clínica',
          status: 'processing',
          created_at: '2026-12-03T10:00:00Z',
          patient_document_number: '2002',
          patient_data_json: { fullName: 'Paciente Devuelto', 'Tipo de Solicitante': 'Tercero Autorizado' },
          audit_status: 'returned_to_audit',
          assigned_auditor_id: 'aud1',
          audit_return_count: 2,
        },
        {
          id: 'p3',
          radicado: 'RAD-NEGADA-ABIERTA',
          type: 'Historia Clínica',
          status: 'processing',
          created_at: '2026-12-01T10:00:00Z',
          patient_document_number: '2003',
          patient_data_json: { fullName: 'Paciente Negado', 'Tipo de Solicitante': 'Tercero Autorizado' },
          audit_status: 'denied',
          assigned_auditor_id: 'aud1',
        },
      ],
    })

    expect(result.summary.openRequests).toBe(3)
    expect(result.summary.partialDeliveryOpenCount).toBe(1)
    expect(result.summary.returnedToAuditCount).toBe(1)
    expect(result.summary.totalAuditReturns).toBe(2)
    expect(result.summary.deniedOpenCount).toBe(1)
    expect(result.summary.criticalCount).toBe(2) // p1 (7d) + p3 (5d)

    const aud1 = result.byAuditor[0]
    expect(aud1.inProgress).toBe(2) // p1 (approved_partial abierta) + p2 (returned_to_audit)
    expect(aud1.returnedCount).toBe(1)
    expect(aud1.pendingPartialCount).toBe(1)

    const partialWatch = result.slaWatchlist.find(w => w.radicado === 'RAD-PARCIAL')!
    expect(partialWatch.status).toBe('partial_delivery')
    expect(partialWatch.pendingDocumentsNotes).toBe('Epicrisis de hospitalización')
    expect(partialWatch.severity).toBe('critical')
  })
})
