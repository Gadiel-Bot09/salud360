'use client'

import { useState, useTransition } from 'react'
import { useRouter } from 'next/navigation'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from '@/components/ui/dialog'
import { saveInstitutionAuditAreas } from '@/app/admin/requests/audit-actions'
import {
  DEFAULT_HOSPITAL_AUDIT_AREAS,
  slugifyAuditAreaId,
  type AuditArea,
} from '@/lib/audit-areas'
import type { AuditorCandidate } from '@/components/admin/clinical-audit-panel'
import {
  Building2,
  Plus,
  Trash2,
  Sparkles,
  Loader2,
  Users,
  Check,
  ChevronDown,
  ChevronRight,
  Settings2,
} from 'lucide-react'

interface Props {
  institutionId: string
  initialAreas: AuditArea[]
  auditors: AuditorCandidate[]
  triggerLabel?: string
  triggerClassName?: string
}

export function AuditAreasManager({
  institutionId,
  initialAreas,
  auditors,
  triggerLabel,
  triggerClassName,
}: Props) {
  const router = useRouter()
  const [open, setOpen] = useState(false)
  const [areas, setAreas] = useState<AuditArea[]>(initialAreas)
  const [newAreaName, setNewAreaName] = useState('')
  const [expandedAreaId, setExpandedAreaId] = useState<string | null>(null)
  const [isPending, startTransition] = useTransition()
  const [feedback, setFeedback] = useState<{ type: 'ok' | 'err'; text: string } | null>(null)

  const activeCount = areas.filter(a => a.active).length

  const handleOpenChange = (nextOpen: boolean) => {
    setOpen(nextOpen)
    if (nextOpen) {
      setAreas(initialAreas)
      setFeedback(null)
    }
  }

  const handleAddArea = () => {
    const clean = newAreaName.trim()
    if (!clean) return
    const exists = areas.some(
      a =>
        a.name.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase() ===
        clean.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase()
    )
    if (exists) {
      setFeedback({ type: 'err', text: `El área "${clean}" ya existe en la lista.` })
      return
    }
    let id = slugifyAuditAreaId(clean)
    let suffix = 2
    while (areas.some(a => a.id === id)) {
      id = `${slugifyAuditAreaId(clean)}_${suffix++}`
    }
    setAreas(prev => [...prev, { id, name: clean, active: true, memberIds: [] }])
    setNewAreaName('')
    setFeedback(null)
  }

  const handleLoadHospitalPreset = () => {
    setFeedback(null)
    setAreas(prev => {
      const existingNorm = new Set(
        prev.map(a => a.name.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase())
      )
      const toAdd = DEFAULT_HOSPITAL_AUDIT_AREAS.filter(
        d => !existingNorm.has(d.name.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase())
      )
      return [...prev, ...toAdd]
    })
  }

  const updateAreaName = (id: string, name: string) => {
    setAreas(prev => prev.map(a => (a.id === id ? { ...a, name } : a)))
  }

  const toggleAreaActive = (id: string) => {
    setAreas(prev => prev.map(a => (a.id === id ? { ...a, active: !a.active } : a)))
  }

  const removeArea = (id: string) => {
    setAreas(prev => prev.filter(a => a.id !== id))
    if (expandedAreaId === id) setExpandedAreaId(null)
  }

  const toggleAreaMember = (areaId: string, userId: string) => {
    setAreas(prev =>
      prev.map(a => {
        if (a.id !== areaId) return a
        const members = a.memberIds || []
        const nextMembers = members.includes(userId)
          ? members.filter(m => m !== userId)
          : [...members, userId]
        return { ...a, memberIds: nextMembers }
      })
    )
  }

  const handleSave = () => {
    setFeedback(null)
    const cleaned = areas.filter(a => a.name.trim() !== '')
    startTransition(async () => {
      const res = await saveInstitutionAuditAreas({
        institutionId,
        areas: cleaned,
      })
      if (!res.success) {
        setFeedback({ type: 'err', text: res.error || 'No se pudieron guardar las áreas.' })
        return
      }
      setFeedback({ type: 'ok', text: 'Áreas de auditoría actualizadas correctamente.' })
      router.refresh()
      setTimeout(() => {
        setOpen(false)
      }, 650)
    })
  }

  return (
    <Dialog open={open} onOpenChange={handleOpenChange}>
      <DialogTrigger asChild>
        <Button
          type="button"
          variant="outline"
          size="sm"
          className={
            triggerClassName ||
            'gap-1.5 border-indigo-200 bg-white text-indigo-800 hover:bg-indigo-50 font-semibold shadow-sm'
          }
        >
          <Settings2 className="w-4 h-4 text-indigo-600" />
          {triggerLabel || `Configurar Áreas (${activeCount})`}
        </Button>
      </DialogTrigger>

      <DialogContent className="max-w-2xl max-h-[88vh] flex flex-col p-0 overflow-hidden">
        <DialogHeader className="px-6 py-4 bg-gradient-to-r from-indigo-900 to-purple-900 text-white">
          <DialogTitle className="flex items-center gap-2 text-base font-bold text-white">
            <Building2 className="w-5 h-5 text-indigo-200" />
            Áreas Clínicas de Auditoría
          </DialogTitle>
          <DialogDescription className="text-indigo-200 text-xs mt-1">
            Crea o edita las áreas a las que Gestión Documental asignará las solicitudes (UCI, Urgencias, Admisiones, Hospitalización 2° Piso, etc.). Al tomar un caso, el sistema registrará automáticamente el usuario del Auditor en el historial.
          </DialogDescription>
        </DialogHeader>

        <div className="p-6 space-y-4 overflow-y-auto flex-1">
          {/* Quick add bar + preset */}
          <div className="flex flex-col sm:flex-row gap-2">
            <Input
              value={newAreaName}
              onChange={e => setNewAreaName(e.target.value)}
              onKeyDown={e => {
                if (e.key === 'Enter') {
                  e.preventDefault()
                  handleAddArea()
                }
              }}
              placeholder="Nueva área (ej: UCI, Urgencias, Hospitalización 2° Piso...)"
              className="flex-1 h-9 text-sm"
            />
            <Button
              type="button"
              size="sm"
              onClick={handleAddArea}
              disabled={!newAreaName.trim()}
              className="bg-indigo-700 hover:bg-indigo-800 text-white gap-1 h-9 shrink-0"
            >
              <Plus className="w-4 h-4" />
              Agregar Área
            </Button>
          </div>

          <div className="flex items-center justify-between gap-2 flex-wrap bg-slate-50 border border-slate-200 rounded-xl px-3.5 py-2.5">
            <p className="text-xs text-slate-600">
              {areas.length === 0
                ? 'Aún no hay áreas creadas. Puedes cargar las áreas hospitalarias estándar en 1 clic:'
                : `${activeCount} área${activeCount !== 1 ? 's' : ''} activa${activeCount !== 1 ? 's' : ''} configurada${activeCount !== 1 ? 's' : ''}.`}
            </p>
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={handleLoadHospitalPreset}
              className="h-7 text-xs gap-1.5 border-purple-200 text-purple-800 hover:bg-purple-50"
            >
              <Sparkles className="w-3.5 h-3.5 text-purple-600" />
              Cargar Áreas Hospitalarias Base
            </Button>
          </div>

          {/* Areas list */}
          {areas.length === 0 ? (
            <div className="rounded-xl border-2 border-dashed border-slate-200 py-8 text-center text-xs text-slate-400">
              Agrega tus áreas arriba o presiona <strong>«Cargar Áreas Hospitalarias Base»</strong>.
            </div>
          ) : (
            <div className="space-y-2">
              {areas.map(area => {
                const isExpanded = expandedAreaId === area.id
                const memberCount = (area.memberIds || []).length

                return (
                  <div
                    key={area.id}
                    className={`rounded-xl border transition-colors ${
                      area.active ? 'border-slate-200 bg-white' : 'border-slate-200 bg-slate-50/70 opacity-75'
                    }`}
                  >
                    <div className="flex items-center gap-2 px-3 py-2.5">
                      <Input
                        value={area.name}
                        onChange={e => updateAreaName(area.id, e.target.value)}
                        className="h-8 text-sm font-semibold flex-1 border-slate-200"
                      />

                      {auditors.length > 0 && (
                        <button
                          type="button"
                          onClick={() => setExpandedAreaId(isExpanded ? null : area.id)}
                          className="inline-flex items-center gap-1 text-[11px] font-semibold px-2.5 py-1.5 rounded-lg border border-slate-200 bg-slate-50 hover:bg-indigo-50 hover:border-indigo-200 text-slate-700 shrink-0"
                          title="Vincular auditores a esta área (opcional)"
                        >
                          <Users className="w-3 h-3 text-indigo-600" />
                          {memberCount > 0 ? `${memberCount} aud.` : 'Todos'}
                          {isExpanded ? <ChevronDown className="w-3 h-3" /> : <ChevronRight className="w-3 h-3" />}
                        </button>
                      )}

                      <button
                        type="button"
                        onClick={() => toggleAreaActive(area.id)}
                        className={`text-[11px] font-bold px-2.5 py-1 rounded-full border shrink-0 ${
                          area.active
                            ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                            : 'bg-slate-100 text-slate-500 border-slate-200'
                        }`}
                      >
                        {area.active ? 'Activa' : 'Inactiva'}
                      </button>

                      <button
                        type="button"
                        onClick={() => removeArea(area.id)}
                        title="Eliminar área"
                        className="p-1.5 text-slate-300 hover:text-red-500 transition-colors shrink-0"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </div>

                    {/* Optional auditor membership selector */}
                    {isExpanded && auditors.length > 0 && (
                      <div className="px-3 pb-3 pt-1 border-t border-slate-100 bg-indigo-50/30 space-y-2">
                        <p className="text-[11px] text-slate-600">
                          <strong>Auditores habituales de {area.name}</strong> (opcional — si no marcas ninguno, todos los auditores verán esta área libremente; si marcas auditores, les aparecerá en su filtro rápido «Mis Áreas»):
                        </p>
                        <div className="flex flex-wrap gap-1.5">
                          {auditors.map(aud => {
                            const checked = (area.memberIds || []).includes(aud.id)
                            return (
                              <button
                                key={aud.id}
                                type="button"
                                onClick={() => toggleAreaMember(area.id, aud.id)}
                                className={`inline-flex items-center gap-1.5 text-xs px-2.5 py-1 rounded-lg border transition-colors ${
                                  checked
                                    ? 'bg-indigo-600 text-white border-indigo-600 font-semibold'
                                    : 'bg-white text-slate-700 border-slate-200 hover:border-indigo-300'
                                }`}
                              >
                                {checked && <Check className="w-3 h-3" />}
                                {aud.full_name || aud.email}
                              </button>
                            )
                          })}
                        </div>
                      </div>
                    )}
                  </div>
                )
              })}
            </div>
          )}

          {feedback && (
            <div
              className={`text-xs font-medium rounded-lg px-3.5 py-2 border ${
                feedback.type === 'ok'
                  ? 'bg-emerald-50 text-emerald-800 border-emerald-200'
                  : 'bg-rose-50 text-rose-800 border-rose-200'
              }`}
            >
              {feedback.text}
            </div>
          )}
        </div>

        <DialogFooter className="px-6 py-3.5 border-t border-slate-100 bg-slate-50 flex items-center justify-end gap-2">
          <Button type="button" variant="ghost" size="sm" onClick={() => setOpen(false)}>
            Cancelar
          </Button>
          <Button
            type="button"
            size="sm"
            disabled={isPending}
            onClick={handleSave}
            className="bg-indigo-700 hover:bg-indigo-800 text-white gap-1.5"
          >
            {isPending && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
            Guardar Áreas
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
