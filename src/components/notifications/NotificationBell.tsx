import { formatDateTime } from '@/utils/format';
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { useNavigate } from "react-router-dom";

import toast from "react-hot-toast";
import { Icon, Badge, Loading } from "@/components/ui";
import { useNotifications } from "@/hooks/useNotifications";
import type { AppNotification } from "@/api/notifications";
import { BrowserPushToggle } from "@/components/notifications/BrowserPushToggle";
import { openTicketChatWindow, ticketChatPopupUrl } from "@/pages/tickets/ticketChatLauncher";
import { agentSupportChatPopupUrl, openAgentSupportChatWindow } from "@/pages/agents/agentSupportChatLauncher";
import {
  formatNotificationMessage,
  parseNavigationTarget,
  shortTicketRef,
} from "@/components/notifications/notificationNavigation";
import { requestSupportCallRefresh } from "@/modules/support-call/supportCallRefresh";

function getSeverityColor(severity: string): "slate" | "warning" | "danger" | "primary" {
  const normalized = severity.trim().toLowerCase();

  if (normalized === "critical") return "danger";
  if (normalized === "warning") return "warning";
  if (normalized === "informational") return "primary";
  return "slate";
}

function getSeverityLabel(severity: string) {
  const normalized = severity.trim().toLowerCase();

  if (normalized === "critical") return "Crítico";
  if (normalized === "warning") return "Aviso";
  if (normalized === "informational") return "Info";
  return severity;
}

interface DesktopAnchor {
  top: number;
  right: number;
}

export function NotificationBell() {
  const navigate = useNavigate();
  const [open, setOpen] = useState(false);
  const [desktopAnchor, setDesktopAnchor] = useState<DesktopAnchor>({ top: 64, right: 16 });
  const containerRef = useRef<HTMLDivElement | null>(null);
  const triggerRef = useRef<HTMLButtonElement | null>(null);
  const panelRef = useRef<HTMLDivElement | null>(null);
  const {
    notifications,
    unreadCount,
    isLoading,
    isFetching,
    markAsRead,
    markAllAsRead,
    deleteNotification,
    refetch,
  } = useNotifications({ limit: 50 });

  const visibleList = useMemo(
    () => notifications.slice(0, 20),
    [notifications],
  );
  const readCount = useMemo(
    () => notifications.filter((item) => item.isRead).length,
    [notifications],
  );

  // Chamada iniciada pelo Agent: o backend notifica o Owner com
  // support_call_requested. Acorda os SupportCallControllers abertos (inclusive
  // na janela separada do chat, via BroadcastChannel) para refazerem o GET
  // current agora, sem esperar o poll de 3s. O payload vira destino de chat
  // pelo parser existente — o clique no card abre o chat da sessão.
  //
  // A primeira carga é só a linha de base: o histórico (inclusive não lido) NÃO
  // é um evento novo e não deve disparar refresh. Só itens que aparecem depois
  // do seed — normalmente pela assinatura em tempo real — acordam o controller.
  const refreshedCallKeysRef = useRef(new Set<string>());
  const notificationsSeededRef = useRef(false);
  useEffect(() => {
    const currentKeys = new Set<string>();
    for (const item of notifications) {
      if (item.eventType === "support_call_requested") {
        currentKeys.add(`${item.id}|${item.payloadJson ?? ""}`);
      }
    }
    if (!notificationsSeededRef.current) {
      // Espera a primeira consulta sair do loading para semear a lista inteira.
      if (isLoading) return;
      notificationsSeededRef.current = true;
      refreshedCallKeysRef.current = currentKeys;
      return;
    }

    for (const item of notifications) {
      if (item.eventType !== "support_call_requested") continue;
      const key = `${item.id}|${item.payloadJson ?? ""}`;
      if (refreshedCallKeysRef.current.has(key)) continue;
      refreshedCallKeysRef.current.add(key);
      const target = parseNavigationTarget(item.payloadJson);
      requestSupportCallRefresh({
        sessionId: target?.sessionId ?? null,
        callId: target?.callId ?? null,
        reason: "support_call_requested",
      });
    }
    for (const key of Array.from(refreshedCallKeysRef.current)) {
      if (!currentKeys.has(key)) refreshedCallKeysRef.current.delete(key);
    }
  }, [isLoading, notifications]);

  const updateDesktopAnchor = useCallback(() => {
    const rect = triggerRef.current?.getBoundingClientRect();
    if (!rect) return;
    setDesktopAnchor({
      top: Math.max(8, Math.round(rect.bottom + 8)),
      right: Math.max(12, Math.round(window.innerWidth - rect.right)),
    });
  }, []);

  const closePanel = useCallback((restoreFocus = false) => {
    setOpen(false);
    if (restoreFocus) {
      requestAnimationFrame(() => {
        triggerRef.current?.focus();
      });
    }
  }, []);

  // Reposiciona no desktop quando redimensiona ou rola com o painel aberto.
  useEffect(() => {
    if (!open) return;
    updateDesktopAnchor();
    const handleViewportChange = () => updateDesktopAnchor();
    window.addEventListener("resize", handleViewportChange);
    return () => window.removeEventListener("resize", handleViewportChange);
  }, [open, updateDesktopAnchor]);

  // Fecha o painel ao clicar fora dele ou pressionar Escape.
  useEffect(() => {
    if (!open) return;

    const handlePointerDown = (event: MouseEvent) => {
      const target = event.target as Node;
      if (containerRef.current?.contains(target)) return;
      if (panelRef.current?.contains(target)) return;
      closePanel(false);
    };
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.preventDefault();
        closePanel(true);
      }
    };

    document.addEventListener("mousedown", handlePointerDown);
    document.addEventListener("keydown", handleKeyDown);
    return () => {
      document.removeEventListener("mousedown", handlePointerDown);
      document.removeEventListener("keydown", handleKeyDown);
    };
  }, [open, closePanel]);

  const handleNotificationClick = async (item: AppNotification) => {
    // window.open é SÍNCRONO no clique: precisa acontecer antes de qualquer
    // await, senão bloqueadores de popup barram a abertura. Chat de suporte
    // (do chamado ou avulso da máquina) abre em JANELA SEPARADA — o mesmo
    // padrão dos lançadores do console — em vez de redirecionar esta aba.
    const target = parseNavigationTarget(item.payloadJson);
    const isChatTarget = Boolean(target?.ticketId || (target?.agentId && target?.sessionId));
    let popupOpened = false;
    let fallbackPath: string | null = null;
    if (target) {
      try {
        if (target.ticketId) {
          // Mesma conversa de dentro do chamado: a sessão vai na query para a
          // janela retomar o chat exato apontado pela notificação.
          openTicketChatWindow(target.ticketId, target.sessionId ?? null);
          popupOpened = true;
        } else if (target.agentId && target.sessionId) {
          // Mesma abertura do menu do agente (AgentContextMenu): autoStart
          // para a janela retomar/iniciar a conversa.
          openAgentSupportChatWindow(target.agentId, true);
          popupOpened = true;
        }
      } catch {
        // Popup bloqueada: abre o MESMO chat na própria aba — as rotas
        // dedicadas das janelas funcionam como página cheia — em vez de
        // redirecionar para o detalhe do chamado/agente.
        if (target.ticketId) {
          fallbackPath = ticketChatPopupUrl(target.ticketId, target.sessionId ?? null);
        } else if (target.agentId && target.sessionId) {
          fallbackPath = agentSupportChatPopupUrl(target.agentId, true);
        }
      }
    }

    try {
      await markAsRead(item.id);
    } catch {
      toast.error("Não foi possível marcar a notificação como lida.");
    }

    if (target) {
      closePanel(false);
      // Chat: só navega se a janela não abriu (popup bloqueada). Destinos de
      // agente/cliente seguem navegando na própria aba, como antes.
      if (fallbackPath || (!isChatTarget && !popupOpened)) navigate(fallbackPath ?? target.path);
    }
  };

  const handleMarkAllAsRead = async () => {
    if (unreadCount === 0) return;
    try {
      await markAllAsRead();
      toast.success("Todas marcadas como lidas.");
    } catch {
      toast.error("Não foi possível marcar todas as notificações como lidas.");
    }
  };

  const handleDismissReadAll = async () => {
    const readIds = notifications
      .filter((item) => item.isRead)
      .map((item) => item.id);

    if (readIds.length === 0) {
      toast("Nenhuma notificação lida para limpar.");
      return;
    }

    try {
      await Promise.all(readIds.map((id) => deleteNotification(id)));
      const message =
        readIds.length === 1
          ? "1 notificação excluída."
          : `${readIds.length} notificações excluídas.`;
      toast.success(message);
    } catch {
      toast.error("Erro ao excluir notificações.");
    }
  };

  const handleDismissNotification = async (notificationId: string) => {
    try {
      await deleteNotification(notificationId);
    } catch {
      toast.error("Erro ao excluir notificação.");
    }
  };

  const countLabel = isFetching
    ? "Sincronizando..."
    : (() => {
        const itemsLabel =
          visibleList.length === 1 ? "1 item" : `${visibleList.length} itens`;
        if (unreadCount > 0) {
          const unreadLabel =
            unreadCount === 1 ? "1 não lida" : `${unreadCount} não lidas`;
          return `${unreadLabel} · ${itemsLabel}`;
        }
        return itemsLabel;
      })();

  const panelContent = open ? (
    <>
      {/* Backdrop apenas no mobile: escapa do backdrop-blur do header via portal */}
      <div
        aria-hidden="true"
        onClick={() => closePanel(true)}
        className="fixed inset-0 z-[60] bg-overlay backdrop-blur-sm sm:hidden"
      />
      <div
        ref={panelRef}
        role="dialog"
        aria-modal="false"
        aria-label="Notificações"
        style={
          {
            "--notif-top": `${desktopAnchor.top}px`,
            "--notif-right": `${desktopAnchor.right}px`,
          } as React.CSSProperties
        }
        className="fixed inset-x-3 top-[4.5rem] z-[70] flex max-h-[calc(100dvh-9.5rem-env(safe-area-inset-bottom))] flex-col overflow-hidden rounded-2xl border border-border bg-surface shadow-2xl sm:inset-x-auto sm:right-[var(--notif-right)] sm:top-[var(--notif-top)] sm:max-h-[min(34rem,calc(100dvh-5rem))] sm:w-[26rem] sm:max-w-[calc(100vw-2rem)]"
      >
        {/* Cabeçalho */}
        <div className="flex shrink-0 items-center justify-between gap-2 border-b border-border px-4 py-3">
          <div className="min-w-0">
            <h3 className="text-sm font-semibold text-foreground">Notificações</h3>
            <p className="text-xs text-muted">{countLabel}</p>
          </div>

          <div className="flex shrink-0 items-center gap-0.5 sm:gap-1">
            <button
              type="button"
              onClick={() => void refetch()}
              aria-label="Atualizar notificações"
              title="Atualizar notificações"
              className="inline-flex h-9 w-9 items-center justify-center rounded-lg text-muted-foreground transition-colors hover:bg-surface-hover hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/60 sm:h-8 sm:w-8"
            >
              <Icon name="refresh" className={`h-4 w-4 ${isFetching ? "animate-spin" : ""}`} />
            </button>
            <button
              type="button"
              onClick={() => void handleMarkAllAsRead()}
              disabled={unreadCount === 0}
              aria-label="Marcar todas como lidas"
              title={unreadCount === 0 ? "Nenhuma notificação não lida" : "Marcar todas como lidas"}
              className="inline-flex h-9 w-9 items-center justify-center rounded-lg text-muted-foreground transition-colors hover:bg-surface-hover hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/60 disabled:cursor-not-allowed disabled:opacity-40 sm:h-8 sm:w-8"
            >
              <Icon name="done_all" className="h-4 w-4" />
            </button>
            <button
              type="button"
              onClick={() => void handleDismissReadAll()}
              disabled={readCount === 0}
              aria-label="Dispensar notificações lidas"
              title={readCount === 0 ? "Nenhuma notificação lida para limpar" : "Dispensar notificações lidas"}
              className="inline-flex h-9 w-9 items-center justify-center rounded-lg text-muted-foreground transition-colors hover:bg-danger/10 hover:text-danger focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/60 disabled:cursor-not-allowed disabled:opacity-40 sm:h-8 sm:w-8"
            >
              <Icon name="delete" className="h-4 w-4" />
            </button>
            <button
              type="button"
              onClick={() => closePanel(true)}
              aria-label="Fechar notificações"
              title="Fechar notificações"
              className="inline-flex h-9 w-9 items-center justify-center rounded-lg text-muted-foreground transition-colors hover:bg-surface-hover hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/60 sm:h-8 sm:w-8"
            >
              <Icon name="close" className="h-4 w-4" />
            </button>
          </div>
        </div>

        {/* Controle de Web Push */}
        <div className="shrink-0 border-b border-border bg-surface-light/40 px-4 py-3">
          <BrowserPushToggle />
        </div>

        {/* Lista de notificações */}
        <div className="min-h-0 flex-1 space-y-2 overflow-y-auto px-4 py-3">
          {isLoading && visibleList.length === 0 && <Loading />}

          {!isLoading && visibleList.length === 0 && (
            <div className="flex flex-col items-center justify-center py-8 text-center">
              <span className="mb-3 inline-flex h-12 w-12 items-center justify-center rounded-2xl bg-surface-light text-muted">
                <Icon name="notifications" className="h-6 w-6" />
              </span>
              <p className="text-sm font-medium text-foreground">Tudo em dia</p>
              <p className="mt-1 text-xs text-muted">Nenhuma notificação por aqui.</p>
            </div>
          )}

          {visibleList.map((item) => {
            const target = parseNavigationTarget(item.payloadJson);
            const reference = shortTicketRef(target?.ticketId);
            const displayMessage = formatNotificationMessage(item);

            return (
              <div
                key={item.id}
                role="button"
                tabIndex={0}
                onClick={() => void handleNotificationClick(item)}
                onKeyDown={(event) => {
                  if (event.key !== "Enter" && event.key !== " ") return;
                  event.preventDefault();
                  void handleNotificationClick(item);
                }}
                aria-label={target ? `Abrir ${target.label}: ${item.title}` : item.title}
                className={`group relative w-full rounded-xl border p-3 text-left transition ${
                  item.isRead
                    ? "border-border bg-surface-light/70"
                    : "border-primary/35 bg-primary/10"
                } ${target ? "cursor-pointer hover:border-primary/50 hover:bg-primary/5" : "cursor-default"}`}
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="flex min-w-0 items-start gap-2">
                    {!item.isRead && (
                      <span
                        aria-hidden="true"
                        className="mt-1.5 h-2 w-2 shrink-0 rounded-full bg-primary"
                      />
                    )}
                    <p className="min-w-0 break-words text-sm font-medium text-foreground">
                      {item.title}
                    </p>
                  </div>
                  <div className="flex shrink-0 items-center gap-1.5">
                    <Badge color={getSeverityColor(item.severity)}>
                      {getSeverityLabel(item.severity)}
                    </Badge>
                    {item.isRead ? (
                      <button
                        type="button"
                        aria-label="Excluir notificação"
                        title="Excluir notificação"
                        className="inline-flex h-7 w-7 items-center justify-center rounded-lg text-muted opacity-100 transition hover:bg-danger/10 hover:text-danger focus:opacity-100 sm:h-6 sm:w-6 sm:opacity-0 sm:group-hover:opacity-100"
                        onClick={(event) => {
                          event.stopPropagation();
                          void handleDismissNotification(item.id);
                        }}
                      >
                        <Icon name="close" className="h-3.5 w-3.5" />
                      </button>
                    ) : null}
                  </div>
                </div>

                <p className="mt-1 break-words text-xs leading-relaxed text-muted">
                  {displayMessage}
                </p>

                <div className="mt-2 flex flex-wrap items-center justify-between gap-2 text-[11px] text-muted">
                  <span className="min-w-0 truncate">
                    {item.topic || item.eventType}
                    {reference ? (
                      <span className="ml-1.5 font-mono">{reference}</span>
                    ) : null}
                    {target ? (
                      <span className="ml-1.5 font-medium text-primary">
                        Abrir {target.label} &rarr;
                      </span>
                    ) : null}
                  </span>
                  <span className="shrink-0">
                    {formatDateTime(item.createdAt)}
                  </span>
                </div>
              </div>
            );
          })}
        </div>
      </div>
    </>
  ) : null;

  return (
    <div className="relative" ref={containerRef}>
      <button
        ref={triggerRef}
        type="button"
        onClick={() => setOpen((prev) => !prev)}
        aria-label="Abrir notificações"
        aria-haspopup="dialog"
        aria-expanded={open}
        className="relative inline-flex h-11 w-11 items-center justify-center rounded-lg border border-transparent text-muted-foreground transition-colors hover:border-border hover:bg-surface-hover hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/60 sm:h-9 sm:w-9"
      >
        <Icon name="notifications" className="h-4 w-4" />
        {unreadCount > 0 && (
          <span className="absolute right-0.5 top-0.5 inline-flex min-w-[1.125rem] items-center justify-center rounded-full bg-danger px-1 text-[10px] font-bold leading-[1.125rem] text-white shadow-sm">
            {unreadCount > 99 ? "99+" : unreadCount}
          </span>
        )}
      </button>

      {panelContent && typeof document !== "undefined"
        ? createPortal(panelContent, document.body)
        : null}
    </div>
  );
}
