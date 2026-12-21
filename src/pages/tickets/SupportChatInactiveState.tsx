import type { ReactNode } from "react";
import { supportChatMessageCountLabel } from "./supportChatStatus";

export interface SupportChatInactiveStateProps {
  statusLabel: string;
  statusClassName?: string;
  messageCount?: number;
  /** Motivo do estado: fica só em title/sr-only, nunca ocupa linha visual. */
  reason?: string | null;
  /** Menu de Equipe (pill compacta). O estado inativo não mostra identidade. */
  teamMenu?: ReactNode;
  /** Ações principais, como Reenviar convite e Iniciar nova conversa. */
  actions?: ReactNode;
  /** Menu "..." de ações secundárias (exportar, som, converter em chamado). */
  menu?: ReactNode;
}

/**
 * Estado SEM conversa ativa (Ended, Declined, Expired, Pending ou sem sessão).
 * Uma única linha compacta: selo, contagem, Equipe, CTA(s) e menu "...". Sem
 * divisor nem segunda linha; o motivo fica em title/sr-only. O flex-wrap deixa
 * a zona de ações cair junta (shrink-0) se precisar, sem espremer o CTA.
 */
export function SupportChatInactiveState({
  statusLabel,
  statusClassName = "border-border bg-surface-light text-muted",
  messageCount = 0,
  reason,
  teamMenu,
  actions,
  menu,
}: SupportChatInactiveStateProps) {
  const hasCount = messageCount > 0;
  const hasActions = Boolean(actions || menu);

  return (
    <section
      data-testid="support-chat-inactive-state"
      aria-label="Estado da conversa"
      title={reason ?? undefined}
      className="min-w-0 rounded-xl border border-border bg-surface-light/40 px-3 py-2"
    >
      <div className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1.5">
        <span
          data-testid="support-chat-inactive-status"
          className={`shrink-0 rounded-full border px-2.5 py-0.5 text-xs font-medium ${statusClassName}`}
        >
          {statusLabel}
        </span>
        {hasCount && (
          <span
            data-testid="support-chat-message-count"
            className="whitespace-nowrap text-xs text-muted"
          >
            {supportChatMessageCountLabel(messageCount)}
          </span>
        )}
        {teamMenu}
        {hasActions && (
          <div
            role="group"
            aria-label="Ações do estado da conversa"
            data-testid="support-chat-inactive-actions"
            className="ml-auto flex min-w-0 shrink-0 flex-wrap items-center justify-end gap-2"
          >
            {actions}
            {menu}
          </div>
        )}
      </div>
      {reason ? (
        <span data-testid="support-chat-inactive-reason" className="sr-only">
          Motivo: {reason}
        </span>
      ) : null}
    </section>
  );
}
