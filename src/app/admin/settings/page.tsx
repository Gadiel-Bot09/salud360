import { createClient } from '@/lib/supabase/server'
import { createClient as createAdminClient } from '@supabase/supabase-js'
import {
  BrandingSection,
  PasswordSection,
  WhatsAppConnectionSection,
} from './settings-client'
import { headers } from 'next/headers'
import {
  getResponseTemplates,
  createResponseTemplate,
  updateResponseTemplate,
  deleteResponseTemplate,
} from './template-actions'
import { getAllInstitutionsMaintenance } from './actions'
import { TemplatesManager } from '@/components/admin/templates-manager'
import { BranchesManager } from '@/components/admin/branches-manager'
import { MaintenanceModeSection } from '@/components/admin/maintenance-mode-section'
import { getBranches } from '@/app/admin/requests/branches-actions'
import { SeasonalThemeManager } from '@/components/admin/seasonal-theme-manager'
import { PortalAnnouncementManager } from '@/components/admin/portal-announcement-manager'
import { SettingsHub, type SettingsTabId } from '@/components/admin/settings-hub'
import { resolveInstitutionModules } from '@/lib/modules'
import {
  Settings,
  FileText,
  Building2,
  Mail,
  CheckCircle2,
  XCircle,
  BarChart3,
  Sparkles,
  FileCheck,
} from 'lucide-react'

export const dynamic = 'force-dynamic'

const VALID_TABS: SettingsTabId[] = ['branding', 'portal', 'operations', 'channels', 'maintenance', 'account']

export default async function SettingsPage({
  searchParams,
}: {
  searchParams?: { tab?: string }
}) {
  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()

  const { data: userProfile } = await supabase
    .from('users')
    .select('full_name, role_id, institution_id, roles(name)')
    .eq('id', user?.id ?? '')
    .single()

  const supabaseAdmin = createAdminClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.SUPABASE_SERVICE_ROLE_KEY!
  )

  let institution: any = null
  if (userProfile?.institution_id) {
    const { data } = await supabaseAdmin
      .from('institutions')
      .select('id, name, slug, logo_url, colors, tagline, description, address, phone, contact_email, website, privacy_policy, evolution_connected, evolution_instance_name, codigo_prestador, settings_json, portal_maintenance, maintenance_message')
      .eq('id', userProfile.institution_id)
      .single()
    institution = data
  }

  const instModules = resolveInstitutionModules(institution?.settings_json)

  // ── Check REAL Evolution state at server render time ──────────────────────
  let initialEvolutionConnected = institution?.evolution_connected ?? false
  if (instModules.whatsapp && institution?.evolution_instance_name && !initialEvolutionConnected) {
    try {
      const EVO_URL = process.env.EVOLUTION_API_URL
      const EVO_KEY = process.env.EVOLUTION_API_KEY
      if (EVO_URL && EVO_KEY) {
        const evoRes = await fetch(
          `${EVO_URL}/instance/connectionState/${institution.evolution_instance_name}`,
          { method: 'GET', headers: { apikey: EVO_KEY } }
        )
        if (evoRes.ok) {
          const evoData = await evoRes.json()
          const state   = (evoData?.instance?.state ?? evoData?.state ?? '').toLowerCase()
          if (state === 'open') {
            initialEvolutionConnected = true
            await supabaseAdmin
              .from('institutions')
              .update({ evolution_connected: true })
              .eq('id', institution.id)
          }
        }
      }
    } catch { /* silent — client will retry */ }
  }

  const headersList = await headers()
  const host = headersList.get('host') || 'salud360.sinuhub.com'
  const proto = process.env.NODE_ENV === 'production' ? 'https' : 'http'
  const siteUrl = `${proto}://${host}`

  const roleName = (userProfile as any)?.roles?.name ?? 'Gestor'
  const userName = (userProfile as any)?.full_name || null
  const userEmail = user?.email ?? ''
  const isSuper  = roleName === 'Super Admin'

  // Parallel server fetches
  const now = new Date()
  const monthStart = new Date(now.getFullYear(), now.getMonth(), 1)
  const todayStart = new Date()
  todayStart.setHours(0, 0, 0, 0)

  const [templates, branches, allInstitutionsMaintenance, monthStatsRes, todayStatsRes] = await Promise.all([
    getResponseTemplates(),
    getBranches(),
    isSuper ? getAllInstitutionsMaintenance() : Promise.resolve([]),
    supabaseAdmin.from('email_logs').select('status, template_name, sent_at').gte('sent_at', monthStart.toISOString()),
    supabaseAdmin.from('email_logs').select('status').gte('sent_at', todayStart.toISOString()),
  ])

  const monthStats = monthStatsRes.data
  const todayStats = todayStatsRes.data

  const monthlyLimit = 5000
  const totalMonth   = monthStats?.length ?? 0
  const sentMonth    = monthStats?.filter(e => e.status === 'sent').length ?? 0
  const errorsMonth  = monthStats?.filter(e => e.status === 'error').length ?? 0
  const totalToday   = todayStats?.length ?? 0
  const remaining    = Math.max(0, monthlyLimit - totalMonth)
  const usagePercent = Math.round((totalMonth / monthlyLimit) * 100)
  const monthName    = now.toLocaleDateString('es-CO', { month: 'long', year: 'numeric' })

  const templateCounts: Record<string, number> = {}
  monthStats?.forEach(e => {
    if (e.status === 'sent') {
      templateCounts[e.template_name] = (templateCounts[e.template_name] ?? 0) + 1
    }
  })

  const templateLabels: Record<string, string> = {
    solicitud_recibida:   'Solicitud recibida',
    actualizacion_estado: 'Actualización de estado',
    confirmacion_cita:    'Confirmación de cita',
    recordatorio_cita:    'Recordatorio de cita',
    cancelacion_cita:     'Cancelación de cita',
    reprogramacion_cita:  'Reprogramación de cita',
    bienvenida_admin:     'Bienvenida administrador',
    generic:              'Genérico',
  }

  const barColor  = usagePercent >= 90 ? 'bg-red-500'   : usagePercent >= 70 ? 'bg-amber-500' : 'bg-teal-500'
  const textColor = usagePercent >= 90 ? 'text-red-600' : usagePercent >= 70 ? 'text-amber-600' : 'text-teal-600'

  const maintenanceActive = isSuper
    ? allInstitutionsMaintenance.some((i: any) => i.portal_maintenance)
    : Boolean(institution?.portal_maintenance)

  const requestedTab = searchParams?.tab as SettingsTabId | undefined
  const initialTab: SettingsTabId = requestedTab && VALID_TABS.includes(requestedTab)
    ? requestedTab
    : (institution ? 'branding' : 'account')

  // ── 6 Organized Category Slots ──────────────────────────────────────────────
  const brandingSlot = institution ? (
    <BrandingSection institution={institution} siteUrl={siteUrl} />
  ) : (
    <section className="bg-white rounded-2xl border border-slate-200 shadow-sm p-10 text-center">
      <Building2 className="h-12 w-12 text-slate-300 mx-auto mb-3" />
      <h3 className="font-semibold text-slate-700 text-base">Sin Institución Asignada</h3>
      <p className="text-slate-400 text-sm mt-1 max-w-md mx-auto">
        Tu perfil de Super Admin opera a nivel global. Para configurar la identidad visual de una clínica específica, ingresa al módulo de <strong>Instituciones</strong>.
      </p>
    </section>
  )

  const portalSlot = institution ? (
    <>
      {/* Anuncio de documentos en el Portal */}
      <section className="bg-white rounded-2xl border border-slate-200 shadow-sm overflow-hidden">
        <div className="flex items-center gap-3 px-6 py-4 border-b border-slate-100 bg-slate-50">
          <FileCheck className="w-5 h-5 text-teal-600" />
          <div>
            <h3 className="font-semibold text-slate-800">Anuncio de Documentos en el Portal de Pacientes</h3>
            <p className="text-xs text-slate-500">
              Configura el aviso superior y la ventana modal con los documentos requeridos antes de radicar.
            </p>
          </div>
        </div>
        <div className="p-6">
          <PortalAnnouncementManager
            institutionId={institution.id}
            initialData={institution?.settings_json?.portal_announcement}
            primaryColor={institution.colors?.primary || '#0f766e'}
            secondaryColor={institution.colors?.secondary || '#134e4a'}
            institutionSlug={institution.slug}
          />
        </div>
      </section>

      {/* Temas de Temporada */}
      <section className="bg-white rounded-2xl border border-slate-200 shadow-sm overflow-hidden">
        <div className="flex items-center gap-3 px-6 py-4 border-b border-slate-100 bg-slate-50">
          <Sparkles className="w-5 h-5 text-amber-500" />
          <div>
            <h3 className="font-semibold text-slate-800">Temas de Temporada (Halloween &amp; Navidad)</h3>
            <p className="text-xs text-slate-500">
              Activa o programa decoraciones sutiles en el panel administrativo durante las festividades del año.
            </p>
          </div>
        </div>
        <div className="p-6">
          <SeasonalThemeManager
            institutionId={institution.id}
            initialSetting={institution?.settings_json?.seasonal_theme || 'auto'}
          />
        </div>
      </section>
    </>
  ) : null

  const operationsSlot = (
    <>
      {/* Sedes / Sucursales */}
      <section className="bg-white rounded-2xl border border-slate-200 shadow-sm overflow-hidden">
        <div className="flex items-center gap-3 px-6 py-4 border-b border-slate-100 bg-slate-50">
          <Building2 className="w-5 h-5 text-teal-600" />
          <div>
            <h3 className="font-semibold text-slate-800">Sedes / Sucursales</h3>
            <p className="text-xs text-slate-500">
              Registra las sedes físicas de tu institución para seleccionarlas al asignar citas médicas.
            </p>
          </div>
        </div>
        <div className="p-6">
          <BranchesManager initialBranches={branches} />
        </div>
      </section>

      {/* Plantillas de Respuesta */}
      <section className="bg-white rounded-2xl border border-slate-200 shadow-sm overflow-hidden">
        <div className="flex items-center gap-3 px-6 py-4 border-b border-slate-100 bg-slate-50">
          <FileText className="w-5 h-5 text-teal-600" />
          <div>
            <h3 className="font-semibold text-slate-800">Plantillas de Respuesta Rápida</h3>
            <p className="text-xs text-slate-500">
              Crea textos predefinidos con variables automáticas para agilizar la respuesta a los pacientes.
            </p>
          </div>
        </div>
        <div className="p-6">
          <TemplatesManager
            templates={templates}
            onCreate={createResponseTemplate}
            onUpdate={updateResponseTemplate}
            onDelete={deleteResponseTemplate}
          />
        </div>
      </section>
    </>
  )

  const channelsSlot = (
    <>
      {/* Conexión WhatsApp (solo si el módulo WhatsApp está activo para la institución) */}
      {institution && instModules.whatsapp && (
        <WhatsAppConnectionSection
          institution={institution}
          initialConnected={initialEvolutionConnected}
        />
      )}

      {/* Monitor de Correos — Brevo Starter */}
      <section className="bg-white rounded-2xl border border-slate-200 shadow-sm overflow-hidden">
        <div className="flex items-center gap-3 px-6 py-4 border-b border-slate-100 bg-slate-50">
          <Mail className="w-5 h-5 text-teal-600" />
          <div>
            <h3 className="font-semibold text-slate-800">Monitor de Correos — Brevo Starter</h3>
            <p className="text-xs text-slate-500">
              Consumo mensual · <span className="capitalize font-medium text-slate-600">{monthName}</span> · Límite: 5,000 correos/mes.
            </p>
          </div>
        </div>

        <div className="p-6 space-y-6">
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-4">
            <div className="bg-slate-50 rounded-xl p-4 text-center border border-slate-100">
              <p className="text-3xl font-black text-slate-800">{sentMonth}</p>
              <p className="text-xs text-slate-500 mt-1 font-medium">Enviados este mes</p>
            </div>
            <div className="bg-blue-50 rounded-xl p-4 text-center border border-blue-100">
              <p className="text-3xl font-black text-blue-700">{totalToday}</p>
              <p className="text-xs text-blue-600 mt-1 font-medium">Enviados hoy</p>
            </div>
            <div className="bg-teal-50 rounded-xl p-4 text-center border border-teal-100">
              <div className="flex items-center justify-center gap-1.5 mb-1">
                <CheckCircle2 className="w-4 h-4 text-teal-600" />
                <p className="text-3xl font-black text-teal-700">{sentMonth}</p>
              </div>
              <p className="text-xs text-teal-600 font-medium">Exitosos mes</p>
            </div>
            <div className={`rounded-xl p-4 text-center border ${errorsMonth > 0 ? 'bg-red-50 border-red-100' : 'bg-slate-50 border-slate-100'}`}>
              <div className="flex items-center justify-center gap-1.5 mb-1">
                <XCircle className={`w-4 h-4 ${errorsMonth > 0 ? 'text-red-500' : 'text-slate-400'}`} />
                <p className={`text-3xl font-black ${errorsMonth > 0 ? 'text-red-600' : 'text-slate-400'}`}>{errorsMonth}</p>
              </div>
              <p className={`text-xs font-medium ${errorsMonth > 0 ? 'text-red-500' : 'text-slate-400'}`}>Con error</p>
            </div>
          </div>

          <div className="space-y-2">
            <div className="flex justify-between items-center">
              <p className="text-sm font-semibold text-slate-700">Uso del límite mensual</p>
              <p className={`text-sm font-bold ${textColor}`}>{totalMonth.toLocaleString()} / {monthlyLimit.toLocaleString()} ({usagePercent}%)</p>
            </div>
            <div className="w-full bg-slate-100 rounded-full h-3 overflow-hidden">
              <div
                className={`h-3 rounded-full transition-all duration-500 ${barColor}`}
                style={{ width: `${Math.min(usagePercent, 100)}%` }}
              />
            </div>
            <div className="flex justify-between items-center">
              <p className="text-xs text-slate-400">{remaining.toLocaleString()} correos restantes este mes</p>
              <p className="text-xs text-slate-400">Renovación el 10 de cada mes</p>
            </div>
            {usagePercent >= 90 && (
              <p className="text-xs text-red-600 font-semibold">⚠️ Atención: estás cerca del límite mensual de Brevo. Considera subir al siguiente plan.</p>
            )}
            {usagePercent >= 70 && usagePercent < 90 && (
              <p className="text-xs text-amber-600 font-semibold">⚡ Más del 70% del límite mensual consumido.</p>
            )}
          </div>

          {Object.keys(templateCounts).length > 0 && (
            <div className="space-y-2">
              <div className="flex items-center gap-2 mb-3">
                <BarChart3 className="w-4 h-4 text-slate-500" />
                <p className="text-sm font-semibold text-slate-700">Desglose por tipo — este mes</p>
              </div>
              <div className="space-y-2">
                {Object.entries(templateCounts)
                  .sort(([, a], [, b]) => b - a)
                  .map(([key, count]) => {
                    const pct = sentMonth > 0 ? Math.round((count / sentMonth) * 100) : 0
                    return (
                      <div key={key} className="flex items-center gap-3">
                        <p className="text-xs text-slate-600 w-44 shrink-0">{templateLabels[key] ?? key}</p>
                        <div className="flex-1 bg-slate-100 rounded-full h-2 overflow-hidden">
                          <div className="h-2 rounded-full bg-teal-400" style={{ width: `${pct}%` }} />
                        </div>
                        <p className="text-xs font-bold text-slate-700 w-8 text-right">{count}</p>
                      </div>
                    )
                  })}
              </div>
            </div>
          )}

          {totalMonth === 0 && (
            <div className="text-center py-4 text-slate-400">
              <Mail className="w-8 h-8 mx-auto mb-2 opacity-40" />
              <p className="text-sm">No se han enviado correos este mes todavía.</p>
            </div>
          )}
        </div>
      </section>
    </>
  )

  const maintenanceSlot = (
    <MaintenanceModeSection
      isSuper={isSuper}
      institution={institution ? {
        id: institution.id,
        name: institution.name,
        portal_maintenance: institution.portal_maintenance ?? false,
        maintenance_message: institution.maintenance_message ?? null,
      } : null}
      allInstitutions={allInstitutionsMaintenance.map((i: any) => ({
        id: i.id,
        name: i.name,
        slug: i.slug,
        portal_maintenance: i.portal_maintenance ?? false,
        maintenance_message: i.maintenance_message ?? null,
      }))}
    />
  )

  const accountSlot = (
    <>
      <section className="bg-white rounded-2xl border border-slate-200 shadow-sm p-6 flex items-center gap-5">
        <div className="w-14 h-14 rounded-2xl bg-gradient-to-br from-teal-500 to-emerald-700 flex items-center justify-center text-white text-xl font-bold shrink-0 shadow-md shadow-teal-600/20">
          {(userName || userEmail || 'U').charAt(0).toUpperCase()}
        </div>
        <div className="min-w-0">
          {userName && <p className="font-bold text-slate-800 text-base truncate">{userName}</p>}
          <p className="text-sm text-slate-500 truncate">{userEmail}</p>
          <span className={`inline-block mt-1.5 px-2.5 py-0.5 rounded-full text-xs font-semibold ${isSuper ? 'bg-indigo-100 text-indigo-700' : 'bg-teal-100 text-teal-700'}`}>
            {roleName}
          </span>
        </div>
      </section>
      <PasswordSection />
    </>
  )

  return (
    <div className="p-6 md:p-8 max-w-[1400px] mx-auto space-y-6">
      {/* Single Clean Page Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="flex items-center gap-3">
          <div className="w-12 h-12 bg-gradient-to-br from-teal-600 to-teal-800 rounded-2xl flex items-center justify-center shadow-lg shadow-teal-600/25">
            <Settings className="w-6 h-6 text-white" />
          </div>
          <div>
            <h1 className="text-2xl md:text-3xl font-bold text-slate-800 tracking-tight">Configuración</h1>
            <p className="text-slate-500 text-sm mt-0.5">
              Centro de control organizado para tu institución, portal, canales y seguridad.
            </p>
          </div>
        </div>
      </div>

      {/* Modular 2-Column Settings Hub */}
      <SettingsHub
        initialTab={initialTab}
        hasInstitution={Boolean(institution)}
        whatsappConnected={initialEvolutionConnected}
        emailUsagePercent={usagePercent}
        maintenanceActive={maintenanceActive}
        branchesCount={branches.length}
        templatesCount={templates.length}
        slots={{
          branding:    brandingSlot,
          portal:      portalSlot,
          operations:  operationsSlot,
          channels:    channelsSlot,
          maintenance: maintenanceSlot,
          account:     accountSlot,
        }}
      />
    </div>
  )
}
