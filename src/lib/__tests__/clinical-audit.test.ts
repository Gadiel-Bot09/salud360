import { describe, it, expect } from 'vitest'
import {
  evaluateHybridDelivery,
  validateDocumentalDelivery,
  normalizeAuditStatus,
  formatBytes,
  filterEligibleAuditors,
  canUserActAsAuditor,
  formatAuditorOptionLabel,
  isRequestOpenForAudit,
  isPendingForAuditor,
  detectLatestDeliveryChannel,
  normalizeDeliveryChannel,
  isClinicalHistoryAuditTarget,
  isDedicatedAuditorView,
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

  it('filtra el selector de auditores solo a usuarios con rol Auditor o permiso audit.decide (excluye Gestión Documental y Admin si hay auditores)', () => {
    const instUsers = [
      {
        id: 'u-admin',
        full_name: 'Admin Clinica',
        email: 'admin@clinica.com',
        active: true,
        roles: { name: 'Admin Institución', permissions: ['requests.view', 'audit.assign', 'audit.decide'] },
      },
      {
        id: 'u-aud1',
        full_name: 'Dra. María Gómez',
        email: 'maria@clinica.com',
        active: true,
        roles: { name: 'Auditor', permissions: ['requests.view', 'audit.decide', 'reports.view'] },
      },
      {
        id: 'u-aud2',
        full_name: 'Abg. Carlos Ruiz',
        email: 'carlos@clinica.com',
        active: true,
        roles: { name: 'Auditor Jurídico', permissions: ['requests.view', 'audit.decide'] },
      },
      {
        id: 'u-gest',
        full_name: 'Usuario Gestion',
        email: 'gestion@clinica.com',
        active: true,
        roles: { name: 'Gestión Documental', permissions: ['requests.view', 'requests.edit', 'audit.assign', 'documental.deliver'] },
      },
      {
        id: 'u-inactivo',
        full_name: 'Auditor Inactivo',
        email: 'inactivo@clinica.com',
        active: false,
        roles: { name: 'Auditor', permissions: ['audit.decide'] },
      },
    ]

    const result = filterEligibleAuditors(instUsers)
    expect(result.map(a => a.id)).toEqual(['u-aud2', 'u-aud1'])
    expect(result.every(a => a.is_dedicated_auditor)).toBe(true)
    expect(canUserActAsAuditor('Gestión Documental', ['requests.view', 'audit.assign', 'documental.deliver'])).toBe(false)
    expect(canUserActAsAuditor('Auditor', ['requests.view', 'audit.decide'])).toBe(true)
  })

  it('usa Admin Institución como respaldo solo si aún no hay usuarios Auditor dedicados, sin incluir nunca Gestión Documental', () => {
    const instUsers = [
      {
        id: 'u-admin',
        full_name: 'Admin Clinica',
        email: 'admin@clinica.com',
        active: true,
        roles: { name: 'Admin Institución', permissions: ['requests.view', 'audit.decide'] },
      },
      {
        id: 'u-gest',
        full_name: 'Usuario Gestion',
        email: 'gestion@clinica.com',
        active: true,
        roles: { name: 'Gestión Documental', permissions: ['requests.view', 'documental.deliver'] },
      },
    ]

    const result = filterEligibleAuditors(instUsers)
    expect(result.map(a => a.id)).toEqual(['u-admin'])
    expect(result[0].is_dedicated_auditor).toBe(false)
  })

  it('formatea etiquetas de auditor mostrando nombre y correo sin confundir con roles', () => {
    expect(
      formatAuditorOptionLabel({ full_name: 'Dra. María Gómez', email: 'maria@clinica.com', role_name: 'Auditor' })
    ).toBe('Dra. María Gómez — maria@clinica.com')

    expect(
      formatAuditorOptionLabel({ full_name: 'Abg. Carlos Ruiz', email: 'carlos@clinica.com', role_name: 'Auditor Jurídico' })
    ).toBe('Abg. Carlos Ruiz — carlos@clinica.com (Auditor Jurídico)')

    expect(
      formatAuditorOptionLabel({ full_name: null, email: 'auditor@clinica.com', role_name: 'Auditor' })
    ).toBe('auditor@clinica.com')
  })

  it('valida Entrega Parcial (partial_delivery) y bloquea envíos mientras esté Devuelta a Auditoría (returned_to_audit)', () => {
    // Exige describir documento faltante para Entrega Parcial
    const missingPending = validateDocumentalDelivery({
      auditModuleEnabled: true,
      auditStatus: 'approved_partial',
      newStatus: 'partial_delivery',
      hasAttachments: true,
      directWithoutAudit: false,
      pendingDocumentsNotes: '',
    })
    expect(missingPending.allowed).toBe(false)

    // Permite Entrega Parcial cuando viene de Aprobación Parcial con nota de faltante
    const validPartial = validateDocumentalDelivery({
      auditModuleEnabled: true,
      auditStatus: 'approved_partial',
      newStatus: 'partial_delivery',
      hasAttachments: true,
      directWithoutAudit: false,
      pendingDocumentsNotes: 'Epicrisis de hospitalización',
    })
    expect(validPartial.allowed).toBe(true)
    expect(validPartial.mode).toBe('audit_approved')

    // Bloquea Entrega Parcial si fue Negada
    const deniedPartial = validateDocumentalDelivery({
      auditModuleEnabled: true,
      auditStatus: 'denied',
      newStatus: 'partial_delivery',
      hasAttachments: false,
      directWithoutAudit: false,
      pendingDocumentsNotes: 'Epicrisis',
    })
    expect(deniedPartial.allowed).toBe(false)

    // Bloquea envío si fue Devuelta a Auditoría
    const returnedBlocked = validateDocumentalDelivery({
      auditModuleEnabled: true,
      auditStatus: 'returned_to_audit',
      newStatus: 'responded',
      hasAttachments: true,
      directWithoutAudit: false,
    })
    expect(returnedBlocked.allowed).toBe(false)
    expect(returnedBlocked.error).toContain('devuelto a Auditoría')
  })

  it('mantiene abierto el expediente y pendiente para el Auditor en Entrega Parcial y Devuelta hasta aprobar totalidad o cerrar', () => {
    // Entrega Parcial con Aprobación Parcial: SIGUE abierta y SIGUE pendiente para el Auditor
    expect(isRequestOpenForAudit({ status: 'partial_delivery', deliveredAt: null })).toBe(true)
    expect(isPendingForAuditor({ status: 'partial_delivery', auditStatus: 'approved_partial', deliveredAt: null })).toBe(true)

    // Devuelta a Auditoría: SIGUE pendiente para el Auditor
    expect(isPendingForAuditor({ status: 'processing', auditStatus: 'returned_to_audit', deliveredAt: null })).toBe(true)
    expect(isPendingForAuditor({ status: 'partial_delivery', auditStatus: 'returned_to_audit', deliveredAt: null })).toBe(true)

    // Cuando el Auditor ya aprobó Total (falta que Gestión Doc envíe el resto): abierta, pero ya no pendiente para Auditor
    expect(isRequestOpenForAudit({ status: 'partial_delivery', deliveredAt: null })).toBe(true)
    expect(isPendingForAuditor({ status: 'partial_delivery', auditStatus: 'approved_total', deliveredAt: null })).toBe(false)

    // Cuando Gestión Doc cierra como Respondida (ej. parcial definitiva o entrega completa): deja de estar pendiente
    expect(isRequestOpenForAudit({ status: 'responded', deliveredAt: '2026-12-09T12:00:00Z' })).toBe(false)
    expect(isPendingForAuditor({ status: 'responded', auditStatus: 'approved_partial', deliveredAt: '2026-12-09T12:00:00Z' })).toBe(false)
  })

  it('valida entregas por correo corporativo externo y presencial (exige constancia, mantiene auditoría y detecta canal en historial)', () => {
    // Exige constancia >= 6 caracteres para correo externo
    const missingConstancia = validateDocumentalDelivery({
      auditModuleEnabled: true,
      auditStatus: 'approved_total',
      newStatus: 'responded',
      hasAttachments: false,
      directWithoutAudit: false,
      deliveryChannel: 'external_email',
      externalDeliveryNotes: 'ok',
    })
    expect(missingConstancia.allowed).toBe(false)

    // Permite entrega por correo corporativo externo con constancia (incluso sin subir adjuntos)
    const validExternal = validateDocumentalDelivery({
      auditModuleEnabled: true,
      auditStatus: 'approved_total',
      newStatus: 'responded',
      hasAttachments: false,
      directWithoutAudit: false,
      deliveryChannel: 'external_email',
      externalDeliveryNotes: 'Enviado desde archivo@traumasyfracturas.com 18:10',
    })
    expect(validExternal.allowed).toBe(true)

    // Sigue exigiendo aprobación de auditoría aunque el canal sea correo externo
    const blockedNoAudit = validateDocumentalDelivery({
      auditModuleEnabled: true,
      auditStatus: 'in_audit',
      newStatus: 'responded',
      hasAttachments: false,
      directWithoutAudit: false,
      deliveryChannel: 'external_email',
      externalDeliveryNotes: 'Enviado desde archivo@traumasyfracturas.com',
    })
    expect(blockedNoAudit.allowed).toBe(false)

    // Permite entrega parcial por correo corporativo externo si especifica faltante y constancia
    const validExternalPartial = validateDocumentalDelivery({
      auditModuleEnabled: true,
      auditStatus: 'approved_partial',
      newStatus: 'partial_delivery',
      hasAttachments: false,
      directWithoutAudit: false,
      deliveryChannel: 'external_email',
      externalDeliveryNotes: 'HC enviada desde archivo@traumasyfracturas.com',
      pendingDocumentsNotes: 'Falta Epicrisis',
    })
    expect(validExternalPartial.allowed).toBe(true)

    // Detección de canal más reciente en historial
    expect(normalizeDeliveryChannel('external_email')).toBe('external_email')
    expect(normalizeDeliveryChannel('desconocido')).toBe('platform')
    expect(
      detectLatestDeliveryChannel([
        { action: 'Estado actualizado a Entrega Parcial · Canal: Correo Corporativo Externo (sin envío automático)', created_at: '2026-12-09T18:00:00Z' },
        { action: 'Solicitud radicada', created_at: '2026-12-09T10:00:00Z' },
      ])
    ).toBe('external_email')
  })

  it('distingue correctamente trámites de Historia Clínica vs Citas en clínicas mixtas Suite Completa (ODIECO)', () => {
    // Clínica pura de HC (Traumas y Fracturas): todo entra a auditoría
    expect(
      isClinicalHistoryAuditTarget({ appointmentsModuleEnabled: false, type: 'Petición General' })
    ).toBe(true)

    // Clínica mixta Suite Completa (ODIECO): Citas NO se bloquean, Historia Clínica SÍ entra a auditoría
    expect(
      isClinicalHistoryAuditTarget({ appointmentsModuleEnabled: true, type: 'Cita Médica', service: 'Endodoncia' })
    ).toBe(false)
    expect(
      isClinicalHistoryAuditTarget({ appointmentsModuleEnabled: true, type: 'Solicitud de Copia de Historia Clínica' })
    ).toBe(true)
    expect(
      isClinicalHistoryAuditTarget({ appointmentsModuleEnabled: true, type: 'Petición', service: 'Resumen de Atención / Epicrisis' })
    ).toBe(true)
    // Si alguien asigna manualmente una cita a auditoría, también entra
    expect(
      isClinicalHistoryAuditTarget({ appointmentsModuleEnabled: true, type: 'Cita Médica', auditStatus: 'in_audit' })
    ).toBe(true)
  })

  it('activa la vista limpia exclusiva de Auditor solo para rol Auditor puro (y nunca para Gestión Documental ni Admins)', () => {
    // Auditor puro -> true (oculta adjuntos del paciente y panel de Gestión de Estado)
    expect(isDedicatedAuditorView('Auditor', ['requests.view', 'audit.decide', 'reports.view'])).toBe(true)
    expect(isDedicatedAuditorView('Auditor Médico', ['requests.view', 'audit.decide'])).toBe(true)

    // Gestión Documental, Admin Institución y Super Admin -> false (conservan vista completa)
    expect(isDedicatedAuditorView('Gestión Documental', ['requests.view', 'requests.edit', 'audit.assign', 'documental.deliver'])).toBe(false)
    expect(isDedicatedAuditorView('Admin Institución', ['requests.view', 'requests.edit', 'audit.assign', 'audit.decide', 'documental.deliver'])).toBe(false)
    expect(isDedicatedAuditorView('Super Admin', ['*'])).toBe(false)
  })
})
