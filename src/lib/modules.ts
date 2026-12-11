/**
 * Salud360 — Motor Modular de Feature Flags por Institución
 *
 * Permite activar o desactivar capacidades de Salud360 por cada institución
 * dentro de `institutions.settings_json.modules` y `institutions.settings_json.module_settings`.
 *
 * REGLA DE RETROCOMPATIBILIDAD:
 * Toda institución existente sin `settings_json.modules` (como ODIECO)
 * resuelve automáticamente al perfil estándar actual (`DEFAULT_INSTITUTION_MODULES`),
 * garantizando 0 impacto en clientes en producción.
 */

import { sanitizeRadicadoPrefix } from '@/lib/radicado'

export type ModuleKey =
  | 'appointments'
  | 'whatsapp'
  | 'circular1552'
  | 'legal_templates'
  | 'conditional_forms'
  | 'clinical_history_audit'
  | 'hybrid_delivery'
  | 'presencial_channel'
  | 'internal_chat'

export interface InstitutionModules {
  /** Agenda de citas médicas, doctores, especialidades y confirmación de citas */
  appointments: boolean
  /** Integración WhatsApp (Evolution API), logs y monitor de desconexión */
  whatsapp: boolean
  /** Reporte normativo Circular 1552 / Supersalud (oportunidad de citas) */
  circular1552: boolean
  /** Módulo de Plantillas Legales dinámicas (.docx / PDF con firma digital) */
  legal_templates: boolean
  /** Formularios condicionales por tipo de solicitante (Titular / Tercero / Fallecido / Menor) */
  conditional_forms: boolean
  /** Flujo de Auditoría Médica/Legal (Asignar Auditor → Aprobación Total/Parcial/Negada → Gestión Documental) */
  clinical_history_audit: boolean
  /** Entrega híbrida inteligente (<umbral MB adjunto en correo; >=umbral MB enlace seguro temporal en MinIO) */
  hybrid_delivery: boolean
  /** Botón y canal de radicación Presencial */
  presencial_channel: boolean
  /** Chat interno privado en tiempo real (mensajes directos y grupos del equipo) */
  internal_chat: boolean
}

export interface InstitutionModuleSettings {
  /** Días calendario/hábiles a partir de los cuales una solicitud sin gestión dispara alerta SLA */
  sla_alert_days: number
  /** Umbral en MB para cambiar de adjunto directo en correo a enlace seguro temporal de MinIO */
  hybrid_threshold_mb: number
  /** Días de vigencia de los enlaces seguros de descarga temporal (MinIO) */
  delivery_link_expiry_days: number
  /** Prefijo institucional corto para radicados (ej. ODI, TYF). Vacío = formato estándar RAD */
  radicado_prefix: string
  /** Incluir año corto (26, 27...) y reiniciar el consecutivo automáticamente cada año */
  radicado_include_year: boolean
  /** Cantidad mínima de dígitos del consecutivo (ej. 4 -> 0001) */
  radicado_pad_length: number
}

export type ModulePresetId =
  | 'standard_ips'
  | 'clinical_history_enterprise'
  | 'full_suite'

export interface ModulePreset {
  id: ModulePresetId
  name: string
  tagline: string
  description: string
  badgeClass: string
  modules: InstitutionModules
  settings: InstitutionModuleSettings
}

export interface ModuleMeta {
  key: ModuleKey
  label: string
  shortLabel: string
  description: string
  category: 'operations' | 'clinical_history' | 'channels_reports'
  badgeClass: string
}

/**
 * Valores por defecto — 100% retrocompatibles con instituciones existentes (ODIECO).
 */
export const DEFAULT_INSTITUTION_MODULES: InstitutionModules = {
  appointments: true,
  whatsapp: true,
  circular1552: true,
  legal_templates: true,
  conditional_forms: false,
  clinical_history_audit: false,
  hybrid_delivery: false,
  presencial_channel: true,
  internal_chat: false,
}

export const DEFAULT_MODULE_SETTINGS: InstitutionModuleSettings = {
  sla_alert_days: 5,
  hybrid_threshold_mb: 8,
  delivery_link_expiry_days: 15,
  radicado_prefix: '',
  radicado_include_year: true,
  radicado_pad_length: 4,
}

export const MODULE_CATALOG: ModuleMeta[] = [
  {
    key: 'appointments',
    label: 'Gestión de Citas Médicas',
    shortLabel: 'Citas',
    description: 'Agenda diaria, asignación de citas en solicitudes, médicos, especialidades y recordatorios.',
    category: 'operations',
    badgeClass: 'bg-teal-50 text-teal-700 border-teal-200',
  },
  {
    key: 'presencial_channel',
    label: 'Canal Atención Presencial',
    shortLabel: 'Presencial',
    description: 'Acceso rápido para radicación presencial desde ventanilla/recepción.',
    category: 'operations',
    badgeClass: 'bg-orange-50 text-orange-700 border-orange-200',
  },
  {
    key: 'legal_templates',
    label: 'Plantillas Legales y Firmas',
    shortLabel: 'Plantillas',
    description: 'Generación automática de formatos oficiales (.docx / PDF) con datos del solicitante y firma digital.',
    category: 'clinical_history',
    badgeClass: 'bg-indigo-50 text-indigo-700 border-indigo-200',
  },
  {
    key: 'conditional_forms',
    label: 'Formularios Condicionales HC',
    shortLabel: 'Form Condicional',
    description: 'Campos, requisitos y formatos legales diferenciados según solicitante (Titular, Tercero, Fallecido, Menor).',
    category: 'clinical_history',
    badgeClass: 'bg-violet-50 text-violet-700 border-violet-200',
  },
  {
    key: 'clinical_history_audit',
    label: 'Auditoría Médica y Gestión Documental',
    shortLabel: 'Auditoría HC',
    description: 'Asignación a Auditor (Aprobación Total, Parcial o Negada) y envío por Gestión Documental (con o sin auditoría previa).',
    category: 'clinical_history',
    badgeClass: 'bg-purple-50 text-purple-700 border-purple-200',
  },
  {
    key: 'hybrid_delivery',
    label: 'Entrega Híbrida Segura (MinIO + Correo)',
    shortLabel: 'Entrega Híbrida',
    description: 'Adjunta archivos livianos al correo (< umbral MB) y genera enlace temporal seguro en MinIO para Historias Clínicas pesadas.',
    category: 'clinical_history',
    badgeClass: 'bg-sky-50 text-sky-700 border-sky-200',
  },
  {
    key: 'whatsapp',
    label: 'WhatsApp (Evolution API)',
    shortLabel: 'WhatsApp',
    description: 'Notificaciones por WhatsApp, historial de envíos y monitor de desconexión en tiempo real.',
    category: 'channels_reports',
    badgeClass: 'bg-emerald-50 text-emerald-700 border-emerald-200',
  },
  {
    key: 'circular1552',
    label: 'Reporte Circular 1552',
    shortLabel: 'Circular 1552',
    description: 'Reporte normativo Supersalud de oportunidad en asignación de citas (requiere módulo de Citas).',
    category: 'channels_reports',
    badgeClass: 'bg-blue-50 text-blue-700 border-blue-200',
  },
  {
    key: 'internal_chat',
    label: 'Chat Interno del Equipo (Tiempo Real)',
    shortLabel: 'Chat Interno',
    description: 'Mensajería privada 1 a 1 y grupos internos con emojis y privacidad estricta entre usuarios de la institución.',
    category: 'channels_reports',
    badgeClass: 'bg-cyan-50 text-cyan-700 border-cyan-200',
  },
]

export const MODULE_PRESETS: Record<ModulePresetId, ModulePreset> = {
  standard_ips: {
    id: 'standard_ips',
    name: 'IPS / Clínica Estándar (Citas)',
    tagline: 'Perfil tipo ODIECO',
    description: 'Incluye solicitudes, agenda de citas, WhatsApp, atención presencial y reporte Circular 1552.',
    badgeClass: 'bg-teal-50 text-teal-800 border-teal-200',
    modules: { ...DEFAULT_INSTITUTION_MODULES },
    settings: { ...DEFAULT_MODULE_SETTINGS },
  },
  clinical_history_enterprise: {
    id: 'clinical_history_enterprise',
    name: 'Clínica Alta Complejidad — Historia Clínica',
    tagline: 'Auditoría + Gestión Documental',
    description: 'Sin citas ni Circular 1552. Activa formularios condicionales, plantillas legales, flujo Auditor → Gestión Documental y entrega híbrida MinIO.',
    badgeClass: 'bg-purple-50 text-purple-800 border-purple-200',
    modules: {
      appointments: false,
      whatsapp: false,
      circular1552: false,
      legal_templates: true,
      conditional_forms: true,
      clinical_history_audit: true,
      hybrid_delivery: true,
      presencial_channel: true,
      internal_chat: true,
    },
    settings: {
      ...DEFAULT_MODULE_SETTINGS,
    },
  },
  full_suite: {
    id: 'full_suite',
    name: 'Suite Completa Enterprise',
    tagline: 'Todos los módulos activos',
    description: 'Activa simultáneamente Citas, WhatsApp, Circular 1552, Auditoría de Historia Clínica, Formularios Condicionales, Entrega Híbrida y Chat Interno.',
    badgeClass: 'bg-indigo-50 text-indigo-800 border-indigo-200',
    modules: {
      appointments: true,
      whatsapp: true,
      circular1552: true,
      legal_templates: true,
      conditional_forms: true,
      clinical_history_audit: true,
      hybrid_delivery: true,
      presencial_channel: true,
      internal_chat: true,
    },
    settings: {
      ...DEFAULT_MODULE_SETTINGS,
    },
  },
}

/**
 * Resuelve de forma segura los módulos activos desde `institution.settings_json`.
 * Nunca lanza error y garantiza retrocompatibilidad total si `modules` no existe.
 */
export function resolveInstitutionModules(
  settingsJson?: Record<string, any> | null
): InstitutionModules {
  const raw = (settingsJson && typeof settingsJson === 'object' ? settingsJson.modules : null) || {}
  const appointments = typeof raw.appointments === 'boolean' ? raw.appointments : DEFAULT_INSTITUTION_MODULES.appointments
  const clinicalHistoryAudit = typeof raw.clinical_history_audit === 'boolean'
    ? raw.clinical_history_audit
    : DEFAULT_INSTITUTION_MODULES.clinical_history_audit

  return {
    appointments,
    whatsapp: typeof raw.whatsapp === 'boolean' ? raw.whatsapp : DEFAULT_INSTITUTION_MODULES.whatsapp,
    // Circular 1552 depende lógicamente del módulo de citas
    circular1552: appointments && (typeof raw.circular1552 === 'boolean' ? raw.circular1552 : DEFAULT_INSTITUTION_MODULES.circular1552),
    legal_templates: typeof raw.legal_templates === 'boolean' ? raw.legal_templates : DEFAULT_INSTITUTION_MODULES.legal_templates,
    conditional_forms: typeof raw.conditional_forms === 'boolean' ? raw.conditional_forms : DEFAULT_INSTITUTION_MODULES.conditional_forms,
    clinical_history_audit: clinicalHistoryAudit,
    hybrid_delivery: typeof raw.hybrid_delivery === 'boolean' ? raw.hybrid_delivery : DEFAULT_INSTITUTION_MODULES.hybrid_delivery,
    presencial_channel: typeof raw.presencial_channel === 'boolean' ? raw.presencial_channel : DEFAULT_INSTITUTION_MODULES.presencial_channel,
    // Retrocompatible: apagado por defecto en ODIECO (sin auditoría HC), activo por defecto si ya es clínica HC
    internal_chat: typeof raw.internal_chat === 'boolean' ? raw.internal_chat : clinicalHistoryAudit,
  }
}

/**
 * Resuelve parámetros operativos de los módulos (SLA, umbral híbrido, vigencia de enlace).
 */
export function resolveModuleSettings(
  settingsJson?: Record<string, any> | null
): InstitutionModuleSettings {
  const raw = (settingsJson && typeof settingsJson === 'object' ? settingsJson.module_settings : null) || {}

  const clamp = (val: unknown, fallback: number, min: number, max: number) => {
    const n = Number(val)
    if (!Number.isFinite(n)) return fallback
    return Math.min(max, Math.max(min, Math.round(n)))
  }

  return {
    sla_alert_days: clamp(raw.sla_alert_days, DEFAULT_MODULE_SETTINGS.sla_alert_days, 1, 60),
    hybrid_threshold_mb: clamp(raw.hybrid_threshold_mb, DEFAULT_MODULE_SETTINGS.hybrid_threshold_mb, 1, 20),
    delivery_link_expiry_days: clamp(raw.delivery_link_expiry_days, DEFAULT_MODULE_SETTINGS.delivery_link_expiry_days, 1, 90),
    radicado_prefix: sanitizeRadicadoPrefix(typeof raw.radicado_prefix === 'string' ? raw.radicado_prefix : ''),
    radicado_include_year:
      typeof raw.radicado_include_year === 'boolean'
        ? raw.radicado_include_year
        : DEFAULT_MODULE_SETTINGS.radicado_include_year,
    radicado_pad_length: clamp(raw.radicado_pad_length, DEFAULT_MODULE_SETTINGS.radicado_pad_length, 3, 8),
  }
}

/**
 * Detecta qué perfil preconfigurado coincide (o 'custom' si fue personalizado).
 */
export function detectModulePreset(modules: InstitutionModules): ModulePresetId | 'custom' {
  const keys = Object.keys(DEFAULT_INSTITUTION_MODULES) as ModuleKey[]
  for (const preset of Object.values(MODULE_PRESETS)) {
    const matches = keys.every(k => modules[k] === preset.modules[k])
    if (matches) return preset.id
  }
  return 'custom'
}
