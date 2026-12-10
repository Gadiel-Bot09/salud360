-- ==============================================================================
-- Salud360 — Módulo de Chat Interno Privado en Tiempo Real (Grupos + DMs)
--
-- ARQUITECTURA DE PRIVACIDAD Y RENDIMIENTO:
-- - 100% aditivo (no modifica tablas existentes; 0 impacto en ODIECO).
-- - Privacidad estricta a nivel de PostgreSQL RLS: solo los participantes
--   activos de una conversación (DM o Grupo) pueden leer, escribir o recibir
--   eventos Realtime de ese canal.
-- - Deduplicación determinística de mensajes directos mediante `direct_key`.
-- - Reacciones con emojis (`reactions_json`), respuestas citadas (`reply_to_id`),
--   borrado lógico (`deleted_at`) y lectura por participante (`last_read_at`).
-- ==============================================================================

-- 1. Canales de conversación (1-a-1 directos o grupos internos)
CREATE TABLE IF NOT EXISTS public.chat_channels (
  id UUID DEFAULT uuid_generate_v4() PRIMARY KEY,
  institution_id UUID REFERENCES public.institutions(id) ON DELETE CASCADE,
  type TEXT NOT NULL CHECK (type IN ('direct', 'group')),
  name TEXT,
  description TEXT,
  direct_key TEXT UNIQUE,
  created_by UUID REFERENCES public.users(id) ON DELETE SET NULL,
  last_message_at TIMESTAMP WITH TIME ZONE DEFAULT timezone('utc'::text, now()) NOT NULL,
  last_message_preview TEXT,
  created_at TIMESTAMP WITH TIME ZONE DEFAULT timezone('utc'::text, now()) NOT NULL
);

-- 2. Participantes por canal (control de privacidad + contador de no leídos)
CREATE TABLE IF NOT EXISTS public.chat_participants (
  channel_id UUID NOT NULL REFERENCES public.chat_channels(id) ON DELETE CASCADE,
  user_id UUID NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
  role TEXT NOT NULL DEFAULT 'member' CHECK (role IN ('owner', 'admin', 'member')),
  last_read_at TIMESTAMP WITH TIME ZONE DEFAULT timezone('utc'::text, now()) NOT NULL,
  joined_at TIMESTAMP WITH TIME ZONE DEFAULT timezone('utc'::text, now()) NOT NULL,
  PRIMARY KEY (channel_id, user_id)
);

-- 3. Mensajes internos (texto, emojis, respuestas citadas y reacciones)
CREATE TABLE IF NOT EXISTS public.chat_messages (
  id UUID DEFAULT uuid_generate_v4() PRIMARY KEY,
  channel_id UUID NOT NULL REFERENCES public.chat_channels(id) ON DELETE CASCADE,
  sender_id UUID NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
  content TEXT NOT NULL,
  reply_to_id UUID REFERENCES public.chat_messages(id) ON DELETE SET NULL,
  reactions_json JSONB NOT NULL DEFAULT '{}'::jsonb,
  deleted_at TIMESTAMP WITH TIME ZONE,
  edited_at TIMESTAMP WITH TIME ZONE,
  created_at TIMESTAMP WITH TIME ZONE DEFAULT timezone('utc'::text, now()) NOT NULL
);

-- Índices para carga instantánea de bandejas, hilos y conteo de no leídos
CREATE INDEX IF NOT EXISTS idx_chat_channels_inst_last_msg
  ON public.chat_channels (institution_id, last_message_at DESC);

CREATE INDEX IF NOT EXISTS idx_chat_participants_user
  ON public.chat_participants (user_id, channel_id);

CREATE INDEX IF NOT EXISTS idx_chat_messages_channel_created
  ON public.chat_messages (channel_id, created_at DESC);

-- Helper SECURITY DEFINER para validar membresía en RLS sin recursión infinita
CREATE OR REPLACE FUNCTION public.is_chat_participant(p_channel_id UUID, p_user_id UUID)
RETURNS BOOLEAN
LANGUAGE sql
SECURITY DEFINER
STABLE
SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.chat_participants
    WHERE channel_id = p_channel_id
      AND user_id = p_user_id
  );
$$;

-- Habilitar RLS estricto en las 3 tablas
ALTER TABLE public.chat_channels ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.chat_participants ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.chat_messages ENABLE ROW LEVEL SECURITY;

-- Políticas de privacidad: nadie fuera del canal puede ver ni suscribirse a sus mensajes
DROP POLICY IF EXISTS "Chat participants can view their channels" ON public.chat_channels;
CREATE POLICY "Chat participants can view their channels"
ON public.chat_channels FOR SELECT
USING (public.is_chat_participant(id, auth.uid()));

DROP POLICY IF EXISTS "Authenticated users can create chat channels" ON public.chat_channels;
CREATE POLICY "Authenticated users can create chat channels"
ON public.chat_channels FOR INSERT
WITH CHECK (created_by = auth.uid());

DROP POLICY IF EXISTS "Chat participants can update their channels" ON public.chat_channels;
CREATE POLICY "Chat participants can update their channels"
ON public.chat_channels FOR UPDATE
USING (public.is_chat_participant(id, auth.uid()));

DROP POLICY IF EXISTS "Chat participants can view channel members" ON public.chat_participants;
CREATE POLICY "Chat participants can view channel members"
ON public.chat_participants FOR SELECT
USING (public.is_chat_participant(channel_id, auth.uid()));

DROP POLICY IF EXISTS "Users can update own chat read timestamp" ON public.chat_participants;
CREATE POLICY "Users can update own chat read timestamp"
ON public.chat_participants FOR UPDATE
USING (user_id = auth.uid());

DROP POLICY IF EXISTS "Chat participants can read messages in their channels" ON public.chat_messages;
CREATE POLICY "Chat participants can read messages in their channels"
ON public.chat_messages FOR SELECT
USING (public.is_chat_participant(channel_id, auth.uid()));

DROP POLICY IF EXISTS "Chat participants can send messages in their channels" ON public.chat_messages;
CREATE POLICY "Chat participants can send messages in their channels"
ON public.chat_messages FOR INSERT
WITH CHECK (
  sender_id = auth.uid()
  AND public.is_chat_participant(channel_id, auth.uid())
);

DROP POLICY IF EXISTS "Chat participants can update messages in their channels" ON public.chat_messages;
CREATE POLICY "Chat participants can update messages in their channels"
ON public.chat_messages FOR UPDATE
USING (public.is_chat_participant(channel_id, auth.uid()));

-- Permisos estándar de Supabase
GRANT ALL ON TABLE public.chat_channels TO postgres, anon, authenticated, service_role;
GRANT ALL ON TABLE public.chat_participants TO postgres, anon, authenticated, service_role;
GRANT ALL ON TABLE public.chat_messages TO postgres, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.is_chat_participant(UUID, UUID) TO anon, authenticated, service_role;

-- Habilitar Supabase Realtime (WebSockets instantáneos protegidos por RLS)
ALTER TABLE public.chat_channels REPLICA IDENTITY FULL;
ALTER TABLE public.chat_messages REPLICA IDENTITY FULL;

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_publication WHERE pubname = 'supabase_realtime') THEN
    IF NOT EXISTS (
      SELECT 1 FROM pg_publication_tables
      WHERE pubname = 'supabase_realtime' AND schemaname = 'public' AND tablename = 'chat_messages'
    ) THEN
      ALTER PUBLICATION supabase_realtime ADD TABLE public.chat_messages;
    END IF;

    IF NOT EXISTS (
      SELECT 1 FROM pg_publication_tables
      WHERE pubname = 'supabase_realtime' AND schemaname = 'public' AND tablename = 'chat_channels'
    ) THEN
      ALTER PUBLICATION supabase_realtime ADD TABLE public.chat_channels;
    END IF;

    IF NOT EXISTS (
      SELECT 1 FROM pg_publication_tables
      WHERE pubname = 'supabase_realtime' AND schemaname = 'public' AND tablename = 'chat_participants'
    ) THEN
      ALTER PUBLICATION supabase_realtime ADD TABLE public.chat_participants;
    END IF;
  END IF;
END $$;

NOTIFY pgrst, 'reload schema';
