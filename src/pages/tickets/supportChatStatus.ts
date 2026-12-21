import type { TicketChatSession } from "@/api/ticket-chat";

/** Frase completa do desfecho (usada no histórico do chamado, que não tem selo). */
export function statusMessage(session: TicketChatSession | null | undefined): string | null {
  if (!session) return null;
  switch (session.status) {
    case "Declined":
      return session.declinedReason === "busy"
        ? "A máquina já está em outro chat de suporte."
        : session.declinedReason === "timeout"
          ? "O convite expirou sem resposta na máquina."
          : session.declinedReason === "replaced"
            ? "O convite foi substituído por uma conversa mais recente na mesma máquina."
            : session.declinedReason === "no_ui"
              ? "O agent não tinha interface na máquina para mostrar o convite."
              : session.declinedReason === "user_dismissed"
                ? "O aviso do convite ficou sem resposta na máquina do usuário."
                : session.declinedReason === "user_denied" || !session.declinedReason
                  ? "O usuário recusou o chat (escolheu \"Agora não\" na máquina)."
                  : "O usuário recusou o chat.";
    case "Expired":
      return "O convite expirou sem resposta na máquina. Inicie uma nova conversa.";
    case "Ended":
      return session.endReason === "inactivity"
        ? "Conversa encerrada por inatividade."
        : session.endReason === "ticket_closed"
          ? "Conversa encerrada porque o chamado foi fechado."
          : session.endedBy === "user"
            ? "Conversa encerrada pelo usuário."
            : "Conversa encerrada.";
    default:
      return null;
  }
}

/**
 * Motivo curto do bloco de estado. O selo já mostra o status (Encerrado,
 * Recusado, Expirado...), então aqui o texto NÃO repete esse rótulo.
 */
export function supportChatInactiveReason(
  session: TicketChatSession | null | undefined,
): string | null {
  if (!session) return null;
  switch (session.status) {
    case "Pending":
      return "O convite foi enviado à máquina e aguarda a confirmação do usuário.";
    case "Declined":
      return statusMessage(session);
    case "Expired":
      return "O convite expirou sem resposta na máquina.";
    case "Ended":
      if (session.endReason === "inactivity") return "Por inatividade.";
      if (session.endReason === "ticket_closed") return "O chamado foi fechado.";
      if (session.endedBy === "user") return "Pelo usuário.";
      return null;
    default:
      return null;
  }
}

/** "1 mensagem" / "N mensagens" — sem o antigo "mensagem(ns)". */
export function supportChatMessageCountLabel(count: number): string {
  const normalized = Number.isFinite(count) ? Math.max(0, Math.trunc(count)) : 0;
  return normalized === 1 ? "1 mensagem" : `${normalized} mensagens`;
}

/** Evita repetir "Conversa encerrada." dentro do bloco que já diz "Encerrado". */
export function supportChatEndedHint(notice: string | null | undefined): string | null {
  const text = (notice ?? "").trim();
  if (!text) return null;
  const hint = text.replace(/^Conversa encerrada\.\s*/i, "").trim();
  return hint.length > 0 ? hint : null;
}
