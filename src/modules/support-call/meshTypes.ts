/**
 * Contratos públicos do núcleo WebRTC em malha das chamadas de suporte.
 *
 * Este módulo não conhece NATS, API, React nem HUD: a camada de transporte
 * entrega os sinais a `handleSignal(peerId, signal)` e publica o que chega em
 * `sendSignal(peerId, signal)`. O envelope da chamada (callId, remetente etc.)
 * fica por conta de quem usa a malha.
 */

export const SUPPORT_CALL_MAX_PARTICIPANTS = 4;
export const DEFAULT_MAX_REMOTE_PEERS = SUPPORT_CALL_MAX_PARTICIPANTS - 1;

/**
 * Limite defensivo para candidatos que chegam antes da descrição remota que
 * os valida. Sem ele uma ponta poderia guardar candidatos indefinidamente.
 */
export const MAX_BUFFERED_REMOTE_CANDIDATES = 64;

export type SupportCallMeshPhase =
  | "idle"
  | "connecting"
  | "connected"
  | "degraded"
  | "failed"
  | "closed";

/** Quem cria as ofertas daquele par. O recém-chegado é sempre o ofertante. */
export type SupportCallMeshRole = "offerer" | "answerer";

export interface SupportCallMeshOfferSignal {
  kind: "offer";
  generation: number;
  sdp: string;
  iceRestart: boolean;
}

export interface SupportCallMeshAnswerSignal {
  kind: "answer";
  generation: number;
  sdp: string;
}

export interface SupportCallMeshCandidateSignal {
  kind: "candidate";
  generation: number;
  candidate: RTCIceCandidateInit;
}

/**
 * O respondente não oferta: ele pede ao ofertante que faça um ICE restart.
 * A geração identifica a negociação à qual o pedido pertence.
 */
export interface SupportCallMeshRestartRequestSignal {
  kind: "restart-request";
  generation: number;
}

export type SupportCallMeshSignal =
  | SupportCallMeshOfferSignal
  | SupportCallMeshAnswerSignal
  | SupportCallMeshCandidateSignal
  | SupportCallMeshRestartRequestSignal;

export interface SupportCallMeshPeerSnapshot {
  readonly peerId: string;
  readonly role: SupportCallMeshRole;
  /** Última geração aceita (ou criada, no ofertante) para este par. */
  readonly generation: number;
  readonly connectionState: RTCPeerConnectionState;
  readonly iceConnectionState: RTCIceConnectionState;
  readonly hasRemoteAudio: boolean;
  readonly hasRemoteVideo: boolean;
}

export interface SupportCallMeshState {
  readonly selfId: string;
  readonly phase: SupportCallMeshPhase;
  readonly peers: readonly SupportCallMeshPeerSnapshot[];
  readonly localAudioMuted: boolean;
  readonly localVideoMuted: boolean;
  readonly hasLocalAudioTrack: boolean;
  readonly hasLocalVideoTrack: boolean;
}

export interface SupportCallMeshOptions {
  selfId: string;
  /** Repassado ao RTCPeerConnection; o chamador fornece STUN/TURN. */
  rtcConfiguration?: RTCConfiguration;
  sendSignal: (toPeerId: string, signal: SupportCallMeshSignal) => void;
  /** Chamado quando um track remoto chega ou é acrescentado ao stream do par. */
  onRemoteStream?: (peerId: string, stream: MediaStream) => void;
  onState?: (state: SupportCallMeshState) => void;
  /** Teto de outros participantes; o total inclui o próprio participante. */
  maxRemotePeers?: number;
  /** Injetável nos testes; em produção usa o RTCPeerConnection global. */
  peerConnectionFactory?: (configuration: RTCConfiguration) => RTCPeerConnection;
  /** Injetável nos testes; em produção usa o MediaStream global. */
  createMediaStream?: () => MediaStream;
  /**
   * Quando verdadeiro (padrão), a malha é dona das tracks locais recebidas:
   * para a track substituída e para todas ao fechar. Passe falso se a mesma
   * track for compartilhada com outro consumidor.
   */
  manageLocalTracks?: boolean;
}

export type SupportCallMeshErrorCode =
  | "closed"
  | "invalid_self_id"
  | "invalid_peer_id"
  | "invalid_max_peers"
  | "invalid_track_kind"
  | "peer_limit"
  | "peer_exists"
  | "peer_not_found"
  | "duplicate_peer"
  | "webrtc_unavailable"
  | "media_stream_unavailable"
  | "missing_transceiver"
  | "missing_sdp";

export class SupportCallMeshError extends Error {
  constructor(
    public readonly code: SupportCallMeshErrorCode,
    message: string,
  ) {
    super(message);
    this.name = "SupportCallMeshError";
  }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isPositiveGeneration(value: unknown): value is number {
  return typeof value === "number" && Number.isInteger(value) && value > 0;
}

function isNonNegativeGeneration(value: unknown): value is number {
  return typeof value === "number" && Number.isInteger(value) && value >= 0;
}

function parseCandidate(value: unknown): RTCIceCandidateInit | null {
  if (!isRecord(value) || typeof value.candidate !== "string" || value.candidate.length === 0) {
    return null;
  }

  const candidate: RTCIceCandidateInit = { candidate: value.candidate };

  if (value.sdpMid === null || typeof value.sdpMid === "string") {
    candidate.sdpMid = value.sdpMid;
  }
  if (
    value.sdpMLineIndex === null ||
    (typeof value.sdpMLineIndex === "number" && Number.isInteger(value.sdpMLineIndex))
  ) {
    candidate.sdpMLineIndex = value.sdpMLineIndex;
  }
  if (value.usernameFragment === null || typeof value.usernameFragment === "string") {
    candidate.usernameFragment = value.usernameFragment;
  }

  return candidate;
}

/**
 * Valida e normaliza um sinal vindo do transporte. Aceita o objeto já
 * decodificado ou o JSON textual. Nunca devolve referência ao objeto de
 * entrada: só os campos conhecidos atravessam a fronteira.
 */
export function parseSupportCallMeshSignal(input: unknown): SupportCallMeshSignal | null {
  let value = input;

  if (typeof value === "string") {
    try {
      value = JSON.parse(value) as unknown;
    } catch {
      return null;
    }
  }

  if (!isRecord(value) || typeof value.kind !== "string") return null;

  if (value.kind === "offer") {
    if (
      !isPositiveGeneration(value.generation) ||
      typeof value.sdp !== "string" ||
      value.sdp.length === 0 ||
      (value.iceRestart !== undefined && typeof value.iceRestart !== "boolean")
    ) {
      return null;
    }
    return {
      kind: "offer",
      generation: value.generation,
      sdp: value.sdp,
      iceRestart: value.iceRestart === true,
    };
  }

  if (value.kind === "answer") {
    if (
      !isPositiveGeneration(value.generation) ||
      typeof value.sdp !== "string" ||
      value.sdp.length === 0
    ) {
      return null;
    }
    return { kind: "answer", generation: value.generation, sdp: value.sdp };
  }

  if (value.kind === "candidate") {
    const candidate = parseCandidate(value.candidate);
    if (!isPositiveGeneration(value.generation) || candidate === null) return null;
    return { kind: "candidate", generation: value.generation, candidate };
  }

  if (value.kind === "restart-request") {
    if (!isNonNegativeGeneration(value.generation)) return null;
    return { kind: "restart-request", generation: value.generation };
  }

  return null;
}

export function isSupportCallMeshSignal(value: unknown): value is SupportCallMeshSignal {
  return parseSupportCallMeshSignal(value) !== null;
}
