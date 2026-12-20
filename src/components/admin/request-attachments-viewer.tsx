'use client'

import { useState } from 'react'
import {
  FileText,
  Image as ImageIcon,
  Eye,
  Download,
  ExternalLink,
  ChevronLeft,
  ChevronRight,
  Paperclip,
  FileCheck2,
} from 'lucide-react'
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import { Button } from '@/components/ui/button'

export interface AttachmentItem {
  id: string
  file_name: string
  file_path: string
  file_type: string | null
  file_size: number
  signedUrl: string | null
}

interface Props {
  title: string
  attachments: AttachmentItem[]
  variant?: 'patient' | 'admin'
  headerAction?: React.ReactNode
}

function parseFileName(rawName: string): { category: string | null; cleanName: string } {
  const match = rawName.match(/^\[([^\]]+)\]\s*(.+)$/)
  if (match) {
    return { category: match[1].trim(), cleanName: match[2].trim() }
  }
  return { category: null, cleanName: rawName }
}

function formatSize(bytes: number): string {
  if (!bytes || bytes <= 0) return '—'
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(0)} KB`
  return `${(bytes / 1024 / 1024).toFixed(2)} MB`
}

export function RequestAttachmentsViewer({ title, attachments, variant = 'patient', headerAction }: Props) {
  const [previewIndex, setPreviewIndex] = useState<number | null>(null)

  if (!attachments || attachments.length === 0) return null

  const isAdminVariant = variant === 'admin'
  const activeFile = previewIndex !== null ? attachments[previewIndex] : null
  const activeParsed = activeFile ? parseFileName(activeFile.file_name) : null
  const activeIsImage = activeFile?.file_type?.startsWith('image/')
  const activeIsPdf = activeFile?.file_type === 'application/pdf' || activeFile?.file_name?.toLowerCase().endsWith('.pdf')

  const goPrev = () => {
    if (previewIndex === null) return
    setPreviewIndex(previewIndex > 0 ? previewIndex - 1 : attachments.length - 1)
  }

  const goNext = () => {
    if (previewIndex === null) return
    setPreviewIndex(previewIndex < attachments.length - 1 ? previewIndex + 1 : 0)
  }

  return (
    <>
      <div
        className={`rounded-2xl border shadow-sm overflow-hidden ${
          isAdminVariant
            ? 'bg-teal-50/25 border-teal-200'
            : 'bg-white border-slate-200'
        }`}
      >
        {/* Header */}
        <div
          className={`px-6 py-4 border-b flex items-center justify-between gap-2 ${
            isAdminVariant ? 'border-teal-100 bg-teal-50/50' : 'border-slate-100'
          }`}
        >
          <div className="flex items-center gap-2">
            {isAdminVariant ? (
              <FileCheck2 className="h-4 w-4 text-teal-700" />
            ) : (
              <Paperclip className="h-4 w-4 text-teal-600" />
            )}
            <h2
              className={`text-sm font-bold uppercase tracking-wider ${
                isAdminVariant ? 'text-teal-800' : 'text-slate-700'
              }`}
            >
              {title}
            </h2>
          </div>

          <div className="flex items-center gap-2 flex-wrap justify-end">
            {headerAction}
            <span className="text-[11px] text-slate-400 hidden sm:inline">
              Clic en cualquier documento para previsualizar
            </span>
            <span
              className={`text-xs rounded-full px-2.5 py-0.5 font-semibold border ${
                isAdminVariant
                  ? 'bg-teal-100 text-teal-800 border-teal-200'
                  : 'bg-teal-50 text-teal-700 border-teal-200'
              }`}
            >
              {attachments.length} archivo{attachments.length !== 1 ? 's' : ''}
            </span>
          </div>
        </div>

        {/* Compact Responsive Cards Grid */}
        <div className="p-5 grid grid-cols-1 md:grid-cols-2 gap-3.5">
          {attachments.map((file, idx) => {
            const { category, cleanName } = parseFileName(file.file_name)
            const isImage = file.file_type?.startsWith('image/')
            const isPdf = file.file_type === 'application/pdf' || file.file_name?.toLowerCase().endsWith('.pdf')

            return (
              <div
                key={file.id}
                onClick={() => file.signedUrl && setPreviewIndex(idx)}
                className={`group rounded-xl border bg-white transition-all duration-150 overflow-hidden flex flex-col justify-between ${
                  file.signedUrl ? 'cursor-pointer hover:border-teal-400 hover:shadow-md' : ''
                } ${isAdminVariant ? 'border-teal-200/90' : 'border-slate-200'}`}
              >
                {/* Optional image mini thumbnail */}
                {isImage && file.signedUrl && (
                  <div className="relative bg-slate-100 h-32 overflow-hidden border-b border-slate-100">
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img
                      src={file.signedUrl}
                      alt={file.file_name}
                      className="w-full h-full object-cover group-hover:scale-[1.02] transition-transform duration-200"
                    />
                    <div className="absolute inset-0 bg-slate-900/0 group-hover:bg-slate-900/20 transition-colors flex items-center justify-center">
                      <span className="opacity-0 group-hover:opacity-100 transition-opacity bg-white/95 text-slate-800 text-xs font-semibold px-2.5 py-1 rounded-full shadow flex items-center gap-1">
                        <Eye className="h-3.5 w-3.5 text-teal-600" /> Ampliar
                      </span>
                    </div>
                  </div>
                )}

                <div className="p-3.5 flex items-start gap-3">
                  {/* File Type Icon */}
                  <div
                    className={`w-10 h-10 rounded-xl flex items-center justify-center shrink-0 border ${
                      isPdf
                        ? 'bg-rose-50 text-rose-600 border-rose-100'
                        : isImage
                        ? 'bg-indigo-50 text-indigo-600 border-indigo-100'
                        : 'bg-slate-100 text-slate-600 border-slate-200'
                    }`}
                  >
                    {isImage ? <ImageIcon className="h-5 w-5" /> : <FileText className="h-5 w-5" />}
                  </div>

                  {/* Metadata */}
                  <div className="min-w-0 flex-1">
                    {category && (
                      <span
                        className={`inline-block text-[10px] font-bold uppercase tracking-wider px-2 py-0.5 rounded-md mb-1 border ${
                          isAdminVariant
                            ? 'bg-teal-50 text-teal-700 border-teal-200'
                            : 'bg-blue-50 text-blue-700 border-blue-200'
                        }`}
                      >
                        {category}
                      </span>
                    )}
                    <p
                      className="text-xs font-semibold text-slate-800 truncate group-hover:text-teal-800"
                      title={cleanName}
                    >
                      {cleanName}
                    </p>
                    <p className="text-[11px] text-slate-400 mt-0.5">
                      {isPdf ? 'PDF' : isImage ? 'Imagen' : 'Archivo'} · {formatSize(file.file_size)}
                    </p>
                  </div>
                </div>

                {/* Action Bar */}
                {file.signedUrl && (
                  <div
                    className="px-3.5 py-2.5 bg-slate-50/80 border-t border-slate-100 flex items-center justify-between gap-2"
                    onClick={e => e.stopPropagation()}
                  >
                    <button
                      type="button"
                      onClick={() => setPreviewIndex(idx)}
                      className="flex-1 inline-flex items-center justify-center gap-1.5 text-xs font-semibold text-teal-700 bg-white hover:bg-teal-600 hover:text-white border border-teal-200 hover:border-teal-600 px-2.5 py-1.5 rounded-lg transition-colors"
                    >
                      <Eye className="h-3.5 w-3.5" />
                      Ver aquí
                    </button>
                    <a
                      href={file.signedUrl}
                      download={file.file_name}
                      target="_blank"
                      rel="noopener noreferrer"
                      title="Descargar archivo"
                      className="inline-flex items-center justify-center gap-1 text-xs font-semibold text-slate-600 bg-white hover:bg-slate-100 border border-slate-200 px-2.5 py-1.5 rounded-lg transition-colors"
                    >
                      <Download className="h-3.5 w-3.5" />
                      <span className="hidden xl:inline">Descargar</span>
                    </a>
                  </div>
                )}
              </div>
            )
          })}
        </div>
      </div>

      {/* Built-in Full-Screen Document Preview Modal (PDF & Images) */}
      <Dialog open={previewIndex !== null} onOpenChange={open => { if (!open) setPreviewIndex(null) }}>
        <DialogContent className="max-w-5xl w-[95vw] h-[90vh] flex flex-col p-0 gap-0 overflow-hidden">
          {activeFile && activeParsed && (
            <>
              {/* Modal Top Bar */}
              <DialogHeader className="px-5 py-3.5 border-b border-slate-200 bg-slate-50 flex-shrink-0">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pr-8">
                  <div className="min-w-0">
                    <div className="flex items-center gap-2 flex-wrap">
                      {activeParsed.category && (
                        <span className="text-[11px] font-bold uppercase tracking-wider bg-teal-100 text-teal-800 px-2 py-0.5 rounded-md border border-teal-200">
                          {activeParsed.category}
                        </span>
                      )}
                      <DialogTitle className="text-sm font-bold text-slate-800 truncate">
                        {activeParsed.cleanName}
                      </DialogTitle>
                    </div>
                    <p className="text-xs text-slate-400 mt-0.5">
                      Documento {(previewIndex ?? 0) + 1} de {attachments.length} · {formatSize(activeFile.file_size)}
                    </p>
                  </div>

                  {/* Prev / Next + Download Actions */}
                  <div className="flex items-center gap-2 shrink-0 flex-wrap">
                    {attachments.length > 1 && (
                      <div className="inline-flex items-center rounded-lg border border-slate-200 bg-white p-0.5">
                        <Button
                          type="button"
                          variant="ghost"
                          size="sm"
                          onClick={goPrev}
                          className="h-7 px-2 text-xs text-slate-600"
                        >
                          <ChevronLeft className="h-4 w-4 mr-0.5" /> Anterior
                        </Button>
                        <span className="px-2 text-xs font-bold text-slate-500 border-x border-slate-100">
                          {(previewIndex ?? 0) + 1}/{attachments.length}
                        </span>
                        <Button
                          type="button"
                          variant="ghost"
                          size="sm"
                          onClick={goNext}
                          className="h-7 px-2 text-xs text-slate-600"
                        >
                          Siguiente <ChevronRight className="h-4 w-4 ml-0.5" />
                        </Button>
                      </div>
                    )}

                    {activeFile.signedUrl && (
                      <>
                        <a
                          href={activeFile.signedUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-flex items-center gap-1.5 h-8 px-3 rounded-lg text-xs font-semibold bg-white text-slate-700 border border-slate-200 hover:bg-slate-100 transition-colors"
                        >
                          <ExternalLink className="h-3.5 w-3.5" /> Pestaña nueva
                        </a>
                        <a
                          href={activeFile.signedUrl}
                          download={activeFile.file_name}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-flex items-center gap-1.5 h-8 px-3 rounded-lg text-xs font-semibold bg-teal-700 text-white hover:bg-teal-800 transition-colors"
                        >
                          <Download className="h-3.5 w-3.5" /> Descargar
                        </a>
                      </>
                    )}
                  </div>
                </div>

                {/* Quick Document Switcher Pills when multiple files */}
                {attachments.length > 1 && (
                  <div className="flex items-center gap-1.5 pt-2.5 overflow-x-auto pb-0.5">
                    {attachments.map((att, i) => {
                      const p = parseFileName(att.file_name)
                      const isSel = i === previewIndex
                      return (
                        <button
                          key={att.id}
                          type="button"
                          onClick={() => setPreviewIndex(i)}
                          className={`text-xs font-semibold px-2.5 py-1 rounded-lg border whitespace-nowrap transition-colors ${
                            isSel
                              ? 'bg-teal-700 text-white border-teal-700 shadow-xs'
                              : 'bg-white text-slate-600 border-slate-200 hover:border-teal-300'
                          }`}
                        >
                          {i + 1}. {p.category || p.cleanName.slice(0, 22)}
                        </button>
                      )
                    })}
                  </div>
                )}
              </DialogHeader>

              {/* Viewer Viewport */}
              <div className="flex-1 bg-slate-900/95 overflow-auto flex items-center justify-center relative">
                {activeFile.signedUrl ? (
                  activeIsImage ? (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img
                      src={activeFile.signedUrl}
                      alt={activeFile.file_name}
                      className="max-w-full max-h-full object-contain p-4"
                    />
                  ) : activeIsPdf ? (
                    <iframe
                      key={activeFile.id}
                      src={activeFile.signedUrl}
                      title={activeFile.file_name}
                      className="w-full h-full border-0 bg-white"
                    />
                  ) : (
                    <div className="text-center text-slate-200 p-8 space-y-3">
                      <FileText className="h-12 w-12 mx-auto text-slate-400" />
                      <p className="font-semibold">Vista previa no disponible para este formato</p>
                      <a
                        href={activeFile.signedUrl}
                        download={activeFile.file_name}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-2 bg-teal-600 hover:bg-teal-700 text-white px-4 py-2 rounded-lg text-sm font-semibold"
                      >
                        <Download className="h-4 w-4" /> Descargar archivo
                      </a>
                    </div>
                  )
                ) : (
                  <p className="text-slate-400 text-sm">No se pudo generar el enlace de vista previa.</p>
                )}
              </div>
            </>
          )}
        </DialogContent>
      </Dialog>
    </>
  )
}
