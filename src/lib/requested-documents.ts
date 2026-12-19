/**
 * Salud360 — Dominio de Documentos Clínicos Solicitados (Parte 1)
 *
 * Estructura isomórfica (segura en Server Components, API Routes y Client Components).
 *
 * DISEÑO PREPARADO PARA PARTE 2 (Gestión Documental ↔ Auditoría por ítem):
 * Cada documento seleccionado por el paciente se persiste de forma estructurada dentro de
 * `requests.patient_data_json._requested_documents` con un `id` determinista y `status` inicial
 * `'requested'`. En Parte 2, Auditoría podrá marcar cada ítem individualmente como `approved` o
 * `denied`, y Gestión Documental podrá marcar entregas parciales documento por documento (`delivered`)
 * sin migrar ni romper solicitudes existentes.
 */

export type RequestedDocumentStatus = 'requested' | 'approved' | 'denied' | 'delivered'

export interface RequestedDocumentItem {
  /** Identificador estable derivado de la etiqueta (ej. "doc_epicrisis") */
  id: string
  /** Nombre legible del documento solicitado (ej. "FURIPS (Accidente de Tránsito / SOAT)") */
  label: string
  /** True cuando el paciente lo escribió manualmente mediante la opción "Otro" */
  isCustom?: boolean
  /** Estado del documento dentro del flujo (Parte 1: siempre 'requested'; Parte 2: approved/denied/delivered) */
  status: RequestedDocumentStatus
  /** Reservado para Parte 2: observación puntual de Auditoría o Gestión Documental */
  notes?: string | null
}

/** Clave reservada en `patient_data_json` (inicia con `_` para ocultarse en correos/tablas genéricas) */
export const REQUESTED_DOCUMENTS_JSON_KEY = '_requested_documents'

/** Etiqueta oficial por defecto del campo en el constructor de formularios */
export const REQUESTED_DOCUMENTS_FIELD_ID = 'hc-documentos'
export const REQUESTED_DOCUMENTS_FIELD_LABEL = 'Documentos Clínicos Solicitados'

/**
 * Catálogo inicial recomendado para clínicas de alta complejidad / trauma en Colombia.
 * 100% configurable (agregar, editar, reordenar o retirar) desde /admin/forms.
 */
export const DEFAULT_CLINICAL_DOCUMENT_OPTIONS: string[] = [
  'Historia Clínica Completa',
  'Epicrisis',
  'FURIPS (Accidente de Tránsito / SOAT)',
  'Notas de Evolución',
  'Resultados de Laboratorio Clínico',
  'Imágenes Diagnósticas / Informes de Radiología',
  'Descripción Quirúrgica',
  'Fórmula Médica / Órdenes',
  'Certificado de Atención / Incapacidad',
]

/**
 * Genera un identificador estable y seguro a partir de la etiqueta de un documento.
 */
export function slugifyDocumentId(label: string): string {
  const normalized = (label || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 48)
  return `doc_${normalized || 'item'}`
}

/**
 * Construye el arreglo estructurado de documentos solicitados evitando duplicados y vacíos.
 * Soporta ítems personalizados prefijados con "Otro:" para marcar `isCustom: true`.
 */
export function buildRequestedDocumentItems(rawLabels: string[]): RequestedDocumentItem[] {
  const seen = new Set<string>()
  const items: RequestedDocumentItem[] = []

  for (const raw of rawLabels || []) {
    const trimmed = String(raw || '').trim()
    if (!trimmed) continue

    const isCustom = /^otro\s*:/i.test(trimmed)
    const cleanLabel = isCustom ? trimmed.replace(/^otro\s*:\s*/i, '').trim() : trimmed
    if (!cleanLabel) continue

    const dedupeKey = cleanLabel
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .toLowerCase()
    if (seen.has(dedupeKey)) continue
    seen.add(dedupeKey)

    const baseId = slugifyDocumentId(cleanLabel)
    let finalId = baseId
    let suffix = 2
    while (items.some(it => it.id === finalId)) {
      finalId = `${baseId}_${suffix++}`
    }

    items.push({
      id: finalId,
      label: cleanLabel,
      ...(isCustom ? { isCustom: true } : {}),
      status: 'requested',
    })
  }

  return items
}

/**
 * Serializa la lista de documentos solicitados en texto limpio para correos Brevo y PDFs legales.
 */
export function serializeRequestedDocuments(items: RequestedDocumentItem[]): string {
  return (items || [])
    .map(it => (it.isCustom ? `Otro: ${it.label}` : it.label))
    .filter(Boolean)
    .join(', ')
}

function isValidStatus(status: unknown): status is RequestedDocumentStatus {
  return status === 'requested' || status === 'approved' || status === 'denied' || status === 'delivered'
}

/**
 * Extrae los documentos solicitados desde `requests.patient_data_json`.
 * 1. Prioriza la estructura canónica `_requested_documents` (Parte 1 & Parte 2).
 * 2. Fallback seguro: si existe el campo legible ("Documentos Clínicos Solicitados" o similar),
 *    lo parsea automáticamente para retrocompatibilidad.
 */
export function extractRequestedDocuments(
  patientData?: Record<string, any> | null
): RequestedDocumentItem[] {
  if (!patientData || typeof patientData !== 'object') return []

  const rawStructured = patientData[REQUESTED_DOCUMENTS_JSON_KEY]
  if (Array.isArray(rawStructured) && rawStructured.length > 0) {
    const parsed: RequestedDocumentItem[] = []
    for (const entry of rawStructured) {
      if (!entry || typeof entry !== 'object') continue
      const label = String((entry as any).label || '').trim()
      if (!label) continue
      parsed.push({
        id: String((entry as any).id || slugifyDocumentId(label)),
        label,
        ...(Boolean((entry as any).isCustom) ? { isCustom: true } : {}),
        status: isValidStatus((entry as any).status) ? (entry as any).status : 'requested',
        ...(typeof (entry as any).notes === 'string' && (entry as any).notes.trim()
          ? { notes: (entry as any).notes.trim() }
          : {}),
      })
    }
    if (parsed.length > 0) return parsed
  }

  // Fallback: buscar campo por etiqueta conocida en patient_data_json
  for (const [key, val] of Object.entries(patientData)) {
    if (key.startsWith('_')) continue
    const normKey = key
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .toLowerCase()
    if (
      normKey === 'documentos clinicos solicitados' ||
      normKey === 'documentos solicitados' ||
      normKey === 'documentos a solicitar'
    ) {
      if (Array.isArray(val)) {
        return buildRequestedDocumentItems(val.map(String))
      }
      if (typeof val === 'string' && val.trim()) {
        return buildRequestedDocumentItems(val.split(',').map(s => s.trim()))
      }
    }
  }

  return []
}

/**
 * Identifica si una clave dinámica corresponde al listado de documentos solicitados
 * (para evitar mostrarlo duplicado en el bloque genérico de campos dinámicos cuando
 * ya se renderiza en la tarjeta dedicada de Documentos Solicitados).
 */
export function isRequestedDocumentsLabelKey(key: string): boolean {
  if (!key) return false
  if (key === REQUESTED_DOCUMENTS_JSON_KEY) return true
  const norm = key
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .trim()
  return (
    norm === 'documentos clinicos solicitados' ||
    norm === 'documentos solicitados' ||
    norm === 'documentos a solicitar'
  )
}
