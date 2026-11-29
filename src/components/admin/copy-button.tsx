'use client'

import { useState } from 'react'
import { Copy, Check } from 'lucide-react'

interface CopyButtonProps {
  value: string
  label?: string
  className?: string
}

export function CopyButton({ value, label = 'Copiar', className = '' }: CopyButtonProps) {
  const [copied, setCopied] = useState(false)

  const handleCopy = async () => {
    if (!value || value === '—') return
    try {
      await navigator.clipboard.writeText(value)
      setCopied(true)
      setTimeout(() => setCopied(false), 1800)
    } catch { /* ignore clipboard errors */ }
  }

  return (
    <button
      type="button"
      onClick={handleCopy}
      title={copied ? '¡Copiado!' : label}
      className={`inline-flex items-center gap-1 rounded-md px-1.5 py-1 text-[11px] font-medium transition-colors ${
        copied
          ? 'bg-emerald-50 text-emerald-700 border border-emerald-200'
          : 'text-slate-400 hover:text-teal-700 hover:bg-teal-50 border border-transparent'
      } ${className}`}
    >
      {copied ? (
        <>
          <Check className="h-3 w-3 text-emerald-600" />
          <span className="text-[10px] font-semibold">Copiado</span>
        </>
      ) : (
        <Copy className="h-3 w-3" />
      )}
    </button>
  )
}
