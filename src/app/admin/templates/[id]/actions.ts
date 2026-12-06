'use server'

import { createClient } from '@/lib/supabase/server'
import { createClient as createAdminClient } from '@supabase/supabase-js'
import { revalidatePath } from 'next/cache'
import { S3Client, PutObjectCommand, DeleteObjectCommand } from '@aws-sdk/client-s3'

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

async function resolveAuthorizedContext(requestedInstitutionId?: string | null) {
  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return { ok: false as const, error: 'Sesión no autorizada.' }

  const { data: profileRaw } = await supabase
    .from('users')
    .select('institution_id, roles(name, permissions)')
    .eq('id', user.id)
    .single()

  const profile = profileRaw as any
  const roleName = profile?.roles?.name || ''
  const perms: string[] = profile?.roles?.permissions || []
  const isSuperAdmin = roleName === 'Super Admin'
  const canManage = isSuperAdmin || perms.includes('*') || perms.includes('templates.manage')

  if (!canManage) {
    return { ok: false as const, error: 'No tienes permisos para administrar plantillas legales.' }
  }

  const targetInstitutionId = isSuperAdmin
    ? (requestedInstitutionId || profile?.institution_id || null)
    : (profile?.institution_id || null)

  if (!targetInstitutionId) {
    return { ok: false as const, error: 'Debes seleccionar una institución antes de guardar.' }
  }

  return {
    ok: true as const,
    userId: user.id,
    isSuperAdmin,
    institutionId: targetInstitutionId,
  }
}

/**
 * Sube una plantilla Word (.docx) directamente a MinIO S3 (unificando almacenamiento
 * con document-generator.ts y eliminando la dependencia de Supabase Storage).
 */
export async function uploadLegalTemplateDocx(formData: FormData) {
  const file = formData.get('file') as File | null
  const requestedInstId = (formData.get('institution_id') as string) || null

  const ctx = await resolveAuthorizedContext(requestedInstId)
  if (!ctx.ok) return { success: false, error: ctx.error }

  if (!file || file.size === 0) {
    return { success: false, error: 'No se seleccionó ningún archivo .docx.' }
  }

  const lowerName = file.name.toLowerCase()
  if (!lowerName.endsWith('.docx')) {
    return { success: false, error: 'Solo se permiten archivos Word en formato .docx.' }
  }

  const maxBytes = 10 * 1024 * 1024 // 10 MB
  if (file.size > maxBytes) {
    return { success: false, error: 'La plantilla .docx no debe superar los 10 MB.' }
  }

  try {
    const s3 = getMinioS3()
    const bucketName = process.env.MINIO_BUCKET_NAME!
    const safeSlug = file.name
      .replace(/\.docx$/i, '')
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/(^-|-$)+/g, '')
      .slice(0, 40) || 'plantilla'
    const key = `legal-templates/${ctx.institutionId}/${Date.now()}_${safeSlug}.docx`

    const buffer = Buffer.from(await file.arrayBuffer())
    await s3.send(new PutObjectCommand({
      Bucket: bucketName,
      Key: key,
      Body: buffer,
      ContentType: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    }))

    return { success: true, path: key }
  } catch (err: any) {
    console.error('Error uploading legal template to MinIO:', err)
    return { success: false, error: `Error al subir plantilla a MinIO: ${err?.message || 'desconocido'}` }
  }
}

export async function saveTemplate(
  id: string,
  data: {
    name: string
    template_type: 'html' | 'docx'
    html_content?: string
    form_id?: string | null
    trigger_condition?: any
    docx_file_path?: string
    institution_id?: string | null
  }
) {
  const ctx = await resolveAuthorizedContext(data.institution_id)
  if (!ctx.ok) return { success: false, error: ctx.error }

  const admin = getAdminSupabase()

  const payload: Record<string, any> = {
    institution_id: ctx.institutionId,
    name: data.name.trim(),
    template_type: data.template_type,
    html_content: data.template_type === 'html' ? (data.html_content || '') : null,
    form_id: data.form_id || null,
    trigger_condition: data.trigger_condition || null,
    updated_at: new Date().toISOString(),
  }

  if (data.template_type === 'docx' && data.docx_file_path) {
    payload.docx_url = data.docx_file_path
  }

  if (id === 'new') {
    const { error } = await admin.from('legal_templates').insert(payload)
    if (error) return { success: false, error: error.message }
  } else {
    const { error } = await admin
      .from('legal_templates')
      .update(payload)
      .eq('id', id)
      .eq('institution_id', ctx.institutionId)
    if (error) return { success: false, error: error.message }
  }

  revalidatePath('/admin/templates')
  return { success: true }
}

export async function deleteLegalTemplate(id: string, requestedInstitutionId?: string | null) {
  const ctx = await resolveAuthorizedContext(requestedInstitutionId)
  if (!ctx.ok) return { success: false, error: ctx.error }

  const admin = getAdminSupabase()

  const { data: existing } = await admin
    .from('legal_templates')
    .select('id, docx_url, institution_id')
    .eq('id', id)
    .eq('institution_id', ctx.institutionId)
    .single()

  if (!existing) {
    return { success: false, error: 'Plantilla no encontrada.' }
  }

  // Limpiar archivo .docx en MinIO si existe (no bloquea el borrado en BD si falla)
  if (existing.docx_url) {
    try {
      const s3 = getMinioS3()
      await s3.send(new DeleteObjectCommand({
        Bucket: process.env.MINIO_BUCKET_NAME!,
        Key: existing.docx_url,
      }))
    } catch (err) {
      console.warn('No se pudo eliminar docx de MinIO:', err)
    }
  }

  const { error } = await admin
    .from('legal_templates')
    .delete()
    .eq('id', id)
    .eq('institution_id', ctx.institutionId)

  if (error) return { success: false, error: error.message }

  revalidatePath('/admin/templates')
  return { success: true }
}

export async function getTemplateData(id: string, requestedInstitutionId?: string | null) {
  if (id === 'new') return { success: true, data: null }

  const ctx = await resolveAuthorizedContext(requestedInstitutionId)
  if (!ctx.ok) return { success: false, error: ctx.error, data: null }

  const admin = getAdminSupabase()
  let query = admin.from('legal_templates').select('*').eq('id', id)
  if (!ctx.isSuperAdmin) {
    query = query.eq('institution_id', ctx.institutionId)
  }

  const { data, error } = await query.single()
  if (error) return { success: false, error: error.message, data: null }
  return { success: true, data }
}

export async function getFormsList(requestedInstitutionId?: string | null) {
  const ctx = await resolveAuthorizedContext(requestedInstitutionId)
  if (!ctx.ok) return []

  const admin = getAdminSupabase()
  const { data } = await admin
    .from('form_templates')
    .select('id, name, fields_json')
    .eq('institution_id', ctx.institutionId)
  return data || []
}
