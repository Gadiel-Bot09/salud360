import { createClient } from '@/lib/supabase/server'
import { createClient as createAdminClient } from '@supabase/supabase-js'
import { redirect } from 'next/navigation'
import { getCurrentInstitutionModuleContext } from '@/lib/modules-server'
import { ModuleDisabledState } from '@/components/admin/module-disabled-state'
import { getChatBootstrapData } from '@/app/admin/chat/actions'
import { InternalChatWorkspace } from '@/components/admin/internal-chat-workspace'

export const dynamic = 'force-dynamic'

export default async function InternalChatPage({
  searchParams,
}: {
  searchParams?: { inst?: string }
}) {
  const sb = await createClient()
  const { data: { user } } = await sb.auth.getUser()
  if (!user) redirect('/login')

  const moduleCtx = await getCurrentInstitutionModuleContext()

  if (!moduleCtx.modules.internal_chat) {
    return (
      <ModuleDisabledState
        moduleName="Chat Interno del Equipo"
        description="Este módulo de mensajería privada en tiempo real no está activado para tu institución."
        isSuperAdmin={moduleCtx.isSuperAdmin}
      />
    )
  }

  let scopeInstitutionId = moduleCtx.institutionId
  let scopeInstitutionName = moduleCtx.institutionName

  if (moduleCtx.isGlobalSuperAdmin) {
    const admin = createAdminClient(
      process.env.NEXT_PUBLIC_SUPABASE_URL!,
      process.env.SUPABASE_SERVICE_ROLE_KEY!
    )
    const { data: institutions } = await admin
      .from('institutions')
      .select('id, name')
      .order('name')

    const selected = (institutions || []).find((i: any) => i.id === searchParams?.inst) || (institutions || [])[0]
    scopeInstitutionId = selected?.id || null
    scopeInstitutionName = selected?.name || 'Equipo Global'
  }

  const bootstrap = await getChatBootstrapData(scopeInstitutionId)

  if (bootstrap.migrationMissing) {
    return (
      <div className="p-6 md:p-8 max-w-3xl mx-auto">
        <div className="rounded-2xl border border-amber-200 bg-amber-50 p-6 space-y-2 text-amber-950">
          <h2 className="text-base font-bold">Migración SQL de Chat Interno pendiente</h2>
          <p className="text-sm leading-relaxed">
            Para activar el Chat Interno en tiempo real con privacidad RLS, ejecuta el script aditivo{' '}
            <code className="bg-white px-1.5 py-0.5 rounded border border-amber-200 font-mono text-xs">
              supabase/migrations/20261209_internal_chat.sql
            </code>{' '}
            en la base de datos de esta clínica.
          </p>
        </div>
      </div>
    )
  }

  if (!bootstrap.success || !bootstrap.currentUser) {
    return (
      <div className="p-8 text-center text-slate-500 text-sm">
        {bootstrap.error || 'No se pudo inicializar el chat interno.'}
      </div>
    )
  }

  return (
    <InternalChatWorkspace
      initialUser={bootstrap.currentUser}
      initialPeers={bootstrap.peers || []}
      initialChannels={bootstrap.channels || []}
      scopeInstitutionId={scopeInstitutionId}
      institutionName={scopeInstitutionName}
    />
  )
}
