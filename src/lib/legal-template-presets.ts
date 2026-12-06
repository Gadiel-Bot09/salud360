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

<h2>2. DETALLE DE LA ATENCIÓN SOLICITADA</h2>
<ul>
  <li>Tipo de trámite: {{ tipo_solicitud }}</li>
  <li>Período o fechas de atención: {{ Período o Fechas de Atención }}</li>
  <li>Servicio o área clínica: {{ Servicio o Área de Atención }}</li>
</ul>

<h2>3. DECLARACIÓN LEGAL Y PROTECCIÓN DE DATOS</h2>
<p>Declaro bajo la gravedad de juramento que la información suministrada es veraz y autorizo a {{ institucion }} el tratamiento de mis datos personales y el envío seguro de los documentos solicitados al correo electrónico registrado, en cumplimiento de la Resolución 1995 de 1999 y la Ley 1581 de 2012.</p>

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

<h2>2. DATOS DEL TERCERO AUTORIZADO</h2>
<ul>
  <li>Nombre completo del tercero: {{ Nombre Completo del Tercero Autorizado }}</li>
  <li>Documento de identidad: {{ Documento de Identidad del Tercero }}</li>
  <li>Parentesco o vínculo: {{ Parentesco o Vínculo }}</li>
  <li>Período o fechas solicitadas: {{ Período o Fechas de Atención }}</li>
</ul>

<h2>3. FUNDAMENTO LEGAL Y SOPORTES ADJUNTOS</h2>
<p>De conformidad con el artículo 14 de la Resolución 1995 de 1999, el acceso a la historia clínica por parte de un tercero requiere autorización previa y escrita del paciente. Declaro haber adjuntado la carta de autorización firmada por el titular y las copias de los documentos de identidad correspondientes para verificación por Auditoría y Gestión Documental de {{ institucion }}.</p>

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

<h2>3. MOTIVO Y SOPORTES NORMATIVOS</h2>
<p>Motivo de la solicitud: {{ Motivo de la Solicitud }}</p>
<p>En cumplimiento de la jurisprudencia constitucional vigente (Sentencia T-158A de 2008 y T-834 de 2012) y la Resolución 1995 de 1999, adjunto certificado de defunción, documento que acredita el vínculo familiar y copia de mi documento de identidad. Entiendo que esta solicitud podrá ser revisada por el Comité o Auditor Médico/Legal de {{ institucion }} para autorización total o parcial conforme a la reserva legal.</p>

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

<h2>2. IDENTIFICACIÓN DEL PADRE / REPRESENTANTE LEGAL</h2>
<ul>
  <li>Nombre del representante legal: {{ Nombre Completo del Padre / Representante Legal }}</li>
  <li>Documento de identidad: {{ Documento de Identidad del Representante }}</li>
  <li>Calidad en la que actúa: {{ Calidad en la que Actúa }}</li>
  <li>Correo de notificación: {{ email }} · Teléfono: {{ phone }}</li>
</ul>

<h2>3. DECLARACIÓN DE REPRESENTACIÓN LEGAL</h2>
<p>Declaro actuar en calidad de representante legal del paciente menor de edad y haber adjuntado el Registro Civil de Nacimiento o documento de custodia/tutela vigente, junto con mi documento de identidad, para validación por {{ institucion }} conforme a la Resolución 1995 de 1999 y la Ley 1581 de 2012.</p>

<p>{%firma}</p>`,
  },
]
