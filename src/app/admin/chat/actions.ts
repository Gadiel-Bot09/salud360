'use server'

import { createClient } from '@/lib/supabase/server'
import { createClient as createAdminClient } from '@supabase/supabase-js'
import { revalidatePath } from 'next/cache'
import {
  buildDirectChannelKey,
  buildMessagePreview,
  canManageGroupMembers,
  toggleReactionMap,
  type ChatChannelSummary,
  type ChatMessageItem,
  type ChatParticipantInfo,
  type ChatParticipantRole,
  type ChatReactionMap,
  type ChatUserProfile,
} from '@/lib/internal-chat'

function getAdminSupabase() {
  return createAdminClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.SUPABASE_SERVICE_ROLE_KEY!
  )
}

interface CallerContext {
  userId: string
  fullName: string | null
  email: string
  institutionId: string | null
  roleName: string
  isSuperAdmin: boolean
}

async function getChatCallerContext(): Promise<CallerContext | null> {
  const sb = await createClient()
  const { data: { user } } = await sb.auth.getUser()
  if (!user) return null

  const admin = getAdminSupabase()
  const { data: profileRaw } = await admin
    .from('users')
    .select('id, full_name, email, institution_id, active, roles(name)')
    .eq('id', user.id)
    .single()

  const profile = profileRaw as any
  if (!profile || profile.active === false) return null

  const roleRaw = profile.roles
  const roleObj = Array.isArray(roleRaw) ? roleRaw[0] : roleRaw
  const roleName: string = roleObj?.name || 'Usuario'

  return {
    userId: user.id,
    fullName: profile.full_name || null,
    email: profile.email || user.email || '',
    institutionId: profile.institution_id || null,
    roleName,
    isSuperAdmin: roleName === 'Super Admin',
  }
}

function mapRawUser(u: any): ChatUserProfile {
  const roleRaw = u.roles
  const roleObj = Array.isArray(roleRaw) ? roleRaw[0] : roleRaw
  return {
    id: u.id,
    full_name: u.full_name || null,
    email: u.email,
    role_name: roleObj?.name || 'Usuario',
    institution_id: u.institution_id || null,
  }
}

/**
 * Obtiene usuarios elegibles dentro del alcance institucional permitido (aislamiento multi-tenant).
 * - Un usuario de clínica ve a todos los usuarios activos de SU institución y al Super Admin global.
 * - Un Super Admin global ve los usuarios activos de la institución seleccionada (o de todas si no filtra).
 */
async function fetchEligiblePeers(
  caller: CallerContext,
  scopeInstitutionId: string | null
): Promise<ChatUserProfile[]> {
  const admin = getAdminSupabase()
  const { data } = await admin
    .from('users')
    .select('id, full_name, email, institution_id, active, roles(name)')
    .eq('active', true)
    .order('full_name')

  const allActive = ((data || []) as any[]).map(mapRawUser)

  return allActive.filter(u => {
    if (u.id === caller.userId) return false
    if (u.role_name === 'Paciente') return false

    if (caller.institutionId) {
      // Estricto aislamiento: solo misma institución o Super Admin global de la instancia
      return u.institution_id === caller.institutionId || (u.institution_id === null && u.role_name === 'Super Admin')
    }

    // Super Admin global: filtrar por institución seleccionada (más otros Super Admins)
    if (scopeInstitutionId) {
      return u.institution_id === scopeInstitutionId || (u.institution_id === null && u.role_name === 'Super Admin')
    }
    return true
  })
}

export async function getChatBootstrapData(institutionIdParam?: string | null): Promise<{
  success: boolean
  migrationMissing?: boolean
  error?: string
  currentUser?: ChatUserProfile
  scopeInstitutionId?: string | null
  peers?: ChatUserProfile[]
  channels?: ChatChannelSummary[]
}> {
  const caller = await getChatCallerContext()
  if (!caller) return { success: false, error: 'Sesión no válida.' }

  const admin = getAdminSupabase()
  const scopeInstitutionId = caller.institutionId || institutionIdParam || null

  // 1. Obtener SOLO los canales donde el usuario actual es participante (privacidad estricta)
  const { data: myMemberships, error: memErr } = await admin
    .from('chat_participants')
    .select('channel_id, role, last_read_at')
    .eq('user_id', caller.userId)

  if (memErr) {
    const msg = memErr.message?.toLowerCase() || ''
    if (msg.includes('chat_participants') || msg.includes('does not exist') || msg.includes('schema cache')) {
      return { success: true, migrationMissing: true }
    }
    console.error('getChatBootstrapData memberships error:', memErr)
    return { success: false, error: 'No se pudieron cargar las conversaciones.' }
  }

  const peers = await fetchEligiblePeers(caller, scopeInstitutionId)
  const currentUser: ChatUserProfile = {
    id: caller.userId,
    full_name: caller.fullName,
    email: caller.email,
    role_name: caller.roleName,
    institution_id: caller.institutionId,
  }

  const channelIds = (myMemberships || []).map((m: any) => m.channel_id)
  if (channelIds.length === 0) {
    return {
      success: true,
      currentUser,
      scopeInstitutionId,
      peers,
      channels: [],
    }
  }

  const [channelsRes, allPartsRes, recentMsgsRes] = await Promise.all([
    admin
      .from('chat_channels')
      .select('*')
      .in('id', channelIds)
      .order('last_message_at', { ascending: false }),
    admin
      .from('chat_participants')
      .select('channel_id, user_id, role, last_read_at')
      .in('channel_id', channelIds),
    admin
      .from('chat_messages')
      .select('id, channel_id, sender_id, created_at')
      .in('channel_id', channelIds)
      .is('deleted_at', null)
      .neq('sender_id', caller.userId)
      .order('created_at', { ascending: false })
      .limit(500),
  ])

  const allPartRows = (allPartsRes.data || []) as any[]
  const uniquePartUserIds = Array.from(new Set(allPartRows.map(r => r.user_id).filter(Boolean)))
  const userProfileMap = new Map<string, ChatUserProfile>()
  if (uniquePartUserIds.length > 0) {
    const { data: partUsers } = await admin
      .from('users')
      .select('id, full_name, email, institution_id, roles(name)')
      .in('id', uniquePartUserIds)
    for (const u of (partUsers || []) as any[]) {
      userProfileMap.set(u.id, mapRawUser(u))
    }
  }

  const myMemMap = new Map<string, { role: ChatParticipantRole; last_read_at: string }>()
  for (const m of (myMemberships || []) as any[]) {
    myMemMap.set(m.channel_id, {
      role: (m.role || 'member') as ChatParticipantRole,
      last_read_at: m.last_read_at,
    })
  }

  const partsByChannel = new Map<string, ChatParticipantInfo[]>()
  for (const row of allPartRows) {
    const u = userProfileMap.get(row.user_id)
    if (!u) continue
    const list = partsByChannel.get(row.channel_id) || []
    list.push({
      ...u,
      chat_role: (row.role || 'member') as ChatParticipantRole,
      last_read_at: row.last_read_at,
    })
    partsByChannel.set(row.channel_id, list)
  }

  // Contar mensajes no leídos por canal
  const unreadByChannel = new Map<string, number>()
  for (const msg of (recentMsgsRes.data || []) as any[]) {
    const myInfo = myMemMap.get(msg.channel_id)
    if (!myInfo) continue
    if (new Date(msg.created_at).getTime() > new Date(myInfo.last_read_at).getTime()) {
      unreadByChannel.set(msg.channel_id, (unreadByChannel.get(msg.channel_id) || 0) + 1)
    }
  }

  const channels: ChatChannelSummary[] = ((channelsRes.data || []) as any[]).map(c => {
    const myInfo = myMemMap.get(c.id) || { role: 'member' as ChatParticipantRole, last_read_at: c.created_at }
    return {
      id: c.id,
      institution_id: c.institution_id || null,
      type: c.type,
      name: c.name || null,
      description: c.description || null,
      created_by: c.created_by || null,
      last_message_at: c.last_message_at,
      last_message_preview: c.last_message_preview || null,
      created_at: c.created_at,
      my_role: myInfo.role,
      my_last_read_at: myInfo.last_read_at,
      unread_count: unreadByChannel.get(c.id) || 0,
      participants: partsByChannel.get(c.id) || [],
    }
  })

  return {
    success: true,
    currentUser,
    scopeInstitutionId,
    peers,
    channels,
  }
}

export async function getChannelMessages(channelId: string): Promise<{
  success: boolean
  error?: string
  messages?: ChatMessageItem[]
}> {
  const caller = await getChatCallerContext()
  if (!caller) return { success: false, error: 'Sesión no válida.' }

  const admin = getAdminSupabase()

  // Privacidad estricta: validar que el usuario pertenece a este canal
  const { data: membership } = await admin
    .from('chat_participants')
    .select('channel_id')
    .eq('channel_id', channelId)
    .eq('user_id', caller.userId)
    .single()

  if (!membership) {
    return { success: false, error: 'No tienes acceso a esta conversación privada.' }
  }

  const { data: rawMsgs, error } = await admin
    .from('chat_messages')
    .select('id, channel_id, sender_id, content, reply_to_id, reactions_json, deleted_at, edited_at, created_at')
    .eq('channel_id', channelId)
    .order('created_at', { ascending: false })
    .limit(120)

  if (error) {
    console.error('getChannelMessages error:', error)
    return { success: false, error: 'No se pudieron cargar los mensajes.' }
  }

  // Marcar como leído para el usuario actual
  await admin
    .from('chat_participants')
    .update({ last_read_at: new Date().toISOString() })
    .eq('channel_id', channelId)
    .eq('user_id', caller.userId)

  const ordered = [...((rawMsgs || []) as any[])].reverse()
  const senderIds = Array.from(new Set(ordered.map(m => m.sender_id).filter(Boolean)))
  const senderMap = new Map<string, ChatUserProfile>()
  if (senderIds.length > 0) {
    const { data: senderRows } = await admin
      .from('users')
      .select('id, full_name, email, institution_id, roles(name)')
      .in('id', senderIds)
    for (const u of (senderRows || []) as any[]) {
      senderMap.set(u.id, mapRawUser(u))
    }
  }

  const byId = new Map<string, any>()
  for (const m of ordered) byId.set(m.id, m)

  const messages: ChatMessageItem[] = ordered.map(m => {
    const sender = senderMap.get(m.sender_id) || null
    const repliedRaw = m.reply_to_id ? byId.get(m.reply_to_id) : null
    const repliedSender = repliedRaw ? (senderMap.get(repliedRaw.sender_id) || null) : null

    return {
      id: m.id,
      channel_id: m.channel_id,
      sender_id: m.sender_id,
      sender_name: sender?.full_name || sender?.email || 'Usuario',
      sender_role: sender?.role_name || '',
      content: m.deleted_at ? '' : m.content,
      reply_to_id: m.reply_to_id || null,
      reply_preview: repliedRaw
        ? {
            id: repliedRaw.id,
            sender_name: repliedSender?.full_name || repliedSender?.email || 'Usuario',
            content: repliedRaw.deleted_at ? 'Mensaje eliminado' : buildMessagePreview(repliedRaw.content, 90),
            deleted: Boolean(repliedRaw.deleted_at),
          }
        : null,
      reactions_json: (m.reactions_json && typeof m.reactions_json === 'object' ? m.reactions_json : {}) as ChatReactionMap,
      deleted_at: m.deleted_at || null,
      edited_at: m.edited_at || null,
      created_at: m.created_at,
    }
  })

  return { success: true, messages }
}

export async function startDirectMessage(params: {
  targetUserId: string
  scopeInstitutionId?: string | null
}): Promise<{ success: boolean; error?: string; channelId?: string }> {
  const caller = await getChatCallerContext()
  if (!caller) return { success: false, error: 'Sesión no válida.' }
  if (!params.targetUserId || params.targetUserId === caller.userId) {
    return { success: false, error: 'Selecciona otro usuario para iniciar la conversación.' }
  }

  const eligible = await fetchEligiblePeers(caller, caller.institutionId || params.scopeInstitutionId || null)
  const target = eligible.find(u => u.id === params.targetUserId)
  if (!target) {
    return { success: false, error: 'El usuario seleccionado no está activo o pertenece a otra institución.' }
  }

  const channelInstId = caller.institutionId || target.institution_id || params.scopeInstitutionId || null
  const directKey = buildDirectChannelKey(channelInstId, caller.userId, target.id)
  const admin = getAdminSupabase()

  // Si ya existe el DM entre ambos, reutilizarlo sin duplicar
  const { data: existing } = await admin
    .from('chat_channels')
    .select('id')
    .eq('direct_key', directKey)
    .maybeSingle()

  if (existing?.id) {
    return { success: true, channelId: existing.id }
  }

  const { data: created, error: createErr } = await admin
    .from('chat_channels')
    .insert({
      institution_id: channelInstId,
      type: 'direct',
      name: null,
      direct_key: directKey,
      created_by: caller.userId,
      last_message_at: new Date().toISOString(),
      last_message_preview: null,
    })
    .select('id')
    .single()

  if (createErr || !created) {
    // Manejo seguro de condición de carrera si ambos abrieron el DM al mismo milisegundo
    const { data: retry } = await admin
      .from('chat_channels')
      .select('id')
      .eq('direct_key', directKey)
      .maybeSingle()
    if (retry?.id) return { success: true, channelId: retry.id }
    console.error('startDirectMessage error:', createErr)
    return { success: false, error: 'No se pudo iniciar la conversación privada.' }
  }

  await admin.from('chat_participants').insert([
    { channel_id: created.id, user_id: caller.userId, role: 'member' },
    { channel_id: created.id, user_id: target.id, role: 'member' },
  ])

  revalidatePath('/admin/chat')
  return { success: true, channelId: created.id }
}

export async function createGroupChannel(params: {
  name: string
  description?: string
  memberIds: string[]
  scopeInstitutionId?: string | null
}): Promise<{ success: boolean; error?: string; channelId?: string }> {
  const caller = await getChatCallerContext()
  if (!caller) return { success: false, error: 'Sesión no válida.' }

  const trimmedName = (params.name || '').trim()
  if (trimmedName.length < 2 || trimmedName.length > 80) {
    return { success: false, error: 'El nombre del grupo debe tener entre 2 y 80 caracteres.' }
  }

  const uniqueMembers = Array.from(new Set((params.memberIds || []).filter(id => id && id !== caller.userId)))
  if (uniqueMembers.length === 0) {
    return { success: false, error: 'Debes agregar al menos 1 participante adicional al grupo.' }
  }

  const eligible = await fetchEligiblePeers(caller, caller.institutionId || params.scopeInstitutionId || null)
  const eligibleMap = new Map(eligible.map(u => [u.id, u]))
  const validMembers = uniqueMembers.filter(id => eligibleMap.has(id))

  if (validMembers.length === 0) {
    return { success: false, error: 'Los usuarios seleccionados no pertenecen a esta institución.' }
  }

  const firstPeerInst = eligibleMap.get(validMembers[0])?.institution_id || null
  const channelInstId = caller.institutionId || params.scopeInstitutionId || firstPeerInst || null
  const admin = getAdminSupabase()
  const nowIso = new Date().toISOString()

  const { data: created, error: createErr } = await admin
    .from('chat_channels')
    .insert({
      institution_id: channelInstId,
      type: 'group',
      name: trimmedName,
      description: (params.description || '').trim().slice(0, 240) || null,
      created_by: caller.userId,
      last_message_at: nowIso,
      last_message_preview: `Grupo creado por ${caller.fullName || caller.email}`,
    })
    .select('id')
    .single()

  if (createErr || !created) {
    console.error('createGroupChannel error:', createErr)
    return { success: false, error: 'No se pudo crear el grupo interno.' }
  }

  const participantRows = [
    { channel_id: created.id, user_id: caller.userId, role: 'owner', last_read_at: nowIso },
    ...validMembers.map(uid => ({
      channel_id: created.id,
      user_id: uid,
      role: 'member',
      last_read_at: nowIso,
    })),
  ]

  const { error: partErr } = await admin.from('chat_participants').insert(participantRows)
  if (partErr) {
    console.error('createGroupChannel participants error:', partErr)
    return { success: false, error: 'Grupo creado, pero falló la asignación de integrantes.' }
  }

  revalidatePath('/admin/chat')
  return { success: true, channelId: created.id }
}

export async function sendChatMessage(params: {
  channelId: string
  content: string
  replyToId?: string | null
}): Promise<{ success: boolean; error?: string; message?: ChatMessageItem }> {
  const caller = await getChatCallerContext()
  if (!caller) return { success: false, error: 'Sesión no válida.' }

  const trimmed = (params.content || '').trim()
  if (!trimmed) return { success: false, error: 'El mensaje no puede estar vacío.' }
  if (trimmed.length > 4000) return { success: false, error: 'El mensaje supera el límite de 4,000 caracteres.' }

  const admin = getAdminSupabase()

  // Verificar membresía estricta
  const { data: membership } = await admin
    .from('chat_participants')
    .select('channel_id')
    .eq('channel_id', params.channelId)
    .eq('user_id', caller.userId)
    .single()

  if (!membership) {
    return { success: false, error: 'No haces parte de esta conversación.' }
  }

  // Validar que el mensaje respondido pertenezca al mismo canal (evita fugas cruzadas entre canales)
  let validReplyId: string | null = null
  let replyPreview: ChatMessageItem['reply_preview'] = null
  if (params.replyToId) {
    const { data: rep } = await admin
      .from('chat_messages')
      .select('id, channel_id, sender_id, content, deleted_at')
      .eq('id', params.replyToId)
      .eq('channel_id', params.channelId)
      .maybeSingle()
    if (rep) {
      validReplyId = rep.id
      const { data: repUserRow } = await admin
        .from('users')
        .select('id, full_name, email, institution_id, roles(name)')
        .eq('id', rep.sender_id)
        .maybeSingle()
      const repSender = repUserRow ? mapRawUser(repUserRow) : null
      replyPreview = {
        id: rep.id,
        sender_name: repSender?.full_name || repSender?.email || 'Usuario',
        content: rep.deleted_at ? 'Mensaje eliminado' : buildMessagePreview(rep.content, 90),
        deleted: Boolean(rep.deleted_at),
      }
    }
  }

  const nowIso = new Date().toISOString()
  const { data: inserted, error: insErr } = await admin
    .from('chat_messages')
    .insert({
      channel_id: params.channelId,
      sender_id: caller.userId,
      content: trimmed,
      reply_to_id: validReplyId,
      reactions_json: {},
    })
    .select('id, channel_id, sender_id, content, reply_to_id, reactions_json, deleted_at, edited_at, created_at')
    .single()

  if (insErr || !inserted) {
    console.error('sendChatMessage error:', insErr)
    return { success: false, error: 'No se pudo enviar el mensaje.' }
  }

  const previewText = `${caller.fullName?.split(' ')[0] || caller.email.split('@')[0]}: ${buildMessagePreview(trimmed, 64)}`

  await Promise.all([
    admin
      .from('chat_channels')
      .update({
        last_message_at: inserted.created_at || nowIso,
        last_message_preview: previewText,
      })
      .eq('id', params.channelId),
    admin
      .from('chat_participants')
      .update({ last_read_at: inserted.created_at || nowIso })
      .eq('channel_id', params.channelId)
      .eq('user_id', caller.userId),
  ])

  const message: ChatMessageItem = {
    id: inserted.id,
    channel_id: inserted.channel_id,
    sender_id: inserted.sender_id,
    sender_name: caller.fullName || caller.email,
    sender_role: caller.roleName,
    content: inserted.content,
    reply_to_id: inserted.reply_to_id || null,
    reply_preview: replyPreview,
    reactions_json: {},
    deleted_at: null,
    edited_at: null,
    created_at: inserted.created_at,
  }

  return { success: true, message }
}

export async function toggleMessageReaction(params: {
  messageId: string
  emoji: string
}): Promise<{ success: boolean; error?: string; reactions?: ChatReactionMap }> {
  const caller = await getChatCallerContext()
  if (!caller) return { success: false, error: 'Sesión no válida.' }

  const admin = getAdminSupabase()
  const { data: msg } = await admin
    .from('chat_messages')
    .select('id, channel_id, reactions_json, deleted_at')
    .eq('id', params.messageId)
    .single()

  if (!msg || msg.deleted_at) {
    return { success: false, error: 'Mensaje no disponible.' }
  }

  const { data: membership } = await admin
    .from('chat_participants')
    .select('channel_id')
    .eq('channel_id', msg.channel_id)
    .eq('user_id', caller.userId)
    .single()

  if (!membership) {
    return { success: false, error: 'Sin acceso a esta conversación.' }
  }

  const updated = toggleReactionMap(msg.reactions_json as ChatReactionMap, params.emoji, caller.userId)
  const { error } = await admin
    .from('chat_messages')
    .update({ reactions_json: updated })
    .eq('id', msg.id)

  if (error) {
    return { success: false, error: 'No se pudo actualizar la reacción.' }
  }

  return { success: true, reactions: updated }
}

export async function deleteChatMessage(messageId: string): Promise<{ success: boolean; error?: string }> {
  const caller = await getChatCallerContext()
  if (!caller) return { success: false, error: 'Sesión no válida.' }

  const admin = getAdminSupabase()
  const { data: msg } = await admin
    .from('chat_messages')
    .select('id, channel_id, sender_id')
    .eq('id', messageId)
    .single()

  if (!msg) return { success: false, error: 'Mensaje no encontrado.' }
  if (msg.sender_id !== caller.userId) {
    return { success: false, error: 'Solo puedes eliminar tus propios mensajes.' }
  }

  const { error } = await admin
    .from('chat_messages')
    .update({ deleted_at: new Date().toISOString(), content: '', reactions_json: {} })
    .eq('id', msg.id)

  if (error) return { success: false, error: 'No se pudo eliminar el mensaje.' }
  return { success: true }
}

export async function markChannelAsRead(channelId: string): Promise<{ success: boolean }> {
  const caller = await getChatCallerContext()
  if (!caller) return { success: false }

  const admin = getAdminSupabase()
  await admin
    .from('chat_participants')
    .update({ last_read_at: new Date().toISOString() })
    .eq('channel_id', channelId)
    .eq('user_id', caller.userId)

  return { success: true }
}

export async function addGroupMembers(params: {
  channelId: string
  userIds: string[]
}): Promise<{ success: boolean; error?: string }> {
  const caller = await getChatCallerContext()
  if (!caller) return { success: false, error: 'Sesión no válida.' }

  const admin = getAdminSupabase()
  const [{ data: channel }, { data: myMem }] = await Promise.all([
    admin.from('chat_channels').select('id, type, institution_id').eq('id', params.channelId).single(),
    admin
      .from('chat_participants')
      .select('role')
      .eq('channel_id', params.channelId)
      .eq('user_id', caller.userId)
      .single(),
  ])

  if (!channel || channel.type !== 'group' || !myMem) {
    return { success: false, error: 'Grupo no encontrado o sin acceso.' }
  }
  if (!canManageGroupMembers(myMem.role as ChatParticipantRole)) {
    return { success: false, error: 'Solo el creador o administrador del grupo puede agregar integrantes.' }
  }

  const eligible = await fetchEligiblePeers(caller, channel.institution_id)
  const eligibleIds = new Set(eligible.map(u => u.id))
  const validToAdd = Array.from(new Set(params.userIds)).filter(uid => eligibleIds.has(uid))

  if (validToAdd.length === 0) {
    return { success: false, error: 'No hay usuarios válidos seleccionados para agregar.' }
  }

  const nowIso = new Date().toISOString()
  const { error } = await admin
    .from('chat_participants')
    .upsert(
      validToAdd.map(uid => ({
        channel_id: channel.id,
        user_id: uid,
        role: 'member',
        last_read_at: nowIso,
      })),
      { onConflict: 'channel_id,user_id', ignoreDuplicates: true }
    )

  if (error) {
    return { success: false, error: 'No se pudieron agregar los participantes.' }
  }

  revalidatePath('/admin/chat')
  return { success: true }
}

export async function leaveGroupChannel(channelId: string): Promise<{ success: boolean; error?: string }> {
  const caller = await getChatCallerContext()
  if (!caller) return { success: false, error: 'Sesión no válida.' }

  const admin = getAdminSupabase()
  const { data: channel } = await admin
    .from('chat_channels')
    .select('id, type')
    .eq('id', channelId)
    .single()

  if (!channel || channel.type !== 'group') {
    return { success: false, error: 'Solo puedes salir de conversaciones grupales.' }
  }

  await admin
    .from('chat_participants')
    .delete()
    .eq('channel_id', channelId)
    .eq('user_id', caller.userId)

  revalidatePath('/admin/chat')
  return { success: true }
}
