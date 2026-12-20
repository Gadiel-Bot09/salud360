/**
 * Plantillas legales preconfiguradas para Clínicas de Historia Clínica (Normativa Colombia:
 * Resolución 1995 de 1999, Ley 1581 de 2012, Ley 2015 de 2020 y Sentencia T-158A/08).
 *
 * Pueden cargarse con 1 clic en el editor de Plantillas Legales (/admin/templates/[id])
 * y adaptarse libremente a los formatos internos de cada clínica.
 */

export interface LegalTemplatePreset {
  id: string
  label: string
  badge: string
  name: string
  triggerFieldName: string
  triggerValue: string
  htmlContent: string
}

export const CLINICAL_HISTORY_LEGAL_PRESETS: LegalTemplatePreset[] = [
  {
    id: 'hc_titular',
    label: 'Solicitud Titular (Personal)',
    badge: 'Titular',
    name: 'Formato Solicitud de Historia Clínica — Titular',
    triggerFieldName: 'Tipo de Solicitante',
    triggerValue: 'Titular (Paciente)',
    htmlContent: `<h1>SOLICITUD DE COPIA DE HISTORIA CLÍNICA — TITULAR</h1>
<p>Fecha: {{ dia_actual }} de {{ mes_actual }} de {{ anio_actual }} · Radicado: {{ radicado }}</p>

<h2>1. IDENTIFICACIÓN DEL PACIENTE TITULAR</h2>
<p>Yo, {{ fullName }}, identificado(a) con {{ documentType }} No. {{ documentNumber }}, con correo electrónico {{ email }} y teléfono de contacto {{ phone }}, actuando en calidad de TITULAR de la historia clínica, solicito formalmente a {{ institucion }} la expedición de copia de mi historia clínica.</p>

<h2>2. DETALLE DE LA ATENCIÓN Y DOCUMENTOS SOLICITADOS</h2>
<ul>
  <li>Tipo de trámite: {{ tipo_solicitud }}</li>
  <li>Documentos clínicos solicitados: {{ documentos_solicitados }}</li>
  <li>Período o fechas de atención: {{ Período o Fechas de Atención }}</li>
  <li>Servicio o área clínica: {{ Servicio o Área de Atención }}</li>
</ul>

<h2>3. DECLARACIÓN JURAMENTADA Y AUTORIZACIÓN DE TRATAMIENTO DE DATOS</h2>
<p>Declaro bajo la gravedad de juramento que la información suministrada en la presente solicitud es veraz, completa y fidedigna. En mi condición de titular de la historia clínica, autorizo expresamente a {{ institucion }} para verificar mi identidad, tratar mis datos personales y remitir de manera segura la documentación clínica autorizada al correo electrónico registrado o por el canal institucional dispuesto, en cumplimiento de la Resolución 1995 de 1999, la Ley 1581 de 2012, la Ley 1755 de 2015 y la Ley 527 de 1999.</p>

<p>{%firma}</p>`,
  },
  {
    id: 'hc_tercero',
    label: 'Solicitud por Tercero Autorizado',
    badge: 'Tercero',
    name: 'Formato Solicitud de Historia Clínica — Tercero Autorizado',
    triggerFieldName: 'Tipo de Solicitante',
    triggerValue: 'Tercero Autorizado',
    htmlContent: `<h1>SOLICITUD DE HISTORIA CLÍNICA MEDIANTE TERCERO AUTORIZADO</h1>
<p>Fecha: {{ dia_actual }} de {{ mes_actual }} de {{ anio_actual }} · Radicado: {{ radicado }}</p>

<h2>1. DATOS DEL PACIENTE TITULAR</h2>
<ul>
  <li>Nombre completo del paciente: {{ fullName }}</li>
  <li>Identificación: {{ documentType }} No. {{ documentNumber }}</li>
  <li>Correo de notificación: {{ email }} · Teléfono: {{ phone }}</li>
</ul>

<h2>2. DATOS DEL TERCERO AUTORIZADO Y ALCANCE SOLICITADO</h2>
<ul>
  <li>Nombre completo del tercero: {{ Nombre Completo del Tercero Autorizado }}</li>
  <li>Documento de identidad: {{ Documento de Identidad del Tercero }}</li>
  <li>Parentesco o vínculo: {{ Parentesco o Vínculo }}</li>
  <li>Documentos clínicos solicitados: {{ documentos_solicitados }}</li>
  <li>Período o fechas solicitadas: {{ Período o Fechas de Atención }}</li>
</ul>

<h2>3. FUNDAMENTO LEGAL, DECLARACIÓN Y SOPORTES ADJUNTOS</h2>
<p>De conformidad con el artículo 14 de la Resolución 1995 de 1999, la Ley 1581 de 2012 y la Ley 1755 de 2015, el acceso a la historia clínica por parte de un tercero requiere autorización previa, expresa y escrita del paciente titular. Declaro bajo la gravedad de juramento haber adjuntado la carta de autorización debidamente firmada por el titular y las copias de los documentos de identidad correspondientes para su verificación por el área de Auditoría Médica y Gestión Documental de {{ institucion }}, aceptando la plena validez probatoria de esta radicación electrónica conforme a la Ley 527 de 1999.</p>

<p>{%firma}</p>`,
  },
  {
    id: 'hc_fallecido',
    label: 'Solicitud Paciente Fallecido',
    badge: 'Fallecido',
    name: 'Formato Solicitud de Historia Clínica — Paciente Fallecido',
    triggerFieldName: 'Tipo de Solicitante',
    triggerValue: 'Familiar de Paciente Fallecido',
    htmlContent: `<h1>SOLICITUD DE HISTORIA CLÍNICA DE PACIENTE FALLECIDO</h1>
<p>Fecha: {{ dia_actual }} de {{ mes_actual }} de {{ anio_actual }} · Radicado: {{ radicado }}</p>

<h2>1. IDENTIFICACIÓN DEL PACIENTE FALLECIDO</h2>
<ul>
  <li>Nombre completo del paciente: {{ fullName }}</li>
  <li>Identificación: {{ documentType }} No. {{ documentNumber }}</li>
  <li>Fecha de fallecimiento: {{ Fecha de Fallecimiento }}</li>
</ul>

<h2>2. IDENTIFICACIÓN DEL FAMILIAR SOLICITANTE</h2>
<ul>
  <li>Nombre completo del solicitante: {{ Nombre Completo del Familiar Solicitante }}</li>
  <li>Documento de identidad: {{ Documento de Identidad del Solicitante }}</li>
  <li>Parentesco acreditado: {{ Parentesco con el Paciente Fallecido }}</li>
  <li>Correo de notificación: {{ email }} · Teléfono: {{ phone }}</li>
</ul>

<h2>3. MOTIVO, DOCUMENTOS SOLICITADOS Y FUNDAMENTOS CONSTITUCIONALES</h2>
<ul>
  <li>Documentos clínicos solicitados: {{ documentos_solicitados }}</li>
  <li>Motivo de la solicitud: {{ Motivo de la Solicitud }}</li>
</ul>
<p>En cumplimiento de la jurisprudencia constitucional vigente (Sentencias T-158A de 2008 y T-834 de 2012), la Resolución 1995 de 1999, la Ley 1581 de 2012 y la Ley 527 de 1999, declaro bajo la gravedad de juramento que los soportes adjuntos (certificado de defunción, documento que acredita el parentesco y copia de mi documento de identidad) son auténticos. Entiendo y acepto que la solicitud será evaluada por Auditoría Médica/Legal de {{ institucion }} para autorización total o parcial conforme a la reserva legal de la historia clínica.</p>

<p>{%firma}</p>`,
  },
  {
    id: 'hc_menor',
    label: 'Solicitud Menor de Edad / Representante',
    badge: 'Menor',
    name: 'Formato Solicitud de Historia Clínica — Menor de Edad',
    triggerFieldName: 'Tipo de Solicitante',
    triggerValue: 'Padre / Representante Legal (Menor de Edad)',
    htmlContent: `<h1>SOLICITUD DE HISTORIA CLÍNICA DE MENOR DE EDAD</h1>
<p>Fecha: {{ dia_actual }} de {{ mes_actual }} de {{ anio_actual }} · Radicado: {{ radicado }}</p>

<h2>1. IDENTIFICACIÓN DEL PACIENTE MENOR DE EDAD</h2>
<ul>
  <li>Nombre completo del menor: {{ fullName }}</li>
  <li>Documento de identidad: {{ documentType }} No. {{ documentNumber }}</li>
  <li>Período o fechas solicitadas: {{ Período o Fechas de Atención }}</li>
</ul>

<h2>2. IDENTIFICACIÓN DEL PADRE / REPRESENTANTE LEGAL Y DOCUMENTOS</h2>
<ul>
  <li>Nombre del representante legal: {{ Nombre Completo del Padre / Representante Legal }}</li>
  <li>Documento de identidad: {{ Documento de Identidad del Representante }}</li>
  <li>Calidad en la que actúa: {{ Calidad en la que Actúa }}</li>
  <li>Documentos clínicos solicitados: {{ documentos_solicitados }}</li>
  <li>Correo de notificación: {{ email }} · Teléfono: {{ phone }}</li>
</ul>

<h2>3. DECLARACIÓN DE REPRESENTACIÓN LEGAL Y PROTECCIÓN DE DATOS</h2>
<p>Declaro bajo la gravedad de juramento actuar en calidad de padre, madre o representante legal del paciente menor de edad y haber adjuntado el Registro Civil de Nacimiento o documento de custodia/tutela vigente, junto con mi documento de identidad, para validación por {{ institucion }} conforme a la Resolución 1995 de 1999, la Ley 1581 de 2012, la Ley 1755 de 2015 y la Ley 527 de 1999.</p>

<p>{%firma}</p>`,
  },
]
