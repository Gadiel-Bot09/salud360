import { createClient } from '@/lib/supabase/server'
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from '@/components/ui/card'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { Button } from '@/components/ui/button'
import { deleteInstitution } from './actions'
import { InstitutionForm } from './institution-form'
import { InstitutionModulesModal } from '@/components/admin/institution-modules-modal'
import {
  MODULE_CATALOG,
  MODULE_PRESETS,
  detectModulePreset,
  resolveInstitutionModules,
  resolveModuleSettings,
} from '@/lib/modules'
import { Building2, Trash2, Layers } from 'lucide-react'

export const dynamic = 'force-dynamic'

export default async function InstitutionsPage() {
  const supabase = await createClient()

  // Verify Role
  const { data: { user } } = await supabase.auth.getUser()
  const { data: userProfile } = await supabase.from('users').select('role_id, roles(name)').eq('id', user?.id).single()

  const profile = userProfile as any
  if (profile?.roles?.name !== 'Super Admin') {
    return (
      <div className="p-8 text-center mt-12">
        <h2 className="text-2xl font-bold text-red-600 mb-2">Acceso Denegado</h2>
        <p className="text-slate-600">Solo los Super Administradores pueden gestionar Instituciones.</p>
      </div>
    )
  }

  // Fetch institutions
  const { data: institutions } = await supabase
    .from('institutions')
    .select('*')
    .order('created_at', { ascending: false })

  return (
    <div className="p-6 md:p-8 max-w-7xl mx-auto space-y-8">
      <div className="flex flex-col md:flex-row justify-between items-start md:items-center gap-4">
        <div>
          <h2 className="text-3xl font-bold text-slate-800 tracking-tight flex items-center gap-2">
            <Building2 className="w-8 h-8 text-teal-600" />
            Instituciones Médicas y Módulos
          </h2>
          <p className="text-slate-500 mt-1">
            Administra cada entidad y activa o desactiva módulos de forma independiente (sin afectar a otros clientes).
          </p>
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-8">
        {/* Creation Form */}
        <div className="lg:col-span-1">
          <Card className="border-teal-100 shadow-sm sticky top-8">
            <CardHeader className="bg-slate-50 border-b">
              <CardTitle className="text-lg">Nueva Institución</CardTitle>
              <CardDescription>Añade una nueva EPS, Clínica u Hospital con su perfil modular.</CardDescription>
            </CardHeader>
            <CardContent className="pt-6">
              <InstitutionForm />
            </CardContent>
          </Card>
        </div>

        {/* Existing Table */}
        <div className="lg:col-span-2">
          <Card className="shadow-sm">
            <CardHeader className="flex flex-row items-center justify-between gap-2">
              <div>
                <CardTitle className="text-lg">Directorio Activo</CardTitle>
                <CardDescription>
                  Haz clic en <strong className="text-indigo-700">Módulos</strong> para activar o desactivar funciones por entidad.
                </CardDescription>
              </div>
              <span className="inline-flex items-center gap-1.5 text-xs font-semibold px-3 py-1 rounded-full bg-slate-100 text-slate-600">
                <Layers className="w-3.5 h-3.5 text-indigo-600" />
                {institutions?.length || 0} entidad{(institutions?.length || 0) === 1 ? '' : 'es'}
              </span>
            </CardHeader>
            <CardContent>
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Institución</TableHead>
                    <TableHead>Perfil y Módulos Activos</TableHead>
                    <TableHead className="w-[150px] text-right">Acciones</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {!institutions || institutions.length === 0 ? (
                    <TableRow>
                      <TableCell colSpan={3} className="text-center py-6 text-slate-500">
                        No hay instituciones registradas.
                      </TableCell>
                    </TableRow>
                  ) : (
                    institutions.map((inst: any) => {
                      const resolvedModules = resolveInstitutionModules(inst.settings_json)
                      const resolvedSettings = resolveModuleSettings(inst.settings_json)
                      const presetId = detectModulePreset(resolvedModules)
                      const presetMeta = presetId !== 'custom' ? MODULE_PRESETS[presetId] : null
                      const activeBadges = MODULE_CATALOG.filter(m => resolvedModules[m.key])

                      return (
                        <TableRow key={inst.id}>
                          <TableCell className="align-top">
                            <div className="flex items-center gap-3">
                              {inst.logo_url ? (
                                <img
                                  src={inst.logo_url}
                                  alt={inst.name}
                                  className="h-9 w-9 object-contain rounded-lg border border-slate-200 bg-white p-1 shrink-0"
                                />
                              ) : (
                                <div className="h-9 w-9 rounded-lg bg-slate-100 border border-slate-200 flex items-center justify-center text-xs font-bold text-slate-500 shrink-0">
                                  {inst.name?.charAt(0)?.toUpperCase() || 'I'}
                                </div>
                              )}
                              <div className="min-w-0">
                                <p className="font-semibold text-slate-800 leading-snug">{inst.name}</p>
                                {inst.slug && (
                                  <p className="text-[11px] text-slate-400 font-mono truncate">
                                    /portal/{inst.slug}
                                  </p>
                                )}
                              </div>
                            </div>
                          </TableCell>

                          <TableCell className="align-top">
                            <div className="space-y-1.5">
                              <div>
                                {presetMeta ? (
                                  <span className={`inline-flex items-center text-[10px] font-bold px-2 py-0.5 rounded-full border ${presetMeta.badgeClass}`}>
                                    {presetMeta.tagline}
                                  </span>
                                ) : (
                                  <span className="inline-flex items-center text-[10px] font-bold px-2 py-0.5 rounded-full border bg-amber-50 text-amber-800 border-amber-200">
                                    Personalizado
                                  </span>
                                )}
                              </div>
                              <div className="flex flex-wrap gap-1">
                                {activeBadges.map(m => (
                                  <span
                                    key={m.key}
                                    className={`text-[10px] font-semibold px-1.5 py-0.5 rounded-md border ${m.badgeClass}`}
                                  >
                                    {m.shortLabel}
                                  </span>
                                ))}
                              </div>
                            </div>
                          </TableCell>

                          <TableCell className="text-right align-top">
                            <div className="inline-flex items-center justify-end gap-1.5">
                              <InstitutionModulesModal
                                institutionId={inst.id}
                                institutionName={inst.name}
                                initialModules={resolvedModules}
                                initialSettings={resolvedSettings}
                              />
                              <form
                                action={async () => {
                                  'use server'
                                  await deleteInstitution(inst.id)
                                }}
                              >
                                <Button
                                  variant="ghost"
                                  size="icon"
                                  className="h-8 w-8 text-red-500 hover:bg-red-50 hover:text-red-600"
                                  title="Eliminar Institución"
                                >
                                  <Trash2 className="w-4 h-4" />
                                </Button>
                              </form>
                            </div>
                          </TableCell>
                        </TableRow>
                      )
                    })
                  )}
                </TableBody>
              </Table>
            </CardContent>
          </Card>
        </div>
      </div>
    </div>
  )
}
