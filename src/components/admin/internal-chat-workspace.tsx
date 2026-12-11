'use client'

import { useState, useEffect, useRef, useMemo, useCallback } from 'react'
import Link from 'next/link'
import { createClient } from '@/lib/supabase/client'
import { formatCO } from '@/lib/utils'
import {
  getChatBootstrapData,
  getChannelMessages,
  startDirectMessage,
  createGroupChannel,
  sendChatMessage,
  toggleMessageReaction,
  deleteChatMessage,
  markChannelAsRead,
  addGroupMembers,
  leaveGroupChannel,
} from '@/app/admin/chat/actions'
import {
  CHAT_EMOJI_CATEGORIES,
  QUICK_REACTION_EMOJIS,
  buildMessagePreview,
  canManageGroupMembers,
  getChannelDisplayTitle,
  getChatInitials,
  splitMessageRadicadoTokens,
  toggleReactionMap,
  type ChatChannelSummary,
  type ChatMessageItem,
  type ChatReactionMap,
  type ChatUserProfile,
} from '@/lib/internal-chat'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import {
  MessageCircle,
  Users,
  UserPlus,
  Send,
  Smile,
  Search,
  Lock,
  Reply,
  Trash2,
  X,
  Check,
  Loader2,
  LogOut,
  Plus,
  ArrowLeft,
  Radio,
  ShieldCheck,
  Hash,
} from 'lucide-react'

interface Props {
  initialUser: ChatUserProfile
  initialPeers: ChatUserProfile[]
  initialChannels: ChatChannelSummary[]
  scopeInstitutionId: string | null
  institutionName: string | null
}

function formatMessageTime(iso: string): string {
  try {
    return formatCO(new Date(iso), 'HH:mm')
  } catch {
    return ''
  }
}

function formatDayLabel(iso: string): string {
  try {
    const d = new Date(iso)
    const msgDay = formatCO(d, 'yyyy-MM-dd')
    const today = formatCO(new Date(), 'yyyy-MM-dd')
    const yesterday = formatCO(new Date(Date.now() - 86400000), 'yyyy-MM-dd')
    if (msgDay === today) return 'Hoy'
    if (msgDay === yesterday) return 'Ayer'
    return formatCO(d, "d 'de' MMMM, yyyy")
  } catch {
    return ''
  }
}

function formatSidebarTime(iso: string): string {
  try {
    const d = new Date(iso)
    const msgDay = formatCO(d, 'yyyy-MM-dd')
    const today = formatCO(new Date(), 'yyyy-MM-dd')
    if (msgDay === today) return formatCO(d, 'HH:mm')
    return formatCO(d, 'd MMM')
  } catch {
    return ''
  }
}

export function InternalChatWorkspace({
  initialUser,
  initialPeers,
  initialChannels,
  scopeInstitutionId,
  institutionName,
}: Props) {
  const [channels, setChannels] = useState<ChatChannelSummary[]>(initialChannels)
  const [peers, setPeers] = useState<ChatUserProfile[]>(initialPeers)
  const [activeChannelId, setActiveChannelId] = useState<string | null>(initialChannels[0]?.id || null)
  const [messages, setMessages] = useState<ChatMessageItem[]>([])
  const [loadingMessages, setLoadingMessages] = useState(false)

  // Filters & mobile panel state
  const [channelSearch, setChannelSearch] = useState('')
  const [channelFilter, setChannelFilter] = useState<'all' | 'direct' | 'group'>('all')
  const [mobileShowChat, setMobileShowChat] = useState(false)

  // Composer state
  const [draft, setDraft] = useState('')
  const [sending, setSending] = useState(false)
  const [replyTarget, setReplyTarget] = useState<ChatMessageItem | null>(null)
  const [showEmojiPicker, setShowEmojiPicker] = useState(false)
  const [emojiCategoryIdx, setEmojiCategoryIdx] = useState(0)
  const [chatError, setChatError] = useState<string | null>(null)

  // Modals: New DM / New Group / Group Members
  const [showNewDmModal, setShowNewDmModal] = useState(false)
  const [dmSearch, setDmSearch] = useState('')
  const [showNewGroupModal, setShowNewGroupModal] = useState(false)
  const [groupName, setGroupName] = useState('')
  const [groupDesc, setGroupDesc] = useState('')
  const [groupMemberIds, setGroupMemberIds] = useState<string[]>([])
  const [modalLoading, setModalLoading] = useState(false)
  const [modalError, setModalError] = useState<string | null>(null)
  const [showMembersModal, setShowMembersModal] = useState(false)
  const [addMemberIds, setAddMemberIds] = useState<string[]>([])

  // Realtime state
  const [realtimeConnected, setRealtimeConnected] = useState(false)
  const [onlineUserIds, setOnlineUserIds] = useState<string[]>([])
  const [typingUsers, setTypingUsers] = useState<Record<string, string>>({})

  const messagesEndRef = useRef<HTMLDivElement>(null)
  const textareaRef = useRef<HTMLTextAreaElement>(null)
  const activeChannelIdRef = useRef<string | null>(activeChannelId)
  const typingChannelRef = useRef<any>(null)
  const lastTypingEmitRef = useRef<number>(0)

  useEffect(() => {
    activeChannelIdRef.current = activeChannelId
  }, [activeChannelId])

  const activeChannel = useMemo(
    () => channels.find(c => c.id === activeChannelId) || null,
    [channels, activeChannelId]
  )

  const userDirectoryMap = useMemo(() => {
    const m = new Map<string, ChatUserProfile>()
    m.set(initialUser.id, initialUser)
    for (const p of peers) m.set(p.id, p)
    for (const ch of channels) {
      for (const p of ch.participants) {
        if (!m.has(p.id)) m.set(p.id, p)
      }
    }
    return m
  }, [initialUser, peers, channels])

  const refreshBootstrap = useCallback(async (selectChannelId?: string) => {
    const res = await getChatBootstrapData(scopeInstitutionId)
    if (res.success && res.channels) {
      setChannels(res.channels)
      if (res.peers) setPeers(res.peers)
      if (selectChannelId) {
        setActiveChannelId(selectChannelId)
      }
    }
  }, [scopeInstitutionId])

  const loadMessagesForChannel = useCallback(async (channelId: string, silent = false) => {
    if (!silent) setLoadingMessages(true)
    setChatError(null)
    const res = await getChannelMessages(channelId)
    if (!silent) setLoadingMessages(false)
    if (res.success && res.messages) {
      setMessages(res.messages)
      setChannels(prev =>
        prev.map(c => (c.id === channelId ? { ...c, unread_count: 0 } : c))
      )
    } else if (res.error) {
      setChatError(res.error)
    }
  }, [])

  // Load messages when active channel changes
  useEffect(() => {
    if (!activeChannelId) {
      setMessages([])
      return
    }
    setReplyTarget(null)
    setShowEmojiPicker(false)
    setTypingUsers({})
    loadMessagesForChannel(activeChannelId)
  }, [activeChannelId, loadMessagesForChannel])

  // Auto-scroll to bottom when messages grow
  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' })
  }, [messages.length, activeChannelId])

  // Supabase Realtime: postgres_changes (protected by PostgreSQL RLS!)
  useEffect(() => {
    const supabase = createClient()

    const dbChannel = supabase
      .channel(`internal-chat-db-${initialUser.id}`)
      .on(
        'postgres_changes',
        { event: 'INSERT', schema: 'public', table: 'chat_messages' },
        payload => {
          const row = payload.new as any
          if (!row?.id || !row?.channel_id) return

          const sender = userDirectoryMap.get(row.sender_id)
          const isCurrentChannel = row.channel_id === activeChannelIdRef.current

          if (isCurrentChannel) {
            setMessages(prev => {
              if (prev.some(m => m.id === row.id)) return prev
              const replySrc = row.reply_to_id ? prev.find(m => m.id === row.reply_to_id) : null
              const newItem: ChatMessageItem = {
                id: row.id,
                channel_id: row.channel_id,
                sender_id: row.sender_id,
                sender_name: sender?.full_name || sender?.email || 'Usuario',
                sender_role: sender?.role_name || '',
                content: row.deleted_at ? '' : row.content || '',
                reply_to_id: row.reply_to_id || null,
                reply_preview: replySrc
                  ? {
                      id: replySrc.id,
                      sender_name: replySrc.sender_name,
                      content: replySrc.deleted_at ? 'Mensaje eliminado' : buildMessagePreview(replySrc.content, 90),
                      deleted: Boolean(replySrc.deleted_at),
                    }
                  : null,
                reactions_json: (row.reactions_json && typeof row.reactions_json === 'object' ? row.reactions_json : {}) as ChatReactionMap,
                deleted_at: row.deleted_at || null,
                edited_at: row.edited_at || null,
                created_at: row.created_at,
              }
              return [...prev, newItem]
            })
            if (row.sender_id !== initialUser.id) {
              markChannelAsRead(row.channel_id)
            }
          }

          // Actualizar lista lateral (preview, orden y no leídos)
          const senderFirst = (sender?.full_name || sender?.email || 'Usuario').split(' ')[0]
          const preview = `${senderFirst}: ${buildMessagePreview(row.content || '', 64)}`

          setChannels(prev => {
            const exists = prev.some(c => c.id === row.channel_id)
            if (!exists) {
              refreshBootstrap()
              return prev
            }
            return prev
              .map(c =>
                c.id === row.channel_id
                  ? {
                      ...c,
                      last_message_at: row.created_at,
                      last_message_preview: preview,
                      unread_count:
                        isCurrentChannel || row.sender_id === initialUser.id
                          ? 0
                          : c.unread_count + 1,
                    }
                  : c
              )
              .sort((a, b) => new Date(b.last_message_at).getTime() - new Date(a.last_message_at).getTime())
          })
        }
      )
      .on(
        'postgres_changes',
        { event: 'UPDATE', schema: 'public', table: 'chat_messages' },
        payload => {
          const row = payload.new as any
          if (!row?.id || row.channel_id !== activeChannelIdRef.current) return
          setMessages(prev =>
            prev.map(m =>
              m.id === row.id
                ? {
                    ...m,
                    content: row.deleted_at ? '' : row.content ?? m.content,
                    deleted_at: row.deleted_at || null,
                    edited_at: row.edited_at || null,
                    reactions_json: (row.reactions_json && typeof row.reactions_json === 'object' ? row.reactions_json : {}) as ChatReactionMap,
                  }
                : m
            )
          )
        }
      )
      .on(
        'postgres_changes',
        {
          event: 'INSERT',
          schema: 'public',
          table: 'chat_participants',
          filter: `user_id=eq.${initialUser.id}`,
        },
        () => {
          // Nuevo DM o Grupo donde nos agregaron -> recargar sidebar al instante
          refreshBootstrap()
        }
      )
      .subscribe(status => {
        setRealtimeConnected(status === 'SUBSCRIBED')
      })

    // Presencia global del equipo (quién está conectado en Chat Interno)
    const presenceChannel = supabase.channel(`internal-chat-presence-${scopeInstitutionId || 'global'}`, {
      config: { presence: { key: initialUser.id } },
    })

    presenceChannel
      .on('presence', { event: 'sync' }, () => {
        const state = presenceChannel.presenceState()
        setOnlineUserIds(Object.keys(state))
      })
      .subscribe(async status => {
        if (status === 'SUBSCRIBED') {
          await presenceChannel.track({
            user_id: initialUser.id,
            name: initialUser.full_name || initialUser.email,
            online_at: new Date().toISOString(),
          })
        }
      })

    return () => {
      supabase.removeChannel(dbChannel)
      supabase.removeChannel(presenceChannel)
    }
  }, [initialUser.id, initialUser.full_name, initialUser.email, scopeInstitutionId, userDirectoryMap, refreshBootstrap])

  // Broadcast typing indicator per active channel (zero DB writes)
  useEffect(() => {
    if (!activeChannelId) return
    const supabase = createClient()
    const room = supabase.channel(`chat-typing-${activeChannelId}`)
    const timeouts = new Map<string, ReturnType<typeof setTimeout>>()

    room
      .on('broadcast', { event: 'typing' }, ({ payload }) => {
        if (!payload?.userId || payload.userId === initialUser.id) return
        const uid = String(payload.userId)
        const name = String(payload.name || 'Alguien')
        setTypingUsers(prev => ({ ...prev, [uid]: name }))
        const existing = timeouts.get(uid)
        if (existing) clearTimeout(existing)
        timeouts.set(
          uid,
          setTimeout(() => {
            setTypingUsers(prev => {
              const next = { ...prev }
              delete next[uid]
              return next
            })
          }, 2800)
        )
      })
      .subscribe()

    typingChannelRef.current = room

    return () => {
      timeouts.forEach(t => clearTimeout(t))
      typingChannelRef.current = null
      supabase.removeChannel(room)
    }
  }, [activeChannelId, initialUser.id])

  // Resilient fallback polling ONLY if Realtime WebSocket is disconnected (e.g. corporate firewall)
  useEffect(() => {
    if (realtimeConnected) return
    const timer = setInterval(() => {
      if (typeof document !== 'undefined' && document.visibilityState !== 'visible') return
      refreshBootstrap()
      if (activeChannelIdRef.current) {
        loadMessagesForChannel(activeChannelIdRef.current, true)
      }
    }, 12000)
    return () => clearInterval(timer)
  }, [realtimeConnected, refreshBootstrap, loadMessagesForChannel])

  const emitTyping = () => {
    const now = Date.now()
    if (!typingChannelRef.current || now - lastTypingEmitRef.current < 1800) return
    lastTypingEmitRef.current = now
    typingChannelRef.current.send({
      type: 'broadcast',
      event: 'typing',
      payload: {
        userId: initialUser.id,
        name: initialUser.full_name?.split(' ')[0] || initialUser.email.split('@')[0],
      },
    })
  }

  const handleInsertEmoji = (emoji: string) => {
    const el = textareaRef.current
    if (!el) {
      setDraft(prev => prev + emoji)
      return
    }
    const start = el.selectionStart ?? draft.length
    const end = el.selectionEnd ?? draft.length
    const next = draft.slice(0, start) + emoji + draft.slice(end)
    setDraft(next)
    requestAnimationFrame(() => {
      el.focus()
      const pos = start + emoji.length
      el.setSelectionRange(pos, pos)
    })
  }

  const handleSend = async () => {
    if (!activeChannelId || !draft.trim() || sending) return
    const textToSend = draft.trim()
    const replyId = replyTarget?.id || null

    setSending(true)
    setChatError(null)
    setDraft('')
    setReplyTarget(null)
    setShowEmojiPicker(false)

    const res = await sendChatMessage({
      channelId: activeChannelId,
      content: textToSend,
      replyToId: replyId,
    })

    setSending(false)
    if (!res.success || !res.message) {
      setChatError(res.error || 'No se pudo enviar el mensaje.')
      setDraft(textToSend)
      return
    }

    const sentMsg = res.message
    setMessages(prev => (prev.some(m => m.id === sentMsg.id) ? prev : [...prev, sentMsg]))

    const senderFirst = (initialUser.full_name || initialUser.email).split(' ')[0]
    const preview = `${senderFirst}: ${buildMessagePreview(sentMsg.content, 64)}`
    setChannels(prev =>
      prev
        .map(c =>
          c.id === activeChannelId
            ? { ...c, last_message_at: sentMsg.created_at, last_message_preview: preview, unread_count: 0 }
            : c
        )
        .sort((a, b) => new Date(b.last_message_at).getTime() - new Date(a.last_message_at).getTime())
    )
    textareaRef.current?.focus()
  }

  const handleToggleReaction = async (messageId: string, emoji: string) => {
    // Optimistic update
    setMessages(prev =>
      prev.map(m =>
        m.id === messageId
          ? { ...m, reactions_json: toggleReactionMap(m.reactions_json, emoji, initialUser.id) }
          : m
      )
    )
    const res = await toggleMessageReaction({ messageId, emoji })
    if (res.success && res.reactions) {
      setMessages(prev =>
        prev.map(m => (m.id === messageId ? { ...m, reactions_json: res.reactions! } : m))
      )
    }
  }

  const handleDeleteMessage = async (messageId: string) => {
    const res = await deleteChatMessage(messageId)
    if (res.success) {
      setMessages(prev =>
        prev.map(m =>
          m.id === messageId
            ? { ...m, content: '', deleted_at: new Date().toISOString(), reactions_json: {} }
            : m
        )
      )
    }
  }

  const handleStartDm = async (targetUserId: string) => {
    setModalLoading(true)
    setModalError(null)
    const res = await startDirectMessage({ targetUserId, scopeInstitutionId })
    setModalLoading(false)
    if (!res.success || !res.channelId) {
      setModalError(res.error || 'No se pudo abrir la conversación privada.')
      return
    }
    setShowNewDmModal(false)
    setDmSearch('')
    await refreshBootstrap(res.channelId)
    setMobileShowChat(true)
  }

  const handleCreateGroup = async () => {
    setModalLoading(true)
    setModalError(null)
    const res = await createGroupChannel({
      name: groupName,
      description: groupDesc,
      memberIds: groupMemberIds,
      scopeInstitutionId,
    })
    setModalLoading(false)
    if (!res.success || !res.channelId) {
      setModalError(res.error || 'No se pudo crear el grupo.')
      return
    }
    setShowNewGroupModal(false)
    setGroupName('')
    setGroupDesc('')
    setGroupMemberIds([])
    await refreshBootstrap(res.channelId)
    setMobileShowChat(true)
  }

  const handleAddGroupMembers = async () => {
    if (!activeChannel || addMemberIds.length === 0) return
    setModalLoading(true)
    setModalError(null)
    const res = await addGroupMembers({ channelId: activeChannel.id, userIds: addMemberIds })
    setModalLoading(false)
    if (!res.success) {
      setModalError(res.error || 'No se pudieron agregar los integrantes.')
      return
    }
    setAddMemberIds([])
    await refreshBootstrap(activeChannel.id)
  }

  const handleLeaveGroup = async () => {
    if (!activeChannel || activeChannel.type !== 'group') return
    setModalLoading(true)
    const res = await leaveGroupChannel(activeChannel.id)
    setModalLoading(false)
    if (res.success) {
      setShowMembersModal(false)
      const remaining = channels.filter(c => c.id !== activeChannel.id)
      setChannels(remaining)
      setActiveChannelId(remaining[0]?.id || null)
      setMobileShowChat(false)
    }
  }

  const filteredChannels = useMemo(() => {
    const q = channelSearch.trim().toLowerCase()
    return channels.filter(c => {
      if (channelFilter !== 'all' && c.type !== channelFilter) return false
      if (!q) return true
      const title = getChannelDisplayTitle(c, initialUser.id).toLowerCase()
      const preview = (c.last_message_preview || '').toLowerCase()
      return title.includes(q) || preview.includes(q)
    })
  }, [channels, channelSearch, channelFilter, initialUser.id])

  const filteredDmPeers = useMemo(() => {
    const q = dmSearch.trim().toLowerCase()
    return peers.filter(p => {
      if (!q) return true
      return (
        (p.full_name || '').toLowerCase().includes(q) ||
        p.email.toLowerCase().includes(q) ||
        p.role_name.toLowerCase().includes(q)
      )
    })
  }, [peers, dmSearch])

  const activePeerForDm = useMemo(() => {
    if (!activeChannel || activeChannel.type !== 'direct') return null
    return activeChannel.participants.find(p => p.id !== initialUser.id) || null
  }, [activeChannel, initialUser.id])

  const availablePeersToAdd = useMemo(() => {
    if (!activeChannel) return []
    const existingIds = new Set(activeChannel.participants.map(p => p.id))
    return peers.filter(p => !existingIds.has(p.id))
  }, [activeChannel, peers])

  const typingList = Object.values(typingUsers)

  return (
    <div className="h-[calc(100vh-0px)] flex flex-col bg-slate-50">
      {/* Main Split Workspace */}
      <div className="flex-1 flex min-h-0 overflow-hidden">
        {/* ── LEFT PANEL: Channels List ──────────────────────────────────── */}
        <aside
          className={`${
            mobileShowChat ? 'hidden md:flex' : 'flex'
          } w-full md:w-[330px] lg:w-[360px] shrink-0 flex-col bg-white border-r border-slate-200`}
        >
          {/* Header */}
          <div className="p-4 border-b border-slate-100 space-y-3">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2.5 min-w-0">
                <div className="w-9 h-9 rounded-xl bg-gradient-to-br from-teal-600 to-cyan-700 text-white flex items-center justify-center shadow-sm shrink-0">
                  <MessageCircle className="w-5 h-5" />
                </div>
                <div className="min-w-0">
                  <h1 className="text-base font-bold text-slate-900 leading-tight truncate">
                    Chat Interno
                  </h1>
                  <p className="text-[11px] text-slate-500 truncate flex items-center gap-1">
                    <Lock className="w-3 h-3 text-emerald-600 shrink-0" />
                    {institutionName || 'Equipo privado'}
                  </p>
                </div>
              </div>

              <span
                title={realtimeConnected ? 'Conectado en tiempo real (WebSockets)' : 'Sincronización automática activa'}
                className={`inline-flex items-center gap-1 text-[10px] font-bold px-2 py-0.5 rounded-full border shrink-0 ${
                  realtimeConnected
                    ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                    : 'bg-amber-50 text-amber-700 border-amber-200'
                }`}
              >
                <Radio className={`w-2.5 h-2.5 ${realtimeConnected ? 'animate-pulse' : ''}`} />
                {realtimeConnected ? 'En vivo' : 'Sync'}
              </span>
            </div>

            {/* Action buttons: New DM + New Group */}
            <div className="grid grid-cols-2 gap-2">
              <Button
                type="button"
                size="sm"
                variant="outline"
                onClick={() => {
                  setModalError(null)
                  setShowNewDmModal(true)
                }}
                className="h-8 text-xs font-semibold border-teal-200 text-teal-800 bg-teal-50/50 hover:bg-teal-100 gap-1.5"
              >
                <UserPlus className="w-3.5 h-3.5" />
                Mensaje Privado
              </Button>
              <Button
                type="button"
                size="sm"
                onClick={() => {
                  setModalError(null)
                  setShowNewGroupModal(true)
                }}
                className="h-8 text-xs font-semibold bg-indigo-600 hover:bg-indigo-700 text-white gap-1.5"
              >
                <Users className="w-3.5 h-3.5" />
                Nuevo Grupo
              </Button>
            </div>

            {/* Search + Tabs */}
            <div className="relative">
              <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <Input
                value={channelSearch}
                onChange={e => setChannelSearch(e.target.value)}
                placeholder="Buscar conversación o persona..."
                className="pl-8 h-8 text-xs bg-slate-50 border-slate-200"
              />
            </div>

            <div className="flex items-center gap-1">
              {(
                [
                  { id: 'all', label: 'Todos' },
                  { id: 'direct', label: 'Privados' },
                  { id: 'group', label: 'Grupos' },
                ] as const
              ).map(tab => (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setChannelFilter(tab.id)}
                  className={`flex-1 py-1 rounded-lg text-[11px] font-semibold transition-colors ${
                    channelFilter === tab.id
                      ? 'bg-slate-900 text-white'
                      : 'text-slate-500 hover:bg-slate-100'
                  }`}
                >
                  {tab.label}
                </button>
              ))}
            </div>
          </div>

          {/* Conversations List */}
          <div className="flex-1 overflow-y-auto divide-y divide-slate-100">
            {filteredChannels.length === 0 ? (
              <div className="p-6 text-center space-y-2">
                <MessageCircle className="w-10 h-10 text-slate-200 mx-auto" />
                <p className="text-xs font-semibold text-slate-500">
                  {channels.length === 0
                    ? 'Aún no tienes conversaciones.'
                    : 'No hay coincidencias con tu búsqueda.'}
                </p>
                <p className="text-[11px] text-slate-400 leading-relaxed">
                  Inicia un <strong>Mensaje Privado</strong> o crea un <strong>Grupo</strong> con tu equipo.
                </p>
              </div>
            ) : (
              filteredChannels.map(ch => {
                const isSelected = ch.id === activeChannelId
                const title = getChannelDisplayTitle(ch, initialUser.id)
                const peer = ch.type === 'direct' ? ch.participants.find(p => p.id !== initialUser.id) : null
                const isPeerOnline = Boolean(peer && onlineUserIds.includes(peer.id))

                return (
                  <button
                    key={ch.id}
                    type="button"
                    onClick={() => {
                      setActiveChannelId(ch.id)
                      setMobileShowChat(true)
                    }}
                    className={`w-full text-left px-4 py-3 flex items-center gap-3 transition-colors ${
                      isSelected
                        ? 'bg-teal-50/80 border-l-4 border-l-teal-600'
                        : 'hover:bg-slate-50 border-l-4 border-l-transparent'
                    }`}
                  >
                    <div className="relative shrink-0">
                      <div
                        className={`w-10 h-10 rounded-full flex items-center justify-center text-xs font-bold text-white shadow-xs ${
                          ch.type === 'group'
                            ? 'bg-gradient-to-br from-indigo-600 to-purple-700'
                            : 'bg-gradient-to-br from-teal-600 to-cyan-700'
                        }`}
                      >
                        {ch.type === 'group' ? (
                          <Users className="w-4 h-4" />
                        ) : (
                          getChatInitials(peer?.full_name, peer?.email)
                        )}
                      </div>
                      {isPeerOnline && (
                        <span
                          title="En línea"
                          className="absolute bottom-0 right-0 w-3 h-3 rounded-full bg-emerald-500 ring-2 ring-white"
                        />
                      )}
                    </div>

                    <div className="flex-1 min-w-0">
                      <div className="flex items-center justify-between gap-2">
                        <p className="text-sm font-bold text-slate-800 truncate">{title}</p>
                        <span className="text-[10px] text-slate-400 shrink-0">
                          {formatSidebarTime(ch.last_message_at)}
                        </span>
                      </div>
                      <div className="flex items-center justify-between gap-2 mt-0.5">
                        <p className="text-xs text-slate-500 truncate">
                          {ch.last_message_preview ||
                            (ch.type === 'group'
                              ? `${ch.participants.length} integrantes`
                              : peer?.role_name || 'Conversación privada')}
                        </p>
                        {ch.unread_count > 0 && (
                          <span className="bg-rose-500 text-white text-[10px] font-bold min-w-[18px] h-[18px] px-1.5 rounded-full flex items-center justify-center shrink-0">
                            {ch.unread_count}
                          </span>
                        )}
                      </div>
                    </div>
                  </button>
                )
              })
            )}
          </div>

          {/* Privacy Footer */}
          <div className="px-4 py-2.5 border-t border-slate-100 bg-slate-50/80 flex items-center gap-2 text-[11px] text-slate-500">
            <ShieldCheck className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
            <span className="truncate">Solo los participantes ven cada chat (RLS)</span>
          </div>
        </aside>

        {/* ── RIGHT PANEL: Active Conversation ───────────────────────────── */}
        <section
          className={`${
            mobileShowChat ? 'flex' : 'hidden md:flex'
          } flex-1 flex-col min-w-0 bg-[#f3f6f9]`}
        >
          {!activeChannel ? (
            <div className="flex-1 flex flex-col items-center justify-center p-8 text-center space-y-4">
              <div className="w-16 h-16 rounded-2xl bg-gradient-to-br from-teal-600 to-indigo-700 text-white flex items-center justify-center shadow-lg">
                <MessageCircle className="w-8 h-8" />
              </div>
              <div className="max-w-md space-y-1.5">
                <h2 className="text-lg font-bold text-slate-800">
                  Comunicación interna privada y en tiempo real
                </h2>
                <p className="text-xs text-slate-500 leading-relaxed">
                  Coordina rápidamente entre <strong>Auditoría Médica/Legal</strong>, <strong>Gestión Documental</strong> y <strong>Administración</strong>. Puedes mencionar radicados (ej. <code className="bg-white px-1.5 py-0.5 rounded border text-teal-700 font-mono">ODI-26-0001</code> o <code className="bg-white px-1.5 py-0.5 rounded border text-teal-700 font-mono">TYF-26-0001</code>) para abrirlos con un clic.
                </p>
              </div>
              <div className="flex items-center gap-2.5 pt-1">
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => {
                    setModalError(null)
                    setShowNewDmModal(true)
                  }}
                  className="gap-1.5 bg-white border-teal-200 text-teal-800 hover:bg-teal-50"
                >
                  <UserPlus className="w-4 h-4" /> Iniciar Mensaje Privado
                </Button>
                <Button
                  type="button"
                  size="sm"
                  onClick={() => {
                    setModalError(null)
                    setShowNewGroupModal(true)
                  }}
                  className="gap-1.5 bg-indigo-600 hover:bg-indigo-700 text-white"
                >
                  <Users className="w-4 h-4" /> Crear Grupo
                </Button>
              </div>
            </div>
          ) : (
            <>
              {/* Active Channel Header */}
              <header className="px-4 md:px-6 py-3 bg-white border-b border-slate-200 flex items-center justify-between gap-3 shrink-0 shadow-2xs">
                <div className="flex items-center gap-3 min-w-0">
                  <button
                    type="button"
                    onClick={() => setMobileShowChat(false)}
                    className="md:hidden p-1.5 rounded-lg text-slate-500 hover:bg-slate-100"
                    title="Volver a conversaciones"
                  >
                    <ArrowLeft className="w-4 h-4" />
                  </button>

                  <div
                    className={`w-10 h-10 rounded-full flex items-center justify-center text-xs font-bold text-white shrink-0 ${
                      activeChannel.type === 'group'
                        ? 'bg-gradient-to-br from-indigo-600 to-purple-700'
                        : 'bg-gradient-to-br from-teal-600 to-cyan-700'
                    }`}
                  >
                    {activeChannel.type === 'group' ? (
                      <Users className="w-4 h-4" />
                    ) : (
                      getChatInitials(activePeerForDm?.full_name, activePeerForDm?.email)
                    )}
                  </div>

                  <div className="min-w-0">
                    <div className="flex items-center gap-2">
                      <h2 className="text-sm md:text-base font-bold text-slate-900 truncate">
                        {getChannelDisplayTitle(activeChannel, initialUser.id)}
                      </h2>
                      {activeChannel.type === 'direct' && activePeerForDm?.role_name && (
                        <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-teal-50 text-teal-700 border border-teal-200 shrink-0">
                          {activePeerForDm.role_name}
                        </span>
                      )}
                      {activeChannel.type === 'group' && (
                        <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-indigo-50 text-indigo-700 border border-indigo-200 shrink-0">
                          Grupo privado
                        </span>
                      )}
                    </div>
                    <p className="text-[11px] text-slate-500 truncate">
                      {activeChannel.type === 'group'
                        ? activeChannel.description ||
                          `${activeChannel.participants.length} integrantes · ${activeChannel.participants
                            .map(p => p.full_name?.split(' ')[0] || p.email.split('@')[0])
                            .slice(0, 4)
                            .join(', ')}`
                        : activePeerForDm && onlineUserIds.includes(activePeerForDm.id)
                        ? '🟢 En línea ahora'
                        : activePeerForDm?.email || 'Conversación privada 1 a 1'}
                    </p>
                  </div>
                </div>

                {activeChannel.type === 'group' && (
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={() => {
                      setModalError(null)
                      setAddMemberIds([])
                      setShowMembersModal(true)
                    }}
                    className="h-8 text-xs gap-1.5 border-slate-200 text-slate-700 shrink-0"
                  >
                    <Users className="w-3.5 h-3.5 text-indigo-600" />
                    Integrantes ({activeChannel.participants.length})
                  </Button>
                )}
              </header>

              {/* Messages Feed */}
              <div className="flex-1 overflow-y-auto px-4 md:px-6 py-4 space-y-3">
                {loadingMessages ? (
                  <div className="flex items-center justify-center py-12 text-slate-400 text-xs gap-2">
                    <Loader2 className="w-4 h-4 animate-spin text-teal-600" />
                    Cargando conversación...
                  </div>
                ) : messages.length === 0 ? (
                  <div className="text-center py-12 space-y-2">
                    <div className="w-12 h-12 rounded-2xl bg-white border border-slate-200 flex items-center justify-center mx-auto text-xl shadow-2xs">
                      👋
                    </div>
                    <p className="text-sm font-semibold text-slate-600">
                      Inicio de la conversación privada
                    </p>
                    <p className="text-xs text-slate-400 max-w-sm mx-auto">
                      Solo los integrantes de este chat pueden ver estos mensajes. Escribe el primer mensaje abajo.
                    </p>
                  </div>
                ) : (
                  messages.map((msg, idx) => {
                    const isMine = msg.sender_id === initialUser.id
                    const prevMsg = idx > 0 ? messages[idx - 1] : null
                    const dayLabel = formatDayLabel(msg.created_at)
                    const prevDayLabel = prevMsg ? formatDayLabel(prevMsg.created_at) : null
                    const showDayDivider = dayLabel !== prevDayLabel
                    const isDeleted = Boolean(msg.deleted_at)
                    const reactionEntries = Object.entries(msg.reactions_json || {}).filter(
                      ([, users]) => Array.isArray(users) && users.length > 0
                    )

                    return (
                      <div key={msg.id} className="space-y-2">
                        {showDayDivider && (
                          <div className="flex items-center justify-center my-3">
                            <span className="text-[10px] font-bold uppercase tracking-wider text-slate-500 bg-white/90 border border-slate-200 px-3 py-0.5 rounded-full shadow-2xs">
                              {dayLabel}
                            </span>
                          </div>
                        )}

                        <div className={`flex ${isMine ? 'justify-end' : 'justify-start'} group`}>
                          <div className={`max-w-[85%] md:max-w-[70%] space-y-1 ${isMine ? 'items-end' : 'items-start'} flex flex-col`}>
                            {/* Sender name in groups for other participants */}
                            {!isMine && activeChannel.type === 'group' && (
                              <div className="flex items-center gap-1.5 px-1">
                                <span className="text-[11px] font-bold text-slate-700">{msg.sender_name}</span>
                                {msg.sender_role && (
                                  <span className="text-[10px] text-slate-400">· {msg.sender_role}</span>
                                )}
                              </div>
                            )}

                            <div className="relative flex items-end gap-1.5">
                              {/* Hover action bar (left of my bubble) */}
                              {isMine && !isDeleted && (
                                <div className="opacity-0 group-hover:opacity-100 transition-opacity flex items-center gap-0.5 bg-white border border-slate-200 rounded-full px-1.5 py-0.5 shadow-sm mb-1">
                                  {QUICK_REACTION_EMOJIS.slice(0, 4).map(em => (
                                    <button
                                      key={em}
                                      type="button"
                                      onClick={() => handleToggleReaction(msg.id, em)}
                                      className="text-xs hover:scale-125 transition-transform px-0.5"
                                      title={`Reaccionar ${em}`}
                                    >
                                      {em}
                                    </button>
                                  ))}
                                  <button
                                    type="button"
                                    onClick={() => setReplyTarget(msg)}
                                    className="p-1 text-slate-400 hover:text-teal-600"
                                    title="Responder"
                                  >
                                    <Reply className="w-3 h-3" />
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => handleDeleteMessage(msg.id)}
                                    className="p-1 text-slate-400 hover:text-rose-600"
                                    title="Eliminar mensaje"
                                  >
                                    <Trash2 className="w-3 h-3" />
                                  </button>
                                </div>
                              )}

                              {/* Message Bubble */}
                              <div
                                className={`rounded-2xl px-3.5 py-2.5 shadow-2xs text-sm leading-relaxed break-words ${
                                  isDeleted
                                    ? 'bg-slate-100 border border-slate-200 text-slate-400 italic text-xs'
                                    : isMine
                                    ? 'bg-gradient-to-br from-teal-700 to-teal-800 text-white rounded-br-md'
                                    : 'bg-white border border-slate-200/90 text-slate-800 rounded-bl-md'
                                }`}
                              >
                                {/* Quoted Reply Preview */}
                                {!isDeleted && msg.reply_preview && (
                                  <div
                                    className={`mb-2 rounded-lg px-2.5 py-1.5 border-l-2 text-xs ${
                                      isMine
                                        ? 'bg-white/15 border-teal-200 text-teal-50'
                                        : 'bg-slate-50 border-teal-500 text-slate-600'
                                    }`}
                                  >
                                    <p className="font-bold text-[10px] opacity-90">{msg.reply_preview.sender_name}</p>
                                    <p className="truncate opacity-85">{msg.reply_preview.content}</p>
                                  </div>
                                )}

                                {isDeleted ? (
                                  <span>🚫 Mensaje eliminado</span>
                                ) : (
                                  <div className="whitespace-pre-wrap">
                                    {splitMessageRadicadoTokens(msg.content).map((token, tIdx) =>
                                      token.type === 'radicado' ? (
                                        <Link
                                          key={tIdx}
                                          href={`/admin/requests?status=all`}
                                          title={`Ir a Solicitudes para consultar ${token.value}`}
                                          className={`inline-flex items-center gap-0.5 font-mono font-bold text-xs px-1.5 py-0.5 rounded mx-0.5 underline ${
                                            isMine
                                              ? 'bg-white/20 text-white hover:bg-white/30'
                                              : 'bg-teal-50 text-teal-700 border border-teal-200 hover:bg-teal-100'
                                          }`}
                                        >
                                          <Hash className="w-2.5 h-2.5" />
                                          {token.value}
                                        </Link>
                                      ) : (
                                        <span key={tIdx}>{token.value}</span>
                                      )
                                    )}
                                  </div>
                                )}

                                <div
                                  className={`text-[10px] mt-1 flex items-center justify-end gap-1 ${
                                    isDeleted
                                      ? 'text-slate-400'
                                      : isMine
                                      ? 'text-teal-200/90'
                                      : 'text-slate-400'
                                  }`}
                                >
                                  <span>{formatMessageTime(msg.created_at)}</span>
                                </div>
                              </div>

                              {/* Hover action bar (right of other's bubble) */}
                              {!isMine && !isDeleted && (
                                <div className="opacity-0 group-hover:opacity-100 transition-opacity flex items-center gap-0.5 bg-white border border-slate-200 rounded-full px-1.5 py-0.5 shadow-sm mb-1">
                                  {QUICK_REACTION_EMOJIS.slice(0, 5).map(em => (
                                    <button
                                      key={em}
                                      type="button"
                                      onClick={() => handleToggleReaction(msg.id, em)}
                                      className="text-xs hover:scale-125 transition-transform px-0.5"
                                      title={`Reaccionar ${em}`}
                                    >
                                      {em}
                                    </button>
                                  ))}
                                  <button
                                    type="button"
                                    onClick={() => setReplyTarget(msg)}
                                    className="p-1 text-slate-400 hover:text-teal-600"
                                    title="Responder"
                                  >
                                    <Reply className="w-3 h-3" />
                                  </button>
                                </div>
                              )}
                            </div>

                            {/* Reaction Pills */}
                            {reactionEntries.length > 0 && (
                              <div className="flex flex-wrap gap-1 px-1">
                                {reactionEntries.map(([emoji, userIds]) => {
                                  const reactedByMe = userIds.includes(initialUser.id)
                                  const namesTooltip = userIds
                                    .map(uid => userDirectoryMap.get(uid)?.full_name || userDirectoryMap.get(uid)?.email || 'Usuario')
                                    .join(', ')
                                  return (
                                    <button
                                      key={emoji}
                                      type="button"
                                      title={namesTooltip}
                                      onClick={() => handleToggleReaction(msg.id, emoji)}
                                      className={`inline-flex items-center gap-1 text-[11px] px-2 py-0.5 rounded-full border transition-colors ${
                                        reactedByMe
                                          ? 'bg-teal-50 border-teal-300 text-teal-800 font-bold'
                                          : 'bg-white border-slate-200 text-slate-600 hover:bg-slate-50'
                                      }`}
                                    >
                                      <span>{emoji}</span>
                                      <span className="text-[10px]">{userIds.length}</span>
                                    </button>
                                  )
                                })}
                              </div>
                            )}
                          </div>
                        </div>
                      </div>
                    )
                  })
                )}

                {typingList.length > 0 && (
                  <div className="flex items-center gap-2 text-xs text-slate-500 px-2 py-1 animate-pulse">
                    <span>✍️ {typingList.join(', ')} {typingList.length === 1 ? 'está escribiendo...' : 'están escribiendo...'}</span>
                  </div>
                )}

                <div ref={messagesEndRef} />
              </div>

              {/* Error Banner */}
              {chatError && (
                <div className="mx-4 md:mx-6 mb-2 rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-800 flex items-center justify-between gap-2">
                  <span>{chatError}</span>
                  <button type="button" onClick={() => setChatError(null)} className="text-rose-500 hover:text-rose-700">
                    <X className="w-3.5 h-3.5" />
                  </button>
                </div>
              )}

              {/* Message Composer */}
              <div className="p-3 md:p-4 bg-white border-t border-slate-200 shrink-0 relative">
                {/* Emoji Picker Popover */}
                {showEmojiPicker && (
                  <div className="absolute bottom-full left-3 md:left-4 mb-2 w-80 bg-white rounded-2xl border border-slate-200 shadow-xl p-3 z-30 space-y-2.5 animate-in fade-in slide-in-from-bottom-2">
                    <div className="flex items-center justify-between gap-1 border-b border-slate-100 pb-2">
                      <div className="flex items-center gap-1 flex-wrap">
                        {CHAT_EMOJI_CATEGORIES.map((cat, i) => (
                          <button
                            key={cat.label}
                            type="button"
                            onClick={() => setEmojiCategoryIdx(i)}
                            className={`text-[10px] font-bold px-2 py-1 rounded-lg transition-colors ${
                              emojiCategoryIdx === i
                                ? 'bg-teal-600 text-white'
                                : 'text-slate-500 hover:bg-slate-100'
                            }`}
                          >
                            {cat.label}
                          </button>
                        ))}
                      </div>
                      <button
                        type="button"
                        onClick={() => setShowEmojiPicker(false)}
                        className="text-slate-400 hover:text-slate-600 p-0.5"
                      >
                        <X className="w-3.5 h-3.5" />
                      </button>
                    </div>
                    <div className="grid grid-cols-8 gap-1">
                      {CHAT_EMOJI_CATEGORIES[emojiCategoryIdx].emojis.map(em => (
                        <button
                          key={em}
                          type="button"
                          onClick={() => handleInsertEmoji(em)}
                          className="h-8 w-8 rounded-lg hover:bg-teal-50 text-lg flex items-center justify-center transition-transform hover:scale-110"
                        >
                          {em}
                        </button>
                      ))}
                    </div>
                  </div>
                )}

                {/* Replying-to bar */}
                {replyTarget && (
                  <div className="mb-2 rounded-xl bg-teal-50 border border-teal-200 px-3 py-2 flex items-center justify-between gap-2 text-xs">
                    <div className="min-w-0">
                      <p className="font-bold text-teal-800 text-[11px]">
                        Respondiendo a {replyTarget.sender_name}
                      </p>
                      <p className="text-teal-700 truncate">{buildMessagePreview(replyTarget.content, 90)}</p>
                    </div>
                    <button
                      type="button"
                      onClick={() => setReplyTarget(null)}
                      className="text-teal-600 hover:text-teal-900 shrink-0"
                    >
                      <X className="w-4 h-4" />
                    </button>
                  </div>
                )}

                <div className="flex items-end gap-2">
                  <Button
                    type="button"
                    variant="outline"
                    size="icon"
                    onClick={() => setShowEmojiPicker(prev => !prev)}
                    title="Insertar emoji"
                    className={`h-10 w-10 rounded-xl shrink-0 border-slate-200 ${
                      showEmojiPicker ? 'bg-teal-50 border-teal-300 text-teal-700' : 'text-slate-500 hover:text-teal-700'
                    }`}
                  >
                    <Smile className="w-5 h-5" />
                  </Button>

                  <textarea
                    ref={textareaRef}
                    rows={1}
                    value={draft}
                    onChange={e => {
                      setDraft(e.target.value)
                      emitTyping()
                    }}
                    onKeyDown={e => {
                      if (e.key === 'Enter' && !e.shiftKey) {
                        e.preventDefault()
                        handleSend()
                      }
                    }}
                    placeholder="Escribe un mensaje privado... (Enter para enviar, Shift+Enter salto de línea)"
                    className="flex-1 min-h-[40px] max-h-32 rounded-xl border border-slate-200 bg-slate-50 focus:bg-white px-3.5 py-2.5 text-sm text-slate-800 resize-none focus:outline-none focus:ring-2 focus:ring-teal-600"
                  />

                  <Button
                    type="button"
                    onClick={handleSend}
                    disabled={sending || !draft.trim()}
                    className="h-10 px-4 rounded-xl bg-teal-700 hover:bg-teal-800 text-white font-semibold gap-1.5 shrink-0"
                  >
                    {sending ? <Loader2 className="w-4 h-4 animate-spin" /> : <Send className="w-4 h-4" />}
                    <span className="hidden sm:inline">Enviar</span>
                  </Button>
                </div>
              </div>
            </>
          )}
        </section>
      </div>

      {/* ── MODAL 1: Nuevo Mensaje Privado (DM) ─────────────────────────── */}
      {showNewDmModal && (
        <div
          className="fixed inset-0 z-50 bg-slate-900/55 backdrop-blur-xs flex items-center justify-center p-4"
          onClick={() => !modalLoading && setShowNewDmModal(false)}
        >
          <div
            className="bg-white rounded-2xl border border-slate-200 shadow-2xl w-full max-w-md overflow-hidden"
            onClick={e => e.stopPropagation()}
          >
            <div className="px-5 py-4 border-b border-slate-100 flex items-center justify-between">
              <div className="flex items-center gap-2">
                <UserPlus className="w-5 h-5 text-teal-600" />
                <h3 className="text-sm font-bold text-slate-800">Nuevo Mensaje Privado (1 a 1)</h3>
              </div>
              <button type="button" onClick={() => setShowNewDmModal(false)} className="text-slate-400 hover:text-slate-700">
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="p-4 space-y-3">
              {modalError && (
                <div className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-700">
                  {modalError}
                </div>
              )}
              <div className="relative">
                <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                <Input
                  value={dmSearch}
                  onChange={e => setDmSearch(e.target.value)}
                  placeholder="Buscar por nombre, correo o rol..."
                  className="pl-8 h-9 text-xs"
                />
              </div>
              <div className="max-h-72 overflow-y-auto divide-y divide-slate-100 border border-slate-200 rounded-xl">
                {filteredDmPeers.length === 0 ? (
                  <p className="p-6 text-center text-xs text-slate-400">
                    No hay otros usuarios activos disponibles en esta institución.
                  </p>
                ) : (
                  filteredDmPeers.map(u => {
                    const isOnline = onlineUserIds.includes(u.id)
                    return (
                      <button
                        key={u.id}
                        type="button"
                        disabled={modalLoading}
                        onClick={() => handleStartDm(u.id)}
                        className="w-full px-3.5 py-2.5 flex items-center justify-between gap-2 hover:bg-teal-50/70 transition-colors text-left"
                      >
                        <div className="flex items-center gap-2.5 min-w-0">
                          <div className="relative shrink-0">
                            <div className="w-8 h-8 rounded-full bg-teal-600 text-white text-xs font-bold flex items-center justify-center">
                              {getChatInitials(u.full_name, u.email)}
                            </div>
                            {isOnline && (
                              <span className="absolute bottom-0 right-0 w-2.5 h-2.5 rounded-full bg-emerald-500 ring-2 ring-white" />
                            )}
                          </div>
                          <div className="min-w-0">
                            <p className="text-xs font-bold text-slate-800 truncate">{u.full_name || u.email}</p>
                            <p className="text-[11px] text-slate-500 truncate">{u.email}</p>
                          </div>
                        </div>
                        <span className="text-[10px] font-semibold px-2 py-0.5 rounded-full bg-slate-100 text-slate-600 shrink-0">
                          {u.role_name}
                        </span>
                      </button>
                    )
                  })
                )}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* ── MODAL 2: Crear Grupo Interno ────────────────────────────────── */}
      {showNewGroupModal && (
        <div
          className="fixed inset-0 z-50 bg-slate-900/55 backdrop-blur-xs flex items-center justify-center p-4"
          onClick={() => !modalLoading && setShowNewGroupModal(false)}
        >
          <div
            className="bg-white rounded-2xl border border-slate-200 shadow-2xl w-full max-w-md overflow-hidden"
            onClick={e => e.stopPropagation()}
          >
            <div className="px-5 py-4 border-b border-slate-100 flex items-center justify-between">
              <div className="flex items-center gap-2">
                <Users className="w-5 h-5 text-indigo-600" />
                <h3 className="text-sm font-bold text-slate-800">Crear Grupo Interno Privado</h3>
              </div>
              <button type="button" onClick={() => setShowNewGroupModal(false)} className="text-slate-400 hover:text-slate-700">
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="p-4 space-y-3.5">
              {modalError && (
                <div className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-700">
                  {modalError}
                </div>
              )}
              <div className="space-y-1">
                <Label className="text-xs font-bold text-slate-700">Nombre del grupo *</Label>
                <Input
                  value={groupName}
                  onChange={e => setGroupName(e.target.value)}
                  placeholder="Ej: Auditoría HC + Gestión Documental"
                  className="h-9 text-sm"
                />
              </div>
              <div className="space-y-1">
                <Label className="text-xs font-semibold text-slate-600">Descripción (opcional)</Label>
                <Input
                  value={groupDesc}
                  onChange={e => setGroupDesc(e.target.value)}
                  placeholder="Ej: Coordinación de entregas parciales y devoluciones"
                  className="h-9 text-xs"
                />
              </div>
              <div className="space-y-1.5">
                <Label className="text-xs font-bold text-slate-700">
                  Seleccionar integrantes ({groupMemberIds.length} seleccionados) *
                </Label>
                <div className="max-h-52 overflow-y-auto divide-y divide-slate-100 border border-slate-200 rounded-xl">
                  {peers.length === 0 ? (
                    <p className="p-4 text-center text-xs text-slate-400">No hay usuarios disponibles.</p>
                  ) : (
                    peers.map(u => {
                      const checked = groupMemberIds.includes(u.id)
                      return (
                        <button
                          key={u.id}
                          type="button"
                          onClick={() =>
                            setGroupMemberIds(prev =>
                              prev.includes(u.id) ? prev.filter(id => id !== u.id) : [...prev, u.id]
                            )
                          }
                          className={`w-full px-3 py-2 flex items-center justify-between gap-2 text-left transition-colors ${
                            checked ? 'bg-indigo-50/70' : 'hover:bg-slate-50'
                          }`}
                        >
                          <div className="flex items-center gap-2.5 min-w-0">
                            <span
                              className={`w-4 h-4 rounded border flex items-center justify-center shrink-0 ${
                                checked ? 'bg-indigo-600 border-indigo-600 text-white' : 'border-slate-300 bg-white'
                              }`}
                            >
                              {checked && <Check className="w-3 h-3" />}
                            </span>
                            <div className="min-w-0">
                              <p className="text-xs font-semibold text-slate-800 truncate">{u.full_name || u.email}</p>
                              <p className="text-[10px] text-slate-500 truncate">{u.email}</p>
                            </div>
                          </div>
                          <span className="text-[10px] font-medium px-2 py-0.5 rounded-full bg-slate-100 text-slate-600 shrink-0">
                            {u.role_name}
                          </span>
                        </button>
                      )
                    })
                  )}
                </div>
              </div>
              <div className="flex justify-end gap-2 pt-1">
                <Button type="button" variant="ghost" size="sm" onClick={() => setShowNewGroupModal(false)}>
                  Cancelar
                </Button>
                <Button
                  type="button"
                  size="sm"
                  disabled={modalLoading || groupName.trim().length < 2 || groupMemberIds.length === 0}
                  onClick={handleCreateGroup}
                  className="bg-indigo-600 hover:bg-indigo-700 text-white gap-1.5"
                >
                  {modalLoading && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                  Crear Grupo
                </Button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* ── MODAL 3: Integrantes del Grupo ──────────────────────────────── */}
      {showMembersModal && activeChannel && activeChannel.type === 'group' && (
        <div
          className="fixed inset-0 z-50 bg-slate-900/55 backdrop-blur-xs flex items-center justify-center p-4"
          onClick={() => !modalLoading && setShowMembersModal(false)}
        >
          <div
            className="bg-white rounded-2xl border border-slate-200 shadow-2xl w-full max-w-md overflow-hidden"
            onClick={e => e.stopPropagation()}
          >
            <div className="px-5 py-4 border-b border-slate-100 flex items-center justify-between">
              <div>
                <h3 className="text-sm font-bold text-slate-800">{activeChannel.name}</h3>
                <p className="text-[11px] text-slate-500">{activeChannel.participants.length} integrantes en este grupo privado</p>
              </div>
              <button type="button" onClick={() => setShowMembersModal(false)} className="text-slate-400 hover:text-slate-700">
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="p-4 space-y-4">
              {modalError && (
                <div className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-700">
                  {modalError}
                </div>
              )}
              <div className="max-h-52 overflow-y-auto divide-y divide-slate-100 border border-slate-200 rounded-xl">
                {activeChannel.participants.map(p => (
                  <div key={p.id} className="px-3.5 py-2.5 flex items-center justify-between gap-2">
                    <div className="min-w-0">
                      <p className="text-xs font-bold text-slate-800 truncate">
                        {p.full_name || p.email} {p.id === initialUser.id ? '(Tú)' : ''}
                      </p>
                      <p className="text-[10px] text-slate-500 truncate">{p.email}</p>
                    </div>
                    <div className="flex items-center gap-1.5 shrink-0">
                      <span className="text-[10px] font-semibold px-2 py-0.5 rounded-full bg-slate-100 text-slate-600">
                        {p.role_name}
                      </span>
                      {p.chat_role === 'owner' && (
                        <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-indigo-100 text-indigo-700">
                          Creador
                        </span>
                      )}
                    </div>
                  </div>
                ))}
              </div>

              {canManageGroupMembers(activeChannel.my_role) && availablePeersToAdd.length > 0 && (
                <div className="space-y-2 pt-1 border-t border-slate-100">
                  <Label className="text-xs font-bold text-slate-700">Agregar nuevos integrantes</Label>
                  <div className="max-h-36 overflow-y-auto divide-y divide-slate-100 border border-slate-200 rounded-xl">
                    {availablePeersToAdd.map(u => {
                      const checked = addMemberIds.includes(u.id)
                      return (
                        <button
                          key={u.id}
                          type="button"
                          onClick={() =>
                            setAddMemberIds(prev =>
                              prev.includes(u.id) ? prev.filter(id => id !== u.id) : [...prev, u.id]
                            )
                          }
                          className={`w-full px-3 py-2 flex items-center justify-between gap-2 text-left ${
                            checked ? 'bg-teal-50/70' : 'hover:bg-slate-50'
                          }`}
                        >
                          <div className="flex items-center gap-2 min-w-0">
                            <span
                              className={`w-4 h-4 rounded border flex items-center justify-center shrink-0 ${
                                checked ? 'bg-teal-600 border-teal-600 text-white' : 'border-slate-300 bg-white'
                              }`}
                            >
                              {checked && <Check className="w-3 h-3" />}
                            </span>
                            <span className="text-xs font-medium text-slate-800 truncate">{u.full_name || u.email}</span>
                          </div>
                          <span className="text-[10px] text-slate-500">{u.role_name}</span>
                        </button>
                      )
                    })}
                  </div>
                  <Button
                    type="button"
                    size="sm"
                    disabled={modalLoading || addMemberIds.length === 0}
                    onClick={handleAddGroupMembers}
                    className="w-full h-8 text-xs bg-teal-700 hover:bg-teal-800 text-white gap-1.5"
                  >
                    <Plus className="w-3.5 h-3.5" /> Agregar seleccionados ({addMemberIds.length})
                  </Button>
                </div>
              )}

              <div className="pt-2 border-t border-slate-100 flex justify-between items-center">
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  disabled={modalLoading}
                  onClick={handleLeaveGroup}
                  className="text-xs text-rose-600 hover:text-rose-700 hover:bg-rose-50 gap-1.5"
                >
                  <LogOut className="w-3.5 h-3.5" /> Salir del grupo
                </Button>
                <Button type="button" variant="outline" size="sm" onClick={() => setShowMembersModal(false)}>
                  Cerrar
                </Button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}
