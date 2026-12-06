import { NextResponse } from 'next/server'
import { createClient as createServerClient } from '@/lib/supabase/server'
import { createClient as createAdminClient } from '@supabase/supabase-js'
import { S3Client, PutObjectCommand } from '@aws-sdk/client-s3'
import { getSignedUrl } from '@aws-sdk/s3-request-presigner'

export const dynamic = 'force-dynamic'

const MAX_FILE_BYTES = 100 * 1024 * 1024 // 100 MB por archivo (Historias Clínicas pesadas)

export async function POST(request: Request) {
  try {
    const sbAuth = await createServerClient()
    const { data: { user } } = await sbAuth.auth.getUser()
    if (!user) {
      return NextResponse.json({ error: 'Sesión no autorizada.' }, { status: 401 })
    }

    const body = await request.json()
    const { requestId, files } = body as {
      requestId?: string
      files?: Array<{ id?: string; name?: string; type?: string; size?: number }>
    }

    if (!requestId || !Array.isArray(files) || files.length === 0) {
      return NextResponse.json({ error: 'Parámetros de subida inválidos.' }, { status: 400 })
    }

    const sbAdmin = createAdminClient(
      process.env.NEXT_PUBLIC_SUPABASE_URL!,
      process.env.SUPABASE_SERVICE_ROLE_KEY!
    )

    // Validar perfil del usuario + pertenencia a la institución de la solicitud
    const [{ data: profileRaw }, { data: reqRow }] = await Promise.all([
      sbAdmin
        .from('users')
        .select('institution_id, roles(name, permissions)')
        .eq('id', user.id)
        .single(),
      sbAdmin
        .from('requests')
        .select('id, institution_id')
        .eq('id', requestId)
        .single(),
    ])

    if (!reqRow) {
      return NextResponse.json({ error: 'Solicitud no encontrada.' }, { status: 404 })
    }

    const profile = profileRaw as any
    const roleName = profile?.roles?.name || ''
    const perms: string[] = profile?.roles?.permissions || []
    const isSuperAdmin = roleName === 'Super Admin'
    const sameInstitution = profile?.institution_id === reqRow.institution_id
    const canDeliver =
      isSuperAdmin ||
      perms.includes('*') ||
      perms.includes('requests.edit') ||
      perms.includes('documental.deliver')

    if (!canDeliver || (!isSuperAdmin && !sameInstitution)) {
      return NextResponse.json({ error: 'Sin permisos para adjuntar archivos en esta solicitud.' }, { status: 403 })
    }

    const s3 = new S3Client({
      region: 'us-east-1',
      endpoint: process.env.MINIO_ENDPOINT,
      credentials: {
        accessKeyId: process.env.MINIO_ACCESS_KEY!,
        secretAccessKey: process.env.MINIO_SECRET_KEY!,
      },
      forcePathStyle: true,
    })

    const bucketName = process.env.MINIO_BUCKET_NAME!
    const results = []

    for (let i = 0; i < files.length; i++) {
      const f = files[i]
      const fileSize = Number(f.size || 0)
      if (fileSize <= 0 || fileSize > MAX_FILE_BYTES) {
        return NextResponse.json(
          { error: `El archivo "${f.name || `#${i + 1}`}" excede el máximo permitido de 100 MB.` },
          { status: 400 }
        )
      }

      const originalName = (f.name || `historia_clinica_${i + 1}.pdf`).trim()
      const rawExt = originalName.split('.').pop() || 'pdf'
      const fileExt = rawExt.replace(/[^a-zA-Z0-9]/g, '').toLowerCase() || 'pdf'
      const randomStr = Math.random().toString(36).substring(2, 9)
      const safeKey = `${reqRow.institution_id}/${reqRow.id}/admin/${Date.now()}_${randomStr}.${fileExt}`
      const contentType = f.type || 'application/pdf'

      const command = new PutObjectCommand({
        Bucket: bucketName,
        Key: safeKey,
        ContentType: contentType,
      })

      const uploadUrl = await getSignedUrl(s3, command, { expiresIn: 900 })

      results.push({
        fileId: f.id || String(i),
        uploadUrl,
        key: safeKey,
        fileName: originalName,
        fileType: contentType,
        fileSize,
      })
    }

    return NextResponse.json({ success: true, files: results })
  } catch (error: any) {
    console.error('Admin presign error:', error)
    return NextResponse.json({ error: 'Error al autorizar subida directa a MinIO.' }, { status: 500 })
  }
}
