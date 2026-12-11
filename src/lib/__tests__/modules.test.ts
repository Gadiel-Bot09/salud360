import { describe, it, expect } from 'vitest'
import {
  DEFAULT_INSTITUTION_MODULES,
  DEFAULT_MODULE_SETTINGS,
  MODULE_PRESETS,
  detectModulePreset,
  resolveInstitutionModules,
  resolveModuleSettings,
} from '../modules'

describe('Institution Feature Flags (src/lib/modules.ts)', () => {
  it('mantiene retrocompatibilidad 100% con ODIECO cuando settings_json es null o vacío', () => {
    expect(resolveInstitutionModules(null)).toEqual(DEFAULT_INSTITUTION_MODULES)
    expect(resolveInstitutionModules(undefined)).toEqual(DEFAULT_INSTITUTION_MODULES)
    expect(resolveInstitutionModules({})).toEqual(DEFAULT_INSTITUTION_MODULES)
    expect(resolveInstitutionModules({ seasonal_theme: 'christmas' })).toEqual(DEFAULT_INSTITUTION_MODULES)
  })

  it('aplica correctamente el perfil Clínica Alta Complejidad — Historia Clínica', () => {
    const preset = MODULE_PRESETS.clinical_history_enterprise
    const resolved = resolveInstitutionModules({ modules: preset.modules })

    expect(resolved.appointments).toBe(false)
    expect(resolved.circular1552).toBe(false)
    expect(resolved.whatsapp).toBe(false)
    expect(resolved.legal_templates).toBe(true)
    expect(resolved.conditional_forms).toBe(true)
    expect(resolved.clinical_history_audit).toBe(true)
    expect(resolved.hybrid_delivery).toBe(true)
    expect(resolved.internal_chat).toBe(true)
    expect(detectModulePreset(resolved)).toBe('clinical_history_enterprise')
  })

  it('mantiene internal_chat apagado por defecto en ODIECO y lo hereda activo en clínicas HC existentes', () => {
    expect(resolveInstitutionModules(null).internal_chat).toBe(false)
    expect(
      resolveInstitutionModules({
        modules: { appointments: false, clinical_history_audit: true },
      }).internal_chat
    ).toBe(true)
    expect(
      resolveInstitutionModules({
        modules: { clinical_history_audit: true, internal_chat: false },
      }).internal_chat
    ).toBe(false)
  })

  it('desactiva circular1552 automáticamente si appointments está desactivado', () => {
    const resolved = resolveInstitutionModules({
      modules: { appointments: false, circular1552: true },
    })
    expect(resolved.appointments).toBe(false)
    expect(resolved.circular1552).toBe(false)
  })

  it('detecta presets conocidos y retorna custom cuando hay combinación manual', () => {
    expect(detectModulePreset(DEFAULT_INSTITUTION_MODULES)).toBe('standard_ips')
    expect(detectModulePreset(MODULE_PRESETS.full_suite.modules)).toBe('full_suite')
    expect(
      detectModulePreset({
        ...DEFAULT_INSTITUTION_MODULES,
        hybrid_delivery: true,
      })
    ).toBe('custom')
  })

  it('valida y acota parámetros operativos de SLA y entrega híbrida', () => {
    expect(resolveModuleSettings(null)).toEqual(DEFAULT_MODULE_SETTINGS)
    expect(
      resolveModuleSettings({
        module_settings: {
          sla_alert_days: 0,
          hybrid_threshold_mb: 99,
          delivery_link_expiry_days: 30,
          radicado_prefix: ' odi- ',
          radicado_include_year: true,
          radicado_pad_length: 4,
        },
      })
    ).toEqual({
      sla_alert_days: 1,
      hybrid_threshold_mb: 20,
      delivery_link_expiry_days: 30,
      radicado_prefix: 'ODI',
      radicado_include_year: true,
      radicado_pad_length: 4,
    })
  })
})
