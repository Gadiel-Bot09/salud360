import crypto from 'crypto'
import { createClient as createAdminClient } from '@supabase/supabase-js'
import { S3Client, GetObjectCommand } from '@aws-sdk/client-s3'
import { getSignedUrl } from '@aws-sdk/s3-request-presigner'
import type { DeliveryFileDescriptor, DeliveryLinkRecord } from '@/lib/clinical-audit'

function getAdminSupabase() {
  return createAdminClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.SUPABASE_SERVICE_ROLE_KEY!
  )
}

function getMinioS3() {
  return new S3Client({
    region: 'us-east-1',
    endpoint: process.env.MINIO_ENDPOINT,
    credentials: {
      accessKeyId: process.env.MINIO_ACCESS_KEY!,
      secretAccessKey: process.env.MINIO_SECRET_KEY!,
    },
    forcePathStyle: true,
  })
}

export async function createSecureDeliveryLink(params: {
  requestId: string
  institutionId: string
  files: DeliveryFileDescriptor[]
  expiryDays: number
  createdBy: string | null
  baseUrl?: string
}): Promise<{ record: DeliveryLinkRecord; publicUrl: string } | null> {
  const admin = getAdminSupabase()
  const token = crypto.randomBytes(32).toString('base64url')
  const safeDays = Math.max(1, Math.min(90, Math.round(params.expiryDays || 15)))
  const expiresAt = new Date(Date.now() + safeDays * 24 * 60 * 60 * 1000).toISOString()
  const totalBytes = params.files.reduce((acc, f) => acc + Math.max(0, Number(f.fileSize || 0)), 0)

  const { data, error } = await admin
    .from('request_delivery_links')
    .insert({
      request_id: params.requestId,
      institution_id: params.institutionId,
      token,
      files_json: params.files,
      total_size_bytes: totalBytes,
      expires_at: expiresAt,
      created_by: params.createdBy,
    })
    .select('*')
    .single()

  if (error || !data) {
    console.error('Error creating request_delivery_links row:', error)
    return null
  }

  const origin = (params.baseUrl || process.env.NEXT_PUBLIC_APP_URL || 'https://salud360.sinuhub.com').replace(/\/$/, '')
  return {
    record: data as DeliveryLinkRecord,
    publicUrl: `${origin}/descarga/${token}`,
  }
}

export interface ResolvedDeliveryPortalData {
  status: 'valid' | 'expired' | 'revoked' | 'not_found'
  link?: DeliveryLinkRecord
  radicado?: string
  requestType?: string
  institution?: {
    name: string
    logo_url?: string | null
    colors?: { primary?: string; secondary?: string } | null
    contact_email?: string | null
    phone?: string | null
  }
}

export async function resolveDeliveryLinkPortal(token: string): Promise<ResolvedDeliveryPortalData> {
  if (!token || token.length < 16) {
    return { status: 'not_found' }
  }

  const admin = getAdminSupabase()
  const { data: linkRow } = await admin
    .from('request_delivery_links')
    .select('*')
    .eq('token', token)
    .single()

  if (!linkRow) {
    return { status: 'not_found' }
  }

  const [{ data: reqRow }, { data: instRow }] = await Promise.all([
    admin.from('requests').select('radicado, type').eq('id', linkRow.request_id).single(),
    admin.from('institutions').select('name, logo_url, colors, contact_email, phone').eq('id', linkRow.institution_id).single(),
  ])

  const basePayload = {
    link: linkRow as DeliveryLinkRecord,
    radicado: reqRow?.radicado || '',
    requestType: reqRow?.type || 'Historia Clínica',
    institution: {
      name: instRow?.name || 'Salud360',
      logo_url: instRow?.logo_url || null,
      colors: (instRow?.colors as any) || null,
      contact_email: instRow?.contact_email || null,
      phone: instRow?.phone || null,
    },
  }

  if (linkRow.revoked) {
    return { status: 'revoked', ...basePayload }
  }

  if (new Date(linkRow.expires_at).getTime() < Date.now()) {
    return { status: 'expired', ...basePayload }
  }

  return { status: 'valid', ...basePayload }
}

/**
 * Genera una URL presigned efímera (10 minutos) de MinIO para descargar un archivo
 * específico de un enlace seguro válido y registra la trazabilidad de descarga.
 */
export async function generateDownloadUrlAndTrack(token: string, fileIndex: number) {
  const resolved = await resolveDeliveryLinkPortal(token)
  if (resolved.status !== 'valid' || !resolved.link) {
    return { ok: false as const, status: resolved.status }
  }

  const files = Array.isArray(resolved.link.files_json) ? resolved.link.files_json : []
  const file = files[fileIndex]
  if (!file || !file.key) {
    return { ok: false as const, status: 'not_found' as const }
  }

  const s3 = getMinioS3()
  const safeFileName = (file.fileName || 'documento.pdf').replace(/["\r\n]/g, '_')
  const command = new GetObjectCommand({
    Bucket: process.env.MINIO_BUCKET_NAME!,
    Key: file.key,
    ResponseContentDisposition: `attachment; filename="${safeFileName}"`,
  })

  const signedUrl = await getSignedUrl(s3, command, { expiresIn: 600 }) // 10 min

  // Actualizar trazabilidad de descarga (contador + última fecha)
  const admin = getAdminSupabase()
  await admin
    .from('request_delivery_links')
    .update({
      download_count: (resolved.link.download_count || 0) + 1,
      last_downloaded_at: new Date().toISOString(),
    })
    .eq('id', resolved.link.id)

  return { ok: true as const, signedUrl, fileName: safeFileName }
}

/**
 * Descarga un archivo ya subido a MinIO como Buffer (para envío híbrido < umbral MB vía Brevo).
 */
export async function downloadMinioObjectBuffer(key: string): Promise<Buffer | null> {
  try {
    const s3 = getMinioS3()
    const res = await s3.send(new GetObjectCommand({
      Bucket: process.env.MINIO_BUCKET_NAME!,
      Key: key,
    }))
    const bytes = await res.Body?.transformToByteArray()
    return bytes ? Buffer.from(bytes) : null
  } catch (err) {
    console.error('Error downloading MinIO object buffer:', key, err)
    return null
  }
}
