import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { supportCallsApi, type SupportCallDto } from "@/api/support-calls";
import {
  SupportCallSession,
  useSupportCall,
  type SupportCallSessionOptions,
  type SupportCallSessionState,
} from "@/modules/support-call";
import { subscribeSupportCallRefresh } from "@/modules/support-call/supportCallRefresh";

/** Fábrica substituível em testes; em produção cria o controlador real. */
export type SupportCallSessionFactory = (options: SupportCallSessionOptions) => SupportCallSession;

export interface UseSupportCallControllerParams {
  sessionId: string | null | undefined;
  currentUserId: string | null;
  /**
   * Crie para conversa Active sempre que precisar observar capabilities
   * (GET current exige SupportChat.View). As ações de chamada continuam exigindo
   * SupportChat.Edit + o papel/permissão checados pela tela.
   */
  enabled: boolean;
  createSession?: SupportCallSessionFactory;
  /** Observador opcional além dos streams já coletados pelo hook. */
  onRemoteStream?: (peerId: string, stream: MediaStream) => void;
}

/** Stream remoto do par + revisão incrementada a cada track acrescentada. */
export interface SupportCallRemoteStream {
  readonly peerId: string;
  readonly stream: MediaStream;
  readonly revision: number;
}

const createRealSession: SupportCallSessionFactory = (options) => new SupportCallSession(options);

/**
 * Dono do ciclo de vida de um SupportCallSession por painel de conversa.
 *
 * A sessão é criada depois do commit (nunca durante o render), para o
 * StrictMode poder descartar a primeira montagem sem reutilizar um controlador
 * já fechado. O hook de snapshot cuida do polling; aqui garantimos um objeto
 * por sessão de chat e dispose no unmount/troca de conversa.
 */
export function useSupportCallController({
  sessionId,
  currentUserId,
  enabled,
  createSession = createRealSession,
  onRemoteStream,
}: UseSupportCallControllerParams): {
  session: SupportCallSession | null;
  state: SupportCallSessionState | null;
  remoteStreams: readonly SupportCallRemoteStream[];
} {
  const [session, setSession] = useState<SupportCallSession | null>(null);
  const [remoteStreams, setRemoteStreams] = useState<
    ReadonlyMap<string, SupportCallRemoteStream>
  >(new Map());
  const revisionRef = useRef(0);
  const onRemoteStreamRef = useRef(onRemoteStream);
  onRemoteStreamRef.current = onRemoteStream;

  // A malha reutiliza o mesmo MediaStream do par e chama onRemoteStream de novo
  // quando outra track entra. A revisão nova faz a UI reavaliar as tracks.
  const handleRemoteStream = useCallback((peerId: string, stream: MediaStream) => {
    const revision = ++revisionRef.current;
    setRemoteStreams((previous) => {
      const next = new Map(previous);
      next.set(peerId, { peerId, stream, revision });
      return next;
    });
    onRemoteStreamRef.current?.(peerId, stream);
  }, []);

  useEffect(() => {
    if (!enabled || !sessionId) {
      setSession(null);
      setRemoteStreams((previous) => (previous.size === 0 ? previous : new Map()));
      return undefined;
    }

    const created = createSession({ sessionId, currentUserId, onRemoteStream: handleRemoteStream });
    setSession(created);
    return () => {
      created.stopPolling();
      void created.dispose();
      setSession(null);
      setRemoteStreams((previous) => (previous.size === 0 ? previous : new Map()));
    };
  }, [enabled, sessionId, currentUserId, createSession, handleRemoteStream]);

  const state = useSupportCall(session);

  // A notificação support_call_requested (chamada iniciada pelo Agent) chega
  // pelo NotificationBell na janela principal. Em vez de esperar o próximo
  // poll de 3s, acorda este controller para refazer o GET current agora.
  useEffect(() => {
    if (!session) return;
    return subscribeSupportCallRefresh((hint) => {
      if (hint.sessionId && hint.sessionId !== sessionId) return;
      // O aviso pode chegar com um poll antigo ainda em voo: esperar e ler de
      // novo evita reutilizar uma resposta anterior ao /start.
      void session.refreshAfterCurrent().catch(() => undefined);
    });
  }, [session, sessionId]);

  // Ao sair, ou quando a malha remove um par, o sink some. Se outra negociação
  // recriar o mesmo participantId, esperamos o próximo onRemoteStream antes de
  // voltar a exibir mídia (nada de reutilizar track encerrada da sessão antiga).
  const hasLocal = state?.local != null;
  const meshPeerIds = state?.mesh?.peers.map((peer) => peer.peerId).join("|") ?? "";
  useEffect(() => {
    setRemoteStreams((previous) => {
      if (previous.size === 0) return previous;
      if (!hasLocal) return new Map();
      const allowed = new Set(meshPeerIds ? meshPeerIds.split("|") : []);
      let changed = false;
      const next = new Map<string, SupportCallRemoteStream>();
      for (const [peerId, entry] of previous) {
        if (allowed.has(peerId)) next.set(peerId, entry);
        else changed = true;
      }
      return changed ? next : previous;
    });
  }, [hasLocal, meshPeerIds]);

  const remoteStreamList = useMemo(() => {
    if (!hasLocal) return [];
    const allowed = new Set(meshPeerIds ? meshPeerIds.split("|") : []);
    return Array.from(remoteStreams.values()).filter((entry) => allowed.has(entry.peerId));
  }, [hasLocal, meshPeerIds, remoteStreams]);
  return { session, state, remoteStreams: remoteStreamList };
}

export const SUPPORT_CALL_PENDING_INVITES_QUERY_KEY = [
  "support-calls",
  "invites",
  "pending",
] as const;

/**
 * Convites de chamada pendentes do usuário. O endpoint exige SupportChat.Edit;
 * portanto view-only não dispara polling que só receberia 403.
 */
export function useSupportCallPendingInvites(enabled = true) {
  return useQuery({
    queryKey: SUPPORT_CALL_PENDING_INVITES_QUERY_KEY,
    queryFn: () => supportCallsApi.pendingInvites(),
    enabled,
    staleTime: 5_000,
    refetchInterval: 10_000,
    refetchOnWindowFocus: true,
  });
}

/** O painel só mostra os convites da conversa à qual ele está ligado. */
export function supportCallInvitesForSession(
  invites: readonly SupportCallDto[] | undefined,
  sessionId: string | null | undefined,
): SupportCallDto[] {
  if (!sessionId || !invites) return [];
  return invites.filter((invite) => invite.chatSessionId === sessionId);
}
