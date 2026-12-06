import { getTemplateData, getFormsList, saveTemplate, uploadLegalTemplateDocx } from './actions'
import { TemplateEditor } from '@/components/admin/template-editor'
import { redirect } from 'next/navigation'

export const dynamic = 'force-dynamic'

export default async function EditTemplatePage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>
  searchParams?: Promise<{ inst?: string }>
}) {
  const { id } = await params
  const resolvedSearch = searchParams ? await searchParams : {}
  const institutionIdParam = resolvedSearch?.inst || null

  const { success, data } = await getTemplateData(id, institutionIdParam)

  if (!success && id !== 'new') {
    redirect('/admin/templates')
  }

  const effectiveInstitutionId = data?.institution_id || institutionIdParam
  const formsList = await getFormsList(effectiveInstitutionId)

  return (
    <div className="p-6">
      <TemplateEditor
        initialData={data}
        templateId={id}
        institutionId={effectiveInstitutionId}
        formsList={formsList}
        onSave={saveTemplate}
        onUploadDocx={uploadLegalTemplateDocx}
      />
    </div>
  )
}
