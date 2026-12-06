import { createClient } from '@supabase/supabase-js'
import PizZip from 'pizzip'
import Docxtemplater from 'docxtemplater'
import ImageModule from 'docxtemplater-image-module-free'
import { S3Client, PutObjectCommand, GetObjectCommand } from '@aws-sdk/client-s3'
import {
  buildTemplateVariableMap,
  matchesTemplateTrigger,
  renderLegalDocumentPdf,
} from '@/lib/legal-pdf'

export interface GenerateLegalDocsOptions {
  radicado?: string
  documentType?: string
  documentNumber?: string
  email?: string
  phone?: string
  fullName?: string
  signatures?: Record<string, string>
  institution?: {
    name?: string | null
    colors?: { primary?: string; secondary?: string } | null
  } | null
}

export async function generateLegalDocuments(
  institutionId: string,
  requestId: string,
  patientData: Record<string, any>,
  requestType: string,
  options: GenerateLegalDocsOptions = {}
) {
  const supabase = createClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.SUPABASE_SERVICE_ROLE_KEY!
  )

  // 1. Obtener plantillas de la institución
  const { data: templates } = await supabase
    .from('legal_templates')
    .select('*')
    .eq('institution_id', institutionId)

  if (!templates || templates.length === 0) return

  // Obtener branding institucional si no llegó en options
  let instName = options.institution?.name || 'Salud360'
  let primaryColor = options.institution?.colors?.primary || '#0f766e'

  if (!options.institution) {
    const { data: inst } = await supabase
      .from('institutions')
      .select('name, colors')
      .eq('id', institutionId)
      .single()
    if (inst?.name) instName = inst.name
    if ((inst?.colors as any)?.primary) primaryColor = (inst?.colors as any).primary
  }

  // Combinar firmas recibidas desde submit (en memoria) + cualquier firma legacy en patientData
  const signatureMap: Record<string, string> = { ...(options.signatures || {}) }
  for (const [k, v] of Object.entries(patientData || {})) {
    if (typeof v === 'string' && v.startsWith('data:image/')) {
      signatureMap[k] = v
    }
  }

  const variableMap = buildTemplateVariableMap({
    patientData,
    radicado: options.radicado,
    requestType,
    documentType: options.documentType,
    documentNumber: options.documentNumber,
    email: options.email,
    phone: options.phone,
    fullName: options.fullName,
    institutionName: instName,
  })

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

  for (const template of templates) {
    try {
      // 2. Validar condición de activación (por tipo de trámite o valor de campo condicional)
      if (!matchesTemplateTrigger(template.trigger_condition, requestType, variableMap)) {
        continue
      }

      let finalBuffer: Buffer | null = null
      let fileName = ''
      let fileExt = ''
      let mimeType = ''

      if (template.template_type === 'docx' && template.docx_url) {
        // Descargar plantilla .docx desde MinIO S3
        const getCommand = new GetObjectCommand({
          Bucket: bucketName,
          Key: template.docx_url,
        })
        const s3Response = await s3.send(getCommand)
        const fileBytes = await s3Response.Body?.transformToByteArray()

        if (!fileBytes) continue

        const zip = new PizZip(fileBytes)

        const imageOptions = {
          centered: false,
          getImage: function (tagValue: string) {
            return new Promise<Buffer>((resolve, reject) => {
              if (tagValue && tagValue.startsWith('data:image')) {
                const base64Data = tagValue.replace(/^data:image\/\w+;base64,/, '')
                resolve(Buffer.from(base64Data, 'base64'))
              } else {
                reject(new Error('No valid image data'))
              }
            })
          },
          getSize: function (): [number, number] {
            return [160, 55]
          },
        }

        const imageModule = new ImageModule(imageOptions)
        const doc = new Docxtemplater(zip, {
          paragraphLoop: true,
          linebreaks: true,
          modules: [imageModule],
        })

        // Preparar diccionario para docxtemplater (texto + imágenes de firma)
        const renderData: Record<string, any> = { ...variableMap }
        const firstSig = Object.values(signatureMap)[0]
        if (firstSig) {
          renderData['firma'] = firstSig
          renderData['Firma'] = firstSig
          renderData['Firma Digital'] = firstSig
          renderData['Firma Digital del Solicitante'] = firstSig
        }
        for (const [sigKey, sigDataUrl] of Object.entries(signatureMap)) {
          renderData[sigKey] = sigDataUrl
        }

        await doc.resolveData(renderData)
        doc.render()

        finalBuffer = doc.getZip().generate({
          type: 'nodebuffer',
          compression: 'DEFLATE',
        })

        fileName = `[Formato Oficial] ${template.name}.docx`
        fileExt = 'docx'
        mimeType = 'application/vnd.openxmlformats-officedocument.wordprocessingml.document'
      } else if (template.template_type === 'html') {
        // Exportar directamente como PDF Oficial inalterable con membrete y firma digital
        finalBuffer = renderLegalDocumentPdf({
          templateName: template.name,
          rawContent: template.html_content || '',
          institutionName: instName,
          primaryColor,
          radicado: options.radicado || '',
          requestType,
          variableMap,
          signatures: signatureMap,
        })

        fileName = `[Formato Oficial] ${template.name}.pdf`
        fileExt = 'pdf'
        mimeType = 'application/pdf'
      }

      if (finalBuffer) {
        const safeName = `legal_${Date.now()}_${Math.random().toString(36).substring(7)}.${fileExt}`
        const uploadPath = `${institutionId}/${requestId}/${safeName}`

        await s3.send(new PutObjectCommand({
          Bucket: bucketName,
          Key: uploadPath,
          Body: finalBuffer,
          ContentType: mimeType,
        }))

        await supabase.from('request_attachments').insert({
          request_id: requestId,
          file_name: fileName,
          file_path: uploadPath,
          file_type: mimeType,
          file_size: finalBuffer.length,
        })
      }
    } catch (e) {
      console.error(`Error generando plantilla ${template.name}:`, e)
    }
  }
}
