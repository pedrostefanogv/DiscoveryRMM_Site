import { api } from "./client";
import type {
  CompleteChatUploadRequest,
  LinkSupportChatToTicketRequest,
  PresignedChatUploadResponse,
  SendTicketChatMessageRequest,
  TicketChatAssistedActionType,
  TicketChatAttachment,
  TicketChatMessage,
  TicketChatSession,
  TicketChatState,
} from "./ticket-chat";

// ─────────────────────────────────────────────────────────────────────────────
// Chat de suporte AVULSO (sem chamado) — console web.
//
// Mesma sessão/mensagens/anexos do chat do chamado, mas identificada pela
// SESSÃO em vez do ticket. É o que permite abrir o chat direto da lista ou do
// detalhe do agent, sem depender de um chamado aberto.
// ─────────────────────────────────────────────────────────────────────────────

const AGENTS_BASE = "/api/v1/support-chat/agents";
const SESSIONS_BASE = "/api/v1/support-chat/sessions";
const INVITES_BASE = "/api/v1/support-chat/invites";

export type SupportChatParticipantRole = "Owner" | "Collaborator";
export type SupportChatParticipantStatus =
  | "Invited"
  | "Active"
  | "Declined"
  | "Removed"
  | "Expired";

export interface SupportChatParticipant {
  id: string;
  sessionId: string;
  // A API usa JsonIgnoreCondition.WhenWritingNull: os anuláveis abaixo podem
  // CHEGAR AUSENTES no JSON, não apenas com valor null.
  ticketId?: string | null;
  agentId?: string | null;
  userId: string;
  displayName?: string | null;
  role: SupportChatParticipantRole;
  status: SupportChatParticipantStatus;
  invitedByUserId?: string | null;
  invitedByName?: string | null;
  createdAt: string;
  acceptedAt?: string | null;
  expiresAt?: string | null;
}

/** Identidade mínima devolvida pelo endpoint de candidatos a apoio. */
export interface SupportChatCandidate {
  id: string;
  displayName: string;
  email: string;
  username: string;
}

export const supportChatApi = {
  /** Sessão pendente/ativa da máquina (HasSession=false quando não há). */
  getCurrentForAgent: (agentId: string) =>
    api.get<TicketChatState>(AGENTS_BASE + "/" + agentId + "/sessions/current"),

  /** Abre a conversa com a máquina (ou devolve a sessão atual da máquina). */
  startForAgent: (agentId: string) =>
    api.post<TicketChatSession>(AGENTS_BASE + "/" + agentId + "/sessions"),

  listMessages: (sessionId: string, afterSequence = 0, limit = 200, beforeSequence?: number) =>
    api.get<TicketChatMessage[]>(
      SESSIONS_BASE +
        "/" +
        sessionId +
        "/messages?afterSequence=" +
        afterSequence +
        "&limit=" +
        limit +
        (beforeSequence && beforeSequence > 0 ? "&beforeSequence=" + beforeSequence : ""),
    ),

  sendTyping: (sessionId: string, isTyping: boolean) =>
    api.post<void>(SESSIONS_BASE + "/" + sessionId + "/typing", { isTyping }),

  requestAssistedAction: (sessionId: string, actionType: TicketChatAssistedActionType) =>
    api.post<TicketChatMessage>(SESSIONS_BASE + "/" + sessionId + "/assisted-action", {
      actionType,
    }),

  transfer: (sessionId: string, targetUserId: string) =>
    api.post<TicketChatSession>(SESSIONS_BASE + "/" + sessionId + "/transfer", { targetUserId }),

  linkTicket: (sessionId: string, data: LinkSupportChatToTicketRequest) =>
    api.post<TicketChatSession>(SESSIONS_BASE + "/" + sessionId + "/link-ticket", data),

  sendMessage: (sessionId: string, data: SendTicketChatMessageRequest) =>
    api.post<TicketChatMessage>(SESSIONS_BASE + "/" + sessionId + "/messages", data),

  end: (sessionId: string, reason = "support_closed") =>
    api.post<TicketChatSession>(SESSIONS_BASE + "/" + sessionId + "/end", { reason }),

  retryInvite: (sessionId: string) =>
    api.post<TicketChatSession>(SESSIONS_BASE + "/" + sessionId + "/invite/retry"),

  // ── Apoio interno (participantes da conversa) ──────────────────────────
  // A API valida a membership em toda rota; esconder um botão na UI não é
  // autorização. O listar devolve inclusive Owner, convidados e histórico.
  listParticipants: (sessionId: string) =>
    api.get<SupportChatParticipant[]>(SESSIONS_BASE + "/" + sessionId + "/participants"),

  /**
   * Candidatos a apoio: endpoint dedicado que não exige Users.View. O
   * backend só devolve usuários ativos com SupportChat.Edit no escopo do chat,
   * exclui o próprio chamador e limita a 50 (default do servidor: 20).
   */
  listCollaboratorCandidates: (sessionId: string, query?: string, limit = 50) => {
    const params = new URLSearchParams();
    const trimmed = query?.trim();
    if (trimmed) params.set("query", trimmed);
    params.set("limit", String(limit));
    return api.get<SupportChatCandidate[]>(
      `${SESSIONS_BASE}/${sessionId}/collaborator-candidates?${params.toString()}`,
    );
  },

  inviteParticipant: (sessionId: string, userId: string) =>
    api.post<SupportChatParticipant>(SESSIONS_BASE + "/" + sessionId + "/participants", {
      userId,
    }),

  removeParticipant: (sessionId: string, userId: string) =>
    api.del<SupportChatParticipant>(
      SESSIONS_BASE + "/" + sessionId + "/participants/" + userId,
    ),

  /** Convites pendentes do próprio usuário autenticado. */
  listPendingInvites: () => api.get<SupportChatParticipant[]>(INVITES_BASE + "/pending"),

  acceptInvite: (participantId: string) =>
    api.post<SupportChatParticipant>(INVITES_BASE + "/" + participantId + "/accept"),

  declineInvite: (participantId: string) =>
    api.post<SupportChatParticipant>(INVITES_BASE + "/" + participantId + "/decline"),

  prepareUpload: (
    sessionId: string,
    data: { fileName: string; contentType: string; sizeBytes: number },
  ) =>
    api.post<PresignedChatUploadResponse>(
      SESSIONS_BASE + "/" + sessionId + "/attachments/presigned-upload",
      data,
    ),

  completeUpload: (sessionId: string, data: CompleteChatUploadRequest) =>
    api.post<TicketChatAttachment>(
      SESSIONS_BASE + "/" + sessionId + "/attachments/complete-upload",
      data,
    ),

  /** URL autenticada do anexo (o componente baixa como blob). */
  attachmentUrl: (sessionId: string, attachmentId: string) =>
    SESSIONS_BASE + "/" + sessionId + "/attachments/" + attachmentId,

  /** Presença: avisa que o atendente está com a janela desta conversa aberta. */
  setPresence: (sessionId: string, active: boolean, clientId: string) => {
    const url =
      SESSIONS_BASE + "/" + sessionId + "/presence?clientId=" + encodeURIComponent(clientId);

    return active ? api.post<void>(url) : api.del<void>(url);
  },
};
