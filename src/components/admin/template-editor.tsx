'use client'

import { useState, useMemo, useRef } from 'react'
import { useRouter } from 'next/navigation'
import { Card, CardContent } from '@/components/ui/card'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { useToast } from '@/hooks/use-toast'
import {
  Loader2,
  Save,
  FileType,
  FileText,
  ArrowLeft,
  UploadCloud,
  Info,
  Sparkles,
  CheckCircle2,
  Copy,
} from 'lucide-react'
import { CLINICAL_HISTORY_LEGAL_PRESETS, type LegalTemplatePreset } from '@/lib/legal-template-presets'
import { parseTemplate } from '@/lib/form-template'

interface FormOption {
  id: string
  name: string
  fields_json?: unknown
}

const SYSTEM_VARIABLES = [
  { token: '{{ radicado }}', label: 'Radicado' },
  { token: '{{ institucion }}', label: 'Institución' },
  { token: '{{ fullName }}', label: 'Nombre Paciente' },
  { token: '{{ documentType }}', label: 'Tipo Doc' },
  { token: '{{ documentNumber }}', label: 'Número Doc' },
  { token: '{{ email }}', label: 'Correo' },
  { token: '{{ phone }}', label: 'Teléfono' },
  { token: '{{ tipo_solicitud }}', label: 'Trámite' },
  { token: '{{ fecha_actual }}', label: 'Fecha' },
  { token: '{{ dia_actual }}', label: 'Día' },
  { token: '{{ mes_actual }}', label: 'Mes' },
  { token: '{{ anio_actual }}', label: 'Año' },
  { token: '{%firma}', label: 'Firma Digital' },
]

export function TemplateEditor({
  initialData,
  templateId,
  institutionId,
  formsList,
  onSave,
  onUploadDocx,
}: {
  initialData: any
  templateId: string
  institutionId?: string | null
  formsList: FormOption[]
  onSave: (id: string, data: any) => Promise<{ success: boolean; error?: string }>
  onUploadDocx: (formData: FormData) => Promise<{ success: boolean; path?: string; error?: string }>
}) {
  const router = useRouter()
  const { toast } = useToast()
  const textareaRef = useRef<HTMLTextAreaElement>(null)

  const [loading, setLoading] = useState(false)
  const [name, setName] = useState(initialData?.name || '')
  const [type, setType] = useState<'html' | 'docx'>(initialData?.template_type || 'html')
  const [htmlContent, setHtmlContent] = useState(initialData?.html_content || '')
  const [formId, setFormId] = useState(initialData?.form_id || formsList[0]?.id || '')

  const initialTrigger = initialData?.trigger_condition || {}
  const [triggerType, setTriggerType] = useState<'none' | 'requestType' | 'field'>(initialTrigger.type || 'none')
  const [triggerValue, setTriggerValue] = useState(initialTrigger.value || '')
  const [triggerField, setTriggerField] = useState(initialTrigger.fieldName || '')

  const [file, setFile] = useState<File | null>(null)

  // Extraer automáticamente variables dinámicas del formulario asociado (incluyendo sub-campos condicionales)
  const formDynamicVariables = useMemo(() => {
    const selectedForm = formsList.find(f => f.id === formId) || formsList[0]
    if (!selectedForm?.fields_json) return []

    const parsed = parseTemplate(selectedForm.fields_json)
    const seen = new Set<string>()
    const vars: { token: string; label: string }[] = []

    const pushVar = (label: string) => {
      const clean = (label || '').trim()
      if (!clean || seen.has(clean.toLowerCase())) return
      seen.add(clean.toLowerCase())
      vars.push({ token: `{{ ${clean} }}`, label: clean })
    }

    for (const f of parsed.fields) {
      if (f.type === 'file' || f.type === 'signature') continue
      pushVar(f.label)
      if (f.hasConditionalOptions && f.conditionalOptions) {
        for (const opt of f.conditionalOptions) {
          for (const sub of opt.fields) {
            if (sub.type === 'file' || sub.type === 'signature') continue
            pushVar(sub.label)
          }
        }
      }
    }

    return vars
  }, [formsList, formId])

  const insertOrCopyToken = async (token: string) => {
    if (type === 'html' && textareaRef.current) {
      const el = textareaRef.current
      const start = el.selectionStart ?? htmlContent.length
      const end = el.selectionEnd ?? htmlContent.length
      const next = htmlContent.slice(0, start) + token + htmlContent.slice(end)
      setHtmlContent(next)
      setTimeout(() => {
        el.focus()
        el.setSelectionRange(start + token.length, start + token.length)
      }, 0)
      return
    }
    try {
      await navigator.clipboard.writeText(token)
      toast({ title: 'Variable copiada', description: `${token} lista para pegar en tu documento Word.` })
    } catch {
      /* ignore clipboard denial */
    }
  }

  const applyPreset = (preset: LegalTemplatePreset) => {
    setName(preset.name)
    setType('html')
    setHtmlContent(preset.htmlContent)
    setTriggerType('field')
    setTriggerField(preset.triggerFieldName)
    setTriggerValue(preset.triggerValue)
    toast({
      title: `Formato "${preset.badge}" cargado`,
      description: `Se configuró automáticamente la condición "${preset.triggerFieldName} = ${preset.triggerValue}" y el texto legal base.`,
    })
  }

  const backHref = institutionId ? `/admin/templates?inst=${institutionId}` : '/admin/templates'

  const handleSave = async () => {
    if (!name.trim()) {
      toast({ title: 'Error', description: 'El nombre de la plantilla es obligatorio.', variant: 'destructive' })
      return
    }

    if (type === 'docx' && !file && !initialData?.docx_url) {
      toast({ title: 'Falta archivo Word', description: 'Sube un archivo .docx antes de guardar.', variant: 'destructive' })
      return
    }

    setLoading(true)
    let docxPath = initialData?.docx_url

    // Subir .docx directamente a MinIO S3 vía Server Action (unificado con document-generator)
    if (type === 'docx' && file) {
      const uploadForm = new FormData()
      uploadForm.append('file', file)
      if (institutionId) uploadForm.append('institution_id', institutionId)

      const uploadRes = await onUploadDocx(uploadForm)
      if (!uploadRes.success || !uploadRes.path) {
        toast({
          title: 'Error al subir archivo a MinIO',
          description: uploadRes.error || 'Verifica la conexión con MinIO S3.',
          variant: 'destructive',
        })
        setLoading(false)
        return
      }
      docxPath = uploadRes.path
    }

    const { success, error } = await onSave(templateId, {
      name,
      template_type: type,
      html_content: type === 'html' ? htmlContent : undefined,
      form_id: formId || null,
      institution_id: institutionId || null,
      trigger_condition:
        triggerType === 'none'
          ? null
          : triggerType === 'requestType'
          ? { type: 'requestType', value: triggerValue }
          : { type: 'field', fieldName: triggerField, value: triggerValue },
      docx_file_path: docxPath,
    })

    if (success) {
      toast({ title: 'Plantilla guardada exitosamente' })
      router.push(backHref)
      router.refresh()
    } else {
      toast({ title: 'Error al guardar', description: error, variant: 'destructive' })
    }
    setLoading(false)
  }

  return (
    <div className="max-w-5xl mx-auto space-y-6">
      <div className="flex items-center gap-4">
        <Button variant="ghost" onClick={() => router.push(backHref)} className="h-9 w-9 p-0">
          <ArrowLeft className="h-4 w-4" />
        </Button>
        <div>
          <h1 className="text-2xl font-bold text-slate-800">
            {templateId === 'new' ? 'Nueva Plantilla Legal' : 'Editar Plantilla Legal'}
          </h1>
          <p className="text-xs text-slate-500 mt-0.5">
            Se generará automáticamente al radicar una solicitud que cumpla la condición definida.
          </p>
        </div>
      </div>

      {/* Presets Rápidos para Historia Clínica (Normativa Colombia) */}
      <div className="rounded-2xl border border-purple-200 bg-gradient-to-r from-purple-50/80 via-indigo-50/50 to-white p-4 space-y-3">
        <div className="flex items-center justify-between gap-2 flex-wrap">
          <div className="flex items-center gap-2">
            <Sparkles className="w-4 h-4 text-purple-600" />
            <span className="text-xs font-bold text-purple-900 uppercase tracking-wider">
              Formatos Oficiales de Historia Clínica (1 clic · Normativa Colombia)
            </span>
          </div>
          <span className="text-[11px] text-purple-700">
            Preconfigura texto legal + condición por Tipo de Solicitante
          </span>
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5">
          {CLINICAL_HISTORY_LEGAL_PRESETS.map(preset => (
            <button
              key={preset.id}
              type="button"
              onClick={() => applyPreset(preset)}
              className="text-left p-3 rounded-xl border border-purple-200/80 bg-white hover:border-purple-400 hover:bg-purple-50/40 transition-all shadow-sm"
            >
              <span className="inline-block text-[10px] font-bold px-2 py-0.5 rounded-full bg-purple-100 text-purple-800 mb-1.5">
                {preset.badge}
              </span>
              <p className="text-xs font-semibold text-slate-800 leading-snug">{preset.label}</p>
            </button>
          ))}
        </div>
      </div>

      <Card>
        <CardContent className="p-6 space-y-6">
          <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
            <div className="space-y-2">
              <Label>
                Nombre de la Plantilla <span className="text-red-500">*</span>
              </Label>
              <Input
                value={name}
                onChange={e => setName(e.target.value)}
                placeholder="Ej: Formato Solicitud Historia Clínica — Fallecido"
              />
            </div>

            <div className="space-y-2">
              <Label>Asociar a un Formulario (Opcional)</Label>
              <select
                value={formId}
                onChange={e => setFormId(e.target.value)}
                className="flex h-10 w-full rounded-md border border-slate-200 bg-white px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-indigo-600"
              >
                <option value="">No asociar (General)</option>
                {formsList.map(f => (
                  <option key={f.id} value={f.id}>
                    {f.name}
                  </option>
                ))}
              </select>
              <p className="text-xs text-slate-500">
                Al asociarlo, te mostramos abajo sus variables listas para insertar en 1 clic.
              </p>
            </div>

            {/* Condición de activación */}
            <div className="space-y-4 md:col-span-2 p-4 bg-slate-50 border border-slate-200 rounded-xl">
              <div>
                <Label className="text-base font-semibold">Condición de Activación Automática</Label>
                <p className="text-xs text-slate-500 mb-3">
                  Define cuándo se genera este formato (ej. solo cuando el solicitante elija &quot;Familiar de Paciente Fallecido&quot;).
                </p>
                <div className="flex flex-wrap gap-4">
                  <label className="flex items-center gap-2 text-sm cursor-pointer">
                    <input
                      type="radio"
                      checked={triggerType === 'none'}
                      onChange={() => setTriggerType('none')}
                    />
                    Siempre (cualquier solicitud)
                  </label>
                  <label className="flex items-center gap-2 text-sm cursor-pointer">
                    <input
                      type="radio"
                      checked={triggerType === 'requestType'}
                      onChange={() => setTriggerType('requestType')}
                    />
                    Por Tipo de Trámite
                  </label>
                  <label className="flex items-center gap-2 text-sm cursor-pointer">
                    <input
                      type="radio"
                      checked={triggerType === 'field'}
                      onChange={() => setTriggerType('field')}
                    />
                    Por Valor de un Campo (ej. Tipo de Solicitante)
                  </label>
                </div>
              </div>

              {triggerType === 'requestType' && (
                <div className="space-y-2 animate-in fade-in">
                  <Label>Nombre del Trámite exacto (puedes separar varios con coma)</Label>
                  <Input
                    value={triggerValue}
                    onChange={e => setTriggerValue(e.target.value)}
                    placeholder="Ej: Solicitud de Copia de Historia Clínica"
                  />
                </div>
              )}

              {triggerType === 'field' && (
                <div className="grid grid-cols-1 md:grid-cols-2 gap-4 animate-in fade-in">
                  <div className="space-y-2">
                    <Label>Nombre del Campo en el Formulario</Label>
                    <Input
                      value={triggerField}
                      onChange={e => setTriggerField(e.target.value)}
                      placeholder="Ej: Tipo de Solicitante"
                    />
                  </div>
                  <div className="space-y-2">
                    <Label>Valor que dispara esta plantilla</Label>
                    <Input
                      value={triggerValue}
                      onChange={e => setTriggerValue(e.target.value)}
                      placeholder="Ej: Familiar de Paciente Fallecido"
                    />
                  </div>
                  <p className="text-xs text-slate-500 md:col-span-2">
                    La comparación ignora mayúsculas y tildes. También puedes separar múltiples valores con coma.
                  </p>
                </div>
              )}
            </div>
          </div>

          {/* Tipo de Salida */}
          <div className="space-y-3 pt-4 border-t">
            <Label className="text-base font-semibold">Formato de Salida</Label>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <button
                type="button"
                onClick={() => setType('html')}
                className={`flex flex-col items-center justify-center gap-2 p-5 rounded-xl border-2 transition-all ${
                  type === 'html'
                    ? 'border-indigo-600 bg-indigo-50/50'
                    : 'border-slate-200 hover:border-indigo-300'
                }`}
              >
                <FileType className={`h-8 w-8 ${type === 'html' ? 'text-indigo-600' : 'text-slate-400'}`} />
                <span className={`font-semibold text-sm ${type === 'html' ? 'text-indigo-700' : 'text-slate-700'}`}>
                  Editor Web → PDF Oficial Inalterable (Recomendado)
                </span>
                <span className="text-xs text-slate-500 text-center">
                  Genera un PDF oficial con membrete de la clínica, radicado y firma digital incrustada, visible directo en el visor modal.
                </span>
              </button>

              <button
                type="button"
                onClick={() => setType('docx')}
                className={`flex flex-col items-center justify-center gap-2 p-5 rounded-xl border-2 transition-all ${
                  type === 'docx'
                    ? 'border-blue-600 bg-blue-50/50'
                    : 'border-slate-200 hover:border-blue-300'
                }`}
              >
                <FileText className={`h-8 w-8 ${type === 'docx' ? 'text-blue-600' : 'text-slate-400'}`} />
                <span className={`font-semibold text-sm ${type === 'docx' ? 'text-blue-700' : 'text-slate-700'}`}>
                  Plantilla Word Corporativa (.docx en MinIO)
                </span>
                <span className="text-xs text-slate-500 text-center">
                  Sube tu formato .docx institucional con variables {'{{ campo }}'} y {'{%firma}'}. Se guarda y procesa desde MinIO S3.
                </span>
              </button>
            </div>
          </div>

          {/* Variables clickeables */}
          <div className="bg-indigo-50/80 border border-indigo-100 rounded-xl p-4 space-y-3">
            <div className="flex items-center justify-between gap-2 flex-wrap">
              <div className="flex items-center gap-2">
                <Info className="h-4 w-4 text-indigo-600" />
                <h3 className="text-sm font-semibold text-indigo-900">
                  Variables disponibles ({type === 'html' ? 'clic para insertar en el editor' : 'clic para copiar a Word'})
                </h3>
              </div>
              {type === 'docx' && (
                <span className="text-[11px] text-indigo-700 flex items-center gap-1">
                  <Copy className="w-3 h-3" /> Se copian al portapapeles
                </span>
              )}
            </div>

            <div className="space-y-2">
              <p className="text-[11px] font-bold text-indigo-700 uppercase tracking-wider">Sistema y Firma</p>
              <div className="flex flex-wrap gap-1.5">
                {SYSTEM_VARIABLES.map(v => (
                  <button
                    key={v.token}
                    type="button"
                    onClick={() => insertOrCopyToken(v.token)}
                    className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-white border border-indigo-200 hover:border-indigo-400 hover:bg-indigo-50 text-xs transition-colors"
                  >
                    <code className="font-mono text-indigo-700 font-semibold">{v.token}</code>
                    <span className="text-slate-400 text-[10px]">{v.label}</span>
                  </button>
                ))}
              </div>
            </div>

            {formDynamicVariables.length > 0 && (
              <div className="space-y-2 pt-2 border-t border-indigo-100">
                <p className="text-[11px] font-bold text-teal-700 uppercase tracking-wider">
                  Campos del Formulario Asociado (incluye condicionales)
                </p>
                <div className="flex flex-wrap gap-1.5">
                  {formDynamicVariables.map(v => (
                    <button
                      key={v.token}
                      type="button"
                      onClick={() => insertOrCopyToken(v.token)}
                      className="inline-flex items-center px-2.5 py-1 rounded-lg bg-white border border-teal-200 hover:border-teal-400 hover:bg-teal-50 text-xs font-mono text-teal-800 transition-colors"
                    >
                      {v.token}
                    </button>
                  ))}
                </div>
              </div>
            )}
          </div>

          {/* Editor Web -> PDF */}
          {type === 'html' && (
            <div className="space-y-2 animate-in fade-in">
              <div className="flex justify-between items-end">
                <Label>Contenido del Formato Legal (se exportará automáticamente a PDF oficial firmado)</Label>
                <span className="text-[10px] bg-slate-100 text-slate-500 px-2 py-1 rounded">
                  Soporta &lt;h1&gt;, &lt;h2&gt;, &lt;p&gt;, &lt;ul&gt;&lt;li&gt; y variables {'{{ campo }}'}
                </span>
              </div>
              <textarea
                ref={textareaRef}
                value={htmlContent}
                onChange={e => setHtmlContent(e.target.value)}
                className="w-full min-h-[380px] p-4 rounded-xl border border-slate-200 text-sm font-mono focus:ring-2 focus:ring-indigo-600 focus:outline-none leading-relaxed"
                placeholder="<h1>SOLICITUD DE HISTORIA CLÍNICA</h1>&#10;<p>Yo, {{ fullName }}, identificado con {{ documentType }} {{ documentNumber }}...</p>"
              />
            </div>
          )}

          {/* Subida DOCX a MinIO */}
          {type === 'docx' && (
            <div className="space-y-4 animate-in fade-in p-6 border-2 border-dashed border-blue-200 rounded-xl bg-blue-50/30 text-center">
              <UploadCloud className="h-10 w-10 text-blue-500 mx-auto" />
              <div className="space-y-1">
                <p className="text-sm font-semibold text-slate-700">
                  Sube tu plantilla Word (.docx) — almacenamiento directo en MinIO S3
                </p>
                <p className="text-xs text-slate-500">
                  Escribe variables en tu documento Word como <code className="bg-white px-1 rounded">{'{{ fullName }}'}</code> y la firma como <code className="bg-white px-1 rounded">{'{%firma}'}</code>.
                </p>
              </div>
              <input
                type="file"
                accept=".docx"
                onChange={e => setFile(e.target.files?.[0] || null)}
                className="block w-full max-w-sm mx-auto text-sm text-slate-500 file:mr-4 file:py-2 file:px-4 file:rounded-full file:border-0 file:text-sm file:font-semibold file:bg-blue-100 file:text-blue-700 hover:file:bg-blue-200"
              />
              {file && (
                <p className="text-xs text-blue-700 font-semibold">
                  Archivo listo para subir: {file.name} ({(file.size / 1024).toFixed(0)} KB)
                </p>
              )}
              {initialData?.docx_url && !file && (
                <p className="text-xs text-emerald-700 font-medium inline-flex items-center gap-1.5 bg-emerald-50 border border-emerald-200 px-3 py-1 rounded-full">
                  <CheckCircle2 className="w-3.5 h-3.5" />
                  Archivo actual en MinIO: <span className="font-mono">{initialData.docx_url.split('/').pop()}</span>
                </p>
              )}
            </div>
          )}

          <div className="pt-6 border-t flex justify-end gap-3">
            <Button type="button" variant="outline" onClick={() => router.push(backHref)} disabled={loading}>
              Cancelar
            </Button>
            <Button onClick={handleSave} disabled={loading} className="bg-indigo-600 hover:bg-indigo-700 text-white">
              {loading ? <Loader2 className="h-4 w-4 mr-2 animate-spin" /> : <Save className="h-4 w-4 mr-2" />}
              Guardar Plantilla
            </Button>
          </div>
        </CardContent>
      </Card>
    </div>
  )
}
