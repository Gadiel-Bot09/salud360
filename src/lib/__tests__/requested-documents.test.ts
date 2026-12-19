import { describe, it, expect } from 'vitest'
import {
  DEFAULT_CLINICAL_DOCUMENT_OPTIONS,
  REQUESTED_DOCUMENTS_JSON_KEY,
  applyDocumentCuration,
  buildRequestedDocumentItems,
  extractRequestedDocuments,
  getAuditConfirmedDocuments,
  getExcludedDocuments,
  serializeRequestedDocuments,
  isRequestedDocumentsLabelKey,
  slugifyDocumentId,
} from '../requested-documents'
import {
  AUDIT_ASSIGNMENT_JSON_KEY,
  DEFAULT_HOSPITAL_AUDIT_AREAS,
  extractAuditAreaAssignment,
  getUserAuditAreaIds,
  resolveInstitutionAuditAreas,
} from '../audit-areas'
import {
  CLINICAL_HISTORY_TEMPLATE,
  DEFAULT_TEMPLATE,
  addRequestedDocumentsToTemplate,
  mergeClinicalHistoryIntoTemplate,
  templateHasRequestedDocumentsChecklist,
} from '../form-template'
import { buildTemplateVariableMap } from '../legal-pdf'
import { computeClinicalAuditReport } from '../clinical-audit-metrics'

describe('Requested Clinical Documents & Audit Areas (Partes 1 y 2)', () => {
  it('construye ítems estructurados con IDs deterministas, estado inicial requested y soporte de opción Otro', () => {
    const items = buildRequestedDocumentItems([
      'Historia Clínica Completa',
      'Epicrisis',
      'FURIPS (Accidente de Tránsito / SOAT)',
      'Epicrisis', // duplicado ignorado
      'Otro: Hoja de Anestesia',
      '   ',
    ])

    expect(items).toHaveLength(4)
    expect(items[0]).toEqual({
      id: 'doc_historia_clinica_completa',
      label: 'Historia Clínica Completa',
      requestedByPatient: true,
      selectedForAudit: true,
      status: 'requested',
    })
    expect(items[2].id).toBe('doc_furips_accidente_de_transito_soat')
    expect(items[3]).toEqual({
      id: 'doc_hoja_de_anestesia',
      label: 'Hoja de Anestesia',
      isCustom: true,
      requestedByPatient: true,
      selectedForAudit: true,
      status: 'requested',
    })

    expect(serializeRequestedDocuments(items)).toBe(
      'Historia Clínica Completa, Epicrisis, FURIPS (Accidente de Tránsito / SOAT), Otro: Hoja de Anestesia'
    )
    expect(slugifyDocumentId('Notas de Evolución')).toBe('doc_notas_de_evolucion')
  })

  it('extrae documentos desde _requested_documents y también soporta fallback desde campo legible', () => {
    const structured = buildRequestedDocumentItems(['Epicrisis', 'FURIPS'])
    const fromStructured = extractRequestedDocuments({
      [REQUESTED_DOCUMENTS_JSON_KEY]: structured,
      'Documentos Clínicos Solicitados': 'Epicrisis, FURIPS',
    })
    expect(fromStructured).toHaveLength(2)
    expect(fromStructured[0].id).toBe('doc_epicrisis')
    expect(fromStructured[1].label).toBe('FURIPS')

    // Fallback cuando solo existe el texto legible
    const fromFallback = extractRequestedDocuments({
      'Documentos Clínicos Solicitados': 'Historia Clínica Completa, Notas de Evolución, Otro: Patología',
    })
    expect(fromFallback).toHaveLength(3)
    expect(fromFallback[2].isCustom).toBe(true)
    expect(fromFallback[2].label).toBe('Patología')

    expect(isRequestedDocumentsLabelKey('_requested_documents')).toBe(true)
    expect(isRequestedDocumentsLabelKey('Documentos Clínicos Solicitados')).toBe(true)
    expect(isRequestedDocumentsLabelKey('Tipo de Solicitante')).toBe(false)
  })

  it('permite a Gestión Documental descartar documentos que el paciente no tiene (ej. FURIPS) y agregar faltantes preservando trazabilidad legal', () => {
    const patientSelection = buildRequestedDocumentItems([
      'Historia Clínica Completa',
      'Epicrisis',
      'FURIPS (Accidente de Tránsito / SOAT)',
    ])

    const curated = applyDocumentCuration({
      existingItems: patientSelection,
      selectedLabels: ['Historia Clínica Completa', 'Epicrisis', 'Descripción Quirúrgica'],
      curatedById: 'user-gd-1',
      curatedByName: 'María Gestión',
      nowIso: '2026-12-19T10:00:00Z',
    })

    // Auditor ve ÚNICAMENTE los 3 documentos confirmados
    const visibleToAuditor = getAuditConfirmedDocuments(curated.items)
    expect(visibleToAuditor.map(d => d.label)).toEqual([
      'Historia Clínica Completa',
      'Epicrisis',
      'Descripción Quirúrgica',
    ])
    expect(visibleToAuditor[2].requestedByPatient).toBe(false)

    // FURIPS se conserva como descartado para trazabilidad legal pero oculto al auditor
    const excluded = getExcludedDocuments(curated.items)
    expect(excluded).toHaveLength(1)
    expect(excluded[0].label).toBe('FURIPS (Accidente de Tránsito / SOAT)')
    expect(excluded[0].requestedByPatient).toBe(true)
    expect(excluded[0].status).toBe('excluded')

    expect(curated.meta.selectedCount).toBe(3)
    expect(curated.meta.excludedCount).toBe(1)
    expect(curated.meta.addedCount).toBe(1)
  })

  it('resuelve catálogo de Áreas Clínicas, pertenencia de auditores y asignación de área en métricas SLA', () => {
    const areas = resolveInstitutionAuditAreas({
      audit_areas: [
        ...DEFAULT_HOSPITAL_AUDIT_AREAS.slice(0, 4),
        { id: 'area_uci_2', name: 'Hospitalización 2° Piso', active: true, memberIds: ['aud-1'] },
        { id: 'area_inactiva', name: 'Archivo Viejo', active: false, memberIds: ['aud-1'] },
      ],
    })

    expect(areas.filter(a => a.active)).toHaveLength(5)
    expect(getUserAuditAreaIds(areas, 'aud-1')).toEqual(['area_uci_2'])

    const assignment = extractAuditAreaAssignment({
      [AUDIT_ASSIGNMENT_JSON_KEY]: {
        areaId: 'area_uci',
        areaName: 'UCI',
        assignedAt: '2026-12-19T08:00:00Z',
        assignedById: 'gd-1',
        assignedByName: 'Gestión Doc',
      },
    })
    expect(assignment?.areaName).toBe('UCI')
    expect(assignment?.takenById).toBeNull()

    // Watchlist SLA muestra el área asignada cuando aún nadie la toma y Área + Auditor cuando ya la tomaron
    const report = computeClinicalAuditReport({
      requests: [
        {
          id: 'r1',
          radicado: 'TYF-26-0001',
          type: 'Solicitud de Copia de Historia Clínica',
          status: 'processing',
          created_at: '2026-12-15T10:00:00Z',
          audit_status: 'in_audit',
          assigned_auditor_id: null,
          patient_data_json: {
            fullName: 'Juan Pérez',
            [AUDIT_ASSIGNMENT_JSON_KEY]: { areaId: 'area_uci', areaName: 'UCI', assignedAt: '2026-12-15T12:00:00Z' },
          },
        },
        {
          id: 'r2',
          radicado: 'TYF-26-0002',
          type: 'Solicitud de Copia de Historia Clínica',
          status: 'processing',
          created_at: '2026-12-16T10:00:00Z',
          audit_status: 'in_audit',
          assigned_auditor_id: 'aud-1',
          patient_data_json: {
            fullName: 'Ana Gómez',
            [AUDIT_ASSIGNMENT_JSON_KEY]: { areaId: 'area_urgencias', areaName: 'Urgencias', assignedAt: '2026-12-16T12:00:00Z' },
          },
        },
      ],
      deliveryLinks: [],
      userNameMap: { 'aud-1': 'Dr. Carlos' },
      now: new Date('2026-12-19T12:00:00Z'),
    })

    const w1 = report.slaWatchlist.find(w => w.id === 'r1')
    const w2 = report.slaWatchlist.find(w => w.id === 'r2')
    expect(w1?.assignedAuditorName).toBe('Área: UCI (Sin tomar)')
    expect(w2?.assignedAuditorName).toBe('Dr. Carlos (Urgencias)')
  })

  it('incluye el selector configurable de documentos en CLINICAL_HISTORY_TEMPLATE y agrega sin destruir formularios existentes', () => {
    expect(templateHasRequestedDocumentsChecklist(CLINICAL_HISTORY_TEMPLATE)).toBe(true)
    const docsField = CLINICAL_HISTORY_TEMPLATE.fields.find(f => f.type === 'checkbox_group')
    expect(docsField?.options).toEqual(DEFAULT_CLINICAL_DOCUMENT_OPTIONS)
    expect(docsField?.allowOtherOption).toBe(true)

    const existingTyfTemplate = {
      ...JSON.parse(JSON.stringify(CLINICAL_HISTORY_TEMPLATE)),
      fields: CLINICAL_HISTORY_TEMPLATE.fields.filter(f => f.type !== 'checkbox_group'),
    }
    expect(templateHasRequestedDocumentsChecklist(existingTyfTemplate)).toBe(false)

    const upgraded = addRequestedDocumentsToTemplate(existingTyfTemplate, { targetMode: 'main_fields' })
    expect(upgraded.added).toBe(true)
    expect(templateHasRequestedDocumentsChecklist(upgraded.template)).toBe(true)
    const docsIdx = upgraded.template.fields.findIndex(f => f.type === 'checkbox_group')
    const applicantIdx = upgraded.template.fields.findIndex(f => f.id === 'hc-solicitante')
    expect(docsIdx).toBeGreaterThanOrEqual(0)
    expect(docsIdx).toBe(applicantIdx - 1)

    const second = addRequestedDocumentsToTemplate(upgraded.template, { targetMode: 'main_fields' })
    expect(second.added).toBe(false)
    expect(second.template.fields.filter(f => f.type === 'checkbox_group')).toHaveLength(1)
  })

  it('en instituciones mixtas (ODIECO) agrega el checklist solo dentro de Historia Clínica sin afectar Citas', () => {
    const odieco = {
      ...JSON.parse(JSON.stringify(DEFAULT_TEMPLATE)),
      requestTypes: [
        { id: 'rt-cita', label: 'Solicitud de Cita', conditionalFields: [] },
        { id: 'rt-proc', label: 'Procedimientos', conditionalFields: [] },
      ],
    }

    const merged = mergeClinicalHistoryIntoTemplate(odieco)
    expect(merged.added).toBe(true)
    expect(merged.template.requestTypes[0].conditionalFields).toHaveLength(0)
    const hcRt = merged.template.requestTypes.find(rt => rt.label === 'Solicitud de Historia Clínica')
    expect(hcRt?.conditionalFields.some(cf => cf.type === 'checkbox_group')).toBe(true)
    expect(merged.template.fields.some(f => f.type === 'checkbox_group')).toBe(false)
  })

  it('expone documentos_solicitados limpio para PDFs legales sin filtrar la clave técnica _requested_documents', () => {
    const items = buildRequestedDocumentItems(['Historia Clínica Completa', 'FURIPS'])
    const vars = buildTemplateVariableMap({
      patientData: {
        'Documentos Clínicos Solicitados': serializeRequestedDocuments(items),
        [REQUESTED_DOCUMENTS_JSON_KEY]: items,
      },
      radicado: 'TYF-26-0010',
      requestType: 'Solicitud de Copia de Historia Clínica',
    })

    expect(vars[REQUESTED_DOCUMENTS_JSON_KEY]).toBeUndefined()
    expect(vars['documentos_solicitados']).toBe('Historia Clínica Completa, FURIPS')
    expect(vars['Documentos Clínicos Solicitados']).toBe('Historia Clínica Completa, FURIPS')
  })
})
