import { afterEach, describe, expect, it, vi } from "vitest";
import {
  SupportCallApiError,
  type SupportCallDto,
  type SupportCallJoinDto,
  type SupportCallLeaseDto,
  type SupportCallParticipantDto,
  type SupportCallStateDto,
} from "@/api/support-calls";
import type { SupportCallMeshOptions, SupportCallMeshState } from "./meshTypes";
import {
  SupportCallSession,
  SupportCallSessionError,
  type SupportCallApiPort,
  type SupportCallMeshPort,
  type SupportCallNatsMessage,
  type SupportCallNatsTransport,
  type SupportCallTransportOptions,
} from "./index";
import { SupportCallMediaError, type SupportCallMediaAdapter } from "./supportCallMedia";
import { supportCallParticipantKey, type SupportCallWireMessage } from "./supportCallWire";
import { describeSupportCallIndicator } from "@/pages/tickets/SupportCallIndicator";

const SESSION_ID = "session-1";
const CALL_ID = "call-1";
const SELF_ID = "10000000-0000-0000-0000-000000000001";
const OTHER_ID = "20000000-0000-0000-0000-000000000002";
const ENDUSER_ID = "30000000-0000-0000-0000-000000000003";
const SELF_USER = "aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa";
const OTHER_USER = "bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb";
const SUBJECT_PREFIX = "tenant.c.site.s.agent.a.supportcall.call-1";
const INBOUND = SUBJECT_PREFIX + ".*.out";
const OUTBOUND = SUBJECT_PREFIX + "." + supportCallParticipantKey(SELF_ID) + ".out";

function futureIso(ms = 120_000): string {
  return new Date(Date.now() + ms).toISOString();
}

function participant(
  id: string,
  role: SupportCallParticipantDto["role"],
  status: SupportCallParticipantDto["status"] = "Active",
  userId: string | null = null,
): SupportCallParticipantDto {
  return {
    id,
    userId,
    agentId: role === "EndUser" ? "agent-1" : null,
    displayName: role === "EndUser" ? "Pessoa atendida" : id === SELF_ID ? "Ana" : "Bruno",
    role,
    status,
  };
}

function makeCall(overrides: Partial<SupportCallDto> = {}): SupportCallDto {
  return {
    id: CALL_ID,
    chatSessionId: SESSION_ID,
    ticketId: "ticket-1",
    agentId: "agent-1",
    status: "Active",
    version: 3,
    initiatedByUserId: SELF_USER,
    createdAt: futureIso(-30_000),
    ringExpiresAt: futureIso(45_000),
    acceptedAt: futureIso(-10_000),
    startedAt: futureIso(-10_000),
    endedAt: null,
    endReason: null,
    participants: [
      participant(SELF_ID, "Host", "Active", SELF_USER),
      participant(ENDUSER_ID, "EndUser", "Active"),
      participant(OTHER_ID, "Guest", "Active", OTHER_USER),
    ],
    ...overrides,
  };
}

function makeJoin(overrides: Partial<SupportCallJoinDto> = {}): SupportCallJoinDto {
  const call = overrides.call ?? makeCall();
  return {
    callId: call.id,
    participantId: SELF_ID,
    role: "Host",
    generation: 1,
    callVersion: call.version,
    leaseExpiresAt: futureIso(),
    iceServers: [{ urls: ["turns:turn.example:5349"], username: "turn-user", credential: "turn-secret" }],
    signal: {
      jwt: "support-call-jwt",
      nkeySeed: "SUPPORT-CALL-SEED",
      publicKey: "SUPPORT-CALL-PUBLIC",
      expiresAtUtc: futureIso(600_000),
      publishSubjects: [OUTBOUND],
      subscribeSubjects: [INBOUND],
      outboundSubject: OUTBOUND,
      inboundSubject: INBOUND,
    },
    call,
    ...overrides,
  };
}

function makeLease(generation = 1): SupportCallLeaseDto {
  return {
    callId: CALL_ID,
    participantId: SELF_ID,
    generation,
    callVersion: 4,
    leaseExpiresAt: futureIso(),
  };
}

interface TrackRig {
  state: { id: string; kind: "audio" | "video"; enabled: boolean; readyState: MediaStreamTrackState; stop: ReturnType<typeof vi.fn> };
  media: MediaStreamTrack;
}

function makeTrack(kind: "audio" | "video", id: string): TrackRig {
  const state = {
    id,
    kind,
    enabled: true,
    readyState: "live" as MediaStreamTrackState,
    stop: vi.fn(() => {
      state.readyState = "ended";
    }),
  };
  return { state, media: state as unknown as MediaStreamTrack };
}

function baseMeshState(selfId: string): SupportCallMeshState {
  return {
    selfId,
    phase: "idle",
    peers: [],
    localAudioMuted: false,
    localVideoMuted: false,
    hasLocalAudioTrack: false,
    hasLocalVideoTrack: false,
  };
}

class FakeMesh implements SupportCallMeshPort {
  state: SupportCallMeshState;
  closed = false;

  constructor(readonly options: SupportCallMeshOptions) {
    this.state = baseMeshState(options.selfId);
  }

  private emit(): void {
    this.options.onState?.(this.state);
  }

  private addPeer(peerId: string, role: "offerer" | "answerer", generation: number): void {
    if (this.state.peers.some((peer) => peer.peerId === peerId)) return;
    this.state = {
      ...this.state,
      phase: "connecting",
      peers: [
        ...this.state.peers,
        {
          peerId,
          role,
          generation,
          connectionState: "new",
          iceConnectionState: "new",
          hasRemoteAudio: false,
          hasRemoteVideo: false,
        },
      ],
    };
    this.emit();
  }

  getState = (): SupportCallMeshState => this.state;

  join = vi.fn(async (peerIds: readonly string[]) => {
    for (const peerId of peerIds) {
      this.addPeer(peerId, "offerer", 1);
      this.options.sendSignal(peerId, {
        kind: "offer",
        generation: 1,
        sdp: "fake-offer-" + peerId,
        iceRestart: false,
      });
    }
  });

  expectPeer = vi.fn(async (peerId: string) => {
    this.addPeer(peerId, "answerer", 0);
  });

  handleSignal = vi.fn(async (_peerId: string, _raw: unknown) => true);

  setLocalAudioTrack = vi.fn(async (track: MediaStreamTrack | null) => {
    this.state = { ...this.state, hasLocalAudioTrack: track !== null, localAudioMuted: track ? !track.enabled : this.state.localAudioMuted };
    this.emit();
  });

  setLocalVideoTrack = vi.fn(async (track: MediaStreamTrack | null) => {
    this.state = { ...this.state, hasLocalVideoTrack: track !== null, localVideoMuted: track ? !track.enabled : this.state.localVideoMuted };
    this.emit();
  });

  setAudioMuted = vi.fn((muted: boolean) => {
    this.state = { ...this.state, localAudioMuted: muted };
    this.emit();
  });

  setVideoMuted = vi.fn((muted: boolean) => {
    this.state = { ...this.state, localVideoMuted: muted };
    this.emit();
  });

  restartPeer = vi.fn(async (_peerId: string) => undefined);

  removePeer = vi.fn((peerId: string) => {
    this.state = {
      ...this.state,
      peers: this.state.peers.filter((peer) => peer.peerId !== peerId),
      phase: this.state.peers.length > 1 ? "connecting" : "idle",
    };
    this.emit();
  });

  close = vi.fn(() => {
    this.closed = true;
    this.state = { ...this.state, phase: "closed", peers: [] };
    this.emit();
  });

  markConnected(peerId: string): void {
    this.state = {
      ...this.state,
      phase: "connected",
      peers: this.state.peers.map((peer) =>
        peer.peerId === peerId ? { ...peer, connectionState: "connected", iceConnectionState: "connected" } : peer,
      ),
    };
    this.emit();
  }
}

class FakeTransport implements SupportCallNatsTransport {
  handler: ((message: SupportCallNatsMessage) => void) | null = null;
  subject: string | null = null;
  connected = false;
  closed = false;

  constructor(readonly options: SupportCallTransportOptions) {}

  connect = vi.fn(async () => {
    this.connected = true;
    this.options.onStateChange?.("connected");
  });

  subscribe = vi.fn(async (subject: string, handler: (message: SupportCallNatsMessage) => void) => {
    this.subject = subject;
    this.handler = handler;
  });

  publish = vi.fn(async (_subject: string, _payload: string) => undefined);

  close = vi.fn(async () => {
    this.closed = true;
    this.options.onStateChange?.("disconnected");
  });

  emit(participantId: string, message: SupportCallWireMessage): void {
    if (!this.handler) throw new Error("Transporte ainda não tem assinatura.");
    const subject = SUBJECT_PREFIX + "." + supportCallParticipantKey(participantId) + ".out";
    this.handler({ subject, data: new TextEncoder().encode(JSON.stringify(message)) });
  }
}

interface HarnessOptions {
  pollIntervalMs?: number;
  heartbeatIntervalMs?: number;
  readyDuplicateWindowMs?: number;
}

function createHarness(options: HarnessOptions = {}) {
  const api = {
    start: vi.fn(),
    current: vi.fn(),
    inviteGuest: vi.fn(),
    join: vi.fn(),
    heartbeat: vi.fn(),
    leave: vi.fn(),
    end: vi.fn(),
  };
  const audio = makeTrack("audio", "mic-1");
  const video = makeTrack("video", "cam-1");
  const media = {
    acquireAudio: vi.fn(async () => audio.media),
    acquireVideo: vi.fn(async () => video.media),
  };
  const meshes: FakeMesh[] = [];
  const transports: FakeTransport[] = [];
  const session = new SupportCallSession({
    sessionId: SESSION_ID,
    currentUserId: SELF_USER,
    api: api as unknown as SupportCallApiPort,
    media: media as unknown as SupportCallMediaAdapter,
    natsUrl: "wss://nats.example/nats/",
    pollIntervalMs: options.pollIntervalMs ?? 0,
    heartbeatIntervalMs: options.heartbeatIntervalMs ?? 0,
    readyDuplicateWindowMs: options.readyDuplicateWindowMs,
    createMesh: (meshOptions) => {
      const mesh = new FakeMesh(meshOptions);
      meshes.push(mesh);
      return mesh;
    },
    createTransport: (transportOptions) => {
      const transport = new FakeTransport(transportOptions);
      transports.push(transport);
      return transport;
    },
  });
  return { session, api, media, audio, video, meshes, transports };
}

function deferred<T>() {
  let resolve!: (value: T | PromiseLike<T>) => void;
  let reject!: (reason?: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

async function settle(): Promise<void> {
  for (let index = 0; index < 8; index += 1) await Promise.resolve();
  await new Promise((resolve) => setTimeout(resolve, 0));
  for (let index = 0; index < 4; index += 1) await Promise.resolve();
}

async function setupJoined(h: ReturnType<typeof createHarness>, join = makeJoin()) {
  h.api.join.mockResolvedValue(join);
  await h.session.joinCall(CALL_ID);
  await settle();
  const mesh = h.meshes.at(-1);
  const transport = h.transports.at(-1);
  if (!mesh || !transport) throw new Error("Malha/transporte não foram criados no teste.");
  return { mesh, transport, join };
}

function wireMessages(transport: FakeTransport): { subject: string; message: SupportCallWireMessage }[] {
  return transport.publish.mock.calls.map(([subject, payload]) => ({
    subject,
    message: JSON.parse(payload) as SupportCallWireMessage,
  }));
}

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe("SupportCallSession — estado, polling e início", () => {
  it("começa idle e o refresh identifica o usuário e a possibilidade de entrar", async () => {
    const h = createHarness();
    const listener = vi.fn();
    h.session.subscribe(listener);
    expect(h.session.getSnapshot()).toMatchObject({
      sessionId: SESSION_ID,
      phase: "idle",
      connection: "not_joined",
      canJoin: false,
      local: null,
      error: null,
    });

    h.api.current.mockResolvedValue({ hasCall: true, call: makeCall() });
    const state = await h.session.refresh();
    expect(state.phase).toBe("active");
    expect(state.me?.id).toBe(SELF_ID);
    expect(state.canJoin).toBe(true);
    expect(state.connection).toBe("not_joined");
    expect(h.api.current).toHaveBeenCalledWith(SESSION_ID);
    expect(listener).toHaveBeenCalled();

    listener.mockClear();
    h.session.subscribe(listener);
    expect(h.session.getSnapshot()).toBe(state);
    expect(listener).not.toHaveBeenCalled();
  });

  it("refreshAfterCurrent espera o in-flight antigo e traz a leitura nova com a chamada", async () => {
    const h = createHarness();
    const oldPoll = deferred<SupportCallStateDto>();
    const active = makeCall();
    h.api.current
      .mockReturnValueOnce(oldPoll.promise)
      .mockResolvedValueOnce({ hasCall: true, call: active });

    const stale = h.session.refresh();
    const after = h.session.refreshAfterCurrent();
    expect(h.api.current).toHaveBeenCalledTimes(1);

    // O poll começou ANTES do /start: responde sem chamada.
    oldPoll.resolve({ hasCall: false });
    expect((await stale).phase).toBe("idle");
    expect(h.api.current).toHaveBeenCalledTimes(1);

    const fresh = await after;
    expect(h.api.current).toHaveBeenCalledTimes(2);
    expect(fresh.phase).toBe("active");
    expect(fresh.call?.id).toBe(CALL_ID);
    expect(h.session.getSnapshot().phase).toBe("active");
  });

  it("vários refreshAfterCurrent no mesmo in-flight fazem uma única leitura adicional", async () => {
    const h = createHarness();
    const oldPoll = deferred<SupportCallStateDto>();
    h.api.current
      .mockReturnValueOnce(oldPoll.promise)
      .mockResolvedValueOnce({ hasCall: true, call: makeCall() });

    const stale = h.session.refresh();
    const after = [
      h.session.refreshAfterCurrent(),
      h.session.refreshAfterCurrent(),
      h.session.refreshAfterCurrent(),
    ];
    oldPoll.resolve({ hasCall: false });
    await stale;
    const states = await Promise.all(after);

    expect(h.api.current).toHaveBeenCalledTimes(2);
    expect(states.every((state) => state.phase === "active")).toBe(true);
  });

  it("refreshAfterCurrent ainda faz a leitura nova quando o in-flight falha", async () => {
    const h = createHarness();
    const oldPoll = deferred<SupportCallStateDto>();
    h.api.current
      .mockReturnValueOnce(oldPoll.promise)
      .mockResolvedValueOnce({ hasCall: true, call: makeCall() });

    const stale = h.session.refresh();
    const after = h.session.refreshAfterCurrent();
    oldPoll.reject(new Error("falha antiga"));
    await expect(stale).rejects.toThrow("falha antiga");
    const fresh = await after;

    expect(h.api.current).toHaveBeenCalledTimes(2);
    expect(fresh.phase).toBe("active");
  });

  it("refresh comum continua coalescendo no mesmo in-flight (sem leitura extra)", async () => {
    const h = createHarness();
    const pending = deferred<SupportCallStateDto>();
    h.api.current.mockReturnValueOnce(pending.promise);
    const first = h.session.refresh();
    const second = h.session.refresh();
    expect(second).toBe(first);
    expect(h.api.current).toHaveBeenCalledTimes(1);
    pending.resolve({ hasCall: false });
    await Promise.all([first, second]);
    expect(h.api.current).toHaveBeenCalledTimes(1);
  });

  it("propaga capabilities do GET current inclusive sem chamada e tolera API antiga", async () => {
    const h = createHarness();
    const available = {
      webRtcEnabled: true,
      callsEnabled: true,
      emergencyDisabled: false,
      callAvailable: true,
      callUnavailableReason: "available",
      webRtcSource: "Global",
      callsSource: "Client",
    };
    h.api.current.mockResolvedValueOnce({ hasCall: false, capabilities: available });
    const idle = await h.session.refresh();
    expect(idle.phase).toBe("idle");
    expect(idle.capabilities).toEqual(available);

    const disabled = {
      ...available,
      callsEnabled: false,
      callAvailable: false,
      callUnavailableReason: "calls_disabled",
    };
    h.api.current.mockResolvedValueOnce({ hasCall: false, capabilities: disabled });
    expect((await h.session.refresh()).capabilities).toEqual(disabled);

    // Compatibilidade: uma API antiga sem capabilities não deve inventar gate.
    h.api.current.mockResolvedValueOnce({ hasCall: false });
    expect((await h.session.refresh()).capabilities).toBeNull();
  });

  it("falha no refresh invalida o gate antigo até o próximo sucesso", async () => {
    const h = createHarness();
    const available = {
      webRtcEnabled: true,
      callsEnabled: true,
      emergencyDisabled: false,
      callAvailable: true,
      callUnavailableReason: "available",
      webRtcSource: "Global",
      callsSource: "Client",
    };
    h.api.current.mockResolvedValueOnce({ hasCall: false, capabilities: available });
    await h.session.refresh();

    h.api.current.mockRejectedValueOnce(new Error("API fora do ar"));
    await expect(h.session.refresh()).rejects.toThrow("API fora do ar");
    const failed = h.session.getSnapshot();
    expect(failed.error?.source).toBe("api");
    expect(failed.capabilities).toBeNull();
    expect(describeSupportCallIndicator(failed)).toMatchObject({
      key: "capabilities-unavailable",
      label: "WebRTC indisponível",
    });

    h.api.current.mockResolvedValueOnce({ hasCall: false, capabilities: available });
    const restored = await h.session.refresh();
    expect(restored.capabilities).toEqual(available);
    expect(describeSupportCallIndicator(restored)?.key).toBe("ready");
  });

  it("startCall pede o microfone no gesto, fica em ringing e faz join automático após o aceite", async () => {
    const h = createHarness();
    const ringing = makeCall({ status: "Ringing", acceptedAt: null, startedAt: null, participants: [
      participant(SELF_ID, "Host", "Active", SELF_USER),
      participant(ENDUSER_ID, "EndUser", "Invited"),
    ] });
    h.api.start.mockResolvedValue(ringing);
    expect(await h.session.startCall()).toBe(ringing);
    expect(h.media.acquireAudio).toHaveBeenCalledTimes(1);
    expect(h.session.getSnapshot().phase).toBe("ringing");
    expect(h.session.getSnapshot().local).toBeNull();

    const active = makeCall({ participants: [
      participant(SELF_ID, "Host", "Active", SELF_USER),
      participant(ENDUSER_ID, "EndUser", "Active"),
    ] });
    h.api.current.mockResolvedValue({ hasCall: true, call: active });
    h.api.join.mockResolvedValue(makeJoin({ call: active }));
    await h.session.refresh();
    await settle();

    expect(h.api.join).toHaveBeenCalledWith(CALL_ID);
    expect(h.meshes).toHaveLength(1);
    expect(h.meshes[0].options.selfId).toBe(SELF_ID);
    expect(h.meshes[0].options.manageLocalTracks).toBe(false);
    expect(h.meshes[0].options.rtcConfiguration?.iceServers?.[0]?.urls).toEqual(["turns:turn.example:5349"]);
    expect(h.transports).toHaveLength(1);
    expect(h.transports[0].subject).toBe(INBOUND);
    expect(h.transports[0].options.initialCredentials.jwt).toBe("support-call-jwt");
    expect(h.transports[0].options.initialCredentials.nkeySeed).toBe("SUPPORT-CALL-SEED");
    expect(h.session.getSnapshot().mesh?.phase).toBe("idle");
    expect(h.session.getSnapshot().connection).toBe("joining");
    expect(h.session.getSnapshot().local).toMatchObject({ participantId: SELF_ID, generation: 1 });
    expect(h.meshes[0].setLocalAudioTrack).toHaveBeenCalledWith(h.audio.media);
    const ready = wireMessages(h.transports[0]).find(({ message }) => message.type === "ready");
    expect(ready?.message).toMatchObject({ v: 1, type: "ready", to: "*" });
    expect(ready?.message.type === "ready" && typeof ready.message.instanceId).toBe("string");
    expect(ready?.subject).toBe(OUTBOUND);
  });

  it("startCall não chama a API quando o microfone é negado e não deixa track vazando", async () => {
    const h = createHarness();
    h.media.acquireAudio.mockRejectedValueOnce(new SupportCallMediaError("media_denied", "Microfone negado."));

    await expect(h.session.startCall()).rejects.toBeInstanceOf(SupportCallMediaError);
    expect(h.api.start).not.toHaveBeenCalled();
    expect(h.session.getSnapshot().error).toMatchObject({ code: "media_denied", source: "media" });
    expect(h.audio.state.stop).not.toHaveBeenCalled();
  });

  it("polling busca imediatamente e repete no intervalo enquanto ativo", async () => {
    vi.useFakeTimers();
    const h = createHarness({ pollIntervalMs: 1_000 });
    h.api.current.mockResolvedValue({ hasCall: false });

    h.session.startPolling();
    await vi.advanceTimersByTimeAsync(0);
    expect(h.api.current).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(1_000);
    expect(h.api.current).toHaveBeenCalledTimes(2);
    h.session.stopPolling();
    await vi.advanceTimersByTimeAsync(5_000);
    expect(h.api.current).toHaveBeenCalledTimes(2);
    await h.session.dispose();
  });
});

describe("SupportCallSession — sinalização NATS scoped e malha", () => {
  it("snapshot real pós-join: mesh idle e transporte conectado não é WebRTC conectado", async () => {
    const h = createHarness();
    await setupJoined(h);
    const snapshot = h.session.getSnapshot();
    expect(snapshot.phase).toBe("active");
    expect(snapshot.local).not.toBeNull();
    expect(snapshot.transport).toBe("connected");
    expect(snapshot.mesh?.phase).toBe("idle");
    expect(snapshot.mesh?.peers).toEqual([]);
    expect(snapshot.connection).toBe("joining");

    const info = describeSupportCallIndicator(snapshot);
    expect(info?.key).toBe("joining");
    expect(info?.label).toBe("WebRTC conectando…");
    expect(info?.label).not.toBe("WebRTC conectado");
  });

  it("só oferta depois do ready do par (papel determinístico) e responde ao anúncio", async () => {
    const h = createHarness();
    const { mesh, transport } = await setupJoined(h);
    expect(mesh.join).not.toHaveBeenCalled();

    transport.emit(OTHER_ID, { v: 1, type: "ready", to: "*" });
    await settle();

    const wire = wireMessages(transport);
    expect(wire.some(({ message }) => message.type === "ready" && message.to === OTHER_ID)).toBe(true);
    expect(mesh.join).toHaveBeenCalledWith([OTHER_ID]);
    expect(wire.some(({ message }) => message.type === "signal" && message.to === OTHER_ID && message.signal.kind === "offer")).toBe(true);
  });

  it("ready duplicado não refaz o par; um anúncio novo depois da janela refaz só aquele peer", async () => {
    const now = vi.spyOn(Date, "now").mockReturnValue(1_000_000);
    const h = createHarness({ readyDuplicateWindowMs: 1_000 });
    const { mesh, transport } = await setupJoined(h);

    transport.emit(OTHER_ID, { v: 1, type: "ready", to: "*" });
    await settle();
    expect(mesh.join).toHaveBeenCalledTimes(1);
    expect(mesh.removePeer).not.toHaveBeenCalled();

    now.mockReturnValue(1_000_200);
    transport.emit(OTHER_ID, { v: 1, type: "ready", to: "*" });
    await settle();
    expect(mesh.removePeer).not.toHaveBeenCalled();
    expect(mesh.join).toHaveBeenCalledTimes(1);

    now.mockReturnValue(1_005_000);
    transport.emit(OTHER_ID, { v: 1, type: "ready", to: "*" });
    await settle();
    expect(mesh.removePeer).toHaveBeenCalledWith(OTHER_ID);
    expect(mesh.join).toHaveBeenCalledTimes(2);
  });

  it("entrega signal endereçado a mim pelo remetente do subject; ignora outro destinatário, eco e candidato sem peer", async () => {
    const h = createHarness();
    const { mesh, transport } = await setupJoined(h);

    transport.emit(OTHER_ID, {
      v: 1,
      type: "signal",
      to: "99999999-9999-9999-9999-999999999999",
      signal: { kind: "offer", generation: 1, sdp: "offer-other", iceRestart: false },
    });
    transport.emit(SELF_ID, {
      v: 1,
      type: "signal",
      to: SELF_ID,
      signal: { kind: "offer", generation: 1, sdp: "offer-self-echo", iceRestart: false },
    });
    transport.emit(OTHER_ID, {
      v: 1,
      type: "signal",
      to: SELF_ID,
      signal: { kind: "candidate", generation: 1, candidate: { candidate: "candidate:stray" } },
    });
    await settle();
    expect(mesh.handleSignal).not.toHaveBeenCalled();

    const offer = { kind: "offer" as const, generation: 1, sdp: "offer-from-other", iceRestart: false };
    transport.emit(OTHER_ID, { v: 1, type: "signal", to: SELF_ID, signal: offer });
    await settle();
    expect(mesh.expectPeer).toHaveBeenCalledWith(OTHER_ID);
    expect(mesh.handleSignal).toHaveBeenCalledWith(OTHER_ID, offer);
  });

  it("oferta de participante novo atualiza a roster antes de registrar o peer", async () => {
    const h = createHarness();
    const initial = makeCall({ participants: [
      participant(SELF_ID, "Host", "Active", SELF_USER),
      participant(ENDUSER_ID, "EndUser", "Active"),
    ] });
    await setupJoined(h, makeJoin({ call: initial }));
    const newId = "40000000-0000-0000-0000-000000000004";
    const refreshed = makeCall({ participants: [
      ...initial.participants,
      participant(newId, "Guest", "Active", "cccccccc-cccc-cccc-cccc-cccccccccccc"),
    ] });
    h.api.current.mockResolvedValue({ hasCall: true, call: refreshed });
    const mesh = h.meshes[0];

    h.transports[0].emit(newId, {
      v: 1,
      type: "signal",
      to: SELF_ID,
      signal: { kind: "offer", generation: 1, sdp: "offer-late", iceRestart: false },
    });
    await settle();

    expect(h.api.current).toHaveBeenCalledWith(SESSION_ID);
    expect(mesh.expectPeer).toHaveBeenCalledWith(newId);
    expect(mesh.handleSignal).toHaveBeenCalledWith(newId, expect.objectContaining({ kind: "offer" }));
  });
});

describe("SupportCallSession — mídia local, lease e cleanup", () => {
  it("mute é enabled=false; câmera é opt-in por replaceTrack; desligar para a track", async () => {
    const h = createHarness();
    const { mesh } = await setupJoined(h);
    expect(mesh.setLocalAudioTrack).toHaveBeenCalledWith(h.audio.media);

    h.session.setAudioMuted(true);
    expect(h.audio.state.enabled).toBe(false);
    expect(h.session.getSnapshot().media.audioMuted).toBe(true);
    expect(mesh.setAudioMuted).toHaveBeenCalledWith(true);
    expect(h.api.join).toHaveBeenCalledTimes(1);

    h.session.setAudioMuted(false);
    expect(h.audio.state.enabled).toBe(true);
    await h.session.enableCamera();
    expect(mesh.setLocalVideoTrack).toHaveBeenCalledWith(h.video.media);
    expect(h.session.getSnapshot().media.hasVideoTrack).toBe(true);
    h.session.setVideoMuted(true);
    expect(h.video.state.enabled).toBe(false);
    expect(mesh.setVideoMuted).toHaveBeenCalledWith(true);

    await h.session.disableCamera();
    expect(mesh.setLocalVideoTrack).toHaveBeenLastCalledWith(null);
    expect(h.video.state.stop).toHaveBeenCalledTimes(1);
    expect(h.session.getSnapshot().media.hasVideoTrack).toBe(false);
  });

  it("disableCamera para a track e limpa o preview antes de esperar a malha; depois permite religar", async () => {
    const h = createHarness();
    const { mesh } = await setupJoined(h);
    await h.session.enableCamera();
    expect(h.session.getSnapshot().media.hasVideoTrack).toBe(true);

    let releaseReplace!: () => void;
    mesh.setLocalVideoTrack.mockImplementationOnce(
      () => new Promise<void>((resolve) => { releaseReplace = resolve; }),
    );
    const disabling = h.session.disableCamera();
    // A liberação do hardware não espera o replaceTrack(null) dos peers.
    expect(h.video.state.stop).toHaveBeenCalledTimes(1);
    expect(h.session.getSnapshot().media.hasVideoTrack).toBe(false);
    expect(h.session.getSnapshot().localVideoStream).toBeNull();
    releaseReplace();
    await disabling;

    const next = makeTrack("video", "cam-2");
    h.media.acquireVideo.mockResolvedValueOnce(next.media);
    await h.session.enableCamera();
    expect(next.state.stop).not.toHaveBeenCalled();
    expect(h.session.getSnapshot().media.hasVideoTrack).toBe(true);
    expect(mesh.setLocalVideoTrack).toHaveBeenLastCalledWith(next.media);
  });

  it("disableCamera libera a câmera mesmo quando replaceTrack(null) falha", async () => {
    const h = createHarness();
    const { mesh } = await setupJoined(h);
    await h.session.enableCamera();
    mesh.setLocalVideoTrack.mockRejectedValueOnce(new Error("replaceTrack null falhou"));

    await expect(h.session.disableCamera()).rejects.toThrow("replaceTrack null falhou");
    expect(h.video.state.stop).toHaveBeenCalledTimes(1);
    expect(h.session.getSnapshot().media.hasVideoTrack).toBe(false);
    expect(h.session.getSnapshot().localVideoStream).toBeNull();
    expect(h.session.getSnapshot().error).toMatchObject({ source: "media" });
  });

  it("troca de microfone para a track antiga e falha do novo dispositivo mantém a track atual", async () => {
    const h = createHarness();
    const { mesh } = await setupJoined(h);
    const next = makeTrack("audio", "mic-2");
    h.media.acquireAudio.mockResolvedValueOnce(next.media);

    await h.session.setAudioDevice("device-2");
    expect(mesh.setLocalAudioTrack).toHaveBeenLastCalledWith(next.media);
    expect(h.audio.state.stop).toHaveBeenCalledTimes(1);
    expect(next.state.stop).not.toHaveBeenCalled();
    expect(h.session.getSnapshot().media.audioDeviceId).toBe("device-2");

    h.media.acquireAudio.mockRejectedValueOnce(new SupportCallMediaError("media_denied", "Sem permissão."));
    await expect(h.session.setAudioDevice("device-3")).rejects.toMatchObject({ code: "media_denied" });
    expect(next.state.readyState).toBe("live");
    expect(mesh.setLocalAudioTrack).toHaveBeenLastCalledWith(next.media);
    expect(h.session.getSnapshot().error).toMatchObject({ code: "media_denied", source: "media" });
  });

  it("não liga a câmera antes de entrar e não chama getUserMedia nesse caso", async () => {
    const h = createHarness();
    await expect(h.session.enableCamera()).rejects.toMatchObject({ code: "not_joined" });
    expect(h.media.acquireVideo).not.toHaveBeenCalled();
  });

  it("heartbeat renova o lease e stale_generation encerra mídia, NATS e malha", async () => {
    const h = createHarness();
    const { mesh, transport } = await setupJoined(h);
    const renewed: SupportCallLeaseDto = { ...makeLease(1), leaseExpiresAt: futureIso(300_000) };
    h.api.heartbeat.mockResolvedValueOnce(renewed);

    await h.session.heartbeat();
    expect(h.api.heartbeat).toHaveBeenCalledWith(CALL_ID, 1);
    expect(h.session.getSnapshot().local?.leaseExpiresAt).toBe(renewed.leaseExpiresAt);

    h.api.heartbeat.mockRejectedValueOnce(new SupportCallApiError(409, "stale_generation", "Geração vencida."));
    await h.session.heartbeat();
    expect(h.session.getSnapshot().local).toBeNull();
    expect(h.session.getSnapshot().connection).toBe("not_joined");
    expect(h.session.getSnapshot().error).toMatchObject({ code: "stale_generation", source: "heartbeat", recoverable: false });
    expect(mesh.close).toHaveBeenCalledTimes(1);
    expect(transport.close).toHaveBeenCalledTimes(1);
    expect(h.audio.state.stop).toHaveBeenCalledTimes(1);
  });

  it("convidar guest atualiza a roster; chamada encerrada no refresh faz cleanup completo", async () => {
    const h = createHarness();
    const { mesh, transport } = await setupJoined(h);
    const guestId = "50000000-0000-0000-0000-000000000005";
    const invited = makeCall({ version: 4, participants: [
      ...makeCall().participants,
      participant(guestId, "Guest", "Invited", "dddddddd-dddd-dddd-dddd-dddddddddddd"),
    ] });
    h.api.inviteGuest.mockResolvedValueOnce(invited);

    await h.session.inviteGuest("user-guest");
    expect(h.api.inviteGuest).toHaveBeenCalledWith(CALL_ID, "user-guest");
    expect(h.session.getSnapshot().call?.participants.some((p) => p.id === guestId)).toBe(true);
    expect(h.session.getSnapshot().busy).toBeNull();

    h.api.current.mockResolvedValue({ hasCall: true, call: makeCall({ status: "Ended", endedAt: futureIso(-1_000) }) });
    await h.session.refresh();
    expect(h.session.getSnapshot().phase).toBe("ended");
    expect(h.session.getSnapshot().local).toBeNull();
    expect(h.session.getSnapshot().connection).toBe("not_joined");
    expect(mesh.close).toHaveBeenCalled();
    expect(transport.close).toHaveBeenCalled();
    expect(h.audio.state.readyState).toBe("ended");
  });

  it("refresh de credencial NATS refaz o join e atualiza a geração sem derrubar a malha", async () => {
    const h = createHarness();
    const { mesh, transport } = await setupJoined(h);
    const fresh = makeJoin({ generation: 2, callVersion: 5, leaseExpiresAt: futureIso(180_000) });
    h.api.join.mockResolvedValueOnce(fresh);

    const signal = await transport.options.refreshCredentials();
    await settle();
    expect(h.api.join).toHaveBeenCalledTimes(2);
    expect(signal).toBe(fresh.signal);
    expect(h.session.getSnapshot().local?.generation).toBe(2);
    expect(h.meshes).toHaveLength(1);
    expect(mesh.close).not.toHaveBeenCalled();
    expect(h.session.getSnapshot().connection).toBe("joining");
  });

  it("leave e dispose param tracks, fecham malha e transporte apenas uma vez", async () => {
    const h = createHarness();
    const { mesh, transport } = await setupJoined(h);
    const leftCall = makeCall({ participants: makeCall().participants.map((p) =>
      p.id === SELF_ID ? { ...p, status: "Left" as const } : p,
    ) });
    h.api.leave.mockResolvedValueOnce(leftCall);

    await h.session.leaveCall();
    expect(h.api.leave).toHaveBeenCalledWith(CALL_ID);
    expect(mesh.close).toHaveBeenCalledTimes(1);
    expect(transport.close).toHaveBeenCalledTimes(1);
    expect(h.audio.state.stop).toHaveBeenCalledTimes(1);
    expect(h.session.getSnapshot().local).toBeNull();
    expect(h.session.getSnapshot().error).toBeNull();

    await h.session.dispose();
    await h.session.dispose();
    expect(mesh.close).toHaveBeenCalledTimes(1);
    expect(transport.close).toHaveBeenCalledTimes(1);
    await expect(h.session.refresh()).rejects.toBeInstanceOf(SupportCallSessionError);
  });

  it("suspendLocalParticipation solta malha/mídia sem leave/end e mantém o polling do estado", async () => {
    const h = createHarness();
    const { mesh, transport } = await setupJoined(h);

    h.session.suspendLocalParticipation();
    expect(h.api.leave).not.toHaveBeenCalled();
    expect(h.api.end).not.toHaveBeenCalled();
    expect(mesh.close).toHaveBeenCalledTimes(1);
    expect(transport.close).toHaveBeenCalledTimes(1);
    expect(h.audio.state.stop).toHaveBeenCalledTimes(1);
    expect(h.session.getSnapshot()).toMatchObject({
      phase: "active",
      connection: "not_joined",
      local: null,
      error: null,
    });

    // A outra janela pode encerrar a chamada; o polling continua e esta janela vê.
    h.api.current.mockResolvedValue({ hasCall: true, call: makeCall({ status: "Ended", endedAt: futureIso(-1000) }) });
    await h.session.refresh();
    expect(h.session.getSnapshot().phase).toBe("ended");
    expect(h.api.leave).not.toHaveBeenCalled();
    expect(h.api.end).not.toHaveBeenCalled();
  });

  it("enableCamera e setAudioDevice param a track adquirida se a sessão for suspensa durante o await", async () => {
    const h = createHarness();
    await setupJoined(h);

    const lateVideo = makeTrack("video", "late-video");
    let resolveVideo!: (track: MediaStreamTrack) => void;
    h.media.acquireVideo.mockImplementationOnce(
      () => new Promise<MediaStreamTrack>((resolve) => { resolveVideo = resolve; }),
    );
    const camPromise = h.session.enableCamera();
    h.session.suspendLocalParticipation();
    resolveVideo(lateVideo.media);
    await camPromise;

    expect(lateVideo.state.stop).toHaveBeenCalledTimes(1);
    expect(h.session.getSnapshot().media.hasVideoTrack).toBe(false);
    expect(h.session.getSnapshot().local).toBeNull();
  });

  it("handlePeerReady com novo instanceId dentro da janela de 1.5s recria o peer; mesmo instanceId ignora", async () => {
    const h = createHarness();
    const { mesh, transport } = await setupJoined(h);

    transport.emit(OTHER_ID, { v: 1, type: "ready", to: "*", instanceId: "inst-1" });
    await settle();
    expect(mesh.join).toHaveBeenCalledTimes(1);
    expect(mesh.removePeer).not.toHaveBeenCalled();

    // Mesmo instanceId: tratado como duplicata, não derruba o peer.
    transport.emit(OTHER_ID, { v: 1, type: "ready", to: "*", instanceId: "inst-1" });
    await settle();
    expect(mesh.removePeer).not.toHaveBeenCalled();

    // Novo instanceId (< 1.5s, ex.: handoff rápido): recria o peer imediatamente.
    transport.emit(OTHER_ID, { v: 1, type: "ready", to: "*", instanceId: "inst-2" });
    await settle();
    expect(mesh.removePeer).toHaveBeenCalledWith(OTHER_ID);
    expect(mesh.join).toHaveBeenCalledTimes(2);
  });

  it("refreshLeaseCredentials reassina o transporte se inboundSubject mudar", async () => {
    const h = createHarness();
    const { transport } = await setupJoined(h);
    const nextInbound = "tenant.c.site.s.agent.a.supportcall.call-1-v2.*.out";
    const nextJoin = makeJoin({
      generation: 2,
      signal: {
        ...makeJoin().signal,
        inboundSubject: nextInbound,
        subscribeSubjects: [nextInbound],
      },
    });
    h.api.join.mockResolvedValueOnce(nextJoin);

    await transport.options.refreshCredentials();
    expect(transport.subscribe).toHaveBeenCalledWith(nextInbound, expect.any(Function));
  });

  it("leaveCall e endCall preservam a chamada local em erro não-terminal e liberam em erro terminal", async () => {
    const h = createHarness();
    const { mesh } = await setupJoined(h);

    // Erro de rede (não terminal) em leaveCall: mantém sessão ativa
    h.api.leave.mockRejectedValueOnce(new Error("Falha de rede temporária"));
    await expect(h.session.leaveCall()).rejects.toThrow("Falha de rede temporária");
    expect(h.session.getSnapshot().local).not.toBeNull();
    expect(mesh.close).not.toHaveBeenCalled();

    // Erro not_host (não terminal) em endCall: mantém sessão ativa
    h.api.end.mockRejectedValueOnce(new SupportCallApiError(403, "not_host", "Somente o anfitrião."));
    await expect(h.session.endCall()).rejects.toThrow("Somente o anfitrião.");
    expect(h.session.getSnapshot().local).not.toBeNull();
    expect(mesh.close).not.toHaveBeenCalled();

    // Erro terminal (call_ended) em leaveCall: libera sessão local
    h.api.leave.mockRejectedValueOnce(new SupportCallApiError(409, "call_ended", "Chamada encerrada."));
    await expect(h.session.leaveCall()).rejects.toThrow("Chamada encerrada.");
    expect(h.session.getSnapshot().local).toBeNull();
    expect(mesh.close).toHaveBeenCalledTimes(1);
  });

  it("disableCamera respeita guarda de epoch/disposed se a sessão for liberada em voo", async () => {
    const h = createHarness();
    const { mesh } = await setupJoined(h);
    await h.session.enableCamera();
    expect(h.session.getSnapshot().media.hasVideoTrack).toBe(true);

    let resolveReplace!: () => void;
    mesh.setLocalVideoTrack.mockImplementationOnce(
      () => new Promise<void>((resolve) => { resolveReplace = resolve; }),
    );
    const disablePromise = h.session.disableCamera();
    h.session.suspendLocalParticipation();
    resolveReplace();
    await disablePromise;

    expect(h.session.getSnapshot().local).toBeNull();
    expect(h.session.getSnapshot().media.hasVideoTrack).toBe(false);
  });

  it("re-publica ready broadcast quando o transporte NATS reconecta", async () => {
    const h = createHarness();
    const { transport } = await setupJoined(h);

    const readyBefore = wireMessages(transport).filter(
      (entry) => entry.message.type === "ready" && entry.message.to === "*",
    ).length;
    transport.options.onStateChange?.("reconnecting");
    transport.options.onStateChange?.("connected");
    await settle();

    const readyAfter = wireMessages(transport).filter(
      (entry) => entry.message.type === "ready" && entry.message.to === "*",
    ).length;
    expect(readyAfter).toBe(readyBefore + 1);
  });
});
