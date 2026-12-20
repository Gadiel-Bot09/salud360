import { jsPDF } from 'jspdf'
import { createHash } from 'crypto'
import { toZonedTime } from 'date-fns-tz'
import { nowCO, TZ_CO } from '@/lib/utils'
import { extractRequestedDocuments, serializeRequestedDocuments } from '@/lib/requested-documents'

export interface LegalPdfImageAsset {
  dataUrl: string
  format: 'PNG' | 'JPEG'
  width?: number
  height?: number
}

export interface LegalPdfContext {
  templateName: string
  rawContent: string
  institutionName: string
  primaryColor?: string
  secondaryColor?: string
  institutionLogo?: LegalPdfImageAsset | null
  institutionTagline?: string | null
  institutionAddress?: string | null
  institutionPhone?: string | null
  institutionEmail?: string | null
  institutionCodigoPrestador?: string | null
  canal?: 'online' | 'presencial'
  radicado: string
  requestType: string
  variableMap: Record<string, string>
  signatures: Record<string, string>
  qrCodeDataUrl?: string | null
  requestedDocumentLabels?: string[]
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
 * Extrae dimensiones (px) y formato real (PNG/JPEG) desde un Buffer de imagen
 * sin depender de librerías nativas, para incrustar logos y firmas sin deformación.
 */
export function inspectImageBuffer(buffer: Buffer): {
  format: 'PNG' | 'JPEG' | null
  width?: number
  height?: number
} {
  if (!buffer || buffer.length < 24) return { format: null }

  // PNG: 89 50 4E 47 0D 0A 1A 0A -> IHDR width@16, height@20
  if (
    buffer[0] === 0x89 &&
    buffer[1] === 0x50 &&
    buffer[2] === 0x4e &&
    buffer[3] === 0x47
  ) {
    const width = buffer.readUInt32BE(16)
    const height = buffer.readUInt32BE(20)
    return {
      format: 'PNG',
      width: width > 0 ? width : undefined,
      height: height > 0 ? height : undefined,
    }
  }

  // JPEG: FF D8
  if (buffer[0] === 0xff && buffer[1] === 0xd8) {
    let offset = 2
    while (offset + 9 < buffer.length) {
      if (buffer[offset] !== 0xff) {
        offset++
        continue
      }
      while (offset < buffer.length && buffer[offset] === 0xff) offset++
      if (offset >= buffer.length) break
      const marker = buffer[offset]
      offset++
      if (marker === 0xd8 || marker === 0xd9 || marker === 0x01) continue
      if (offset + 2 > buffer.length) break
      const segLen = buffer.readUInt16BE(offset)
      if (segLen < 2) break
      // SOF0..SOF3, SOF5..SOF7, SOF9..SOF11, SOF13..SOF15
      const isSof =
        (marker >= 0xc0 && marker <= 0xc3) ||
        (marker >= 0xc5 && marker <= 0xc7) ||
        (marker >= 0xc9 && marker <= 0xcb) ||
        (marker >= 0xcd && marker <= 0xcf)
      if (isSof && offset + 7 < buffer.length) {
        const height = buffer.readUInt16BE(offset + 3)
        const width = buffer.readUInt16BE(offset + 5)
        return {
          format: 'JPEG',
          width: width > 0 ? width : undefined,
          height: height > 0 ? height : undefined,
        }
      }
      offset += segLen
    }
    return { format: 'JPEG' }
  }

  return { format: null }
}

/**
 * Extrae formato y dimensiones desde un data-URL Base64 (ej. firma PNG).
 */
export function inspectImageDataUrl(dataUrl: string): {
  format: 'PNG' | 'JPEG'
  width?: number
  height?: number
} {
  const fallbackFormat: 'PNG' | 'JPEG' =
    dataUrl.includes('image/jpeg') || dataUrl.includes('image/jpg') ? 'JPEG' : 'PNG'
  const base64 = dataUrl.split(',')[1]
  if (!base64) return { format: fallbackFormat }
  try {
    const buf = Buffer.from(base64, 'base64')
    const info = inspectImageBuffer(buf)
    return {
      format: info.format || fallbackFormat,
      width: info.width,
      height: info.height,
    }
  } catch {
    return { format: fallbackFormat }
  }
}

/**
 * Ajusta una imagen dentro de una caja preservando su relación de aspecto exacta (contain).
 */
export function fitImageInBox(
  srcWidth: number | undefined,
  srcHeight: number | undefined,
  boxW: number,
  boxH: number
): { w: number; h: number; offsetX: number; offsetY: number } {
  if (!srcWidth || !srcHeight || srcWidth <= 0 || srcHeight <= 0) {
    return { w: boxW, h: boxH, offsetX: 0, offsetY: 0 }
  }
  const scale = Math.min(boxW / srcWidth, boxH / srcHeight)
  const w = srcWidth * scale
  const h = srcHeight * scale
  return {
    w,
    h,
    offsetX: (boxW - w) / 2,
    offsetY: (boxH - h) / 2,
  }
}

/**
 * Asigna un código documental institucional estándar (ISO/SOGC) según el tipo de formato legal.
 */
export function deriveLegalDocumentCode(templateName: string, applicantType?: string): string {
  const combined = normalizeLookupKey(`${templateName || ''} ${applicantType || ''}`)
  if (combined.includes('fallecido')) return 'GD-HC-03'
  if (combined.includes('menor') || combined.includes('representante')) return 'GD-HC-04'
  if (combined.includes('tercero')) return 'GD-HC-02'
  if (combined.includes('titular') || combined.includes('historia clinica')) return 'GD-HC-01'
  return 'GD-DOC-01'
}

/**
 * Calcula una huella criptográfica corta (SHA-256 truncada a 16 hex en 4 bloques)
 * para respaldo de integridad y validez probatoria (Ley 527 de 1999).
 */
export function computeDocumentIntegrityHash(parts: string[]): string {
  const raw = createHash('sha256')
    .update(parts.map(p => String(p || '').trim()).join('|'))
    .digest('hex')
    .toUpperCase()
    .slice(0, 16)
  return `${raw.slice(0, 4)}-${raw.slice(4, 8)}-${raw.slice(8, 12)}-${raw.slice(12, 16)}`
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
  referenceDate?: Date | string | null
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
    referenceDate = null,
  } = params

  const today = referenceDate ? toZonedTime(new Date(referenceDate), TZ_CO) : nowCO()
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
  const normalizedIndex = new Map<string, string>()
  for (const [k, v] of Object.entries(variableMap)) {
    normalizedIndex.set(normalizeLookupKey(k), v)
  }

  return (rawTemplate || '')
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

/**
 * Refina colores corporativos muy brillantes/neón a un tono institucional sobrio y legible
 * apropiado para documentos jurídicos formales e impresión corporativa.
 */
function toExecutiveLegalRgb([r, g, b]: [number, number, number]): [number, number, number] {
  const luminance = 0.299 * r + 0.587 * g + 0.114 * b
  if (luminance > 130) {
    return [Math.round(r * 0.58), Math.round(g * 0.58), Math.round(b * 0.58)]
  }
  if (luminance > 105) {
    return [Math.round(r * 0.78), Math.round(g * 0.78), Math.round(b * 0.78)]
  }
  return [r, g, b]
}

function toSoftTintRgb([r, g, b]: [number, number, number], strength = 0.08): [number, number, number] {
  return [
    Math.round(255 - (255 - r) * strength),
    Math.round(255 - (255 - g) * strength),
    Math.round(255 - (255 - b) * strength),
  ]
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
 * con formato hospitalario controlado ISO/SOGC:
 * - Encabezado estructurado de 3 columnas con logotipo institucional real, nombre, código y radicado
 * - Ficha formal de identificación del paciente, solicitante y documentos clínicos solicitados
 * - Cláusulas y declaraciones con franjas numeradas y tipografía jurídica justificada
 * - Sello probatorio de Firma Electrónica (Ley 527/1999) + Huella SHA-256 + Código QR verificable
 * - Pie de página institucional numerado en todas las páginas
 */
export function renderLegalDocumentPdf(ctx: LegalPdfContext): Buffer {
  const doc = new jsPDF({ unit: 'mm', format: 'letter', orientation: 'portrait' })
  const pageWidth = doc.internal.pageSize.getWidth() // 215.9 mm
  const pageHeight = doc.internal.pageSize.getHeight() // 279.4 mm
  const marginX = 16
  const contentW = pageWidth - marginX * 2 // 183.9 mm
  const headerBottomY = 36
  const footerTopY = pageHeight - 19
  const bottomLimit = footerTopY - 4

  const rawBrandRgb = hexToRgb(ctx.primaryColor)
  const [br, bg, bb] = toExecutiveLegalRgb(rawBrandRgb)
  const [tintR, tintG, tintB] = toSoftTintRgb(rawBrandRgb, 0.08)

  const applicantType =
    ctx.variableMap['Tipo de Solicitante'] ||
    (normalizeLookupKey(ctx.templateName).includes('fallecido')
      ? 'Familiar de Paciente Fallecido'
      : normalizeLookupKey(ctx.templateName).includes('menor')
      ? 'Padre / Representante Legal (Menor de Edad)'
      : normalizeLookupKey(ctx.templateName).includes('tercero')
      ? 'Tercero Autorizado'
      : 'Titular (Paciente)')

  const docCode = deriveLegalDocumentCode(ctx.templateName, applicantType)
  const yearStr = ctx.variableMap.anio_actual || String(nowCO().getFullYear())
  const dateCompact = [ctx.variableMap.fecha_actual, ctx.variableMap.hora_actual].filter(Boolean).join(' · ')
  const fullDateLong =
    ctx.variableMap.dia_actual && ctx.variableMap.mes_actual && ctx.variableMap.anio_actual
      ? `${ctx.variableMap.dia_actual} de ${ctx.variableMap.mes_actual} de ${ctx.variableMap.anio_actual}`
      : ctx.variableMap.fecha_actual || ''

  const interpolated = interpolateTemplateText(ctx.rawContent, ctx.variableMap)
  const integrityHash = computeDocumentIntegrityHash([
    ctx.radicado,
    ctx.institutionName,
    ctx.variableMap.documentNumber || '',
    ctx.variableMap.fullName || '',
    ctx.variableMap.fecha_actual || '',
    ctx.variableMap.hora_actual || '',
    interpolated,
  ])

  // ── Helper: Encabezado Controlado ISO/SOGC (en TODAS las páginas) ───────────
  const drawControlledHeader = () => {
    // Franja superior institucional refinada
    doc.setFillColor(br, bg, bb)
    doc.rect(0, 0, pageWidth, 3.2, 'F')

    const boxX = marginX
    const boxY = 7.5
    const boxH = 25
    const logoColW = 38
    const metaColW = 50
    const centerColW = contentW - logoColW - metaColW

    // Marco exterior principal
    doc.setFillColor(255, 255, 255)
    doc.setDrawColor(148, 163, 184)
    doc.setLineWidth(0.35)
    doc.rect(boxX, boxY, contentW, boxH, 'FD')

    // Separadores verticales de las 3 columnas
    doc.line(boxX + logoColW, boxY, boxX + logoColW, boxY + boxH)
    doc.line(boxX + logoColW + centerColW, boxY, boxX + logoColW + centerColW, boxY + boxH)

    // COL 1: Logotipo Institucional (proporción real preservada) o Monograma formal
    const logoPad = 3
    if (ctx.institutionLogo?.dataUrl) {
      try {
        const fitted = fitImageInBox(
          ctx.institutionLogo.width,
          ctx.institutionLogo.height,
          logoColW - logoPad * 2,
          boxH - logoPad * 2
        )
        doc.addImage(
          ctx.institutionLogo.dataUrl,
          ctx.institutionLogo.format,
          boxX + logoPad + fitted.offsetX,
          boxY + logoPad + fitted.offsetY,
          fitted.w,
          fitted.h
        )
      } catch {
        drawMonogramFallback(doc, ctx.institutionName, boxX, boxY, logoColW, boxH, [br, bg, bb])
      }
    } else {
      drawMonogramFallback(doc, ctx.institutionName, boxX, boxY, logoColW, boxH, [br, bg, bb])
    }

    // COL 2: Nombre de la Institución + Subtítulo Gestión Documental + Nombre del Formato
    const centerX = boxX + logoColW + centerColW / 2
    doc.setFont('helvetica', 'bold')
    doc.setFontSize(10.2)
    doc.setTextColor(15, 23, 42)
    const instLines = doc.splitTextToSize(ctx.institutionName.toUpperCase(), centerColW - 6)
    const instLine1 = instLines.slice(0, 2)
    doc.text(instLine1, centerX, boxY + (instLine1.length > 1 ? 6.2 : 7.8), { align: 'center' })

    doc.setFont('helvetica', 'normal')
    doc.setFontSize(6.6)
    doc.setTextColor(71, 85, 105)
    const subHeader = ctx.institutionCodigoPrestador
      ? `GESTIÓN DOCUMENTAL E HISTORIA CLÍNICA · REPS ${ctx.institutionCodigoPrestador}`
      : 'SISTEMA DE GESTIÓN DOCUMENTAL E HISTORIA CLÍNICA'
    doc.text(subHeader, centerX, boxY + 13.8, { align: 'center' })

    // Línea divisoria interna en Col 2
    doc.setDrawColor(203, 213, 225)
    doc.setLineWidth(0.25)
    doc.line(boxX + logoColW + 3, boxY + 15.8, boxX + logoColW + centerColW - 3, boxY + 15.8)

    doc.setFont('helvetica', 'bold')
    doc.setFontSize(8.2)
    doc.setTextColor(br, bg, bb)
    const formatTitleLines = doc.splitTextToSize(
      (ctx.templateName || 'FORMATO OFICIAL DE SOLICITUD').toUpperCase(),
      centerColW - 6
    )
    doc.text(formatTitleLines.slice(0, 2), centerX, boxY + (formatTitleLines.length > 1 ? 19.6 : 21.2), {
      align: 'center',
    })

    // COL 3: Rejilla Controlada de Metadatos (4 filas)
    const metaX = boxX + logoColW + centerColW
    const rowH = boxH / 4
    const metaRows: Array<{ label: string; value: string; highlight?: boolean }> = [
      { label: 'CÓDIGO:', value: docCode },
      { label: 'VERSIÓN:', value: `01 · VIG. ${yearStr}` },
      { label: 'RADICADO:', value: ctx.radicado || 'PENDIENTE', highlight: true },
      { label: 'FECHA:', value: dateCompact || fullDateLong },
    ]

    metaRows.forEach((mr, idx) => {
      const ry = boxY + idx * rowH
      if (mr.highlight) {
        doc.setFillColor(tintR, tintG, tintB)
        doc.rect(metaX + 0.2, ry + 0.15, metaColW - 0.4, rowH - 0.3, 'F')
      }
      if (idx > 0) {
        doc.setDrawColor(203, 213, 225)
        doc.setLineWidth(0.25)
        doc.line(metaX, ry, metaX + metaColW, ry)
      }
      doc.setFont('helvetica', 'bold')
      doc.setFontSize(6.5)
      doc.setTextColor(71, 85, 105)
      doc.text(mr.label, metaX + 2.2, ry + 4.3)

      doc.setFont('helvetica', mr.highlight ? 'bold' : 'normal')
      doc.setFontSize(mr.highlight ? 8 : 6.8)
      doc.setTextColor(mr.highlight ? br : 15, mr.highlight ? bg : 23, mr.highlight ? bb : 42)
      doc.text(mr.value, metaX + metaColW - 2.2, ry + 4.3, { align: 'right' })
    })
  }

  drawControlledHeader()
  let y = headerBottomY + 2

  const ensureSpace = (neededMm: number) => {
    if (y + neededMm > bottomLimit) {
      doc.addPage()
      drawControlledHeader()
      y = headerBottomY + 3
    }
  }

  // ── Ficha Oficial Estructurada (Identificación + Documentos Solicitados) ────
  const requestedDocsList =
    ctx.requestedDocumentLabels && ctx.requestedDocumentLabels.length > 0
      ? ctx.requestedDocumentLabels
      : (ctx.variableMap['Documentos Clínicos Solicitados'] || ctx.variableMap['documentos_solicitados'] || '')
          .split(',')
          .map(s => s.trim())
          .filter(Boolean)

  const secondarySignerName =
    ctx.variableMap['Nombre Completo del Tercero Autorizado'] ||
    ctx.variableMap['Nombre Completo del Familiar Solicitante'] ||
    ctx.variableMap['Nombre Completo del Padre / Representante Legal'] ||
    ''
  const secondarySignerDoc =
    ctx.variableMap['Documento de Identidad del Tercero'] ||
    ctx.variableMap['Documento de Identidad del Solicitante'] ||
    ctx.variableMap['Documento de Identidad del Representante'] ||
    ''
  const secondarySignerRelation =
    ctx.variableMap['Parentesco o Vínculo'] ||
    ctx.variableMap['Parentesco con el Paciente Fallecido'] ||
    ctx.variableMap['Calidad en la que Actúa'] ||
    ''

  const drawSummaryRow = (
    leftLabel: string,
    leftValue: string,
    rightLabel: string,
    rightValue: string
  ) => {
    const halfW = contentW / 2
    const leftLines = doc.splitTextToSize(leftValue || '—', halfW - 6)
    const rightLines = doc.splitTextToSize(rightValue || '—', halfW - 6)
    const lineCount = Math.max(leftLines.length, rightLines.length, 1)
    const rowHeight = Math.max(10.2, 5.8 + lineCount * 3.8)

    ensureSpace(rowHeight)
    doc.setFillColor(255, 255, 255)
    doc.setDrawColor(203, 213, 225)
    doc.setLineWidth(0.25)
    doc.rect(marginX, y, contentW, rowHeight, 'FD')
    doc.line(marginX + halfW, y, marginX + halfW, y + rowHeight)

    doc.setFont('helvetica', 'bold')
    doc.setFontSize(6.5)
    doc.setTextColor(100, 116, 139)
    doc.text(leftLabel.toUpperCase(), marginX + 2.8, y + 3.8)
    doc.text(rightLabel.toUpperCase(), marginX + halfW + 2.8, y + 3.8)

    doc.setFont('helvetica', 'bold')
    doc.setFontSize(8.3)
    doc.setTextColor(15, 23, 42)
    doc.text(leftLines, marginX + 2.8, y + 7.8)
    doc.text(rightLines, marginX + halfW + 2.8, y + 7.8)

    y += rowHeight
  }

  // Barra título de Ficha Oficial
  ensureSpace(14)
  doc.setFillColor(br, bg, bb)
  doc.rect(marginX, y, contentW, 6.2, 'F')
  doc.setFont('helvetica', 'bold')
  doc.setFontSize(7.6)
  doc.setTextColor(255, 255, 255)
  doc.text('FICHA OFICIAL DE RADICACIÓN E IDENTIFICACIÓN DEL SOLICITANTE', marginX + 3, y + 4.2)
  y += 6.2

  const fullDocStr = [ctx.variableMap.documentType, ctx.variableMap.documentNumber]
    .filter(Boolean)
    .join(' No. ')

  drawSummaryRow(
    'Paciente Titular de la Historia Clínica',
    ctx.variableMap.fullName || '—',
    'Documento de Identidad',
    fullDocStr || '—'
  )
  drawSummaryRow(
    'Correo Electrónico de Notificación',
    ctx.variableMap.email || '—',
    'Teléfono de Contacto',
    ctx.variableMap.phone || '—'
  )
  drawSummaryRow(
    'Tipo de Trámite Solicitado',
    ctx.requestType || 'Solicitud de Copia de Historia Clínica',
    'Calidad en que Actúa el Solicitante',
    applicantType
  )
  drawSummaryRow(
    'Canal de Radicación',
    ctx.canal === 'presencial' ? 'Atención Presencial / Ventanilla Institucional' : 'Portal Electrónico Oficial (Web 24/7)',
    'Fecha y Hora de Radicación (Colombia)',
    [fullDateLong, ctx.variableMap.hora_actual].filter(Boolean).join(' · ')
  )

  if (secondarySignerName) {
    drawSummaryRow(
      'Solicitante / Representante Autorizado',
      [secondarySignerName, secondarySignerRelation ? `(${secondarySignerRelation})` : ''].filter(Boolean).join(' '),
      'Identificación del Solicitante',
      secondarySignerDoc || '—'
    )
  }

  // Fila destacada de ancho completo: Documentos Clínicos Solicitados (si el paciente los seleccionó)
  if (requestedDocsList.length > 0) {
    const formattedDocs = requestedDocsList.map(d => `[X] ${d}`).join('    ')
    const docLines = doc.splitTextToSize(formattedDocs, contentW - 6)
    const docsRowH = Math.max(11, 6.2 + docLines.length * 4)
    ensureSpace(docsRowH)
    doc.setFillColor(tintR, tintG, tintB)
    doc.setDrawColor(203, 213, 225)
    doc.setLineWidth(0.25)
    doc.rect(marginX, y, contentW, docsRowH, 'FD')

    doc.setFont('helvetica', 'bold')
    doc.setFontSize(6.6)
    doc.setTextColor(br, bg, bb)
    doc.text(
      `DOCUMENTOS CLÍNICOS SOLICITADOS (${requestedDocsList.length})`,
      marginX + 2.8,
      y + 4
    )

    doc.setFont('helvetica', 'bold')
    doc.setFontSize(8.2)
    doc.setTextColor(15, 23, 42)
    doc.text(docLines, marginX + 2.8, y + 8.1)
    y += docsRowH
  }

  y += 5

  // ── Cuerpo del Documento Legal (Cláusulas, Detalle y Declaraciones) ─────────
  const blocks = parseContentToBlocks(interpolated)

  // Filtrar encabezado redundante H1 o línea "Fecha: ... Radicado: ..." ya formalizados en el membrete ISO
  const filteredBlocks = blocks.filter((block, idx) => {
    if (idx === 0 && block.kind === 'h1') return false
    if (
      idx <= 1 &&
      block.kind === 'paragraph' &&
      /fecha\s*:/i.test(block.text) &&
      /radicado\s*:/i.test(block.text)
    ) {
      return false
    }
    return true
  })

  for (const block of filteredBlocks) {
    if (block.kind === 'h1') {
      ensureSpace(10)
      doc.setFont('helvetica', 'bold')
      doc.setFontSize(10.5)
      doc.setTextColor(br, bg, bb)
      const lines = doc.splitTextToSize(block.text.toUpperCase(), contentW)
      doc.text(lines, marginX, y)
      y += lines.length * 5 + 3
    } else if (block.kind === 'h2') {
      ensureSpace(11)
      y += 1.5
      // Franja formal de sección numerada con acento izquierdo institucional
      const h2Lines = doc.splitTextToSize(block.text.toUpperCase(), contentW - 8)
      const barH = Math.max(6.4, h2Lines.length * 4.2 + 2.4)
      doc.setFillColor(241, 245, 249) // slate-100
      doc.setDrawColor(226, 232, 240)
      doc.setLineWidth(0.2)
      doc.rect(marginX, y - 4.2, contentW, barH, 'FD')
      doc.setFillColor(br, bg, bb)
      doc.rect(marginX, y - 4.2, 2.2, barH, 'F')

      doc.setFont('helvetica', 'bold')
      doc.setFontSize(8.6)
      doc.setTextColor(15, 23, 42)
      doc.text(h2Lines, marginX + 4.5, y + 0.3)
      y += barH + 1.2
    } else if (block.kind === 'bullet') {
      const colonIdx = block.text.indexOf(':')
      const hasKv = colonIdx > 0 && colonIdx < 48
      const kvLabel = hasKv ? block.text.slice(0, colonIdx + 1).trim() : ''
      const kvValue = hasKv ? block.text.slice(colonIdx + 1).trim() : block.text

      doc.setFont('helvetica', 'normal')
      doc.setFontSize(8.8)
      const fullRenderText = hasKv ? `${kvLabel} ${kvValue}` : block.text
      const lines = doc.splitTextToSize(fullRenderText, contentW - 8)
      ensureSpace(lines.length * 4.4 + 1.5)

      // Pequeño cuadrado institucional como viñeta formal
      doc.setFillColor(br, bg, bb)
      doc.rect(marginX + 2.2, y - 2.3, 1.5, 1.5, 'F')

      if (hasKv && lines.length === 1) {
        doc.setFont('helvetica', 'bold')
        doc.setTextColor(30, 41, 59)
        doc.text(kvLabel, marginX + 5.8, y)
        const labelW = doc.getTextWidth(`${kvLabel} `)
        doc.setFont('helvetica', 'normal')
        doc.setTextColor(51, 65, 85)
        doc.text(kvValue || '—', marginX + 5.8 + labelW, y)
      } else {
        doc.setFont('helvetica', 'normal')
        doc.setTextColor(30, 41, 59)
        doc.text(lines, marginX + 5.8, y)
      }
      y += lines.length * 4.4 + 1.4
    } else {
      doc.setFont('helvetica', 'normal')
      doc.setFontSize(9.1)
      doc.setTextColor(30, 41, 59)
      const lines = doc.splitTextToSize(block.text, contentW)
      ensureSpace(lines.length * 4.6 + 2.5)
      if (lines.length > 1) {
        doc.text(block.text, marginX, y, { maxWidth: contentW, align: 'justify' })
      } else {
        doc.text(lines, marginX, y)
      }
      y += lines.length * 4.6 + 2.4
    }
  }

  // ── Bloque Oficial de Firma Electrónica y Validez Probatoria (Ley 527/1999) ─
  const firstSignatureEntry = Object.entries(ctx.signatures || {}).find(
    ([, dataUrl]) => typeof dataUrl === 'string' && dataUrl.startsWith('data:image/')
  )

  const sealBoxH = 46
  ensureSpace(sealBoxH + 6)
  y += 4

  const boxTop = y
  const sealHeaderH = 6.2
  const sigColW = 73
  const qrColW = ctx.qrCodeDataUrl ? 36 : 0
  const traceColW = contentW - sigColW - qrColW

  // Contenedor principal
  doc.setFillColor(255, 255, 255)
  doc.setDrawColor(148, 163, 184)
  doc.setLineWidth(0.35)
  doc.rect(marginX, boxTop, contentW, sealBoxH, 'FD')

  // Barra superior del sello probatorio
  doc.setFillColor(30, 41, 59) // slate-800 formal
  doc.rect(marginX, boxTop, contentW, sealHeaderH, 'F')
  doc.setFont('helvetica', 'bold')
  doc.setFontSize(7.2)
  doc.setTextColor(255, 255, 255)
  doc.text(
    'CONSTANCIA DE FIRMA ELECTRÓNICA, TRAZABILIDAD Y VALIDEZ PROBATORIA (LEY 527 DE 1999)',
    marginX + 3,
    boxTop + 4.2
  )

  // Divisores internos verticales
  doc.setDrawColor(203, 213, 225)
  doc.setLineWidth(0.25)
  doc.line(marginX + sigColW, boxTop + sealHeaderH, marginX + sigColW, boxTop + sealBoxH)
  if (qrColW > 0) {
    doc.line(
      marginX + sigColW + traceColW,
      boxTop + sealHeaderH,
      marginX + sigColW + traceColW,
      boxTop + sealBoxH
    )
  }

  // PANEL 1: Firma Manuscrita Digital (proporción exacta sin deformación)
  const sigAreaX = marginX + 5
  const sigAreaY = boxTop + sealHeaderH + 2.5
  const sigAreaW = sigColW - 10
  const sigAreaH = 18.5

  if (firstSignatureEntry) {
    const [, dataUrl] = firstSignatureEntry
    try {
      const sigMeta = inspectImageDataUrl(dataUrl)
      const fitted = fitImageInBox(sigMeta.width, sigMeta.height, sigAreaW, sigAreaH)
      doc.addImage(
        dataUrl,
        sigMeta.format,
        sigAreaX + fitted.offsetX,
        sigAreaY + fitted.offsetY,
        fitted.w,
        fitted.h
      )
    } catch {
      doc.setFont('helvetica', 'italic')
      doc.setFontSize(7.8)
      doc.setTextColor(100, 116, 139)
      doc.text('[Firma electrónica registrada en plataforma]', marginX + sigColW / 2, sigAreaY + 10, { align: 'center' })
    }
  } else {
    doc.setFont('helvetica', 'italic')
    doc.setFontSize(7.8)
    doc.setTextColor(100, 116, 139)
    doc.text('[Radicación electrónica validada por sistema]', marginX + sigColW / 2, sigAreaY + 10, { align: 'center' })
  }

  // Línea de firma + datos del firmante
  const sigLineY = boxTop + sealHeaderH + 23
  doc.setDrawColor(100, 116, 139)
  doc.setLineWidth(0.3)
  doc.line(marginX + 6, sigLineY, marginX + sigColW - 6, sigLineY)

  const signerName = secondarySignerName || ctx.variableMap.fullName || 'Solicitante'
  const signerDoc = secondarySignerDoc || fullDocStr || 'No registrado'

  doc.setFont('helvetica', 'bold')
  doc.setFontSize(8.2)
  doc.setTextColor(15, 23, 42)
  const signerNameLines = doc.splitTextToSize(signerName, sigColW - 10)
  doc.text(signerNameLines[0] || signerName, marginX + sigColW / 2, sigLineY + 4.3, { align: 'center' })

  doc.setFont('helvetica', 'normal')
  doc.setFontSize(7.2)
  doc.setTextColor(71, 85, 105)
  doc.text(`Doc: ${signerDoc}`, marginX + sigColW / 2, sigLineY + 8.3, { align: 'center' })

  doc.setFont('helvetica', 'italic')
  doc.setFontSize(6.7)
  doc.setTextColor(100, 116, 139)
  doc.text(`Firma de ${applicantType}`, marginX + sigColW / 2, sigLineY + 12, { align: 'center' })

  // PANEL 2: Sello de Trazabilidad e Integridad Digital
  const traceX = marginX + sigColW + 4
  let ty = boxTop + sealHeaderH + 5.8

  doc.setFont('helvetica', 'bold')
  doc.setFontSize(7.4)
  doc.setTextColor(br, bg, bb)
  doc.text('SELLO DE INTEGRIDAD Y TRAZABILIDAD', traceX, ty)
  ty += 4.8

  const traceEntries: Array<[string, string]> = [
    ['Radicado Oficial:', ctx.radicado || '—'],
    ['Fecha / Hora (COT):', dateCompact || '—'],
    ['Política Ley 1581/2012:', 'ACEPTADA ELECTRÓNICAMENTE'],
    ['Marco Legal:', 'Res. 1995/1999 · Ley 1755/2015'],
    ['Huella SHA-256:', integrityHash],
  ]

  for (const [lbl, val] of traceEntries) {
    doc.setFont('helvetica', 'bold')
    doc.setFontSize(6.9)
    doc.setTextColor(71, 85, 105)
    doc.text(lbl, traceX, ty)
    const lw = doc.getTextWidth(`${lbl} `)
    doc.setFont('helvetica', lbl.includes('SHA-256') || lbl.includes('Radicado') ? 'bold' : 'normal')
    doc.setTextColor(lbl.includes('SHA-256') ? br : 15, lbl.includes('SHA-256') ? bg : 23, lbl.includes('SHA-256') ? bb : 42)
    doc.text(val, traceX + lw, ty)
    ty += 4.8
  }

  // PANEL 3: Código QR de Verificación Oficial
  if (ctx.qrCodeDataUrl && qrColW > 0) {
    const qrColX = marginX + sigColW + traceColW
    const qrSize = 25
    const qrX = qrColX + (qrColW - qrSize) / 2
    const qrY = boxTop + sealHeaderH + 3.2
    try {
      doc.addImage(ctx.qrCodeDataUrl, 'PNG', qrX, qrY, qrSize, qrSize)
    } catch {
      /* ignore QR error */
    }
    doc.setFont('helvetica', 'bold')
    doc.setFontSize(6.2)
    doc.setTextColor(71, 85, 105)
    doc.text('VERIFICACIÓN OFICIAL', qrColX + qrColW / 2, qrY + qrSize + 3.8, { align: 'center' })
    doc.setFont('helvetica', 'normal')
    doc.setFontSize(6)
    doc.setTextColor(100, 116, 139)
    doc.text(ctx.radicado || '', qrColX + qrColW / 2, qrY + qrSize + 7.2, { align: 'center' })
  }

  // ── Pie de Página Institucional Legal en TODAS las páginas ──────────────────
  const contactParts = [
    ctx.institutionName,
    ctx.institutionAddress,
    ctx.institutionPhone ? `Tel: ${ctx.institutionPhone}` : null,
    ctx.institutionEmail,
  ].filter(Boolean)

  const totalPages = doc.getNumberOfPages()
  for (let p = 1; p <= totalPages; p++) {
    doc.setPage(p)
    doc.setDrawColor(br, bg, bb)
    doc.setLineWidth(0.45)
    doc.line(marginX, footerTopY, pageWidth - marginX, footerTopY)

    doc.setFont('helvetica', 'bold')
    doc.setFontSize(6.8)
    doc.setTextColor(51, 65, 85)
    doc.text(contactParts.join('  ·  '), marginX, footerTopY + 4.3)

    doc.setFont('helvetica', 'normal')
    doc.setFontSize(6.5)
    doc.setTextColor(100, 116, 139)
    doc.text(
      `Documento electrónico con validez probatoria (Ley 527/1999 · Res. 1995/1999 · Ley 1581/2012) · Huella ${integrityHash}`,
      marginX,
      footerTopY + 8.3
    )

    doc.setFont('helvetica', 'bold')
    doc.setFontSize(7.2)
    doc.setTextColor(51, 65, 85)
    doc.text(`Página ${p} de ${totalPages}`, pageWidth - marginX, footerTopY + 4.3, { align: 'right' })

    doc.setFont('helvetica', 'normal')
    doc.setFontSize(6.5)
    doc.setTextColor(100, 116, 139)
    doc.text(`${docCode} · ${ctx.radicado}`, pageWidth - marginX, footerTopY + 8.3, { align: 'right' })
  }

  return Buffer.from(doc.output('arraybuffer'))
}

function drawMonogramFallback(
  doc: jsPDF,
  institutionName: string,
  boxX: number,
  boxY: number,
  logoColW: number,
  boxH: number,
  [br, bg, bb]: [number, number, number]
) {
  const words = (institutionName || 'IPS').trim().split(/\s+/).filter(Boolean)
  const initials =
    words.length >= 2
      ? `${words[0][0]}${words[1][0]}`.toUpperCase()
      : (institutionName || 'IPS').slice(0, 2).toUpperCase()

  const badgeSize = 14
  const cx = boxX + (logoColW - badgeSize) / 2
  const cy = boxY + (boxH - badgeSize) / 2
  doc.setFillColor(br, bg, bb)
  doc.roundedRect(cx, cy, badgeSize, badgeSize, 2, 2, 'F')
  doc.setFont('helvetica', 'bold')
  doc.setFontSize(11)
  doc.setTextColor(255, 255, 255)
  doc.text(initials, cx + badgeSize / 2, cy + 9.2, { align: 'center' })
}
