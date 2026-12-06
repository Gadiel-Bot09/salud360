import { createClient } from '@/lib/supabase/server'
import { createClient as createAdminClient } from '@supabase/supabase-js'
import { redirect } from 'next/navigation'
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from '@/components/ui/card'
import { Button } from '@/components/ui/button'
import { FileText, Plus, Settings, Building2, Trash2, Zap, FileCheck2 } from 'lucide-react'
import Link from 'next/link'
import { resolveInstitutionModules } from '@/lib/modules'
import { ModuleDisabledState } from '@/components/admin/module-disabled-state'
import { deleteLegalTemplate } from './[id]/actions'

export const dynamic = 'force-dynamic'

export default async function TemplatesPage({
  searchParams,
}: {
  searchParams?: { inst?: string }
}) {
  const supabase = await createClient()

  const { data: { user } } = await supabase.auth.getUser()
  if (!user) redirect('/login')

  const { data: userProfile } = await supabase
    .from('users')
    .select('role_id, institution_id, roles(name, permissions), institutions(settings_json)')
    .eq('id', user.id)
    .single()

  const profile = userProfile as any
  const perms: string[] = profile?.roles?.permissions || []
  const isSuperAdmin = profile?.roles?.name === 'Super Admin'

  if (!isSuperAdmin && !perms.includes('templates.manage') && !perms.includes('*')) {
    redirect('/admin/dashboard')
  }

  const supabaseAdmin = createAdminClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.SUPABASE_SERVICE_ROLE_KEY!
  )

  // Contexto institucional (Super Admin puede elegir cualquier clínica)
  const institutions = isSuperAdmin
    ? (await supabaseAdmin.from('institutions').select('id, name, settings_json').order('name')).data || []
    : []

  const activeInstitutionId: string | null = isSuperAdmin
    ? (searchParams?.inst || profile?.institution_id || institutions[0]?.id || null)
    : (profile?.institution_id || null)

  // Si el usuario pertenece a una institución con el módulo apagado, bloquear
  if (!isSuperAdmin && profile?.institution_id) {
    const instModules = resolveInstitutionModules(profile?.institutions?.settings_json)
    if (!instModules.legal_templates) {
      return (
        <ModuleDisabledState
          moduleName="Plantillas Legales"
          description="El módulo de Plantillas Legales no está activado para esta institución."
          isSuperAdmin={false}
        />
      )
    }
  }

  const { data: templates } = activeInstitutionId
    ? await supabaseAdmin
        .from('legal_templates')
        .select('id, name, template_type, trigger_condition, docx_url, updated_at, form_templates(name)')
        .eq('institution_id', activeInstitutionId)
        .order('created_at', { ascending: false })
    : { data: [] as any[] }

  const instQuery = isSuperAdmin && activeInstitutionId ? `?inst=${activeInstitutionId}` : ''

  return (
    <div className="p-6 md:p-8 max-w-6xl mx-auto space-y-6">
      <div className="flex flex-col md:flex-row md:items-end justify-between gap-4">
        <div>
          <h1 className="text-3xl font-bold text-slate-800 flex items-center gap-2">
            <FileText className="h-8 w-8 text-indigo-600" />
            Plantillas Legales y Formatos Oficiales
          </h1>
          <p className="text-slate-500 mt-1">
            Genera automáticamente documentos oficiales en <strong>PDF firmado</strong> o <strong>Word (.docx)</strong> almacenados en MinIO al momento de la radicación.
          </p>
        </div>

        <div className="flex flex-wrap items-end gap-3">
          {isSuperAdmin && institutions.length > 0 && (
            <div className="bg-white p-2.5 border border-slate-200 rounded-xl shadow-sm space-y-1">
              <label className="text-[10px] font-bold uppercase tracking-wider text-slate-500 flex items-center gap-1">
                <Building2 className="w-3 h-3 text-indigo-600" /> Institución
              </label>
              <select
                className="flex h-9 w-56 rounded-md border border-slate-300 bg-white px-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-indigo-600"
                defaultValue={activeInstitutionId || ''}
              >
                {institutions.map((i: any) => (
                  <option key={i.id} value={i.id}>{i.name}</option>
                ))}
              </select>
              <script
                dangerouslySetInnerHTML={{
                  __html: `
                    document.currentScript.previousElementSibling.addEventListener('change', function(e) {
                      window.location.href = '/admin/templates?inst=' + e.target.value;
                    });
                  `,
                }}
              />
            </div>
          )}

          {activeInstitutionId && (
            <Link href={`/admin/templates/new${instQuery}`}>
              <Button className="h-10 bg-indigo-600 hover:bg-indigo-700 text-white font-semibold">
                <Plus className="h-4 w-4 mr-2" />
                Nueva Plantilla Legal
              </Button>
            </Link>
          )}
        </div>
      </div>

      {/* Info bar */}
      <div className="rounded-xl border border-indigo-100 bg-indigo-50/70 px-4 py-3 flex items-center gap-3 text-xs text-indigo-900">
        <FileCheck2 className="w-4 h-4 text-indigo-600 shrink-0" />
        <span>
          Las plantillas del <strong>Editor Web</strong> se exportan automáticamente como <strong>PDF oficial inalterable con membrete y firma digital</strong>; las plantillas <strong>.docx</strong> se guardan y procesan desde <strong>MinIO S3</strong>.
        </span>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
        {templates?.map((t: any) => {
          const tc = t.trigger_condition as { type?: string; fieldName?: string; value?: string } | null
          const triggerBadge =
            tc?.type === 'field'
              ? `Si "${tc.fieldName}" = "${tc.value}"`
              : tc?.type === 'requestType'
              ? `Trámite: "${tc.value}"`
              : 'Aplica a todas las solicitudes'

          return (
            <Card key={t.id} className="hover:shadow-md transition-shadow border-slate-200 flex flex-col justify-between">
              <CardHeader className="pb-3">
                <CardTitle className="text-base font-bold text-slate-800 flex items-start justify-between gap-2">
                  <span className="leading-snug">{t.name}</span>
                  <span
                    className={`text-[10px] px-2 py-0.5 rounded-full border shrink-0 font-bold ${
                      t.template_type === 'docx'
                        ? 'bg-blue-50 text-blue-700 border-blue-200'
                        : 'bg-indigo-50 text-indigo-700 border-indigo-200'
                    }`}
                  >
                    {t.template_type === 'docx' ? 'DOCX' : 'PDF OFICIAL'}
                  </span>
                </CardTitle>
                <CardDescription className="text-xs space-y-1.5 pt-1">
                  <div className="flex items-center gap-1.5 text-slate-600">
                    <Zap className="w-3.5 h-3.5 text-amber-500 shrink-0" />
                    <span className="truncate font-medium">{triggerBadge}</span>
                  </div>
                  <div className="text-slate-400">
                    Formulario: <span className="font-medium text-slate-600">{t.form_templates?.name || 'General'}</span>
                  </div>
                </CardDescription>
              </CardHeader>
              <CardContent>
                <div className="flex items-center justify-between mt-2 pt-3 border-t border-slate-100">
                  <span className="text-[11px] text-slate-400">
                    Actualizado: {new Date(t.updated_at).toLocaleDateString('es-CO')}
                  </span>
                  <div className="flex items-center gap-1">
                    <Link href={`/admin/templates/${t.id}${instQuery}`}>
                      <Button variant="ghost" size="sm" className="h-8 text-indigo-600 hover:text-indigo-700 hover:bg-indigo-50">
                        <Settings className="h-3.5 w-3.5 mr-1.5" />
                        Editar
                      </Button>
                    </Link>
                    <form
                      action={async () => {
                        'use server'
                        await deleteLegalTemplate(t.id, activeInstitutionId)
                      }}
                    >
                      <Button
                        variant="ghost"
                        size="icon"
                        className="h-8 w-8 text-slate-400 hover:text-red-600 hover:bg-red-50"
                        title="Eliminar plantilla"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </Button>
                    </form>
                  </div>
                </div>
              </CardContent>
            </Card>
          )
        })}

        {(!templates || templates.length === 0) && (
          <div className="col-span-full py-12 text-center bg-slate-50 border border-dashed border-slate-200 rounded-xl">
            <FileText className="h-10 w-10 text-slate-300 mx-auto mb-3" />
            <h3 className="text-slate-700 font-semibold">No hay plantillas configuradas para esta institución</h3>
            <p className="text-sm text-slate-500 mt-1 mb-4 max-w-md mx-auto">
              Crea plantillas condicionales para generar automáticamente formatos de Historia Clínica (Titular, Tercero, Fallecido, Menor) en PDF firmado o Word.
            </p>
            {activeInstitutionId && (
              <Link href={`/admin/templates/new${instQuery}`}>
                <Button variant="outline" className="border-indigo-200 text-indigo-700 hover:bg-indigo-50">
                  <Plus className="w-4 h-4 mr-2" />
                  Crear Primera Plantilla
                </Button>
              </Link>
            )}
          </div>
        )}
      </div>
    </div>
  )
}
