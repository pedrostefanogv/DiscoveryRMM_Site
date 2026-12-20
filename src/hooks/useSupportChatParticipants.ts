import { useMemo } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { supportChatApi, type SupportChatParticipant } from "@/api/support-chat";
import type { SupportChatClient, SupportChatConversationContext } from "./supportChatClient";
import { TICKET_CHAT_QUERY_ROOT } from "./useTicketChatRealtime";

/**
 * Apoio interno do chat de suporte: participantes da sessão e convites do
 * próprio usuário.
 *
 * O backend é a autoridade (membership + ACL do chamado). Estes hooks só
 * espelham o estado; uma resposta 404/403 nunca vira permissão na UI.
 */

export const SUPPORT_CHAT_PARTICIPANTS_QUERY_KEY = [
  ...TICKET_CHAT_QUERY_ROOT,
  "participants",
] as const;

export const SUPPORT_CHAT_PENDING_INVITES_QUERY_KEY = [
  ...TICKET_CHAT_QUERY_ROOT,
  "invites",
  "pending",
] as const;

export const SUPPORT_CHAT_COLLABORATOR_CANDIDATES_QUERY_KEY = [
  ...TICKET_CHAT_QUERY_ROOT,
  "collaborator-candidates",
] as const;

/** Teto pedido ao endpoint dedicado (o servidor limita a 1..50). */
export const SUPPORT_CHAT_CANDIDATES_LIMIT = 50;

function refreshSupportChat(queryClient: ReturnType<typeof useQueryClient>) {
  void queryClient.invalidateQueries({ queryKey: TICKET_CHAT_QUERY_ROOT });
}

/**
 * Convites pendentes são do usuário, não da sessão. Como o convidado ainda
 * não tem membership, casamos pelo CONTEXTO da janela (chamado ou máquina),
 * nunca pelo id da sessão — que ele ainda não pode conhecer.
 */
export function supportChatInviteMatchesContext(
  invite: Pick<SupportChatParticipant, "ticketId" | "agentId">,
  context: SupportChatConversationContext,
): boolean {
  // Nullable é OMITIDO pelo serializer da API: trate ausente como null.
  const ticketId = invite.ticketId ?? null;
  if (context.ticketId) return ticketId === context.ticketId;
  if (context.agentId) return ticketId === null && invite.agentId === context.agentId;
  return false;
}

/**
 * Owner ativo pela lista de participantes. Enquanto a lista ainda não chegou
 * (ou falhou), o DTO da sessão é o fallback: startedByUserId é o responsável e
 * é atualizado pelo backend na transferência. A API revalida toda operação.
 */
export function isSupportChatOwner(
  participants: readonly SupportChatParticipant[],
  currentUserId: string | null,
  startedByUserId: string | null | undefined,
): boolean {
  if (!currentUserId) return false;
  const membership = participants.find((participant) => participant.userId === currentUserId);
  if (membership) return membership.status === "Active" && membership.role === "Owner";
  return startedByUserId === currentUserId;
}

export function useSupportChatParticipants(sessionId: string | undefined, enabled = true) {
  return useQuery({
    queryKey: [...SUPPORT_CHAT_PARTICIPANTS_QUERY_KEY, sessionId ?? ""],
    queryFn: () => supportChatApi.listParticipants(sessionId!),
    enabled: Boolean(sessionId) && enabled,
    staleTime: 5_000,
    // O recusar de um convite não gera sinal de atividade; o polling curto
    // também cobre a expiração feita pelo job de manutenção.
    refetchInterval: 15_000,
  });
}

/**
 * Candidatos a apoio via endpoint dedicado (Owner + SupportChat.Edit, sem
 * Users.View). Recebe o termo já debounced; navegador/useDebouncedValue cuida
 * de não disparar a cada tecla. O backend aplica o filtro e o limite.
 */
export function useSupportChatCollaboratorCandidates(
  sessionId: string | null | undefined,
  query: string,
  enabled = true,
) {
  const term = query.trim();
  return useQuery({
    queryKey: [...SUPPORT_CHAT_COLLABORATOR_CANDIDATES_QUERY_KEY, sessionId ?? "", term],
    queryFn: () =>
      supportChatApi.listCollaboratorCandidates(
        sessionId!,
        term || undefined,
        SUPPORT_CHAT_CANDIDATES_LIMIT,
      ),
    enabled: Boolean(sessionId) && enabled,
    staleTime: 5_000,
    retry: false,
  });
}

/**
 * Busca os convites do usuário e devolve apenas os da conversa desta janela.
 * O polling é rede de segurança; abrir a janela já dispara uma busca imediata.
 */
export function useSupportChatPendingInvites(client: SupportChatClient, enabled = true) {
  const query = useQuery({
    queryKey: SUPPORT_CHAT_PENDING_INVITES_QUERY_KEY,
    queryFn: () => supportChatApi.listPendingInvites(),
    enabled,
    staleTime: 5_000,
    refetchInterval: 15_000,
    refetchOnWindowFocus: true,
  });

  const context = client.context;
  const invites = useMemo(
    () => (query.data ?? []).filter((invite) => supportChatInviteMatchesContext(invite, context)),
    [context, query.data],
  );

  return { ...query, invites };
}

export function useInviteSupportChatParticipant(sessionId: string | undefined) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (userId: string) => {
      if (!sessionId) return Promise.reject(new Error("Sessão de chat ausente."));
      return supportChatApi.inviteParticipant(sessionId, userId);
    },
    onSuccess: () => refreshSupportChat(queryClient),
  });
}

export function useRemoveSupportChatParticipant(sessionId: string | undefined) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (userId: string) => {
      if (!sessionId) return Promise.reject(new Error("Sessão de chat ausente."));
      return supportChatApi.removeParticipant(sessionId, userId);
    },
    onSuccess: () => refreshSupportChat(queryClient),
  });
}

export interface RespondSupportChatInviteInput {
  participantId: string;
  accept: boolean;
}

export function useRespondSupportChatInvite() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ participantId, accept }: RespondSupportChatInviteInput) =>
      accept
        ? supportChatApi.acceptInvite(participantId)
        : supportChatApi.declineInvite(participantId),
    onSuccess: () => refreshSupportChat(queryClient),
  });
}
