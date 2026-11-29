'use client'

import { useState, useEffect, type ReactNode } from 'react'
import {
  Building2,
  Sparkles,
  MapPin,
  MessageSquare,
  Wrench,
  Shield,
  ChevronRight,
} from 'lucide-react'

export type SettingsTabId =
  | 'branding'
  | 'portal'
  | 'operations'
  | 'channels'
  | 'maintenance'
  | 'account'

const VALID_TABS: SettingsTabId[] = [
  'branding',
  'portal',
  'operations',
  'channels',
  'maintenance',
  'account',
]

interface TabMeta {
  id: SettingsTabId
  label: string
  description: string
  icon: React.ElementType
  iconColor: string
}

const SETTINGS_TABS: TabMeta[] = [
  {
    id: 'branding',
    label: 'Identidad y Marca',
    description: 'Logo, colores, QR, contacto, REPS y política de datos',
    icon: Building2,
    iconColor: 'text-teal-600',
  },
  {
    id: 'portal',
    label: 'Experiencia del Portal',
    description: 'Anuncio de documentos y temas de temporada',
    icon: Sparkles,
    iconColor: 'text-amber-500',
  },
  {
    id: 'operations',
    label: 'Sedes y Plantillas',
    description: 'Sucursales para citas y plantillas de respuesta',
    icon: MapPin,
    iconColor: 'text-sky-600',
  },
  {
    id: 'channels',
    label: 'Canales y Correos',
    description: 'Conexión WhatsApp y consumo mensual de Brevo',
    icon: MessageSquare,
    iconColor: 'text-emerald-600',
  },
  {
    id: 'maintenance',
    label: 'Mantenimiento',
    description: 'Control de disponibilidad del portal de pacientes',
    icon: Wrench,
    iconColor: 'text-orange-600',
  },
  {
    id: 'account',
    label: 'Mi Cuenta y Seguridad',
    description: 'Perfil de acceso y cambio de contraseña',
    icon: Shield,
    iconColor: 'text-indigo-600',
  },
]

interface SettingsHubProps {
  initialTab?: SettingsTabId
  hasInstitution: boolean
  whatsappConnected: boolean
  emailUsagePercent: number
  maintenanceActive: boolean
  branchesCount: number
  templatesCount: number
  slots: Record<SettingsTabId, ReactNode>
}

export function SettingsHub({
  initialTab = 'branding',
  hasInstitution,
  whatsappConnected,
  emailUsagePercent,
  maintenanceActive,
  branchesCount,
  templatesCount,
  slots,
}: SettingsHubProps) {
  const defaultTab: SettingsTabId = hasInstitution ? initialTab : (initialTab === 'branding' || initialTab === 'portal' ? 'account' : initialTab)
  const [activeTab, setActiveTab] = useState<SettingsTabId>(defaultTab)

  // Sync from URL ?tab=... if present
  useEffect(() => {
    if (typeof window === 'undefined') return
    const param = new URLSearchParams(window.location.search).get('tab') as SettingsTabId | null
    if (param && VALID_TABS.includes(param)) {
      if (!hasInstitution && param === 'portal') return
      setActiveTab(param)
    }
  }, [hasInstitution])

  const handleSelectTab = (tabId: SettingsTabId) => {
    setActiveTab(tabId)
    if (typeof window !== 'undefined') {
      const url = new URL(window.location.href)
      url.searchParams.set('tab', tabId)
      window.history.replaceState({}, '', url.toString())
    }
  }

  const visibleTabs = SETTINGS_TABS.filter(tab => {
    // Super Admin sin institución asignada no tiene "Experiencia del Portal" de una institución específica
    if (!hasInstitution && tab.id === 'portal') return false
    return true
  })

  const currentMeta = visibleTabs.find(t => t.id === activeTab) || visibleTabs[0]
  const CurrentIcon = currentMeta.icon

  const renderBadge = (tabId: SettingsTabId, isActive: boolean) => {
    if (tabId === 'maintenance' && maintenanceActive) {
      return (
        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold bg-rose-100 text-rose-700 border border-rose-200 animate-pulse">
          Activo
        </span>
      )
    }
    if (tabId === 'channels') {
      return (
        <span
          className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-semibold border ${
            whatsappConnected
              ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
              : 'bg-amber-50 text-amber-700 border-amber-200'
          }`}
          title={`WhatsApp: ${whatsappConnected ? 'Conectado' : 'Desconectado'} · Brevo: ${emailUsagePercent}%`}
        >
          <span className={`w-1.5 h-1.5 rounded-full ${whatsappConnected ? 'bg-emerald-500' : 'bg-amber-500'}`} />
          {emailUsagePercent}%
        </span>
      )
    }
    if (tabId === 'operations' && (branchesCount > 0 || templatesCount > 0)) {
      return (
        <span
          className={`px-1.5 py-0.5 rounded-full text-[10px] font-bold ${
            isActive ? 'bg-teal-100 text-teal-800' : 'bg-slate-100 text-slate-500'
          }`}
        >
          {branchesCount + templatesCount}
        </span>
      )
    }
    return null
  }

  return (
    <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
      {/* ── Mobile Horizontal Pill Selector ─────────────────────────────────── */}
      <div className="lg:hidden flex items-center gap-2 overflow-x-auto pb-1 -mx-1 px-1">
        {visibleTabs.map(tab => {
          const Icon = tab.icon
          const isActive = activeTab === tab.id
          return (
            <button
              key={tab.id}
              type="button"
              onClick={() => handleSelectTab(tab.id)}
              className={`inline-flex items-center gap-2 px-3.5 py-2 rounded-xl text-xs font-semibold whitespace-nowrap border transition-all shrink-0 ${
                isActive
                  ? 'bg-teal-700 text-white border-teal-700 shadow-sm'
                  : 'bg-white text-slate-600 border-slate-200 hover:border-teal-300'
              }`}
            >
              <Icon className={`w-3.5 h-3.5 ${isActive ? 'text-white' : tab.iconColor}`} />
              <span>{tab.label}</span>
              {tab.id === 'maintenance' && maintenanceActive && (
                <span className="w-2 h-2 rounded-full bg-rose-400" />
              )}
            </button>
          )
        })}
      </div>

      {/* ── Desktop Sticky Left Navigation Panel ────────────────────────────── */}
      <aside className="hidden lg:block lg:col-span-3 sticky top-6">
        <div className="bg-white rounded-2xl border border-slate-200 shadow-sm p-2.5 space-y-1">
          <p className="px-3 pt-1.5 pb-2 text-[10px] font-bold uppercase tracking-[0.12em] text-slate-400">
            Secciones
          </p>
          {visibleTabs.map(tab => {
            const Icon = tab.icon
            const isActive = activeTab === tab.id
            const badge = renderBadge(tab.id, isActive)

            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => handleSelectTab(tab.id)}
                className={`w-full text-left rounded-xl px-3 py-2.5 transition-all flex items-start gap-3 border group ${
                  isActive
                    ? 'bg-teal-50/90 border-teal-200/90 shadow-2xs'
                    : 'bg-transparent border-transparent hover:bg-slate-50 hover:border-slate-100'
                }`}
              >
                <div
                  className={`w-8 h-8 rounded-lg flex items-center justify-center shrink-0 mt-0.5 transition-colors ${
                    isActive
                      ? 'bg-teal-600 text-white shadow-sm'
                      : 'bg-slate-100 text-slate-500 group-hover:bg-white group-hover:shadow-2xs'
                  }`}
                >
                  <Icon className={`w-4 h-4 ${isActive ? 'text-white' : tab.iconColor}`} />
                </div>

                <div className="min-w-0 flex-1">
                  <div className="flex items-center justify-between gap-1.5">
                    <span
                      className={`text-[13px] font-bold leading-snug truncate ${
                        isActive ? 'text-teal-950' : 'text-slate-700 group-hover:text-slate-900'
                      }`}
                    >
                      {tab.label}
                    </span>
                    {badge ?? (
                      isActive && <ChevronRight className="w-3.5 h-3.5 text-teal-600 shrink-0" />
                    )}
                  </div>
                  <p className="text-[11px] text-slate-400 leading-snug mt-0.5 line-clamp-2">
                    {tab.description}
                  </p>
                </div>
              </button>
            )
          })}
        </div>
      </aside>

      {/* ── Active Section Content Viewport ─────────────────────────────────── */}
      <div className="lg:col-span-9 space-y-6 animate-in fade-in duration-200" key={activeTab}>
        {/* Contextual Section Banner */}
        <div className="bg-white rounded-2xl border border-slate-200 shadow-sm px-6 py-4 flex items-center gap-3.5">
          <div className="w-10 h-10 rounded-xl bg-teal-50 border border-teal-100 flex items-center justify-center shrink-0">
            <CurrentIcon className={`w-5 h-5 ${currentMeta.iconColor}`} />
          </div>
          <div>
            <h2 className="text-lg font-bold text-slate-800 leading-tight">{currentMeta.label}</h2>
            <p className="text-xs text-slate-500 mt-0.5">{currentMeta.description}</p>
          </div>
        </div>

        {/* Rendered Slot for Active Tab */}
        <div className="space-y-6">
          {slots[activeTab]}
        </div>
      </div>
    </div>
  )
}
