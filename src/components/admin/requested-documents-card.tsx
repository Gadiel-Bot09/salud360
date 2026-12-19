'use client'

import { useState, useTransition } from 'react'
import { useRouter } from 'next/navigation'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { updateRequestDocumentsCuration } from '@/app/admin/requests/audit-actions'
import {
  getAuditConfirmedDocuments,
  getExcludedDocuments,
  type DocumentCurationMeta,
  type RequestedDocumentItem,
} from '@/lib/requested-documents'
import { formatCO } from '@/lib/utils'
import {
  ClipboardList,
  CheckCircle2,
  Edit3,
  Plus,
  Check,
  Loader2,
  ChevronDown,
  ChevronRight,
  Ban,
  Building2,
} from 'lucide-react'

interface Props {
  requestId: string
  items: RequestedDocumentItem[]
  curationMeta: DocumentCurationMeta | null
  assignedAreaName?: string | null
  canEditDocuments: boolean
  hideExcludedForAuditor?: boolean
  catalogOptions: string[]
}

export function RequestedDocumentsCard({
  requestId,
  items,
  curationMeta,
  assignedAreaName = null,
  canEditDocuments,
  hideExcludedForAuditor = false,
  catalogOptions,
}: Props) {
  const router = useRouter()
  const [isPending, startTransition] = useTransition()
  const [editing, setEditing] = useState(false)
  const [showExcluded, setShowExcluded] = useState(false)

  const confirmedDocs = getAuditConfirmedDocuments(items)
  const excludedDocs = getExcludedDocuments(items)

  const [selectedLabels, setSelectedLabels] = useState<string[]>(() =>
    confirmedDocs.map(d => d.label)
  )
  const [customDocInput, setCustomDocInput] = useState('')
  const [editNotes, setEditNotes] = useState('')
  const [feedback, setFeedback] = useState<{ type: 'ok' | 'err'; text: string } | null>(null)

  // Si no hay documentos registrados y el usuario no puede editar, ocultar la tarjeta
  if (items.length === 0 && !canEditDocuments) return null
  if (items.length === 0 && !editing) return null

  const norm = (s: string) =>
    s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().trim()

  const isSelected = (label: string) => selectedLabels.some(l => norm(l) === norm(label))

  const toggleLabel = (label: string) => {
    setSelectedLabels(prev =>
      prev.some(l => norm(l) === norm(label))
        ? prev.filter(l => norm(l) !== norm(label))
        : [...prev, label]
    )
  }

  const addCustomDoc = () => {
    const clean = customDocInput.trim()
    if (!clean) return
    if (!isSelected(clean)) {
      setSelectedLabels(prev => [...prev, clean])
    }
    setCustomDocInput('')
  }

  const startEditing = () => {
    setSelectedLabels(confirmedDocs.map(d => d.label))
    setEditNotes('')
    setFeedback(null)
    setEditing(true)
  }

  const handleSave = () => {
    setFeedback(null)
    startTransition(async () => {
      const res = await updateRequestDocumentsCuration({
        requestId,
        selectedDocuments: selectedLabels,
        notes: editNotes,
      })
      if (!res.success) {
        setFeedback({ type: 'err', text: res.error || 'No se pudieron guardar los cambios.' })
        return
      }
      setFeedback({ type: 'ok', text: 'Lista de documentos actualizada para Auditoría.' })
      setEditing(false)
      router.refresh()
    })
  }

  // Opciones del catálogo que NO estaban ya en la solicitud (para poder añadir faltantes en 1 clic)
  const existingLabelNorms = new Set([
    ...items.map(i => norm(i.label)),
    ...selectedLabels.map(norm),
  ])
  const extraCatalogOptions = catalogOptions.filter(opt => !existingLabelNorms.has(norm(opt)))

  // Lista maestra en edición = todos los ítems originales + cualquier nuevo agregado durante la edición
  const editableList: Array<{ label: string; fromPatient: boolean }> = []
  const seenEdit = new Set<string>()
  for (const it of items) {
    const k = norm(it.label)
    if (seenEdit.has(k)) continue
    seenEdit.add(k)
    editableList.push({ label: it.label, fromPatient: it.requestedByPatient !== false })
  }
  for (const lbl of selectedLabels) {
    const k = norm(lbl)
    if (seenEdit.has(k)) continue
    seenEdit.add(k)
    editableList.push({ label: lbl, fromPatient: false })
  }

  return (
    <div className="rounded-xl border border-indigo-200 bg-indigo-50/50 p-4 space-y-3">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <div className="w-7 h-7 rounded-lg bg-indigo-600 text-white flex items-center justify-center shrink-0">
            <ClipboardList className="h-3.5 w-3.5" />
          </div>
          <div>
            <div className="flex items-center gap-2 flex-wrap">
              <p className="text-xs font-bold uppercase tracking-wider text-indigo-900">
                {curationMeta
                  ? 'Documentos Confirmados para Auditoría'
                  : 'Documentos Solicitados por el Paciente'}
              </p>
              {assignedAreaName && (
                <span className="inline-flex items-center gap-1 text-[10px] font-bold px-2 py-0.5 rounded-full bg-purple-100 text-purple-800 border border-purple-200">
                  <Building2 className="h-2.5 w-2.5" /> Área: {assignedAreaName}
                </span>
              )}
            </div>
            <p className="text-[11px] text-indigo-700/85">
              {curationMeta
                ? `Verificado por ${curationMeta.curatedByName || 'Gestión Documental'} · ${formatCO(new Date(curationMeta.curatedAt), 'd MMM yyyy · HH:mm')}`
                : 'Selección registrada desde el portal al momento de radicar'}
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2">
          <span className="text-xs font-bold px-2.5 py-0.5 rounded-full bg-indigo-100 text-indigo-800 border border-indigo-200">
            {confirmedDocs.length} documento{confirmedDocs.length !== 1 ? 's' : ''}
          </span>
          {canEditDocuments && !editing && (
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={startEditing}
              className="h-7 text-xs gap-1 border-indigo-200 bg-white text-indigo-800 hover:bg-indigo-100"
            >
              <Edit3 className="h-3 w-3" />
              Modificar
            </Button>
          )}
        </div>
      </div>

      {/* READ VIEW (Clean confirmed checklist for Auditor & Gestión Documental) */}
      {!editing && (
        <>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
            {confirmedDocs.map(doc => (
              <div
                key={doc.id}
                className="flex items-center gap-2.5 rounded-lg bg-white border border-indigo-100 px-3 py-2 shadow-sm"
              >
                <CheckCircle2 className="h-4 w-4 text-indigo-600 shrink-0" />
                <span className="text-xs font-semibold text-slate-800 leading-snug flex-1">
                  {doc.label}
                </span>
                {doc.requestedByPatient === false && (
                  <span className="text-[10px] font-bold px-1.5 py-0.5 rounded bg-teal-50 text-teal-700 border border-teal-200 shrink-0">
                    + Gestión Doc.
                  </span>
                )}
                {doc.isCustom && (
                  <span className="text-[10px] font-bold px-1.5 py-0.5 rounded bg-amber-50 text-amber-700 border border-amber-200 shrink-0">
                    Otro
                  </span>
                )}
              </div>
            ))}
          </div>

          {/* Legal traceability toggle for patient-selected docs excluded by Gestión Documental (hidden for pure Auditor view) */}
          {!hideExcludedForAuditor && excludedDocs.length > 0 && (
            <div className="pt-1 border-t border-indigo-200/70">
              <button
                type="button"
                onClick={() => setShowExcluded(prev => !prev)}
                className="inline-flex items-center gap-1.5 text-[11px] font-semibold text-slate-500 hover:text-slate-700"
              >
                {showExcluded ? <ChevronDown className="h-3.5 w-3.5" /> : <ChevronRight className="h-3.5 w-3.5" />}
                {excludedDocs.length} documento{excludedDocs.length !== 1 ? 's' : ''} pedido{excludedDocs.length !== 1 ? 's' : ''} por el paciente pero descartado{excludedDocs.length !== 1 ? 's' : ''} por Gestión Documental
              </button>
              {showExcluded && (
                <div className="mt-2 flex flex-wrap gap-1.5">
                  {excludedDocs.map(doc => (
                    <span
                      key={doc.id}
                      className="inline-flex items-center gap-1 text-[11px] px-2.5 py-1 rounded-lg bg-white/80 border border-slate-200 text-slate-400 line-through"
                    >
                      <Ban className="h-3 w-3 text-slate-400 shrink-0" />
                      {doc.label}
                    </span>
                  ))}
                </div>
              )}
            </div>
          )}
        </>
      )}

      {/* INLINE EDIT MODE (Gestión Documental curates what Auditor actually needs to review) */}
      {editing && (
        <div className="rounded-xl bg-white border border-indigo-200 p-4 space-y-3 animate-in fade-in">
          <p className="text-xs text-slate-600">
            Desmarca los documentos que el paciente <strong>no tiene o no aplican</strong> y agrega cualquier documento faltante. El Auditor verá únicamente los que dejes marcados:
          </p>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
            {editableList.map(entry => {
              const checked = isSelected(entry.label)
              return (
                <button
                  key={entry.label}
                  type="button"
                  onClick={() => toggleLabel(entry.label)}
                  className={`flex items-center gap-2 text-left rounded-lg border px-3 py-2 text-xs transition-all ${
                    checked
                      ? 'bg-indigo-50 border-indigo-400 text-indigo-950 font-semibold'
                      : 'bg-slate-50 border-slate-200 text-slate-400 line-through'
                  }`}
                >
                  <span
                    className={`w-4 h-4 rounded border flex items-center justify-center shrink-0 ${
                      checked ? 'bg-indigo-600 border-indigo-600 text-white' : 'bg-white border-slate-300'
                    }`}
                  >
                    {checked && <Check className="w-3 h-3 stroke-[3]" />}
                  </span>
                  <span className="flex-1 leading-snug">{entry.label}</span>
                  {!entry.fromPatient && checked && (
                    <span className="text-[9px] font-bold px-1.5 py-0.5 rounded bg-teal-50 text-teal-700 border border-teal-200 no-underline">
                      Nuevo
                    </span>
                  )}
                </button>
              )
            })}
          </div>

          {extraCatalogOptions.length > 0 && (
            <div className="space-y-1.5 pt-1">
              <p className="text-[11px] font-semibold text-slate-500">
                Agregar otro documento del catálogo:
              </p>
              <div className="flex flex-wrap gap-1.5">
                {extraCatalogOptions.map(opt => (
                  <button
                    key={opt}
                    type="button"
                    onClick={() => toggleLabel(opt)}
                    className="inline-flex items-center gap-1 text-[11px] font-medium px-2.5 py-1 rounded-full bg-slate-50 hover:bg-indigo-50 text-slate-600 hover:text-indigo-800 border border-slate-200 hover:border-indigo-300 transition-colors"
                  >
                    <Plus className="h-3 w-3" />
                    {opt}
                  </button>
                ))}
              </div>
            </div>
          )}

          <div className="flex gap-2">
            <Input
              value={customDocInput}
              onChange={e => setCustomDocInput(e.target.value)}
              onKeyDown={e => {
                if (e.key === 'Enter') {
                  e.preventDefault()
                  addCustomDoc()
                }
              }}
              placeholder="O escribe un documento adicional..."
              className="h-8 text-xs flex-1"
            />
            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={!customDocInput.trim()}
              onClick={addCustomDoc}
              className="h-8 text-xs gap-1"
            >
              <Plus className="h-3 w-3" /> Agregar
            </Button>
          </div>

          <Input
            value={editNotes}
            onChange={e => setEditNotes(e.target.value)}
            placeholder="Observación opcional del ajuste (ej: Paciente no ingresó por SOAT, no tiene FURIPS)..."
            className="h-8 text-xs"
          />

          <div className="flex items-center justify-between gap-2 pt-1">
            <span className="text-[11px] font-semibold text-indigo-800">
              {selectedLabels.length} documento{selectedLabels.length !== 1 ? 's' : ''} confirmado{selectedLabels.length !== 1 ? 's' : ''} para Auditoría
            </span>
            <div className="flex items-center gap-2">
              <Button type="button" variant="ghost" size="sm" onClick={() => setEditing(false)} className="h-8 text-xs">
                Cancelar
              </Button>
              <Button
                type="button"
                size="sm"
                disabled={isPending || selectedLabels.length === 0}
                onClick={handleSave}
                className="h-8 text-xs bg-indigo-700 hover:bg-indigo-800 text-white gap-1.5"
              >
                {isPending && <Loader2 className="h-3 w-3 animate-spin" />}
                Guardar cambios
              </Button>
            </div>
          </div>
        </div>
      )}

      {feedback && (
        <div
          className={`text-xs font-medium rounded-lg px-3 py-2 border ${
            feedback.type === 'ok'
              ? 'bg-emerald-50 text-emerald-800 border-emerald-200'
              : 'bg-rose-50 text-rose-800 border-rose-200'
          }`}
        >
          {feedback.text}
        </div>
      )}
    </div>
  )
}
