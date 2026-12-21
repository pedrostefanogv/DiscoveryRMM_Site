import { describe, expect, it, vi } from "vitest";
import {
  SupportCallMesh,
  SupportCallMeshError,
  isSupportCallMeshSignal,
  parseSupportCallMeshSignal,
  type SupportCallMeshOptions,
  type SupportCallMeshSignal,
  type SupportCallMeshState,
} from "./index";

interface TestTrack {
  id: string;
  kind: "audio" | "video";
  enabled: boolean;
  readyState: MediaStreamTrackState;
  stop: ReturnType<typeof vi.fn>;
}

interface FakeSender {
  track: MediaStreamTrack | null;
  replaceTrack: ReturnType<typeof vi.fn>;
  getParameters: ReturnType<typeof vi.fn>;
  setParameters: ReturnType<typeof vi.fn>;
}

interface FakeTransceiver {
  kind: "audio" | "video";
  direction: RTCRtpTransceiverDirection;
  sender: FakeSender;
  receiver: { track: { kind: "audio" | "video" } };
  mid: string | null;
  stopped: boolean;
}

interface FakeStream {
  tracks: MediaStreamTrack[];
  addTrack: (track: MediaStreamTrack) => void;
  getTracks: () => MediaStreamTrack[];
}

function makeTrack(kind: "audio" | "video", id = kind + "-1"): { test: TestTrack; media: MediaStreamTrack } {
  const test: TestTrack = {
    id,
    kind,
    enabled: true,
    readyState: "live",
    stop: vi.fn(),
  };
  return { test, media: test as unknown as MediaStreamTrack };
}

function makeStream(): FakeStream {
  const tracks: MediaStreamTrack[] = [];
  return {
    tracks,
    addTrack: (track) => {
      if (!tracks.some((item) => item.id === track.id)) tracks.push(track);
    },
    getTracks: () => tracks,
  };
}

class FakePeerConnection {
  readonly configuration: RTCConfiguration;
  signalingState: RTCSignalingState = "stable";
  connectionState: RTCPeerConnectionState = "new";
  iceConnectionState: RTCIceConnectionState = "new";
  localDescription: { type: RTCSdpType; sdp: string } | null = null;
  remoteDescription: { type: RTCSdpType; sdp: string } | null = null;
  readonly transceivers: FakeTransceiver[] = [];
  onicecandidate: ((event: RTCPeerConnectionIceEvent) => void) | null = null;
  onconnectionstatechange: (() => void) | null = null;
  oniceconnectionstatechange: (() => void) | null = null;
  ontrack: ((event: RTCTrackEvent) => void) | null = null;
  private sdpSequence = 0;

  constructor(configuration: RTCConfiguration) {
    this.configuration = configuration;
  }

  private pushTransceiver(
    kind: "audio" | "video",
    direction: RTCRtpTransceiverDirection,
  ): FakeTransceiver {
    const sender: FakeSender = {
      track: null,
      replaceTrack: vi.fn(async (track: MediaStreamTrack | null) => {
        sender.track = track;
      }),
      getParameters: vi.fn(() => ({ encodings: [{}] })),
      setParameters: vi.fn(async () => undefined),
    };
    const transceiver: FakeTransceiver = {
      kind,
      direction,
      sender,
      receiver: { track: { kind } },
      mid: null,
      stopped: false,
    };
    this.transceivers.push(transceiver);
    return transceiver;
  }

  addTransceiver = vi.fn((kind: "audio" | "video", init?: RTCRtpTransceiverInit): RTCRtpTransceiver =>
    this.pushTransceiver(kind, init?.direction ?? "sendrecv") as unknown as RTCRtpTransceiver,
  );

  createOffer = vi.fn(async (options?: RTCOfferOptions) => {
    this.sdpSequence += 1;
    return {
      type: "offer" as RTCSdpType,
      sdp: `offer-${this.sdpSequence}-${options?.iceRestart ? "restart" : "initial"}`,
    };
  });

  createAnswer = vi.fn(async () => {
    if (!this.remoteDescription) throw new Error("Sem descrição remota para responder.");
    this.sdpSequence += 1;
    return { type: "answer" as RTCSdpType, sdp: `answer-${this.sdpSequence}` };
  });

  setLocalDescription = vi.fn(async (description: RTCSessionDescriptionInit) => {
    const type = description.type ?? "offer";
    this.localDescription = { type, sdp: description.sdp ?? "" };
    if (type === "offer") {
      this.signalingState = "have-local-offer";
      for (const [index, transceiver] of this.transceivers.entries()) {
        if (transceiver.mid === null) transceiver.mid = String(index);
      }
    }
    else if (type === "answer" || type === "rollback") this.signalingState = "stable";
  });

  setRemoteDescription = vi.fn(async (description: RTCSessionDescriptionInit) => {
    const type = description.type ?? "offer";
    this.remoteDescription = { type, sdp: description.sdp ?? "" };
    if (type === "offer") {
      this.signalingState = "have-remote-offer";
      // Como no navegador: uma oferta cria os transceptores das m-lines quando
      // ainda não existem; um addTransceiver anterior NÃO seria reaproveitado.
      if (this.transceivers.length === 0) {
        for (const kind of ["audio", "video"] as const) {
          const transceiver = this.pushTransceiver(kind, "recvonly");
          transceiver.mid = String(this.transceivers.length - 1);
        }
      }
    }
    else if (type === "answer" || type === "rollback") this.signalingState = "stable";
  });

  addIceCandidate = vi.fn(async (_candidate: RTCIceCandidateInit) => undefined);

  getTransceivers = vi.fn(() => this.transceivers as unknown as RTCRtpTransceiver[]);

  close = vi.fn(() => {
    this.signalingState = "closed";
    this.connectionState = "closed";
    this.iceConnectionState = "closed";
  });

  emitIceCandidate(init: RTCIceCandidateInit): void {
    const candidate = {
      ...init,
      sdpMid: init.sdpMid ?? null,
      sdpMLineIndex: init.sdpMLineIndex ?? null,
      usernameFragment: init.usernameFragment ?? null,
      toJSON: () => ({ ...init }),
    } as unknown as RTCIceCandidate;
    this.onicecandidate?.({ candidate } as unknown as RTCPeerConnectionIceEvent);
  }

  emitTrack(track: MediaStreamTrack): void {
    this.ontrack?.({ track, streams: [] } as unknown as RTCTrackEvent);
  }

  setConnectionState(state: RTCPeerConnectionState): void {
    this.connectionState = state;
    this.onconnectionstatechange?.();
  }
}

interface HarnessOptions {
  selfId?: string;
  manageLocalTracks?: boolean;
  maxRemotePeers?: number;
  onState?: (state: SupportCallMeshState) => void;
  sendSignal?: (to: string, signal: SupportCallMeshSignal) => void;
  createMediaStream?: () => MediaStream;
}

function createHarness(options: HarnessOptions = {}) {
  const pcs: FakePeerConnection[] = [];
  const signals: { to: string; signal: SupportCallMeshSignal }[] = [];
  const states: SupportCallMeshState[] = [];
  const streams: { peerId: string; stream: FakeStream }[] = [];

  const mesh = new SupportCallMesh({
    selfId: options.selfId ?? "me",
    rtcConfiguration: {
      iceServers: [{ urls: ["turn:turn.example:3478"], username: "u", credential: "p" }],
      iceTransportPolicy: "all",
    },
    sendSignal: (to, signal) => {
      signals.push({ to, signal });
      options.sendSignal?.(to, signal);
    },
    onState: (state) => {
      states.push(state);
      options.onState?.(state);
    },
    onRemoteStream: (peerId, stream) => streams.push({ peerId, stream: stream as unknown as FakeStream }),
    peerConnectionFactory: (configuration) => {
      const pc = new FakePeerConnection(configuration);
      pcs.push(pc);
      return pc as unknown as RTCPeerConnection;
    },
    createMediaStream: options.createMediaStream ?? (() => makeStream() as unknown as MediaStream),
    manageLocalTracks: options.manageLocalTracks,
    maxRemotePeers: options.maxRemotePeers,
  } satisfies SupportCallMeshOptions);

  return { mesh, pcs, signals, states, streams };
}

const offer = (generation: number, sdp = `offer-remote-${generation}`, iceRestart = false): SupportCallMeshSignal => ({
  kind: "offer",
  generation,
  sdp,
  iceRestart,
});

const answer = (generation: number, sdp = `answer-remote-${generation}`): SupportCallMeshSignal => ({
  kind: "answer",
  generation,
  sdp,
});

const ice = (generation: number, candidate = `candidate:${generation}`): SupportCallMeshSignal => ({
  kind: "candidate",
  generation,
  candidate: { candidate, sdpMid: "0", sdpMLineIndex: 0 },
});

describe("SupportCallMesh — topologia e negociação", () => {
  it("o recém-chegado oferta a cada existente, com áudio e vídeo sendrecv", async () => {
    const { mesh, pcs, signals, states } = createHarness({ selfId: "newcomer" });

    expect(states[0].phase).toBe("idle");
    await mesh.join(["older-b", "older-a"]);

    expect(pcs).toHaveLength(2);
    for (const pc of pcs) {
      expect(pc.addTransceiver.mock.calls.map(([kind]) => kind)).toEqual(["audio", "video"]);
      expect(pc.transceivers.map(({ kind, direction }) => [kind, direction])).toEqual([
        ["audio", "sendrecv"],
        ["video", "sendrecv"],
      ]);
      expect(pc.createOffer).toHaveBeenCalledTimes(1);
      expect(pc.localDescription?.type).toBe("offer");
      expect(pc.configuration.iceServers?.[0]?.urls).toEqual(["turn:turn.example:3478"]);
    }

    const offers = signals.filter(({ signal }) => signal.kind === "offer");
    expect(offers.map(({ to }) => to).sort()).toEqual(["older-a", "older-b"]);
    for (const { signal } of offers) {
      expect(signal).toMatchObject({ kind: "offer", generation: 1, iceRestart: false });
    }
    expect(mesh.getState().peers.map(({ role, peerId, generation }) => [peerId, role, generation])).toEqual([
      ["older-a", "offerer", 1],
      ["older-b", "offerer", 1],
    ]);
  });

  it("expectPeer não oferta nem cria transceptores; a oferta é adotada e vira sendrecv", async () => {
    const { mesh, pcs, signals } = createHarness({ selfId: "existing" });

    await mesh.expectPeer("newcomer");
    expect(pcs).toHaveLength(1);
    expect(pcs[0].createOffer).not.toHaveBeenCalled();
    expect(pcs[0].addTransceiver).not.toHaveBeenCalled();
    expect(pcs[0].transceivers).toHaveLength(0);

    await expect(mesh.handleSignal("newcomer", offer(1))).resolves.toBe(true);
    expect(pcs[0].transceivers.map(({ kind, direction }) => [kind, direction])).toEqual([
      ["audio", "sendrecv"],
      ["video", "sendrecv"],
    ]);
    expect(pcs[0].addTransceiver).not.toHaveBeenCalled();
    const answerSignal = signals.find(({ signal }) => signal.kind === "answer");
    expect(answerSignal?.to).toBe("newcomer");
    expect(answerSignal?.signal).toMatchObject({ kind: "answer", generation: 1 });
    expect(pcs[0].localDescription?.type).toBe("answer");
    expect(pcs[0].signalingState).toBe("stable");

    // Oferta repetida/velha não volta a mexer no peer.
    await expect(mesh.handleSignal("newcomer", offer(1))).resolves.toBe(false);
    await expect(mesh.handleSignal("newcomer", offer(0))).resolves.toBe(false);
  });

  it("o ofertante só aceita answer da geração pendente e drena candidatos após a answer", async () => {
    const { mesh, pcs } = createHarness({ selfId: "newcomer" });
    await mesh.join(["older"]);
    const pc = pcs[0];

    await expect(mesh.handleSignal("older", ice(1))).resolves.toBe(true);
    expect(pc.addIceCandidate).not.toHaveBeenCalled();

    await expect(mesh.handleSignal("older", answer(2))).resolves.toBe(false);
    expect(pc.signalingState).toBe("have-local-offer");

    await expect(mesh.handleSignal("older", answer(1))).resolves.toBe(true);
    expect(pc.signalingState).toBe("stable");
    expect(pc.addIceCandidate).toHaveBeenCalledTimes(1);

    await expect(mesh.handleSignal("older", answer(1))).resolves.toBe(false);
    await expect(mesh.handleSignal("older", ice(0))).resolves.toBe(false);
    await expect(mesh.handleSignal("older", ice(1, "candidate:tardy"))).resolves.toBe(true);
    expect(pc.addIceCandidate).toHaveBeenCalledTimes(2);
  });

  it("bufferiza candidatos adiantados e os aplica só depois da descrição remota", async () => {
    const { mesh, pcs } = createHarness({ selfId: "existing" });
    await mesh.expectPeer("newcomer");
    const pc = pcs[0];

    await expect(mesh.handleSignal("newcomer", ice(1, "candidate:before-offer"))).resolves.toBe(true);
    expect(pc.addIceCandidate).not.toHaveBeenCalled();

    await expect(mesh.handleSignal("newcomer", offer(1))).resolves.toBe(true);
    expect(pc.addIceCandidate).toHaveBeenCalledWith({
      candidate: "candidate:before-offer",
      sdpMid: "0",
      sdpMLineIndex: 0,
    });

    await expect(mesh.handleSignal("newcomer", ice(1, "candidate:after-offer"))).resolves.toBe(true);
    expect(pc.addIceCandidate).toHaveBeenCalledTimes(2);
  });

  it("candidato local sai com a geração corrente e o null de fim de coleta é ignorado", async () => {
    const { mesh, pcs, signals } = createHarness({ selfId: "newcomer" });
    await mesh.join(["older"]);
    const pc = pcs[0];

    pc.emitIceCandidate({ candidate: "candidate:host", sdpMid: "0", sdpMLineIndex: 0 });
    const localIce = signals.filter(({ signal }) => signal.kind === "candidate");
    expect(localIce).toHaveLength(1);
    expect(localIce[0].signal).toEqual({
      kind: "candidate",
      generation: 1,
      candidate: { candidate: "candidate:host", sdpMid: "0", sdpMLineIndex: 0 },
    });

    pc.onicecandidate?.({ candidate: null } as unknown as RTCPeerConnectionIceEvent);
    expect(signals.filter(({ signal }) => signal.kind === "candidate")).toHaveLength(1);
  });

  it("rejeita mais de quatro participantes e entradas inválidas", async () => {
    const { mesh: full, pcs } = createHarness();
    await full.expectPeer("a");
    await full.expectPeer("b");
    await full.expectPeer("c");

    await expect(full.expectPeer("d")).rejects.toMatchObject({ code: "peer_limit" });
    expect(pcs).toHaveLength(3);

    const { mesh: joining, pcs: joinPcs } = createHarness();
    await expect(joining.join(["a", "b", "c", "d"])).rejects.toMatchObject({ code: "peer_limit" });
    expect(joinPcs).toHaveLength(0);
    await expect(joining.join(["a", "a"])).rejects.toMatchObject({ code: "duplicate_peer" });
    await expect(joining.join(["me"])).rejects.toMatchObject({ code: "invalid_peer_id" });
    await expect(joining.join([" "])).rejects.toMatchObject({ code: "invalid_peer_id" });
    expect(() => createHarness({ maxRemotePeers: 4 })).toThrowError(SupportCallMeshError);
  });

  it("não abre conexão para sinal de peer desconhecido ou formato inválido", async () => {
    const { mesh, pcs, signals } = createHarness({ selfId: "existing" });
    await expect(mesh.handleSignal("ghost", offer(1))).resolves.toBe(false);
    expect(pcs).toHaveLength(0);

    await mesh.expectPeer("newcomer");
    await expect(mesh.handleSignal("newcomer", { kind: "offer", generation: 0, sdp: "x" })).resolves.toBe(false);
    await expect(mesh.handleSignal("newcomer", "not-json")).resolves.toBe(false);
    await expect(mesh.handleSignal("newcomer", { kind: "answer", generation: 1, sdp: "x" })).resolves.toBe(false);
    expect(signals.filter(({ signal }) => signal.kind === "answer")).toHaveLength(0);
  });
});

describe("SupportCallMesh — mídia local", () => {
  it("troca tracks por replaceTrack, sem nova oferta, e propaga mute por enabled", async () => {
    const { mesh, pcs, signals } = createHarness();
    await mesh.join(["a", "b"]);
    const [pcA, pcB] = pcs;
    const offersBefore = signals.filter(({ signal }) => signal.kind === "offer").length;

    mesh.setAudioMuted(true);
    const audio = makeTrack("audio", "mic-1");
    await mesh.setLocalAudioTrack(audio.media);
    expect(audio.test.enabled).toBe(false);
    for (const pc of pcs) {
      const sender = pc.transceivers.find(({ kind }) => kind === "audio")!.sender;
      expect(sender.replaceTrack).toHaveBeenCalledWith(audio.media);
      expect(sender.track).toBe(audio.media);
    }

    mesh.setAudioMuted(false);
    expect(audio.test.enabled).toBe(true);
    mesh.setAudioMuted(true);
    expect(audio.test.enabled).toBe(false);

    const video1 = makeTrack("video", "cam-1");
    const video2 = makeTrack("video", "cam-2");
    await mesh.setLocalVideoTrack(video1.media);
    expect(mesh.getState()).toMatchObject({ hasLocalVideoTrack: true, localVideoMuted: false });
    await mesh.setLocalVideoTrack(video2.media);
    expect(video1.test.stop).toHaveBeenCalledTimes(1);
    for (const pc of [pcA, pcB]) {
      expect(pc.transceivers.find(({ kind }) => kind === "video")!.sender.track).toBe(video2.media);
      expect(pc.createOffer).toHaveBeenCalledTimes(1);
    }
    expect(signals.filter(({ signal }) => signal.kind === "offer")).toHaveLength(offersBefore);

    mesh.setVideoMuted(true);
    expect(video2.test.enabled).toBe(false);
    await mesh.setLocalVideoTrack(null);
    expect(video2.test.stop).toHaveBeenCalledTimes(1);
    expect(pcA.transceivers.find(({ kind }) => kind === "video")!.sender.track).toBeNull();
    expect(mesh.getState().hasLocalVideoTrack).toBe(false);
    await expect(mesh.setLocalAudioTrack(video1.media)).rejects.toMatchObject({ code: "invalid_track_kind" });
  });

  it("track que chega depois alcança peers já existentes e peers criados depois", async () => {
    const { mesh, pcs } = createHarness();
    await mesh.join(["a"]);
    const audio = makeTrack("audio", "late-mic");
    await mesh.setLocalAudioTrack(audio.media);
    expect(pcs[0].transceivers.find(({ kind }) => kind === "audio")!.sender.track).toBe(audio.media);

    await mesh.expectPeer("b");
    expect(pcs[1].transceivers).toHaveLength(0);
    await expect(mesh.handleSignal("b", offer(1))).resolves.toBe(true);
    expect(pcs[1].transceivers.find(({ kind }) => kind === "audio")!.sender.track).toBe(audio.media);
  });

  it("sem gerenciar tracks, quem chama continua dono do stop; com o padrão a malha libera a câmera", async () => {
    const external = createHarness({ manageLocalTracks: false });
    const camera1 = makeTrack("video", "external-1");
    const camera2 = makeTrack("video", "external-2");
    await external.mesh.setLocalVideoTrack(camera1.media);
    await external.mesh.setLocalVideoTrack(camera2.media);
    external.mesh.close();
    expect(camera1.test.stop).not.toHaveBeenCalled();
    expect(camera2.test.stop).not.toHaveBeenCalled();

    const owned = createHarness();
    const camera3 = makeTrack("video", "owned");
    await owned.mesh.setLocalVideoTrack(camera3.media);
    owned.mesh.close();
    expect(camera3.test.stop).toHaveBeenCalledTimes(1);
  });
});

describe("SupportCallMesh — streams, estado e cleanup", () => {
  it("agrega áudio e vídeo remotos no mesmo stream por peer e para as tracks ao remover", async () => {
    const { mesh, pcs, streams } = createHarness();
    await mesh.join(["a", "b"]);
    const pcA = pcs[0];
    const remoteAudio = makeTrack("audio", "remote-audio");
    const remoteVideo = makeTrack("video", "remote-video");

    pcA.emitTrack(remoteAudio.media);
    pcA.emitTrack(remoteVideo.media);

    expect(streams).toHaveLength(2);
    expect(streams[0].peerId).toBe("a");
    expect(streams[0].stream).toBe(streams[1].stream);
    expect(streams[0].stream.tracks).toEqual([remoteAudio.media, remoteVideo.media]);
    expect(mesh.getState().peers.find(({ peerId }) => peerId === "a")).toMatchObject({
      hasRemoteAudio: true,
      hasRemoteVideo: true,
    });

    mesh.removePeer("a");
    expect(pcA.close).toHaveBeenCalledTimes(1);
    expect(remoteAudio.test.stop).toHaveBeenCalledTimes(1);
    expect(remoteVideo.test.stop).toHaveBeenCalledTimes(1);
    expect(pcs[1].close).not.toHaveBeenCalled();
    expect(mesh.getState().peers.map(({ peerId }) => peerId)).toEqual(["b"]);
    await expect(mesh.handleSignal("a", offer(1))).resolves.toBe(false);
  });

  it("deriva o estado agregado das conexões e não emite snapshots iguais", async () => {
    const { mesh, pcs, states } = createHarness();
    expect(mesh.getState().phase).toBe("idle");

    await mesh.expectPeer("a");
    expect(mesh.getState().phase).toBe("connecting");
    pcs[0].setConnectionState("connected");
    expect(mesh.getState().phase).toBe("connected");

    await mesh.expectPeer("b");
    expect(mesh.getState().phase).toBe("degraded");
    pcs[1].setConnectionState("connected");
    expect(mesh.getState().phase).toBe("connected");
    pcs[0].setConnectionState("failed");
    expect(mesh.getState().phase).toBe("degraded");

    const count = states.length;
    pcs[0].setConnectionState("failed");
    pcs[0].setConnectionState("failed");
    expect(states.length).toBe(count);

    pcs[1].setConnectionState("failed");
    expect(mesh.getState().phase).toBe("failed");
    expect(mesh.getState().peers.map(({ peerId }) => peerId)).toEqual(["a", "b"]);
  });

  it("close é idempotente, fecha peers, para tracks e não aceita mais sinais", async () => {
    const { mesh, pcs, states } = createHarness();
    await mesh.join(["a", "b"]);
    const localAudio = makeTrack("audio", "local-audio");
    const localVideo = makeTrack("video", "local-video");
    const remoteTrack = makeTrack("audio", "remote-audio");
    await mesh.setLocalAudioTrack(localAudio.media);
    await mesh.setLocalVideoTrack(localVideo.media);
    pcs[0].emitTrack(remoteTrack.media);

    mesh.close();
    expect(mesh.getState()).toMatchObject({ phase: "closed", peers: [], hasLocalAudioTrack: false, hasLocalVideoTrack: false });
    expect(pcs.every((pc) => pc.close.mock.calls.length === 1)).toBe(true);
    expect(localAudio.test.stop).toHaveBeenCalledTimes(1);
    expect(localVideo.test.stop).toHaveBeenCalledTimes(1);
    expect(remoteTrack.test.stop).toHaveBeenCalledTimes(1);
    const count = states.length;
    const closedSignals = pcs[0].close.mock.calls.length;

    mesh.close();
    expect(states).toHaveLength(count);
    expect(pcs[0].close).toHaveBeenCalledTimes(closedSignals);
    await expect(mesh.handleSignal("a", offer(1))).resolves.toBe(false);
    await expect(mesh.setLocalAudioTrack(null)).rejects.toMatchObject({ code: "closed" });
    await expect(mesh.restartPeer("a")).rejects.toMatchObject({ code: "closed" });
    await expect(mesh.join(["c"])).rejects.toMatchObject({ code: "closed" });
    expect(() => mesh.setAudioMuted(true)).toThrowError(SupportCallMeshError);
  });

  it("reinicia ICE pelo ofertante e trata restart-request do respondente sem glare", async () => {
    const offerer = createHarness({ selfId: "newcomer" });
    await offerer.mesh.join(["older"]);
    await offerer.mesh.handleSignal("older", answer(1));

    await offerer.mesh.restartPeer("older");
    const restarted = offerer.signals.filter(({ signal }) => signal.kind === "offer").at(-1)?.signal;
    expect(restarted).toMatchObject({ kind: "offer", generation: 2, iceRestart: true });
    expect(offerer.pcs[0].createOffer).toHaveBeenLastCalledWith({ iceRestart: true });

    await expect(offerer.mesh.handleSignal("older", ice(1, "candidate:old-ice"))).resolves.toBe(false);
    // A descrição remota ainda é a da geração 1: candidato da geração 2 não
    // pode ser aplicado cedo só porque existe uma descrição remota antiga.
    await expect(offerer.mesh.handleSignal("older", ice(2, "candidate:new-ice"))).resolves.toBe(true);
    expect(offerer.pcs[0].addIceCandidate).not.toHaveBeenCalled();
    await expect(offerer.mesh.handleSignal("older", answer(2))).resolves.toBe(true);
    expect(offerer.pcs[0].addIceCandidate).toHaveBeenCalledWith({
      candidate: "candidate:new-ice",
      sdpMid: "0",
      sdpMLineIndex: 0,
    });

    await expect(
      offerer.mesh.handleSignal("older", { kind: "restart-request", generation: 2 }),
    ).resolves.toBe(true);
    expect(offerer.pcs[0].createOffer).toHaveBeenLastCalledWith({ iceRestart: true });
    expect(offerer.signals.filter(({ signal }) => signal.kind === "offer").at(-1)?.signal).toMatchObject({
      kind: "offer",
      generation: 3,
      iceRestart: true,
    });

    const responder = createHarness({ selfId: "older" });
    await responder.mesh.expectPeer("newcomer");
    await responder.mesh.handleSignal("newcomer", offer(1, "offer-remote-1"));
    await responder.mesh.restartPeer("newcomer");
    expect(responder.pcs[0].createOffer).not.toHaveBeenCalled();
    expect(responder.signals.at(-1)?.signal).toEqual({ kind: "restart-request", generation: 1 });
    await expect(responder.mesh.handleSignal("newcomer", offer(2, "offer-remote-2", true))).resolves.toBe(true);
    expect(responder.pcs[0].createAnswer).toHaveBeenCalledTimes(2);
  });

  it("coalesce restart-request recebido durante oferta pendente para depois da answer", async () => {
    const { mesh, pcs, signals } = createHarness({ selfId: "newcomer" });
    await mesh.join(["older"]);
    const offersBefore = signals.filter(({ signal }) => signal.kind === "offer").length;

    await expect(mesh.handleSignal("older", { kind: "restart-request", generation: 1 })).resolves.toBe(true);
    expect(signals.filter(({ signal }) => signal.kind === "offer")).toHaveLength(offersBefore);
    expect(pcs[0].createOffer).toHaveBeenCalledTimes(1);

    await expect(mesh.handleSignal("older", answer(1))).resolves.toBe(true);
    expect(pcs[0].createOffer).toHaveBeenCalledTimes(2);
    expect(pcs[0].createOffer).toHaveBeenLastCalledWith({ iceRestart: true });
    expect(signals.filter(({ signal }) => signal.kind === "offer").at(-1)?.signal).toMatchObject({
      kind: "offer",
      generation: 2,
      iceRestart: true,
    });
  });

  it("faz rollback de setLocalDescription se sendSignal falhar em negotiate", async () => {
    const sendError = new Error("transport offline");
    const { mesh, pcs } = createHarness({
      selfId: "newcomer",
      sendSignal: () => {
        throw sendError;
      },
    });

    await expect(mesh.join(["older"])).rejects.toThrow("transport offline");
    expect(pcs[0].setLocalDescription).toHaveBeenLastCalledWith({ type: "rollback" });
    expect(pcs[0].signalingState).toBe("stable");
  });

  it("applyLocalTrack atualiza a track antes de aguardar replaceTrack para peers concorrentes", async () => {
    const { mesh, pcs } = createHarness({ selfId: "newcomer" });
    const firstAudio = makeTrack("audio", "a-1");
    await mesh.setLocalAudioTrack(firstAudio.media);
    await mesh.join(["peer-a"]);

    // Segura o replaceTrack do peer-a enquanto peer-b entra concorrentemente.
    let releaseReplace!: () => void;
    pcs[0].transceivers[0].sender.replaceTrack.mockImplementationOnce(
      () => new Promise<void>((resolve) => { releaseReplace = resolve; }),
    );
    const secondAudio = makeTrack("audio", "a-2");
    const swapPromise = mesh.setLocalAudioTrack(secondAudio.media);
    const joinSecond = mesh.join(["peer-b"]);
    await Promise.resolve();
    await Promise.resolve();

    releaseReplace();
    await Promise.all([swapPromise, joinSecond]);

    expect(pcs[1].transceivers[0].sender.track).toBe(secondAudio.media);
  });
});

describe("SupportCallMesh — validação de sinal", () => {
  it("normaliza por whitelist e rejeita geração/tipo inválidos", () => {
    const parsed = parseSupportCallMeshSignal(
      JSON.stringify({
        kind: "candidate",
        generation: 2,
        candidate: { candidate: "candidate:x", sdpMid: "0", extra: "drop-me" },
        injected: true,
      }),
    );
    expect(parsed).toEqual({ kind: "candidate", generation: 2, candidate: { candidate: "candidate:x", sdpMid: "0" } });
    expect(isSupportCallMeshSignal(parsed)).toBe(true);
    expect(parseSupportCallMeshSignal({ kind: "offer", generation: 0, sdp: "x" })).toBeNull();
    expect(parseSupportCallMeshSignal({ kind: "answer", generation: 1, sdp: "" })).toBeNull();
    expect(parseSupportCallMeshSignal({ kind: "candidate", generation: 1, candidate: {} })).toBeNull();
    expect(parseSupportCallMeshSignal({ kind: "restart-request", generation: -1 })).toBeNull();
    expect(parseSupportCallMeshSignal("{\"kind\":\"unknown\"}")).toBeNull();
    expect(parseSupportCallMeshSignal([])).toBeNull();
  });
});

describe("SupportCallMesh — otimizações WebRTC e ICE restart automático", () => {
  it("passa bundlePolicy='max-bundle' e rtcpMuxPolicy='require' e aplica limites de bitrate/fps", async () => {
    const { mesh, pcs } = createHarness({ selfId: "host" });
    const audio = makeTrack("audio", "a-1");
    const video = makeTrack("video", "v-1");
    await mesh.setLocalAudioTrack(audio.media);
    await mesh.setLocalVideoTrack(video.media);
    await mesh.join(["peer-a"]);

    expect(pcs[0].configuration.bundlePolicy).toBe("max-bundle");
    expect(pcs[0].configuration.rtcpMuxPolicy).toBe("require");

    const audioParams = pcs[0].transceivers[0].sender.setParameters.mock.calls.at(-1)?.[0];
    expect(audioParams?.encodings?.[0]?.maxBitrate).toBe(40_000);

    const singleVideoParams = pcs[0].transceivers[1].sender.setParameters.mock.calls.at(-1)?.[0];
    expect(singleVideoParams?.encodings?.[0]?.maxBitrate).toBe(550_000);
    expect(singleVideoParams?.encodings?.[0]?.maxFramerate).toBe(20);
    expect(singleVideoParams?.degradationPreference).toBe("maintain-framerate");

    // Ao adicionar um segundo peer, vídeo reduz para 300kbps / 15fps.
    await mesh.join(["peer-b"]);
    const multiVideoParams = pcs[1].transceivers[1].sender.setParameters.mock.calls.at(-1)?.[0];
    expect(multiVideoParams?.encodings?.[0]?.maxBitrate).toBe(300_000);
    expect(multiVideoParams?.encodings?.[0]?.maxFramerate).toBe(15);
  });

  it("dispara ICE restart automático ao entrar em failed e após 5.5s em disconnected", async () => {
    vi.useFakeTimers();
    try {
      const { mesh, pcs, signals } = createHarness({ selfId: "host" });
      await mesh.join(["peer-a"]);
      const offer = signals.find((item) => item.signal.kind === "offer");
      expect(offer).toBeTruthy();
      await mesh.handleSignal("peer-a", { kind: "answer", generation: 1, sdp: "answer-1" });
      signals.length = 0;

      // disconnected dispara ICE restart após 5.5s
      pcs[0].connectionState = "disconnected";
      pcs[0].onconnectionstatechange?.();
      expect(signals.filter((item) => item.signal.kind === "offer")).toHaveLength(0);

      await vi.advanceTimersByTimeAsync(5_600);
      expect(signals.some((item) => item.signal.kind === "offer" && item.signal.iceRestart)).toBe(true);

      // Responde ao restart e avança além do cooldown; failed dispara imediatamente
      const restartGen = signals.find((item) => item.signal.kind === "offer")!.signal.generation;
      await mesh.handleSignal("peer-a", { kind: "answer", generation: restartGen, sdp: "answer-2" });
      signals.length = 0;
      await vi.advanceTimersByTimeAsync(6_500);

      pcs[0].connectionState = "failed";
      pcs[0].onconnectionstatechange?.();
      await vi.advanceTimersByTimeAsync(0);
      expect(signals.some((item) => item.signal.kind === "offer" && item.signal.iceRestart)).toBe(true);
    } finally {
      vi.useRealTimers();
    }
  });
});
