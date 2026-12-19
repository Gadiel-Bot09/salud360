'use client'

import { useState, useEffect, useRef, useCallback } from 'react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { useToast } from '@/hooks/use-toast'
import { Loader2, UploadCloud, ShieldCheck, ChevronDown, Building2, FileText, X, CheckCircle2, UserCheck, Check } from 'lucide-react'
import type { FormField, FormTemplate } from '@/lib/form-template'
import { REQUESTED_DOCUMENTS_FIELD_ID, isRequestedDocumentsLabelKey } from '@/lib/requested-documents'
import { SignaturePad } from '@/components/patient/signature-pad'
import Link from 'next/link'

interface BrandColors {
  primary: string
  secondary: string
}

interface PrefillData {
  documentType: string
  fullName: string
  email: string
  phone: string
  dynamicFields: Record<string, string>
}

// ─── Single Labeled File Drop Zone ────────────────────────────────────────────

function LabeledFileZone({
  label, inputName, required, brandColors, multiple,
}: {
  label: string
  inputName: string
  required: boolean
  brandColors: BrandColors
  multiple?: boolean
}) {
  const [files, setFiles] = useState<File[]>([])

  const handleChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    if (e.target.files) setFiles(Array.from(e.target.files))
  }

  const removeFile = (idx: number) => {
    setFiles(prev => prev.filter((_, i) => i !== idx))
  }

  return (
    <div className="space-y-1.5">
      <input type="hidden" name={`filelabel__${inputName}`} value={label} />
      <p className="text-xs font-semibold text-slate-700 flex items-center gap-1">
        <FileText className="h-3 w-3 opacity-60" /> {label}
        {required && <span className="text-red-500 ml-0.5">*</span>}
      </p>
      <label
        className="flex flex-col items-center justify-center gap-2 py-4 px-3 rounded-xl border-2 border-dashed cursor-pointer hover:opacity-80 transition-all"
        style={{ borderColor: `${brandColors.primary}45`, background: `${brandColors.primary}07` }}
      >
        <div className="w-8 h-8 rounded-full flex items-center justify-center shrink-0"
          style={{ background: `${brandColors.primary}18` }}>
          <UploadCloud className="w-4 h-4" style={{ color: brandColors.primary }} />
        </div>
        <p className="text-xs text-slate-500 text-center leading-relaxed">
          {multiple ? 'Clic o arrastre (múltiples archivos)' : 'Clic o arrastre un archivo'}
        </p>
        <input
          type="file"
          name={inputName}
          required={required && files.length === 0}
          multiple={multiple}
          onChange={handleChange}
          className="sr-only"
        />
      </label>
      {files.length > 0 && (
        <ul className="space-y-1 mt-1">
          {files.map((f, i) => (
            <li key={i}
              className="flex items-center gap-2 text-xs rounded-lg px-2.5 py-1.5 border"
              style={{ background: `${brandColors.primary}07`, borderColor: `${brandColors.primary}22` }}
            >
              <FileText className="h-3 w-3 shrink-0" style={{ color: brandColors.primary }} />
              <span className="truncate flex-1 text-slate-700 font-medium">{f.name}</span>
              <span className="text-slate-400 shrink-0">{(f.size / 1024).toFixed(0)} KB</span>
              <button type="button" onClick={() => removeFile(i)} className="shrink-0 text-slate-300 hover:text-red-400 transition-colors ml-1">
                <X className="h-3 w-3" />
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}

// ─── Simple File Drop Zone ────────────────────────────────────────────────────

function SimpleFileZone({
  inputName, required, brandColors, multiple,
}: {
  inputName: string
  required: boolean
  brandColors: BrandColors
  multiple?: boolean
}) {
  const [files, setFiles] = useState<File[]>([])

  const handleChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    if (e.target.files) setFiles(Array.from(e.target.files))
  }

  const removeFile = (idx: number) => {
    setFiles(prev => prev.filter((_, i) => i !== idx))
  }

  return (
    <div className="space-y-2">
      <label
        className="flex flex-col items-center justify-center gap-2 p-6 rounded-xl border-2 border-dashed cursor-pointer hover:opacity-80 transition-all"
        style={{ borderColor: `${brandColors.primary}40`, background: `${brandColors.primary}06` }}
      >
        <div className="w-10 h-10 rounded-full flex items-center justify-center"
          style={{ background: `${brandColors.primary}18` }}>
          <UploadCloud className="w-5 h-5" style={{ color: brandColors.primary }} />
        </div>
        <p className="text-sm text-slate-500 font-medium">Arrastre un documento o haga clic</p>
        {multiple && <p className="text-xs text-slate-400">Puede seleccionar múltiples archivos</p>}
        <input
          type="file"
          name={inputName}
          required={required && files.length === 0}
          multiple={multiple}
          onChange={handleChange}
          className="sr-only"
        />
      </label>
      {files.length > 0 && (
        <ul className="space-y-1">
          {files.map((f, i) => (
            <li key={i}
              className="flex items-center gap-2 text-xs rounded-lg px-2.5 py-1.5 border"
              style={{ background: `${brandColors.primary}07`, borderColor: `${brandColors.primary}22` }}
            >
              <FileText className="h-3 w-3 shrink-0" style={{ color: brandColors.primary }} />
              <span className="truncate flex-1 text-slate-700 font-medium">{f.name}</span>
              <span className="text-slate-400 shrink-0">{(f.size / 1024).toFixed(0)} KB</span>
              <button type="button" onClick={() => removeFile(i)} className="shrink-0 text-slate-300 hover:text-red-400 transition-colors ml-1">
                <X className="h-3 w-3" />
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}

// ─── Multi-Select Document Checklist Field ───────────────────────────────────

function CheckboxGroupField({
  field,
  inputName,
  brandColors,
}: {
  field: FormField
  inputName: string
  brandColors: BrandColors
}) {
  const options = (field.options || []).map(o => o.trim()).filter(Boolean)
  const [selected, setSelected] = useState<string[]>([])
  const [otherChecked, setOtherChecked] = useState(false)
  const [otherText, setOtherText] = useState('')

  const toggleOption = (opt: string) => {
    setSelected(prev => (prev.includes(opt) ? prev.filter(x => x !== opt) : [...prev, opt]))
  }

  const selectAll = () => setSelected([...options])
  const clearAll = () => {
    setSelected([])
    setOtherChecked(false)
    setOtherText('')
  }

  const finalSelected: string[] = [
    ...selected,
    ...(otherChecked && otherText.trim() ? [`Otro: ${otherText.trim()}`] : []),
  ]

  const isHcDocsField =
    field.id === REQUESTED_DOCUMENTS_FIELD_ID ||
    isRequestedDocumentsLabelKey(field.label) ||
    field.type === 'checkbox_group'

  return (
    <div className="space-y-3 rounded-xl border border-slate-200 bg-slate-50/70 p-4">
      <input type="hidden" name={`checkboxgroup__${inputName}`} value={JSON.stringify(finalSelected)} />
      <input type="hidden" name={`checkboxgroup_req__${inputName}`} value={field.required ? '1' : '0'} />
      <input type="hidden" name={`is_hc_docs__${inputName}`} value={isHcDocsField ? '1' : '0'} />

      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-xs text-slate-500">
          {field.placeholder || 'Marque uno o varios documentos que desea solicitar:'}
        </p>
        <div className="flex items-center gap-2">
          {finalSelected.length > 0 && (
            <span
              className="text-[11px] font-bold px-2.5 py-0.5 rounded-full border"
              style={{
                background: `${brandColors.primary}15`,
                borderColor: `${brandColors.primary}35`,
                color: brandColors.primary,
              }}
            >
              {finalSelected.length} seleccionado{finalSelected.length !== 1 ? 's' : ''}
            </span>
          )}
          {options.length >= 3 && (
            <div className="flex items-center gap-1.5 text-[11px]">
              {selected.length < options.length && (
                <button
                  type="button"
                  onClick={selectAll}
                  className="font-semibold hover:underline"
                  style={{ color: brandColors.primary }}
                >
                  Seleccionar todos
                </button>
              )}
              {(selected.length > 0 || otherChecked) && (
                <>
                  {selected.length < options.length && <span className="text-slate-300">·</span>}
                  <button
                    type="button"
                    onClick={clearAll}
                    className="text-slate-400 hover:text-slate-600 font-medium hover:underline"
                  >
                    Limpiar
                  </button>
                </>
              )}
            </div>
          )}
        </div>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
        {options.map((opt) => {
          const isChecked = selected.includes(opt)
          return (
            <button
              key={opt}
              type="button"
              role="checkbox"
              aria-checked={isChecked}
              onClick={() => toggleOption(opt)}
              className="flex items-center gap-2.5 text-left rounded-xl border px-3.5 py-2.5 text-sm transition-all"
              style={
                isChecked
                  ? {
                      borderColor: brandColors.primary,
                      background: `${brandColors.primary}10`,
                      boxShadow: `0 0 0 1px ${brandColors.primary}25`,
                    }
                  : {
                      borderColor: '#e2e8f0',
                      background: '#ffffff',
                    }
              }
            >
              <span
                className="w-5 h-5 rounded-md border flex items-center justify-center shrink-0 transition-colors"
                style={
                  isChecked
                    ? { background: brandColors.primary, borderColor: brandColors.primary }
                    : { background: '#ffffff', borderColor: '#cbd5e1' }
                }
              >
                {isChecked && <Check className="w-3.5 h-3.5 text-white stroke-[3]" />}
              </span>
              <span className={`leading-snug ${isChecked ? 'font-semibold text-slate-900' : 'font-medium text-slate-700'}`}>
                {opt}
              </span>
            </button>
          )
        })}

        {field.allowOtherOption && (
          <button
            type="button"
            role="checkbox"
            aria-checked={otherChecked}
            onClick={() => {
              setOtherChecked(prev => {
                if (prev) setOtherText('')
                return !prev
              })
            }}
            className="flex items-center gap-2.5 text-left rounded-xl border border-dashed px-3.5 py-2.5 text-sm transition-all"
            style={
              otherChecked
                ? {
                    borderColor: brandColors.primary,
                    background: `${brandColors.primary}10`,
                  }
                : {
                    borderColor: '#cbd5e1',
                    background: '#ffffff',
                  }
            }
          >
            <span
              className="w-5 h-5 rounded-md border flex items-center justify-center shrink-0 transition-colors"
              style={
                otherChecked
                  ? { background: brandColors.primary, borderColor: brandColors.primary }
                  : { background: '#ffffff', borderColor: '#cbd5e1' }
              }
            >
              {otherChecked && <Check className="w-3.5 h-3.5 text-white stroke-[3]" />}
            </span>
            <span className={`leading-snug ${otherChecked ? 'font-semibold text-slate-900' : 'font-medium text-slate-600'}`}>
              Otro documento (especificar)
            </span>
          </button>
        )}
      </div>

      {field.allowOtherOption && otherChecked && (
        <div className="pt-1 animate-in fade-in slide-in-from-top-1 duration-200">
          <Input
            type="text"
            required
            value={otherText}
            onChange={(e) => setOtherText(e.target.value)}
            placeholder="Escriba el nombre del documento adicional que solicita (ej: Hoja de anestesia, Patología...)"
            className="h-10 bg-white"
            style={{ '--tw-ring-color': brandColors.primary } as React.CSSProperties}
          />
        </div>
      )}

      {field.required && finalSelected.length === 0 && (
        <p className="text-[11px] text-slate-400">
          * Seleccione al menos una opción para poder radicar su solicitud.
        </p>
      )}
    </div>
  )
}

// ─── Field Renderer ────────────────────────────────────────────────────────────
// prefillValue: value to pre-populate this field (from patient lookup)
// onDocNumberChange: callback when document number changes (to trigger lookup)

function FieldRenderer({
  field, namePrefix, brandColors, prefillValue, onDocNumberChange, canal
}: {
  field: FormField
  namePrefix?: string
  brandColors: BrandColors
  prefillValue?: string
  onDocNumberChange?: (val: string) => void
  canal?: 'online' | 'presencial'
}) {
  const [selectedOption, setSelectedOption] = useState(prefillValue || '')
  const inputName = namePrefix ? `${namePrefix}__${field.id}` : (field.systemRole || field.id)
  const base = `flex w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm transition-colors
    focus:outline-none focus:ring-2 focus:border-transparent`

  const activeSubFields = field.hasConditionalOptions
    ? (field.conditionalOptions?.find((o) => o.value === selectedOption)?.fields ?? [])
    : []

  const isWide =
    field.type === 'file' ||
    field.type === 'textarea' ||
    field.type === 'signature' ||
    field.type === 'checkbox_group' ||
    Boolean(field.hasConditionalOptions)

  const fileLabels = field.type === 'file' && field.options && field.options.length > 0
    ? field.options.filter(Boolean)
    : []

  // Sync selectedOption when prefillValue changes (after patient lookup)
  useEffect(() => {
    if (prefillValue !== undefined) setSelectedOption(prefillValue)
  }, [prefillValue])

  return (
    <>
      <input type="hidden" name={`label__${inputName}`} value={field.label} />
      <div className={`space-y-2 ${isWide ? 'md:col-span-2' : ''}`}>
        <Label className="flex items-center gap-1 font-medium text-slate-700 text-sm">
          {field.label}
          {field.required && <span className="text-red-500">*</span>}
        </Label>

        {/* Document number — controlled so parent can detect changes for lookup */}
        {field.type === 'text' && field.systemRole === 'documentNumber' && (
          <Input
            name={inputName}
            required={field.required}
            placeholder={field.placeholder}
            defaultValue={prefillValue || ''}
            className="h-10"
            style={{ '--tw-ring-color': brandColors.primary } as React.CSSProperties}
            onChange={e => onDocNumberChange?.(e.target.value)}
          />
        )}

        {/* Phone number — only digits, exactly 10 characters */}
        {field.type === 'text' && field.systemRole === 'phone' && (() => {
          const [phoneVal, setPhoneVal] = useState(prefillValue || '')
          const [phoneTouched, setPhoneTouched] = useState(false)
          const phoneError = phoneTouched && phoneVal.length > 0 && phoneVal.length !== 10
          const handlePhoneChange = (e: React.ChangeEvent<HTMLInputElement>) => {
            // Strip non-digits and enforce max 10
            const digits = e.target.value.replace(/\D/g, '').slice(0, 10)
            setPhoneVal(digits)
          }
          return (
            <div className="space-y-1">
              <div className="relative">
                <Input
                  key={prefillValue}
                  name={inputName}
                  required={field.required}
                  type="tel"
                  inputMode="numeric"
                  placeholder="Ej: 3001234567"
                  value={phoneVal}
                  maxLength={10}
                  pattern="\d{10}"
                  onChange={handlePhoneChange}
                  onBlur={() => setPhoneTouched(true)}
                  className={`h-10 pr-14 ${phoneError ? 'border-red-400 focus-visible:ring-red-400' : ''}`}
                  style={{ '--tw-ring-color': brandColors.primary } as React.CSSProperties}
                />
                <span className={`absolute right-3 top-1/2 -translate-y-1/2 text-xs font-mono font-semibold tabular-nums ${
                  phoneVal.length === 10 ? 'text-emerald-600' : phoneVal.length > 0 ? 'text-amber-500' : 'text-slate-300'
                }`}>
                  {phoneVal.length}/10
                </span>
              </div>
              {phoneError && (
                <p className="text-xs text-red-500 flex items-center gap-1">
                  ⚠ El teléfono debe tener exactamente 10 dígitos (ej: 3001234567)
                </p>
              )}
              {phoneVal.length === 10 && (
                <p className="text-xs text-emerald-600 flex items-center gap-1">
                  ✓ Número válido
                </p>
              )}
            </div>
          )
        })()}

        {/* Regular text (not document number, not phone) */}
        {field.type === 'text' && field.systemRole !== 'documentNumber' && field.systemRole !== 'phone' && (
          <Input
            key={prefillValue}
            name={inputName}
            required={field.required}
            placeholder={field.placeholder}
            defaultValue={prefillValue || ''}
            className="h-10"
            style={{ '--tw-ring-color': brandColors.primary } as React.CSSProperties}
          />
        )}

        {field.type === 'email' && (
          <Input
            key={prefillValue}
            type="email"
            name={inputName}
            required={field.required}
            placeholder={field.placeholder}
            defaultValue={prefillValue || ''}
            className="h-10"
            style={{ '--tw-ring-color': brandColors.primary } as React.CSSProperties}
          />
        )}
        {field.type === 'number' && (
          <Input
            key={prefillValue}
            type="number"
            name={inputName}
            required={field.required}
            placeholder={field.placeholder}
            defaultValue={prefillValue || ''}
            className="h-10"
            style={{ '--tw-ring-color': brandColors.primary } as React.CSSProperties}
          />
        )}
        {field.type === 'date' && (
          <Input
            type="date"
            name={inputName}
            required={field.required}
            defaultValue={prefillValue || ''}
            className="h-10"
            style={{ '--tw-ring-color': brandColors.primary } as React.CSSProperties}
          />
        )}

        {field.type === 'textarea' && (
          <textarea
            key={prefillValue}
            name={inputName}
            required={field.required}
            placeholder={field.placeholder}
            rows={3}
            defaultValue={prefillValue || ''}
            className={`${base} h-auto resize-none focus:ring-2`}
            style={{ '--tw-ring-color': brandColors.primary } as React.CSSProperties}
          />
        )}

        {field.type === 'signature' && (
          <SignaturePad name={inputName} required={field.required} brandColors={brandColors} />
        )}

        {field.type === 'checkbox_group' && (
          <CheckboxGroupField field={field} inputName={inputName} brandColors={brandColors} />
        )}

        {/* Simple select — controlled so prefill works */}
        {field.type === 'select' && !field.hasConditionalOptions && field.options && (() => {
          let renderedOptions = field.options
          
          if (field.label === 'Tipo de Solicitud') {
            if (canal === 'presencial') {
              if (!renderedOptions.includes('Demanda inducida')) {
                renderedOptions = [...renderedOptions, 'Demanda inducida']
              }
            } else {
              renderedOptions = renderedOptions.filter(o => o !== 'Demanda inducida')
            }
          }

          return (
            <div className="relative">
              <select
                name={inputName}
                required={field.required}
                value={selectedOption}
                onChange={e => setSelectedOption(e.target.value)}
                className={`${base} h-10 appearance-none pr-8`}
                style={{ '--tw-ring-color': brandColors.primary } as React.CSSProperties}
              >
                <option value="" disabled>Seleccione una opción...</option>
                {renderedOptions.map((o, i) => <option key={i} value={o}>{o}</option>)}
              </select>
              <ChevronDown className="pointer-events-none absolute right-3 top-3 h-4 w-4 text-slate-400" />
            </div>
          )
        })()}

        {/* Conditional select */}
        {field.type === 'select' && field.hasConditionalOptions && field.conditionalOptions && (
          <div className="relative">
            <select
              name={inputName}
              required={field.required}
              value={selectedOption}
              onChange={(e) => setSelectedOption(e.target.value)}
              className={`${base} h-10 appearance-none pr-8`}
            >
              <option value="" disabled>Seleccione una opción...</option>
              {field.conditionalOptions.map((o, i) => <option key={i} value={o.value}>{o.value}</option>)}
            </select>
            <ChevronDown className="pointer-events-none absolute right-3 top-3 h-4 w-4 text-slate-400" />
          </div>
        )}

        {/* File fields */}
        {field.type === 'file' && fileLabels.length > 0 && (
          <div className="space-y-3 rounded-xl border border-slate-100 bg-slate-50/60 p-3">
            <p className="text-[11px] font-semibold text-slate-400 uppercase tracking-wider">Documentos requeridos</p>
            {fileLabels.map((lbl, idx) => (
              <LabeledFileZone
                key={idx}
                label={lbl}
                inputName={`${inputName}__lbl${idx}`}
                required={field.required}
                brandColors={brandColors}
                multiple={field.allowMultipleFiles}
              />
            ))}
          </div>
        )}

        {field.type === 'file' && fileLabels.length === 0 && (
          <SimpleFileZone
            inputName={inputName}
            required={field.required}
            brandColors={brandColors}
            multiple={field.allowMultipleFiles}
          />
        )}
      </div>

      {/* Conditional sub-fields */}
      {activeSubFields.length > 0 && (
        <div
          className="md:col-span-2 rounded-xl border p-4 space-y-4 animate-in fade-in slide-in-from-top-2 duration-300"
          style={{ borderColor: `${brandColors.primary}30`, background: `${brandColors.primary}08` }}
        >
          <p className="text-xs font-semibold uppercase tracking-wider" style={{ color: brandColors.primary }}>
            Información adicional — {selectedOption}
          </p>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {activeSubFields.map((sub) => {
              const subInputName = `cond__${field.id}__${sub.id}`
              const subFullWidth = sub.type === 'file' || sub.type === 'textarea' || sub.type === 'signature'
              return (
              <div key={sub.id} className={`space-y-2 ${subFullWidth ? 'md:col-span-2' : ''}`}>
                <input type="hidden" name={`label__${subInputName}`} value={`${field.label} - ${sub.label}`} />
                {sub.type === 'file' && (
                  <input type="hidden" name={`filelabel__${subInputName}`} value={`${selectedOption} — ${sub.label}`} />
                )}
                <Label className="flex items-center gap-1 font-medium text-slate-700 text-sm">
                  {sub.label}{sub.required && <span className="text-red-500">*</span>}
                </Label>
                {sub.type === 'text' && <Input name={subInputName} required={sub.required} placeholder={sub.placeholder} />}
                {sub.type === 'email' && <Input type="email" name={subInputName} required={sub.required} placeholder={sub.placeholder} />}
                {sub.type === 'number' && <Input type="number" name={subInputName} required={sub.required} placeholder={sub.placeholder} />}
                {sub.type === 'date' && <Input type="date" name={subInputName} required={sub.required} />}
                {sub.type === 'textarea' && (
                  <textarea name={subInputName} required={sub.required} placeholder={sub.placeholder} rows={3}
                    className={`${base} h-auto resize-none`} />
                )}
                {sub.type === 'file' && (
                  <SimpleFileZone inputName={subInputName} required={sub.required} brandColors={brandColors} />
                )}
                {sub.type === 'signature' && (
                  <SignaturePad name={subInputName} required={sub.required} brandColors={brandColors} />
                )}
              </div>
              )
            })}
          </div>
        </div>
      )}
    </>
  )
}

// ─── Request Type Selector ─────────────────────────────────────────────────────

function RequestTypeSection({
  template, onChange, brandColors, shouldShow
}: {
  template: FormTemplate
  onChange: (type: import('@/lib/form-template').RequestType | undefined) => void
  brandColors: BrandColors
  shouldShow: (field: FormField) => boolean
}) {
  const [selectedId, setSelectedId] = useState('')
  const selectedType = template.requestTypes.find(rt => rt.id === selectedId)
  const selectedLabel = selectedType?.label || ''

  const handleChange = (id: string) => {
    setSelectedId(id)
    const type = template.requestTypes.find(rt => rt.id === id)
    onChange(type)
  }

  const base = `flex w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm transition-colors
    focus:outline-none focus:ring-2 focus:border-transparent`

  return (
    <>
      <input type="hidden" name="requestType" value={selectedLabel} />
      <div className="space-y-2">
        <Label className="font-semibold text-slate-700 text-sm">
          Trámite a Solicitar <span className="text-red-500">*</span>
        </Label>
        <div className="relative">
          <select
            name="_requestTypeId"
            required
            value={selectedId}
            onChange={(e) => handleChange(e.target.value)}
            className={`${base} h-11 appearance-none pr-8`}
            style={{ '--tw-ring-color': brandColors.primary } as React.CSSProperties}
          >
            <option value="" disabled>Seleccione el tipo de trámite...</option>
            {template.requestTypes.map(rt => <option key={rt.id} value={rt.id}>{rt.label}</option>)}
          </select>
          <ChevronDown className="pointer-events-none absolute right-3 top-3.5 h-4 w-4 text-slate-400" />
        </div>
      </div>
    </>
  )
}

// ─── Main Request Form ────────────────────────────────────────────────────────

export function RequestForm({
  institutionId,
  institutionName,
  institutionLogoUrl,
  institutionSlug,
  template,
  brandColors: externalColors,
  canal = 'online',
}: {
  institutionId: string
  institutionName: string
  institutionLogoUrl?: string
  institutionSlug: string
  template: FormTemplate
  brandColors?: BrandColors
  canal?: 'online' | 'presencial'
}) {
  const [submitting, setSubmitting] = useState(false)
  const [uploadStatus, setUploadStatus] = useState<string | null>(null)
  const [successRadicado, setSuccessRadicado] = useState<string | null>(null)
  const [selectedRequestType, setSelectedRequestType] = useState<import('@/lib/form-template').RequestType | undefined>(undefined)
  const [formValues, setFormValues] = useState<Record<string, string>>({})

  // ── Patient auto-fill state ───────────────────────────────────────────────
  const [prefill, setPrefill] = useState<PrefillData | null>(null)
  const [lookupStatus, setLookupStatus] = useState<'idle' | 'loading' | 'found' | 'not-found'>('idle')
  const debounceRef = useRef<ReturnType<typeof setTimeout> | null>(null)

  // CAPTCHA
  const [captchaA, setCaptchaA] = useState(0)
  const [captchaB, setCaptchaB] = useState(0)
  const [captchaInput, setCaptchaInput] = useState('')
  const [captchaError, setCaptchaError] = useState(false)

  const { toast } = useToast()

  const handleFormChange = (e: React.ChangeEvent<HTMLFormElement>) => {
    const target = e.target as unknown as HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement
    if (target.name && !target.name.startsWith('filelabel__') && target.type !== 'file') {
      setFormValues(prev => ({ ...prev, [target.name]: target.value }))
    }
  }

  const shouldShow = (field: import('@/lib/form-template').FormField) => {
    if (!field.visibilityCondition) return true
    const parent = template.fields.find(f => f.id === field.visibilityCondition!.fieldId)
    if (!parent) return true
    const parentName = parent.systemRole || parent.id
    const parentValue = formValues[parentName]?.trim().toLowerCase() || ''
    const expectedValues = field.visibilityCondition.equalsValue.split(',').map(v => v.trim().toLowerCase())
    return expectedValues.includes(parentValue)
  }

  const brandColors: BrandColors = externalColors ?? { primary: '#0f766e', secondary: '#134e4a' }
  const initial = institutionName?.charAt(0)?.toUpperCase() || 'I'

  useEffect(() => {
    setCaptchaA(Math.floor(Math.random() * 10) + 1)
    setCaptchaB(Math.floor(Math.random() * 10) + 1)
  }, [])

  function regenerateCaptcha() {
    setCaptchaA(Math.floor(Math.random() * 10) + 1)
    setCaptchaB(Math.floor(Math.random() * 10) + 1)
    setCaptchaInput('')
  }

  // ── Patient lookup on document number change ──────────────────────────────
  const handleDocNumberChange = useCallback((value: string) => {
    if (debounceRef.current) clearTimeout(debounceRef.current)

    if (value.length < 5) {
      setLookupStatus('idle')
      setPrefill(null)
      return
    }

    setLookupStatus('loading')

    debounceRef.current = setTimeout(async () => {
      try {
        const res = await fetch(`/api/patient/lookup?documentNumber=${encodeURIComponent(value)}&institutionId=${encodeURIComponent(institutionId)}`)
        const data = await res.json()

        if (data.found) {
          setPrefill(data as PrefillData)
          setLookupStatus('found')
        } else {
          setPrefill(null)
          setLookupStatus('not-found')
        }
      } catch {
        setLookupStatus('idle')
      }
    }, 600)
  }, [institutionId])

  // Helper: get the prefill value for a given field
  const getPrefillValue = (field: FormField): string | undefined => {
    if (!prefill) return undefined
    switch (field.systemRole) {
      case 'documentType': return prefill.documentType
      case 'fullName':     return prefill.fullName
      case 'email':        return prefill.email
      case 'phone':        return prefill.phone
      default:
        // For dynamic fields (e.g. "Entidad / EPS"), look up by label in dynamicFields
        return prefill.dynamicFields[field.label] ?? undefined
    }
  }

  // Helper: auto-optimize high-resolution images from mobile cameras before upload
  async function compressImageIfNeeded(file: File): Promise<File> {
    if (!file.type.startsWith('image/') || file.size < 1.2 * 1024 * 1024) {
      return file
    }
    if (file.type === 'image/svg+xml' || file.type === 'image/gif') {
      return file
    }

    return new Promise((resolve) => {
      const reader = new FileReader()
      reader.onload = (e) => {
        const img = new Image()
        img.onload = () => {
          const MAX_DIM = 1920
          let { width, height } = img

          if (width > height && width > MAX_DIM) {
            height = Math.round((height * MAX_DIM) / width)
            width = MAX_DIM
          } else if (height > MAX_DIM) {
            width = Math.round((width * MAX_DIM) / height)
            height = MAX_DIM
          }

          const canvas = document.createElement('canvas')
          canvas.width = width
          canvas.height = height
          const ctx = canvas.getContext('2d')
          if (!ctx) return resolve(file)

          ctx.drawImage(img, 0, 0, width, height)
          canvas.toBlob(
            (blob) => {
              if (!blob || blob.size >= file.size) {
                return resolve(file)
              }
              const compressed = new File([blob], file.name.replace(/\.[^.]+$/, '.jpg'), {
                type: 'image/jpeg',
                lastModified: Date.now(),
              })
              resolve(compressed)
            },
            'image/jpeg',
            0.85
          )
        }
        img.onerror = () => resolve(file)
        img.src = e.target?.result as string
      }
      reader.onerror = () => resolve(file)
      reader.readAsDataURL(file)
    })
  }

  async function handleSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault()

    if (parseInt(captchaInput) !== (captchaA + captchaB)) {
      setCaptchaError(true)
      regenerateCaptcha()
      toast({ title: 'Error de Verificación', description: 'El CAPTCHA matemático es incorrecto. Inténtalo de nuevo.', variant: 'destructive' })
      return
    }
    setCaptchaError(false)

    setSubmitting(true)
    setUploadStatus('Validando información...')

    const formData = new FormData(e.currentTarget)
    formData.append('institutionId', institutionId)
    formData.append('canal', canal)

    // Validar campos obligatorios de selección múltiple (checkbox_group) antes de subir archivos
    for (const [k, v] of Array.from(formData.entries())) {
      if (k.startsWith('checkboxgroup_req__') && v === '1') {
        const baseKey = k.replace('checkboxgroup_req__', '')
        const rawJson = (formData.get(`checkboxgroup__${baseKey}`) as string) || '[]'
        let parsed: string[] = []
        try {
          const arr = JSON.parse(rawJson)
          if (Array.isArray(arr)) parsed = arr.filter(Boolean)
        } catch { /* fallback empty */ }
        if (parsed.length === 0) {
          const fieldLabel = (formData.get(`label__${baseKey}`) as string) || 'Documentos Clínicos Solicitados'
          toast({
            title: 'Selección Requerida',
            description: `Por favor seleccione al menos una opción en «${fieldLabel}».`,
            variant: 'destructive',
          })
          setSubmitting(false)
          setUploadStatus(null)
          return
        }
      }
    }

    try {
      // 1. Extract all attached files from formData to upload directly to MinIO
      const rawEntries = Array.from(formData.entries())
      const filesToPresign: { inputKey: string; file: File; docLabel: string }[] = []

      for (const [k, v] of rawEntries) {
        if (v instanceof File && v.size > 0) {
          const docLabel = (formData.get(`filelabel__${k}`) as string) || (formData.get(`label__${k}`) as string) || ''
          
          if (v.size > 40 * 1024 * 1024) {
            toast({
              title: 'Archivo Demasiado Grande',
              description: `El archivo "${v.name}" supera 40 MB. Por favor adjunta un archivo más liviano o comprimido.`,
              variant: 'destructive',
            })
            setSubmitting(false)
            setUploadStatus(null)
            return
          }

          filesToPresign.push({ inputKey: k, file: v, docLabel })
          // Remove binary payload from formData to bypass Vercel 4.5 MB payload limit
          formData.delete(k)
        }
      }

      const preUploadedResults: Array<{
        fileName: string
        key: string
        fileType: string
        fileSize: number
        docLabel: string
      }> = []

      // 2. Direct S3 Upload via Presigned URLs
      if (filesToPresign.length > 0) {
        setUploadStatus(`Optimizando ${filesToPresign.length} documento${filesToPresign.length > 1 ? 's' : ''}...`)

        // Client-side image compression for heavy phone photos
        const processedFiles = await Promise.all(
          filesToPresign.map(async (item) => {
            const optimized = await compressImageIfNeeded(item.file)
            return { ...item, file: optimized }
          })
        )

        // Request presigned upload URLs
        setUploadStatus('Conectando con almacenamiento seguro...')
        const presignRes = await fetch('/api/requests/presign', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            institutionId,
            files: processedFiles.map((pf, idx) => ({
              id: String(idx),
              name: pf.file.name,
              type: pf.file.type || 'application/octet-stream',
              size: pf.file.size,
              docLabel: pf.docLabel,
            })),
          }),
        })

        if (!presignRes.ok) {
          const errData = await presignRes.json().catch(() => null)
          throw new Error(errData?.error || 'No fue posible autorizar la subida segura de archivos.')
        }

        const presignData = await presignRes.json()
        const presignedList = presignData.files || []

        // Upload each file directly to Contabo MinIO S3
        for (let i = 0; i < processedFiles.length; i++) {
          const { file, docLabel } = processedFiles[i]
          const target = presignedList[i]
          if (!target?.uploadUrl) {
            throw new Error(`Enlace de subida no disponible para "${file.name}".`)
          }

          const labelText = docLabel ? ` (${docLabel})` : ''
          setUploadStatus(`Subiendo archivo ${i + 1} de ${processedFiles.length}${labelText}...`)

          const uploadRes = await fetch(target.uploadUrl, {
            method: 'PUT',
            headers: {
              'Content-Type': file.type || 'application/octet-stream',
            },
            body: file,
          })

          if (!uploadRes.ok) {
            throw new Error(`Fallo al subir el archivo "${file.name}" a Contabo S3 (código ${uploadRes.status}).`)
          }

          preUploadedResults.push({
            fileName: file.name,
            key: target.key,
            fileType: file.type || 'application/octet-stream',
            fileSize: file.size,
            docLabel,
          })
        }

        formData.append('preUploadedFiles', JSON.stringify(preUploadedResults))
      }

      // 3. Final submission (lightweight JSON/FormData payload, finishes in milliseconds)
      setUploadStatus('Generando radicado médico oficial...')
      const res = await fetch('/api/requests/submit', { method: 'POST', body: formData })

      if (!res.ok) {
        if (res.status === 413) {
          throw new Error('El tamaño de los datos supera el límite permitido. Por favor intente con archivos más livianos.')
        }
        if (res.status === 504) {
          throw new Error('El servidor tardó demasiado tiempo en responder. Verifique su conexión e intente nuevamente.')
        }
        const errJson = await res.json().catch(() => null)
        throw new Error(errJson?.error || `Error del servidor (código ${res.status}).`)
      }

      const result = await res.json()
      if (result.success) {
        setSuccessRadicado(result.radicado)
      } else {
        toast({ title: 'Error al Radicar', description: result.error || 'No fue posible registrar la solicitud.', variant: 'destructive' })
      }
    } catch (err: any) {
      console.error('Error submitting request:', err)
      toast({
        title: 'Error de Radicación',
        description: err?.message || 'Ocurrió un error inesperado al procesar la solicitud. Por favor verifique su conexión e intente nuevamente.',
        variant: 'destructive',
      })
    } finally {
      setSubmitting(false)
      setUploadStatus(null)
    }
  }

  // ─── Success screen ────────────────────────────────────────────────────────
  if (successRadicado) {
    return (
      <div className="py-12 px-6 flex flex-col items-center justify-center text-center space-y-4">
        <div
          className="w-20 h-20 rounded-full flex items-center justify-center shadow-xl mb-2"
          style={{ background: `linear-gradient(135deg, ${brandColors.primary}, ${brandColors.secondary})` }}
        >
          <ShieldCheck className="w-10 h-10 text-white" />
        </div>
        <h2 className="text-3xl font-bold text-slate-800">¡Solicitud Radicada!</h2>
        <p className="text-slate-600 max-w-sm">
          Su solicitud ha sido recibida por <b>{institutionName}</b>. Un correo de confirmación ha sido enviado.
        </p>
        <div
          className="border py-4 px-8 rounded-xl font-mono tracking-widest text-2xl font-bold my-4 shadow-sm"
          style={{
            background: `${brandColors.primary}10`,
            borderColor: `${brandColors.primary}30`,
            color: brandColors.primary,
          }}
        >
          {successRadicado}
        </div>
        <p className="text-xs text-slate-400">Conserve este número para consultas futuras.</p>
        <Button
          variant="outline" onClick={() => window.location.reload()}
          className="mt-8"
          style={{ borderColor: `${brandColors.primary}40`, color: brandColors.primary }}
        >
          Radicar Nueva Solicitud
        </Button>
      </div>
    )
  }

  const slug = institutionSlug

  // ─── Form ──────────────────────────────────────────────────────────────────
  return (
    <form onSubmit={handleSubmit} onChange={handleFormChange} className="space-y-6 animate-in fade-in zoom-in-95 duration-500">
      <div className="space-y-4">
        {/* Institution badge */}
        <div
          className="flex items-center gap-3 p-3 rounded-xl border"
          style={{ background: `${brandColors.primary}08`, borderColor: `${brandColors.primary}25` }}
        >
          <div
            className="w-9 h-9 rounded-lg flex items-center justify-center shrink-0 overflow-hidden"
            style={{ background: `${brandColors.primary}20` }}
          >
            {institutionLogoUrl ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img src={institutionLogoUrl} alt={institutionName} className="w-full h-full object-cover" />
            ) : (
              <span className="font-bold text-sm" style={{ color: brandColors.primary }}>{initial}</span>
            )}
          </div>
          <div>
            <p className="text-xs text-slate-500">Institución receptora</p>
            <p className="text-sm font-bold text-slate-800">{institutionName}</p>
          </div>
          <div className="ml-auto">
            <Building2 className="h-4 w-4 text-slate-300" />
          </div>
        </div>

        {/* Request type selector */}
        {template.requestTypes.length > 0 && (
          <RequestTypeSection template={template} onChange={setSelectedRequestType} brandColors={brandColors} shouldShow={shouldShow} />
        )}
      </div>

      {/* ── Patient auto-fill banner ─────────────────────────────────────── */}
      {lookupStatus === 'loading' && (
        <div className="flex items-center gap-3 px-4 py-3 rounded-xl border border-slate-200 bg-slate-50 text-sm text-slate-500 animate-pulse">
          <Loader2 className="h-4 w-4 animate-spin shrink-0" style={{ color: brandColors.primary }} />
          Buscando datos del paciente...
        </div>
      )}
      {lookupStatus === 'found' && prefill && (
        <div
          className="flex items-center gap-3 px-4 py-3 rounded-xl border text-sm animate-in fade-in slide-in-from-top-2 duration-300"
          style={{ borderColor: `${brandColors.primary}40`, background: `${brandColors.primary}08` }}
        >
          <UserCheck className="h-5 w-5 shrink-0" style={{ color: brandColors.primary }} />
          <div className="flex-1 min-w-0">
            <p className="font-semibold text-slate-800 truncate">
              ✅ Datos completados — {prefill.fullName || 'Paciente encontrado'}
            </p>
            <p className="text-xs text-slate-500 mt-0.5">Puede editar cualquier campo antes de enviar.</p>
          </div>
          <CheckCircle2 className="h-4 w-4 shrink-0" style={{ color: brandColors.primary }} />
        </div>
      )}

      {/* All template fields */}
      <div className="space-y-4">
        <div className="flex items-center gap-2">
          <div className="w-1 h-5 rounded-full" style={{ background: brandColors.primary }} />
          <h3 className="text-base font-semibold text-slate-700">Información del Solicitante</h3>
          {lookupStatus === 'loading' && <Loader2 className="h-3.5 w-3.5 animate-spin ml-1 text-slate-400" />}
        </div>
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {template.fields.map(field => {
            if (selectedRequestType?.onlySystemFields && !field.systemRole) return null
            if (!shouldShow(field)) return null
            return (
              <FieldRenderer
                key={field.id}
                field={field}
                brandColors={brandColors}
                prefillValue={getPrefillValue(field)}
                onDocNumberChange={field.systemRole === 'documentNumber' ? handleDocNumberChange : undefined}
                canal={canal}
              />
            )
          })}
        </div>
      </div>

      {/* Conditional fields for the selected request type (e.g. Historia Clínica: Tipo de Solicitante + anexos + Firma Digital) */}
      {selectedRequestType && selectedRequestType.conditionalFields.length > 0 && (
        <div
          className="rounded-xl border p-4 md:p-5 space-y-4 animate-in fade-in slide-in-from-top-2 duration-300"
          style={{ borderColor: `${brandColors.primary}30`, background: `${brandColors.primary}08` }}
        >
          <p className="text-xs font-bold uppercase tracking-wider flex items-center gap-2"
            style={{ color: brandColors.primary }}>
            <span className="w-1.5 h-1.5 rounded-full" style={{ background: brandColors.primary }} />
            Información requerida — {selectedRequestType.label}
          </p>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {selectedRequestType.conditionalFields.map(cf => {
              if (!shouldShow(cf)) return null
              return (
                <FieldRenderer
                  key={`${selectedRequestType.id}-${cf.id}`}
                  field={cf}
                  namePrefix={`rt__${selectedRequestType.id}`}
                  brandColors={brandColors}
                  canal={canal}
                />
              )
            })}
          </div>
        </div>
      )}

      <div className="border-t border-slate-100 pt-6 space-y-5">
        {/* Privacy checkbox */}
        <div className="flex items-start gap-3 bg-slate-50 p-4 rounded-xl border border-slate-100">
          <input
            type="checkbox"
            id="privacy_policy"
            name="privacy_policy"
            required
            className="mt-1 h-4 w-4 rounded border-slate-300 text-teal-600 focus:ring-teal-600 cursor-pointer"
            style={{ accentColor: brandColors.primary }}
          />
          <Label htmlFor="privacy_policy" className="text-xs text-slate-600 leading-relaxed cursor-pointer font-medium">
            He leído y acepto la{' '}
            <Link
              href={`/portal/${slug}/privacy`}
              target="_blank"
              className="underline font-bold hover:opacity-80 transition-opacity"
              style={{ color: brandColors.primary }}
              onClick={(e) => e.stopPropagation()}
            >
              política de tratamiento de datos personales
            </Link>{' '}
            en cumplimiento con la normatividad colombiana (Ley 1581 de 2012). Entiendo que estos datos serán usados para procesar mi solicitud de salud.
          </Label>
        </div>

        {/* CAPTCHA */}
        <div className={`flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3 p-4 rounded-xl border ${captchaError ? 'border-red-300 bg-red-50' : 'border-slate-200 bg-white'}`}>
          <div className="flex flex-col">
            <span className="text-[11px] font-bold text-slate-500 uppercase tracking-wider mb-1">Verificación Antispam</span>
            <p className="text-sm font-semibold text-slate-800">
              ¿Cuánto es <span className="text-lg mx-1" style={{ color: brandColors.primary }}>{captchaA} + {captchaB}</span>?
            </p>
          </div>
          <Input
            type="number"
            required
            value={captchaInput}
            onChange={(e) => setCaptchaInput(e.target.value)}
            placeholder="="
            className={`w-full sm:w-24 text-center text-lg font-bold ${captchaError ? 'border-red-400 focus-visible:ring-red-400' : ''}`}
            style={!captchaError ? { '--tw-ring-color': brandColors.primary } as React.CSSProperties : undefined}
          />
        </div>
      </div>

      {/* Submit */}
      <div className="pt-2">
        <button
          type="submit"
          disabled={submitting}
          className="w-full flex items-center justify-center gap-2 py-3.5 px-6 rounded-xl text-base font-bold text-white shadow-lg hover:shadow-xl hover:-translate-y-0.5 active:translate-y-0 transition-all disabled:opacity-60 disabled:cursor-not-allowed"
          style={{
            background: submitting
              ? `${brandColors.primary}80`
              : `linear-gradient(135deg, ${brandColors.primary} 0%, ${brandColors.secondary} 100%)`,
          }}
        >
          {submitting
            ? <><Loader2 className="h-5 w-5 animate-spin shrink-0" /> <span className="truncate">{uploadStatus || 'Generando Radicado Seguro...'}</span></>
            : 'Radicar Solicitud Médica'}
        </button>
      </div>
    </form>
  )
}
