import type { PortalClientUser } from "@/portal/api/portalAuth";

const PORTAL_CHANNEL_NAME = "discovery:portal:auth:v1";

function createInstanceId(): string {
  try {
    if (typeof crypto !== "undefined" && "randomUUID" in crypto) {
      return crypto.randomUUID();
    }
  } catch {
    // Fallback when crypto.randomUUID is unavailable
  }
  return `portal-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
}

export const PORTAL_CROSS_TAB_INSTANCE_ID = createInstanceId();

export type PortalCrossTabMessage =
  | {
      type: "TOKEN_REFRESHED";
      accessToken: string;
      refreshToken: string;
      expiresAt: number;
      clientUser: PortalClientUser | null;
      to?: string;
      from?: string;
    }
  | { type: "LOGOUT"; from?: string }
  | { type: "TOKEN_REQUEST"; from?: string };

export type PortalCrossTabListener = (message: PortalCrossTabMessage) => void;

let portalChannel: BroadcastChannel | null = null;

function getPortalChannel(): BroadcastChannel | null {
  if (typeof BroadcastChannel === "undefined") {
    return null;
  }

  const closed = portalChannel
    ? (portalChannel as unknown as { closed?: boolean }).closed === true
    : false;
  if (!portalChannel || closed) {
    portalChannel = new BroadcastChannel(PORTAL_CHANNEL_NAME);
  }
  return portalChannel;
}

export function onPortalCrossTabMessage(listener: PortalCrossTabListener): () => void {
  const ch = getPortalChannel();
  if (!ch) return () => {};

  const handler = (event: MessageEvent<PortalCrossTabMessage>) => {
    // Valida origem quando informada pelo runtime (jsdom pode emitir string vazia).
    if (
      typeof window !== "undefined" &&
      typeof event.origin === "string" &&
      event.origin.length > 0 &&
      event.origin !== window.location.origin
    ) {
      return;
    }

    const data = event.data;
    if (!data || typeof data !== "object" || typeof data.type !== "string") {
      return;
    }

    if (data.from === PORTAL_CROSS_TAB_INSTANCE_ID) {
      return;
    }

    const to = (data as { to?: string }).to;
    if (typeof to === "string" && to.length > 0 && to !== PORTAL_CROSS_TAB_INSTANCE_ID) {
      return;
    }

    listener(data);
  };

  ch.addEventListener("message", handler);
  return () => ch.removeEventListener("message", handler);
}

export function postPortalCrossTabMessage(message: PortalCrossTabMessage): void {
  const ch = getPortalChannel();
  if (!ch) return;
  ch.postMessage({ ...message, from: PORTAL_CROSS_TAB_INSTANCE_ID });
}

export function replyPortalTokensTo(
  requesterId: string | undefined,
  tokens: {
    accessToken: string;
    refreshToken: string;
    expiresAt: number;
    clientUser: PortalClientUser | null;
  },
): void {
  if (!requesterId) return;
  postPortalCrossTabMessage({
    type: "TOKEN_REFRESHED",
    accessToken: tokens.accessToken,
    refreshToken: tokens.refreshToken,
    expiresAt: tokens.expiresAt,
    clientUser: tokens.clientUser,
    to: requesterId,
  });
}
