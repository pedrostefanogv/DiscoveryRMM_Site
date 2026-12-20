import { apiFetchResponse } from "./client";

/**
 * Cliente HTTP das chamadas de suporte (lado do atendente).
 *
 * O contrato canônico é DiscoveryRMM_API/docs/SUPPORT_CALLS.md. Diferente do
 * helper `api` genérico, este módulo preserva o `code` de erro do backend
 * (`stale_generation`, `lease_expired`, ...), necessário ao ciclo de vida do
 * lease pela sessão do console.
 */

export type SupportCallStatus = "Ringing" | "Active" | "Ended" | "Declined" | "Missed";
export type SupportCallParticipantRole = "Host" | "Guest" | "EndUser";
export type SupportCallParticipantStatus =
  | "Invited"
  | "Active"
  | "Left"
  | "Declined"
  | "Expired"
  | "Removed";

export interface SupportCallParticipantDto {
  id: string;
  userId?: string | null;
  agentId?: string | null;
  displayName?: string | null;
  role: SupportCallParticipantRole;
  status: SupportCallParticipantStatus;
}

export interface SupportCallDto {
  id: string;
  chatSessionId: string;
  ticketId?: string | null;
  agentId: string;
  status: SupportCallStatus;
  version: number;
  initiatedByUserId: string;
  createdAt: string;
  ringExpiresAt: string;
  acceptedAt?: string | null;
  startedAt?: string | null;
  endedAt?: string | null;
  endReason?: string | null;
  participants: SupportCallParticipantDto[];
}

export interface SupportCallStateDto {
  hasCall: boolean;
  call?: SupportCallDto | null;
  /** Sempre presente nos endpoints `current` novos; ausente em API antiga. */
  capabilities?: SupportCallCapabilitiesDto | null;
}

/**
 * Disponibilidade efetiva da chamada NESTE escopo. Espelho do contrato do
 * backend (task-19): `callAvailable = callsEnabled && webRtcEnabled && !emergencyDisabled`.
 * O indicador do chat consome estes campos; a UI nunca recalcula o gate.
 */
export interface SupportCallCapabilitiesDto {
  webRtcEnabled: boolean;
  callsEnabled: boolean;
  emergencyDisabled: boolean;
  callAvailable: boolean;
  /** available | calls_disabled | webrtc_disabled | emergency_disabled */
  callUnavailableReason: string;
  /** Global | Client | Site | Block | ... (origem do flag efetivo) */
  webRtcSource: string;
  callsSource: string;
}

export interface SupportCallIceServerDto {
  urls: string[];
  username?: string | null;
  credential?: string | null;
}

export interface SupportCallSignalCredentialsDto {
  jwt: string;
  nkeySeed: string;
  publicKey: string;
  expiresAtUtc: string;
  publishSubjects: string[];
  subscribeSubjects: string[];
  outboundSubject: string;
  inboundSubject: string;
}

export interface SupportCallJoinDto {
  callId: string;
  participantId: string;
  role: SupportCallParticipantRole;
  generation: number;
  callVersion: number;
  leaseExpiresAt: string;
  iceServers: SupportCallIceServerDto[];
  signal: SupportCallSignalCredentialsDto;
  call: SupportCallDto;
}

export interface SupportCallLeaseDto {
  callId: string;
  participantId: string;
  generation: number;
  callVersion: number;
  leaseExpiresAt: string;
}

export class SupportCallApiError extends Error {
  constructor(
    public readonly status: number,
    public readonly code: string,
    message: string,
  ) {
    super(message);
    this.name = "SupportCallApiError";
  }
}

function apiPath(parts: readonly (string | number)[]): string {
  return "/api/v1/support-chat/" + parts.map((part) => encodeURIComponent(String(part))).join("/");
}

async function readErrorBody(
  response: Response,
): Promise<{ code?: unknown; message?: unknown; error?: unknown }> {
  try {
    const text = await response.text();
    if (!text) return {};
    const parsed: unknown = JSON.parse(text);
    return typeof parsed === "object" && parsed !== null
      ? (parsed as { code?: unknown; message?: unknown; error?: unknown })
      : {};
  } catch {
    return {};
  }
}

async function throwForResponse(response: Response): Promise<never> {
  const body = await readErrorBody(response);
  const code =
    typeof body.code === "string" && body.code.trim().length > 0
      ? body.code
      : `http_${response.status}`;
  const message =
    (typeof body.message === "string" && body.message.trim()) ||
    (typeof body.error === "string" && body.error.trim()) ||
    response.statusText ||
    `Chamada de suporte falhou (HTTP ${response.status}).`;
  throw new SupportCallApiError(response.status, code, message);
}

async function requestJson<T>(path: string, init?: RequestInit): Promise<T> {
  const method = (init?.method ?? "GET").toUpperCase();
  const headers = new Headers(init?.headers);
  if (method !== "GET" && method !== "HEAD" && !headers.has("Content-Type")) {
    headers.set("Content-Type", "application/json");
  }

  const response = await apiFetchResponse(path, { ...init, headers, method });
  if (!response.ok) await throwForResponse(response);
  if (response.status === 204 || response.headers.get("content-length") === "0") {
    return undefined as T;
  }
  return (await response.json()) as T;
}

export const supportCallsApi = {
  start(sessionId: string): Promise<SupportCallDto> {
    return requestJson<SupportCallDto>(apiPath(["sessions", sessionId, "calls"]), { method: "POST" });
  },

  current(sessionId: string): Promise<SupportCallStateDto> {
    return requestJson<SupportCallStateDto>(apiPath(["sessions", sessionId, "calls", "current"]));
  },

  pendingInvites(): Promise<SupportCallDto[]> {
    return requestJson<SupportCallDto[]>(apiPath(["calls", "invites", "pending"]));
  },

  inviteGuest(callId: string, userId: string): Promise<SupportCallDto> {
    return requestJson<SupportCallDto>(apiPath(["calls", callId, "participants"]), {
      method: "POST",
      body: JSON.stringify({ userId }),
    });
  },

  join(callId: string): Promise<SupportCallJoinDto> {
    return requestJson<SupportCallJoinDto>(apiPath(["calls", callId, "join"]), { method: "POST" });
  },

  heartbeat(callId: string, generation: number): Promise<SupportCallLeaseDto> {
    return requestJson<SupportCallLeaseDto>(apiPath(["calls", callId, "heartbeat"]), {
      method: "POST",
      body: JSON.stringify({ generation }),
    });
  },

  leave(callId: string): Promise<SupportCallDto> {
    return requestJson<SupportCallDto>(apiPath(["calls", callId, "leave"]), { method: "POST" });
  },

  /** Recusa o convite de chamada como convidado (não é o mesmo que sair). */
  declineInvite(callId: string): Promise<SupportCallDto> {
    return requestJson<SupportCallDto>(apiPath(["calls", callId, "decline"]), { method: "POST" });
  },

  end(callId: string): Promise<SupportCallDto> {
    return requestJson<SupportCallDto>(apiPath(["calls", callId, "end"]), { method: "POST" });
  },
};

export function isSupportCallApiError(error: unknown): error is SupportCallApiError {
  return error instanceof SupportCallApiError;
}
