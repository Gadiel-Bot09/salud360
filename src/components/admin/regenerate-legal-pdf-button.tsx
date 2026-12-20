'use client'

import { useTransition } from 'react'
import { useRouter } from 'next/navigation'
import { Button } from '@/components/ui/button'
import { useToast } from '@/hooks/use-toast'
import { regenerateOfficialLegalPdf } from '@/app/admin/requests/audit-actions'
import { RefreshCw, Loader2 } from 'lucide-react'

export function RegenerateLegalPdfButton({ requestId }: { requestId: string }) {
  const router = useRouter()
  const { toast } = useToast()
  const [isPending, startTransition] = useTransition()

  const handleClick = () => {
    startTransition(async () => {
      const res = await regenerateOfficialLegalPdf({ requestId })
      if (!res.success) {
        toast({
          title: 'No se pudo regenerar el PDF Oficial',
          description: res.error || 'Ocurrió un error al regenerar el documento legal.',
          variant: 'destructive',
        })
        return
      }
      toast({
        title: '✅ PDF Oficial regenerado',
        description: 'Se actualizó el documento legal con el diseño ISO/SOGC, logotipo institucional, firma electrónica y código QR.',
        className: 'bg-emerald-50 border-emerald-200',
      })
      router.refresh()
    })
  }

  return (
    <Button
      type="button"
      variant="outline"
      size="sm"
      disabled={isPending}
      onClick={handleClick}
      className="h-7 px-2.5 text-xs font-semibold gap-1.5 border-indigo-200 bg-indigo-50/70 text-indigo-800 hover:bg-indigo-100 hover:text-indigo-900"
      title="Reconstruir el PDF oficial con el diseño ISO/SOGC y logo actual conservando datos y firma originales"
    >
      {isPending ? (
        <>
          <Loader2 className="h-3.5 w-3.5 animate-spin" />
          Regenerando...
        </>
      ) : (
        <>
          <RefreshCw className="h-3.5 w-3.5" />
          Regenerar PDF Oficial
        </>
      )}
    </Button>
  )
}
