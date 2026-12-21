import type { ReactNode } from "react";
import { supportChatMessageCountLabel } from "./supportChatStatus";

export interface SupportChatInactiveStateProps {
  statusLabel: string;
  statusClassName?: string;
  messageCount?: number;
  /** Motivo curto do estado (já sem repetir o rótulo do selo). */
  reason?: string | null;
  /** Texto de apoio, ex.: a janela segue disponível para leitura do histórico. */
  hint?: string | null;
  /** Identidade do solicitante e menu de Equipe (conteúdo à esquerda). */
  meta?: ReactNode;
  /** Ações principais, como Reenviar convite e Iniciar nova conversa. */
  actions?: ReactNode;
  /** Menu "..." de ações secundárias (exportar, som, converter em chamado). */
  menu?: ReactNode;
}

/**
 * Cartão do estado SEM conversa ativa (Ended, Declined, Expired, Pending ou
 * sem sessão). Mesmo raio/borda do contêiner das mensagens e com o motivo
 * dentro do próprio bloco. A linha de cima agrupa status + metadados; a de
 * baixo (separada por um divisor) traz o motivo à esquerda e as ações à
 * direita. Em ~526px os grupos quebram de forma intencional, sem espremer os
 * botões.
 */
export function SupportChatInactiveState({
  statusLabel,
  statusClassName = "border-border bg-surface-light text-muted",
  messageCount = 0,
  reason,
  hint,
  meta,
  actions,
  menu,
}: SupportChatInactiveStateProps) {
  const hasCount = messageCount > 0;
  const hasReason = Boolean(reason || hint);
  const hasActions = Boolean(actions || menu);

  return (
    <section
      data-testid="support-chat-inactive-state"
      aria-label="Estado da conversa"
      className="min-w-0 rounded-xl border border-border bg-surface-light/40 p-3 sm:p-4"
    >
      <div className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1.5">
        <span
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
        {meta}
      </div>

      {(hasReason || hasActions) && (
        <div className="mt-3 flex min-w-0 flex-wrap items-end justify-between gap-x-4 gap-y-3 border-t border-border/60 pt-3">
          {hasReason && (
            <div className="min-w-0 flex-1 basis-52 space-y-1">
              {reason ? <p className="text-sm text-foreground">{reason}</p> : null}
              {hint ? <p className="text-xs leading-relaxed text-muted">{hint}</p> : null}
            </div>
          )}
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
      )}
    </section>
  );
}
