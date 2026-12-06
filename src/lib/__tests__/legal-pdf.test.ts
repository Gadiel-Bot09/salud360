import { describe, it, expect } from 'vitest'
import {
  buildTemplateVariableMap,
  matchesTemplateTrigger,
  interpolateTemplateText,
  renderLegalDocumentPdf,
} from '../legal-pdf'
import { CLINICAL_HISTORY_LEGAL_PRESETS } from '../legal-template-presets'
import { CLINICAL_HISTORY_TEMPLATE } from '../form-template'

// PNG válido mínimo de 1x1 pixel transparente en base64 para probar incrustación real en jsPDF
const TINY_PNG_DATA_URL =
  'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg=='

describe('Legal PDF Engine & Triggers (src/lib/legal-pdf.ts)', () => {
  it('extrae variables del sistema y crea alias cortos para sub-campos condicionales', () => {
    const vars = buildTemplateVariableMap({
      radicado: 'RAD-2026-SYS-HC1234',
      requestType: 'Solicitud de Copia de Historia Clínica',
      documentType: 'Cédula de Ciudadanía (CC)',
      documentNumber: '1067890123',
      fullName: 'Carlos Andrés Gómez',
      email: 'familiar@ejemplo.com',
      phone: '3001234567',
      institutionName: 'Clínica Regional del Sinú',
      patientData: {
        'Tipo de Solicitante': 'Familiar de Paciente Fallecido',
        'Tipo de Solicitante - Nombre Completo del Familiar Solicitante': 'María Elena Gómez',
        'Tipo de Solicitante - Documento de Identidad del Solicitante': 'CC 50987654',
        'Tipo de Solicitante - Parentesco con el Paciente Fallecido': 'Hija',
        'Tipo de Solicitante - Fecha de Fallecimiento': '2026-10-15',
        'Tipo de Solicitante - Motivo de la Solicitud': 'Trámite de pensión sobreviviente',
      },
    })

    expect(vars.radicado).toBe('RAD-2026-SYS-HC1234')
    expect(vars.institucion).toBe('Clínica Regional del Sinú')
    expect(vars['Parentesco con el Paciente Fallecido']).toBe('Hija')
    expect(vars['Nombre Completo del Familiar Solicitante']).toBe('María Elena Gómez')
    expect(vars['Fecha de Fallecimiento']).toBe('2026-10-15')
  })

  it('evalúa correctamente triggers por campo ignorando tildes y mayúsculas', () => {
    const vars = buildTemplateVariableMap({
      patientData: {
        'Tipo de Solicitante': 'Familiar de Paciente Fallecido',
      },
    })

    expect(
      matchesTemplateTrigger(
        { type: 'field', fieldName: 'tipo de solicitante', value: 'familiar de paciente fallecido' },
        'Solicitud de Copia de Historia Clínica',
        vars
      )
    ).toBe(true)

    expect(
      matchesTemplateTrigger(
        { type: 'field', fieldName: 'Tipo de Solicitante', value: 'Titular (Paciente)' },
        'Solicitud de Copia de Historia Clínica',
        vars
      )
    ).toBe(false)

    expect(
      matchesTemplateTrigger(
        { type: 'field', fieldName: 'Tipo de Solicitante', value: 'Tercero Autorizado, Familiar de Paciente Fallecido' },
        'Solicitud de Copia de Historia Clínica',
        vars
      )
    ).toBe(true)
  })

  it('alinea las 4 opciones condicionales de CLINICAL_HISTORY_TEMPLATE con los 4 presets legales', () => {
    const solicitanteField = CLINICAL_HISTORY_TEMPLATE.fields.find(f => f.label === 'Tipo de Solicitante')
    expect(solicitanteField).toBeDefined()
    const optionValues = (solicitanteField?.conditionalOptions || []).map(o => o.value)

    for (const preset of CLINICAL_HISTORY_LEGAL_PRESETS) {
      expect(optionValues).toContain(preset.triggerValue)
    }
  })

  it('genera un buffer PDF válido (%PDF-1.) con variables interpoladas y firma PNG real incrustada', () => {
    const deceasedPreset = CLINICAL_HISTORY_LEGAL_PRESETS.find(p => p.id === 'hc_fallecido')!
    const vars = buildTemplateVariableMap({
      radicado: 'RAD-2026-SYS-TEST99',
      requestType: 'Solicitud de Copia de Historia Clínica',
      documentType: 'CC',
      documentNumber: '78123456',
      fullName: 'Pedro José Martínez',
      email: 'hija@correo.com',
      phone: '3105554433',
      institutionName: 'Clínica Regional Alta Complejidad',
      patientData: {
        'Tipo de Solicitante': 'Familiar de Paciente Fallecido',
        'Tipo de Solicitante - Nombre Completo del Familiar Solicitante': 'Laura Martínez',
        'Tipo de Solicitante - Documento de Identidad del Solicitante': 'CC 1067111222',
        'Tipo de Solicitante - Parentesco con el Paciente Fallecido': 'Hija',
        'Tipo de Solicitante - Fecha de Fallecimiento': '2026-11-01',
        'Tipo de Solicitante - Motivo de la Solicitud': 'Trámite aseguradora',
      },
    })

    const interpolated = interpolateTemplateText(deceasedPreset.htmlContent, vars)
    expect(interpolated).toContain('Pedro José Martínez')
    expect(interpolated).toContain('Laura Martínez')
    expect(interpolated).toContain('RAD-2026-SYS-TEST99')
    expect(interpolated).not.toContain('{{')

    const pdfBuffer = renderLegalDocumentPdf({
      templateName: deceasedPreset.name,
      rawContent: deceasedPreset.htmlContent,
      institutionName: 'Clínica Regional Alta Complejidad',
      primaryColor: '#0f766e',
      radicado: 'RAD-2026-SYS-TEST99',
      requestType: 'Solicitud de Copia de Historia Clínica',
      variableMap: vars,
      signatures: { 'Firma Digital del Solicitante': TINY_PNG_DATA_URL },
    })

    expect(Buffer.isBuffer(pdfBuffer)).toBe(true)
    expect(pdfBuffer.length).toBeGreaterThan(1500)
    expect(pdfBuffer.subarray(0, 5).toString('ascii')).toBe('%PDF-')
  })
})
