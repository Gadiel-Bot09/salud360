import { describe, it, expect } from 'vitest'
import {
  buildDirectChannelKey,
  buildMessagePreview,
  canManageGroupMembers,
  getChannelDisplayTitle,
  getChatInitials,
  splitMessageRadicadoTokens,
  toggleReactionMap,
} from '../internal-chat'

describe('Internal Real-Time Private Chat Domain (src/lib/internal-chat.ts)', () => {
  it('genera direct_key determinística e idéntica sin importar el orden de los dos usuarios', () => {
    const k1 = buildDirectChannelKey('inst-1', 'user-b', 'user-a')
    const k2 = buildDirectChannelKey('inst-1', 'user-a', 'user-b')
    expect(k1).toBe('dm:inst-1:user-a:user-b')
    expect(k1).toBe(k2)
    // Instituciones distintas generan claves aisladas
    expect(buildDirectChannelKey('inst-2', 'user-a', 'user-b')).not.toBe(k1)
  })

  it('alterna reacciones emoji de forma inmutable y limpia claves vacías', () => {
    const step1 = toggleReactionMap({}, '👍', 'u1')
    expect(step1).toEqual({ '👍': ['u1'] })

    const step2 = toggleReactionMap(step1, '👍', 'u2')
    expect(step2).toEqual({ '👍': ['u1', 'u2'] })

    const step3 = toggleReactionMap(step2, '✅', 'u1')
    expect(step3).toEqual({ '👍': ['u1', 'u2'], '✅': ['u1'] })

    const step4 = toggleReactionMap(step3, '👍', 'u1')
    expect(step4).toEqual({ '👍': ['u2'], '✅': ['u1'] })

    const step5 = toggleReactionMap(step4, '👍', 'u2')
    expect(step5).toEqual({ '✅': ['u1'] })
  })

  it('detecta radicados cortos institucionales (ODI-26-0001, TYF-27-0042) e históricos (RAD-...) en mensajes', () => {
    const tokens = splitMessageRadicadoTokens('Revisa ODI-26-0001, tyf-27-0042 y el antiguo RAD-2026-SYS-AB12CD gracias')
    expect(tokens).toEqual([
      { type: 'text', value: 'Revisa ' },
      { type: 'radicado', value: 'ODI-26-0001' },
      { type: 'text', value: ', ' },
      { type: 'radicado', value: 'TYF-27-0042' },
      { type: 'text', value: ' y el antiguo ' },
      { type: 'radicado', value: 'RAD-2026-SYS-AB12CD' },
      { type: 'text', value: ' gracias' },
    ])
  })

  it('resuelve títulos de conversaciones, iniciales, previews y permisos de gestión de grupos', () => {
    expect(
      getChannelDisplayTitle(
        {
          type: 'direct',
          name: null,
          participants: [
            { id: 'me', full_name: 'Yo', email: 'yo@clinica.com', role_name: 'Auditor', institution_id: 'i1', chat_role: 'member', last_read_at: '' },
            { id: 'other', full_name: 'Ana Gestión', email: 'ana@clinica.com', role_name: 'Gestión Documental', institution_id: 'i1', chat_role: 'member', last_read_at: '' },
          ],
        },
        'me'
      )
    ).toBe('Ana Gestión')

    expect(
      getChannelDisplayTitle({ type: 'group', name: 'Comité HC', participants: [] }, 'me')
    ).toBe('Comité HC')

    expect(getChatInitials('Dra. María Gómez', 'm@c.com')).toBe('DM')
    expect(getChatInitials(null, 'auditor@clinica.com')).toBe('AU')
    expect(buildMessagePreview('Hola   equipo\n\nrevisemos   esto', 20)).toBe('Hola equipo revisem…')
    expect(canManageGroupMembers('owner')).toBe(true)
    expect(canManageGroupMembers('admin')).toBe(true)
    expect(canManageGroupMembers('member')).toBe(false)
  })
})
