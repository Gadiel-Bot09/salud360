'use client'

import { useState, useEffect, useRef, useCallback, Suspense } from 'react'
import Link from 'next/link'
import { usePathname, useSearchParams } from 'next/navigation'
import {
  WifiOff,
  Smartphone,
  RefreshCw,
  ArrowRight,
  X,
  CheckCircle2,
  AlertTriangle,
} from 'lucide-react'
import { useToast } from '@/hooks/use-toast'

interface WhatsAppConnectionGuardProps {
  institutionId: string | null
  institutionName?: string | null
  instanceName: string | null
  initialConnected: boolean
  canManageWhatsApp: boolean
  canManageSettings: boolean
}

const POLL_INTERVAL_MS    = 2 * 60 * 1000   // Verificar estado real cada 2 minutos
const REMINDER_TOAST_MS   = 10 * 60 * 1000  // Recordatorio informativo cada 10 minutos
const SNOOZE_BANNER_MS    = 10 * 60 * 1000  // Si cierra el banner, reaparece a los 10 minutos

function WhatsAppGuardContent({
  institutionId,
  institutionName,
  instanceName,
  initialConnected,
  canManageWhatsApp,
  canManageSettings,
}: WhatsAppConnectionGuardProps) {
  const pathname     = usePathname()
  const searchParams = useSearchParams()
  const { toast }    = useToast()

  // Si no hay institución (ej. Super Admin global), no aplica alerta de línea
  const hasInstance = Boolean(instanceName)

  const [isConnected, setIsConnected] = useState<boolean>(hasInstance ? initialConnected : false)
  const [isChecking, setIsChecking]   = useState<boolean>(false)
  const [snoozedUntil, setSnoozedUntil] = useState<number>(0)
  const [nowTick, setNowTick]         = useState<number>(() => Date.now())

  const prevConnectedRef     = useRef<boolean | null>(hasInstance ? initialConnected : false)
  const lastToastAtRef       = useRef<number>(0)
  const loginAlertShownRef   = useRef<boolean>(false)

  const connectHref = canManageWhatsApp
    ? '/admin/whatsapp-manager'
    : canManageSettings
    ? '/admin/settings?tab=channels'
    : null

  const fireDisconnectedToast = useCallback(
    (reason: 'login' | 'dropped' | 'reminder') => {
      const now = Date.now()
      // Evitar toasts duplicados en menos de 60 segundos
      if (reason === 'reminder' && now - lastToastAtRef.current < REMINDER_TOAST_MS - 5000) {
        return
      }
      lastToastAtRef.current = now

      const isDropped = reason === 'dropped'
      const titleText = isDropped
        ? '¡Se perdió la conexión de WhatsApp!'
        : !hasInstance
        ? 'Sin línea de WhatsApp conectada'
        : 'WhatsApp desconectado'

      const bodyText = isDropped
        ? 'La sesión de WhatsApp se desconectó. Vuelve a escanear el código QR para continuar enviando notificaciones y recordatorios.'
        : !hasInstance
        ? 'Actualmente no hay una línea de WhatsApp vinculada para enviar notificaciones automáticas a tus pacientes.'
        : 'La línea de WhatsApp institucional no está conectada. Reconéctala para seguir enviando notificaciones por este medio.'

      toast({
        title: (
          <div className="flex items-center gap-2 text-rose-800 font-bold text-sm">
            <AlertTriangle className="w-4 h-4 text-rose-600 shrink-0" />
            <span>{titleText}</span>
          </div>
        ) as any,
        description: (
          <div className="space-y-2 mt-1 text-slate-600 text-xs leading-relaxed">
            <p>{bodyText}</p>
            {connectHref ? (
              <Link
                href={connectHref}
                className="inline-flex items-center gap-1 font-bold text-rose-700 hover:text-rose-900 underline pt-0.5"
              >
                <Smartphone className="w-3.5 h-3.5" />
                Ir a conectar WhatsApp ahora →
              </Link>
            ) : (
              <p className="text-[11px] font-medium text-amber-700">
                Solicita al administrador de tu institución reconectar la línea.
              </p>
            )}
          </div>
        ) as any,
        className: 'bg-white border-l-4 border-l-rose-500 border-rose-200 shadow-xl',
      })
    },
    [hasInstance, connectHref, toast]
  )

  const verifyConnection = useCallback(
    async (manual = false) => {
      if (!institutionId) return
      if (!instanceName) {
        setIsConnected(false)
        prevConnectedRef.current = false
        return
      }

      if (manual) setIsChecking(true)
      try {
        const res = await fetch('/api/evolution/status', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ institutionId, instanceName }),
        })
        if (!res.ok) return
        const data = await res.json()
        const connectedNow = Boolean(data?.connected)

        const wasConnected = prevConnectedRef.current
        prevConnectedRef.current = connectedNow
        setIsConnected(connectedNow)

        // Transición EN VIVO: Estaba conectado y se acaba de caer
        if (wasConnected === true && !connectedNow) {
          setSnoozedUntil(0) // Despertar el banner inmediatamente
          fireDisconnectedToast('dropped')
        }

        // Transición EN VIVO: Estaba caído y se acaba de reconectar
        if (wasConnected === false && connectedNow) {
          toast({
            title: (
              <div className="flex items-center gap-2 text-emerald-800 font-bold text-sm">
                <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
                <span>¡WhatsApp conectado nuevamente!</span>
              </div>
            ) as any,
            description: (
              <p className="text-xs text-slate-600 mt-0.5">
                La línea institucional está activa y enviando notificaciones automáticamente.
              </p>
            ) as any,
            className: 'bg-white border-l-4 border-l-emerald-500 border-emerald-200 shadow-lg',
          })
        } else if (manual && connectedNow) {
          toast({
            title: '✅ WhatsApp en línea',
            description: 'La conexión de WhatsApp está activa y funcionando correctamente.',
          })
        }
      } catch {
        // Silent network failure — wait for next poll
      } finally {
        if (manual) setIsChecking(false)
      }
    },
    [institutionId, instanceName, fireDisconnectedToast, toast]
  )

  // 1. Verificación inicial + alerta al iniciar sesión
  useEffect(() => {
    if (!institutionId) return

    let cancelled = false
    const isFreshLogin = searchParams.get('welcome') === '1' || searchParams.get('welcome') === 'true'
    const sessionKey = `salud360_wa_login_alert_${institutionId}`

    const runInitialCheck = async () => {
      let connectedResult = false

      if (instanceName) {
        try {
          const res = await fetch('/api/evolution/status', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ institutionId, instanceName }),
          })
          if (res.ok) {
            const data = await res.json()
            connectedResult = Boolean(data?.connected)
          } else {
            connectedResult = initialConnected
          }
        } catch {
          connectedResult = initialConnected
        }
      }

      if (cancelled) return
      prevConnectedRef.current = connectedResult
      setIsConnected(connectedResult)

      // Mostrar notificación informativa al iniciar sesión si no hay línea conectada
      if (!connectedResult && !loginAlertShownRef.current) {
        const alreadyShownInSession =
          typeof window !== 'undefined' && window.sessionStorage.getItem(sessionKey) === '1'

        if (isFreshLogin || !alreadyShownInSession) {
          loginAlertShownRef.current = true
          if (typeof window !== 'undefined') {
            window.sessionStorage.setItem(sessionKey, '1')
          }
          // Pequeño retardo de 2.2s en login para no tapar el saludo de bienvenida
          setTimeout(() => {
            if (!cancelled && prevConnectedRef.current === false) {
              fireDisconnectedToast('login')
            }
          }, isFreshLogin ? 2200 : 800)
        }
      }
    }

    runInitialCheck()
    return () => { cancelled = true }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [institutionId, instanceName])

  // 2. Polling periódico cada 2 min + revalidación al volver a la pestaña
  useEffect(() => {
    if (!institutionId || !instanceName) return

    const pollInterval = setInterval(() => {
      if (document.visibilityState === 'visible') {
        verifyConnection(false)
      }
    }, POLL_INTERVAL_MS)

    const onVisibility = () => {
      if (document.visibilityState === 'visible') {
        verifyConnection(false)
      }
    }
    document.addEventListener('visibilitychange', onVisibility)

    return () => {
      clearInterval(pollInterval)
      document.removeEventListener('visibilitychange', onVisibility)
    }
  }, [institutionId, instanceName, verifyConnection])

  // 3. Recordatorio informativo periódico cada 10 min mientras siga desconectado
  useEffect(() => {
    if (!institutionId || isConnected) return

    const reminderInterval = setInterval(() => {
      setNowTick(Date.now())
      if (document.visibilityState === 'visible' && !isConnected) {
        fireDisconnectedToast('reminder')
      }
    }, REMINDER_TOAST_MS)

    // También revisar cada 30s si expiró el snooze del banner
    const snoozeTicker = setInterval(() => {
      setNowTick(Date.now())
    }, 30000)

    return () => {
      clearInterval(reminderInterval)
      clearInterval(snoozeTicker)
    }
  }, [institutionId, isConnected, fireDisconnectedToast])

  // No renderizar banner si no pertenece a una institución, si ya está conectado,
  // si está pospuesto temporalmente o si ya está en la pantalla de conectar WhatsApp
  if (!institutionId || isConnected) return null
  if (pathname === '/admin/whatsapp-manager') return null
  if (snoozedUntil > nowTick) return null

  return (
    <div className="sticky top-0 z-30 w-full bg-gradient-to-r from-rose-50 via-amber-50/95 to-rose-50 border-b border-rose-200/90 shadow-sm backdrop-blur-sm">
      <div className="max-w-[1600px] mx-auto px-4 md:px-6 py-2.5 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
        {/* Mensaje principal */}
        <div className="flex items-start sm:items-center gap-3 min-w-0">
          <div className="relative flex items-center justify-center w-8 h-8 rounded-xl bg-rose-100 border border-rose-200 text-rose-600 shrink-0 mt-0.5 sm:mt-0">
            <WifiOff className="w-4 h-4" />
            <span className="absolute -top-1 -right-1 flex h-2.5 w-2.5">
              <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-rose-400 opacity-75" />
              <span className="relative inline-flex rounded-full h-2.5 w-2.5 bg-rose-600" />
            </span>
          </div>

          <div className="min-w-0">
            <p className="text-xs md:text-sm font-bold text-rose-950 leading-snug">
              {hasInstance
                ? 'Conexión de WhatsApp desconectada'
                : 'No hay una línea de WhatsApp conectada'}
              {institutionName ? <span className="font-medium text-rose-700"> · {institutionName}</span> : null}
            </p>
            <p className="text-[11px] md:text-xs text-rose-800/90 leading-snug mt-0.5">
              {hasInstance
                ? 'Las notificaciones y recordatorios por WhatsApp están pausados. Reconecta la línea para continuar enviando mensajes.'
                : 'Vincula una línea de WhatsApp institucional para activar el envío automático de respuestas y recordatorios de citas.'}
            </p>
          </div>
        </div>

        {/* Acciones */}
        <div className="flex items-center gap-2 shrink-0 pl-11 sm:pl-0">
          {hasInstance && (
            <button
              type="button"
              onClick={() => verifyConnection(true)}
              disabled={isChecking}
              className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-semibold text-rose-800 bg-white/90 hover:bg-white border border-rose-200 transition-colors disabled:opacity-60"
              title="Comprobar estado actual de WhatsApp"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${isChecking ? 'animate-spin' : ''}`} />
              <span className="hidden md:inline">{isChecking ? 'Verificando...' : 'Reverificar'}</span>
            </button>
          )}

          {connectHref ? (
            <Link
              href={connectHref}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-bold text-white bg-rose-600 hover:bg-rose-700 shadow-sm transition-colors"
            >
              <Smartphone className="w-3.5 h-3.5" />
              <span>Conectar WhatsApp</span>
              <ArrowRight className="w-3.5 h-3.5" />
            </Link>
          ) : (
            <span className="text-[11px] font-semibold text-amber-800 bg-amber-100/80 border border-amber-200 px-2.5 py-1 rounded-lg">
              Avisar al Administrador
            </span>
          )}

          <button
            type="button"
            onClick={() => setSnoozedUntil(Date.now() + SNOOZE_BANNER_MS)}
            title="Ocultar aviso por 10 minutos"
            className="p-1.5 rounded-lg text-rose-500 hover:text-rose-800 hover:bg-rose-100/80 transition-colors"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      </div>
    </div>
  )
}

export function WhatsAppConnectionGuard(props: WhatsAppConnectionGuardProps) {
  return (
    <Suspense fallback={null}>
      <WhatsAppGuardContent {...props} />
    </Suspense>
  )
}
