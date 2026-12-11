import { describe, it, expect } from 'vitest'
import {
  formatCustomRadicado,
  formatFallbackRadicado,
  sanitizeRadicadoPrefix,
  suggestRadicadoPrefix,
} from '../radicado'
import { DEFAULT_TEMPLATE, mergeClinicalHistoryIntoTemplate } from '../form-template'

describe('Custom Institutional Radicado & Non-Destructive Form Merge', () => {
  it('genera radicados cortos con prefijo institucional y cambio automático de año (ODI-26-0001 -> ODI-27-0001)', () => {
    expect(
      formatCustomRadicado({ prefix: 'ODI', sequenceNumber: 1, year: 2026, includeYear: true, padLength: 4 })
    ).toBe('ODI-26-0001')

    expect(
      formatCustomRadicado({ prefix: 'TYF', sequenceNumber: 42, year: 2026, includeYear: true, padLength: 4 })
    ).toBe('TYF-26-0042')

    // Cambio de año automático en 2027 reiniciando en 0001
    expect(
      formatCustomRadicado({ prefix: 'ODI', sequenceNumber: 1, year: 2027, includeYear: true, padLength: 4 })
    ).toBe('ODI-27-0001')

    expect(
      formatCustomRadicado({ prefix: 'TYF', sequenceNumber: 1, year: 2027, includeYear: true, padLength: 4 })
    ).toBe('TYF-27-0001')

    // Al superar 9999 crece naturalmente sin truncar
    expect(
      formatCustomRadicado({ prefix: 'ODI', sequenceNumber: 10520, year: 2026, includeYear: true, padLength: 4 })
    ).toBe('ODI-26-10520')
  })

  it('soporta modo sin año, sanitización de prefijos y fallback legacy', () => {
    expect(sanitizeRadicadoPrefix('  ódi-eco! ')).toBe('ODIECO')
    expect(suggestRadicadoPrefix('Traumas y Fracturas')).toBe('TYF')
    expect(suggestRadicadoPrefix('ODIECO')).toBe('ODI')

    expect(
      formatCustomRadicado({ prefix: 'odi', sequenceNumber: 7, includeYear: false, padLength: 4 })
    ).toBe('ODI-0007')

    expect(
      formatFallbackRadicado({ prefix: '', year: 2026, includeYear: true, randomCode: 'ab12cd' })
    ).toBe('RAD-2026-SYS-AB12CD')

    expect(
      formatFallbackRadicado({ prefix: 'ODI', year: 2026, includeYear: true, randomCode: 'ab12cd' })
    ).toBe('ODI-26-AB12CD')
  })

  it('agrega o actualiza Historia Clínica en el formulario existente de ODIECO sin duplicados ni pérdida de campos de citas', () => {
    const odiecoForm = {
      ...JSON.parse(JSON.stringify(DEFAULT_TEMPLATE)),
      requestTypes: [
        { id: 'rt-cita', label: 'Solicitud de Cita', conditionalFields: [] },
        { id: 'rt-proc', label: 'Procedimientos', conditionalFields: [] },
        // Simula la opción antigua de prueba en ODIECO ("Solicitud de Historia Clínicas") sin campos condicionales
        { id: 'rt-hc-old', label: 'Solicitud de Historia Clínicas', conditionalFields: [] },
      ],
    }

    const upgraded = mergeClinicalHistoryIntoTemplate(odiecoForm)
    expect(upgraded.added).toBe(false)
    expect(upgraded.updated).toBe(true)
    // Conserva los 3 trámites sin duplicar y actualiza en su sitio el de HC
    expect(upgraded.template.fields.length).toBe(odiecoForm.fields.length)
    expect(upgraded.template.requestTypes.length).toBe(3)
    expect(upgraded.template.requestTypes[0].label).toBe('Solicitud de Cita')
    expect(upgraded.template.requestTypes[1].label).toBe('Procedimientos')
    expect(upgraded.template.requestTypes[2].label).toBe('Solicitud de Historia Clínica')
    expect(upgraded.template.requestTypes[2].onlySystemFields).toBe(true)
    expect(upgraded.template.requestTypes[2].conditionalFields.length).toBeGreaterThanOrEqual(2)

    // Idempotente: si ya tiene la estructura oficial, no vuelve a modificar
    const second = mergeClinicalHistoryIntoTemplate(upgraded.template)
    expect(second.added).toBe(false)
    expect(second.updated).toBe(false)
    expect(second.template.requestTypes.length).toBe(3)
  })
})
