import {
  DEFAULT_MAX_REMOTE_PEERS,
  MAX_BUFFERED_REMOTE_CANDIDATES,
  SupportCallMeshError,
  parseSupportCallMeshSignal,
  type SupportCallMeshAnswerSignal,
  type SupportCallMeshCandidateSignal,
  type SupportCallMeshOfferSignal,
  type SupportCallMeshOptions,
  type SupportCallMeshPeerSnapshot,
  type SupportCallMeshPhase,
  type SupportCallMeshRestartRequestSignal,
  type SupportCallMeshRole,
  type SupportCallMeshSignal,
  type SupportCallMeshState,
} from "./meshTypes";

type LocalTrackKind = "audio" | "video";

const AUTO_ICE_RESTART_DISCONNECTED_MS = 5_500;
const AUTO_ICE_RESTART_COOLDOWN_MS = 6_000;
const AUTO_ICE_RESTART_MAX_ATTEMPTS = 3;

interface InternalPeer {
  id: string;
  role: SupportCallMeshRole;
  pc: RTCPeerConnection;
  /** Existem no ofertante antes da oferta; no respondente, só após a oferta remota. */
  audioTransceiver: RTCRtpTransceiver | null;
  videoTransceiver: RTCRtpTransceiver | null;
  generation: number;
  /** Geração à qual a descrição remota atualmente aplicada pertence. */
  remoteAppliedGeneration: number;
  pendingAnswerGeneration: number | null;
  pendingIceRestart: boolean;
  iceRestartTimer: ReturnType<typeof setTimeout> | null;
  iceRestartAttempts: number;
  lastIceRestartAt: number;
  disposed: boolean;
  remoteStream: MediaStream | null;
  remoteTracks: Set<MediaStreamTrack>;
  remoteKinds: Set<LocalTrackKind>;
  candidateBuffers: Map<number, RTCIceCandidateInit[]>;
  bufferedCandidateCount: number;
  /** Serializa oferta/resposta/candidatos do MESMO par. */
  queue: Promise<void>;
}

function copyRtcConfiguration(input: RTCConfiguration | undefined): RTCConfiguration {
  const copy: RTCConfiguration = {
    bundlePolicy: "max-bundle",
    rtcpMuxPolicy: "require",
    ...(input ?? {}),
  };

  if (input?.iceServers) {
    copy.iceServers = input.iceServers.map((server) => ({
      ...server,
      urls: Array.isArray(server.urls) ? [...server.urls] : server.urls,
    }));
  }

  return copy;
}

async function applySenderEncodingLimits(
  sender: RTCRtpSender | null | undefined,
  kind: LocalTrackKind,
  peerCount: number,
): Promise<void> {
  if (!sender || typeof sender.getParameters !== "function" || typeof sender.setParameters !== "function") {
    return;
  }
  try {
    const params = sender.getParameters();
    if (!params) return;
    const encodings: RTCRtpEncodingParameters[] =
      Array.isArray(params.encodings) && params.encodings.length > 0
        ? params.encodings.map((encoding) => ({ ...encoding }))
        : [{}];
    if (kind === "audio") {
      encodings[0] = {
        ...encodings[0],
        maxBitrate: 40_000,
      };
    } else {
      encodings[0] = {
        ...encodings[0],
        maxBitrate: peerCount > 1 ? 300_000 : 550_000,
        maxFramerate: peerCount > 1 ? 15 : 20,
      };
      params.degradationPreference = "maintain-framerate";
    }
    params.encodings = encodings;
    await sender.setParameters(params);
  } catch {
    // Melhor esforço: alguns navegadores/mocks rejeitam setParameters antes da negociação.
  }
}

function stopTrack(track: MediaStreamTrack | null | undefined): void {
  if (!track) return;
  try {
    track.stop();
  } catch {
    // A track já encerrada não impede o restante do cleanup.
  }
}

function candidateInit(candidate: RTCIceCandidate): RTCIceCandidateInit {
  const json: unknown =
    typeof candidate.toJSON === "function" ? candidate.toJSON() : candidate;
  if (typeof json !== "object" || json === null) {
    return { candidate: candidate.candidate };
  }

  const source = json as Record<string, unknown>;
  const init: RTCIceCandidateInit = {
    candidate: typeof source.candidate === "string" ? source.candidate : candidate.candidate,
  };
  if (source.sdpMid === null || typeof source.sdpMid === "string") {
    init.sdpMid = source.sdpMid;
  }
  if (
    source.sdpMLineIndex === null ||
    (typeof source.sdpMLineIndex === "number" && Number.isInteger(source.sdpMLineIndex))
  ) {
    init.sdpMLineIndex = source.sdpMLineIndex;
  }
  if (source.usernameFragment === null || typeof source.usernameFragment === "string") {
    init.usernameFragment = source.usernameFragment;
  }
  return init;
}

/**
 * Malha WebRTC de uma chamada de suporte, sem dependência de UI ou transporte.
 *
 * Convidado novo ("recém-chegado") chama `join(existentes)` e oferta a cada
 * um. Quem já estava chama `expectPeer(novo)` antes de receber a oferta. O
 * respondente nunca cria ofertas; um ICE restart pedido por ele vira um
 * `restart-request` e o ofertante faz a nova oferta, evitando glare.
 */
export class SupportCallMesh {
  private readonly selfId: string;
  private readonly options: SupportCallMeshOptions;
  private readonly maxRemotePeers: number;
  private readonly manageLocalTracks: boolean;
  private readonly rtcConfiguration: RTCConfiguration;
  private readonly peers = new Map<string, InternalPeer>();

  private localAudioTrack: MediaStreamTrack | null = null;
  private localVideoTrack: MediaStreamTrack | null = null;
  private audioMuted = false;
  private videoMuted = false;
  private closed = false;
  private lastStateKey = "";
  private mediaQueue: Promise<void> = Promise.resolve();

  constructor(options: SupportCallMeshOptions) {
    if (typeof options.selfId !== "string" || options.selfId.trim().length === 0) {
      throw new SupportCallMeshError("invalid_self_id", "selfId deve ser um identificador não vazio.");
    }

    const max = options.maxRemotePeers ?? DEFAULT_MAX_REMOTE_PEERS;
    if (!Number.isInteger(max) || max < 0 || max > DEFAULT_MAX_REMOTE_PEERS) {
      throw new SupportCallMeshError(
        "invalid_max_peers",
        `maxRemotePeers deve ser um inteiro entre 0 e ${DEFAULT_MAX_REMOTE_PEERS}.`,
      );
    }

    this.selfId = options.selfId;
    this.options = options;
    this.maxRemotePeers = max;
    this.manageLocalTracks = options.manageLocalTracks !== false;
    this.rtcConfiguration = copyRtcConfiguration(options.rtcConfiguration);

    this.emitState();
  }

  getState(): SupportCallMeshState {
    return this.buildState();
  }

  /**
   * Registra um par que ainda vai oferecer (ele entrou depois de nós).
   * Não cria oferta. Deve ser chamado antes de entregar os sinais desse par.
   */
  async expectPeer(peerId: string): Promise<void> {
    this.createPeer(peerId, "answerer");
    this.emitState();
  }

  /**
   * Entrada de um recém-chegado: cria uma conexão por participante existente,
   * anexa as tracks locais já existentes e envia uma oferta a cada um.
   */
  async join(existingPeerIds: readonly string[]): Promise<void> {
    this.assertOpen();

    const ids = [...existingPeerIds];
    if (new Set(ids).size !== ids.length) {
      throw new SupportCallMeshError("duplicate_peer", "A lista de participantes contém IDs repetidos.");
    }

    for (const peerId of ids) {
      this.assertPeerId(peerId);
      if (peerId === this.selfId) {
        throw new SupportCallMeshError("invalid_peer_id", "A malha não abre conexão consigo mesma.");
      }
      if (this.peers.has(peerId)) {
        throw new SupportCallMeshError("peer_exists", `O participante ${peerId} já está na malha.`);
      }
    }

    if (this.peers.size + ids.length > this.maxRemotePeers) {
      throw new SupportCallMeshError(
        "peer_limit",
        `A malha aceita no máximo ${this.maxRemotePeers} outros participantes.`,
      );
    }

    const created: InternalPeer[] = [];
    try {
      for (const peerId of ids) created.push(this.createPeer(peerId, "offerer"));
    } catch (error) {
      for (const peer of created) this.disposePeer(peer, false);
      this.emitState();
      throw error;
    }

    this.emitState();

    await Promise.all(
      created.map((peer) =>
        this.enqueue(peer, async () => {
          if (peer.disposed) return;
          await this.attachLocalTracks(peer);
          if (!peer.disposed) await this.negotiate(peer, false);
        }),
      ),
    );
  }

  /**
   * Entrega um sinal recebido do transporte. Retorna falso quando ele é
   * inválido, atrasado, de papel inesperado ou de um par que não existe mais.
   * Aceita o objeto do sinal ou JSON textual.
   */
  handleSignal(peerId: string, rawSignal: unknown): Promise<boolean> {
    if (this.closed) return Promise.resolve(false);
    const peer = this.peers.get(peerId);
    if (!peer || peer.disposed) return Promise.resolve(false);

    const signal = parseSupportCallMeshSignal(rawSignal);
    if (!signal) return Promise.resolve(false);

    return this.enqueue(peer, async () => {
      if (peer.disposed || this.closed) return false;

      try {
        switch (signal.kind) {
          case "offer":
            return await this.handleOffer(peer, signal);
          case "answer":
            return await this.handleAnswer(peer, signal);
          case "candidate":
            return await this.handleCandidate(peer, signal);
          case "restart-request":
            return await this.handleRestartRequest(peer, signal);
        }
      } catch (error) {
        // O par pode ter sido removido/closed enquanto uma operação assíncrona
        // estava em andamento. Nesse caso o resultado é apenas “não tratado”.
        if (peer.disposed || this.closed) return false;
        throw error;
      }
    });
  }

  setLocalAudioTrack(track: MediaStreamTrack | null): Promise<void> {
    return this.queueLocalTrack("audio", track);
  }

  setLocalVideoTrack(track: MediaStreamTrack | null): Promise<void> {
    return this.queueLocalTrack("video", track);
  }

  /** Silencia/reativa o microfone local sem renegociar nem trocar a track. */
  setAudioMuted(muted: boolean): void {
    this.assertOpen();
    this.audioMuted = Boolean(muted);
    this.applyMutedToTracks("audio", this.audioMuted);
    this.emitState();
  }

  /** Silencia/reativa o vídeo local sem renegociar. Para liberar a câmera, troque a track por null. */
  setVideoMuted(muted: boolean): void {
    this.assertOpen();
    this.videoMuted = Boolean(muted);
    this.applyMutedToTracks("video", this.videoMuted);
    this.emitState();
  }

  /**
   * Reinicia o ICE do par. O ofertante gera uma nova oferta com `iceRestart`.
   * O respondente pede ao ofertante que a gere; o pedido é absorvido e, se
   * houver negociação em andamento, disparado depois da resposta atual.
   */
  async restartPeer(peerId: string): Promise<void> {
    this.assertOpen();
    const peer = this.peers.get(peerId);
    if (!peer || peer.disposed) {
      throw new SupportCallMeshError("peer_not_found", `Participante ${peerId} não está na malha.`);
    }

    await this.enqueue(peer, async () => {
      if (peer.disposed || this.closed) return;
      if (peer.role === "answerer") {
        this.send(peer, { kind: "restart-request", generation: peer.generation });
        return;
      }
      await this.negotiate(peer, true);
    });
  }

  /** Fecha apenas as conexões com um participante que saiu. */
  removePeer(peerId: string): void {
    if (this.closed) return;
    const peer = this.peers.get(peerId);
    if (!peer) return;
    this.disposePeer(peer, true);
  }

  /**
   * Encerra a malha: fecha todos os peers, para tracks remotas (e locais, se
   * gerenciadas pela malha) e não emite mais estado. Idempotente.
   */
  close(): void {
    if (this.closed) return;
    this.closed = true;

    for (const peer of [...this.peers.values()]) this.disposePeer(peer, false);
    this.peers.clear();

    if (this.manageLocalTracks) {
      stopTrack(this.localAudioTrack);
      stopTrack(this.localVideoTrack);
    }
    this.localAudioTrack = null;
    this.localVideoTrack = null;

    this.emitState();
  }

  private assertOpen(): void {
    if (this.closed) {
      throw new SupportCallMeshError("closed", "A malha já foi encerrada.");
    }
  }

  private assertPeerId(peerId: string): void {
    if (typeof peerId !== "string" || peerId.trim().length === 0) {
      throw new SupportCallMeshError("invalid_peer_id", "peerId deve ser um identificador não vazio.");
    }
  }

  private instantiatePeerConnection(): RTCPeerConnection {
    if (this.options.peerConnectionFactory) {
      return this.options.peerConnectionFactory(this.rtcConfiguration);
    }
    if (typeof RTCPeerConnection === "undefined") {
      throw new SupportCallMeshError("webrtc_unavailable", "RTCPeerConnection não está disponível neste ambiente.");
    }
    return new RTCPeerConnection(this.rtcConfiguration);
  }

  private createPeer(peerId: string, role: SupportCallMeshRole): InternalPeer {
    this.assertOpen();
    this.assertPeerId(peerId);
    if (peerId === this.selfId) {
      throw new SupportCallMeshError("invalid_peer_id", "A malha não abre conexão consigo mesma.");
    }
    if (this.peers.has(peerId)) {
      throw new SupportCallMeshError("peer_exists", `O participante ${peerId} já está na malha.`);
    }
    if (this.peers.size >= this.maxRemotePeers) {
      throw new SupportCallMeshError(
        "peer_limit",
        `A malha aceita no máximo ${this.maxRemotePeers} outros participantes.`,
      );
    }

    const pc = this.instantiatePeerConnection();
    let audioTransceiver: RTCRtpTransceiver | null = null;
    let videoTransceiver: RTCRtpTransceiver | null = null;
    if (role === "offerer") {
      try {
        audioTransceiver = pc.addTransceiver("audio", { direction: "sendrecv" });
        videoTransceiver = pc.addTransceiver("video", { direction: "sendrecv" });
      } catch (error) {
        try {
          pc.close();
        } catch {
          // Fecha o que já foi criado antes de propagar o erro de construção.
        }
        throw error;
      }
    }

    const peer: InternalPeer = {
      id: peerId,
      role,
      pc,
      audioTransceiver,
      videoTransceiver,
      generation: 0,
      remoteAppliedGeneration: 0,
      pendingAnswerGeneration: null,
      pendingIceRestart: false,
      iceRestartTimer: null,
      iceRestartAttempts: 0,
      lastIceRestartAt: 0,
      disposed: false,
      remoteStream: null,
      remoteTracks: new Set(),
      remoteKinds: new Set(),
      candidateBuffers: new Map(),
      bufferedCandidateCount: 0,
      queue: Promise.resolve(),
    };

    this.peers.set(peerId, peer);
    this.bindPeerEvents(peer);
    void this.refreshAllVideoEncodingLimits();
    return peer;
  }

  private clearPeerIceRestartTimer(peer: InternalPeer): void {
    if (peer.iceRestartTimer !== null) {
      clearTimeout(peer.iceRestartTimer);
      peer.iceRestartTimer = null;
    }
  }

  private handlePeerConnectivityChange(peer: InternalPeer): void {
    if (peer.disposed || this.closed) return;
    const connState = peer.pc.connectionState;
    const iceState = peer.pc.iceConnectionState;

    if (connState === "connected" || iceState === "connected" || iceState === "completed") {
      this.clearPeerIceRestartTimer(peer);
      peer.iceRestartAttempts = 0;
      return;
    }

    if (connState === "failed" || iceState === "failed") {
      this.clearPeerIceRestartTimer(peer);
      this.tryAutoIceRestart(peer);
      return;
    }

    if (connState === "disconnected" || iceState === "disconnected") {
      if (peer.iceRestartTimer === null && peer.generation >= 1) {
        peer.iceRestartTimer = setTimeout(() => {
          peer.iceRestartTimer = null;
          if (peer.disposed || this.closed) return;
          const stillDisconnected =
            peer.pc.connectionState === "disconnected" ||
            peer.pc.connectionState === "failed" ||
            peer.pc.iceConnectionState === "disconnected" ||
            peer.pc.iceConnectionState === "failed";
          if (stillDisconnected) {
            this.tryAutoIceRestart(peer);
          }
        }, AUTO_ICE_RESTART_DISCONNECTED_MS);
      }
    }
  }

  private tryAutoIceRestart(peer: InternalPeer): void {
    if (peer.disposed || this.closed || peer.generation < 1) return;
    if (peer.iceRestartAttempts >= AUTO_ICE_RESTART_MAX_ATTEMPTS) return;
    const now = Date.now();
    if (peer.lastIceRestartAt > 0 && now - peer.lastIceRestartAt < AUTO_ICE_RESTART_COOLDOWN_MS) {
      return;
    }
    peer.iceRestartAttempts += 1;
    peer.lastIceRestartAt = now;
    void this.restartPeer(peer.id).catch(() => undefined);
  }

  private refreshAllVideoEncodingLimits(): Promise<void> {
    if (!this.localVideoTrack || this.closed) return Promise.resolve();
    const peerCount = this.peers.size;
    const updates: Promise<void>[] = [];
    for (const peer of this.peers.values()) {
      if (!peer.disposed && peer.videoTransceiver) {
        updates.push(applySenderEncodingLimits(peer.videoTransceiver.sender, "video", peerCount));
      }
    }
    return Promise.all(updates).then(() => undefined);
  }

  private bindPeerEvents(peer: InternalPeer): void {
    const pc = peer.pc;

    pc.onicecandidate = (event: RTCPeerConnectionIceEvent) => {
      if (peer.disposed || this.closed || !event.candidate) return;
      const init = candidateInit(event.candidate);
      if (!init.candidate || peer.generation < 1) return;
      this.send(peer, { kind: "candidate", generation: peer.generation, candidate: init });
    };

    pc.onconnectionstatechange = () => {
      if (peer.disposed || this.closed) return;
      this.handlePeerConnectivityChange(peer);
      this.emitState();
    };

    pc.oniceconnectionstatechange = () => {
      if (peer.disposed || this.closed) return;
      this.handlePeerConnectivityChange(peer);
      this.emitState();
    };

    pc.ontrack = (event: RTCTrackEvent) => {
      if (peer.disposed || this.closed) return;
      this.acceptRemoteTrack(peer, event);
    };
  }

  private acceptRemoteTrack(peer: InternalPeer, event: RTCTrackEvent): void {
    const track = event.track;
    if (!track) return;

    let stream = peer.remoteStream;
    if (!stream) {
      stream = this.createRemoteStream(event);
      peer.remoteStream = stream;
    }

    if (!stream.getTracks().some((item) => item.id === track.id)) {
      stream.addTrack(track);
    }
    peer.remoteTracks.add(track);
    if (track.kind === "audio" || track.kind === "video") peer.remoteKinds.add(track.kind);

    try {
      this.options.onRemoteStream?.(peer.id, stream);
    } catch {
      // Um observador não pode interromper a atualização de estado da malha.
    }
    this.emitState();
  }

  private createRemoteStream(event: RTCTrackEvent): MediaStream {
    if (this.options.createMediaStream) return this.options.createMediaStream();
    if (typeof MediaStream !== "undefined") return new MediaStream();

    const offered = event.streams?.find((stream) => !!stream);
    if (offered) return offered;

    throw new SupportCallMeshError(
      "media_stream_unavailable",
      "MediaStream não está disponível; informe createMediaStream.",
    );
  }

  private enqueue<T>(peer: InternalPeer, operation: () => Promise<T> | T): Promise<T> {
    const run = peer.queue.then(operation, operation);
    peer.queue = run.then(
      () => undefined,
      () => undefined,
    );
    return run;
  }

  private async attachLocalTracks(peer: InternalPeer): Promise<void> {
    const peerCount = Math.max(1, this.peers.size);
    if (this.localAudioTrack && peer.audioTransceiver) {
      await peer.audioTransceiver.sender.replaceTrack(this.localAudioTrack);
      await applySenderEncodingLimits(peer.audioTransceiver.sender, "audio", peerCount);
    }
    if (peer.disposed) return;
    if (this.localVideoTrack && peer.videoTransceiver) {
      await peer.videoTransceiver.sender.replaceTrack(this.localVideoTrack);
      await applySenderEncodingLimits(peer.videoTransceiver.sender, "video", peerCount);
    }
  }

  private getTransceiver(peer: InternalPeer, kind: LocalTrackKind): RTCRtpTransceiver | null {
    return kind === "audio" ? peer.audioTransceiver : peer.videoTransceiver;
  }

  /**
   * No respondente os transceptores só existem depois de aplicar a oferta
   * remota. O navegador NÃO reaproveita um addTransceiver feito antes dela
   * (ele criaria m-lines extras sem mid). Por isso adotamos os transceptores
   * criados pelo setRemoteDescription, mudamos a direção para sendrecv e só
   * então criamos a answer.
   */
  private adoptAnswererTransceivers(peer: InternalPeer): void {
    const transceivers = peer.pc.getTransceivers();
    const isStopped = (transceiver: RTCRtpTransceiver): boolean =>
      (transceiver as RTCRtpTransceiver & { stopped?: boolean }).stopped === true;
    const audio = transceivers.find(
      (transceiver) =>
        !isStopped(transceiver) && transceiver.receiver.track?.kind === "audio",
    );
    const video = transceivers.find(
      (transceiver) =>
        !isStopped(transceiver) && transceiver.receiver.track?.kind === "video",
    );
    if (!audio || !video) {
      throw new SupportCallMeshError(
        "missing_transceiver",
        "A oferta remota não criou os transceptores de áudio e vídeo esperados.",
      );
    }

    for (const transceiver of [audio, video]) {
      if (transceiver.direction !== "sendrecv") transceiver.direction = "sendrecv";
    }
    peer.audioTransceiver = audio;
    peer.videoTransceiver = video;
  }

  private send(peer: InternalPeer, signal: SupportCallMeshSignal): void {
    if (peer.disposed || this.closed) return;
    this.options.sendSignal(peer.id, signal);
  }

  private async negotiate(peer: InternalPeer, iceRestart: boolean): Promise<void> {
    if (peer.disposed || this.closed) return;
    const pc = peer.pc;

    if (pc.signalingState !== "stable" || peer.pendingAnswerGeneration !== null) {
      peer.pendingIceRestart = true;
      return;
    }

    const generation = peer.generation + 1;
    peer.generation = generation;
    this.discardBufferedCandidatesBelow(peer, generation);

    let localDescriptionSet = false;
    try {
      const offer = await pc.createOffer(iceRestart ? { iceRestart: true } : undefined);
      if (peer.disposed || this.closed) return;

      peer.pendingAnswerGeneration = generation;
      await pc.setLocalDescription(offer);
      localDescriptionSet = true;
      if (peer.disposed || this.closed) return;

      const sdp = pc.localDescription?.sdp ?? offer.sdp;
      if (typeof sdp !== "string" || sdp.length === 0) {
        throw new SupportCallMeshError("missing_sdp", "A oferta local saiu sem SDP.");
      }

      this.send(peer, { kind: "offer", generation, sdp, iceRestart });
      peer.pendingIceRestart = false;
      this.emitState();
    } catch (error) {
      if (peer.pendingAnswerGeneration === generation) peer.pendingAnswerGeneration = null;
      if (
        localDescriptionSet &&
        !peer.disposed &&
        !this.closed &&
        (pc.signalingState as RTCSignalingState) === "have-local-offer"
      ) {
        try {
          await pc.setLocalDescription({ type: "rollback" });
        } catch {
          // Melhor esforço: evita manter signalingState preso em have-local-offer.
        }
      }
      throw error;
    }
  }

  private async handleOffer(
    peer: InternalPeer,
    signal: SupportCallMeshOfferSignal,
  ): Promise<boolean> {
    if (peer.role !== "answerer" || signal.generation <= peer.generation) return false;

    const pc = peer.pc;
    await pc.setRemoteDescription({ type: "offer", sdp: signal.sdp });
    if (peer.disposed || this.closed) return false;

    peer.generation = signal.generation;
    peer.remoteAppliedGeneration = signal.generation;
    this.discardBufferedCandidatesBelow(peer, signal.generation);
    this.adoptAnswererTransceivers(peer);
    await this.attachLocalTracks(peer);
    if (peer.disposed || this.closed) return false;

    const answer = await pc.createAnswer();
    if (peer.disposed || this.closed) return false;
    await pc.setLocalDescription(answer);
    if (peer.disposed || this.closed) return false;

    const sdp = pc.localDescription?.sdp ?? answer.sdp;
    if (typeof sdp !== "string" || sdp.length === 0) {
      throw new SupportCallMeshError("missing_sdp", "A resposta local saiu sem SDP.");
    }

    this.send(peer, { kind: "answer", generation: signal.generation, sdp });
    await this.flushBufferedCandidates(peer, signal.generation);
    this.emitState();
    return true;
  }

  private async handleAnswer(
    peer: InternalPeer,
    signal: SupportCallMeshAnswerSignal,
  ): Promise<boolean> {
    if (
      peer.role !== "offerer" ||
      peer.pendingAnswerGeneration !== signal.generation ||
      signal.generation !== peer.generation
    ) {
      return false;
    }

    const pc = peer.pc;
    await pc.setRemoteDescription({ type: "answer", sdp: signal.sdp });
    if (peer.disposed || this.closed) return false;

    peer.pendingAnswerGeneration = null;
    peer.remoteAppliedGeneration = peer.generation;
    this.discardBufferedCandidatesBelow(peer, peer.generation);
    await this.flushBufferedCandidates(peer, peer.generation);
    this.emitState();

    if (peer.pendingIceRestart) {
      await this.negotiate(peer, true);
    }
    return true;
  }

  private async handleCandidate(
    peer: InternalPeer,
    signal: SupportCallMeshCandidateSignal,
  ): Promise<boolean> {
    if (signal.generation < peer.generation) return false;

    if (signal.generation === peer.generation && peer.remoteAppliedGeneration === signal.generation) {
      try {
        await peer.pc.addIceCandidate(signal.candidate);
        return true;
      } catch {
        if (peer.disposed || this.closed) return false;
        return false;
      }
    }

    if (peer.bufferedCandidateCount >= MAX_BUFFERED_REMOTE_CANDIDATES) return false;
    const buffer = peer.candidateBuffers.get(signal.generation) ?? [];
    buffer.push(signal.candidate);
    peer.candidateBuffers.set(signal.generation, buffer);
    peer.bufferedCandidateCount += 1;
    return true;
  }

  private async handleRestartRequest(
    peer: InternalPeer,
    signal: SupportCallMeshRestartRequestSignal,
  ): Promise<boolean> {
    if (peer.role !== "offerer" || signal.generation !== peer.generation) return false;

    if (peer.pc.signalingState === "stable" && peer.pendingAnswerGeneration === null) {
      await this.negotiate(peer, true);
    } else {
      peer.pendingIceRestart = true;
    }
    return true;
  }

  private discardBufferedCandidatesBelow(peer: InternalPeer, generation: number): void {
    for (const [bufferedGeneration, candidates] of [...peer.candidateBuffers]) {
      if (bufferedGeneration >= generation) continue;
      peer.candidateBuffers.delete(bufferedGeneration);
      peer.bufferedCandidateCount -= candidates.length;
    }
  }

  private async flushBufferedCandidates(peer: InternalPeer, generation: number): Promise<void> {
    const buffered = peer.candidateBuffers.get(generation);
    if (!buffered || buffered.length === 0) {
      peer.candidateBuffers.delete(generation);
      return;
    }

    peer.candidateBuffers.delete(generation);
    peer.bufferedCandidateCount -= buffered.length;

    for (const candidate of buffered) {
      if (peer.disposed || this.closed) return;
      try {
        await peer.pc.addIceCandidate(candidate);
      } catch {
        // Candidato obsoleto/inválido não deve derrubar a negociação inteira.
      }
    }
  }

  private queueLocalTrack(kind: LocalTrackKind, track: MediaStreamTrack | null): Promise<void> {
    const run = this.mediaQueue.then(
      () => this.applyLocalTrack(kind, track),
      () => this.applyLocalTrack(kind, track),
    );
    this.mediaQueue = run.then(
      () => undefined,
      () => undefined,
    );
    return run;
  }

  private async applyLocalTrack(
    kind: LocalTrackKind,
    track: MediaStreamTrack | null,
  ): Promise<void> {
    this.assertOpen();
    if (track && track.kind !== kind) {
      throw new SupportCallMeshError(
        "invalid_track_kind",
        `A track do tipo ${track.kind} não pode ocupar o transceptor de ${kind}.`,
      );
    }

    const previous = kind === "audio" ? this.localAudioTrack : this.localVideoTrack;
    const muted = kind === "audio" ? this.audioMuted : this.videoMuted;
    if (previous === track) {
      if (track) track.enabled = !muted;
      return;
    }

    if (track) track.enabled = !muted;
    // Atualiza a referência local antes do await para que peers criados ou
    // adotados concorrentemente por attachLocalTracks já recebam a track nova.
    if (kind === "audio") this.localAudioTrack = track;
    else this.localVideoTrack = track;

    const replaceTargets = [...this.peers.values()]
      .filter((peer) => !peer.disposed)
      .map((peer) => ({ peer, transceiver: this.getTransceiver(peer, kind) }))
      .filter(
        (target): target is { peer: InternalPeer; transceiver: RTCRtpTransceiver } =>
          target.transceiver !== null,
      );
    const results = await Promise.allSettled(
      replaceTargets.map(({ transceiver }) => transceiver.sender.replaceTrack(track)),
    );

    const failedIndex = results.findIndex(
      (result, index) => result.status === "rejected" && !replaceTargets[index]?.peer.disposed,
    );
    if (failedIndex >= 0) {
      if (kind === "audio") this.localAudioTrack = previous;
      else this.localVideoTrack = previous;
      const rollbackTargets = [...this.peers.values()]
        .filter((peer) => !peer.disposed)
        .map((peer) => this.getTransceiver(peer, kind))
        .filter((transceiver): transceiver is RTCRtpTransceiver => transceiver !== null);
      await Promise.allSettled(
        rollbackTargets.map((transceiver) => transceiver.sender.replaceTrack(previous)),
      );
      if (this.manageLocalTracks) stopTrack(track);
      if (this.closed) {
        throw new SupportCallMeshError("closed", "A malha já foi encerrada.");
      }
      const failure = results[failedIndex];
      throw failure?.status === "rejected" ? failure.reason : new Error("replaceTrack falhou.");
    }

    if (this.closed) {
      if (kind === "audio") this.localAudioTrack = null;
      else this.localVideoTrack = null;
      if (this.manageLocalTracks) stopTrack(track);
      throw new SupportCallMeshError("closed", "A malha já foi encerrada.");
    }

    // Reconcilia peers que adotaram transceptores enquanto o replaceTrack estava em voo.
    const replacedPeers = new Set(replaceTargets.map((target) => target.peer));
    const lateTargets = [...this.peers.values()]
      .filter((peer) => !peer.disposed && !replacedPeers.has(peer))
      .map((peer) => this.getTransceiver(peer, kind))
      .filter(
        (transceiver): transceiver is RTCRtpTransceiver =>
          transceiver !== null && transceiver.sender.track !== track,
      );
    if (lateTargets.length > 0) {
      await Promise.allSettled(
        lateTargets.map((transceiver) => transceiver.sender.replaceTrack(track)),
      );
    }

    if (track) {
      const peerCount = Math.max(1, this.peers.size);
      const activeSenders = [...this.peers.values()]
        .filter((peer) => !peer.disposed)
        .map((peer) => this.getTransceiver(peer, kind)?.sender)
        .filter((sender): sender is RTCRtpSender => Boolean(sender));
      await Promise.allSettled(
        activeSenders.map((sender) => applySenderEncodingLimits(sender, kind, peerCount)),
      );
    }

    if (this.manageLocalTracks && previous && previous !== track) stopTrack(previous);
    this.emitState();
  }

  private applyMutedToTracks(kind: LocalTrackKind, muted: boolean): void {
    const localTrack = kind === "audio" ? this.localAudioTrack : this.localVideoTrack;
    if (localTrack) localTrack.enabled = !muted;

    for (const peer of this.peers.values()) {
      if (peer.disposed) continue;
      const track = this.getTransceiver(peer, kind)?.sender.track;
      if (track) track.enabled = !muted;
    }
  }

  private snapshotPeer(peer: InternalPeer): SupportCallMeshPeerSnapshot {
    return {
      peerId: peer.id,
      role: peer.role,
      generation: peer.generation,
      connectionState: peer.pc.connectionState ?? "new",
      iceConnectionState: peer.pc.iceConnectionState ?? "new",
      hasRemoteAudio: peer.remoteKinds.has("audio"),
      hasRemoteVideo: peer.remoteKinds.has("video"),
    };
  }

  private phaseFor(peers: readonly SupportCallMeshPeerSnapshot[]): SupportCallMeshPhase {
    if (this.closed) return "closed";
    if (peers.length === 0) return "idle";

    const states = peers.map((peer) => peer.connectionState);
    if (states.every((state) => state === "connected")) return "connected";
    if (states.every((state) => state === "failed" || state === "closed")) return "failed";
    if (states.some((state) => state === "connected" || state === "failed" || state === "disconnected")) {
      return "degraded";
    }
    return "connecting";
  }

  private buildState(): SupportCallMeshState {
    const peers = [...this.peers.values()]
      .filter((peer) => !peer.disposed)
      .sort((left, right) => left.id.localeCompare(right.id))
      .map((peer) => this.snapshotPeer(peer));

    return {
      selfId: this.selfId,
      phase: this.phaseFor(peers),
      peers,
      localAudioMuted: this.audioMuted,
      localVideoMuted: this.videoMuted,
      hasLocalAudioTrack: this.localAudioTrack !== null,
      hasLocalVideoTrack: this.localVideoTrack !== null,
    };
  }

  private emitState(): void {
    const state = this.buildState();
    const key = JSON.stringify(state);
    if (key === this.lastStateKey) return;
    this.lastStateKey = key;
    try {
      this.options.onState?.(state);
    } catch {
      // Um observador não pode quebrar o ciclo de vida da chamada.
    }
  }

  private disposePeer(peer: InternalPeer, emit: boolean): void {
    if (peer.disposed) return;
    peer.disposed = true;
    this.clearPeerIceRestartTimer(peer);

    const pc = peer.pc;
    pc.onicecandidate = null;
    pc.onconnectionstatechange = null;
    pc.oniceconnectionstatechange = null;
    pc.ontrack = null;
    try {
      pc.close();
    } catch {
      // A conexão já pode estar fechada; o restante do cleanup continua.
    }

    const tracks = new Set<MediaStreamTrack>(peer.remoteTracks);
    if (peer.remoteStream) {
      try {
        for (const track of peer.remoteStream.getTracks()) tracks.add(track);
      } catch {
        // Stream sintético pode não expor getTracks; as tracks já estão no Set.
      }
    }
    for (const track of tracks) stopTrack(track);

    peer.remoteTracks.clear();
    peer.remoteKinds.clear();
    peer.remoteStream = null;
    peer.candidateBuffers.clear();
    peer.bufferedCandidateCount = 0;
    peer.remoteAppliedGeneration = 0;
    peer.pendingAnswerGeneration = null;
    peer.pendingIceRestart = false;

    if (this.peers.get(peer.id) === peer) this.peers.delete(peer.id);
    if (!this.closed) void this.refreshAllVideoEncodingLimits();
    if (emit) this.emitState();
  }
}
