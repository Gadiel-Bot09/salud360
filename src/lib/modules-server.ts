import { createClient } from '@/lib/supabase/server'
import {
  resolveInstitutionModules,
  resolveModuleSettings,
  DEFAULT_INSTITUTION_MODULES,
  DEFAULT_MODULE_SETTINGS,
  type InstitutionModules,
  type InstitutionModuleSettings,
} from '@/lib/modules'

export interface CurrentInstitutionModuleContext {
  userId: string | null
  isSuperAdmin: boolean
  isGlobalSuperAdmin: boolean
  institutionId: string | null
  institutionName: string | null
  modules: InstitutionModules
  moduleSettings: InstitutionModuleSettings
}

/**
 * Obtiene el contexto de Feature Flags para el usuario autenticado actual.
 * - Si es un usuario de institución, aplica estrictamente los flags de su institución.
 * - Si es Super Admin global (sin `institution_id`), habilita el perfil completo de administración global.
 */
export async function getCurrentInstitutionModuleContext(): Promise<CurrentInstitutionModuleContext> {
  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()

  if (!user) {
    return {
      userId: null,
      isSuperAdmin: false,
      isGlobalSuperAdmin: false,
      institutionId: null,
      institutionName: null,
      modules: { ...DEFAULT_INSTITUTION_MODULES },
      moduleSettings: { ...DEFAULT_MODULE_SETTINGS },
    }
  }

  const { data: profileRaw } = await supabase
    .from('users')
    .select('institution_id, roles(name), institutions(id, name, settings_json)')
    .eq('id', user.id)
    .single()

  const profile = profileRaw as any
  const roleName: string = profile?.roles?.name || ''
  const isSuperAdmin = roleName === 'Super Admin'
  const inst = profile?.institutions as any
  const institutionId: string | null = profile?.institution_id || inst?.id || null
  const isGlobalSuperAdmin = isSuperAdmin && !institutionId

  // Super Admin global (sin institución asignada) mantiene visibilidad global completa
  if (isGlobalSuperAdmin) {
    return {
      userId: user.id,
      isSuperAdmin: true,
      isGlobalSuperAdmin: true,
      institutionId: null,
      institutionName: null,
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
      moduleSettings: { ...DEFAULT_MODULE_SETTINGS },
    }
  }

  return {
    userId: user.id,
    isSuperAdmin,
    isGlobalSuperAdmin: false,
    institutionId,
    institutionName: inst?.name || null,
    modules: resolveInstitutionModules(inst?.settings_json),
    moduleSettings: resolveModuleSettings(inst?.settings_json),
  }
}
