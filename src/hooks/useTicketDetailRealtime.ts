import { useEffect, useMemo } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { getNatsService, type DashboardEvent } from "@/api/nats";
import { realtimeConfig } from "@/config/realtime";
import { buildDashboardNatsSubjects, type DashboardNatsScope } from "@/utils/natsSubjects";

const NATS_ENABLED = realtimeConfig.useNats && realtimeConfig.natsEnabled;
const TICKET_ACTIVITY_EVENT = "TicketActivity";

function matchesTicketActivity(
  event: DashboardEvent | Record<string, unknown> | null | undefined,
  ticketId: string,
): boolean {
  if (!event || typeof event !== "object") return false;
  const rec = event as Record<string, unknown>;
  if (rec.eventType !== TICKET_ACTIVITY_EVENT) return false;
  const data = (typeof rec.data === "object" && rec.data !== null ? rec.data : rec) as Record<string, unknown>;
  return data.ticketId === ticketId;
}

/**
 * Assina o canal NATS do dashboard para atualizar automaticamente o detalhe,
 * comentários, timeline e SLA do chamado quando outro técnico ou o agent interage.
 */
export function useTicketDetailRealtime(
  ticketId: string | undefined,
  scope: { clientId?: string | null; siteId?: string | null },
  enabled = true,
) {
  const queryClient = useQueryClient();
  const scopeKey = `${scope.clientId ?? ""}|${scope.siteId ?? ""}|${ticketId ?? ""}`;

  const stableScope = useMemo(
    () => ({ clientId: scope.clientId ?? undefined, siteId: scope.siteId ?? undefined }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [scopeKey],
  );

  useEffect(() => {
    if (!enabled || !ticketId) return;
    if (!NATS_ENABLED || !realtimeConfig.natsUrl) return;

    let disposed = false;

    const natsScope: DashboardNatsScope =
      stableScope.siteId && stableScope.clientId
        ? { level: "site", clientId: stableScope.clientId, siteId: stableScope.siteId }
        : stableScope.clientId
          ? { level: "client", clientId: stableScope.clientId }
          : { level: "global" };

    const subjects = buildDashboardNatsSubjects(natsScope, {
      includeScopedFallbacks: true,
      includeSiteWildcardForClientScope: true,
      includeGlobalWildcardSubjects: true,
    });

    const natsService = getNatsService({
      url: realtimeConfig.natsUrl,
      enabled: NATS_ENABLED,
      authMode: realtimeConfig.natsAuthMode,
      clientId: stableScope.clientId,
      siteId: stableScope.siteId,
      scopeMode: "preserve",
    });

    const onEvent = (event: DashboardEvent | Record<string, unknown>) => {
      if (disposed) return;
      if (!matchesTicketActivity(event, ticketId)) return;
      void queryClient.invalidateQueries({ queryKey: ["tickets", "detail", ticketId] });
      void queryClient.invalidateQueries({ queryKey: ["tickets", "comments", ticketId] });
      void queryClient.invalidateQueries({ queryKey: ["tickets", "timeline", ticketId] });
      void queryClient.invalidateQueries({ queryKey: ["tickets", "sla-details", ticketId] });
      void queryClient.invalidateQueries({ queryKey: ["tickets", "subtasks", ticketId] });
      void queryClient.invalidateQueries({ queryKey: ["tickets", "worklogs", ticketId] });
      void queryClient.invalidateQueries({ queryKey: ["tickets", "approvals", ticketId] });
      const rec = event as Record<string, unknown>;
      const data = (typeof rec.data === "object" && rec.data !== null ? rec.data : rec) as Record<string, unknown>;
      if (typeof data.action === "string" && data.action.startsWith("approval_")) {
        void queryClient.invalidateQueries({ queryKey: ["tickets", "approvals-mine"] });
      }
    };

    void (async () => {
      try {
        const connected = await natsService.connect();
        if (disposed || !connected) return;
        for (const subject of subjects) {
          if (!natsService.canSubscribeToSubject(subject)) continue;
          void natsService.subscribe(subject, onEvent, { connectIfNeeded: false });
        }
      } catch {
        // fallback silencioso
      }
    })();

    return () => {
      disposed = true;
      subjects.forEach((subject) => natsService.unsubscribe(subject, onEvent));
    };
  }, [ticketId, stableScope, enabled, queryClient]);
}
