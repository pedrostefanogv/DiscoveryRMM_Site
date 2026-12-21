import { useEffect, useRef, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { createNatsService, type DashboardEvent } from "@/api/nats";
import { realtimeConfig, resolveNatsWsUrl } from "@/config/realtime";
import { portalTicketsApi } from "@/portal/api/portalTickets";
import type { PortalClientUser } from "@/portal/api/portalAuth";

const NATS_ENABLED = realtimeConfig.useNats && realtimeConfig.natsEnabled;

export interface UsePortalTicketRealtimeResult {
  natsConnected: boolean;
}

export function usePortalTicketRealtime(
  ticketId: string | undefined,
  clientUser: PortalClientUser | null,
  chatSessionId: string | null,
  enabled = true,
): UsePortalTicketRealtimeResult {
  const queryClient = useQueryClient();
  const [natsConnected, setNatsConnected] = useState(false);
  const chatSessionIdRef = useRef(chatSessionId);
  chatSessionIdRef.current = chatSessionId;

  const clientId = clientUser?.clientId ?? null;
  const clientUserId = clientUser?.id ?? null;
  const authMethod = clientUser?.authMethod?.trim().toLowerCase() ?? "";

  useEffect(() => {
    if (!enabled || !ticketId || !clientId || !clientUserId) {
      setNatsConnected(false);
      return;
    }

    // Sessões ad_agent_asserted não têm permissão no NATS auth callout.
    if (authMethod === "ad_agent_asserted") {
      setNatsConnected(false);
      return;
    }

    const natsUrl = resolveNatsWsUrl(realtimeConfig.natsUrl);
    if (!NATS_ENABLED || !natsUrl) {
      setNatsConnected(false);
      return;
    }

    let disposed = false;
    const subject = `tenant.${clientId}.portal.user.${clientUserId}.>`;

    const service = createNatsService({
      url: natsUrl,
      enabled: true,
      authMode: "jwt_credentials",
      clientId,
      credentialsProvider: () => portalTicketsApi.issueNatsCredentials(),
      scopeMode: "preserve",
    });

    const offState = service.onConnectionStateChange((state) => {
      if (disposed) return;
      setNatsConnected(state === "connected");
    });

    const onEvent = (event: DashboardEvent | Record<string, unknown>) => {
      if (disposed) return;

      const rec = event as Record<string, unknown> | null;
      const data =
        rec && typeof rec.data === "object" && rec.data !== null
          ? (rec.data as Record<string, unknown>)
          : rec;
      const eventTicketId =
        data && typeof data.ticketId === "string" ? data.ticketId : undefined;
      if (eventTicketId && eventTicketId !== ticketId) {
        return;
      }

      void queryClient.invalidateQueries({ queryKey: ["portal", "ticket", ticketId] });
      void queryClient.invalidateQueries({ queryKey: ["portal", "ticket-comments", ticketId] });
      void queryClient.invalidateQueries({ queryKey: ["portal", "ticket-attachments", ticketId] });
      void queryClient.invalidateQueries({ queryKey: ["portal", "ticket-chat-session", ticketId] });

      const activeChatSessionId = chatSessionIdRef.current;
      if (activeChatSessionId) {
        void queryClient.invalidateQueries({
          queryKey: ["portal", "ticket-chat-messages", activeChatSessionId],
        });
      } else {
        void queryClient.invalidateQueries({
          queryKey: ["portal", "ticket-chat-messages"],
        });
      }
    };

    void (async () => {
      try {
        const connected = await service.connect();
        if (disposed || !connected) return;
        if (service.canSubscribeToSubject(subject)) {
          await service.subscribe(subject, onEvent, { connectIfNeeded: false });
        }
      } catch {
        // Fallback silencioso para polling quando NATS estiver indisponível.
      }
    })();

    return () => {
      disposed = true;
      setNatsConnected(false);
      offState();
      service.unsubscribe(subject, onEvent);
      void service.dispose().catch(() => {});
    };
  }, [authMethod, clientId, clientUserId, enabled, queryClient, ticketId]);

  return { natsConnected };
}
