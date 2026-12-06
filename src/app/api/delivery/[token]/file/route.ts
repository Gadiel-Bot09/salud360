import { NextResponse } from 'next/server'
import { generateDownloadUrlAndTrack } from '@/lib/delivery-links'

export const dynamic = 'force-dynamic'

export async function GET(
  request: Request,
  context: { params: Promise<{ token: string }> }
) {
  const { token } = await context.params
  const url = new URL(request.url)
  const idx = Number(url.searchParams.get('index') ?? '0')

  if (!Number.isInteger(idx) || idx < 0) {
    return NextResponse.json({ error: 'Índice de archivo inválido.' }, { status: 400 })
  }

  const result = await generateDownloadUrlAndTrack(token, idx)

  if (!result.ok) {
    const httpCode = result.status === 'expired' || result.status === 'revoked' ? 410 : 404
    return NextResponse.json(
      {
        error:
          result.status === 'expired'
            ? 'Este enlace de descarga segura ha expirado.'
            : result.status === 'revoked'
            ? 'Este enlace de descarga ha sido revocado por la institución.'
            : 'Documento no encontrado.',
      },
      { status: httpCode }
    )
  }

  return NextResponse.redirect(result.signedUrl, { status: 302 })
}
