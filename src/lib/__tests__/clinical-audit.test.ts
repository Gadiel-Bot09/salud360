import { describe, it, expect } from 'vitest'
import {
  evaluateHybridDelivery,
  validateDocumentalDelivery,
  normalizeAuditStatus,
  formatBytes,
} from '../clinical-audit'

const MB = 1024 * 1024

describe('Clinical Audit Governance & Hybrid Delivery (src/lib/clinical-audit.ts)', () => {
  it('decide adjunto directo en Brevo cuando el peso es menor al umbral (<8 MB)', () => {
    const res = evaluateHybridDelivery([{ size: 2.5 * MB }, { size: 3.0 * MB }], 8, true)
    expect(res.mode).toBe('attachment')
    expect(res.fileCount).toBe(2)
    expect(res.totalMB).toBe(5.5)
  })

  it('cambia automáticamente a enlace seguro temporal en MinIO cuando el peso es >= 8 MB', () => {
    const res = evaluateHybridDelivery([{ size: 18.4 * MB }], 8, true)
    expect(res.mode).toBe('secure_link')
    expect(res.totalMB).toBe(18.4)
  })

  it('mantiene adjunto clásico si hybrid_delivery está apagado (ej. ODIECO)', () => {
    const res = evaluateHybridDelivery([{ size: 12 * MB }], 8, false)
    expect(res.mode).toBe('attachment')
  })

  it('no impone restricciones a ODIECO cuando clinical_history_audit está desactivado', () => {
    const res = validateDocumentalDelivery({
      auditModuleEnabled: false,
      auditStatus: 'not_required',
      newStatus: 'responded',
      hasAttachments: true,
      directWithoutAudit: false,
    })
    expect(res.allowed).toBe(true)
  })

  it('autoriza entrega documental cuando Auditor aprobó Total o Parcialmente', () => {
    const total = validateDocumentalDelivery({
      auditModuleEnabled: true,
      auditStatus: 'approved_total',
      newStatus: 'responded',
      hasAttachments: true,
      directWithoutAudit: false,
    })
    expect(total.allowed).toBe(true)
    expect(total.mode).toBe('audit_approved')

    const partial = validateDocumentalDelivery({
      auditModuleEnabled: true,
      auditStatus: 'approved_partial',
      newStatus: 'responded',
      hasAttachments: true,
      directWithoutAudit: false,
    })
    expect(partial.allowed).toBe(true)
    expect(partial.mode).toBe('audit_approved')
  })

  it('bloquea envío de historia clínica si fue NEGADA por Auditor, pero permite notificar negativa sin adjuntos', () => {
    const withFiles = validateDocumentalDelivery({
      auditModuleEnabled: true,
      auditStatus: 'denied',
      newStatus: 'responded',
      hasAttachments: true,
      directWithoutAudit: true,
      directReason: 'Intento saltarse la negativa',
    })
    expect(withFiles.allowed).toBe(false)
    expect(withFiles.mode).toBe('blocked')

    const notifyOnly = validateDocumentalDelivery({
      auditModuleEnabled: true,
      auditStatus: 'denied',
      newStatus: 'responded',
      hasAttachments: false,
      directWithoutAudit: false,
    })
    expect(notifyOnly.allowed).toBe(true)
    expect(notifyOnly.mode).toBe('denial_notification')
  })

  it('exige motivo obligatorio (>=8 chars) para envío directo de Gestión Documental sin auditoría previa', () => {
    const blockedNoFlag = validateDocumentalDelivery({
      auditModuleEnabled: true,
      auditStatus: 'not_required',
      newStatus: 'responded',
      hasAttachments: true,
      directWithoutAudit: false,
    })
    expect(blockedNoFlag.allowed).toBe(false)

    const blockedShortReason = validateDocumentalDelivery({
      auditModuleEnabled: true,
      auditStatus: 'in_audit',
      newStatus: 'responded',
      hasAttachments: true,
      directWithoutAudit: true,
      directReason: 'urgente',
    })
    expect(blockedShortReason.allowed).toBe(false)

    const allowedDirect = validateDocumentalDelivery({
      auditModuleEnabled: true,
      auditStatus: 'not_required',
      newStatus: 'responded',
      hasAttachments: true,
      directWithoutAudit: true,
      directReason: 'Titular verificado presencialmente con cédula original',
    })
    expect(allowedDirect.allowed).toBe(true)
    expect(allowedDirect.mode).toBe('direct_without_audit')
  })

  it('normaliza estados desconocidos a not_required y formatea tamaños legibles', () => {
    expect(normalizeAuditStatus(null)).toBe('not_required')
    expect(normalizeAuditStatus('estado_invalido')).toBe('not_required')
    expect(normalizeAuditStatus('approved_partial')).toBe('approved_partial')
    expect(formatBytes(512 * 1024)).toBe('512 KB')
    expect(formatBytes(12.5 * MB)).toBe('12.50 MB')
  })
})
