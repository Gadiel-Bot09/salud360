'use client'

import { useState, useEffect } from 'react'
import { useRouter } from 'next/navigation'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { updateInstitutionModules } from '@/app/admin/institutions/actions'
import {
  MODULE_CATALOG,
  MODULE_PRESETS,
  detectModulePreset,
  type InstitutionModules,
  type InstitutionModuleSettings,
  type ModuleKey,
  type ModulePresetId,
} from '@/lib/modules'
import { formatCustomRadicado, sanitizeRadicadoPrefix, suggestRadicadoPrefix } from '@/lib/radicado'
import {
  SlidersHorizontal,
  X,
  Check,
  Loader2,
  ShieldCheck,
  Sparkles,
  FileCheck2,
  Settings2,
  Radio,
  AlertCircle,
} from 'lucide-react'

interface Props {
  institutionId: string
  institutionName: string
  initialModules: InstitutionModules
  initialSettings: InstitutionModuleSettings
}

const CATEGORY_META = [
  {
    id: 'operations' as const,
    title: 'Operación Base',
    icon: Settings2,
    color: 'text-teal-600',
  },
  {
    id: 'clinical_history' as const,
    title: 'Historia Clínica, Auditoría y Entrega Segura',
    icon: FileCheck2,
    color: 'text-purple-600',
  },
  {
    id: 'channels_reports' as const,
    title: 'Canales y Reportes Normativos',
    icon: Radio,
    color: 'text-sky-600',
  },
]

export function InstitutionModulesModal({
  institutionId,
  institutionName,
  initialModules,
  initialSettings,
}: Props) {
  const router = useRouter()
  const [open, setOpen] = useState(false)
  const [modules, setModules] = useState<InstitutionModules>(initialModules)
  const [settings, setSettings] = useState<InstitutionModuleSettings>(initialSettings)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [savedBanner, setSavedBanner] = useState(false)

  // Sync props when reopened
  useEffect(() => {
    if (open) {
      setModules(initialModules)
      setSettings(initialSettings)
      setError(null)
      setSavedBanner(false)
    }
  }, [open, initialModules, initialSettings])

  // Close on Escape
  useEffect(() => {
    if (!open) return
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !saving) setOpen(false)
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [open, saving])

  const activePreset = detectModulePreset(modules)

  const handleApplyPreset = (presetId: ModulePresetId) => {
    const preset = MODULE_PRESETS[presetId]
    setModules({ ...preset.modules })
    // Preservar configuración personalizada de radicado al cambiar de preset
    setSettings(prev => ({
      ...preset.settings,
      radicado_prefix: prev.radicado_prefix,
      radicado_include_year: prev.radicado_include_year,
      radicado_pad_length: prev.radicado_pad_length,
    }))
    setSavedBanner(false)
  }

  const handleToggle = (key: ModuleKey) => {
    setSavedBanner(false)
    setModules(prev => {
      const nextValue = !prev[key]
      const updated = { ...prev, [key]: nextValue }
      // Si se apaga Citas, Circular 1552 se apaga automáticamente
      if (key === 'appointments' && !nextValue) {
        updated.circular1552 = false
      }
      return updated
    })
  }

  const handleSave = async () => {
    setSaving(true)
    setError(null)
    const res = await updateInstitutionModules(institutionId, modules, settings)
    setSaving(false)

    if (!res.success) {
      setError(res.error || 'No se pudo guardar la configuración.')
      return
    }

    setSavedBanner(true)
    router.refresh()
    setTimeout(() => {
      setOpen(false)
    }, 650)
  }

  return (
    <>
      <Button
        type="button"
        variant="outline"
        size="sm"
        onClick={() => setOpen(true)}
        className="h-8 gap-1.5 text-xs font-semibold border-indigo-200 text-indigo-700 bg-indigo-50/60 hover:bg-indigo-100 hover:text-indigo-800"
      >
        <SlidersHorizontal className="w-3.5 h-3.5" />
        Módulos
      </Button>

      {open && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 backdrop-blur-sm p-4"
          onClick={() => !saving && setOpen(false)}
        >
          <div
            className="bg-white rounded-2xl shadow-2xl border border-slate-200 w-full max-w-3xl max-h-[90vh] flex flex-col overflow-hidden"
            onClick={e => e.stopPropagation()}
          >
            {/* Header */}
            <div className="px-6 py-4 bg-gradient-to-r from-slate-900 via-slate-800 to-indigo-950 text-white flex items-center justify-between gap-4">
              <div className="min-w-0">
                <div className="flex items-center gap-2 text-indigo-300 text-xs font-semibold uppercase tracking-wider">
                  <ShieldCheck className="w-3.5 h-3.5" />
                  Arquitectura Modular · Feature Flags
                </div>
                <h3 className="text-lg font-bold truncate mt-0.5">{institutionName}</h3>
                <p className="text-xs text-slate-300">
                  Los cambios solo aplican a esta institución sin afectar a las demás entidades.
                </p>
              </div>
              <button
                type="button"
                onClick={() => !saving && setOpen(false)}
                className="p-2 rounded-lg text-slate-300 hover:text-white hover:bg-white/10 transition-colors"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {/* Body */}
            <div className="flex-1 overflow-y-auto px-6 py-5 space-y-6">
              {/* Quick Presets */}
              <div className="space-y-2.5">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-bold text-slate-500 uppercase tracking-wider flex items-center gap-1.5">
                    <Sparkles className="w-3.5 h-3.5 text-amber-500" />
                    Perfiles Rápidos (1 clic)
                  </span>
                  {activePreset === 'custom' && (
                    <span className="text-[11px] font-semibold px-2.5 py-0.5 rounded-full bg-amber-50 text-amber-700 border border-amber-200">
                      Configuración personalizada
                    </span>
                  )}
                </div>

                <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                  {Object.values(MODULE_PRESETS).map(preset => {
                    const isSelected = activePreset === preset.id
                    return (
                      <button
                        key={preset.id}
                        type="button"
                        onClick={() => handleApplyPreset(preset.id)}
                        className={`text-left p-3.5 rounded-xl border transition-all ${
                          isSelected
                            ? 'border-indigo-600 bg-indigo-50/70 ring-2 ring-indigo-500/20 shadow-sm'
                            : 'border-slate-200 bg-slate-50/40 hover:border-slate-300 hover:bg-white'
                        }`}
                      >
                        <div className="flex items-start justify-between gap-2">
                          <span className="text-xs font-bold text-slate-800 leading-snug">
                            {preset.name}
                          </span>
                          {isSelected && (
                            <span className="w-5 h-5 rounded-full bg-indigo-600 text-white flex items-center justify-center shrink-0">
                              <Check className="w-3 h-3" />
                            </span>
                          )}
                        </div>
                        <p className="text-[11px] font-medium text-indigo-700 mt-1">{preset.tagline}</p>
                        <p className="text-[11px] text-slate-500 mt-1.5 leading-relaxed">
                          {preset.description}
                        </p>
                      </button>
                    )
                  })}
                </div>
              </div>

              {/* Module Switches by Category */}
              <div className="space-y-5">
                {CATEGORY_META.map(cat => {
                  const Icon = cat.icon
                  const items = MODULE_CATALOG.filter(m => m.category === cat.id)
                  return (
                    <div key={cat.id} className="space-y-2.5">
                      <h4 className="text-xs font-bold text-slate-600 uppercase tracking-wider flex items-center gap-1.5 border-b border-slate-100 pb-1.5">
                        <Icon className={`w-3.5 h-3.5 ${cat.color}`} />
                        {cat.title}
                      </h4>
                      <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5">
                        {items.map(mod => {
                          const enabled = modules[mod.key]
                          const disabledByDep = mod.key === 'circular1552' && !modules.appointments
                          return (
                            <button
                              key={mod.key}
                              type="button"
                              disabled={disabledByDep}
                              onClick={() => handleToggle(mod.key)}
                              className={`flex items-start justify-between gap-3 p-3.5 rounded-xl border text-left transition-all ${
                                disabledByDep
                                  ? 'border-slate-100 bg-slate-50 opacity-55 cursor-not-allowed'
                                  : enabled
                                  ? 'border-teal-300 bg-teal-50/40 hover:bg-teal-50/70'
                                  : 'border-slate-200 bg-white hover:bg-slate-50'
                              }`}
                            >
                              <div className="min-w-0">
                                <p className="text-sm font-semibold text-slate-800 leading-tight">
                                  {mod.label}
                                </p>
                                <p className="text-[11px] text-slate-500 mt-1 leading-relaxed">
                                  {mod.description}
                                </p>
                              </div>
                              {/* Toggle Pill */}
                              <div
                                className={`relative inline-flex h-5 w-9 shrink-0 items-center rounded-full transition-colors mt-0.5 ${
                                  enabled ? 'bg-teal-600' : 'bg-slate-300'
                                }`}
                              >
                                <span
                                  className={`inline-block h-3.5 w-3.5 transform rounded-full bg-white shadow transition-transform ${
                                    enabled ? 'translate-x-4' : 'translate-x-1'
                                  }`}
                                />
                              </div>
                            </button>
                          )
                        })}
                      </div>
                    </div>
                  )
                })}
              </div>

              {/* Operational Parameters */}
              <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-4 space-y-3">
                <h4 className="text-xs font-bold text-slate-600 uppercase tracking-wider">
                  Parámetros de SLA y Entrega Híbrida
                </h4>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                  <div className="space-y-1">
                    <Label className="text-xs font-semibold text-slate-700">
                      Alerta SLA (días)
                    </Label>
                    <Input
                      type="number"
                      min={1}
                      max={60}
                      value={settings.sla_alert_days}
                      onChange={e =>
                        setSettings(prev => ({
                          ...prev,
                          sla_alert_days: Math.max(1, Number(e.target.value) || 5),
                        }))
                      }
                      className="h-9 bg-white text-sm"
                    />
                    <p className="text-[10px] text-slate-500">Alerta de vencimiento sin gestión.</p>
                  </div>

                  <div className="space-y-1">
                    <Label className="text-xs font-semibold text-slate-700">
                      Umbral enlace MinIO (MB)
                    </Label>
                    <Input
                      type="number"
                      min={1}
                      max={20}
                      disabled={!modules.hybrid_delivery}
                      value={settings.hybrid_threshold_mb}
                      onChange={e =>
                        setSettings(prev => ({
                          ...prev,
                          hybrid_threshold_mb: Math.max(1, Number(e.target.value) || 8),
                        }))
                      }
                      className="h-9 bg-white text-sm disabled:opacity-50"
                    />
                    <p className="text-[10px] text-slate-500">
                      {'<'} umbral: adjunto · {'≥'} umbral: enlace seguro.
                    </p>
                  </div>

                  <div className="space-y-1">
                    <Label className="text-xs font-semibold text-slate-700">
                      Vigencia enlace (días)
                    </Label>
                    <Input
                      type="number"
                      min={1}
                      max={90}
                      disabled={!modules.hybrid_delivery}
                      value={settings.delivery_link_expiry_days}
                      onChange={e =>
                        setSettings(prev => ({
                          ...prev,
                          delivery_link_expiry_days: Math.max(1, Number(e.target.value) || 15),
                        }))
                      }
                      className="h-9 bg-white text-sm disabled:opacity-50"
                    />
                    <p className="text-[10px] text-slate-500">Expiración automática del enlace HC.</p>
                  </div>
                </div>

                {/* Custom Institutional Radicado Format */}
                <div className="pt-3 border-t border-slate-200 space-y-3">
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                    <div>
                      <h5 className="text-xs font-bold text-slate-700 uppercase tracking-wider">
                        Formato de Radicado Institucional (Consecutivo Automático)
                      </h5>
                      <p className="text-[11px] text-slate-500">
                        Solo aplica a solicitudes nuevas; las solicitudes históricas conservan su radicado intacto.
                      </p>
                    </div>
                    <div className="inline-flex items-center gap-1.5 bg-white border border-teal-200 rounded-lg px-2.5 py-1 text-xs shrink-0">
                      <span className="text-[10px] font-bold uppercase text-slate-400">Vista previa:</span>
                      <span className="font-mono font-extrabold text-teal-800">
                        {formatCustomRadicado({
                          prefix: settings.radicado_prefix,
                          sequenceNumber: 1,
                          year: new Date().getFullYear(),
                          includeYear: settings.radicado_include_year,
                          padLength: settings.radicado_pad_length,
                        })}
                      </span>
                      {settings.radicado_include_year && (
                        <span className="text-[10px] text-slate-400 font-mono">
                          → {new Date().getFullYear() + 1}:{' '}
                          {formatCustomRadicado({
                            prefix: settings.radicado_prefix,
                            sequenceNumber: 1,
                            year: new Date().getFullYear() + 1,
                            includeYear: true,
                            padLength: settings.radicado_pad_length,
                          })}
                        </span>
                      )}
                    </div>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                    <div className="space-y-1">
                      <div className="flex items-center justify-between">
                        <Label className="text-xs font-semibold text-slate-700">Prefijo (2–10 letras)</Label>
                        {!settings.radicado_prefix && (
                          <button
                            type="button"
                            onClick={() =>
                              setSettings(prev => ({
                                ...prev,
                                radicado_prefix: suggestRadicadoPrefix(institutionName),
                              }))
                            }
                            className="text-[10px] font-bold text-teal-700 hover:underline"
                          >
                            Sugerir ({suggestRadicadoPrefix(institutionName)})
                          </button>
                        )}
                      </div>
                      <Input
                        value={settings.radicado_prefix}
                        maxLength={10}
                        placeholder="Ej: ODI, TYF"
                        onChange={e =>
                          setSettings(prev => ({
                            ...prev,
                            radicado_prefix: sanitizeRadicadoPrefix(e.target.value),
                          }))
                        }
                        className="h-9 bg-white text-sm font-mono uppercase tracking-wider"
                      />
                      <p className="text-[10px] text-slate-500">Vacío usa prefijo estándar RAD.</p>
                    </div>

                    <div className="space-y-1">
                      <Label className="text-xs font-semibold text-slate-700">Dígitos del consecutivo</Label>
                      <select
                        value={settings.radicado_pad_length}
                        onChange={e =>
                          setSettings(prev => ({
                            ...prev,
                            radicado_pad_length: Number(e.target.value) || 4,
                          }))
                        }
                        className="flex h-9 w-full rounded-md border border-slate-200 bg-white px-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-teal-600"
                      >
                        <option value={4}>4 dígitos (0001)</option>
                        <option value={5}>5 dígitos (00001)</option>
                        <option value={3}>3 dígitos (001)</option>
                      </select>
                      <p className="text-[10px] text-slate-500">Crece automáticamente al pasar 9999.</p>
                    </div>

                    <div className="space-y-1 flex flex-col justify-center">
                      <label className="flex items-start gap-2 text-xs font-semibold text-slate-700 cursor-pointer pt-2">
                        <input
                          type="checkbox"
                          checked={settings.radicado_include_year}
                          onChange={e =>
                            setSettings(prev => ({
                              ...prev,
                              radicado_include_year: e.target.checked,
                            }))
                          }
                          className="mt-0.5"
                        />
                        <span>
                          Incluir año corto (26, 27…)
                          <span className="block text-[10px] font-normal text-slate-500">
                            Reinicia el consecutivo a 0001 automáticamente al iniciar cada año.
                          </span>
                        </span>
                      </label>
                    </div>
                  </div>
                </div>
              </div>

              {error && (
                <div className="flex items-center gap-2 text-sm text-red-700 bg-red-50 border border-red-200 rounded-xl px-4 py-2.5">
                  <AlertCircle className="w-4 h-4 shrink-0" />
                  <span>{error}</span>
                </div>
              )}

              {savedBanner && (
                <div className="flex items-center gap-2 text-sm text-emerald-800 bg-emerald-50 border border-emerald-200 rounded-xl px-4 py-2.5 font-medium">
                  <Check className="w-4 h-4 shrink-0" />
                  <span>¡Módulos actualizados correctamente para {institutionName}!</span>
                </div>
              )}
            </div>

            {/* Footer */}
            <div className="px-6 py-3.5 bg-slate-50 border-t border-slate-200 flex items-center justify-end gap-3">
              <Button
                type="button"
                variant="outline"
                disabled={saving}
                onClick={() => setOpen(false)}
              >
                Cancelar
              </Button>
              <Button
                type="button"
                disabled={saving}
                onClick={handleSave}
                className="bg-teal-600 hover:bg-teal-700 text-white gap-2"
              >
                {saving ? (
                  <>
                    <Loader2 className="w-4 h-4 animate-spin" />
                    Guardando...
                  </>
                ) : (
                  <>
                    <Check className="w-4 h-4" />
                    Guardar Módulos
                  </>
                )}
              </Button>
            </div>
          </div>
        </div>
      )}
    </>
  )
}
