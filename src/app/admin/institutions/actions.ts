'use server'

import { createClient } from '@/lib/supabase/server'
import { createClient as createAdminClient } from '@supabase/supabase-js'
import { revalidatePath } from 'next/cache'
import {
  MODULE_PRESETS,
  resolveInstitutionModules,
  resolveModuleSettings,
  type InstitutionModules,
  type InstitutionModuleSettings,
  type ModulePresetId,
} from '@/lib/modules'

function getAdminSupabase() {
  return createAdminClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.SUPABASE_SERVICE_ROLE_KEY!
  )
}

async function assertSuperAdmin() {
  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return { ok: false as const, error: 'Sesión no válida.' }

  const { data: profile } = await supabase
    .from('users')
    .select('roles(name)')
    .eq('id', user.id)
    .single()

  if ((profile as any)?.roles?.name !== 'Super Admin') {
    return { ok: false as const, error: 'Solo los Super Administradores pueden realizar esta acción.' }
  }

  return { ok: true as const, supabase }
}

async function uploadLogoToMinio(file: File, institutionName: string): Promise<string | null> {
  const { S3Client, PutObjectCommand } = await import('@aws-sdk/client-s3')
  const s3 = new S3Client({
    region: 'us-east-1',
    endpoint: process.env.MINIO_ENDPOINT,
    credentials: {
      accessKeyId: process.env.MINIO_ACCESS_KEY!,
      secretAccessKey: process.env.MINIO_SECRET_KEY!,
    },
    forcePathStyle: true,
  })

  const ext = file.name.split('.').pop() ?? 'png'
  const safeName = `logo-${Math.random().toString(36).substring(7)}.${ext}`
  const slug = institutionName.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/(^-|-$)+/g, '')
  const uploadPath = `institutions/${slug}/${safeName}`

  const arrayBuffer = await file.arrayBuffer()
  const buffer = Buffer.from(arrayBuffer)

  await s3.send(new PutObjectCommand({
    Bucket: process.env.MINIO_BUCKET_NAME!,
    Key: uploadPath,
    Body: buffer,
    ContentType: file.type,
  }))

  return `${process.env.MINIO_ENDPOINT}/${process.env.MINIO_BUCKET_NAME}/${uploadPath}`
}

export async function createInstitution(formData: FormData) {
  const name = (formData.get('name') as string)?.trim()
  const logoFile = formData.get('logo_file') as File | null
  const presetRaw = (formData.get('module_preset') as string) || 'standard_ips'
  const presetId: ModulePresetId =
    presetRaw in MODULE_PRESETS ? (presetRaw as ModulePresetId) : 'standard_ips'

  if (!name) {
    return { success: false, error: 'La razón social es obligatoria.' }
  }

  const supabase = await createClient()

  // Generate URL friendly slug from name
  const slug = name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/(^-|-$)+/g, '')

  // Upload logo to MinIO if provided
  let logoUrl: string | null = null
  if (logoFile && logoFile.size > 0) {
    logoUrl = await uploadLogoToMinio(logoFile, name)
  }

  const preset = MODULE_PRESETS[presetId]
  const initialSettingsJson = {
    modules: preset.modules,
    module_settings: preset.settings,
  }

  const { error } = await supabase
    .from('institutions')
    .insert({ name, logo_url: logoUrl, slug, settings_json: initialSettingsJson })

  if (error) {
    console.error('Create institution error:', error)
    return { success: false, error: 'No se pudo crear la institución. ¿Eres Super Admin?' }
  }

  revalidatePath('/admin/institutions')
  return { success: true }
}

export async function updateInstitution(id: string, formData: FormData) {
  const name = formData.get('name') as string
  const logoFile = formData.get('logo_file') as File | null

  const supabase = await createClient()

  let logoUrl: string | null = (formData.get('existing_logo_url') as string) || null

  // Upload new logo to MinIO if a file was selected
  if (logoFile && logoFile.size > 0) {
    const uploaded = await uploadLogoToMinio(logoFile, name)
    if (uploaded) logoUrl = uploaded
  }

  const { error } = await supabase
    .from('institutions')
    .update({ name, logo_url: logoUrl })
    .eq('id', id)

  if (error) {
    console.error('Update institution error:', error)
    return { success: false, error: 'No se pudo actualizar la institución.' }
  }

  revalidatePath('/admin/institutions')
  return { success: true }
}

export async function updateInstitutionModules(
  institutionId: string,
  modulesInput: InstitutionModules,
  settingsInput: InstitutionModuleSettings
) {
  const auth = await assertSuperAdmin()
  if (!auth.ok) {
    return { success: false, error: auth.error }
  }

  const admin = getAdminSupabase()

  // Lectura previa para hacer merge NO destructivo con seasonal_theme / portal_announcement
  const { data: currentInst, error: fetchError } = await admin
    .from('institutions')
    .select('settings_json')
    .eq('id', institutionId)
    .single()

  if (fetchError || !currentInst) {
    console.error('Fetch institution settings error:', fetchError)
    return { success: false, error: 'No se encontró la institución.' }
  }

  const existingSettings =
    currentInst.settings_json && typeof currentInst.settings_json === 'object'
      ? (currentInst.settings_json as Record<string, any>)
      : {}

  // Sanitizar con el resolver oficial (asegura reglas de dependencia como circular1552 -> appointments)
  const sanitizedModules = resolveInstitutionModules({ modules: modulesInput })
  const sanitizedSettings = resolveModuleSettings({ module_settings: settingsInput })

  const nextSettings = {
    ...existingSettings,
    modules: sanitizedModules,
    module_settings: sanitizedSettings,
  }

  const { error: updateError } = await admin
    .from('institutions')
    .update({ settings_json: nextSettings })
    .eq('id', institutionId)

  if (updateError) {
    console.error('Update institution modules error:', updateError)
    return { success: false, error: 'No se pudo guardar la configuración de módulos.' }
  }

  revalidatePath('/admin/institutions')
  revalidatePath('/admin', 'layout')
  revalidatePath('/admin/dashboard')
  revalidatePath('/admin/requests')
  revalidatePath('/admin/appointments')
  revalidatePath('/admin/reports')
  revalidatePath('/admin/settings')

  return {
    success: true,
    modules: sanitizedModules,
    moduleSettings: sanitizedSettings,
  }
}

export async function deleteInstitution(id: string) {
  const supabase = await createClient()

  const { error } = await supabase
    .from('institutions')
    .delete()
    .eq('id', id)

  if (error) {
    console.error('Delete institution error:', error)
    return { success: false, error: 'No se pudo eliminar la institución.' }
  }

  revalidatePath('/admin/institutions')
  return { success: true }
}
