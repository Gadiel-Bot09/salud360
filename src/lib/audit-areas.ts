/**
 * Salud360 — Dominio de Áreas Clínicas para Auditoría HC (Parte 2)
 *
 * Permite que Gestión Documental asigne solicitudes por ÁREA responsable
 * (UCI, Admisiones, Urgencias, Hospitalización 2° Piso, etc.) en lugar de
 * depender de un auditor puntual, registrando en el historial el usuario
 * exacto del Auditor que toma y/o dictamina la solicitud.
 *
 * Almacenamiento sin migración SQL:
 * - Catálogo de áreas por institución: `institutions.settings_json.audit_areas`
 * - Área asignada en la solicitud: `requests.patient_data_json._audit_assignment`
 */

export interface AuditArea {
  id: string
  name: string
  active: boolean
  /** Opcional: IDs de auditores adscritos al área para el filtro "Mis Áreas" en /admin/audit */
  memberIds?: string[]
}

export interface AuditAreaAssignment {
  areaId: string
  areaName: string
  assignedAt: string
  assignedById?: string | null
  assignedByName?: string | null
  takenById?: string | null
  takenByName?: string | null
  takenAt?: string | null
  notes?: string | null
}

/** Clave reservada en `requests.patient_data_json` (oculta en correos/PDFs genéricos) */
export const AUDIT_ASSIGNMENT_JSON_KEY = '_audit_assignment'

/** Áreas hospitalarias sugeridas (precarga de 1 clic, 100% editables/retirables) */
export const DEFAULT_HOSPITAL_AUDIT_AREAS: AuditArea[] = [
  { id: 'area_uci', name: 'UCI', active: true, memberIds: [] },
  { id: 'area_urgencias', name: 'Urgencias', active: true, memberIds: [] },
  { id: 'area_admisiones', name: 'Admisiones', active: true, memberIds: [] },
  { id: 'area_hosp_p1', name: 'Hospitalización 1° Piso', active: true, memberIds: [] },
  { id: 'area_hosp_p2', name: 'Hospitalización 2° Piso', active: true, memberIds: [] },
  { id: 'area_cirugia', name: 'Cirugía', active: true, memberIds: [] },
  { id: 'area_consulta_externa', name: 'Consulta Externa', active: true, memberIds: [] },
  { id: 'area_imagenes', name: 'Imágenes Diagnósticas', active: true, memberIds: [] },
]

export function slugifyAuditAreaId(name: string): string {
  const clean = (name || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 40)
  return `area_${clean || 'general'}`
}

/**
 * Lee y normaliza de forma segura el catálogo de áreas desde `institutions.settings_json`.
 */
export function resolveInstitutionAuditAreas(
  settingsJson?: Record<string, any> | null
): AuditArea[] {
  const raw = settingsJson && typeof settingsJson === 'object' ? settingsJson.audit_areas : null
  if (!Array.isArray(raw)) return []

  const seenIds = new Set<string>()
  const areas: AuditArea[] = []

  for (const item of raw) {
    if (!item || typeof item !== 'object') continue
    const name = String((item as any).name || '').trim()
    if (!name) continue

    let id = String((item as any).id || '').trim() || slugifyAuditAreaId(name)
    let suffix = 2
    while (seenIds.has(id)) {
      id = `${slugifyAuditAreaId(name)}_${suffix++}`
    }
    seenIds.add(id)

    const rawMembers = Array.isArray((item as any).memberIds)
      ? (item as any).memberIds
      : Array.isArray((item as any).member_ids)
      ? (item as any).member_ids
      : []

    areas.push({
      id,
      name,
      active: typeof (item as any).active === 'boolean' ? (item as any).active : true,
      memberIds: Array.from(new Set(rawMembers.map(String).filter(Boolean))),
    })
  }

  return areas
}

/**
 * Extrae el registro de asignación de Área desde `requests.patient_data_json`.
 */
export function extractAuditAreaAssignment(
  patientData?: Record<string, any> | null
): AuditAreaAssignment | null {
  if (!patientData || typeof patientData !== 'object') return null
  const raw = patientData[AUDIT_ASSIGNMENT_JSON_KEY]
  if (!raw || typeof raw !== 'object') return null

  const areaId = String((raw as any).areaId || (raw as any).area_id || '').trim()
  const areaName = String((raw as any).areaName || (raw as any).area_name || '').trim()
  if (!areaId && !areaName) return null

  return {
    areaId: areaId || slugifyAuditAreaId(areaName),
    areaName: areaName || areaId,
    assignedAt: String((raw as any).assignedAt || (raw as any).assigned_at || ''),
    assignedById: (raw as any).assignedById || (raw as any).assigned_by || null,
    assignedByName: (raw as any).assignedByName || (raw as any).assigned_by_name || null,
    takenById: (raw as any).takenById || (raw as any).taken_by || null,
    takenByName: (raw as any).takenByName || (raw as any).taken_by_name || null,
    takenAt: (raw as any).takenAt || (raw as any).taken_at || null,
    notes: (raw as any).notes || null,
  }
}

/**
 * Determina si un usuario Auditor pertenece a un área específica (para el filtro "Mis Áreas").
 */
export function getUserAuditAreaIds(areas: AuditArea[], userId?: string | null): string[] {
  if (!userId) return []
  return areas
    .filter(a => a.active && Array.isArray(a.memberIds) && a.memberIds.includes(userId))
    .map(a => a.id)
}
