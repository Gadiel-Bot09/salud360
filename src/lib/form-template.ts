/**
 * form-template.ts — Shared types and utilities for form templates.
 * This file has NO 'use client' or 'use server' directive so it can be
 * safely imported from server actions, server components, AND client components.
 */

// ─── Types ────────────────────────────────────────────────────────────────────

export type FormFieldType = 'text' | 'email' | 'number' | 'date' | 'select' | 'file' | 'textarea' | 'signature'
export type SystemRole = 'documentType' | 'documentNumber' | 'fullName' | 'email' | 'phone'

export interface SubField {
  id: string
  label: string
  type: Exclude<FormFieldType, 'select'>
  required: boolean
  placeholder?: string
}

export interface ConditionalOption {
  value: string
  fields: SubField[]
}

export interface VisibilityCondition {
  fieldId: string
  equalsValue: string
}

export interface FormField {
  id: string
  label: string
  type: FormFieldType
  required: boolean
  placeholder?: string
  systemRole?: SystemRole
  options?: string[]
  hasConditionalOptions?: boolean
  conditionalOptions?: ConditionalOption[]
  allowMultipleFiles?: boolean // Controla si permite <input multiple>
  visibilityCondition?: VisibilityCondition
}

export interface RequestType {
  id: string
  label: string
  conditionalFields: FormField[]
  onlySystemFields?: boolean
}

export interface FormTemplate {
  version: 2
  fields: FormField[]
  requestTypes: RequestType[]
}

// ─── Default Template ─────────────────────────────────────────────────────────

export const DEFAULT_TEMPLATE: FormTemplate = {
  version: 2,
  fields: [
    { id: 'sys-docType', label: 'Tipo de Identificación', type: 'select', required: true, systemRole: 'documentType', options: ['Cédula de Ciudadanía (CC)', 'Tarjeta de Identidad (TI)', 'Cédula de Extranjería (CE)', 'Registro Civil (RC)', 'Pasaporte (PA)', 'Permiso Especial de Permanencia (PEP)'] },
    { id: 'sys-docNum', label: 'Número de Identificación', type: 'text', required: true, systemRole: 'documentNumber', placeholder: 'Ej: 1102345678' },
    { id: 'sys-name', label: 'Nombre Completo', type: 'text', required: true, systemRole: 'fullName', placeholder: 'Ej: Juan Carlos Pérez García' },
    { id: 'sys-email', label: 'Correo de Notificaciones', type: 'email', required: true, systemRole: 'email', placeholder: 'Para recibir su radicado por correo...' },
    { id: 'sys-phone', label: 'Teléfono de Contacto', type: 'text', required: false, systemRole: 'phone', placeholder: 'Ej: 300 123 4567' },
  ],
  requestTypes: [
    { id: 'rt-cita', label: 'Agendamiento de Cita Médica', conditionalFields: [] },
    { id: 'rt-autorizacion', label: 'Autorización de Procedimientos', conditionalFields: [] },
    { id: 'rt-formula', label: 'Renovación de Fórmula', conditionalFields: [] },
    { id: 'rt-pqr', label: 'PQR (Quejas / Reclamos)', conditionalFields: [] },
  ],
}

/**
 * Plantilla base condicional para Clínicas de Historia Clínica (Normativa Colombia:
 * Resolución 1995/1999, Ley 1581/2012, Sentencia T-158A/08).
 * Sus etiquetas coinciden 1-a-1 con `CLINICAL_HISTORY_LEGAL_PRESETS`.
 */
export const CLINICAL_HISTORY_TEMPLATE: FormTemplate = {
  version: 2,
  fields: [
    { id: 'sys-docType', label: 'Tipo de Identificación', type: 'select', required: true, systemRole: 'documentType', options: ['Cédula de Ciudadanía (CC)', 'Tarjeta de Identidad (TI)', 'Cédula de Extranjería (CE)', 'Registro Civil (RC)', 'Pasaporte (PA)', 'Permiso Especial de Permanencia (PEP)'] },
    { id: 'sys-docNum', label: 'Número de Identificación', type: 'text', required: true, systemRole: 'documentNumber', placeholder: 'Documento del paciente titular de la historia' },
    { id: 'sys-name', label: 'Nombre Completo', type: 'text', required: true, systemRole: 'fullName', placeholder: 'Nombre completo del paciente titular' },
    { id: 'sys-email', label: 'Correo de Notificaciones', type: 'email', required: true, systemRole: 'email', placeholder: 'Correo donde recibirá su historia clínica' },
    { id: 'sys-phone', label: 'Teléfono de Contacto', type: 'text', required: true, systemRole: 'phone', placeholder: 'Ej: 3001234567' },
    {
      id: 'hc-solicitante',
      label: 'Tipo de Solicitante',
      type: 'select',
      required: true,
      hasConditionalOptions: true,
      conditionalOptions: [
        {
          value: 'Titular (Paciente)',
          fields: [
            { id: 'hc-tit-periodo', label: 'Período o Fechas de Atención', type: 'text', required: true, placeholder: 'Ej: Enero 2025 a Marzo 2026 o atención específica' },
            { id: 'hc-tit-servicio', label: 'Servicio o Área de Atención', type: 'text', required: false, placeholder: 'Ej: Urgencias, Hospitalización, Consulta Externa' },
            { id: 'hc-tit-cedula', label: 'Copia de Documento de Identidad del Titular', type: 'file', required: true },
          ],
        },
        {
          value: 'Tercero Autorizado',
          fields: [
            { id: 'hc-ter-nombre', label: 'Nombre Completo del Tercero Autorizado', type: 'text', required: true, placeholder: 'Nombres y apellidos de quien solicita' },
            { id: 'hc-ter-doc', label: 'Documento de Identidad del Tercero', type: 'text', required: true, placeholder: 'Ej: CC 1098765432' },
            { id: 'hc-ter-vinculo', label: 'Parentesco o Vínculo', type: 'text', required: true, placeholder: 'Ej: Esposo(a), Hijo(a), Apoderado' },
            { id: 'hc-ter-periodo', label: 'Período o Fechas de Atención', type: 'text', required: true, placeholder: 'Ej: Hospitalización febrero 2026' },
            { id: 'hc-ter-carta', label: 'Carta de Autorización Firmada por el Titular', type: 'file', required: true },
            { id: 'hc-ter-cedulas', label: 'Copia de Cédula del Titular y del Tercero', type: 'file', required: true },
          ],
        },
        {
          value: 'Familiar de Paciente Fallecido',
          fields: [
            { id: 'hc-fal-nombre', label: 'Nombre Completo del Familiar Solicitante', type: 'text', required: true, placeholder: 'Nombres y apellidos del solicitante' },
            { id: 'hc-fal-doc', label: 'Documento de Identidad del Solicitante', type: 'text', required: true, placeholder: 'Ej: CC 1098765432' },
            { id: 'hc-fal-parentesco', label: 'Parentesco con el Paciente Fallecido', type: 'text', required: true, placeholder: 'Ej: Cónyuge, Hijo(a), Padre/Madre' },
            { id: 'hc-fal-fecha', label: 'Fecha de Fallecimiento', type: 'date', required: true },
            { id: 'hc-fal-motivo', label: 'Motivo de la Solicitud', type: 'textarea', required: true, placeholder: 'Indique brevemente el motivo legal o trámite para el cual solicita la historia clínica' },
            { id: 'hc-fal-defuncion', label: 'Certificado de Defunción', type: 'file', required: true },
            { id: 'hc-fal-parentesco-doc', label: 'Documento que Acredita Parentesco (Registro Civil / Partida)', type: 'file', required: true },
            { id: 'hc-fal-cedula', label: 'Copia de Documento del Solicitante', type: 'file', required: true },
          ],
        },
        {
          value: 'Padre / Representante Legal (Menor de Edad)',
          fields: [
            { id: 'hc-men-nombre', label: 'Nombre Completo del Padre / Representante Legal', type: 'text', required: true, placeholder: 'Nombres y apellidos del representante' },
            { id: 'hc-men-doc', label: 'Documento de Identidad del Representante', type: 'text', required: true, placeholder: 'Ej: CC 1098765432' },
            { id: 'hc-men-calidad', label: 'Calidad en la que Actúa', type: 'text', required: true, placeholder: 'Ej: Madre, Padre, Tutor legal' },
            { id: 'hc-men-periodo', label: 'Período o Fechas de Atención', type: 'text', required: true, placeholder: 'Ej: Pediatría / Urgencias 2026' },
            { id: 'hc-men-rc', label: 'Registro Civil de Nacimiento o Documento de Custodia', type: 'file', required: true },
            { id: 'hc-men-cedula', label: 'Copia de Documento del Representante Legal', type: 'file', required: true },
          ],
        },
      ],
    },
    { id: 'hc-firma', label: 'Firma Digital del Solicitante', type: 'signature', required: true },
  ],
  requestTypes: [
    { id: 'rt-hc-copia', label: 'Solicitud de Copia de Historia Clínica', conditionalFields: [] },
    { id: 'rt-hc-resumen', label: 'Resumen de Atención / Epicrisis', conditionalFields: [] },
    { id: 'rt-hc-examenes', label: 'Resultados de Exámenes e Imágenes Diagnósticas', conditionalFields: [] },
  ],
}

// ─── Parse old/new format ─────────────────────────────────────────────────────

/**
 * Converts raw JSON from form_templates.fields_json into a validated FormTemplate v2.
 * Handles:
 *  - null / undefined → default template
 *  - v2 object        → returned as-is
 *  - v1 array         → migrated (system fields prepended, old dynamic fields appended)
 */
export function parseTemplate(rawJson: unknown): FormTemplate {
  if (!rawJson) {
    return JSON.parse(JSON.stringify(DEFAULT_TEMPLATE)) // deep clone
  }
  if (typeof rawJson === 'object' && !Array.isArray(rawJson) && (rawJson as any).version === 2) {
    return rawJson as FormTemplate
  }
  // Old format: plain array of dynamic fields
  const oldFields: FormField[] = Array.isArray(rawJson) ? (rawJson as FormField[]) : []
  return {
    version: 2,
    fields: [...DEFAULT_TEMPLATE.fields, ...oldFields],
    requestTypes: JSON.parse(JSON.stringify(DEFAULT_TEMPLATE.requestTypes)),
  }
}

const OFFICIAL_HC_PROFILES = [
  'Titular (Paciente)',
  'Tercero Autorizado',
  'Familiar de Paciente Fallecido',
  'Padre / Representante Legal (Menor de Edad)',
]

function isOfficialClinicalHistoryRequestType(rt: RequestType): boolean {
  if (!rt.onlySystemFields) return false
  if ((rt.label || '').trim() !== 'Solicitud de Historia Clínica') return false
  if (!Array.isArray(rt.conditionalFields)) return false

  const hasSignature = rt.conditionalFields.some(cf => cf.type === 'signature')
  if (!hasSignature) return false

  const applicantField = rt.conditionalFields.find(
    cf => cf.type === 'select' && cf.hasConditionalOptions && Array.isArray(cf.conditionalOptions)
  )
  if (!applicantField?.conditionalOptions) return false

  return OFFICIAL_HC_PROFILES.every(profile => {
    const match = applicantField.conditionalOptions!.find(opt => opt.value === profile)
    return Boolean(match && Array.isArray(match.fields) && match.fields.length >= 2)
  })
}

/**
 * Integra o actualiza de forma NO destructiva el trámite "Solicitud de Historia Clínica"
 * dentro de un formulario ya activo en producción (ej. ODIECO con citas vigentes),
 * preservando el 100% de sus campos y trámites actuales (Citas, Procedimientos, etc.).
 * - Si ya existía una opción antigua/de prueba (ej. "Solicitud de Historia Clínicas" con
 *   opciones vacías como "Paciente") sin la estructura condicional oficial completa, la
 *   REEMPLAZA en su misma posición sin duplicar ni tocar los trámites de Citas.
 * - Usa `onlySystemFields: true` para ocultar los campos propios de citas (EPS, Tipo de Solicitud, etc.)
 *   cuando el paciente elige Historia Clínica, mostrando únicamente los 5 datos básicos del paciente
 *   + Tipo de Solicitante (Titular/Tercero/Fallecido/Menor), sus anexos dinámicos y Firma Digital.
 */
export function mergeClinicalHistoryIntoTemplate(current: FormTemplate): {
  template: FormTemplate
  added: boolean
  updated: boolean
} {
  const cloned: FormTemplate = JSON.parse(JSON.stringify(current))
  const existingTypes = Array.isArray(cloned.requestTypes) ? cloned.requestTypes : []

  const hcFields = CLINICAL_HISTORY_TEMPLATE.fields.filter(f => !f.systemRole)
  const officialHcRequestType: RequestType = {
    id: 'rt-hc-copia',
    label: 'Solicitud de Historia Clínica',
    onlySystemFields: true,
    conditionalFields: JSON.parse(JSON.stringify(hcFields)),
  }

  const matchesHc = (rt: RequestType) =>
    (rt.label || '')
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .toLowerCase()
      .includes('historia clinica')

  const existingHcIndex = existingTypes.findIndex(matchesHc)

  if (existingHcIndex >= 0) {
    const existing = existingTypes[existingHcIndex]
    const duplicateHcCount = existingTypes.filter(matchesHc).length

    if (duplicateHcCount === 1 && isOfficialClinicalHistoryRequestType(existing)) {
      return { template: cloned, added: false, updated: false }
    }

    // Reemplaza la opción antigua/de prueba en su misma posición y elimina posibles duplicados HC
    // sin alterar en absoluto Solicitud de Cita, Procedimientos ni ningún campo base de citas.
    const nextTypes: RequestType[] = []
    existingTypes.forEach((rt, idx) => {
      if (idx === existingHcIndex) {
        nextTypes.push({
          ...officialHcRequestType,
          id: existing.id || officialHcRequestType.id,
        })
      } else if (!matchesHc(rt)) {
        nextTypes.push(rt)
      }
    })

    return {
      template: {
        ...cloned,
        version: 2,
        requestTypes: nextTypes,
      },
      added: false,
      updated: true,
    }
  }

  return {
    template: {
      ...cloned,
      version: 2,
      requestTypes: [...existingTypes, officialHcRequestType],
    },
    added: true,
    updated: false,
  }
}
