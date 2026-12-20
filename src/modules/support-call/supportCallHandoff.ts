// ─────────────────────────────────────────────────────────────────────────────
// Protocolo de handoff EXPLÍCITO da chamada de suporte entre janelas do MESMO
// navegador (chat → acesso remoto). BroadcastChannel é escopado por origem e
// não persiste; a chamada continua sendo do servidor, dono único do lease.
//
// A janela que já está com a malha anuncia `available`. Quando outra janela
// manda `claim`, a atual solta a mídia local (suspendLocalParticipation, sem
// leave/end) e só então responde `released`. Só depois do released a nova janela
// faz joinCall — assim não há dois heartbeats nem duas malhas competindo.
// ─────────────────────────────────────────────────────────────────────────────

export const SUPPORT_CALL_HANDOFF_CHANNEL = "discovery:support-call-handoff:v1";
export const SUPPORT_CALL_HANDOFF_VERSION = 1;
export const SUPPORT_CALL_HANDOFF_ANNOUNCE_INTERVAL_MS = 2_500;
export const SUPPORT_CALL_HANDOFF_TTL_MS = 9_000;
export const SUPPORT_CALL_HANDOFF_CLAIM_TIMEOUT_MS = 5_000;

export type SupportCallHandoffRole = "Host" | "Guest";

interface HandoffBase {
  v: typeof SUPPORT_CALL_HANDOFF_VERSION;
  from: string;
}

export interface SupportCallHandoffAvailability {
  agentId: string;
  sessionId: string;
  callId: string;
  participantId: string;
  role: SupportCallHandoffRole;
  displayName: string | null;
}

export interface SupportCallHandoffAvailableMessage extends HandoffBase, SupportCallHandoffAvailability {
  type: "available";
  /** Presente quando a resposta veio de um `probe` endereçado. */
  to?: string;
  sentAt: number;
}

export interface SupportCallHandoffWithdrawMessage extends HandoffBase {
  type: "withdraw";
  agentId: string;
  sessionId: string;
  callId: string;
}

export interface SupportCallHandoffProbeMessage extends HandoffBase {
  type: "probe";
  agentId: string;
}

export interface SupportCallHandoffClaimMessage extends HandoffBase {
  type: "claim";
  to: string;
  requestId: string;
  agentId: string;
  sessionId: string;
  callId: string;
}

export interface SupportCallHandoffReleasedMessage extends HandoffBase {
  type: "released";
  to: string;
  requestId: string;
  agentId: string;
  sessionId: string;
  callId: string;
}

export interface SupportCallHandoffRejectedMessage extends HandoffBase {
  type: "claim-rejected";
  to: string;
  requestId: string;
  agentId: string;
  sessionId: string;
  callId: string;
  reason: "busy" | "release_failed" | "unavailable";
}

export type SupportCallHandoffMessage =
  | SupportCallHandoffAvailableMessage
  | SupportCallHandoffWithdrawMessage
  | SupportCallHandoffProbeMessage
  | SupportCallHandoffClaimMessage
  | SupportCallHandoffReleasedMessage
  | SupportCallHandoffRejectedMessage;

function record(value: unknown): Record<string, unknown> | null {
  return typeof value === "object" && value !== null && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null;
}

function text(value: unknown): value is string {
  return typeof value === "string" && value.length > 0 && value.length <= 300;
}

function optionalText(value: unknown): boolean {
  return value === undefined || text(value);
}

function handoffIds(message: Record<string, unknown>): boolean {
  return text(message.from) && text(message.agentId);
}

/** Whitelist de entrada do canal — nunca confie no payload para ações sem validar. */
export function parseSupportCallHandoffMessage(input: unknown): SupportCallHandoffMessage | null {
  let parsed = input;
  if (typeof input === "string") {
    try {
      parsed = JSON.parse(input) as unknown;
    } catch {
      return null;
    }
  }
  const message = record(parsed);
  if (!message || message.v !== SUPPORT_CALL_HANDOFF_VERSION || !text(message.type)) return null;
  if (!handoffIds(message)) return null;

  switch (message.type) {
    case "available": {
      if (
        !text(message.sessionId) ||
        !text(message.callId) ||
        !text(message.participantId) ||
        (message.role !== "Host" && message.role !== "Guest") ||
        !optionalText(message.to) ||
        typeof message.sentAt !== "number" ||
        !Number.isFinite(message.sentAt)
      ) {
        return null;
      }
      if (message.displayName !== null && !text(message.displayName)) return null;
      return {
        v: SUPPORT_CALL_HANDOFF_VERSION,
        type: "available",
        from: message.from as string,
        ...(typeof message.to === "string" ? { to: message.to } : {}),
        agentId: message.agentId as string,
        sessionId: message.sessionId as string,
        callId: message.callId as string,
        participantId: message.participantId,
        role: message.role,
        displayName: message.displayName,
        sentAt: message.sentAt,
      };
    }
    case "withdraw":
      if (!text(message.sessionId) || !text(message.callId)) return null;
      return {
        v: SUPPORT_CALL_HANDOFF_VERSION,
        type: "withdraw",
        from: message.from as string,
        agentId: message.agentId as string,
        sessionId: message.sessionId as string,
        callId: message.callId as string,
      };
    case "probe":
      return {
        v: SUPPORT_CALL_HANDOFF_VERSION,
        type: "probe",
        from: message.from as string,
        agentId: message.agentId as string,
      };
    case "claim":
    case "released":
    case "claim-rejected": {
      if (
        !text(message.to) ||
        !text(message.requestId) ||
        !text(message.sessionId) ||
        !text(message.callId)
      ) {
        return null;
      }
      if (message.type === "claim-rejected") {
        if (message.reason !== "busy" && message.reason !== "release_failed" && message.reason !== "unavailable") {
          return null;
        }
        return {
          v: SUPPORT_CALL_HANDOFF_VERSION,
          type: "claim-rejected",
          from: message.from as string,
          to: message.to,
          requestId: message.requestId,
          agentId: message.agentId as string,
          sessionId: message.sessionId as string,
          callId: message.callId as string,
          reason: message.reason,
        };
      }
      return {
        v: SUPPORT_CALL_HANDOFF_VERSION,
        type: message.type,
        from: message.from as string,
        to: message.to,
        requestId: message.requestId,
        agentId: message.agentId as string,
        sessionId: message.sessionId as string,
        callId: message.callId as string,
      };
    }
    default:
      return null;
  }
}

export function supportCallHandoffOfferKey(
  offer: Pick<SupportCallHandoffAvailableMessage, "from" | "sessionId" | "callId">,
): string {
  return `${offer.from}|${offer.sessionId}|${offer.callId}`;
}

let cachedWindowId: string | null = null;

export function createSupportCallHandoffId(prefix = "handoff"): string {
  try {
    if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
      return `${prefix}-${crypto.randomUUID()}`;
    }
  } catch {
    // cai no fallback abaixo
  }
  return `${prefix}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 12)}`;
}

/** Identidade desta janela JS; estável enquanto a página viver. */
export function getSupportCallHandoffWindowId(): string {
  if (!cachedWindowId) cachedWindowId = createSupportCallHandoffId("support-call-window");
  return cachedWindowId;
}

/** Usado apenas em testes para simular outra janela. */
export function resetSupportCallHandoffWindowId(): void {
  cachedWindowId = null;
}
