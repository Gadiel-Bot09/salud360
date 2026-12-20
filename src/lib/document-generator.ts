import { createClient } from '@supabase/supabase-js'
import PizZip from 'pizzip'
import Docxtemplater from 'docxtemplater'
import ImageModule from 'docxtemplater-image-module-free'
import QRCode from 'qrcode'
import { S3Client, PutObjectCommand, GetObjectCommand } from '@aws-sdk/client-s3'
import {
  buildTemplateVariableMap,
  inspectImageBuffer,
  matchesTemplateTrigger,
  renderLegalDocumentPdf,
  type LegalPdfImageAsset,
} from '@/lib/legal-pdf'
import { extractRequestedDocuments } from '@/lib/requested-documents'

export interface GenerateLegalDocsInstitution {
  name?: string | null
  slug?: string | null
  logo_url?: string | null
  colors?: { primary?: string; secondary?: string } | null
  tagline?: string | null
  address?: string | null
  phone?: string | null
  contact_email?: string | null
  codigo_prestador?: string | null
}

export interface GenerateLegalDocsOptions {
  radicado?: string
  documentType?: string
  documentNumber?: string
  email?: string
  phone?: string
  fullName?: string
  canal?: 'online' | 'presencial'
  appOrigin?: string
  signatures?: Record<string, string>
  institution?: GenerateLegalDocsInstitution | null
}

/**
 * Descarga el logotipo institucional desde MinIO S3 (si pertenece al bucket activo)
 * o mediante HTTP/HTTPS, valida su formato binario (PNG/JPEG) y extrae sus dimensiones
 * reales en píxeles para incrustarlo en el PDF legal sin deformación.
 */
async function loadInstitutionLogoAsset(
  logoUrl: string | null | undefined,
  s3: S3Client,
  bucketName: string
): Promise<LegalPdfImageAsset | null> {
  if (!logoUrl || typeof logoUrl !== 'string') return null
  const trimmed = logoUrl.trim()
  if (!trimmed) return null

  let imgBuffer: Buffer | null = null

  // 1. Intento directo vía MinIO S3 si la URL apunta al endpoint + bucket configurado
  const minioEndpoint = (process.env.MINIO_ENDPOINT || '').replace(/\/+$/, '')
  if (minioEndpoint && bucketName) {
    const prefix = `${minioEndpoint}/${bucketName}/`
    if (trimmed.startsWith(prefix)) {
      const key = decodeURIComponent(trimmed.slice(prefix.length).split('?')[0])
      try {
        const res = await s3.send(new GetObjectCommand({ Bucket: bucketName, Key: key }))
        const bytes = await res.Body?.transformToByteArray()
        if (bytes && bytes.length > 0) {
          imgBuffer = Buffer.from(bytes)
        }
      } catch (s3Err) {
        console.warn('Logo S3 direct read fallback to HTTP:', s3Err)
      }
    }
  }

  // 2. Fallback vía fetch HTTP/HTTPS (ej. bucket público, CDN o dominio externo)
  if (!imgBuffer && /^https?:\/\//i.test(trimmed)) {
    try {
      const controller = new AbortController()
      const timer = setTimeout(() => controller.abort(), 5000)
      const resp = await fetch(trimmed, { signal: controller.signal })
      clearTimeout(timer)
      if (resp.ok) {
        const ab = await resp.arrayBuffer()
        if (ab.byteLength > 0) {
          imgBuffer = Buffer.from(ab)
        }
      }
    } catch (httpErr) {
      console.warn('Could not fetch institution logo for legal PDF:', httpErr)
    }
  }

  if (!imgBuffer || imgBuffer.length < 24) return null

  const inspected = inspectImageBuffer(imgBuffer)
  if (inspected.format === 'PNG' || inspected.format === 'JPEG') {
    const mime = inspected.format === 'JPEG' ? 'image/jpeg' : 'image/png'
    return {
      dataUrl: `data:${mime};base64,${imgBuffer.toString('base64')}`,
      format: inspected.format,
      width: inspected.width,
      height: inspected.height,
    }
  }

  // 3. Soporte opcional para logotipos SVG (rasterizado a PNG si @resvg/resvg-js está disponible)
  const headStr = imgBuffer.subarray(0, 120).toString('utf8').trim()
  if (headStr.startsWith('<svg') || headStr.includes('<svg')) {
    try {
      const { Resvg } = await import('@resvg/resvg-js')
      const resvg = new Resvg(imgBuffer, { fitTo: { mode: 'width', value: 420 } })
      const pngData = resvg.render()
      const pngBuf = Buffer.from(pngData.asPng())
      const pngInfo = inspectImageBuffer(pngBuf)
      return {
        dataUrl: `data:image/png;base64,${pngBuf.toString('base64')}`,
        format: 'PNG',
        width: pngInfo.width || pngData.width,
        height: pngInfo.height || pngData.height,
      }
    } catch {
      return null
    }
  }

  return null
}

async function generateVerificationQrDataUrl(params: {
  radicado: string
  institutionName: string
  institutionSlug?: string | null
  documentNumber?: string
  appOrigin?: string
}): Promise<string | null> {
  if (!params.radicado) return null
  try {
    const cleanOrigin = (params.appOrigin || process.env.NEXT_PUBLIC_APP_URL || '').replace(/\/+$/, '')
    const payload =
      cleanOrigin && params.institutionSlug
        ? `${cleanOrigin}/portal/${params.institutionSlug}/consulta?radicado=${encodeURIComponent(params.radicado)}`
        : `RADICADO:${params.radicado} | ${params.institutionName} | DOC:${params.documentNumber || ''}`

    return await QRCode.toDataURL(payload, {
      errorCorrectionLevel: 'M',
      margin: 1,
      width: 240,
      color: {
        dark: '#0f172a',
        light: '#ffffff',
      },
    })
  } catch (err) {
    console.warn('Could not generate verification QR for legal PDF:', err)
    return null
  }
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

  // Obtener branding institucional completo (logo, colores, dirección, teléfono, REPS)
  let instMeta: GenerateLegalDocsInstitution = { ...(options.institution || {}) }

  if (!instMeta.name || !instMeta.logo_url || !instMeta.slug) {
    const { data: inst, error: instErr } = await supabase
      .from('institutions')
      .select('name, slug, logo_url, colors, tagline, address, phone, contact_email, codigo_prestador')
      .eq('id', institutionId)
      .single()

    if (!instErr && inst) {
      instMeta = { ...inst, ...instMeta, logo_url: instMeta.logo_url || inst.logo_url }
    } else {
      const { data: fallbackInst } = await supabase
        .from('institutions')
        .select('name, slug, logo_url, colors')
        .eq('id', institutionId)
        .single()
      if (fallbackInst) {
        instMeta = { ...fallbackInst, ...instMeta, logo_url: instMeta.logo_url || fallbackInst.logo_url }
      }
    }
  }

  const instName = instMeta.name || 'Salud360'
  const primaryColor = (instMeta.colors as any)?.primary || '#0f766e'
  const secondaryColor = (instMeta.colors as any)?.secondary || '#0c4a6e'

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

  const requestedDocs = extractRequestedDocuments(patientData)
  const requestedDocumentLabels = requestedDocs.map(d => (d.isCustom ? `Otro: ${d.label}` : d.label))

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

  // Cargar logo institucional y generar QR oficial una sola vez para todas las plantillas PDF
  const hasHtmlTemplates = templates.some(t => t.template_type === 'html')
  const [institutionLogo, qrCodeDataUrl] = hasHtmlTemplates
    ? await Promise.all([
        loadInstitutionLogoAsset(instMeta.logo_url, s3, bucketName),
        generateVerificationQrDataUrl({
          radicado: options.radicado || '',
          institutionName: instName,
          institutionSlug: instMeta.slug,
          documentNumber: options.documentNumber,
          appOrigin: options.appOrigin,
        }),
      ])
    : [null, null]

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
        // Exportar directamente como PDF Oficial controlado ISO/SOGC con logotipo, ficha estructurada, firma y QR
        finalBuffer = renderLegalDocumentPdf({
          templateName: template.name,
          rawContent: template.html_content || '',
          institutionName: instName,
          primaryColor,
          secondaryColor,
          institutionLogo,
          institutionTagline: instMeta.tagline,
          institutionAddress: instMeta.address,
          institutionPhone: instMeta.phone,
          institutionEmail: instMeta.contact_email,
          institutionCodigoPrestador: instMeta.codigo_prestador,
          canal: options.canal || 'online',
          radicado: options.radicado || '',
          requestType,
          variableMap,
          signatures: signatureMap,
          qrCodeDataUrl,
          requestedDocumentLabels,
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
