/**
 * Aviso leve para os controladores de chamada abertos: uma notificação mudou o
 * estado da chamada e o polling normal (3s) não deve ser a única forma de
 * descobrir. NÃO é um canal de dados nem carrega credenciais; só IDs públicos.
 *
 * Dentro da mesma janela usa BroadcastChannel (equivale a invalidar/refazer o
 * GET current imediatamente). Se o navegador não tiver o canal, cai para um
 * CustomEvent local. Janelas diferentes do mesmo navegador também recebem pelo
 * BroadcastChannel — é o caso da janela do chat aberta por window.open.
 */
export const SUPPORT_CALL_REFRESH_CHANNEL = "discovery:support-call:refresh:v1";
export const SUPPORT_CALL_REFRESH_EVENT = "discovery:support-call:refresh";

export interface SupportCallRefreshHint {
  sessionId?: string | null;
  callId?: string | null;
  reason?: string;
}

interface SupportCallRefreshMessage {
  type: "support-call-refresh";
  hint: SupportCallRefreshHint;
}

function cleanHint(value: unknown): SupportCallRefreshHint {
  if (!value || typeof value !== "object") return {};
  const record = value as Record<string, unknown>;
  const hint: SupportCallRefreshHint = {};
  if (typeof record.sessionId === "string" && record.sessionId.trim()) {
    hint.sessionId = record.sessionId.trim();
  }
  if (typeof record.callId === "string" && record.callId.trim()) {
    hint.callId = record.callId.trim();
  }
  if (typeof record.reason === "string" && record.reason.trim()) {
    hint.reason = record.reason.trim();
  }
  return hint;
}

function isRefreshMessage(value: unknown): value is SupportCallRefreshMessage {
  return Boolean(
    value &&
      typeof value === "object" &&
      (value as { type?: unknown }).type === "support-call-refresh",
  );
}

function broadcastRefresh(hint: SupportCallRefreshHint): boolean {
  if (typeof BroadcastChannel === "undefined") return false;
  let channel: BroadcastChannel | null = null;
  try {
    channel = new BroadcastChannel(SUPPORT_CALL_REFRESH_CHANNEL);
    channel.postMessage({ type: "support-call-refresh", hint } satisfies SupportCallRefreshMessage);
    channel.close();
    return true;
  } catch {
    try {
      channel?.close();
    } catch {
      // canal já indisponível; o fallback de janela abaixo assume
    }
    return false;
  }
}

/**
 * Pede aos controladores de chamada desta janela (e das outras janelas do mesmo
 * navegador) que façam `session.refreshAfterCurrent()` agora. Sem API de servidor: quem
 * recebe filtra pelo sessionId do payload.
 */
export function requestSupportCallRefresh(hint: SupportCallRefreshHint = {}): void {
  const payload = cleanHint(hint);
  if (broadcastRefresh(payload)) return;
  if (typeof window === "undefined") return;
  window.dispatchEvent(
    new CustomEvent<SupportCallRefreshHint>(SUPPORT_CALL_REFRESH_EVENT, { detail: payload }),
  );
}

export function subscribeSupportCallRefresh(
  listener: (hint: SupportCallRefreshHint) => void,
): () => void {
  if (typeof window === "undefined") return () => undefined;

  const onWindowEvent = (event: Event) => {
    listener(cleanHint((event as CustomEvent<SupportCallRefreshHint>).detail));
  };
  window.addEventListener(SUPPORT_CALL_REFRESH_EVENT, onWindowEvent);

  let channel: BroadcastChannel | null = null;
  let onMessage: ((event: MessageEvent) => void) | null = null;
  if (typeof BroadcastChannel !== "undefined") {
    try {
      channel = new BroadcastChannel(SUPPORT_CALL_REFRESH_CHANNEL);
      onMessage = (event: MessageEvent) => {
        if (!isRefreshMessage(event.data)) return;
        listener(cleanHint(event.data.hint));
      };
      channel.addEventListener("message", onMessage);
    } catch {
      try {
        channel?.close();
      } catch {
        // segue só com o evento de janela
      }
      channel = null;
      onMessage = null;
    }
  }

  let active = true;
  return () => {
    if (!active) return;
    active = false;
    window.removeEventListener(SUPPORT_CALL_REFRESH_EVENT, onWindowEvent);
    if (channel) {
      if (onMessage) channel.removeEventListener("message", onMessage);
      channel.close();
    }
  };
}
