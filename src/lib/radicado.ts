/**
 * Salud360 — Generador y Formateador de Radicados Personalizados por Institución
 *
 * Soporta formatos cortos con prefijo institucional y cambio automático de año:
 *   - Con año corto (default): ODI-26-0001 -> en 2027: ODI-27-0001
 *   - Sin año (consecutivo continuo): ODI-0001, ODI-0002...
 *
 * Módulo puro e isomórfico (seguro en API routes, Server Components y Client Components).
 */

/**
 * Normaliza un prefijo institucional: quita tildes/símbolos, pasa a mayúsculas y limita a 10 caracteres.
 */
export function sanitizeRadicadoPrefix(raw?: string | null): string {
  if (!raw) return ''
  return raw
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, '')
    .slice(0, 10)
}

/**
 * Sugiere una abreviatura amigable cuando una institución aún no ha definido prefijo.
 */
export function suggestRadicadoPrefix(institutionName?: string | null): string {
  const clean = (institutionName || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toUpperCase()
    .replace(/[^A-Z0-9\s]/g, ' ')
    .trim()

  if (!clean) return 'RAD'
  const words = clean.split(/\s+/).filter(Boolean)
  if (words.length === 1) {
    return words[0].slice(0, 3) || 'RAD'
  }
  const initials = words.map(w => w[0]).join('').slice(0, 4)
  return initials.length >= 2 ? initials : words[0].slice(0, 3)
}

/**
 * Formatea un radicado corto institucional a partir del consecutivo atómico.
 * - includeYear=true  -> ODI-26-0001 (y en 2027 pasa automáticamente a ODI-27-0001)
 * - includeYear=false -> ODI-0001
 */
export function formatCustomRadicado(params: {
  prefix?: string | null
  sequenceNumber: number
  year?: number
  includeYear?: boolean
  padLength?: number
}): string {
  const cleanPrefix = sanitizeRadicadoPrefix(params.prefix) || 'RAD'
  const safeSeq = Math.max(1, Math.floor(Number(params.sequenceNumber) || 1))
  const safePad = Math.min(8, Math.max(3, Math.floor(Number(params.padLength) || 4)))
  const seqStr = String(safeSeq).padStart(safePad, '0')
  const includeYear = params.includeYear !== false

  if (includeYear) {
    const fullYear = Number.isFinite(params.year) ? Number(params.year) : new Date().getFullYear()
    const shortYear = String(Math.abs(Math.floor(fullYear)) % 100).padStart(2, '0')
    return `${cleanPrefix}-${shortYear}-${seqStr}`
  }

  return `${cleanPrefix}-${seqStr}`
}

/**
 * Respaldo seguro si una BD legacy aún no tiene la función RPC `next_radicado_number`.
 */
export function formatFallbackRadicado(params: {
  prefix?: string | null
  year: number
  includeYear?: boolean
  randomCode: string
}): string {
  const cleanPrefix = sanitizeRadicadoPrefix(params.prefix)
  const code = params.randomCode.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 6) || '000001'
  if (!cleanPrefix) {
    return `RAD-${params.year}-SYS-${code}`
  }
  if (params.includeYear !== false) {
    const shortYear = String(Math.abs(Math.floor(params.year)) % 100).padStart(2, '0')
    return `${cleanPrefix}-${shortYear}-${code}`
  }
  return `${cleanPrefix}-${code}`
}
