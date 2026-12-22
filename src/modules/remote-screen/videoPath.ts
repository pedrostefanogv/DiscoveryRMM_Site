// Política (pura, testável) do caminho de vídeo do viewer remoto.
//
// MOTIVAÇÃO (bug do freeze em 0 FPS):
//  - O <video> do track RTP só aparecia quando getVideoPlaybackQuality()
//    .totalVideoFrames crescia; sem IDR decodificável o canvas ficava com o
//    último quadro para sempre e o HUD em 0 FPS.
//  - Pintar um frame no canvas DESLIGAVA o RTP (prioridade último-que-escreveu)
//    — um patch de dirty-rect vindo por NATS derrubava o caminho de vídeo bom.
//
// Aqui ficam as regras, sem React/DOM, para poderem ser testadas em vitest:
//  1. Path explícito: 'canvas' | 'video' | 'suspended' + histerese (um frame de
//     canvas NUNCA derruba o vídeo; só stall/timeout, video-suspend ou o
//     usuário trocam de caminho).
//  2. Watchdog de stall do RTP (keyframe em 2 s sem crescimento; video-suspend
//     uma única vez em ~4 s).
//  3. FPS honesto do caminho ATIVO (nunca 0 FPS com frames decodificados).

export type VideoPath = 'canvas' | 'video' | 'suspended';

/** Sem crescimento de framesDecoded por este tempo → pede keyframe. */
export const RTP_STALL_KEYFRAME_MS = 2000;
/** Sem crescimento por este tempo (total, desde o último crescimento) → video-suspend. */
export const RTP_STALL_SUSPEND_MS = 4000;

export type RtpWatchdogAction = 'none' | 'keyframe' | 'suspend';

/**
 * Watchdog de stall do caminho RTP (WebRTC).
 *
 * Amostrado a cada 1 s com `framesDecoded` de getVideoStats():
 *  - 2 s sem crescimento  → 'keyframe' (uma vez por episódio de stall);
 *  - 4 s sem crescimento  → 'suspend' (uma vez por episódio de stall);
 *  - frames voltaram a crescer → estado limpo (pode armar de novo).
 *
 * Nunca repete em loop: cada ação é emitida no máximo uma vez até que haja
 * crescimento. `framesDecoded === null` (peer sem estatística) NÃO conta como
 * stall — ausência de dados não é prova de congelamento.
 */
export class RtpStallWatchdog {
  private lastFrames: number | null = null;
  private lastGrowthMs: number | null = null;
  private keyframeRequested = false;
  private suspendRequested = false;

  reset(): void {
    this.lastFrames = null;
    this.lastGrowthMs = null;
    this.keyframeRequested = false;
    this.suspendRequested = false;
  }

  /** true depois de um episódio de stall ter pedido video-suspend. */
  get suspended(): boolean {
    return this.suspendRequested;
  }

  sample(framesDecoded: number | null, nowMs: number = Date.now()): RtpWatchdogAction {
    if (framesDecoded === null || !Number.isFinite(framesDecoded)) return 'none';

    const grew = this.lastFrames === null || framesDecoded > this.lastFrames;
    const reset = this.lastFrames !== null && framesDecoded < this.lastFrames;
    if (grew || reset) {
      this.lastFrames = framesDecoded;
      this.lastGrowthMs = nowMs;
      this.keyframeRequested = false;
      this.suspendRequested = false;
      return 'none';
    }

    const stalledForMs = this.lastGrowthMs === null ? 0 : nowMs - this.lastGrowthMs;
    if (!this.keyframeRequested && stalledForMs >= RTP_STALL_KEYFRAME_MS) {
      this.keyframeRequested = true;
      return 'keyframe';
    }
    if (!this.suspendRequested && stalledForMs >= RTP_STALL_SUSPEND_MS) {
      this.suspendRequested = true;
      return 'suspend';
    }
    return 'none';
  }
}

export interface VideoPathInput {
  current: VideoPath;
  /** O track de vídeo WebRTC existe (onVideoTrack recebido). */
  hasTrack: boolean;
  /** getVideoPlaybackQuality().totalVideoFrames (acumulado). */
  totalDecodedFrames: number;
  /** O acumulado cresceu nesta amostra. */
  decodedFramesGrew: boolean;
  /** O watchdog concluiu que o track é inutilizável e pediu video-suspend. */
  stallSuspended: boolean;
  /** O operador clicou em 'Retomar vídeo' (video-resume). */
  userWantsVideo?: boolean;
}

export interface VideoPathDecision {
  path: VideoPath;
  reason: string;
}

/**
 * Decide o caminho ativo com histerese determinística.
 *
 * Regras (nesta ordem):
 *  - sem track → 'canvas';
 *  - usuário pediu retomar → 'video' se já houver quadro decodificado, senão
 *    segue no canvas até o primeiro quadro;
 *  - stall confirmado → 'suspended' (volta a exibir o canvas);
 *  - já em 'video' → MANTÉM 'video' (um frame de canvas não derruba o vídeo);
 *  - em 'suspended' → volta para 'video' quando os frames voltarem a crescer;
 *  - em 'canvas' → vai para 'video' só quando o track existir E houver quadro
 *    decodificado.
 */
export function resolveVideoPath(input: VideoPathInput): VideoPathDecision {
  const { current, hasTrack, totalDecodedFrames, decodedFramesGrew, stallSuspended } = input;
  const userWantsVideo = input.userWantsVideo === true;
  if (!hasTrack) return { path: 'canvas', reason: 'sem track RTP' };

  const decodable = decodedFramesGrew || totalDecodedFrames > 0;
  if (userWantsVideo) {
    return decodable
      ? { path: 'video', reason: 'usuário pediu retomar o vídeo' }
      : { path: 'canvas', reason: 'retomada pedida, aguardando quadro decodificado' };
  }
  if (stallSuspended) return { path: 'suspended', reason: 'stall do RTP (video-suspend enviado)' };
  if (current === 'video') return { path: 'video', reason: 'histerese: mantém o vídeo' };
  if (current === 'suspended') {
    // O acumulado > 0 NÃO basta para voltar: ele pode ser histórico de antes do
    // stall. Só um crescimento NOVO prova que o track voltou a ser utilizável.
    return decodedFramesGrew
      ? { path: 'video', reason: 'frames RTP voltaram a ser decodificados' }
      : { path: 'suspended', reason: 'aguardando quadro decodificado' };
  }
  return decodable
    ? { path: 'video', reason: 'primeiro quadro RTP decodificado' }
    : { path: 'canvas', reason: 'track presente sem quadro decodificado' };
}

/**
 * VIEWER SEMPRE EM CANVAS (2026-12-18): o <video> NÃO é mais camada de exibição.
 * Ele existe apenas como decodificador nativo do track RTP, absoluto e ATRÁS do
 * canvas (que é opaco e cobre tudo). Exibir os dois lado a lado no inline-flex
 * quebrava o layout (overflow-hidden clipando o vídeo em tamanho natural).
 * Mantida a função para compatibilidade da API de política.
 */
export function isVideoLayerVisible(_path: VideoPath, _hasTrack: boolean): boolean {
  return false;
}

/** O canvas é SEMPRE a única camada visível do viewer. */
export function isCanvasLayerVisible(_path: VideoPath): boolean {
  return true;
}

export interface ActiveFpsInput {
  path: VideoPath;
  /** Δ de getVideoPlaybackQuality().totalVideoFrames na última janela de 1 s. */
  rtpDelta: number;
  /** Frames de canvas/HVID pintados na última janela de 1 s. */
  canvasDelta: number;
  totalDecodedFrames: number;
  /** Último FPS não-zero exibido (para não piscar 0 com frames decodificados). */
  lastFps: number;
  /**
   * O watchdog de stall já confirmou que o RTP parou (≥2 s sem crescimento).
   * Com stall confirmado NÃO seguramos mais o último FPS: exibir um número
   * de frames que não chegam é mentir para o operador.
   */
  rtpStalled?: boolean;
}

export interface ActiveFpsResult {
  fps: number;
  source: 'rtp' | 'canvas' | 'held';
}

/**
 * FPS do caminho ATIVO, medido na janela de 1 s.
 *
 * - 'video': Δ de totalVideoFrames. Se a amostra der 0 mas já houver frames
 *   decodificados (totalVideoFrames > 0), mantém o último valor não-zero — o
 *   HUD nunca imprime 0 FPS com frames decodificados (o stall real é tratado
 *   pelo watchdog, que troca o caminho em ~4 s).
 * - 'canvas'/'suspended': contador de frames de canvas/HVID; se ele zerar mas o
 *   RTP estiver decodificando, usa o Δ do RTP (nunca 0 FPS com frames vivos).
 */
export function resolveActiveFps(input: ActiveFpsInput): ActiveFpsResult {
  const { path, rtpDelta, canvasDelta, totalDecodedFrames, lastFps } = input;
  const rtpStalled = input.rtpStalled === true;
  if (path === 'video') {
    if (rtpDelta > 0) return { fps: rtpDelta, source: 'rtp' };
    // Segura o último valor só enquanto o stall NÃO foi confirmado (evita
    // piscar 0 em intervalos curtos sem novo quadro).
    if (!rtpStalled && totalDecodedFrames > 0 && lastFps > 0) {
      return { fps: lastFps, source: 'held' };
    }
    return { fps: 0, source: 'rtp' };
  }
  if (canvasDelta > 0) return { fps: canvasDelta, source: 'canvas' };
  if (rtpDelta > 0) return { fps: rtpDelta, source: 'rtp' };
  return { fps: 0, source: 'canvas' };
}

export interface VideoFpsDeltaInput {
  /** requestVideoFrameCallback disponível: existe contador POR JANELA confiável. */
  usesRvfc: boolean;
  /** Quadros de vídeo apresentados DENTRO da janela de 1 s (contador por janela). */
  windowFrames: number;
  /** totalVideoFrames acumulado do <video> (ou contador alternativo do Safari). */
  totalDecodedFrames: number;
  /** Base anterior do Δ acumulado. */
  lastTotalFrames: number;
}

export interface VideoFpsDeltaResult {
  /** Quadros de vídeo no último segundo (Δ do HUD). */
  delta: number;
  /** Nova base acumulada a guardar para o próximo tile. */
  nextLastTotalFrames: number;
}

/**
 * Calcula o Δ de quadros de vídeo da janela de 1 s do HUD.
 *
 * REGRESSÃO (bug do "0 FPS em modo vídeo", 2026-12-18): o Δ era sempre
 * `totalVideoFrames − lastTotalFrames`, e o `ontimeupdate` (~4×/s) reescrevia
 * `lastTotalFrames`. O tick de 1 Hz media então só os quadros desde o último
 * timeupdate → quase sempre 0 com o vídeo fluindo.
 * Com rVFC, o Δ vem do contador POR JANELA e é imune a quem mexe na base
 * acumulada. Sem rVFC (Safari), cai no Δ acumulado.
 */
export function resolveVideoFpsDelta(input: VideoFpsDeltaInput): VideoFpsDeltaResult {
  if (input.usesRvfc) {
    return {
      delta: Math.max(0, input.windowFrames),
      nextLastTotalFrames: input.totalDecodedFrames,
    };
  }
  return {
    delta: Math.max(0, input.totalDecodedFrames - input.lastTotalFrames),
    nextLastTotalFrames: input.totalDecodedFrames,
  };
}
export interface AgentFpsLike {
  effectiveFps?: number | null;
  profileFps?: number | null;
  totalFrames?: number | null;
}

/** 0 no agente significa 'sem limite' — nunca exibir '0 FPS' nesse caso. */
export function formatAgentFps(value: number | null | undefined): string {
  return typeof value === 'number' && Number.isFinite(value) && value > 0
    ? String(value)
    : 'ilimitado';
}

export function buildAgentFpsTitle(m: AgentFpsLike): string {
  const total = typeof m.totalFrames === 'number' ? m.totalFrames : 0;
  return `Resolução da tela remota — agent ${formatAgentFps(m.effectiveFps)}/${formatAgentFps(m.profileFps)} FPS · frames #${total}`;
}

/** Campos NOVOS e OPCIONAIS do evento `metrics` (agentes antigos não enviam). */
export interface AgentRtpMetricsLike {
  rtpBound?: boolean;
  /** Nº de AMOSTRAS de vídeo entregues ao track RTP (o agente fragmenta em N pacotes). */
  rtpSamples?: number;
  /** Compat: agentes antigos chamavam a mesma contagem de "rtpPackets". */
  rtpPackets?: number;
  rtpBytes?: number;
  videoSkips?: number;
  videoIdr?: number;
  videoDisabled?: boolean;
  /** Prova positiva de recebimento do agente (ex.: 'video_ready' | 'rtcp'). */
  videoProof?: string | boolean;
  videoFallbackReason?: string;
}

export interface VideoReadyInput {
  /** Já enviamos video-ready para o track atual. */
  alreadySent: boolean;
  /** getVideoPlaybackQuality().totalVideoFrames (ou contador de frames apresentados). */
  totalDecodedFrames: number;
  /** getVideoStats().framesDecoded (null/undefined quando indisponível). */
  statsFramesDecoded?: number | null;
}

/**
 * Prova POSITIVA de que o caminho RTP está entregando imagem: um quadro
 * decodificado/apresentado, pela via do elemento OU pela estatística do RTP.
 * O agente usa essa prova (video-ready ou RTCP RR) para não suspender um
 * caminho que está bom (sem prova, ele suspende o vídeo em ~6 s).
 */
export function hasVideoProof(input: VideoReadyInput): boolean {
  if (input.totalDecodedFrames > 0) return true;
  return typeof input.statsFramesDecoded === 'number' && input.statsFramesDecoded > 0;
}

/** Envia video-ready UMA vez por track, somente com prova positiva. */
export function shouldSendVideoReady(input: VideoReadyInput): boolean {
  return !input.alreadySent && hasVideoProof(input);
}

/** Title extra com o estado RTP reportado pelo agente (null se nada chegou). */
export function buildAgentRtpTitle(m: AgentRtpMetricsLike): string | null {
  const parts: string[] = [];
  if (typeof m.rtpBound === 'boolean') parts.push(m.rtpBound ? 'RTP ligado' : 'RTP desligado');
  // Nome honesto: é contagem de AMOSTRAS (quadros) entregues ao track, não de
  // pacotes RTP. Mantém leitura de "rtpPackets" para agentes antigos.
  const samples = typeof m.rtpSamples === 'number' ? m.rtpSamples : m.rtpPackets;
  if (typeof samples === 'number') parts.push(`amostras ${samples}`);
  if (typeof m.rtpBytes === 'number') parts.push(`bytes ${m.rtpBytes}`);
  if (typeof m.videoIdr === 'number') parts.push(`IDR ${m.videoIdr}`);
  if (typeof m.videoSkips === 'number') parts.push(`skips ${m.videoSkips}`);
  if (typeof m.videoDisabled === 'boolean') {
    parts.push(m.videoDisabled ? 'vídeo desabilitado' : 'vídeo habilitado');
  }
  if (m.videoProof !== undefined && m.videoProof !== '') parts.push(`prova: ${String(m.videoProof)}`);
  if (typeof m.videoFallbackReason === 'string' && m.videoFallbackReason.length > 0) {
    parts.push(`fallback: ${m.videoFallbackReason}`);
  }
  return parts.length > 0 ? parts.join(' · ') : null;
}
/** Campos de IDENTIFICAÇÃO do pipeline publicados pelo agente. */
export interface PipelineInfoLike {
  videoCodec?: string;
  videoBackend?: string;
  videoHW?: boolean;
  videoStreamPath?: string;
  capturer?: string;
  capturerHW?: boolean;
  tileMode?: boolean;
  videoDisabled?: boolean;
  rtpBound?: boolean;
  videoFallbackReason?: string;
}

/**
 * Rótulo CURTO do que está na tela:
 *   "Vídeo H264 · HW"  → codec nativo acelerado por hardware;
 *   "Vídeo H264 · SW"  → codec nativo em software (OpenH264);
 *   "Frames · DXGI"    → pipeline de frames (WebP/JPEG) sobre a captura DXGI;
 *   "Frames · GDI"     → captura GDI (fallback sem GPU).
 *
 * Existe porque o operador via só "0 FPS" e não tinha como saber se estava
 * num decode por hardware, num software lento ou no fallback de frames.
 * Devolve null quando o agente ainda não reportou nada (agente antigo).
 */
export function buildPipelineLabel(m: PipelineInfoLike): string | null {
  const codec = typeof m.videoCodec === "string" ? m.videoCodec.toUpperCase() : "";
  const suspended = m.videoDisabled === true || (m.videoStreamPath ?? "").startsWith("frames-suspended");
  const capture = typeof m.capturer === "string" && m.capturer.length > 0
    ? m.capturer.toUpperCase() + (m.capturerHW ? " HW" : "")
    : "";
  if (suspended) {
    // Vídeo suspenso: a tela está andando pelo pipeline de frames.
    return capture ? `Frames · ${capture} (vídeo suspenso)` : "Frames (vídeo suspenso)";
  }
  if (codec && m.rtpBound === true) {
    return `Vídeo ${codec} · ${m.videoHW ? "HW" : "SW"}`;
  }
  if (capture) return `Frames · ${capture}${m.tileMode ? " · tiles" : ""}`;
  if (codec) return `Vídeo ${codec} · ${m.videoHW ? "HW" : "SW"} (sem track)`;
  return null;
}

/** Selo curto de qualidade: vídeo mostra taxa; só o fallback mostra percentual. */
export interface AgentQualityBadgeLike {
  videoCodec?: string;
  videoHW?: boolean;
  videoBitrateTargetKbps?: number;
  imageQuality: number;
  videoDisabled?: boolean;
  videoStreamPath?: string;
}

export function buildAgentQualityBadge(m: AgentQualityBadgeLike): string {
  if (hasActiveAgentVideoQuality(m)) {
    const kbps = typeof m.videoBitrateTargetKbps === 'number' ? m.videoBitrateTargetKbps : 0;
    return `${(m.videoCodec ?? '').toUpperCase()} ${m.videoHW ? 'HW' : 'SW'} · ${kbps} kbps`;
  }
  return `Qual. ${m.imageQuality}%`;
}

export function hasActiveAgentVideoQuality(m: AgentQualityBadgeLike): boolean {
  const suspended = m.videoDisabled === true || (m.videoStreamPath ?? '').startsWith('frames-suspended');
  return !suspended && typeof m.videoCodec === 'string' && m.videoCodec.length > 0;
}


/** Detalhes completos do pipeline (title/tooltip do rótulo). */
export function buildPipelineTitle(m: PipelineInfoLike): string | null {
  const parts: string[] = [];
  if (typeof m.videoCodec === "string" && m.videoCodec.length > 0) {
    parts.push(`codec ${m.videoCodec.toUpperCase()}${typeof m.videoHW === "boolean" ? (m.videoHW ? " (hardware)" : " (software)") : ""}`);
  }
  if (typeof m.videoBackend === "string" && m.videoBackend.length > 0) parts.push(`encoder ${m.videoBackend}`);
  if (typeof m.rtpBound === "boolean") parts.push(m.rtpBound ? "track RTP ligado" : "track RTP não ligado");
  if (typeof m.videoStreamPath === "string" && m.videoStreamPath.length > 0) parts.push(`caminho ${m.videoStreamPath}`);
  if (typeof m.capturer === "string" && m.capturer.length > 0) {
    parts.push(`captura ${m.capturer.toUpperCase()}${m.capturerHW ? " (dirty rects por hardware)" : ""}`);
  }
  if (typeof m.tileMode === "boolean") parts.push(m.tileMode ? "tile-mode ligado" : "tile-mode desligado");
  if (m.videoDisabled === true) parts.push("vídeo suspenso pelo watchdog/viewer");
  if (typeof m.videoFallbackReason === "string" && m.videoFallbackReason.length > 0) {
    parts.push(`motivo: ${m.videoFallbackReason}`);
  }
  return parts.length > 0 ? parts.join(" · ") : null;
}
