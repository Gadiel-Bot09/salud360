import Link from 'next/link'
import { Lock, ArrowLeft, SlidersHorizontal } from 'lucide-react'
import { Button } from '@/components/ui/button'

interface Props {
  moduleName: string
  description?: string
  isSuperAdmin?: boolean
}

export function ModuleDisabledState({
  moduleName,
  description = 'Este módulo no se encuentra activado para tu institución en el plan actual.',
  isSuperAdmin = false,
}: Props) {
  return (
    <div className="p-8 max-w-xl mx-auto mt-16">
      <div className="bg-white rounded-2xl border border-slate-200 shadow-sm p-8 text-center space-y-4">
        <div className="w-14 h-14 rounded-2xl bg-slate-100 border border-slate-200 flex items-center justify-center mx-auto">
          <Lock className="w-7 h-7 text-slate-400" />
        </div>
        <div className="space-y-1.5">
          <h2 className="text-xl font-bold text-slate-800">{moduleName} desactivado</h2>
          <p className="text-sm text-slate-500 leading-relaxed">{description}</p>
        </div>
        <div className="pt-2 flex items-center justify-center gap-3 flex-wrap">
          <Button asChild variant="outline" className="gap-2">
            <Link href="/admin/dashboard">
              <ArrowLeft className="w-4 h-4" />
              Volver al Dashboard
            </Link>
          </Button>
          {isSuperAdmin && (
            <Button asChild className="bg-indigo-600 hover:bg-indigo-700 text-white gap-2">
              <Link href="/admin/institutions">
                <SlidersHorizontal className="w-4 h-4" />
                Configurar Módulos
              </Link>
            </Button>
          )}
        </div>
      </div>
    </div>
  )
}
