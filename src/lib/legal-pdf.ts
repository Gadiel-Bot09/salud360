import { jsPDF } from 'jspdf'
import { nowCO } from '@/lib/utils'
import { extractRequestedDocuments, serializeRequestedDocuments } from '@/lib/requested-documents'

export interface LegalPdfContext {
  templateName: string
  rawContent: string
  institutionName: string
  primaryColor?: string
  radicado: string
  requestType: string
  variableMap: Record<string, string>
  signatures: Record<string, string>
}

export interface TriggerCondition {
  type?: 'none' | 'requestType' | 'field'
  fieldName?: string
  value?: string
}

const MESES_ES = [
  'enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio',
  'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre',
]

/** Normaliza texto para comparaciones insensibles a tildes, mayúsculas y espacios repetidos */
export function normalizeLookupKey(input: string): string {
  return (input || '')
    .toString()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .trim()
}

/**
 * Construye el diccionario completo de variables disponibles para interpolación
 * (campos del sistema, campos dinámicos, alias cortos de sub-campos condicionales y fechas CO).
 */
export function buildTemplateVariableMap(params: {
  patientData: Record<string, any>
  radicado?: string
  requestType?: string
  documentType?: string
  documentNumber?: string
  email?: string
  phone?: string
  fullName?: string
  institutionName?: string
}): Record<string, string> {
  const {
    patientData,
    radicado = '',
    requestType = '',
    documentType = '',
    documentNumber = '',
    email = '',
    phone = '',
    fullName = '',
    institutionName = 'Salud360',
  } = params

  const today = nowCO()
  const resolvedName = fullName || patientData?.fullName || patientData?.['Nombre Completo'] || ''
  const resolvedPhone = phone || patientData?.phone || patientData?.['Teléfono de Contacto'] || ''
  const resolvedDocType = documentType || patientData?.documentType || patientData?.['Tipo de Identificación'] || ''
  const resolvedDocNum = documentNumber || patientData?.documentNumber || patientData?.['Número de Identificación'] || ''
  const resolvedEmail = email || patientData?.email || patientData?.['Correo de Notificaciones'] || ''

  const vars: Record<string, string> = {
    radicado,
    institucion: institutionName,
    institution_name: institutionName,
    tipo_solicitud: requestType,
    requestType,
    fullName: resolvedName,
    nombre_paciente: resolvedName,
    'Nombre Completo': resolvedName,
    documentType: resolvedDocType,
    tipo_documento: resolvedDocType,
    'Tipo de Identificación': resolvedDocType,
    documentNumber: resolvedDocNum,
    numero_documento: resolvedDocNum,
    'Número de Identificación': resolvedDocNum,
    email: resolvedEmail,
    correo: resolvedEmail,
    'Correo de Notificaciones': resolvedEmail,
    phone: resolvedPhone,
    telefono: resolvedPhone,
    'Teléfono de Contacto': resolvedPhone,
    fecha_actual: today.toLocaleDateString('es-CO'),
    dia_actual: String(today.getDate()),
    mes_actual: MESES_ES[today.getMonth()],
    anio_actual: String(today.getFullYear()),
    hora_actual: today.toLocaleTimeString('es-CO', { hour: '2-digit', minute: '2-digit' }),
  }

  for (const [key, rawVal] of Object.entries(patientData || {})) {
    if (key.startsWith('_')) continue
    if (rawVal === null || rawVal === undefined) continue
    const valStr = typeof rawVal === 'string' ? rawVal : String(rawVal)
    // No sobreescribir variables limpias con placeholders de firma
    if (valStr.startsWith('data:image/')) continue

    vars[key] = valStr

    // Alias automático para sub-campos condicionales:
    // Ej: "Tipo de Solicitante - Nombre Completo del Tercero" -> también accesible como "Nombre Completo del Tercero"
    if (key.includes(' - ')) {
      const shortKey = key.split(' - ').slice(1).join(' - ').trim()
      if (shortKey && !(shortKey in vars)) {
        vars[shortKey] = valStr
      }
    }
  }

  // Alias normalizado para plantillas legales que quieran listar los documentos solicitados
  const requestedDocs = extractRequestedDocuments(patientData)
  if (requestedDocs.length > 0) {
    const serialized = serializeRequestedDocuments(requestedDocs)
    if (!vars['documentos_solicitados']) vars['documentos_solicitados'] = serialized
    if (!vars['Documentos Clínicos Solicitados']) vars['Documentos Clínicos Solicitados'] = serialized
  }

  return vars
}

/**
 * Evalúa si una plantilla legal debe generarse según su trigger_condition.
 */
export function matchesTemplateTrigger(
  trigger: TriggerCondition | null | undefined,
  requestType: string,
  variableMap: Record<string, string>
): boolean {
  if (!trigger || !trigger.type || trigger.type === 'none') return true

  if (trigger.type === 'requestType') {
    const expectedList = (trigger.value || '')
      .split(',')
      .map(normalizeLookupKey)
      .filter(Boolean)
    if (expectedList.length === 0) return true
    return expectedList.includes(normalizeLookupKey(requestType))
  }

  if (trigger.type === 'field') {
    const targetField = normalizeLookupKey(trigger.fieldName || '')
    const expectedList = (trigger.value || '')
      .split(',')
      .map(normalizeLookupKey)
      .filter(Boolean)
    if (!targetField || expectedList.length === 0) return true

    // Buscar el campo normalizado en variableMap
    let actualVal = ''
    for (const [k, v] of Object.entries(variableMap)) {
      if (normalizeLookupKey(k) === targetField) {
        actualVal = v
        break
      }
    }
    return expectedList.includes(normalizeLookupKey(actualVal))
  }

  return true
}

/**
 * Interpola variables `{{ variable }}` y `{%firma}` sobre un texto o HTML.
 */
export function interpolateTemplateText(
  rawTemplate: string,
  variableMap: Record<string, string>
): string {
  // Índice normalizado para tolerar tildes/mayúsculas/espacios
  const normalizedIndex = new Map<string, string>()
  for (const [k, v] of Object.entries(variableMap)) {
    normalizedIndex.set(normalizeLookupKey(k), v)
  }

  return (rawTemplate || '')
    // Eliminar marcadores de firma de texto (la firma real se dibuja en el bloque gráfico de firma)
    .replace(/\{%[^}]+\}/g, '')
    .replace(/\{\{\s*([^}]+?)\s*\}\}/g, (_match, rawKey: string) => {
      const trimmed = rawKey.trim()
      if (trimmed in variableMap) return variableMap[trimmed]
      const norm = normalizeLookupKey(trimmed)
      if (norm.includes('firma')) return ''
      return normalizedIndex.get(norm) ?? ''
    })
}

function hexToRgb(hex?: string): [number, number, number] {
  const fallback: [number, number, number] = [15, 118, 110] // teal-700
  if (!hex || typeof hex !== 'string') return fallback
  const clean = hex.replace('#', '').trim()
  const full = clean.length === 3 ? clean.split('').map(c => c + c).join('') : clean
  if (full.length !== 6) return fallback
  const n = parseInt(full, 16)
  if (Number.isNaN(n)) return fallback
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255]
}

function decodeHtmlEntities(text: string): string {
  const named: Record<string, string> = {
    '&nbsp;': ' ',
    '&amp;': '&',
    '&lt;': '<',
    '&gt;': '>',
    '&quot;': '"',
    '&#39;': "'",
    '&apos;': "'",
    '&aacute;': 'á', '&eacute;': 'é', '&iacute;': 'í', '&oacute;': 'ó', '&uacute;': 'ú',
    '&Aacute;': 'Á', '&Eacute;': 'É', '&Iacute;': 'Í', '&Oacute;': 'Ó', '&Uacute;': 'Ú',
    '&ntilde;': 'ñ', '&Ntilde;': 'Ñ', '&uuml;': 'ü', '&Uuml;': 'Ü',
    '&deg;': '°', '&ordm;': 'º', '&ldquo;': '"', '&rdquo;': '"', '&mdash;': '—', '&ndash;': '–',
  }
  return text
    .replace(/&[a-zA-Z0-9#]+;/g, entity => {
      if (entity in named) return named[entity]
      const numMatch = entity.match(/^&#(\d+);$/)
      if (numMatch) return String.fromCharCode(Number(numMatch[1]))
      return entity
    })
}

interface ParsedBlock {
  kind: 'h1' | 'h2' | 'bullet' | 'paragraph'
  text: string
}

function parseContentToBlocks(input: string): ParsedBlock[] {
  const cleaned = input
    .replace(/<script[\s\S]*?<\/script>/gi, '')
    .replace(/<style[\s\S]*?<\/style>/gi, '')
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/h1>/gi, '\n[[END_H1]]\n')
    .replace(/<h1[^>]*>/gi, '\n[[H1]]')
    .replace(/<\/h[23]>/gi, '\n[[END_H2]]\n')
    .replace(/<h[23][^>]*>/gi, '\n[[H2]]')
    .replace(/<\/li>/gi, '\n')
    .replace(/<li[^>]*>/gi, '\n[[LI]]')
    .replace(/<\/(p|div|tr|section|article|blockquote)>/gi, '\n\n')
    .replace(/<[^>]+>/g, '')

  const decoded = decodeHtmlEntities(cleaned)
  const rawLines = decoded.split(/\r?\n/)
  const blocks: ParsedBlock[] = []

  for (const rawLine of rawLines) {
    const trimmed = rawLine.trim()
    if (!trimmed || trimmed === '[[END_H1]]' || trimmed === '[[END_H2]]') continue

    if (trimmed.startsWith('[[H1]]')) {
      const txt = trimmed.replace('[[H1]]', '').replace('[[END_H1]]', '').trim()
      if (txt) blocks.push({ kind: 'h1', text: txt })
    } else if (trimmed.startsWith('[[H2]]')) {
      const txt = trimmed.replace('[[H2]]', '').replace('[[END_H2]]', '').trim()
      if (txt) blocks.push({ kind: 'h2', text: txt })
    } else if (trimmed.startsWith('[[LI]]')) {
      const txt = trimmed.replace('[[LI]]', '').trim()
      if (txt) blocks.push({ kind: 'bullet', text: txt })
    } else {
      const txt = trimmed.replace(/\[\[END_H[12]\]\]/g, '').trim()
      if (txt) blocks.push({ kind: 'paragraph', text: txt })
    }
  }

  return blocks
}

/**
 * Renderiza un documento legal oficial en PDF inalterable (Carta / Letter)
 * con membrete institucional, variables interpoladas y firma digital incrustada en PNG.
 */
export function renderLegalDocumentPdf(ctx: LegalPdfContext): Buffer {
  const doc = new jsPDF({ unit: 'mm', format: 'letter', orientation: 'portrait' })
  const pageWidth = doc.internal.pageSize.getWidth()
  const pageHeight = doc.internal.pageSize.getHeight()
  const marginX = 20
  const maxWidth = pageWidth - marginX * 2
  const bottomLimit = pageHeight - 24

  const [r, g, b] = hexToRgb(ctx.primaryColor)

  // ── Encabezado Institucional ────────────────────────────────────────────────
  doc.setFillColor(r, g, b)
  doc.rect(0, 0, pageWidth, 6, 'F')

  doc.setFillColor(248, 250, 252)
  doc.rect(0, 6, pageWidth, 26, 'F')
  doc.setDrawColor(226, 232, 240)
  doc.line(0, 32, pageWidth, 32)

  doc.setFont('helvetica', 'bold')
  doc.setFontSize(13)
  doc.setTextColor(15, 23, 42)
  doc.text(ctx.institutionName.toUpperCase(), marginX, 15.5)

  doc.setFont('helvetica', 'normal')
  doc.setFontSize(9.5)
  doc.setTextColor(71, 85, 105)
  doc.text(ctx.templateName, marginX, 22)

  doc.setFontSize(8)
  doc.setTextColor(100, 116, 139)
  doc.text(`Trámite: ${ctx.requestType || 'Solicitud Oficial'}`, marginX, 27.5)

  // Caja Radicado a la derecha
  const badgeW = 54
  const badgeX = pageWidth - marginX - badgeW
  doc.setFillColor(255, 255, 255)
  doc.setDrawColor(r, g, b)
  doc.roundedRect(badgeX, 10, badgeW, 18, 2, 2, 'FD')

  doc.setFont('helvetica', 'bold')
  doc.setFontSize(7)
  doc.setTextColor(r, g, b)
  doc.text('RADICADO OFICIAL', badgeX + badgeW / 2, 15, { align: 'center' })

  doc.setFontSize(9.5)
  doc.setTextColor(15, 23, 42)
  doc.text(ctx.radicado || 'PENDIENTE', badgeX + badgeW / 2, 20.5, { align: 'center' })

  doc.setFont('helvetica', 'normal')
  doc.setFontSize(7)
  doc.setTextColor(100, 116, 139)
  doc.text(
    `${ctx.variableMap.fecha_actual || ''} · ${ctx.variableMap.hora_actual || ''}`,
    badgeX + badgeW / 2,
    25.2,
    { align: 'center' }
  )

  let y = 42

  const ensureSpace = (neededMm: number) => {
    if (y + neededMm > bottomLimit) {
      doc.addPage()
      y = 22
    }
  }

  // ── Cuerpo del Documento Legal ──────────────────────────────────────────────
  const interpolated = interpolateTemplateText(ctx.rawContent, ctx.variableMap)
  const blocks = parseContentToBlocks(interpolated)

  for (const block of blocks) {
    if (block.kind === 'h1') {
      ensureSpace(12)
      doc.setFont('helvetica', 'bold')
      doc.setFontSize(12.5)
      doc.setTextColor(r, g, b)
      const lines = doc.splitTextToSize(block.text, maxWidth)
      doc.text(lines, marginX, y)
      y += lines.length * 6 + 3
    } else if (block.kind === 'h2') {
      ensureSpace(10)
      doc.setFont('helvetica', 'bold')
      doc.setFontSize(10.5)
      doc.setTextColor(30, 41, 59)
      const lines = doc.splitTextToSize(block.text, maxWidth)
      doc.text(lines, marginX, y)
      y += lines.length * 5.2 + 2
    } else if (block.kind === 'bullet') {
      doc.setFont('helvetica', 'normal')
      doc.setFontSize(9.5)
      doc.setTextColor(51, 65, 85)
      const lines = doc.splitTextToSize(`•  ${block.text}`, maxWidth - 4)
      ensureSpace(lines.length * 4.8 + 2)
      doc.text(lines, marginX + 3, y)
      y += lines.length * 4.8 + 1.5
    } else {
      doc.setFont('helvetica', 'normal')
      doc.setFontSize(9.8)
      doc.setTextColor(30, 41, 59)
      const lines = doc.splitTextToSize(block.text, maxWidth)
      ensureSpace(lines.length * 5 + 3)
      doc.text(lines, marginX, y)
      y += lines.length * 5 + 2.5
    }
  }

  // ── Bloque Oficial de Firma Digital ─────────────────────────────────────────
  const firstSignatureEntry = Object.entries(ctx.signatures || {}).find(
    ([, dataUrl]) => typeof dataUrl === 'string' && dataUrl.startsWith('data:image/')
  )

  ensureSpace(48)
  y += 6

  doc.setFillColor(248, 250, 252)
  doc.setDrawColor(203, 213, 225)
  doc.roundedRect(marginX, y, maxWidth, 40, 2.5, 2.5, 'FD')

  const boxTop = y
  doc.setFont('helvetica', 'bold')
  doc.setFontSize(8)
  doc.setTextColor(r, g, b)
  doc.text('CONSTANCIA DE FIRMA ELECTRÓNICA DEL SOLICITANTE', marginX + 5, boxTop + 6)

  if (firstSignatureEntry) {
    const [, dataUrl] = firstSignatureEntry
    try {
      const fmt = dataUrl.includes('image/jpeg') || dataUrl.includes('image/jpg') ? 'JPEG' : 'PNG'
      doc.addImage(dataUrl, fmt, marginX + 6, boxTop + 8.5, 58, 19)
    } catch {
      // Si la imagen viene corrupta, se deja constancia textual sin abortar el PDF
      doc.setFont('helvetica', 'italic')
      doc.setFontSize(8.5)
      doc.setTextColor(100, 116, 139)
      doc.text('[Firma electrónica registrada en plataforma Salud360]', marginX + 6, boxTop + 20)
    }
  } else {
    doc.setFont('helvetica', 'italic')
    doc.setFontSize(8.5)
    doc.setTextColor(100, 116, 139)
    doc.text('[Solicitud radicada electrónicamente — verificación por radicado]', marginX + 6, boxTop + 20)
  }

  doc.setDrawColor(148, 163, 184)
  doc.line(marginX + 6, boxTop + 29, marginX + 76, boxTop + 29)

  // Datos del firmante (si es tercero/familiar/representante, mostrar su nombre si existe; si no, titular)
  const signerName =
    ctx.variableMap['Nombre Completo del Tercero Autorizado'] ||
    ctx.variableMap['Nombre Completo del Familiar Solicitante'] ||
    ctx.variableMap['Nombre Completo del Padre / Representante Legal'] ||
    ctx.variableMap.fullName ||
    'Solicitante'

  const signerDoc =
    ctx.variableMap['Documento de Identidad del Tercero'] ||
    ctx.variableMap['Documento de Identidad del Solicitante'] ||
    ctx.variableMap['Documento de Identidad del Representante'] ||
    [ctx.variableMap.documentType, ctx.variableMap.documentNumber].filter(Boolean).join(' ')

  doc.setFont('helvetica', 'bold')
  doc.setFontSize(8.5)
  doc.setTextColor(15, 23, 42)
  doc.text(signerName, marginX + 6, boxTop + 34)

  doc.setFont('helvetica', 'normal')
  doc.setFontSize(7.8)
  doc.setTextColor(71, 85, 105)
  doc.text(`Doc: ${signerDoc || 'No registrado'}`, marginX + 6, boxTop + 38)

  // Columna derecha: sello de trazabilidad
  const rightColX = marginX + 86
  doc.setFont('helvetica', 'bold')
  doc.setFontSize(7.8)
  doc.setTextColor(51, 65, 85)
  doc.text('Trazabilidad Digital:', rightColX, boxTop + 13)

  doc.setFont('helvetica', 'normal')
  doc.setFontSize(7.5)
  doc.setTextColor(100, 116, 139)
  doc.text(`Radicado: ${ctx.radicado}`, rightColX, boxTop + 18.5)
  doc.text(`Paciente: ${ctx.variableMap.fullName || '—'}`, rightColX, boxTop + 23.5)
  doc.text(`ID Paciente: ${ctx.variableMap.documentNumber || '—'}`, rightColX, boxTop + 28.5)
  doc.text(`Fecha/Hora CO: ${ctx.variableMap.fecha_actual} ${ctx.variableMap.hora_actual}`, rightColX, boxTop + 33.5)

  // ── Pie de página numerado en todas las páginas ─────────────────────────────
  const totalPages = doc.getNumberOfPages()
  for (let p = 1; p <= totalPages; p++) {
    doc.setPage(p)
    doc.setDrawColor(226, 232, 240)
    doc.line(marginX, pageHeight - 15, pageWidth - marginX, pageHeight - 15)
    doc.setFont('helvetica', 'normal')
    doc.setFontSize(7.5)
    doc.setTextColor(148, 163, 184)
    doc.text(
      `Documento generado electrónicamente por Salud360 · ${ctx.institutionName} · Radicado ${ctx.radicado}`,
      marginX,
      pageHeight - 10
    )
    doc.text(`Página ${p} de ${totalPages}`, pageWidth - marginX, pageHeight - 10, { align: 'right' })
  }

  return Buffer.from(doc.output('arraybuffer'))
}
