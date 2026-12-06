import { ReactNode } from 'react'
import { createClient } from '@/lib/supabase/server'
import { redirect } from 'next/navigation'
import { Toaster } from '@/components/ui/toaster'
import { getPendingAppointmentsCountToday } from '@/app/admin/appointments/actions'
import { AdminSidebar } from '@/components/admin/admin-sidebar'
import { WelcomeNotifier } from '@/components/admin/welcome-notifier'
import { WhatsAppConnectionGuard } from '@/components/admin/whatsapp-connection-guard'
import { getSeasonalConfig } from '@/lib/seasonal-theme'
import { resolveInstitutionModules } from '@/lib/modules'

export default async function AdminLayout({ children }: { children: ReactNode }) {
    const supabase = await createClient()
    const { data: { user } } = await supabase.auth.getUser()

    if (!user) {
        redirect('/login')
    }

    const { data: userProfile } = await supabase
        .from('users')
        .select('full_name, role_id, institution_id, roles(name, permissions, is_system), institutions(id, name, settings_json, evolution_connected, evolution_instance_name)')
        .eq('id', user.id)
        .single()
    const profile = userProfile as any
    const roleName = profile?.roles?.name || ''
    const permissions = (profile?.roles?.permissions as string[]) || []
    const isSuperAdmin = roleName === 'Super Admin'
    const hasPerm = (p: string) => isSuperAdmin || permissions.includes('*') || permissions.includes(p)

    // Seasonal Theme & Institution Feature Flags resolution
    const inst = profile?.institutions as any
    const seasonalSetting = inst?.settings_json?.seasonal_theme || 'auto'
    const seasonal = getSeasonalConfig(seasonalSetting)
    const institutionId: string | null = profile?.institution_id || inst?.id || null
    const institutionName: string | null = inst?.name || null
    const isGlobalSuperAdmin = isSuperAdmin && !institutionId
    const modules = isGlobalSuperAdmin
        ? {
            appointments: true,
            whatsapp: true,
            circular1552: true,
            legal_templates: true,
            conditional_forms: true,
            clinical_history_audit: true,
            hybrid_delivery: true,
            presencial_channel: true,
        }
        : resolveInstitutionModules(inst?.settings_json)

    const pendingAppointmentsCount =
        hasPerm('appointments.view') && modules.appointments
            ? await getPendingAppointmentsCountToday()
            : 0

    // Conteo ligero de auditorías pendientes solo cuando el módulo clinical_history_audit está activo (0 consultas para ODIECO)
    const canViewAudit =
        modules.clinical_history_audit &&
        (hasPerm('requests.view') || hasPerm('audit.assign') || hasPerm('audit.decide') || hasPerm('documental.deliver') || roleName === 'Auditor')

    let pendingAuditCount = 0
    if (canViewAudit && institutionId) {
        try {
            const { count } = await supabase
                .from('requests')
                .select('id', { count: 'exact', head: true })
                .eq('institution_id', institutionId)
                .eq('audit_status', 'in_audit')
            pendingAuditCount = count || 0
        } catch { /* columna aún no migrada en BD legacy */ }
    }

    const evolutionInstanceName: string | null = inst?.evolution_instance_name || null
    const evolutionConnected: boolean = Boolean(inst?.evolution_connected && evolutionInstanceName)

    return (
        <div className="flex h-screen overflow-hidden bg-slate-50">
            {/* Modern Interactive Sidebar */}
            <AdminSidebar
                permissions={{
                    requestsView:       hasPerm('requests.view'),
                    clinicalAuditView:  canViewAudit,
                    appointmentsView:   hasPerm('appointments.view') && modules.appointments,
                    reportsView:        hasPerm('reports.view'),
                    whatsappLogsView:   hasPerm('whatsapp_logs.view') && modules.whatsapp,
                    whatsappManage:     hasPerm('whatsapp.manage') && modules.whatsapp,
                    formsManage:        hasPerm('forms.manage'),
                    templatesManage:    hasPerm('templates.manage') && modules.legal_templates,
                    usersManage:        hasPerm('users.manage'),
                    rolesManage:        hasPerm('roles.manage'),
                    institutionsManage: isSuperAdmin,
                    settingsManage:     hasPerm('settings.manage'),
                }}
                pendingAppointmentsCount={pendingAppointmentsCount}
                pendingAuditCount={pendingAuditCount}
                seasonalTheme={seasonal.activeTheme}
                institutionName={institutionName}
                isSuperAdmin={isSuperAdmin}
                whatsappDisconnected={Boolean(modules.whatsapp && institutionId && !evolutionConnected)}
                user={{
                    email: user.email || 'usuario@salud360.com',
                    name: profile?.full_name || (user.user_metadata as any)?.full_name || null,
                    roleName,
                }}
            />

            {/* Main Content */}
            <main className="flex-1 overflow-y-auto w-full flex flex-col">
                {modules.whatsapp && (
                    <WhatsAppConnectionGuard
                        institutionId={institutionId}
                        institutionName={institutionName}
                        instanceName={evolutionInstanceName}
                        initialConnected={evolutionConnected}
                        canManageWhatsApp={hasPerm('whatsapp.manage')}
                        canManageSettings={hasPerm('settings.manage')}
                    />
                )}
                <div className="flex-1">
                    {children}
                </div>
                <WelcomeNotifier
                    fullName={profile?.full_name || (user.user_metadata as any)?.full_name || null}
                    email={user.email}
                    seasonalTheme={seasonal.activeTheme}
                />
                <Toaster />
            </main>
        </div>
    )
}
