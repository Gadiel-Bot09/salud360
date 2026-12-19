import { describe, it, expect } from 'vitest'
import {
  DEFAULT_CLINICAL_DOCUMENT_OPTIONS,
  REQUESTED_DOCUMENTS_JSON_KEY,
  buildRequestedDocumentItems,
  extractRequestedDocuments,
  serializeRequestedDocuments,
  isRequestedDocumentsLabelKey,
  slugifyDocumentId,
} from '../requested-documents'
import {
  CLINICAL_HISTORY_TEMPLATE,
  DEFAULT_TEMPLATE,
  addRequestedDocumentsToTemplate,
  mergeClinicalHistoryIntoTemplate,
  templateHasRequestedDocumentsChecklist,
} from '../form-template'
import { buildTemplateVariableMap } from '../legal-pdf'

describe('Requested Clinical Documents (Parte 1 — Configurable Checklist)', () => {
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
      status: 'requested',
    })
    expect(items[2].id).toBe('doc_furips_accidente_de_transito_soat')
    expect(items[3]).toEqual({
      id: 'doc_hoja_de_anestesia',
      label: 'Hoja de Anestesia',
      isCustom: true,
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

  it('incluye el selector configurable de documentos en CLINICAL_HISTORY_TEMPLATE y agrega sin destruir formularios existentes', () => {
    expect(templateHasRequestedDocumentsChecklist(CLINICAL_HISTORY_TEMPLATE)).toBe(true)
    const docsField = CLINICAL_HISTORY_TEMPLATE.fields.find(f => f.type === 'checkbox_group')
    expect(docsField?.options).toEqual(DEFAULT_CLINICAL_DOCUMENT_OPTIONS)
    expect(docsField?.allowOtherOption).toBe(true)

    // Simula el formulario ya existente de Traumas y Fracturas ANTES de esta actualización
    const existingTyfTemplate = {
      ...JSON.parse(JSON.stringify(CLINICAL_HISTORY_TEMPLATE)),
      fields: CLINICAL_HISTORY_TEMPLATE.fields.filter(f => f.type !== 'checkbox_group'),
    }
    expect(templateHasRequestedDocumentsChecklist(existingTyfTemplate)).toBe(false)

    const upgraded = addRequestedDocumentsToTemplate(existingTyfTemplate, { targetMode: 'main_fields' })
    expect(upgraded.added).toBe(true)
    expect(templateHasRequestedDocumentsChecklist(upgraded.template)).toBe(true)
    // Queda ubicado justo antes de Tipo de Solicitante
    const docsIdx = upgraded.template.fields.findIndex(f => f.type === 'checkbox_group')
    const applicantIdx = upgraded.template.fields.findIndex(f => f.id === 'hc-solicitante')
    expect(docsIdx).toBeGreaterThanOrEqual(0)
    expect(docsIdx).toBe(applicantIdx - 1)

    // Idempotente: una segunda llamada no duplica el campo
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
    // No contaminó los campos principales de citas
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
