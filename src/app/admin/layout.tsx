import { ReactNode } from 'react'
import { createClient } from '@/lib/supabase/server'
import { redirect } from 'next/navigation'
import { Toaster } from '@/components/ui/toaster'
import { getPendingAppointmentsCountToday } from '@/app/admin/appointments/actions'
import { AdminSidebar } from '@/components/admin/admin-sidebar'
import { WelcomeNotifier } from '@/components/admin/welcome-notifier'
import { WhatsAppConnectionGuard } from '@/components/admin/whatsapp-connection-guard'
import { getSeasonalConfig } from '@/lib/seasonal-theme'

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

    const pendingAppointmentsCount = hasPerm('appointments.view') ? await getPendingAppointmentsCountToday() : 0

    // Seasonal Theme resolution (Halloween / Christmas / Auto / Disabled)
    const inst = profile?.institutions as any
    const seasonalSetting = inst?.settings_json?.seasonal_theme || 'auto'
    const seasonal = getSeasonalConfig(seasonalSetting)
    const institutionId: string | null = profile?.institution_id || inst?.id || null
    const institutionName: string | null = inst?.name || null
    const evolutionInstanceName: string | null = inst?.evolution_instance_name || null
    const evolutionConnected: boolean = Boolean(inst?.evolution_connected && evolutionInstanceName)

    return (
        <div className="flex h-screen overflow-hidden bg-slate-50">
            {/* Modern Interactive Sidebar */}
            <AdminSidebar
                permissions={{
                    requestsView:       hasPerm('requests.view'),
                    appointmentsView:   hasPerm('appointments.view'),
                    reportsView:        hasPerm('reports.view'),
                    whatsappLogsView:   hasPerm('whatsapp_logs.view'),
                    whatsappManage:     hasPerm('whatsapp.manage'),
                    formsManage:        hasPerm('forms.manage'),
                    templatesManage:    hasPerm('templates.manage'),
                    usersManage:        hasPerm('users.manage'),
                    rolesManage:        hasPerm('roles.manage'),
                    institutionsManage: isSuperAdmin,
                    settingsManage:     hasPerm('settings.manage'),
                }}
                pendingAppointmentsCount={pendingAppointmentsCount}
                seasonalTheme={seasonal.activeTheme}
                institutionName={institutionName}
                isSuperAdmin={isSuperAdmin}
                whatsappDisconnected={Boolean(institutionId && !evolutionConnected)}
                user={{
                    email: user.email || 'usuario@salud360.com',
                    name: profile?.full_name || (user.user_metadata as any)?.full_name || null,
                    roleName,
                }}
            />

            {/* Main Content */}
            <main className="flex-1 overflow-y-auto w-full flex flex-col">
                <WhatsAppConnectionGuard
                    institutionId={institutionId}
                    institutionName={institutionName}
                    instanceName={evolutionInstanceName}
                    initialConnected={evolutionConnected}
                    canManageWhatsApp={hasPerm('whatsapp.manage')}
                    canManageSettings={hasPerm('settings.manage')}
                />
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
