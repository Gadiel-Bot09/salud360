import { NextResponse } from 'next/server'
import { createClient } from '@supabase/supabase-js'
import { createClient as createServerClient } from '@/lib/supabase/server'
import { sendEmailConfirmation } from '@/lib/brevo'
import { S3Client, PutObjectCommand } from '@aws-sdk/client-s3'
import { generateLegalDocuments } from '@/lib/document-generator'
import { resolveModuleSettings } from '@/lib/modules'
import { formatCustomRadicado, formatFallbackRadicado } from '@/lib/radicado'
import {
  REQUESTED_DOCUMENTS_JSON_KEY,
  buildRequestedDocumentItems,
  serializeRequestedDocuments,
  isRequestedDocumentsLabelKey,
} from '@/lib/requested-documents'
import { nowCO } from '@/lib/utils'

export async function POST(request: Request) {
    try {
        const formData = await request.formData()
        const supabase = createClient(
          process.env.NEXT_PUBLIC_SUPABASE_URL!,
          process.env.SUPABASE_SERVICE_ROLE_KEY!
        )
        
        // Fetch user from session if they are logged in (e.g. presencial mode)
        const supabaseAuth = await createServerClient()
        const { data: { user } } = await supabaseAuth.auth.getUser()

        // 1. Core Fields Extraction
        const coreKeys = ['documentType', 'documentNumber', 'fullName', 'email', 'phone', 'requestType', 'institutionId']
        const documentType = formData.get('documentType') as string
        const documentNumber = formData.get('documentNumber') as string
        const fullName = formData.get('fullName') as string
        const email = formData.get('email') as string
        const phone = ((formData.get('phone') as string) || '').replace(/\D/g, '').slice(0, 10)
        const requestType = formData.get('requestType') as string
        const institutionId = formData.get('institutionId') as string

        // 2. Dynamic JSON Fields Extraction (Any non-core field except files)
        const patientData: Record<string, any> = {}
        // Preservar firmas Base64 en memoria para incrustarlas en formatos PDF/DOCX oficiales
        // sin inflar requests.patient_data_json en PostgreSQL
        const signatureMap: Record<string, string> = {}
        // filesToUpload stores { file, label? } so we can save the document label in the attachment record
        const filesToUpload: { file: File; docLabel?: string }[] = []
        const entries = Array.from(formData.entries())

        // Canal de atención: 'presencial' si lo marcó el gestor, 'online' por defecto
        const canal = formData.get('canal') === 'presencial' ? 'presencial' : 'online'

        // Collect human-readable labels for form fields: label__<inputName> = "Nombre Campo"
        const labels: Record<string, string> = {}
        // Collect document labels for labeled file zones: filelabel__<inputName> = "Historia Clínica"
        const fileLabels: Record<string, string> = {}

        for (const [key, value] of entries) {
            if (key.startsWith('label__')) {
                labels[key.replace('label__', '')] = value as string
            }
            if (key.startsWith('filelabel__')) {
                fileLabels[key.replace('filelabel__', '')] = value as string
            }
        }

        for (const [key, value] of entries) {
             if (
                 coreKeys.includes(key) ||
                 key.startsWith('label__') ||
                 key.startsWith('filelabel__') ||
                 key.startsWith('checkboxgroup_req__') ||
                 key.startsWith('is_hc_docs__') ||
                 key === '_requestTypeId' ||
                 key === 'preUploadedFiles'
             ) continue

             if (key.startsWith('checkboxgroup__')) {
                 const baseKey = key.replace('checkboxgroup__', '')
                 const finalKey = labels[baseKey] || baseKey
                 const isReq = formData.get(`checkboxgroup_req__${baseKey}`) === '1'
                 const isHcDocs = formData.get(`is_hc_docs__${baseKey}`) === '1' || isRequestedDocumentsLabelKey(finalKey)

                 let rawLabels: string[] = []
                 try {
                     const parsed = JSON.parse(String(value || '[]'))
                     if (Array.isArray(parsed)) rawLabels = parsed.map(String)
                 } catch { /* ignore invalid json */ }

                 const items = buildRequestedDocumentItems(rawLabels)
                 if (isReq && items.length === 0) {
                     return NextResponse.json(
                         { error: `Debe seleccionar al menos una opción en "${finalKey}".` },
                         { status: 400 }
                     )
                 }
                 if (items.length > 0) {
                     patientData[finalKey] = serializeRequestedDocuments(items)
                     if (isHcDocs) {
                         const existingItems = Array.isArray(patientData[REQUESTED_DOCUMENTS_JSON_KEY])
                             ? patientData[REQUESTED_DOCUMENTS_JSON_KEY]
                             : []
                         patientData[REQUESTED_DOCUMENTS_JSON_KEY] = [
                             ...existingItems,
                             ...items.filter(it => !existingItems.some((ex: any) => ex.id === it.id)),
                         ]
                     }
                 }
                 continue
             }

             if (value instanceof File) {
                 if (value.size > 0) {
                     // Look up the document label for this input name (e.g. "Historia Clínica")
                     filesToUpload.push({ file: value, docLabel: fileLabels[key] })
                 }
             } else {
                 // ── Signature field: value is a Base64 PNG data-URL ─────────
                 // Instead of storing the giant Base64 string in Supabase JSON,
                 // convert it to a real PNG buffer and queue it for MinIO upload.
                 const strVal = value as string
                 if (strVal.startsWith('data:image/')) {
                     const sigLabel = labels[key] || 'Firma del Solicitante'
                     signatureMap[sigLabel] = strVal
                     const base64 = strVal.split(',')[1]
                     if (base64) {
                         const buffer = Buffer.from(base64, 'base64')
                         const syntheticFile = new File([buffer], `${key}.png`, { type: 'image/png' })
                         filesToUpload.push({ file: syntheticFile, docLabel: sigLabel })
                     }
                     // Store a placeholder in patientData instead of the huge Base64
                     patientData[sigLabel] = '[Firma adjunta — ver archivos]'
                 } else {
                     const finalKey = labels[key] || key
                     patientData[finalKey] = strVal
                 }
             }
        }


        // Validate basic rules
        if (!institutionId || !documentNumber || !email) {
            return NextResponse.json({ error: 'Datos básicos incompletos.' }, { status: 400 })
        }

        // Ensure core patient fields are also stored in the JSON for easy retrieval in admin UI
        patientData['fullName'] = fullName || ''
        patientData['phone'] = phone || ''

        // Generate Radicado: Personalizado por institución con consecutivo anual atómico (ej. ODI-26-0001 / TYF-26-0001)
        const year = nowCO().getFullYear()
        const { data: instConfigRow } = await supabase
            .from('institutions')
            .select('settings_json')
            .eq('id', institutionId)
            .single()

        const instModuleSettings = resolveModuleSettings((instConfigRow as any)?.settings_json)
        const counterYear = instModuleSettings.radicado_include_year ? year : 0

        let radicado = ''
        const { data: seqData, error: seqErr } = await supabase.rpc('next_radicado_number', {
            p_institution_id: institutionId,
            p_year: counterYear,
        })

        if (!seqErr && typeof seqData === 'number' && seqData > 0) {
            radicado = formatCustomRadicado({
                prefix: instModuleSettings.radicado_prefix,
                sequenceNumber: seqData,
                year,
                includeYear: instModuleSettings.radicado_include_year,
                padLength: instModuleSettings.radicado_pad_length,
            })
        } else {
            // Fallback seguro si una BD legacy aún no ejecuta 20261211_custom_radicado_counter.sql
            const shortId = Math.random().toString(36).substring(2, 8).toUpperCase()
            radicado = formatFallbackRadicado({
                prefix: instModuleSettings.radicado_prefix,
                year,
                includeYear: instModuleSettings.radicado_include_year,
                randomCode: shortId,
            })
        }

        // Insert Request (Relacionada a su Institución por RLS)
        const { data: requestData, error: requestError } = await supabase
            .from('requests')
            .insert({
                radicado,
                institution_id: institutionId,
                patient_document_type: documentType,
                patient_document_number: documentNumber,
                patient_email: email,
                patient_data_json: patientData,
                type: requestType,
                status: 'received',
                canal
            })
            .select('id')
            .single()

        if (requestError) {
            console.error('Request insertion error:', requestError)
            return NextResponse.json({ error: 'Error al registrar la solicitud en base de datos.' }, { status: 500 })
        }

        const requestId = requestData.id

        // Request History Log
        let userName = 'Gestor'
        if (user) {
           const { data: userData } = await supabase.from('users').select('full_name').eq('id', user.id).single()
           if (userData?.full_name) userName = userData.full_name
        }

        await supabase.from('request_history').insert({
            request_id: requestId,
            action: 'Solicitud Creada',
            from_status: 'none',
            to_status: 'received',
            user_id: user?.id || null,
            comment: canal === 'presencial'
              ? `Solicitud registrada por ${user ? userName : 'gestor'} en atención presencial (paciente en la institución).`
              : 'El paciente radicó la solicitud mediante el portal principal dinámico.'
        })

        // File Processing — 1. Pre-uploaded files (Direct S3 upload via Presigned URLs)
        const preUploadedJson = formData.get('preUploadedFiles') as string | null
        if (preUploadedJson) {
            try {
                const preUploadedFiles = JSON.parse(preUploadedJson)
                if (Array.isArray(preUploadedFiles) && preUploadedFiles.length > 0) {
                    for (const pf of preUploadedFiles) {
                        await supabase.from('request_attachments').insert({
                            request_id: requestId,
                            file_name: pf.docLabel ? `[${pf.docLabel}] ${pf.fileName}` : pf.fileName,
                            file_path: pf.key,
                            file_type: pf.fileType || 'application/octet-stream',
                            file_size: pf.fileSize || 0
                        })
                    }
                }
            } catch (pErr) {
                console.error('Error parsing or inserting preUploadedFiles:', pErr)
            }
        }

        // File Processing — 2. Direct server fallback files (e.g. signature or small legacy files)
        if (filesToUpload.length > 0) {
            const s3 = new S3Client({
                region: 'us-east-1',
                endpoint: process.env.MINIO_ENDPOINT,
                credentials: {
                    accessKeyId: process.env.MINIO_ACCESS_KEY!,
                    secretAccessKey: process.env.MINIO_SECRET_KEY!
                },
                forcePathStyle: true
            })
            const bucketName = process.env.MINIO_BUCKET_NAME!

            for (const { file, docLabel } of filesToUpload) {
                const fileExt = file.name.split('.').pop()
                const safeName = `${Math.random().toString(36).substring(7)}.${fileExt}`
                const uploadPath = `${institutionId}/${requestId}/${safeName}`

                try {
                    const arrayBuffer = await file.arrayBuffer()
                    const buffer = Buffer.from(arrayBuffer)
                    
                    await s3.send(new PutObjectCommand({
                        Bucket: bucketName,
                        Key: uploadPath,
                        Body: buffer,
                        ContentType: file.type
                    }))

                    await supabase.from('request_attachments').insert({
                        request_id: requestId,
                        file_name: docLabel ? `[${docLabel}] ${file.name}` : file.name,
                        file_path: uploadPath,
                        file_type: file.type,
                        file_size: file.size
                    })
                } catch(uploadError: any) {
                     console.error('Error uploading file to MinIO:', uploadError)
                     return NextResponse.json({ error: `Fallo Cloud Storage: ${uploadError?.message || 'Unknown'}` }, { status: 500 })
                }
            }
        }

        // Fetch full institution branding once for both email and official ISO/SOGC legal PDF generation
        let instData: any = null
        try {
            const { data, error: instErr } = await supabase
                .from('institutions')
                .select('name, slug, logo_url, colors, tagline, address, phone, contact_email, codigo_prestador')
                .eq('id', institutionId)
                .single()
            if (!instErr && data) {
                instData = data
            } else {
                const { data: basicInst } = await supabase
                    .from('institutions')
                    .select('name, slug, logo_url, colors')
                    .eq('id', institutionId)
                    .single()
                instData = basicInst
            }
            await sendEmailConfirmation(email, radicado, fullName, requestType, patientData, instData)
        } catch(e) { console.error('Email failed, but request succeeded:', e) }

        // Resolve public origin for QR verification link inside official legal PDF
        const reqHost = request.headers.get('x-forwarded-host') || request.headers.get('host') || ''
        const reqProto =
            request.headers.get('x-forwarded-proto') ||
            (reqHost.includes('localhost') || reqHost.startsWith('127.') ? 'http' : 'https')
        const appOrigin = reqHost ? `${reqProto}://${reqHost}` : (process.env.NEXT_PUBLIC_APP_URL || '')

        // Document Generation (PDF oficial ISO/SOGC con logo, firma digital y QR + plantillas .docx en MinIO)
        try {
            await generateLegalDocuments(institutionId, requestId, patientData, requestType, {
                radicado,
                documentType,
                documentNumber,
                email,
                phone,
                fullName,
                canal,
                appOrigin,
                signatures: signatureMap,
                institution: instData,
            })
        } catch(e) { console.error('Document generation failed:', e) }

        return NextResponse.json({ success: true, radicado })
        
    } catch (e) {
        console.error('Unhandled Server Error: ', e)
        return NextResponse.json({ error: 'Fallo Crítico.' }, { status: 500 })
    }
}
