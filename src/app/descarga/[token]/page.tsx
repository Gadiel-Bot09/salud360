import { resolveDeliveryLinkPortal } from '@/lib/delivery-links'
import { formatBytes } from '@/lib/clinical-audit'
import { formatCO } from '@/lib/utils'
import { ShieldCheck, FileText, Download, Clock, AlertTriangle, Lock, Mail, Phone } from 'lucide-react'

export const dynamic = 'force-dynamic'

export default async function SecureDeliveryPortalPage({
  params,
}: {
  params: Promise<{ token: string }>
}) {
  const { token } = await params
  const data = await resolveDeliveryLinkPortal(token)

  const primary = data.institution?.colors?.primary || '#0f766e'
  const secondary = data.institution?.colors?.secondary || '#134e4a'
  const instName = data.institution?.name || 'Salud360'

  if (data.status !== 'valid' || !data.link) {
    const title =
      data.status === 'expired'
        ? 'Enlace de Descarga Expirado'
        : data.status === 'revoked'
        ? 'Enlace Revocado por Seguridad'
        : 'Enlace No Válido'

    const message =
      data.status === 'expired'
        ? 'Por protección de datos clínicos (Ley 1581 y Resolución 1995/1999), los enlaces de descarga tienen vigencia temporal y este ya venció. Comunícate con la institución indicando tu radicado para emitir uno nuevo.'
        : data.status === 'revoked'
        ? 'La institución desactivó este enlace por motivos de seguridad o actualización del expediente.'
        : 'No encontramos un expediente asociado a este enlace. Verifica que hayas copiado la dirección completa desde tu correo.'

    return (
      <div
        className="min-h-screen flex items-center justify-center p-4"
        style={{ background: `linear-gradient(135deg, ${primary} 0%, ${secondary} 100%)` }}
      >
        <div className="bg-white rounded-3xl shadow-2xl max-w-lg w-full p-8 text-center space-y-5 border border-slate-200">
          <div className="w-16 h-16 rounded-2xl bg-rose-50 border border-rose-200 flex items-center justify-center mx-auto">
            {data.status === 'expired' ? (
              <Clock className="w-8 h-8 text-amber-600" />
            ) : (
              <AlertTriangle className="w-8 h-8 text-rose-600" />
            )}
          </div>
          <div className="space-y-2">
            <p className="text-xs font-bold uppercase tracking-widest text-slate-400">{instName}</p>
            <h1 className="text-2xl font-bold text-slate-800">{title}</h1>
            {data.radicado && (
              <p className="inline-block font-mono text-xs font-bold bg-slate-100 text-slate-700 px-3 py-1 rounded-full">
                Radicado: {data.radicado}
              </p>
            )}
            <p className="text-sm text-slate-600 leading-relaxed pt-1">{message}</p>
          </div>
          {(data.institution?.contact_email || data.institution?.phone) && (
            <div className="pt-4 border-t border-slate-100 text-xs text-slate-500 space-y-1">
              {data.institution.contact_email && (
                <p className="flex items-center justify-center gap-1.5">
                  <Mail className="w-3.5 h-3.5" /> {data.institution.contact_email}
                </p>
              )}
              {data.institution.phone && (
                <p className="flex items-center justify-center gap-1.5">
                  <Phone className="w-3.5 h-3.5" /> {data.institution.phone}
                </p>
              )}
            </div>
          )}
        </div>
      </div>
    )
  }

  const files = Array.isArray(data.link.files_json) ? data.link.files_json : []
  const expiresLabel = formatCO(new Date(data.link.expires_at), "d 'de' MMMM 'de' yyyy · HH:mm")

  return (
    <div className="min-h-screen bg-slate-50 flex flex-col">
      {/* Branded Top Header */}
      <div
        className="w-full text-white py-8 px-4"
        style={{ background: `linear-gradient(135deg, ${primary} 0%, ${secondary} 100%)` }}
      >
        <div className="max-w-2xl mx-auto flex flex-col sm:flex-row items-center justify-between gap-4">
          <div className="flex items-center gap-3.5">
            {data.institution?.logo_url ? (
              <img
                src={data.institution.logo_url}
                alt={instName}
                className="h-12 w-auto max-w-[140px] object-contain bg-white rounded-xl p-1.5 shadow"
              />
            ) : (
              <div className="w-12 h-12 rounded-xl bg-white/15 border border-white/25 flex items-center justify-center">
                <ShieldCheck className="w-6 h-6 text-white" />
              </div>
            )}
            <div>
              <p className="text-[11px] font-bold uppercase tracking-widest text-white/75">
                Entrega Segura de Documentos Clínicos
              </p>
              <h1 className="text-xl font-extrabold leading-tight">{instName}</h1>
            </div>
          </div>
          <div className="bg-white/15 border border-white/25 rounded-xl px-4 py-2 text-center sm:text-right">
            <p className="text-[10px] uppercase tracking-wider text-white/75 font-semibold">Radicado Oficial</p>
            <p className="font-mono text-sm font-black tracking-wide">{data.radicado}</p>
          </div>
        </div>
      </div>

      {/* Main Card */}
      <main className="flex-1 px-4 py-8">
        <div className="max-w-2xl mx-auto space-y-5">
          {/* Security Notice */}
          <div className="bg-white rounded-2xl border border-slate-200 shadow-sm p-5 flex items-start gap-3.5">
            <div className="w-10 h-10 rounded-xl bg-emerald-50 border border-emerald-200 flex items-center justify-center shrink-0">
              <Lock className="w-5 h-5 text-emerald-700" />
            </div>
            <div className="space-y-1">
              <h2 className="text-sm font-bold text-slate-800">
                Expediente listo para descarga segura ({files.length} archivo{files.length === 1 ? '' : 's'} · {formatBytes(data.link.total_size_bytes)})
              </h2>
              <p className="text-xs text-slate-500 leading-relaxed">
                Este enlace es personal, cifrado y permanecerá disponible hasta el{' '}
                <strong className="text-slate-700">{expiresLabel}</strong> (hora Colombia). Cada descarga queda registrada para trazabilidad normativa.
              </p>
            </div>
          </div>

          {/* Files List */}
          <div className="bg-white rounded-2xl border border-slate-200 shadow-sm overflow-hidden">
            <div className="px-5 py-3.5 bg-slate-50 border-b border-slate-100 flex items-center justify-between">
              <span className="text-xs font-bold text-slate-600 uppercase tracking-wider">
                Documentos Autorizados — {data.requestType}
              </span>
              <span className="text-[11px] font-semibold text-slate-400">
                Descargas registradas: {data.link.download_count || 0}
              </span>
            </div>

            <div className="divide-y divide-slate-100">
              {files.map((file, idx) => (
                <div
                  key={`${file.key}-${idx}`}
                  className="px-5 py-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 hover:bg-slate-50/70 transition-colors"
                >
                  <div className="flex items-center gap-3 min-w-0">
                    <div className="w-10 h-10 rounded-xl bg-indigo-50 border border-indigo-100 flex items-center justify-center shrink-0">
                      <FileText className="w-5 h-5 text-indigo-600" />
                    </div>
                    <div className="min-w-0">
                      <p className="text-sm font-semibold text-slate-800 truncate">{file.fileName}</p>
                      <p className="text-xs text-slate-400">
                        {formatBytes(file.fileSize)} · Documento oficial cifrado en tránsito
                      </p>
                    </div>
                  </div>
                  <a
                    href={`/api/delivery/${token}/file?index=${idx}`}
                    className="inline-flex items-center justify-center gap-2 px-4 py-2 rounded-xl text-xs font-bold text-white shadow-sm hover:opacity-90 transition-opacity shrink-0"
                    style={{ backgroundColor: primary }}
                  >
                    <Download className="w-4 h-4" />
                    Descargar
                  </a>
                </div>
              ))}
            </div>
          </div>

          {/* Privacy Footer */}
          <p className="text-center text-[11px] text-slate-400 leading-relaxed px-4">
            Información médica confidencial protegida bajo la <strong>Ley 1581 de 2012</strong> y la{' '}
            <strong>Resolución 1995 de 1999</strong>. Si recibiste este enlace por error, por favor elimínalo y notifícalo a {instName}.
          </p>
        </div>
      </main>
    </div>
  )
}
