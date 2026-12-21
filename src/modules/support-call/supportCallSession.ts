import { realtimeConfig, resolveNatsWsUrl } from "@/config/realtime";
import {
  SupportCallApiError,
  supportCallsApi,
  type SupportCallCapabilitiesDto,
  type SupportCallDto,
  type SupportCallIceServerDto,
  type SupportCallJoinDto,
  type SupportCallLeaseDto,
  type SupportCallParticipantDto,
  type SupportCallParticipantRole,
  type SupportCallSignalCredentialsDto,
} from "@/api/support-calls";
import { SupportCallMeshError, type SupportCallMeshOptions, type SupportCallMeshState, type SupportCallMeshSignal } from "./meshTypes";
import { SupportCallMesh } from "./supportCallMesh";
import {
  browserSupportCallMedia,
  SupportCallMediaError,
  type SupportCallMediaAdapter,
} from "./supportCallMedia";
import {
  createBrowserSupportCallTransport,
  SupportCallTransportError,
  type SupportCallNatsMessage,
  type SupportCallNatsTransport,
  type SupportCallNatsTransportFactory,
  type SupportCallTransportState,
} from "./supportCallTransport";
import {
  SUPPORT_CALL_WIRE_VERSION,
  parseSupportCallWireMessage,
  serializeSupportCallWireMessage,
  supportCallParticipantKey,
  supportCallSenderKeyFromSubject,
  type SupportCallWireMessage,
} from "./supportCallWire";

export const DEFAULT_SUPPORT_CALL_POLL_MS = 3_000;
export const DEFAULT_SUPPORT_CALL_HEARTBEAT_MS = 30_000;
export const DEFAULT_SUPPORT_CALL_READY_DUPLICATE_MS = 1_500;

export type SupportCallPhase = "idle" | "ringing" | "active" | "ended";
export type SupportCallConnection = "not_joined" | "joining" | "connected" | "degraded" | "failed";
export type SupportCallBusy = "start" | "join" | "leave" | "end" | "invite" | "audio" | "video" | null;
export type SupportCallFailureSource = "api" | "media" | "signaling" | "heartbeat" | "controller";

export interface SupportCallFailure {
  code: string;
  message: string;
  source: SupportCallFailureSource;
  recoverable: boolean;
}

export interface SupportCallLocalState {
  participantId: string;
  role: SupportCallParticipantRole;
  generation: number;
  leaseExpiresAt: string;
}

export interface SupportCallMediaState {
  audioMuted: boolean;
  videoMuted: boolean;
  hasAudioTrack: boolean;
  hasVideoTrack: boolean;
  audioDeviceId: string | null;
  videoDeviceId: string | null;
}

export interface SupportCallSessionState {
  sessionId: string;
  /** Status resumido da chamada no servidor. */
  phase: SupportCallPhase;
  /** Situação da malha local; não confundir com o status da chamada. */
  connection: SupportCallConnection;
  transport: SupportCallTransportState;
  call: SupportCallDto | null;
  /** Gate efetivo devolvido por `current`; null antes da primeira resposta. */
  capabilities?: SupportCallCapabilitiesDto | null;
  /** Participante do usuário atual, quando `currentUserId` foi informado ou há join local. */
  me: SupportCallParticipantDto | null;
  local: SupportCallLocalState | null;
  mesh: SupportCallMeshState | null;
  media: SupportCallMediaState;
  /** Stream de pré-visualização da câmera local quando ativa. */
  localVideoStream?: MediaStream | null;
  /** O usuário atual está habilitado a entrar numa chamada ativa que ainda não entrou. */
  canJoin: boolean;
  busy: SupportCallBusy;
  error: SupportCallFailure | null;
}

export interface SupportCallApiPort {
  start(sessionId: string): Promise<SupportCallDto>;
  current(sessionId: string): Promise<{
    hasCall: boolean;
    call?: SupportCallDto | null;
    capabilities?: SupportCallCapabilitiesDto | null;
  }>;
  inviteGuest(callId: string, userId: string): Promise<SupportCallDto>;
  join(callId: string): Promise<SupportCallJoinDto>;
  heartbeat(callId: string, generation: number): Promise<SupportCallLeaseDto>;
  leave(callId: string): Promise<SupportCallDto>;
  end(callId: string): Promise<SupportCallDto>;
}

/** Operações da malha usadas pelo controlador; permite substituí-la nos testes. */
export interface SupportCallMeshPort {
  getState(): SupportCallMeshState;
  join(existingPeerIds: readonly string[]): Promise<void>;
  expectPeer(peerId: string): Promise<void>;
  handleSignal(peerId: string, rawSignal: unknown): Promise<boolean>;
  setLocalAudioTrack(track: MediaStreamTrack | null): Promise<void>;
  setLocalVideoTrack(track: MediaStreamTrack | null): Promise<void>;
  setAudioMuted(muted: boolean): void;
  setVideoMuted(muted: boolean): void;
  restartPeer(peerId: string): Promise<void>;
  removePeer(peerId: string): void;
  close(): void;
}

export interface SupportCallSessionOptions {
  sessionId: string;
  /** Permite derivar `me`/`canJoin` antes de existir join local. */
  currentUserId?: string | null;
  api?: SupportCallApiPort;
  media?: SupportCallMediaAdapter;
  natsUrl?: string | null;
  createMesh?: (options: SupportCallMeshOptions) => SupportCallMeshPort;
  createTransport?: SupportCallNatsTransportFactory;
  pollIntervalMs?: number;
  heartbeatIntervalMs?: number;
  readyDuplicateWindowMs?: number;
  onRemoteStream?: (peerId: string, stream: MediaStream) => void;
}

export class SupportCallSessionError extends Error {
  constructor(
    public readonly code: string,
    message: string,
  ) {
    super(message);
    this.name = "SupportCallSessionError";
  }
}

const TERMINAL_CALL_STATUSES: ReadonlySet<string> = new Set(["Ended", "Declined", "Missed"]);
const FATAL_LEASE_CODES: ReadonlySet<string> = new Set([
  "stale_generation",
  "lease_expired",
  "not_active",
  "not_participant",
  "call_ended",
  "call_not_found",
  "call_not_active",
  "not_allowed",
  "session_not_active",
]);

const TERMINAL_LEAVE_END_CODES: ReadonlySet<string> = new Set([
  "call_ended",
  "not_participant",
  "call_not_found",
  "session_not_active",
]);

function createLocalPreviewStream(track: MediaStreamTrack | null): MediaStream | null {
  if (!track || typeof MediaStream === "undefined") return null;
  try {
    return new MediaStream([track]);
  } catch {
    return null;
  }
}

function isLiveTrack(track: MediaStreamTrack | null): track is MediaStreamTrack {
  return track !== null && track.readyState !== "ended";
}

function stopTrack(track: MediaStreamTrack | null): void {
  if (!track) return;
  try {
    track.stop();
  } catch {
    // track já encerrada
  }
}

function normalizeId(value: string | null | undefined): string {
  return value ? supportCallParticipantKey(value) : "";
}

function toIceConfiguration(iceServers: SupportCallIceServerDto[]): RTCConfiguration {
  return {
    iceServers: iceServers.map((server) => ({
      urls: [...server.urls],
      ...(server.username ? { username: server.username } : {}),
      ...(server.credential ? { credential: server.credential } : {}),
    })),
  };
}

function toFailure(error: unknown, source: SupportCallFailureSource, recoverable = true): SupportCallFailure {
  if (error instanceof SupportCallApiError) {
    return {
      code: error.code,
      message: error.message,
      source,
      recoverable: recoverable && !FATAL_LEASE_CODES.has(error.code),
    };
  }
  if (error instanceof SupportCallMediaError) {
    return { code: error.code, message: error.message, source: "media", recoverable };
  }
  if (error instanceof SupportCallTransportError) {
    return { code: error.code, message: error.message, source: "signaling", recoverable };
  }
  if (error instanceof SupportCallMeshError) {
    return { code: error.code, message: error.message, source: "signaling", recoverable };
  }
  if (error instanceof SupportCallSessionError) {
    return { code: error.code, message: error.message, source, recoverable };
  }
  if (error instanceof Error) {
    return { code: error.name || "support_call_error", message: error.message, source, recoverable };
  }
  return { code: "support_call_error", message: "Não foi possível concluir a operação da chamada.", source, recoverable };
}

export class SupportCallSession {
  private readonly sessionId: string;
  private readonly currentUserId: string | null;
  private readonly api: SupportCallApiPort;
  private readonly media: SupportCallMediaAdapter;
  private readonly createMesh: (options: SupportCallMeshOptions) => SupportCallMeshPort;
  private readonly createTransport: SupportCallNatsTransportFactory;
  private readonly options: SupportCallSessionOptions;
  private readonly natsUrl: string;
  private readonly pollIntervalMs: number;
  private readonly heartbeatIntervalMs: number;
  private readonly readyDuplicateWindowMs: number;

  private listeners = new Set<() => void>();
  private snapshot: SupportCallSessionState;
  private disposed = false;

  private call: SupportCallDto | null = null;
  private capabilities: SupportCallCapabilitiesDto | null = null;
  private localParticipantId: string | null = null;
  private localRole: SupportCallParticipantRole | null = null;
  private leaseGeneration: number | null = null;
  private leaseExpiresAt: string | null = null;
  private leaseExpiresAtMs: number | null = null;
  private joinedCallId: string | null = null;
  private mesh: SupportCallMeshPort | null = null;
  private meshState: SupportCallMeshState | null = null;
  private transport: SupportCallNatsTransport | null = null;
  private transportState: SupportCallTransportState = "disconnected";
  private inboundSubject: string | null = null;
  private outboundSubject: string | null = null;
  private audioTrack: MediaStreamTrack | null = null;
  private videoTrack: MediaStreamTrack | null = null;
  private localVideoStream: MediaStream | null = null;
  private audioMuted = false;
  private videoMuted = false;
  private audioDeviceId: string | null = null;
  private videoDeviceId: string | null = null;
  private autoJoinRequested = false;
  private busy: SupportCallBusy = null;
  private error: SupportCallFailure | null = null;

  private readonly peerReadyAt = new Map<string, number>();
  private readonly peerReadyInstance = new Map<string, string>();
  private readonly peerSetup = new Map<string, Promise<void>>();
  private meshInstanceId: string | null = null;
  private sessionEpoch = 0;
  private pollTimer: ReturnType<typeof setInterval> | null = null;
  private heartbeatTimer: ReturnType<typeof setInterval> | null = null;
  private polling = false;
  private startInFlight: Promise<SupportCallDto> | null = null;
  private joinInFlight: Promise<void> | null = null;
  private refreshInFlight: Promise<SupportCallSessionState> | null = null;
  private heartbeatInFlight = false;
  private leaseRenewalInFlight = false;
  private joinQueue: Promise<void> = Promise.resolve();
  private incomingQueue: Promise<void> = Promise.resolve();

  constructor(options: SupportCallSessionOptions) {
    if (!options.sessionId || !options.sessionId.trim()) {
      throw new SupportCallSessionError("invalid_session", "sessionId é obrigatório.");
    }
    this.options = options;
    this.sessionId = options.sessionId;
    this.currentUserId = options.currentUserId ?? null;
    this.api = options.api ?? supportCallsApi;
    this.media = options.media ?? browserSupportCallMedia;
    this.createMesh = options.createMesh ?? ((meshOptions) => new SupportCallMesh(meshOptions));
    this.createTransport = options.createTransport ?? createBrowserSupportCallTransport;
    this.natsUrl = resolveNatsWsUrl(options.natsUrl ?? realtimeConfig.natsUrl);
    this.pollIntervalMs = options.pollIntervalMs ?? DEFAULT_SUPPORT_CALL_POLL_MS;
    this.heartbeatIntervalMs = options.heartbeatIntervalMs ?? DEFAULT_SUPPORT_CALL_HEARTBEAT_MS;
    this.readyDuplicateWindowMs = options.readyDuplicateWindowMs ?? DEFAULT_SUPPORT_CALL_READY_DUPLICATE_MS;
    this.snapshot = this.buildSnapshot();
  }

  readonly getSnapshot = (): SupportCallSessionState => this.snapshot;

  readonly subscribe = (listener: () => void): (() => void) => {
    if (this.disposed) return () => undefined;
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  };

  clearError(): void {
    if (this.error === null) return;
    this.error = null;
    this.emit();
  }

  /** Liga o timer de polling e faz uma busca imediata do estado corrente. */
  startPolling(): void {
    if (this.disposed) return;
    this.polling = true;
    this.ensurePollTimer();
    void this.refresh().catch(() => undefined);
  }

  stopPolling(): void {
    this.polling = false;
    if (this.pollTimer) {
      clearInterval(this.pollTimer);
      this.pollTimer = null;
    }
  }

  /**
   * Busca a chamada corrente e a roster. Coalescido se já houver refresh em voo
   * (ótimo para polls repetidos); para um aviso que exige leitura nova depois
   * desse in-flight, use `refreshAfterCurrent()`.
   */
  refresh(): Promise<SupportCallSessionState> {
    if (this.disposed) {
      return Promise.reject(new SupportCallSessionError("disposed", "A sessão de chamada foi encerrada."));
    }
    if (this.refreshInFlight) return this.refreshInFlight;
    const run = this.performRefresh();
    this.refreshInFlight = run;
    const clearRefresh = () => {
      if (this.refreshInFlight === run) this.refreshInFlight = null;
    };
    void run.then(clearRefresh, clearRefresh);
    return run;
  }

  /**
   * Força uma leitura NOVA depois do refresh atualmente em voo.
   *
   * O refresh comum devolve o in-flight existente — se ele começou antes do
   * support_call_requested, a resposta antiga não mostra a chamada. Aqui
   * esperamos esse in-flight (mesmo se falhar) e disparamos um novo
   * performRefresh. Vários pedidos durante o mesmo in-flight caem no mesmo
   * refresh seguinte pela coalescência de refresh(). Atrás de um segundo
   * in-flight (o próximo poll), o pedido também espera e lê de novo — sem timer
   * nem loop: cada aviso gera, no máximo, uma leitura adicional.
   */
  refreshAfterCurrent(): Promise<SupportCallSessionState> {
    if (this.disposed) {
      return Promise.reject(new SupportCallSessionError("disposed", "A sessão de chamada foi encerrada."));
    }
    const pending = this.refreshInFlight;
    if (!pending) return this.refresh();
    // O in-flight pode ter falhado; a leitura nova ainda é útil e decide o estado.
    return pending.catch(() => undefined).then(() => this.refresh());
  }

  /** Inicia uma chamada de voz (o microfone é pedido neste gesto) e arma o join automático no aceite. */
  startCall(): Promise<SupportCallDto> {
    this.assertOpen();
    if (this.startInFlight) return this.startInFlight;
    const run = this.performStartCall();
    this.startInFlight = run;
    const finishStart = () => {
      if (this.startInFlight === run) this.startInFlight = null;
      if (!this.disposed) {
        this.ensurePollTimer();
        this.maybeAutoJoin();
      }
    };
    void run.then(finishStart, finishStart);
    return run;
  }

  /**
   * Entra ou retoma a chamada ativa. Para um convidado é a ação de aceitar o
   * convite; para o iniciador costuma ser disparado após o aceite do agent.
   */
  joinCall(callId?: string): Promise<void> {
    this.assertOpen();
    if (this.joinInFlight) return this.joinInFlight;
    const target = callId ?? this.call?.id ?? null;
    if (!target) {
      return Promise.reject(new SupportCallSessionError("call_required", "Não há chamada para entrar."));
    }
    const run = this.performJoin(target);
    this.joinInFlight = run;
    const clearJoin = () => {
      if (this.joinInFlight === run) this.joinInFlight = null;
    };
    void run.then(clearJoin, clearJoin);
    return run;
  }

  /** Sai apenas com a própria participação; o Host pode usar para deixar a chamada. */
  async leaveCall(): Promise<void> {
    this.assertOpen();
    const callId = this.joinedCallId ?? this.call?.id ?? null;
    if (!callId) return;
    this.error = null;
    this.setBusy("leave");
    let failure: unknown = null;
    try {
      const call = await this.api.leave(callId);
      this.setCallFromServer(call);
      this.autoJoinRequested = false;
      this.releaseJoinedSession({ stopMedia: true, emit: false });
    } catch (error) {
      failure = error;
      const errFailure = toFailure(error, "api");
      this.error = errFailure;
      if (TERMINAL_LEAVE_END_CODES.has(errFailure.code)) {
        this.autoJoinRequested = false;
        this.releaseJoinedSession({ stopMedia: true, emit: false });
      }
    } finally {
      this.finishBusy("leave");
    }
    if (failure) throw failure;
  }

  /** Encerra para todos (Host/Owner atual ou participante autorizado pelo servidor). */
  async endCall(): Promise<void> {
    this.assertOpen();
    const callId = this.joinedCallId ?? this.call?.id ?? null;
    if (!callId) return;
    this.error = null;
    this.setBusy("end");
    let failure: unknown = null;
    try {
      const call = await this.api.end(callId);
      this.setCallFromServer(call);
      this.autoJoinRequested = false;
      this.releaseJoinedSession({ stopMedia: true, emit: false });
    } catch (error) {
      failure = error;
      const errFailure = toFailure(error, "api");
      this.error = errFailure;
      if (TERMINAL_LEAVE_END_CODES.has(errFailure.code)) {
        this.autoJoinRequested = false;
        this.releaseJoinedSession({ stopMedia: true, emit: false });
      }
    } finally {
      this.finishBusy("end");
    }
    if (failure) throw failure;
  }

  /**
   * Solta a mídia/malha DESTA janela sem chamar leave/end no servidor. É o
   * release explícito do handoff para outra janela do mesmo navegador: para o
   * heartbeat, desarma o auto-join e fecha transporte/tracks, mas mantém o
   * polling do estado da chamada para a UI acompanhar o que a outra janela faz.
   */
  suspendLocalParticipation(): void {
    this.assertOpen();
    this.autoJoinRequested = false;
    this.stopHeartbeat();
    const closing = this.releaseJoinedSession({ stopMedia: true, emit: false });
    void closing?.catch(() => undefined);
    this.emit();
  }

  async inviteGuest(userId: string): Promise<SupportCallDto> {
    this.assertOpen();
    const callId = this.call?.id;
    if (!callId) throw new SupportCallSessionError("call_required", "Não há chamada para convidar.");
    this.error = null;
    this.setBusy("invite");
    try {
      const call = await this.api.inviteGuest(callId, userId);
      this.setCallFromServer(call);
      await this.syncMeshRosterIfJoined();
      this.emit();
      return call;
    } catch (error) {
      this.error = toFailure(error, "api");
      this.emit();
      throw error;
    } finally {
      this.finishBusy("invite");
    }
  }

  /** Recria a própria malha e pega nova geração/lease/NATS. Usa o mesmo fluxo de join. */
  reconnect(): Promise<void> {
    const callId = this.joinedCallId ?? this.call?.id;
    if (!callId) {
      return Promise.reject(new SupportCallSessionError("call_required", "Não há chamada para reconectar."));
    }
    return this.joinCall(callId);
  }

  restartPeer(peerId: string): Promise<void> {
    this.assertOpen();
    if (!this.mesh) {
      return Promise.reject(new SupportCallSessionError("not_joined", "A chamada ainda não foi conectada."));
    }
    return this.mesh.restartPeer(peerId).catch((error: unknown) => {
      this.error = toFailure(error, "signaling");
      this.emit();
      throw error;
    });
  }

  /** Envia um heartbeat agora; o timer periódico usa o mesmo caminho. */
  async heartbeat(): Promise<void> {
    if (this.heartbeatInFlight || this.disposed || this.leaseRenewalInFlight || this.joinInFlight) return;
    const callId = this.joinedCallId;
    const generation = this.leaseGeneration;
    const epoch = this.sessionEpoch;
    if (!callId || generation === null) return;
    this.heartbeatInFlight = true;
    try {
      const lease = await this.api.heartbeat(callId, generation);
      if (this.disposed || epoch !== this.sessionEpoch || generation !== this.leaseGeneration) return;
      // Um join concorrente está mudando lease/geração; deixa a resposta do
      // join (ou o próximo tick) atualizar o snapshot.
      if (this.leaseRenewalInFlight || this.joinInFlight) return;
      this.applyLease(lease);
      if (this.error?.source === "heartbeat") this.error = null;
      this.emit();
    } catch (error) {
      if (this.disposed || epoch !== this.sessionEpoch || generation !== this.leaseGeneration) return;
      // Um join concorrente pode ter incrementado a geração no servidor sem
      // que a resposta local tenha chegado ainda; não classificar como fatal.
      if (this.leaseRenewalInFlight || this.joinInFlight) return;
      const failure = toFailure(error, "heartbeat");
      if (FATAL_LEASE_CODES.has(failure.code) || (this.leaseExpiresAtMs !== null && Date.now() >= this.leaseExpiresAtMs)) {
        this.loseLease(failure);
      } else {
        this.error = failure;
        this.emit();
      }
    } finally {
      this.heartbeatInFlight = false;
    }
  }

  setAudioMuted(muted: boolean): void {
    this.assertOpen();
    this.audioMuted = Boolean(muted);
    if (this.audioTrack) this.audioTrack.enabled = !this.audioMuted;
    this.mesh?.setAudioMuted(this.audioMuted);
    this.emit();
  }

  setVideoMuted(muted: boolean): void {
    this.assertOpen();
    this.videoMuted = Boolean(muted);
    if (this.videoTrack) this.videoTrack.enabled = !this.videoMuted;
    this.mesh?.setVideoMuted(this.videoMuted);
    this.emit();
  }

  /** Liga a câmera por ação explícita; a track é anexada via replaceTrack, sem renegociar. */
  async enableCamera(deviceId?: string | null): Promise<void> {
    this.assertOpen();
    if (deviceId !== undefined) this.videoDeviceId = deviceId;
    if (isLiveTrack(this.videoTrack)) return;
    if (!this.joinedCallId || !this.mesh) {
      throw new SupportCallSessionError("not_joined", "Entre na chamada antes de ligar a câmera.");
    }
    const epoch = this.sessionEpoch;
    this.error = null;
    this.setBusy("video");
    let acquired: MediaStreamTrack | null = null;
    try {
      acquired = await this.media.acquireVideo(this.videoDeviceId);
      if (this.disposed || epoch !== this.sessionEpoch || !this.mesh) {
        stopTrack(acquired);
        return;
      }
      acquired.enabled = !this.videoMuted;
      await this.mesh.setLocalVideoTrack(acquired);
      if (this.disposed || epoch !== this.sessionEpoch) {
        stopTrack(acquired);
        return;
      }
      this.videoTrack = acquired;
      this.localVideoStream = createLocalPreviewStream(acquired);
      this.emit();
    } catch (error) {
      stopTrack(acquired);
      if (!this.disposed && epoch === this.sessionEpoch) {
        this.error = toFailure(error, "media");
        this.emit();
      }
      throw error;
    } finally {
      this.finishBusy("video");
    }
  }

  /**
   * Desliga a câmera e para a track (o LED apaga); o áudio continua.
   *
   * A track é parada e o preview é solto ANTES de esperar o replaceTrack(null)
   * em todos os peers: se a malha demorar ou o replaceTrack falhar, o hardware
   * já foi liberado e a UI não fica presa com a câmera 'ligada'. O estado mesh
   * é reconciliado pelo próprio mesh; ao religar, ele troca a track novamente.
   */
  async disableCamera(): Promise<void> {
    this.assertOpen();
    const track = this.videoTrack;
    if (!track) return;
    const epoch = this.sessionEpoch;
    this.error = null;
    this.setBusy("video");
    this.videoTrack = null;
    this.localVideoStream = null;
    stopTrack(track);
    this.emit();
    try {
      if (this.mesh) await this.mesh.setLocalVideoTrack(null);
      if (this.disposed || epoch !== this.sessionEpoch) return;
    } catch (error) {
      if (!this.disposed && epoch === this.sessionEpoch) {
        this.error = toFailure(error, "media");
        this.emit();
      }
      throw error;
    } finally {
      this.finishBusy("video");
    }
  }

  /** Troca o microfone, mantendo a chamada; se o dispositivo falhar, a track antiga permanece. */
  async setAudioDevice(deviceId: string | null): Promise<void> {
    this.assertOpen();
    this.audioDeviceId = deviceId;
    if (!isLiveTrack(this.audioTrack)) return;
    const epoch = this.sessionEpoch;
    this.error = null;
    this.setBusy("audio");
    let acquired: MediaStreamTrack | null = null;
    try {
      acquired = await this.media.acquireAudio(deviceId);
      if (this.disposed || epoch !== this.sessionEpoch) {
        stopTrack(acquired);
        return;
      }
      acquired.enabled = !this.audioMuted;
      if (this.mesh) await this.mesh.setLocalAudioTrack(acquired);
      if (this.disposed || epoch !== this.sessionEpoch) {
        stopTrack(acquired);
        return;
      }
      const previous = this.audioTrack;
      this.audioTrack = acquired;
      stopTrack(previous);
      this.emit();
    } catch (error) {
      stopTrack(acquired);
      if (!this.disposed && epoch === this.sessionEpoch) {
        this.error = toFailure(error, "media");
        this.emit();
      }
      throw error;
    } finally {
      this.finishBusy("audio");
    }
  }

  async setVideoDevice(deviceId: string | null): Promise<void> {
    this.assertOpen();
    this.videoDeviceId = deviceId;
    if (!isLiveTrack(this.videoTrack)) return;
    const epoch = this.sessionEpoch;
    this.error = null;
    this.setBusy("video");
    let acquired: MediaStreamTrack | null = null;
    try {
      acquired = await this.media.acquireVideo(deviceId);
      if (this.disposed || epoch !== this.sessionEpoch) {
        stopTrack(acquired);
        return;
      }
      acquired.enabled = !this.videoMuted;
      if (this.mesh) await this.mesh.setLocalVideoTrack(acquired);
      if (this.disposed || epoch !== this.sessionEpoch) {
        stopTrack(acquired);
        return;
      }
      const previous = this.videoTrack;
      this.videoTrack = acquired;
      this.localVideoStream = createLocalPreviewStream(acquired);
      stopTrack(previous);
      this.emit();
    } catch (error) {
      stopTrack(acquired);
      if (!this.disposed && epoch === this.sessionEpoch) {
        this.error = toFailure(error, "media");
        this.emit();
      }
      throw error;
    } finally {
      this.finishBusy("video");
    }
  }

  async dispose(): Promise<void> {
    if (this.disposed) return;
    this.polling = false;
    this.stopPolling();
    this.stopHeartbeat();
    this.autoJoinRequested = false;
    const closing = this.releaseJoinedSession({ stopMedia: true, emit: false });
    this.disposed = true;
    this.listeners.clear();
    this.snapshot = this.buildSnapshot();
    if (closing) await closing;
  }

  private assertOpen(): void {
    if (this.disposed) throw new SupportCallSessionError("disposed", "A sessão de chamada foi encerrada.");
  }

  private setBusy(busy: SupportCallBusy): void {
    this.busy = busy;
    this.emit();
  }

  private finishBusy(busy: SupportCallBusy): void {
    if (this.busy === busy) {
      this.busy = null;
      this.emit();
    }
  }

  private emit(): void {
    this.snapshot = this.buildSnapshot();
    if (this.disposed) return;
    for (const listener of [...this.listeners]) {
      try {
        listener();
      } catch {
        // Um assinante não pode interromper o ciclo de vida da sessão.
      }
    }
  }

  private phase(): SupportCallPhase {
    if (!this.call) return "idle";
    if (this.call.status === "Ringing") return "ringing";
    if (this.call.status === "Active") return "active";
    return "ended";
  }

  private connection(): SupportCallConnection {
    if (!this.localParticipantId || this.leaseGeneration === null || !this.joinedCallId) {
      return "not_joined";
    }
    if (!this.mesh || !this.meshState) return "joining";
    switch (this.meshState.phase) {
      case "connected":
        // A malha só sai de idle quando existe ao menos um peer conectado.
        // Exigir o peer evita um falso 'connected' em snapshots sintéticos.
        return this.meshState.peers.some((peer) => peer.connectionState === "connected")
          ? "connected"
          : "joining";
      case "idle":
        // Após o join (transporte já conectado) a malha começa idle, à espera
        // do primeiro ready. Ela ainda não está conectada.
        return "joining";
      case "degraded":
        return "degraded";
      case "failed":
        return "failed";
      case "closed":
        return "not_joined";
      default:
        return "joining";
    }
  }

  private findParticipantById(participantId: string | null): SupportCallParticipantDto | null {
    if (!participantId || !this.call) return null;
    return this.call.participants.find((participant) => participant.id === participantId) ?? null;
  }

  private findParticipantByKey(key: string): SupportCallParticipantDto | null {
    if (!this.call) return null;
    return this.call.participants.find((participant) => normalizeId(participant.id) === key) ?? null;
  }

  private findMe(): SupportCallParticipantDto | null {
    const local = this.findParticipantById(this.localParticipantId);
    if (local) return local;
    if (!this.call || !this.currentUserId) return null;
    const key = this.currentUserId.toLowerCase();
    return (
      this.call.participants.find(
        (participant) => participant.userId?.toLowerCase() === key,
      ) ?? null
    );
  }

  private buildSnapshot(): SupportCallSessionState {
    const me = this.findMe();
    const joined = this.localParticipantId !== null && this.leaseGeneration !== null;
    const canJoin =
      this.phase() === "active" &&
      !this.joinedCallId &&
      me !== null &&
      (me.role === "Host" || me.role === "Guest") &&
      (me.status === "Active" || me.status === "Invited");

    return {
      sessionId: this.sessionId,
      phase: this.phase(),
      connection: this.connection(),
      transport: this.transportState,
      call: this.call,
      capabilities: this.capabilities,
      me,
      local:
        joined && this.leaseExpiresAt
          ? {
              participantId: this.localParticipantId as string,
              role: me?.role ?? this.localRole ?? "Guest",
              generation: this.leaseGeneration as number,
              leaseExpiresAt: this.leaseExpiresAt,
            }
          : null,
      mesh: this.meshState,
      media: {
        audioMuted: this.audioMuted,
        videoMuted: this.videoMuted,
        hasAudioTrack: isLiveTrack(this.audioTrack),
        hasVideoTrack: isLiveTrack(this.videoTrack),
        audioDeviceId: this.audioDeviceId,
        videoDeviceId: this.videoDeviceId,
      },
      localVideoStream: isLiveTrack(this.videoTrack) ? this.localVideoStream : null,
      canJoin,
      busy: this.busy,
      error: this.error,
    };
  }

  private ensurePollTimer(): void {
    if (this.disposed || this.pollTimer || !this.polling || this.pollIntervalMs <= 0) return;
    this.pollTimer = setInterval(() => {
      void this.refresh().catch(() => undefined);
    }, this.pollIntervalMs);
  }

  private stopHeartbeat(): void {
    if (this.heartbeatTimer) {
      clearInterval(this.heartbeatTimer);
      this.heartbeatTimer = null;
    }
  }

  private startHeartbeat(epoch: number): void {
    this.stopHeartbeat();
    if (this.heartbeatIntervalMs <= 0) return;
    this.heartbeatTimer = setInterval(() => {
      if (epoch === this.sessionEpoch) void this.heartbeat();
    }, this.heartbeatIntervalMs);
  }

  private async performRefresh(): Promise<SupportCallSessionState> {
    try {
      const state = await this.api.current(this.sessionId);
      if (this.disposed) return this.snapshot;
      // O gate vem do servidor; não inferimos disponibilidade pelo estado local.
      this.capabilities = state.capabilities ?? null;
      this.setCallFromServer(state.hasCall ? state.call ?? null : null);
      await this.syncMeshRosterIfJoined();
      this.maybeAutoJoin();
      this.emit();
      return this.snapshot;
    } catch (error) {
      if (!this.disposed) {
        // Gate antigo não pode continuar dizendo 'WebRTC pronto' enquanto o
        // current está falhando. Volta ao estado desconhecido; o próximo
        // refresh bem-sucedido restaura as capabilities do servidor.
        this.capabilities = null;
        this.error = toFailure(error, "api");
        this.emit();
      }
      throw error;
    }
  }

  private setCallFromServer(call: SupportCallDto | null): void {
    this.call = call;
    const isTerminal = call === null || TERMINAL_CALL_STATUSES.has(call.status);
    if (isTerminal) {
      this.autoJoinRequested = false;
      if (this.joinedCallId || this.localParticipantId || this.audioTrack || this.videoTrack) {
        this.releaseJoinedSession({ stopMedia: true, emit: false });
      }
      return;
    }

    if (call.status !== "Active") {
      if (this.joinedCallId) this.releaseJoinedSession({ stopMedia: true, emit: false });
      return;
    }

    if (this.joinedCallId && (call.id !== this.joinedCallId || !this.isLocalParticipantActive())) {
      this.autoJoinRequested = false;
      this.releaseJoinedSession({ stopMedia: true, emit: false });
    }
  }

  private isLocalParticipantActive(): boolean {
    const participant = this.findParticipantById(this.localParticipantId);
    return participant !== null && participant.status === "Active";
  }

  private maybeAutoJoin(): void {
    if (
      this.disposed ||
      !this.autoJoinRequested ||
      this.joinedCallId !== null ||
      this.joinInFlight !== null ||
      this.call?.status !== "Active"
    ) {
      return;
    }
    const callId = this.call.id;
    void Promise.resolve()
      .then(() => this.joinCall(callId))
      .then(() => {
        this.autoJoinRequested = false;
      })
      .catch(() => {
        this.autoJoinRequested = false;
      });
  }

  private async performStartCall(): Promise<SupportCallDto> {
    this.error = null;
    this.busy = "start";
    this.emit();
    const hadAudio = isLiveTrack(this.audioTrack);
    try {
      await this.ensureAudioTrack();
      const call = await this.api.start(this.sessionId);
      if (this.disposed) return call;
      this.setCallFromServer(call);
      this.autoJoinRequested = call.status === "Active" ? this.joinedCallId !== call.id : call.status === "Ringing";
      this.polling = true;
      this.ensurePollTimer();
      this.emit();
      return call;
    } catch (error) {
      if (!hadAudio && !this.joinedCallId) this.releaseMediaTracks();
      this.error = toFailure(error, "api");
      throw error;
    } finally {
      if (this.busy === "start") this.busy = null;
      this.emit();
    }
  }

  private async performJoin(callId: string): Promise<void> {
    const epoch = this.sessionEpoch;
    this.error = null;
    this.busy = "join";
    this.emit();
    const hadAudio = isLiveTrack(this.audioTrack);
    // O join incrementa a geração no servidor. Um heartbeat em voo com a
    // geração antiga não pode derrubar a sessão que está sendo retomada.
    const wasJoined = this.joinedCallId !== null;
    this.stopHeartbeat();
    let activating = false;
    try {
      await this.ensureAudioTrack(epoch);
      if (this.disposed || epoch !== this.sessionEpoch) return;
      const join = await this.runJoinExclusive(() => this.api.join(callId));
      if (this.disposed || epoch !== this.sessionEpoch) return;
      activating = true;
      await this.activateJoinedSession(join);
      this.autoJoinRequested = false;
    } catch (error) {
      if (!activating && (this.disposed || epoch !== this.sessionEpoch)) {
        return;
      }
      this.autoJoinRequested = false;
      this.error = toFailure(error, "api");
      if (!this.joinedCallId) {
        if (!hadAudio) this.releaseMediaTracks();
        this.releaseJoinedSession({ stopMedia: true, emit: false });
      }
      throw error;
    } finally {
      if (!this.disposed && wasJoined && this.joinedCallId !== null && !this.heartbeatTimer) {
        this.startHeartbeat(this.sessionEpoch);
      }
      if (this.busy === "join") this.busy = null;
      this.emit();
    }
  }

  private async ensureAudioTrack(expectedEpoch?: number): Promise<MediaStreamTrack> {
    if (isLiveTrack(this.audioTrack)) {
      this.audioTrack.enabled = !this.audioMuted;
      return this.audioTrack;
    }
    if (this.audioTrack) stopTrack(this.audioTrack);
    const track = await this.media.acquireAudio(this.audioDeviceId);
    if (this.disposed || (expectedEpoch !== undefined && expectedEpoch !== this.sessionEpoch)) {
      stopTrack(track);
      throw new SupportCallSessionError("disposed", "A sessão de chamada foi encerrada.");
    }
    track.enabled = !this.audioMuted;
    this.audioTrack = track;
    this.emit();
    return track;
  }

  private runJoinExclusive<T>(operation: () => Promise<T>): Promise<T> {
    const run = this.joinQueue.then(operation, operation);
    this.joinQueue = run.then(
      () => undefined,
      () => undefined,
    );
    return run;
  }

  private async activateJoinedSession(join: SupportCallJoinDto): Promise<void> {
    this.releaseJoinedSession({ stopMedia: false, emit: false });
    const epoch = this.sessionEpoch;
    this.localParticipantId = join.participantId;
    this.localRole = join.role;
    this.leaseGeneration = join.generation;
    this.leaseExpiresAt = join.leaseExpiresAt;
    this.leaseExpiresAtMs = Date.parse(join.leaseExpiresAt);
    this.joinedCallId = join.callId;
    this.call = join.call;
    this.inboundSubject = join.signal.inboundSubject;
    this.outboundSubject = join.signal.outboundSubject;
    this.transportState = "connecting";
    this.meshInstanceId =
      typeof crypto !== "undefined" && typeof crypto.randomUUID === "function"
        ? crypto.randomUUID()
        : `${join.generation}-${epoch}-${Math.random().toString(36).slice(2, 10)}`;
    this.peerReadyAt.clear();
    this.peerReadyInstance.clear();
    this.peerSetup.clear();
    this.meshState = null;
    this.emit();

    try {
      const meshOptions: SupportCallMeshOptions = {
        selfId: join.participantId,
        rtcConfiguration: toIceConfiguration(join.iceServers),
        manageLocalTracks: false,
        sendSignal: (toPeerId, signal) => {
          if (epoch !== this.sessionEpoch || this.disposed) return;
          void this.publishWire({ v: SUPPORT_CALL_WIRE_VERSION, type: "signal", to: toPeerId, signal }, epoch);
        },
        onRemoteStream: (peerId, stream) => {
          if (epoch !== this.sessionEpoch || this.disposed) return;
          this.options.onRemoteStream?.(peerId, stream);
        },
        onState: (state) => {
          if (epoch !== this.sessionEpoch || this.disposed) return;
          this.meshState = state;
          this.emit();
        },
      };
      const mesh = this.createMesh(meshOptions);
      this.mesh = mesh;
      this.meshState = mesh.getState();

      if (!this.inboundSubject || !this.outboundSubject) {
        throw new SupportCallSessionError("signaling_unavailable", "O join não trouxe os subjects de sinalização.");
      }

      let initialReadyPublished = false;
      const transport = this.createTransport({
        url: this.natsUrl,
        initialCredentials: join.signal,
        refreshCredentials: () => this.refreshLeaseCredentials(epoch),
        onStateChange: (state) => {
          if (epoch !== this.sessionEpoch || this.disposed) return;
          const previous = this.transportState;
          this.transportState = state;
          this.emit();
          if (
            initialReadyPublished &&
            state === "connected" &&
            previous !== "connected" &&
            this.joinedCallId &&
            this.mesh
          ) {
            void this.publishWire(
              {
                v: SUPPORT_CALL_WIRE_VERSION,
                type: "ready",
                to: "*",
                ...(this.meshInstanceId ? { instanceId: this.meshInstanceId } : {}),
              },
              epoch,
            );
          }
        },
      });
      this.transport = transport;
      await transport.connect();
      if (epoch !== this.sessionEpoch || this.disposed) return;
      await transport.subscribe(this.inboundSubject, (message) => {
        if (epoch !== this.sessionEpoch || this.disposed) return;
        this.enqueueIncomingMessage(message, epoch);
      });
      if (epoch !== this.sessionEpoch || this.disposed) return;
      this.transportState = "connected";

      if (this.audioTrack) await mesh.setLocalAudioTrack(this.audioTrack);
      if (epoch !== this.sessionEpoch || this.disposed) return;
      if (this.videoTrack) await mesh.setLocalVideoTrack(this.videoTrack);
      if (epoch !== this.sessionEpoch || this.disposed) return;
      mesh.setAudioMuted(this.audioMuted);
      mesh.setVideoMuted(this.videoMuted);

      this.meshState = mesh.getState();
      await this.syncMeshRoster(epoch);
      if (epoch !== this.sessionEpoch || this.disposed) return;
      await this.publishWire(
        {
          v: SUPPORT_CALL_WIRE_VERSION,
          type: "ready",
          to: "*",
          ...(this.meshInstanceId ? { instanceId: this.meshInstanceId } : {}),
        },
        epoch,
      );
      initialReadyPublished = true;
      this.startHeartbeat(epoch);
      this.polling = true;
      this.ensurePollTimer();
      this.emit();
    } catch (error) {
      if (epoch === this.sessionEpoch && !this.disposed) {
        this.releaseJoinedSession({ stopMedia: false, emit: false });
      }
      throw error;
    }
  }

  private async refreshLeaseCredentials(epoch: number): Promise<SupportCallSignalCredentialsDto> {
    const callId = this.joinedCallId;
    if (this.disposed || epoch !== this.sessionEpoch || !callId) {
      throw new SupportCallSessionError("not_joined", "A sessão não está mais conectada à chamada.");
    }
    this.stopHeartbeat();
    this.leaseRenewalInFlight = true;
    try {
      const join = await this.runJoinExclusive(() => this.api.join(callId));
      if (this.disposed || epoch !== this.sessionEpoch) {
        throw new SupportCallSessionError("disposed", "A sessão de chamada foi encerrada.");
      }
      const previousInbound = this.inboundSubject;
      this.leaseGeneration = join.generation;
      this.leaseExpiresAt = join.leaseExpiresAt;
      this.leaseExpiresAtMs = Date.parse(join.leaseExpiresAt);
      this.localRole = join.role;
      this.call = join.call;
      this.inboundSubject = join.signal.inboundSubject;
      this.outboundSubject = join.signal.outboundSubject;
      if (this.transport && this.inboundSubject && this.inboundSubject !== previousInbound) {
        await this.transport.subscribe(this.inboundSubject, (message) => {
          if (epoch !== this.sessionEpoch || this.disposed) return;
          this.enqueueIncomingMessage(message, epoch);
        });
        if (this.disposed || epoch !== this.sessionEpoch) {
          throw new SupportCallSessionError("disposed", "A sessão de chamada foi encerrada.");
        }
      }
      this.emit();
      void this.syncMeshRosterIfJoined().catch((error: unknown) => {
        if (epoch === this.sessionEpoch && !this.disposed) {
          this.error = toFailure(error, "signaling");
          this.emit();
        }
      });
      this.startHeartbeat(epoch);
      return join.signal;
    } catch (error) {
      if (!this.disposed && epoch === this.sessionEpoch && this.joinedCallId) {
        this.startHeartbeat(epoch);
      }
      if (epoch === this.sessionEpoch && !this.disposed) {
        const failure = toFailure(error, "signaling");
        if (FATAL_LEASE_CODES.has(failure.code)) this.loseLease(failure);
      }
      throw error;
    } finally {
      this.leaseRenewalInFlight = false;
    }
  }

  private applyLease(lease: SupportCallLeaseDto): void {
    this.leaseGeneration = lease.generation;
    this.leaseExpiresAt = lease.leaseExpiresAt;
    this.leaseExpiresAtMs = Date.parse(lease.leaseExpiresAt);
  }

  private loseLease(failure: SupportCallFailure): void {
    this.autoJoinRequested = false;
    this.releaseJoinedSession({ stopMedia: true, emit: false });
    this.error = { ...failure, source: "heartbeat", recoverable: false };
    this.emit();
  }

  private async publishWire(message: SupportCallWireMessage, epoch: number): Promise<boolean> {
    const transport = this.transport;
    const outbound = this.outboundSubject;
    if (this.disposed || epoch !== this.sessionEpoch || !transport || !outbound) return false;
    try {
      await transport.publish(outbound, serializeSupportCallWireMessage(message));
      return true;
    } catch (error) {
      if (epoch === this.sessionEpoch && !this.disposed) {
        this.error = toFailure(error, "signaling");
        this.emit();
      }
      return false;
    }
  }

  private enqueueIncomingMessage(message: SupportCallNatsMessage, epoch: number): void {
    const run = this.incomingQueue.then(() => this.processTransportMessage(message, epoch));
    this.incomingQueue = run.then(
      () => undefined,
      () => undefined,
    );
    void run.catch((error: unknown) => {
      if (epoch === this.sessionEpoch && !this.disposed) {
        this.error = toFailure(error, "signaling");
        this.emit();
      }
    });
  }

  private async processTransportMessage(message: SupportCallNatsMessage, epoch: number): Promise<void> {
    if (
      this.disposed ||
      epoch !== this.sessionEpoch ||
      !this.joinedCallId ||
      !this.mesh ||
      !this.inboundSubject
    ) {
      return;
    }

    const senderKey = supportCallSenderKeyFromSubject(this.inboundSubject, message.subject);
    if (!senderKey) return;
    const selfParticipant = this.findParticipantById(this.localParticipantId);
    if (senderKey === normalizeId(this.localParticipantId) || (selfParticipant && senderKey === normalizeId(selfParticipant.id))) {
      return;
    }

    let wire: SupportCallWireMessage | null;
    try {
      wire = parseSupportCallWireMessage(new TextDecoder().decode(message.data));
    } catch {
      return;
    }
    if (!wire) return;

    const selfKey = normalizeId(this.localParticipantId);
    if (wire.to !== "*" && normalizeId(wire.to) !== selfKey) return;

    let sender = this.findParticipantByKey(senderKey);
    if (!sender || sender.status !== "Active") {
      if (wire.type === "ready" || (wire.type === "signal" && wire.signal.kind === "offer")) {
        try {
          await this.refresh();
        } catch {
          return;
        }
        if (this.disposed || epoch !== this.sessionEpoch) return;
        sender = this.findParticipantByKey(senderKey);
      }
    }
    if (!sender || sender.status !== "Active") return;

    if (wire.type === "ready") {
      await this.handlePeerReady(sender, wire.to === "*", epoch, wire.instanceId);
      return;
    }

    if (wire.to === "*") return;
    await this.ensurePeerForIncomingSignal(sender, wire.signal, epoch);
  }

  private async ensurePeerForIncomingSignal(
    sender: SupportCallParticipantDto,
    signal: SupportCallMeshSignal,
    epoch: number,
  ): Promise<void> {
    if (epoch !== this.sessionEpoch || !this.mesh || this.disposed) return;
    if (!this.hasMeshPeer(sender.id)) {
      if (signal.kind !== "offer") return;
      await this.ensureAnswererPeer(sender.id, epoch);
      if (epoch !== this.sessionEpoch || !this.mesh || !this.hasMeshPeer(sender.id)) return;
    }
    await this.mesh.handleSignal(sender.id, signal);
  }

  private async handlePeerReady(
    sender: SupportCallParticipantDto,
    broadcast: boolean,
    epoch: number,
    instanceId?: string,
  ): Promise<void> {
    if (epoch !== this.sessionEpoch || !this.mesh || this.disposed) return;
    const key = normalizeId(sender.id);
    const now = Date.now();
    const previousAt = this.peerReadyAt.get(key);
    const previousInstance = this.peerReadyInstance.get(key);
    const isNewInstance =
      instanceId !== undefined &&
      previousInstance !== undefined &&
      instanceId !== previousInstance;
    const duplicate =
      !isNewInstance &&
      previousAt !== undefined &&
      (instanceId !== undefined && previousInstance === instanceId
        ? true
        : now - previousAt < this.readyDuplicateWindowMs);
    this.peerReadyAt.set(key, now);
    if (instanceId !== undefined) {
      this.peerReadyInstance.set(key, instanceId);
    }

    if (broadcast) {
      await this.publishWire(
        {
          v: SUPPORT_CALL_WIRE_VERSION,
          type: "ready",
          to: sender.id,
          ...(this.meshInstanceId ? { instanceId: this.meshInstanceId } : {}),
        },
        epoch,
      );
      if (epoch !== this.sessionEpoch || !this.mesh || this.disposed) return;
    }

    if (!duplicate && previousAt !== undefined && this.hasMeshPeer(sender.id)) {
      // Um novo anúncio com instância diferente ou depois da janela de duplicação
      // indica que a outra ponta recriou a mídia (rejoin/handoff/refresh). Refaz só este par.
      this.mesh.removePeer(sender.id);
    }

    await this.syncMeshRoster(epoch);
  }

  private async syncMeshRosterIfJoined(): Promise<void> {
    if (!this.joinedCallId || !this.mesh || this.call?.status !== "Active") return;
    await this.syncMeshRoster(this.sessionEpoch);
  }

  private shouldOfferTo(remoteParticipantId: string): boolean {
    if (!this.localParticipantId) return false;
    return normalizeId(this.localParticipantId) < normalizeId(remoteParticipantId);
  }

  private hasMeshPeer(participantId: string): boolean {
    if (!this.mesh) return false;
    return this.mesh.getState().peers.some((peer) => peer.peerId === participantId);
  }

  private async ensurePeerSetup(
    participantId: string,
    mode: "offer" | "expect",
    epoch: number,
  ): Promise<void> {
    if (epoch !== this.sessionEpoch || !this.mesh || this.disposed) return;
    if (this.hasMeshPeer(participantId)) return;
    const key = normalizeId(participantId);
    const existing = this.peerSetup.get(key);
    if (existing) {
      await existing;
      return;
    }
    const mesh = this.mesh;
    let task: Promise<void>;
    task = (mode === "offer" ? mesh.join([participantId]) : mesh.expectPeer(participantId)).finally(() => {
      if (this.peerSetup.get(key) === task) this.peerSetup.delete(key);
    });
    this.peerSetup.set(key, task);
    try {
      await task;
      if (epoch === this.sessionEpoch) this.meshState = this.mesh.getState();
    } catch (error) {
      if (epoch === this.sessionEpoch && !this.disposed) {
        this.error = toFailure(error, "signaling");
        this.emit();
      }
      throw error;
    }
  }

  private async ensureAnswererPeer(participantId: string, epoch: number): Promise<void> {
    await this.ensurePeerSetup(participantId, "expect", epoch);
  }

  private async syncMeshRoster(epoch: number): Promise<void> {
    if (epoch !== this.sessionEpoch || !this.mesh || this.disposed) return;
    if (this.call?.status !== "Active" || !this.localParticipantId) return;
    const activeRemote = this.call.participants.filter(
      (participant) =>
        participant.status === "Active" &&
        normalizeId(participant.id) !== normalizeId(this.localParticipantId),
    );
    const activeKeys = new Set(activeRemote.map((participant) => normalizeId(participant.id)));

    const meshStateNow = this.mesh.getState();
    for (const peer of meshStateNow.peers) {
      if (!activeKeys.has(normalizeId(peer.peerId))) {
        this.mesh.removePeer(peer.peerId);
        const peerKey = normalizeId(peer.peerId);
        this.peerReadyAt.delete(peerKey);
        this.peerReadyInstance.delete(peerKey);
      }
    }

    for (const participant of activeRemote) {
      if (this.hasMeshPeer(participant.id)) continue;
      if (this.shouldOfferTo(participant.id)) {
        if (!this.peerReadyAt.has(normalizeId(participant.id))) continue;
        await this.ensurePeerSetup(participant.id, "offer", epoch);
      } else {
        await this.ensurePeerSetup(participant.id, "expect", epoch);
      }
      if (epoch !== this.sessionEpoch || this.disposed) return;
    }
    if (epoch === this.sessionEpoch && this.mesh) {
      this.meshState = this.mesh.getState();
      this.emit();
    }
  }

  private releaseMediaTracks(): void {
    stopTrack(this.audioTrack);
    stopTrack(this.videoTrack);
    this.audioTrack = null;
    this.videoTrack = null;
    this.localVideoStream = null;
  }

  /** incrementa a época antes de fechar: callbacks atrasados da malha/rede antiga são ignorados. */
  private releaseJoinedSession(options: { stopMedia: boolean; emit: boolean }): Promise<void> | null {
    this.sessionEpoch += 1;
    this.stopHeartbeat();

    const mesh = this.mesh;
    this.mesh = null;
    this.meshState = null;
    if (mesh) {
      try {
        mesh.close();
      } catch {
        // a malha já pode estar fechada
      }
    }

    let closing: Promise<void> | null = null;
    const transport = this.transport;
    this.transport = null;
    if (transport) {
      try {
        closing = Promise.resolve(transport.close()).catch(() => undefined);
      } catch {
        closing = null;
      }
    }

    this.joinedCallId = null;
    this.localParticipantId = null;
    this.localRole = null;
    this.leaseGeneration = null;
    this.leaseExpiresAt = null;
    this.leaseExpiresAtMs = null;
    this.inboundSubject = null;
    this.outboundSubject = null;
    this.transportState = "disconnected";
    this.meshInstanceId = null;
    this.peerReadyAt.clear();
    this.peerReadyInstance.clear();
    this.peerSetup.clear();
    if (options.stopMedia) this.releaseMediaTracks();

    if (options.emit) this.emit();
    return closing;
  }
}
