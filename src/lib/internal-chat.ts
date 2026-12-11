/**
 * Salud360 — Dominio del Chat Interno Privado en Tiempo Real
 *
 * Módulo puro e isomórfico (seguro en Server Components, Server Actions y Client Components).
 */

export type ChatChannelType = 'direct' | 'group'
export type ChatParticipantRole = 'owner' | 'admin' | 'member'
export type ChatReactionMap = Record<string, string[]>

export interface ChatUserProfile {
  id: string
  full_name: string | null
  email: string
  role_name: string
  institution_id: string | null
}

export interface ChatParticipantInfo extends ChatUserProfile {
  chat_role: ChatParticipantRole
  last_read_at: string
}

export interface ChatChannelSummary {
  id: string
  institution_id: string | null
  type: ChatChannelType
  name: string | null
  description: string | null
  created_by: string | null
  last_message_at: string
  last_message_preview: string | null
  created_at: string
  my_role: ChatParticipantRole
  my_last_read_at: string
  unread_count: number
  participants: ChatParticipantInfo[]
}

export interface ChatMessageReplyPreview {
  id: string
  sender_name: string
  content: string
  deleted: boolean
}

export interface ChatMessageItem {
  id: string
  channel_id: string
  sender_id: string
  sender_name: string
  sender_role: string
  content: string
  reply_to_id: string | null
  reply_preview?: ChatMessageReplyPreview | null
  reactions_json: ChatReactionMap
  deleted_at: string | null
  edited_at: string | null
  created_at: string
}

export const QUICK_REACTION_EMOJIS = ['👍', '✅', '❤️', '👀', '🙏', '🔥', '⚠️'] as const

export const CHAT_EMOJI_CATEGORIES: Array<{ label: string; emojis: string[] }> = [
  {
    label: 'Frecuentes',
    emojis: ['👍', '✅', '🙏', '👋', '😊', '😂', '❤️', '🔥', '👀', '🎉', '⚠️', '📌'],
  },
  {
    label: 'Clínica y Gestión',
    emojis: ['🏥', '🩺', '📋', '📄', '📁', '📎', '🔒', '✍️', '📨', '📤', '⏳', '🕐', '📅', '🔍', '✔️', '❌'],
  },
  {
    label: 'Expresiones',
    emojis: ['😀', '😃', '😄', '😁', '😉', '😌', '😍', '🤔', '😅', '😮', '😢', '🙌', '👏', '🤝', '👌', '💪'],
  },
  {
    label: 'Símbolos',
    emojis: ['🟢', '🟡', '🟠', '🔴', '🔵', '⭐', '💡', '📣', '🔔', '🚀', '✨', '💬'],
  },
]

/**
 * Construye una clave determinística y única para evitar duplicar chats privados 1-a-1
 * entre dos usuarios dentro del mismo entorno institucional.
 */
export function buildDirectChannelKey(
  institutionId: string | null,
  userA: string,
  userB: string
): string {
  const [first, second] = [userA.trim(), userB.trim()].sort()
  const scope = institutionId ? institutionId.trim() : 'global'
  return `dm:${scope}:${first}:${second}`
}

/**
 * Alterna (agrega o quita) una reacción emoji de un usuario sobre un mensaje de forma inmutable.
 */
export function toggleReactionMap(
  current: ChatReactionMap | null | undefined,
  emoji: string,
  userId: string
): ChatReactionMap {
  const cleanEmoji = emoji.trim()
  if (!cleanEmoji || !userId) return { ...(current || {}) }

  const next: ChatReactionMap = {}
  for (const [k, list] of Object.entries(current || {})) {
    if (Array.isArray(list) && list.length > 0) {
      next[k] = [...list]
    }
  }

  const existing = next[cleanEmoji] || []
  if (existing.includes(userId)) {
    const filtered = existing.filter(id => id !== userId)
    if (filtered.length > 0) {
      next[cleanEmoji] = filtered
    } else {
      delete next[cleanEmoji]
    }
  } else {
    next[cleanEmoji] = [...existing, userId]
  }

  return next
}

/**
 * Genera un texto de vista previa limpio de 1 línea para la lista de conversaciones.
 */
export function buildMessagePreview(content: string, maxLen = 78): string {
  const collapsed = (content || '').replace(/\s+/g, ' ').trim()
  if (!collapsed) return ''
  if (collapsed.length <= maxLen) return collapsed
  return `${collapsed.slice(0, maxLen - 1).trimEnd()}…`
}

/**
 * Calcula las iniciales de avatar de un usuario o grupo.
 */
export function getChatInitials(name?: string | null, fallbackEmail?: string | null): string {
  const src = (name || '').trim()
  if (src) {
    const parts = src.split(/\s+/).filter(Boolean)
    if (parts.length >= 2) {
      return `${parts[0][0]}${parts[1][0]}`.toUpperCase()
    }
    return src.slice(0, 2).toUpperCase()
  }
  const email = (fallbackEmail || '').trim()
  return email ? email.slice(0, 2).toUpperCase() : 'US'
}

/**
 * Resuelve el título visible de un canal (para DM muestra el nombre del otro usuario).
 */
export function getChannelDisplayTitle(
  channel: Pick<ChatChannelSummary, 'type' | 'name' | 'participants'>,
  currentUserId: string
): string {
  if (channel.type === 'group') {
    return channel.name?.trim() || 'Grupo interno'
  }
  const peer = channel.participants.find(p => p.id !== currentUserId) || channel.participants[0]
  if (!peer) return 'Mensaje directo'
  return peer.full_name?.trim() || peer.email
}

/**
 * Detecta menciones de radicados (tanto los nuevos cortos institucionales como ODI-26-0001 /
 * TYF-26-0042 / ODI-0001, como los históricos RAD-2026-SYS-...) dentro de un mensaje
 * para renderizarlos como enlaces rápidos hacia la bandeja de solicitudes.
 */
export function splitMessageRadicadoTokens(
  content: string
): Array<{ type: 'text' | 'radicado'; value: string }> {
  if (!content) return []
  const regex = /(\bRAD-[A-Z0-9-]{4,32}\b|\b[A-Z]{2,10}-\d{2}-\d{3,8}\b|\b[A-Z]{2,10}-\d{4,8}\b)/gi
  const parts: Array<{ type: 'text' | 'radicado'; value: string }> = []
  let lastIdx = 0
  let match: RegExpExecArray | null

  while ((match = regex.exec(content)) !== null) {
    if (match.index > lastIdx) {
      parts.push({ type: 'text', value: content.slice(lastIdx, match.index) })
    }
    parts.push({ type: 'radicado', value: match[0].toUpperCase() })
    lastIdx = match.index + match[0].length
  }

  if (lastIdx < content.length) {
    parts.push({ type: 'text', value: content.slice(lastIdx) })
  }

  return parts
}

export function canManageGroupMembers(role: ChatParticipantRole): boolean {
  return role === 'owner' || role === 'admin'
}
