import { useEffect, useRef, useState } from "react";
import { ticketsApi, type TicketViewerPresence } from "@/api/tickets";

const HEARTBEAT_INTERVAL_MS = 25_000;

/**
 * Envia heartbeat de visualização no detalhe do chamado para detectar colisão
 * quando outro técnico está olhando o mesmo chamado ao mesmo tempo.
 */
export function useTicketPresence(ticketId: string | undefined, enabled = true) {
  const [otherViewers, setOtherViewers] = useState<TicketViewerPresence[]>([]);
  const clientIdRef = useRef<string>(
    typeof crypto !== "undefined" && typeof crypto.randomUUID === "function"
      ? crypto.randomUUID()
      : `${Date.now()}-${Math.random().toString(16).slice(2)}`,
  );

  useEffect(() => {
    if (!ticketId || !enabled) {
      setOtherViewers([]);
      return;
    }

    let cancelled = false;
    const clientId = clientIdRef.current;

    const sendTouch = async () => {
      if (typeof document !== "undefined" && document.hidden) return;
      try {
        const res = await ticketsApi.touchPresence(ticketId, clientId);
        if (!cancelled) {
          setOtherViewers(Array.isArray(res?.viewers) ? res.viewers : []);
        }
      } catch {
        // best-effort: não interrompe o uso do chamado
      }
    };

    void sendTouch();
    const timer = setInterval(() => {
      void sendTouch();
    }, HEARTBEAT_INTERVAL_MS);

    const onVisibility = () => {
      if (!document.hidden) void sendTouch();
    };
    document.addEventListener("visibilitychange", onVisibility);

    return () => {
      cancelled = true;
      clearInterval(timer);
      document.removeEventListener("visibilitychange", onVisibility);
      void ticketsApi.clearPresence(ticketId, clientId).catch(() => {});
    };
  }, [ticketId, enabled]);

  return otherViewers;
}
