import { useCallback, useEffect, useImperativeHandle, useLayoutEffect, useRef, useState, type Ref } from 'react';
import toast from 'react-hot-toast';
import { Icon } from '@/components/ui';
import { fullscreenApi } from '@/utils/fullscreen';
import type { RemoteSessionResponse } from '@/api/remote-sessions';
import { RemoteWebRtcPeer } from '@/modules/remote-shared/webrtcPeer';
import {
  WebCodecsScreenDecoder,
  parseHvidPayload,
} from './webcodecsDecoder';
import {
  buildViewerRemoteControlEnvelope,
  decodeRemoteControlEnvelope,
  type RemoteSessionControlEnvelope,
} from '@/api/remoteSessionControl';
import { buildSpecialKeyInput } from './specialKeys';
import { buildWebRtcCongestionSample, type WebRtcStatsBaseline } from './networkFeedback';

// Pixels por unidade de WheelEvent.deltaMode (DOM_DELTA_*). O browser que usa
// modo linha/página manda deltas pequenos (1..3) que, crus, quase não movem o
// scroll remoto. Os fatores são heurística de mercado (a spec não os define).
const WHEEL_DELTA_UNITS: Record<number, number> = {
  0: 1, // DOM_DELTA_PIXEL
  1: 20, // DOM_DELTA_LINE
  2: 800, // DOM_DELTA_PAGE
};
import {
  RtpStallWatchdog,
  buildAgentFpsTitle,
  buildAgentQualityBadge,
  hasActiveAgentVideoQuality,
  buildAgentRtpTitle,
  buildPipelineLabel,
  buildPipelineTitle,
  computeDisplayDimensions,
  resolveActiveFps,
  resolveVideoFpsDelta,
  resolveVideoPath,
  shouldSendVideoReady,
  type VideoPath,
} from './videoPath';
import {
  buildInputLockCommand,
  buildInputLockQuery,
  describeInputLockEvent,
  parseInputLockChanged,
  type InputLockChangedState,
} from './inputLock';
import AnnotationCanvas from './annotations/AnnotationCanvas';
import AnnotationToolbar from './annotations/AnnotationToolbar';
import {
  buildClearAnnotationsCommand,
  buildUndoAnnotationCommand,
  DEFAULT_ANNOTATION_SETTINGS,
  type AnnotationAddCommand,
  type AnnotationCommand,
  type AnnotationSettings,
} from './annotations/types';
import {
  clampToolbarPosition,
  clearStoredToolbarPosition,
  readStoredToolbarPosition,
  storeToolbarPosition,
  type ToolbarPosition,
} from './annotations/toolbarPosition';

interface FrameHeader {
  seq: number;
  ts: number;
  width: number;
  height: number;
}

interface RemoteScreenViewerProps {
  natsSubject?: string;
  /** Id da sessão (envelopes tipados do .control exigem sessionId). */
  sessionId?: string;
  natsUrl?: string;
  jwt?: string;
  nkeySeed?: string;
  quality: string;
  codec: string;
  webrtc?: RemoteSessionResponse['webrtc'];
  onError?: (msg: string) => void;
  onLatency?: (rttMs: number) => void;
  onMonitors?: (monitors: MonitorInfo[]) => void;
  /** Métricas periódicas do agent (fps, qualidade efetiva etc.) — para exibição no pai. */
  onMetrics?: (metrics: AgentMetrics | null) => void;
  /** Notifica que a sessão foi encerrada/erro no agent (para o pai exibir aviso/reconectar). */
  onSessionEnded?: (reason: string) => void;
  /** Callback do pai para criar uma nova sessão ao clicar em Reconectar no overlay de sessão encerrada. */
  onReconnect?: () => void;
  /** Escala controlada externamente ('fit' | '100%'). Se omitido, gerencia internamente. */
  scale?: 'fit' | '100%';
  /** Callback para alternar o fullscreen (o pai controla o estado). */
  onToggleFullscreen?: () => void;
  /** Indica se está em fullscreen (para o rótulo do botão). */
  isFullscreen?: boolean;
  /**
   * Modo do cursor: 'local' (padrão) mostra só o cursor do navegador;
   * 'remote' mostra só o cursor da máquina remota; 'both' mostra os dois.
   */
  cursorMode?: 'remote' | 'local' | 'both';
  /**
   * Handle imperativo para os controles que moram no RODAPÉ do pai
   * (bloqueio de entrada e teclas especiais) — o envio depende do WebSocket
   * que só existe dentro deste componente.
   */
  ref?: Ref<RemoteScreenViewerHandle>;
  /** Estado do bloqueio de entrada, para o indicador no rodapé do pai. */
  onInputLockStateChange?: (state: InputLockChangedState | null) => void;
  /** Modo de anotação visual sobre a tela remota. */
  annotating?: boolean;
  /** Notifica quando o usuário sai do modo anotação (Esc / botão Controlar). */
  onAnnotatingChange?: (active: boolean) => void;
  /** Indica se a aba Tela está ativa/visível no container pai (evita input/decode oculto). */
  active?: boolean;
}

export interface RemoteScreenViewerHandle {
  /** Envia uma combinação de teclas especiais (id da allow-list). */
  sendSpecialKey: (id: string) => void;
  /** Trava (true) ou destrava (false) a entrada da máquina remota. */
  setInputLock: (locked: boolean) => void;
  /** Limpa todas as anotações visuais na tela remota. */
  clearAnnotations: () => void;
}

export interface MonitorInfo {
  index: number;
  x: number;
  y: number;
  width: number;
  height: number;
  name: string;
  isPrimary: boolean;
}

interface AgentMetrics {
  effectiveFps: number;
  profileFps: number;
  quality: string;
  imageQuality: number;
  resolution: string;
  compressionRatio: number;
  avgEncodeMs: number;
  frameBytesAvg: number;
  framesSent5s: number;
  framesSkipped5s: number;
  totalFrames: number;
  // Campos NOVOS e OPCIONAIS do caminho RTP/WebRTC (agentes antigos não os
  // enviam) — telemetria do HUD, sempre tratar como possivelmente ausentes.
  rtpBound?: boolean;
  // Identificação do pipeline (codec/backend/HW/captura) — usada no rótulo do
  // HUD para o operador saber O QUE está vendo.
  videoCodec?: string;
  videoBackend?: string;
  videoHW?: boolean;
  videoStreamPath?: string;
  videoDisabled?: boolean;
  /** Alvo/resultado do controlador único de bitrate do vídeo (agentes novos). */
  videoBitrateTargetKbps?: number;
  videoBitrateAppliedKbps?: number;
  videoRateLimiter?: string;
  videoRateError?: string;
  capturer?: string;
  capturerHW?: boolean;
  tileMode?: boolean;
  /** Nº de AMOSTRAS de vídeo entregues ao track RTP (nome novo do agente). */
  rtpSamples?: number;
  /** Compat: agentes antigos chamavam a mesma contagem de "rtpPackets". */
  rtpPackets?: number;
  rtpBytes?: number;
  videoSkips?: number;
  videoIdr?: number;
  videoFallbackReason?: string;
}

// Navegadores sem getVideoPlaybackQuality (ex.: Safari) — o contador
// alternativo de frames apresentados mantém HUD/watchdog honestos.
type VideoFrameCallbackVideo = HTMLVideoElement & {
  requestVideoFrameCallback?: (cb: () => void) => number;
  cancelVideoFrameCallback?: (handle: number) => void;
};

const CRLF = new Uint8Array([13, 10]);
const SHARED_TEXT_ENCODER = new TextEncoder();
const SHARED_TEXT_DECODER = new TextDecoder();
const MAX_JUMBO_FRAME_BYTES = 16 * 1024 * 1024;
const WEBRTC_FRAG_MAGIC = 0x46524147; // "FRAG"
const NATS_FRAG_V2_MAGIC = 0x44465232; // "DFR2"
const FRAG_STALE_TIMEOUT_MS = 2000;

// Tempo máximo para o agent confirmar uma tecla especial no .event antes de o
// viewer avisar que o agent pode não suportar o evento "keycombo" (agent
// antigo). O envio é fire-and-forget, então sem este aviso o clique pareceria
// simplesmente "não fazer nada".
const SPECIAL_KEY_ACK_TIMEOUT_MS = 3000;

export function computeFrameLatencyMs(ts32: number, nowMs: number = Date.now()): number {
  const now32 = nowMs >>> 0;
  const rawLat = (now32 - (ts32 >>> 0)) | 0;
  return rawLat >= 0 && rawLat < 60_000 ? rawLat : 0;
}

export function isNewerSeq(seq: number, lastSeq: number): boolean {
  if (lastSeq === 0) return true;
  return ((seq - lastSeq) | 0) > 0;
}

export interface WebRtcFragHeader {
  frameSeq: number;
  totalLen: number;
  offset: number;
  fragIdx: number;
  fragCnt: number;
  payloadOffset: number;
}

export function parseWebRtcFragHeader(buf: ArrayBuffer): WebRtcFragHeader | null {
  if (buf.byteLength < 20) return null;
  const view = new DataView(buf);
  if (view.getUint32(0, false) !== WEBRTC_FRAG_MAGIC) return null;
  return {
    frameSeq: view.getUint32(4, false),
    totalLen: view.getUint32(8, false),
    offset: view.getUint32(12, false),
    fragIdx: view.getUint16(16, false),
    fragCnt: view.getUint16(18, false),
    payloadOffset: 20,
  };
}

/**
 * Faz o parse de fragmentos NATS `.frame.frag`:
 *  - v2 ("DFR2", 20B): [magic:4][frameSeq:4][totalLen:4][offset:4][fragIdx:2][fragCnt:2]
 *  - legado (12B):     [totalLen:4][offset:4][fragIdx:2][fragCnt:2] (frameSeq = 0)
 */
export function parseNatsFragHeader(buf: ArrayBuffer): WebRtcFragHeader | null {
  if (buf.byteLength < 12) return null;
  const view = new DataView(buf);
  if (buf.byteLength >= 20 && view.getUint32(0, false) === NATS_FRAG_V2_MAGIC) {
    return {
      frameSeq: view.getUint32(4, false),
      totalLen: view.getUint32(8, false),
      offset: view.getUint32(12, false),
      fragIdx: view.getUint16(16, false),
      fragCnt: view.getUint16(18, false),
      payloadOffset: 20,
    };
  }
  return {
    frameSeq: 0,
    totalLen: view.getUint32(0, false),
    offset: view.getUint32(4, false),
    fragIdx: view.getUint16(8, false),
    fragCnt: view.getUint16(10, false),
    payloadOffset: 12,
  };
}

function findCrlf(data: Uint8Array<ArrayBufferLike>, fromIndex = 0): number {
  for (let index = fromIndex; index <= data.length - CRLF.length; index++) {
    if (data[index] === CRLF[0] && data[index + 1] === CRLF[1]) return index;
  }
  return -1;
}

function decodeFrameHeader(data: ArrayBuffer): FrameHeader | null {
  if (data.byteLength < 12) return null;
  const view = new DataView(data);
  return {
    seq: view.getUint32(0, false),
    ts: view.getUint32(4, false),
    width: view.getUint16(8, false),
    height: view.getUint16(10, false),
  };
}

export default function RemoteScreenViewer({
  natsSubject,
  sessionId,
  natsUrl,
  jwt,
  nkeySeed: _nkeySeed,
  codec,
  webrtc,
  onError,
  onLatency,
  onMonitors,
  onMetrics,
  onSessionEnded,
  onReconnect,
  scale: controlledScale,
  onToggleFullscreen,
  isFullscreen,
  cursorMode = 'local',
  ref,
  onInputLockStateChange,
  annotating = false,
  onAnnotatingChange,
  active = true,
}: RemoteScreenViewerProps) {
  const activeRef = useRef(active);
  activeRef.current = active;
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  // Caminho ativo EXPLÍCITO: 'video' (track RTP com quadro decodificado),
  // 'canvas' (frames NATS/WebCodecs) ou 'suspended' (stall do RTP: o agente
  // recebeu video-suspend e o canvas voltou). `rtpVideoActive` é o espelho de
  // path === 'video' (as coordenadas de input dependem dele).
  const rtpVideoActiveRef = useRef(false);
  const videoPathRef = useRef<VideoPath>('canvas');
  const [videoPath, setVideoPath] = useState<VideoPath>('canvas');
  // Track RTP presente (onVideoTrack): o <video> fica visível assim que ele
  // existe; o canvas segue POR CIMA (vem depois no DOM) até o 1º quadro
  // decodificado.
  const rtpTrackPresentRef = useRef(false);
  const [rtpTrackPresent, setRtpTrackPresent] = useState(false);
  // Watchdog de stall (instância única; resetada a cada (re)conexão).
  const rtpWatchdogRef = useRef<RtpStallWatchdog | null>(null);
  if (rtpWatchdogRef.current === null) rtpWatchdogRef.current = new RtpStallWatchdog();
  const stallSuspendedRef = useRef(false);
  // rtpStalledRef: o watchdog JÁ detectou parada do RTP (≥2 s sem crescimento),
  // mesmo antes de suspender. Usado para o HUD não segurar FPS mentiroso.
  const rtpStalledRef = useRef(false);
  // Ponte para as ações cruas do .control ({action:'video-suspend'|...}).
  const sendControlActionRef = useRef<(action: string) => boolean>(() => false);
  // Pedido explícito do operador para retomar o vídeo (video-resume).
  const userWantsVideoRef = useRef(false);
  const lastRtpTotalFramesRef = useRef(0);
  const lastNonZeroFpsRef = useRef(0);
  const rtpFallbackFramesRef = useRef(0);
  // Frames de vídeo apresentados DENTRO da janela de 1 s do HUD (fonte
  // primária do FPS em modo vídeo). Zerado a cada tick.
  const videoFrameCountRef = useRef(0);
  const rtpStatsSeenRef = useRef(false);
  // video-ready: prova positiva já enviada para o TRACK atual (uma vez).
  const videoReadySentRef = useRef(false);
  const bgSnapshotRef = useRef<HTMLCanvasElement | null>(null);
  const containerRef = useRef<HTMLDivElement | null>(null);
  const cursorModeRef = useRef(cursorMode);
  cursorModeRef.current = cursorMode;
  const webRtcPeerRef = useRef<RemoteWebRtcPeer | null>(null);
  const webrtcRef = useRef(webrtc);
  webrtcRef.current = webrtc;
  // Bounding box do cursor desenhado (para restaurar a região ao mover/limpar).
  const cursorBoxRef = useRef<{ x: number; y: number; w: number; h: number } | null>(null);
  const infoOverlayRef = useRef<HTMLDivElement | null>(null);
  const infoOverlayRectRef = useRef<{ rect: DOMRect; at: number } | null>(null);
  const sendFrameAckRef = useRef<(seq: number) => void>(() => {});
  const [infoHovered, setInfoHovered] = useState(false);
  // Se o ponteiro sair da janela (ou a janela perder o foco) sem um novo
  // mousemove, o overlay ficaria preso esmaecido sobre a tela remota.
  useEffect(() => {
    const reset = () => setInfoHovered(false);
    document.addEventListener('mouseleave', reset);
    window.addEventListener('blur', reset);
    return () => {
      document.removeEventListener('mouseleave', reset);
      window.removeEventListener('blur', reset);
    };
  }, []);
  const [rtt, setRtt] = useState<number>(0);
  const [hasMeasuredRtt, setHasMeasuredRtt] = useState(false);
  const [fps, setFps] = useState<number>(0);
  const [fpsIdle, setFpsIdle] = useState(false);
  const [diagnosticsOpen, setDiagnosticsOpen] = useState(false);
  const diagnosticsRef = useRef<HTMLDivElement | null>(null);
  const [isPaused, setIsPaused] = useState(false);
  const [agentMetrics, setAgentMetrics] = useState<AgentMetrics | null>(null);
  const agentMetricsRef = useRef<AgentMetrics | null>(null);
  agentMetricsRef.current = agentMetrics;
  const [sessionEnded, setSessionEnded] = useState<string | null>(null);
  // Estado da conexão para UI (conectando/conectado/erro) + botão de reconexão.
  const [connectionState, setConnectionState] = useState<'connecting' | 'connected' | 'error'>('connecting');
  const [reconnectKey, setReconnectKey] = useState(0);
  // Os controles de bloqueio/teclas especiais moram no RODAPÉ do pai; aqui
  // ficam só o envio (via handle imperativo) e a notificação de estado.
  const controlSeqRef = useRef(0);
  // Confirmação do comando de bloqueio: o agent responde com inputLockChanged.
  // Sem resposta em alguns segundos, avisa que o agent pode estar antigo.
  const lockPendingRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  // Ponte para o envio definido no efeito de conexão (onde o WebSocket vive).
  const sendInputLockRef = useRef<(locked: boolean) => void>(() => {});
  // Ponte para o enviar definido dentro do efeito de conexão (onde sendInput e
  // o WebSocket vivem) — o JSX não enxerga essas variáveis locais.
  const sendSpecialKeyRef = useRef<(combo: string) => void>(() => {});
  // Ponte para publicação de anotações visuais no subject .annotate.
  // Devolve true/false = a publicação foi (ou não) possível — quem chama pode
  // avisar o operador em vez de perder a anotação em silêncio.
  const sendAnnotationRef = useRef<(cmd: AnnotationCommand) => boolean>(() => false);
  const annotatingRef = useRef(annotating);
  annotatingRef.current = annotating;
  // MODO APRESENTAÇÃO: congela a imagem exibida (ignora frames novos) e as
  // anotações passam a ser desenhadas localmente, na camada de anotação.
  const [presentationMode, setPresentationMode] = useState(false);
  const presentationModeRef = useRef(false);
  presentationModeRef.current = presentationMode;
  const [annotationSettings, setAnnotationSettings] = useState<AnnotationSettings>(
    DEFAULT_ANNOTATION_SETTINGS,
  );
  const annotationHistoryRef = useRef<{ id: string; expiresAt: number | null; cmd: AnnotationAddCommand }[]>([]);
  // Pilha de refazer (o comando ADD original). Nova anotação/limpar zera.
  const annotationRedoRef = useRef<AnnotationAddCommand[]>([]);
  const [annotationRedoCount, setAnnotationRedoCount] = useState(0);
  // Próximo número da etiqueta numerada (1,2,3…; recalculado ao vivo).
  const [nextLabelNumber, setNextLabelNumber] = useState(1);
  // Formas ativas (comandos ADD) — a borracha faz hit-test local sobre elas.
  const [annotationShapes, setAnnotationShapes] = useState<AnnotationAddCommand[]>([]);
  const annotationPruneTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [activeAnnotationCount, setActiveAnnotationCount] = useState(0);
  const [annotationResetToken, setAnnotationResetToken] = useState(0);
  const [annotationClearToken, setAnnotationClearToken] = useState(0);
  const resetAnnotationHistoryRef = useRef<() => void>(() => {});
  // Posição da barra de anotações (null = layout padrão, fixo em bottom-center).
  // O operador reclamou que a barra fixa cobria exatamente a região que ele
  // precisa desenhar (o menu Iniciar / a barra de tarefas do Windows remoto
  // ficam embaixo, no centro). A posição é lembrada entre sessões para ele não
  // ter que arrastar a barra toda vez que entrar no modo anotação.
  // Leitura no inicializador do useState: acontece uma única vez, na montagem.
  const [annotationToolbarPosition, setAnnotationToolbarPosition] =
    useState<ToolbarPosition | null>(() => readStoredToolbarPosition());
  /**
   * Posição DESEJADA pelo operador, sem clamp. O clamp é aplicado só para
   * renderizar; guardar a intenção original é o que torna o clamp
   * NÃO-DESTRUTIVO (encolher a janela e voltar devolve a barra ao lugar).
   */
  const annotationToolbarDesiredRef = useRef<ToolbarPosition | null>(null);
  // Espelho do state para o observer não precisar dele nas dependências.
  const annotationToolbarPositionRef = useRef<ToolbarPosition | null>(annotationToolbarPosition);
  annotationToolbarPositionRef.current = annotationToolbarPosition;
  // Inicializa a intenção com o que veio do storage (primeiro valor conhecido).
  if (annotationToolbarDesiredRef.current === null && annotationToolbarPosition) {
    annotationToolbarDesiredRef.current = annotationToolbarPosition;
  }
  // Combinação aguardando confirmação do agent (evento special_key em .event).
  const specialKeyPendingRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const frameCountRef = useRef(0);
  const hasRenderedFrameRef = useRef(false);
  const lastViewportSentRef = useRef<{ w: number; h: number; mode: string } | null>(null);
  // Telemetria de rede para a adaptação automática do agent (netstats):
  // bytes/frames recebidos na janela de 2s + última latência medida por frame.
  const netBytesRef = useRef(0);
  const netFramesRef = useRef(0);
  const lastLatMsRef = useRef(0);
  const measuredRttMsRef = useRef<number | null>(null);
  const hasMeasuredRttRef = useRef(false);
  const lastStatsPacketsReceivedRef = useRef<number | null>(null);
  const lastStatsFramesDecodedRef = useRef<number | null>(null);
  const natsLastFrameArrivalRef = useRef<number | null>(null);
  const natsJitterMaxMsRef = useRef(0);
  const netDecodeMaxMsRef = useRef(0);
  const netDecodeSamplesRef = useRef(0);
  const hvidDecodeTimeMapRef = useRef<Map<number, number>>(new Map());
  const netStatsBaselineRef = useRef<WebRtcStatsBaseline | null>(null);
  const videoResumeSentForTransitionRef = useRef(false);
  const wsRef = useRef<WebSocket | null>(null);
  const reconnectAttemptsRef = useRef(0);
  // Stable refs para callbacks e codec — evita que re-renders do pai (RemoteSession)
  // recriem o useEffect e resetem reconnectAttempts a cada render.
  const onErrorRef = useRef(onError);
  const onLatencyRef = useRef(onLatency);
  const onMonitorsRef = useRef(onMonitors);
  const onSessionEndedRef = useRef(onSessionEnded);
  const onReconnectRef = useRef(onReconnect);
  const onMetricsRef = useRef(onMetrics);
  const onInputLockStateChangeRef = useRef(onInputLockStateChange);
  onInputLockStateChangeRef.current = onInputLockStateChange;
  const codecRef = useRef(codec);
  const isPausedRef = useRef(isPaused);
  onErrorRef.current = onError;
  onLatencyRef.current = onLatency;
  onMonitorsRef.current = onMonitors;
  onSessionEndedRef.current = onSessionEnded;
  onReconnectRef.current = onReconnect;
  onMetricsRef.current = onMetrics;
  codecRef.current = codec;
  isPausedRef.current = isPaused;
  const directVideoActive = rtpTrackPresent && videoPath === 'video' && !presentationMode && cursorMode === 'local';
  const directVideoActiveRef = useRef(directVideoActive);
  directVideoActiveRef.current = directVideoActive;
  const prevDirectVideoActiveRef = useRef(directVideoActive);

  // Fecha o popover de diagnósticos ao clicar fora ou pressionar Escape.
  useEffect(() => {
    if (!diagnosticsOpen) return;
    const onPointerDown = (e: PointerEvent) => {
      if (diagnosticsRef.current && !diagnosticsRef.current.contains(e.target as Node)) {
        setDiagnosticsOpen(false);
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setDiagnosticsOpen(false);
    };
    document.addEventListener('pointerdown', onPointerDown);
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('pointerdown', onPointerDown);
      document.removeEventListener('keydown', onKeyDown);
    };
  }, [diagnosticsOpen]);

  // Restaura a região do cursor anterior a partir do snapshot do frame limpo,
  // removendo o cursor remoto antigo (evita rastro em modo tiles/dirty-rects).
  const restoreCursorArea = (ctx: CanvasRenderingContext2D) => {
    const snapshot = bgSnapshotRef.current;
    const box = cursorBoxRef.current;
    if (!snapshot || !box) return;
    const sx = Math.max(0, Math.min(snapshot.width, box.x));
    const sy = Math.max(0, Math.min(snapshot.height, box.y));
    const sw = Math.max(0, Math.min(snapshot.width - sx, box.x + box.w - sx));
    const sh = Math.max(0, Math.min(snapshot.height - sy, box.y + box.h - sy));
    if (sw > 0 && sh > 0) {
      ctx.drawImage(snapshot, sx, sy, sw, sh, sx, sy, sw, sh);
    }
    cursorBoxRef.current = null;
  };

  // Publica um envelope tipado no .control (mesmo subject do keyframe/PUB).
  // Fica no escopo do componente porque DOIS efeitos precisam dele: o de
  // conexão (query de estado no +OK) e o de input (comando do cadeado).
  const sendControlEnvelope = useCallback(
    (envelope: RemoteSessionControlEnvelope) => {
      const ws = wsRef.current;
      if (!ws || ws.readyState !== WebSocket.OPEN || !natsSubject) return false;
      const payload = JSON.stringify(envelope);
      ws.send(`PUB ${natsSubject}.control ${SHARED_TEXT_ENCODER.encode(payload).length}\r\n${payload}\r\n`);
      return true;
    },
    [natsSubject],
  );

  // Troca o caminho ativo (video | canvas | suspended) de forma determinística
  // e mantém o espelho `rtpVideoActive` usado pelo input/coordenadas.
  // Sempre que sair de 'suspended' para 'video', garante envio de 'video-resume'
  // para evitar dessincronia com `videoDisabled = true` no agente.
  const applyVideoPath = useCallback((next: VideoPath, reason: string) => {
    const prev = videoPathRef.current;
    if (prev === next) return;
    videoPathRef.current = next;
    setVideoPath(next);
    rtpVideoActiveRef.current = next === 'video';
    if (prev === 'suspended' && next === 'video') {
      if (!videoResumeSentForTransitionRef.current) {
        sendControlActionRef.current('video-resume');
      }
      videoResumeSentForTransitionRef.current = false;
    }
    console.log('[RemoteScreenViewer] caminho de vídeo: ' + prev + ' → ' + next + ' (' + reason + ')');
  }, []);

  // Ao trocar o modo do cursor, remove o cursor remoto desenhado no canvas
  // e libera o snapshot offscreen quando voltar para 'local'.
  useEffect(() => {
    const c = canvasRef.current;
    const ctx = c?.getContext('2d', { alpha: false, desynchronized: true });
    if (ctx) restoreCursorArea(ctx);
    if (cursorMode === 'local' && bgSnapshotRef.current) {
      bgSnapshotRef.current.width = 0;
      bgSnapshotRef.current.height = 0;
      bgSnapshotRef.current = null;
    }
  }, [cursorMode]);

  // Escala efetiva — controlada externamente (pai) ou com fallback 'fit'.
  const scale = controlledScale ?? 'fit';
  const scaleRef = useRef(scale);
  scaleRef.current = scale;

  // Aplica o dimensionamento CSS para 'fit' e '100%' compensando `devicePixelRatio`
  // em displays HiDPI (evita blur bilinear 1:1 em 125%–200% e clamp de 1px no fit).
  // Mantém `<canvas>` e `<video>` sincronizados na mesma geometria.
  const applyFitScale = useCallback(() => {
    const container = containerRef.current;
    const canvas = canvasRef.current;
    const videoEl = videoRef.current;
    if (!container) return;

    const useVideoDims = directVideoActiveRef.current && videoEl && videoEl.videoWidth > 0 && videoEl.videoHeight > 0;
    const srcW = useVideoDims ? videoEl.videoWidth : (canvas?.width ?? 0);
    const srcH = useVideoDims ? videoEl.videoHeight : (canvas?.height ?? 0);
    if (srcW <= 0 || srcH <= 0) return;

    const dpr = typeof window !== 'undefined' && Number.isFinite(window.devicePixelRatio) && window.devicePixelRatio > 0
      ? window.devicePixelRatio
      : 1;
    const dims = computeDisplayDimensions(
      srcW,
      srcH,
      container.clientWidth,
      container.clientHeight,
      scaleRef.current,
      dpr,
    );
    if (!dims) return;

    const w = `${dims.width}px`;
    const h = `${dims.height}px`;
    if (canvas && (canvas.style.width !== w || canvas.style.height !== h)) {
      canvas.style.width = w;
      canvas.style.height = h;
    }
    if (videoEl && (videoEl.style.width !== w || videoEl.style.height !== h)) {
      videoEl.style.width = w;
      videoEl.style.height = h;
    }
  }, []);

  // Decode JPEG/WebP off-main-thread via ImageBitmap.
  // Suporta dois formatos de payload:
  //   1. Frame completo (compat): JPEG/WebP único (header 12B + payload).
  //   2. Tiles (tile-mode): header 12B + [4B numRects+flags] + N×[tileHeader 12B + JPEG].
  //      O primeiro tile é o "key" (cobre a tela toda); os demais são patches.
  const decodeFrame = useCallback(
    async (data: ArrayBuffer): Promise<{
      kind: 'full' | 'tiles';
      header: FrameHeader;
      bitmaps: ImageBitmap[];
      rects?: { x: number; y: number }[];
      moves?: { srcX: number; srcY: number; dstX: number; dstY: number; w: number; h: number }[];
      isKeyframe?: boolean;
    } | null> => {
      const header = decodeFrameHeader(data);
      if (!header) return null;

      const currentCodec = codecRef.current;
      const payload = new Uint8Array(data, 12);
      // BlobPart exige Uint8Array<ArrayBuffer> — copia para um buffer próprio.
      const blob = (p: Uint8Array<ArrayBufferLike>, type?: string) =>
        new Blob([p.slice().buffer as ArrayBuffer], { type: type ?? (currentCodec === 'webp' ? 'image/webp' : 'image/jpeg') });

      // Detecta formato tile: primeiros 4 bytes do payload, numRects (uint16) seguido de flags (uint16).
      const detectTiles = () => {
        if (payload.length < 4) return false;
        const numRects = (payload[0] << 8) | payload[1];
        const flags = (payload[2] << 8) | payload[3];
        const isJpeg = payload[0] === 0xff && payload[1] === 0xd8;
        const isRiff = payload[0] === 0x52 && payload[1] === 0x49; // 'R','I'
        if (isJpeg || isRiff) return false;
        if ((flags & 0x02) !== 0 && numRects === 0) return true;
        return numRects >= 1 && numRects < 512;
      };

      const createdBitmaps: ImageBitmap[] = [];
      try {
        if (detectTiles()) {
          // ── Decodifica MoveRects (opcional) + tiles em paralelo (Promise.all) ──
          const view = new DataView(payload.buffer, payload.byteOffset);
          const numRects = (payload[0] << 8) | payload[1];
          const flags = view.getUint16(2, false);
          const hasMoves = (flags & 0x02) !== 0;
          const isKeyframe = (flags & 0x04) !== 0;
          let offset = 4;
          const moves: { srcX: number; srcY: number; dstX: number; dstY: number; w: number; h: number }[] = [];
          if (hasMoves && offset + 2 <= payload.length) {
            const numMoves = view.getUint16(offset, false);
            offset += 2;
            for (let m = 0; m < numMoves && offset + 12 <= payload.length; m++) {
              moves.push({
                srcX: view.getUint16(offset, false),
                srcY: view.getUint16(offset + 2, false),
                dstX: view.getUint16(offset + 4, false),
                dstY: view.getUint16(offset + 6, false),
                w: view.getUint16(offset + 8, false),
                h: view.getUint16(offset + 10, false),
              });
              offset += 12;
            }
          }
          const tileJobs: { x: number; y: number; blob: Blob }[] = [];
          for (let i = 0; i < numRects && offset + 12 <= payload.length; i++) {
            const x = view.getUint16(offset, false);
            const y = view.getUint16(offset + 2, false);
            const size = view.getUint32(offset + 8, false);
            offset += 12;
            if (offset + size > payload.length) break;
            tileJobs.push({ x, y, blob: blob(payload.subarray(offset, offset + size)) });
            offset += size;
          }
          if (tileJobs.length === 0 && moves.length === 0) return null;
          const decoded = await Promise.all(
            tileJobs.map(async (job) => {
              try {
                const bmp = await createImageBitmap(job.blob);
                createdBitmaps.push(bmp);
                return { bmp, x: job.x, y: job.y };
              } catch {
                return null;
              }
            }),
          );
          const bitmaps: ImageBitmap[] = [];
          const rects: { x: number; y: number }[] = [];
          for (const item of decoded) {
            if (item) {
              bitmaps.push(item.bmp);
              rects.push({ x: item.x, y: item.y });
            }
          }
          if (bitmaps.length === 0 && moves.length === 0) return null;
          return { kind: 'tiles', header, bitmaps, rects, moves: moves.length > 0 ? moves : undefined, isKeyframe };
        }

        // ── Frame completo ──
        // Decodifica SEMPRE na resolução nativa do frame. O scale (fit/1:1)
        // é aplicado via CSS no canvas (renderFrame/useEffect), nunca via
        // resize do bitmap — evita perda de qualidade e re-decode.
        const img = await createImageBitmap(blob(payload));
        createdBitmaps.push(img);
        return { kind: 'full', header, bitmaps: [img] };
      } catch {
        for (const bmp of createdBitmaps) bmp?.close?.();
        return null;
      }
    },
    [],
  );

  // Render frame in canvas.
  // - 'full': desenha o frame completo (limpa e redimensiona o canvas).
  // - 'tiles': desenha cada tile no offset (x,y) sobre o canvas existente.
  //   O canvas mantém o tamanho da tela inteira (dimensionado pelo header do frame);
  //   cada tile é um patch na posição correspondente.
  const renderFrame = useCallback((
    bitmaps: ImageBitmap[],
    rects?: { x: number; y: number }[],
    frameHeader?: FrameHeader,
    moves?: { srcX: number; srcY: number; dstX: number; dstY: number; w: number; h: number }[],
  ) => {
    const closeBitmaps = () => {
      for (const bmp of bitmaps) bmp?.close?.();
    };
    if (videoPathRef.current === 'video') {
      closeBitmaps();
      return;
    }
    if (presentationModeRef.current) {
      closeBitmaps();
      return;
    }
    const canvas = canvasRef.current;
    if (!canvas) {
      closeBitmaps();
      return;
    }

    const ctx = canvas.getContext('2d', { alpha: false, desynchronized: true });
    if (!ctx) {
      closeBitmaps();
      return;
    }

    let dimsChanged = false;
    if ((!rects || rects.length === 0) && (!moves || moves.length === 0)) {
      const bmp = bitmaps[0];
      if (bmp) {
        if (canvas.width !== bmp.width || canvas.height !== bmp.height) {
          canvas.width = bmp.width;
          canvas.height = bmp.height;
          dimsChanged = true;
        }
        ctx.drawImage(bmp, 0, 0);
        hasRenderedFrameRef.current = true;
      }
      closeBitmaps();
    } else {
      if (frameHeader && (canvas.width !== frameHeader.width || canvas.height !== frameHeader.height)) {
        canvas.width = frameHeader.width;
        canvas.height = frameHeader.height;
        dimsChanged = true;
      }
      // 1. Aplica MoveRects (COPY_RECT nativo GPU-to-GPU) antes dos tiles da borda
      if (moves && moves.length > 0 && hasRenderedFrameRef.current && !dimsChanged) {
        if (moves.length === 1) {
          const m = moves[0];
          ctx.drawImage(canvas, m.srcX, m.srcY, m.w, m.h, m.dstX, m.dstY, m.w, m.h);
        } else {
          // Multi-move: snapshot em canvas auxiliar evita leitura sobre escrita
          const snap = document.createElement('canvas');
          snap.width = canvas.width;
          snap.height = canvas.height;
          const sctx = snap.getContext('2d');
          if (sctx) {
            sctx.drawImage(canvas, 0, 0);
            for (const m of moves) {
              ctx.drawImage(snap, m.srcX, m.srcY, m.w, m.h, m.dstX, m.dstY, m.w, m.h);
            }
          }
        }
      }
      // 2. Desenha os patches WebP/JPEG
      for (let i = 0; i < bitmaps.length; i++) {
        const bmp = bitmaps[i];
        const r = rects?.[i];
        if (r) {
          ctx.drawImage(bmp, r.x, r.y);
        } else {
          ctx.drawImage(bmp, 0, 0);
        }
        bmp.close();
      }
      if (bitmaps.length > 0 || (moves && moves.length > 0)) {
        hasRenderedFrameRef.current = true;
      }
    }

    frameCountRef.current++;

    if (dimsChanged && scaleRef.current === 'fit') applyFitScale();
  }, [applyFitScale]);

  // NATS WebSocket: executa o handshake NATS e subscreve ao stream de frames.
  useEffect(() => {
    if (!natsSubject || !natsUrl || !jwt) return;

    let cancelled = false;
    let ws: WebSocket | null = null;
    let reconnectTimer: ReturnType<typeof setTimeout> | null = null;
    let keyframeTimer: ReturnType<typeof setTimeout> | null = null;
    reconnectAttemptsRef.current = 0;
    hasRenderedFrameRef.current = false;
    lastViewportSentRef.current = null;
    setConnectionState('connecting');
    let protocolBuffer: Uint8Array<ArrayBufferLike> = new Uint8Array();
    let protoOffset = 0;
    let connectSent = false;
    let authenticated = false;
    const MAX_RECONNECT_ATTEMPTS = 5;
    const RECONNECT_DELAYS = [1000, 2000, 4000, 8000, 16000];

    const sendProtocol = (command: string) => {
      ws?.send(SHARED_TEXT_ENCODER.encode(`${command}\r\n`));
    };

    // Ações CRUAS no .control (mesma forma do keyframe). Contrato com o agente:
    //   keyframe      → força um quadro completo;
    //   video-suspend → agente volta a mandar frames de canvas (WebP/JPEG);
    //   video-resume  → agente reintroduz o track de vídeo.
    // Resiliente a queda transitória do WebSocket NATS: usa DataChannel 'control'
    // quando aberto.
    const sendControlAction = (action: string): boolean => {
      const payload = JSON.stringify({ action });
      const activeWs = wsRef.current;
      if (activeWs && activeWs.readyState === WebSocket.OPEN && natsSubject) {
        activeWs.send(`PUB ${natsSubject}.control ${SHARED_TEXT_ENCODER.encode(payload).length}\r\n${payload}\r\n`);
        return true;
      }
      if (webRtcPeerRef.current?.send('control', payload)) {
        return true;
      }
      return false;
    };
    sendControlActionRef.current = sendControlAction;

    // Medição real de RTT sem clock skew (para modo NATS ou sem track RTP):
    // envia { type: "rtt-ping", ts } no .control / DataChannel 'control' e mede
    // Date.now() - ts no { type: "rtt-pong", ts } retornado pelo agente.
    const sendRttPing = (): boolean => {
      const payload = JSON.stringify({ type: 'rtt-ping', ts: Date.now() });
      if (webRtcPeerRef.current?.send('control', payload)) {
        return true;
      }
      const activeWs = wsRef.current;
      if (activeWs && activeWs.readyState === WebSocket.OPEN && natsSubject) {
        activeWs.send(`PUB ${natsSubject}.control ${SHARED_TEXT_ENCODER.encode(payload).length}\r\n${payload}\r\n`);
        return true;
      }
      return false;
    };

    const handleRttPong = (ts: unknown) => {
      if (typeof ts !== 'number' || !Number.isFinite(ts)) return;
      const sampleMs = Math.round(Date.now() - ts);
      if (sampleMs < 0 || sampleMs >= 60_000) return;
      measuredRttMsRef.current = sampleMs;
      lastLatMsRef.current = sampleMs;
      hasMeasuredRttRef.current = true;
      onLatencyRef.current?.(sampleMs);
    };

    // video-ready: prova POSITIVA de que o caminho RTP entrega imagem. O agente
    // (novo) só mantém o vídeo ativo com prova (video_ready ou RTCP RR do
    // browser); sem prova, ele suspende o vídeo em ~6 s e volta ao caminho de
    // frames. Enviado UMA vez por track, assim que houver quadro decodificado.
    const markVideoReady = (
      proof: { totalDecodedFrames: number; statsFramesDecoded?: number | null },
      reason: string,
    ) => {
      if (!shouldSendVideoReady({ alreadySent: videoReadySentRef.current, ...proof })) return;
      if (sendControlAction('video-ready')) {
        videoReadySentRef.current = true;
        console.log('[RemoteScreenViewer] video-ready enviado ao agente (' + reason + ')');
      }
    };

    const requestKeyframeNow = () => {
      sendControlAction('keyframe');
    };

    let lastRenderedSeq = 0;
    // Base do Δ de totalVideoFrames para o HUD/watchdog (1 Hz).
    let lastRtpTotalFrames = 0;
    let hasBaseFrame = false;
    // Contador alternativo de frames APRESENTADOS, só para navegadores sem
    // getVideoPlaybackQuality (ex.: Safari). Mantém HUD/watchdog honestos.
    let rvfcHandle: number | null = null;
    let videoPaintTimer: number | null = null;

    // ── RENDERIZAÇÃO DIRETA DE <video> NO CAMINHO RTP ───────────────────────
    // Quando o caminho RTP está ativo sem apresentação/cursor remoto, o <video>
    // é exibido diretamente pelo compositor HW do browser — sem drawImage 2D
    // na main thread. Só copiamos para o canvas quando o cursor remoto precisa
    // ser desenhado ou em modo apresentação.
    let lastVideoPaintW = 0;
    let lastVideoPaintH = 0;
    const paintVideoFrameToCanvas = () => {
      if (isPausedRef.current || !activeRef.current) return;
      if (presentationModeRef.current) return;
      const videoEl = videoRef.current;
      if (!videoEl) return;
      const vw = videoEl.videoWidth;
      const vh = videoEl.videoHeight;
      if (vw <= 0 || vh <= 0) return;

      if (directVideoActiveRef.current) {
        if (vw !== lastVideoPaintW || vh !== lastVideoPaintH) {
          lastVideoPaintW = vw;
          lastVideoPaintH = vh;
          applyFitScale();
        }
        return;
      }

      const canvas = canvasRef.current;
      if (!canvas) return;
      const ctx = canvas.getContext('2d', { alpha: false, desynchronized: true });
      if (!ctx) return;
      let dimsChanged = false;
      if (canvas.width !== vw || canvas.height !== vh) {
        canvas.width = vw;
        canvas.height = vh;
        dimsChanged = true;
      }
      try {
        ctx.drawImage(videoEl, 0, 0, canvas.width, canvas.height);
      } catch {
        return;
      }
      if (cursorModeRef.current !== 'local') {
        captureBackgroundSnapshot();
        drawCursorOverlay();
      }
      if (dimsChanged) applyFitScale();
    };

    const stopVideoFrameCounter = () => {
      const videoEl = videoRef.current as VideoFrameCallbackVideo | null;
      if (rvfcHandle !== null) {
        videoEl?.cancelVideoFrameCallback?.(rvfcHandle);
        rvfcHandle = null;
      }
      if (videoPaintTimer !== null) {
        window.clearInterval(videoPaintTimer);
        videoPaintTimer = null;
      }
    };
    const startVideoFrameCounter = () => {
      const videoEl = videoRef.current as VideoFrameCallbackVideo | null;
      if (!videoEl) return;
      // videoFrameCountRef: contador POR JANELA (zerado a cada tick do HUD).
      // É a fonte PRIMÁRIA do FPS em modo vídeo: independe de baseline do
      // totalVideoFrames (que o ontimeupdate reescrevia — ver o bug do 0 FPS).
      if (typeof videoEl.requestVideoFrameCallback !== 'function') {
        // Safari/antigos: sem rvfc, desenha a ~30 Hz (o drawImage do mesmo
        // quadro é idempotente e garante que a imagem apareça).
        //
        // O CONTADOR, porém, só sobe quando chega quadro novo (currentTime
        // avançou). Antes ele subia a cada tick mesmo com a imagem parada: o
        // HUD mostrava ~30 FPS e o watchdog de stall NUNCA detectava o
        // congelamento nesses navegadores.
        if (videoPaintTimer !== null) return;
        let lastCountedTime = -1;
        videoPaintTimer = window.setInterval(() => {
          if (cancelled) return;
          if (videoEl.readyState < 2) return;
          const t = videoEl.currentTime;
          if (t !== lastCountedTime) {
            lastCountedTime = t;
            rtpFallbackFramesRef.current++;
            videoFrameCountRef.current++;
            paintVideoFrameToCanvas();
          }
        }, 33);
        return;
      }
      if (rvfcHandle !== null) return;
      const step = () => {
        if (cancelled) return;
        rtpFallbackFramesRef.current++;
        videoFrameCountRef.current++;
        paintVideoFrameToCanvas();
        rvfcHandle = videoEl.requestVideoFrameCallback?.(step) ?? null;
      };
      rvfcHandle = videoEl.requestVideoFrameCallback(step);
    };
    let lastMissingBaseKeyframeAt = 0;
    let isDecoding = false;
    let pendingFullFrame: ArrayBuffer | null = null;
    const pendingTileQueue: ArrayBuffer[] = [];
    let consecutiveDecodeFailures = 0;
    let rafPaintId: number | null = null;
    type PendingPaint = {
      kind: 'full' | 'tiles';
      bitmaps: ImageBitmap[];
      rects?: { x: number; y: number }[];
      moves?: { srcX: number; srcY: number; dstX: number; dstY: number; w: number; h: number }[];
      isKeyframe?: boolean;
      header?: FrameHeader;
    };
    const pendingPaints: PendingPaint[] = [];

    const flushPaints = () => {
      rafPaintId = null;
      if (cancelled || isPausedRef.current || !activeRef.current) {
        for (const p of pendingPaints) {
          for (const bmp of p.bitmaps) bmp?.close?.();
        }
        pendingPaints.length = 0;
        return;
      }
      if (pendingPaints.length === 0) return;
      if (cursorModeRef.current !== 'local') {
        const preCtx = canvasRef.current?.getContext('2d', { alpha: false, desynchronized: true });
        if (preCtx) restoreCursorArea(preCtx);
      }
      const batch = pendingPaints.splice(0, pendingPaints.length);
      let latestHeader: FrameHeader | undefined;
      for (const p of batch) {
        const canvas = canvasRef.current;
        const prevW = canvas?.width ?? 0;
        const prevH = canvas?.height ?? 0;
        renderFrame(
          p.bitmaps,
          p.kind === 'tiles' ? p.rects : undefined,
          p.header,
          p.moves,
        );
        if (p.kind === 'full' || p.isKeyframe) {
          hasBaseFrame = true;
        } else {
          if (canvas && (canvas.width !== prevW || canvas.height !== prevH)) {
            hasBaseFrame = false;
          }
          if (!hasBaseFrame) {
            const nowMs = Date.now();
            if (nowMs - lastMissingBaseKeyframeAt >= 1000) {
              lastMissingBaseKeyframeAt = nowMs;
              requestKeyframeNow();
            }
          }
        }
        if (p.header) latestHeader = p.header;
      }
      if (cursorModeRef.current !== 'local') {
        captureBackgroundSnapshot();
        drawCursorOverlay();
      }
      if (latestHeader) {
        sendFrameAckRef.current(latestHeader.seq);
      }
    };

    const isTilePayloadBuffer = (buf: ArrayBuffer): boolean => {
      if (buf.byteLength < 16) return false;
      const p = new Uint8Array(buf, 12);
      const numRects = (p[0] << 8) | p[1];
      const flags = (p[2] << 8) | p[3];
      const isJpeg = p[0] === 0xff && p[1] === 0xd8;
      const isRiff = p[0] === 0x52 && p[1] === 0x49;
      if (isJpeg || isRiff) return false;
      // Keyframe fatiado (FlagTileIsKeyframe = 0x04) substitui tiles antigos na fila
      if ((flags & 0x04) !== 0) return false;
      // Frame somente com MoveRects (FlagTileHasMoves = 0x02, numRects = 0) é delta
      if ((flags & 0x02) !== 0 && numRects === 0) return true;
      return numRects >= 1 && numRects < 512;
    };

    let webCodecsDecoder: WebCodecsScreenDecoder | null = null;
    const ensureWebCodecsDecoder = () => {
      if (webCodecsDecoder) return webCodecsDecoder;
      webCodecsDecoder = new WebCodecsScreenDecoder({
        onFrame: (videoFrame) => {
          try {
            if (cancelled || isPausedRef.current || !activeRef.current) {
              hvidDecodeTimeMapRef.current.clear();
              return;
            }
            // Rastreamento por videoFrame.timestamp: imune a reset()/descarte do
            // VideoDecoder (antes uma fila FIFO podia dessincronizar).
            const queuedAt = hvidDecodeTimeMapRef.current.get(videoFrame.timestamp);
            if (queuedAt !== undefined) {
              hvidDecodeTimeMapRef.current.delete(videoFrame.timestamp);
              netDecodeMaxMsRef.current = Math.max(netDecodeMaxMsRef.current, performance.now() - queuedAt);
              netDecodeSamplesRef.current++;
            }
            // Caminho de vídeo RTP ativo: o <video> manda; HVID atrasado não sobrescreve.
            if (videoPathRef.current === 'video') return;
            if (presentationModeRef.current) return;
            const canvas = canvasRef.current;
            const ctx = canvas?.getContext('2d', { alpha: false, desynchronized: true });
            if (!canvas || !ctx) return;

            // Mesma histerese do renderFrame: frame HVID/WebCodecs na tela
            // não derruba o caminho de vídeo RTP.
            if (cursorModeRef.current !== 'local') {
              restoreCursorArea(ctx);
            }
            let dimsChanged = false;
            const dw = videoFrame.displayWidth || videoFrame.codedWidth;
            const dh = videoFrame.displayHeight || videoFrame.codedHeight;
            if (dw > 0 && dh > 0 && (canvas.width !== dw || canvas.height !== dh)) {
              canvas.width = dw;
              canvas.height = dh;
              dimsChanged = true;
            }
            ctx.drawImage(videoFrame, 0, 0);
            if (cursorModeRef.current !== 'local') {
              captureBackgroundSnapshot();
              drawCursorOverlay();
            }
            // Só conta: o HUD é atualizado pelo tick de 1 Hz.
            frameCountRef.current++;
            if (dimsChanged) applyFitScale();
          } finally {
            videoFrame.close();
          }
        },
        onError: () => {
          hvidDecodeTimeMapRef.current.clear();
        },
        onKeyframeNeeded: () => {
          requestKeyframeNow();
        },
      });
      return webCodecsDecoder;
    };

    const enqueueOrDecode = (buffer: ArrayBuffer) => {
      if (cancelled || isPausedRef.current || !activeRef.current) return;
      const decodeWaitingSince = performance.now();
      if (!rtpTrackPresentRef.current) {
        const prevArrival = natsLastFrameArrivalRef.current;
        natsLastFrameArrivalRef.current = decodeWaitingSince;
        if (prevArrival !== null) {
          const gapMs = decodeWaitingSince - prevArrival;
          // Ignora pausas ociosas > 1000ms (tela estática) para não inflar jitter.
          if (gapMs > 0 && gapMs <= 1000) {
            natsJitterMaxMsRef.current = Math.max(natsJitterMaxMsRef.current, gapMs);
          }
        }
      }
      const hdr = decodeFrameHeader(buffer);
      if (hdr && !isNewerSeq(hdr.seq, lastRenderedSeq)) {
        return;
      }

      if (buffer.byteLength > 12) {
        const hvid = parseHvidPayload(new Uint8Array(buffer, 12));
        if (hvid) {
          const dec = ensureWebCodecsDecoder();
          const seq = hdr?.seq ?? 0;
          if (dec.decode(seq, hvid)) {
            const tsMap = hvidDecodeTimeMapRef.current;
            tsMap.set(dec.lastTimestampUs, performance.now());
            if (tsMap.size > 120) {
              const firstKey = tsMap.keys().next().value;
              if (firstKey !== undefined) tsMap.delete(firstKey);
            }
            netBytesRef.current += buffer.byteLength;
            netFramesRef.current++;
            if (hdr) {
              lastRenderedSeq = hdr.seq;
              sendFrameAckRef.current(hdr.seq);
            }
          }
          return;
        }
      }
      if (isDecoding) {
        if (!isTilePayloadBuffer(buffer)) {
          // Frame completo novo invalida tiles antigos pendentes e substitui full anterior.
          pendingFullFrame = buffer;
          pendingTileQueue.length = 0;
        } else {
          if (pendingTileQueue.length >= 8) {
            pendingTileQueue.shift();
          }
          pendingTileQueue.push(buffer);
        }
        return;
      }

      isDecoding = true;
      const byteLen = buffer.byteLength;
      decodeFrame(buffer).then((result) => {
        if (cancelled || isPausedRef.current || !activeRef.current) {
          if (result) {
            for (const bmp of result.bitmaps) bmp?.close?.();
          }
          return;
        }
        if (!result) {
          consecutiveDecodeFailures++;
          if (consecutiveDecodeFailures === 3) {
            requestKeyframeNow();
          }
          return;
        }
        consecutiveDecodeFailures = 0;
        netBytesRef.current += byteLen;
        netFramesRef.current++;
        // Chegada → fim do decode: mede a fila local sem relógio remoto.
        // Inclui espera por um decode anterior; é o sinal que o Auto pode usar.
        netDecodeMaxMsRef.current = Math.max(netDecodeMaxMsRef.current, performance.now() - decodeWaitingSince);
        netDecodeSamplesRef.current++;

        const header = result.header ?? hdr;
        if (header) {
          if (!isNewerSeq(header.seq, lastRenderedSeq)) {
            for (const bmp of result.bitmaps) bmp?.close?.();
            return;
          }
          lastRenderedSeq = header.seq;
        }

        if (result.kind === 'full') {
          for (const p of pendingPaints) {
            for (const bmp of p.bitmaps) bmp?.close?.();
          }
          pendingPaints.length = 0;
        }
        pendingPaints.push({
          kind: result.kind,
          bitmaps: result.bitmaps,
          rects: result.rects,
          moves: result.moves,
          isKeyframe: result.isKeyframe,
          header: header ?? undefined,
        });

        if (typeof requestAnimationFrame === 'function') {
          if (rafPaintId === null) {
            rafPaintId = requestAnimationFrame(flushPaints);
          }
        } else {
          flushPaints();
        }
      }).finally(() => {
        isDecoding = false;
        if (cancelled || isPausedRef.current || !activeRef.current) {
          pendingFullFrame = null;
          pendingTileQueue.length = 0;
          return;
        }
        if (pendingFullFrame) {
          const next = pendingFullFrame;
          pendingFullFrame = null;
          enqueueOrDecode(next);
        } else if (pendingTileQueue.length > 0) {
          const next = pendingTileQueue.shift()!;
          enqueueOrDecode(next);
        }
      });
    };

    const processScreenFrame = (buffer: ArrayBuffer) => {
      enqueueOrDecode(buffer);
    };

    // ── Fragmentação JUMBO (NATS .frame.frag DFR2 20B / legado 12B e WebRTC "FRAG" 20B) ──
    let fragSeq = 0;
    let fragTotalLen = 0;
    let fragCount = 0;
    let fragBuffer: Uint8Array | null = null;
    let fragStaleTimer: ReturnType<typeof setTimeout> | null = null;
    const fragReceivedSet = new Set<number>();

    const clearFragBuffer = () => {
      if (fragStaleTimer) {
        clearTimeout(fragStaleTimer);
        fragStaleTimer = null;
      }
      fragBuffer = null;
      fragTotalLen = 0;
      fragCount = 0;
      fragReceivedSet.clear();
    };

    const assembleFragment = (
      seq: number,
      totalLen: number,
      offset: number,
      fragIdx: number,
      fragCnt: number,
      part: Uint8Array,
    ) => {
      if (totalLen <= 0 || totalLen > MAX_JUMBO_FRAME_BYTES || fragCnt <= 0 || fragIdx >= fragCnt) {
        return;
      }
      if (seq !== fragSeq || totalLen !== fragTotalLen || fragCnt !== fragCount || !fragBuffer) {
        clearFragBuffer();
        fragSeq = seq;
        fragTotalLen = totalLen;
        fragCount = fragCnt;
        fragBuffer = new Uint8Array(totalLen);
        fragStaleTimer = setTimeout(() => {
          clearFragBuffer();
        }, FRAG_STALE_TIMEOUT_MS);
      }
      if (fragReceivedSet.has(fragIdx)) return;

      const end = Math.min(offset + part.length, totalLen);
      if (offset < totalLen && end > offset) {
        fragBuffer.set(part.subarray(0, end - offset), offset);
      }
      fragReceivedSet.add(fragIdx);

      if (fragReceivedSet.size >= fragCnt) {
        const assembled = fragBuffer.buffer.slice(0, totalLen) as ArrayBuffer;
        clearFragBuffer();
        processScreenFrame(assembled);
      }
    };

    const processScreenFrameFrag = (frag: ArrayBuffer) => {
      if (isPausedRef.current) return;
      const parsed = parseNatsFragHeader(frag);
      if (!parsed) return;
      const part = new Uint8Array(frag, parsed.payloadOffset);
      assembleFragment(parsed.frameSeq, parsed.totalLen, parsed.offset, parsed.fragIdx, parsed.fragCnt, part);
    };

    const processWebRtcMediaMessage = (buf: ArrayBuffer) => {
      const webrtcFrag = parseWebRtcFragHeader(buf);
      if (webrtcFrag) {
        if (isPausedRef.current) return;
        const part = new Uint8Array(buf, webrtcFrag.payloadOffset);
        assembleFragment(
          webrtcFrag.frameSeq,
          webrtcFrag.totalLen,
          webrtcFrag.offset,
          webrtcFrag.fragIdx,
          webrtcFrag.fragCnt,
          part,
        );
        return;
      }
      processScreenFrame(buf);
    };

    const processEventMessage = (payloadText: string) => {
      try {
        const data = JSON.parse(payloadText);
        if (data?.type === 'rtt-pong') {
          handleRttPong(data.ts);
          return;
        }
        if ((data?.eventType === 'rtt-pong' || data?.eventType === 'rtt_pong') && data?.data) {
          handleRttPong(data.data.ts);
          return;
        }
        if (data?.eventType === 'video_suspended') {
          // Agente suspendeu o vídeo (ex.: watchdog de egresso): alterna
          // imediatamente para 'suspended'/'canvas' para não descartar frames
          // WebP/JPEG de fallback enquanto espera o watchdog local.
          stallSuspendedRef.current = true;
          rtpStalledRef.current = true;
          videoReadySentRef.current = false;
          applyVideoPath('suspended', 'agente suspendeu vídeo (video_suspended)');
          requestKeyframeNow();
          return;
        }
        if (data?.eventType === 'metrics' && data?.data) {
          const m = data.data as AgentMetrics;
          setAgentMetrics(m);
          onMetricsRef.current?.(m);
        } else if (
          // Sessão encerrada no agent (expirou/erro/shell morreu) — não deixar
          // a UI "presa" na última tela congelada como se ainda estivesse ativa.
          data?.eventType === 'screen_stopped' ||
          data?.eventType === 'closed' ||
          data?.eventType === 'error'
        ) {
          const reason = data?.data?.reason ?? data?.data?.error ?? data?.eventType ?? 'sessão encerrada';
          setSessionEnded(String(reason));
          setConnectionState('error');
          setAgentMetrics(null);
          onMetricsRef.current?.(null);
          // Sessão morreu: cancela a espera de confirmação de tecla especial —
          // senão o aviso "agent desatualizado" apareceria depois do encerramento.
          if (specialKeyPendingRef.current) {
            clearTimeout(specialKeyPendingRef.current);
            specialKeyPendingRef.current = null;
          }
          // Sessão morreu: o bloqueio de entrada também caiu (o agent libera no
          // Stop). Não manter o cadeado "travado" numa sessão inexistente.
          if (lockPendingRef.current) {
            clearTimeout(lockPendingRef.current);
            lockPendingRef.current = null;
          }
          onInputLockStateChangeRef.current?.(null);
          resetAnnotationHistoryRef.current();
          onSessionEndedRef.current?.(String(reason));
        } else if (data?.eventType === 'special_key') {
          // Feedback das teclas especiais: o agent publica este evento para
          // TODA combinação (ok ou erro), o que também serve de confirmação de
          // que o agent suporta o evento "keycombo".
          if (specialKeyPendingRef.current) {
            clearTimeout(specialKeyPendingRef.current);
            specialKeyPendingRef.current = null;
          }
          // Toast só em falha (o motivo importa) e nas combinações de API
          // dedicada (SAS/bloqueio), em que não há efeito visual imediato.
          // Sequências SendInput comuns seguem sem toast.
          const info = data?.data ?? {};
          const combo = typeof info.combo === 'string' ? info.combo : 'combinação';
          if (info.ok === false) {
            toast.error(`Falha ao enviar ${combo}: ${info.error ?? 'erro desconhecido'}`, { duration: 6000 });
          } else if (info.method === 'sas' || info.method === 'lock') {
            toast.success(`${combo} enviado ao host remoto`);
          }
        }
      } catch {
        // ignora eventos mal formatados
      }
    };

    // ── Cursor separado (P2): posição/estado do cursor via subject .cursor ──
    // Formato: 6 bytes [flags(1)][x int16 BE][y int16 BE]. Flags: bit0=visible,
    // bit1=hand, bit2=ibeam, bit3=crosshair.
    let cursorPos: { x: number; y: number; visible: boolean } | null = null;
    // Cursor real (bitmap PNG) via subject .cursor.img — desenhado em vez da seta genérica.
    let cursorImage: { bitmap: ImageBitmap; hotX: number; hotY: number } | null = null;

    // Sobe o snapshot do frame limpo (sem cursor) para bgSnapshotRef, para que
    // restoreCursorArea possa restaurar a área onde o cursor foi desenhado.
    const captureBackgroundSnapshot = () => {
      const canvas = canvasRef.current;
      const ctx = canvas?.getContext('2d');
      if (!canvas || !ctx) return;
      if (!bgSnapshotRef.current) bgSnapshotRef.current = document.createElement('canvas');
      const snap = bgSnapshotRef.current;
      if (snap.width !== canvas.width || snap.height !== canvas.height) {
        snap.width = canvas.width;
        snap.height = canvas.height;
      }
      snap.getContext('2d')?.drawImage(canvas, 0, 0);
    };

    const drawCursorOverlay = () => {
      const canvas = canvasRef.current;
      if (!canvas) return;
      const ctx = canvas.getContext('2d');
      if (!ctx) return;

      // No modo 'local' o cursor remoto nunca é desenhado — nada a restaurar.
      // (lido em variável local para evitar narrowing do TS no escopo)
      const mode = cursorModeRef.current;
      if (mode === 'local') return;

      // Restaura a área do cursor anterior (remove o cursor antigo).
      restoreCursorArea(ctx);
      cursorBoxRef.current = null;

      // 'local' não desenha o cursor remoto.
      if (cursorModeRef.current === 'local') return;
      if (!cursorPos || !cursorPos.visible) return;

      const x = cursorPos.x;
      const y = cursorPos.y;

      if (cursorImage) {
        // Bitmap real — desenha respeitando o hotspot.
        ctx.drawImage(cursorImage.bitmap, x - cursorImage.hotX, y - cursorImage.hotY);
        cursorBoxRef.current = { x: x - cursorImage.hotX, y: y - cursorImage.hotY, w: cursorImage.bitmap.width, h: cursorImage.bitmap.height };
      } else {
        // Fallback: seta simples.
        ctx.save();
        ctx.strokeStyle = '#000';
        ctx.lineWidth = 1;
        ctx.fillStyle = '#fff';
        ctx.beginPath();
        ctx.moveTo(x, y);
        ctx.lineTo(x + 12, y + 20);
        ctx.lineTo(x + 7, y + 21);
        ctx.lineTo(x + 11, y + 28);
        ctx.lineTo(x + 8, y + 29);
        ctx.lineTo(x + 4, y + 22);
        ctx.lineTo(x, y + 26);
        ctx.closePath();
        ctx.fill();
        ctx.stroke();
        ctx.restore();
        cursorBoxRef.current = { x, y, w: 12, h: 30 };
      }
    };

    const processCursorMessage = (buffer: ArrayBuffer) => {
      if (buffer.byteLength < 6) return;
      const view = new DataView(buffer);
      const flags = view.getUint8(0);
      const x = view.getInt16(1, false);
      const y = view.getInt16(3, false);
      cursorPos = {
        x: Math.max(0, x),
        y: Math.max(0, y),
        visible: (flags & 1) !== 0,
      };
      // Desenha o cursor sobre o último frame (canvas preserva o conteúdo)
      drawCursorOverlay();
    };

    // ── Cursor real (bitmap PNG) via subject .cursor.img ──
    // Formato: [4B width][4B height][4B hotX][4B hotY][PNG bytes].
    const processCursorImageMessage = (buffer: ArrayBuffer) => {
      if (buffer.byteLength < 16) return;
      const view = new DataView(buffer);
      const hotX = view.getUint32(8, false);
      const hotY = view.getUint32(12, false);
      const pngBytes = new Uint8Array(buffer, 16);
      if (pngBytes.length === 0) return;

      const blob = new Blob([pngBytes.slice().buffer as ArrayBuffer], { type: 'image/png' });
      createImageBitmap(blob).then((bitmap) => {
        if (cancelled) {
          bitmap.close();
          return;
        }
        // Fecha o bitmap anterior para liberar memória
        if (cursorImage?.bitmap) cursorImage.bitmap.close();
        cursorImage = { bitmap, hotX, hotY };
        drawCursorOverlay();
      }).catch(() => {
        // PNG inválido — mantém o fallback
      });
    };

    // ── Lista de monitores via subject .monitors (seletor dinâmico) ──
    const processMonitorsMessage = (payloadText: string) => {
      try {
        const monitors = JSON.parse(payloadText) as MonitorInfo[];
        if (Array.isArray(monitors) && monitors.length > 0) {
          onMonitorsRef.current?.(monitors);
        }
      } catch {
        // JSON inválido — ignora
      }
    };

    // ── Clipboard remoto (agent→viewer) via subject .clipboard ──
    // O agente publica { text } quando o clipboard da máquina remota muda.
    // O viewer escreve no clipboard local do navegador (navigator.clipboard).
    const processClipboardMessage = (payloadText: string) => {
      try {
        const data = JSON.parse(payloadText) as { text?: string };
        if (typeof data?.text === 'string' && data.text.length > 0) {
          navigator.clipboard?.writeText(data.text).catch(() => {
            // Clipboard API pode exigir permissão/foco — falha silenciosa.
          });
        }
      } catch {
        // JSON inválido — ignora
      }
    };

    // ── Estado do bloqueio de entrada (.control → inputLockChanged) ──
    // O agent é a fonte de verdade: o viewer só reflete o que chega. Uma
    // liberação automática (lease/sessão) chega aqui e o cadeado volta sozinho.
    const processControlMessage = (payloadText: string) => {
      const envelope = decodeRemoteControlEnvelope(payloadText);
      if (!envelope) return;
      if (envelope.from === 'viewer') return; // eco do próprio PUB no subject
      const state = parseInputLockChanged(envelope);
      if (!state) return;
      // Qualquer estado vindo do agent confirma o comando (inclusive uma
      // recusa/falha): cancela o aviso de "agent desatualizado".
      if (lockPendingRef.current) {
        clearTimeout(lockPendingRef.current);
        lockPendingRef.current = null;
      }
      onInputLockStateChangeRef.current?.(state);
      const notice = describeInputLockEvent(state);
      if (notice) toast(notice, { icon: '🔓', duration: 6000 });
    };

    const processProtocol = () => {
      while (!cancelled) {
        const lineEnd = findCrlf(protocolBuffer, protoOffset);
        if (lineEnd < 0) return;

        const line = SHARED_TEXT_DECODER.decode(protocolBuffer.subarray(protoOffset, lineEnd));
        const tokens = line.trim().split(/\s+/);

        if (tokens[0] === 'MSG') {
          const subject = tokens[1] ?? '';
          const payloadLengthIndex = tokens.length === 5 ? 4 : 3;
          const payloadLength = Number.parseInt(tokens[payloadLengthIndex] ?? '', 10);
          if (!Number.isInteger(payloadLength) || payloadLength < 0) {
            onErrorRef.current?.(`NATS protocolo inválido: ${line}`);
            ws?.close(4000, 'Invalid MSG');
            return;
          }

          const payloadStart = lineEnd + 2;
          const payloadEnd = payloadStart + payloadLength;
          if (protocolBuffer.length < payloadEnd + 2) return;

          const payloadCopy = protocolBuffer.slice(payloadStart, payloadEnd);
          protoOffset = payloadEnd + 2;
          if (protoOffset === protocolBuffer.length) {
            protocolBuffer = new Uint8Array();
            protoOffset = 0;
          } else if (protoOffset > 65536) {
            protocolBuffer = protocolBuffer.slice(protoOffset);
            protoOffset = 0;
          }

          // Roteia por tipo de subject
          // Conexão PROVADA: dados reais chegando — o backoff de reconexão
          // volta a zero (autenticar sem receber nada não conta).
          reconnectAttemptsRef.current = 0;
          if (subject.endsWith('.event')) {
            processEventMessage(SHARED_TEXT_DECODER.decode(payloadCopy));
          } else if (subject.endsWith('.control')) {
            processControlMessage(SHARED_TEXT_DECODER.decode(payloadCopy));
          } else if (subject.endsWith('.frame.frag')) {
            processScreenFrameFrag(payloadCopy.buffer);
          } else if (subject.endsWith('.cursor.img')) {
            processCursorImageMessage(payloadCopy.buffer);
          } else if (subject.endsWith('.cursor')) {
            processCursorMessage(payloadCopy.buffer);
          } else if (subject.endsWith('.monitors')) {
            processMonitorsMessage(SHARED_TEXT_DECODER.decode(payloadCopy));
          } else if (subject.endsWith('.clipboard')) {
            processClipboardMessage(SHARED_TEXT_DECODER.decode(payloadCopy));
          } else if (subject.endsWith('.webrtc.out')) {
            void webRtcPeerRef.current?.handleSignal(SHARED_TEXT_DECODER.decode(payloadCopy));
          } else {
            // .frame (binário)
            processScreenFrame(payloadCopy.buffer);
          }
          continue;
        }

        protoOffset = lineEnd + 2;
        if (protoOffset === protocolBuffer.length) {
          protocolBuffer = new Uint8Array();
          protoOffset = 0;
        } else if (protoOffset > 65536) {
          protocolBuffer = protocolBuffer.slice(protoOffset);
          protoOffset = 0;
        }

        if (tokens[0] === 'INFO') {
          const connect = JSON.stringify({
            lang: 'discovery-web',
            version: '1.0',
            protocol: 1,
            headers: false,
            verbose: true,
            auth_token: jwt,
          });
          sendProtocol(`CONNECT ${connect}`);
          connectSent = true;
          continue;
        }

        if (tokens[0] === '+OK') {
          if (connectSent && !authenticated) {
            authenticated = true;
            // NOTA: o contador de reconexão NÃO é zerado aqui — autenticar não
            // prova que o stream funciona (o agent pode cair logo após o +OK).
            // O reset acontece no primeiro MSG roteado abaixo (dado real de
            // sessão), evitando backoff infinito em quedas em loop.
            setConnectionState('connected');
            sendProtocol(`SUB ${natsSubject}.frame 1`);
            sendProtocol(`SUB ${natsSubject}.frame.frag 3`);
            sendProtocol(`SUB ${natsSubject}.cursor 4`);
            sendProtocol(`SUB ${natsSubject}.cursor.img 5`);
            sendProtocol(`SUB ${natsSubject}.monitors 6`);
            sendProtocol(`SUB ${natsSubject}.event 2`);
            sendProtocol(`SUB ${natsSubject}.clipboard 7`);
            // KVM input lock: assina o .control (estado do agent) e consulta o
            // estado atual — cobre reload/reconexão sem depender de sorte.
            sendProtocol(`SUB ${natsSubject}.control 8`);
            // WebRTC P2P: se autorizado pelo servidor para esta sessão, assina
            // .webrtc.out e inicia a negociação via .webrtc.in; em caso de
            // falha ou canal fechado, o streaming segue pelo NATS.
            if (webrtcRef.current?.enabled) {
              sendProtocol(`SUB ${natsSubject}.webrtc.out 9`);
              webRtcPeerRef.current?.close();
              const peer = new RemoteWebRtcPeer({
                config: webrtcRef.current,
                channels: ['media', 'control'],
                receiveVideo: false,
                preferredVideoCodecs:
                  webrtcRef.current.videoCodecMode === 'h264'
                    ? ['video/H264']
                    : webrtcRef.current.videoCodecMode === 'av1'
                      ? ['video/AV1', 'video/H264']
                      : ['video/AV1', 'video/H264'],
                playoutDelayHintMs: webrtcRef.current.playoutDelayMaxMs ?? 0,
                onVideoTrack: (stream) => {
                  if (cancelled) return;
                  const videoTrack = stream.getVideoTracks()[0];
                  if (videoTrack && 'contentHint' in videoTrack) {
                    try {
                      (videoTrack as MediaStreamTrack & { contentHint: string }).contentHint = 'detail';
                    } catch {
                      // best-effort
                    }
                  }
                  const videoEl = videoRef.current;
                  if (videoEl) {
                    // Track presente: o <video> já pode ser exibido. O canvas
                    // continua por cima (vem depois no DOM) até o 1º quadro
                    // decodificado — evita a tela preta do caso antigo, em que
                    // o <video> só aparecia quando totalVideoFrames crescia.
                    rtpTrackPresentRef.current = true;
                    setRtpTrackPresent(true);
                    // Track novo ainda não tem prova: rearma o video-ready e
                    // garante que nenhum timer/rVFC anterior vaze em renegociação.
                    videoReadySentRef.current = false;
                    lastStatsPacketsReceivedRef.current = null;
                    lastStatsFramesDecodedRef.current = null;
                    stopVideoFrameCounter();
                    startVideoFrameCounter();
                    let lastDecodedFrames = 0;
                    const activateIfReady = (fromTimeUpdate: boolean) => {
                      if (cancelled) return;
                      if (videoEl.videoWidth <= 0 || videoEl.videoHeight <= 0) return;
                      const quality = typeof videoEl.getVideoPlaybackQuality === 'function'
                        ? videoEl.getVideoPlaybackQuality()
                        : null;
                      if (quality) {
                        if (quality.totalVideoFrames <= lastDecodedFrames) return;
                        lastDecodedFrames = quality.totalVideoFrames;
                        // NÃO mexer em lastRtpTotalFrames aqui (BUG DO 0 FPS):
                        // o ontimeupdate roda ~4x/s e reescrevia a base do Δ do
                        // HUD; o tick de 1 Hz media então só os poucos quadros
                        // desde o último timeupdate → "0 FPS" com vídeo fluindo.
                      } else if (!fromTimeUpdate) {
                        return;
                      }
                      if (stallSuspendedRef.current) return;
                      const totalDecodedFrames = quality ? quality.totalVideoFrames : 1;
                      const decision = resolveVideoPath({
                        current: videoPathRef.current,
                        hasTrack: rtpTrackPresentRef.current,
                        totalDecodedFrames,
                        decodedFramesGrew: true,
                        stallSuspended: stallSuspendedRef.current,
                        userWantsVideo: userWantsVideoRef.current,
                      });
                      applyVideoPath(decision.path, decision.reason);
                      if (decision.path === 'video') {
                        applyFitScale();
                        markVideoReady(
                          { totalDecodedFrames },
                          'primeiro quadro do track',
                        );
                      }
                    };
                    videoEl.onloadeddata = () => {
                      applyFitScale();
                      activateIfReady(false);
                    };
                    videoEl.onresize = () => {
                      applyFitScale();
                      activateIfReady(false);
                    };
                    videoEl.ontimeupdate = () => activateIfReady(true);
                    videoEl.srcObject = stream;
                    // NÃO engolir o erro: play() bloqueado (autoplay/política do
                    // navegador) explica a tela parada. O canvas segue visível,
                    // então só logamos em vez de falhar em silêncio.
                    void videoEl.play().catch((err) => {
                      console.warn('[RemoteScreenViewer] play() do vídeo RTP falhou; mantendo o canvas', err);
                    });
                  }
                },
                sendSignal: (frame) => {
                  const activeWs = wsRef.current;
                  if (!activeWs || activeWs.readyState !== WebSocket.OPEN) return;
                  const body = JSON.stringify(frame);
                  activeWs.send(`PUB ${natsSubject}.webrtc.in ${SHARED_TEXT_ENCODER.encode(body).length}\r\n${body}\r\n`);
                },
                onMessage: (label, buf) => {
                  if (label === 'media') {
                    reconnectAttemptsRef.current = 0;
                    processWebRtcMediaMessage(buf);
                  } else if (label === 'control') {
                    try {
                      const msg = JSON.parse(SHARED_TEXT_DECODER.decode(buf));
                      if (msg?.type === 'rtt-pong') {
                        handleRttPong(msg.ts);
                      }
                    } catch {
                      // ignora mensagens de controle não-JSON
                    }
                  }
                },
                onStateChange: (state) => {
                  if (state === 'failed' || state === 'closed') {
                    // Track morto: volta ao canvas, limpa o stall e rearma o
                    // watchdog para o próximo track.
                    rtpTrackPresentRef.current = false;
                    setRtpTrackPresent(false);
                    stallSuspendedRef.current = false;
                    rtpStalledRef.current = false;
                    videoReadySentRef.current = false;
                    rtpWatchdogRef.current?.reset();
                    lastRtpTotalFrames = 0;
                    lastRtpTotalFramesRef.current = 0;
                    stopVideoFrameCounter();
                    applyVideoPath('canvas', 'track RTP encerrado');
                    if (videoRef.current) {
                      videoRef.current.onloadeddata = null;
                      videoRef.current.onresize = null;
                      videoRef.current.ontimeupdate = null;
                      videoRef.current.srcObject = null;
                    }
                    requestKeyframeNow();
                  } else if (state === 'connected') {
                    requestKeyframeNow();
                  }
                },
              });
              peer.addCloseListener('media', () => {
                if (!cancelled) requestKeyframeNow();
              });
              webRtcPeerRef.current = peer;
              void peer.start();
              // Handshake de PRONTIDÃO (fix da corrida do selo).
              //
              // O agent publicava o transport_info alguns milissegundos após o
              // start, enquanto este viewer ainda estava assinando o .control.
              // Como o canal é pub/sub SEM retenção, a mensagem caía no vazio e
              // o selo ficava preso no default ("NATS") mesmo com o peer
              // connection conectado e os data channels abertos.
              //
              // Avisar "estou pronto" faz o agent reenviar o estado sob
              // demanda, em vez de depender de uma janela de tempo.
              if (sessionId) {
                controlSeqRef.current += 1;
                sendControlEnvelope(
                  buildViewerRemoteControlEnvelope(
                    'webrtcReady',
                    sessionId,
                    controlSeqRef.current,
                  ),
                );
              }
            }
            if (sessionId) {
              controlSeqRef.current += 1;
              sendControlEnvelope(buildInputLockQuery(sessionId, controlSeqRef.current));
            }
            // Modo 100% Canvas + Tiles WebP: anuncia moveRects nativo (COPY_RECT)
            // e não solicita vídeo H.264/AV1 via WebCodecs.
            if (wsRef.current && wsRef.current.readyState === WebSocket.OPEN) {
              const capPayload = JSON.stringify({
                action: 'viewer_capabilities',
                videoDecoders: [],
                moveRects: true,
              });
              wsRef.current.send(
                `PUB ${natsSubject}.control ${SHARED_TEXT_ENCODER.encode(capPayload).length}\r\n${capPayload}\r\n`,
              );
              const cEl = containerRef.current;
              if (cEl && cEl.clientWidth > 0 && cEl.clientHeight > 0) {
                const vpPayload = JSON.stringify({
                  action: 'viewport',
                  width: Math.round(cEl.clientWidth),
                  height: Math.round(cEl.clientHeight),
                  dpr: Math.min(window.devicePixelRatio || 1, 1.25),
                  scaleMode: scaleRef.current === 'fit' ? 'fit' : 'native',
                });
                wsRef.current.send(
                  `PUB ${natsSubject}.control ${SHARED_TEXT_ENCODER.encode(vpPayload).length}\r\n${vpPayload}\r\n`,
                );
                lastViewportSentRef.current = {
                  w: Math.round(cEl.clientWidth),
                  h: Math.round(cEl.clientHeight),
                  mode: scaleRef.current === 'fit' ? 'fit' : 'native',
                };
              }
            }
            // Pede keyframe SEMPRE que a conexão autentica — inclusive na
            // PRIMEIRA conexão. O agente publica a tela em modo dirty-rect
            // (tileMode é true por padrão, ver manager.go), e o canvas local
            // está vazio: sem um frame COMPLETO o viewer não tem base para
            // aplicar os patches e a tela aparece com faixas pretas que só
            // vão sendo preenchidas conforme o operador mexe o mouse.
            //
            // A premissa anterior ("na 1ª conexão o agent já envia key frame")
            // era FALSA: o agente marcava o primeiro frame como tile por causa
            // de um bug de ordem em session_screen.go (corrigido em
            // 2026-11-07). Pedir o keyframe aqui é defesa em profundidade —
            // vale para agentes antigos, já implantados, que não receberam a
            // correção (a frota leva tempo para atualizar).
            {
              const kf = JSON.stringify({ action: 'keyframe' });
              if (keyframeTimer) clearTimeout(keyframeTimer);
              keyframeTimer = setTimeout(() => {
                keyframeTimer = null;
                if (!cancelled && wsRef.current?.readyState === WebSocket.OPEN) {
                  wsRef.current.send(`PUB ${natsSubject}.control ${SHARED_TEXT_ENCODER.encode(kf).length}\r\n${kf}\r\n`);
                }
              }, 150);
            }
          }
          continue;
        }

        if (tokens[0] === 'PING') {
          sendProtocol('PONG');
          continue;
        }

        if (tokens[0] === '-ERR') {
          const reason = line.replace(/^-ERR\s*/i, '').replace(/^['"]|['"]$/g, '');
          onErrorRef.current?.(`NATS: ${reason || 'falha de protocolo'}`);
          ws?.close(4000, reason || 'NATS protocol error');
          return;
        }

        if (tokens[0] === 'INFO' || tokens[0] === 'PONG') continue;
      }
    };

    const connect = () => {
      if (cancelled) return;

      if (keyframeTimer) {
        clearTimeout(keyframeTimer);
        keyframeTimer = null;
      }
      protocolBuffer = new Uint8Array();
      protoOffset = 0;
      connectSent = false;
      authenticated = false;
      hasBaseFrame = false;
      lastMissingBaseKeyframeAt = 0;
      fragSeq = 0;
      clearFragBuffer();
      setConnectionState('connecting');

      // FIX 2026-09-17 (viewer 1006): navegadores NAO seguem redirects HTTP no
      // handshake de WebSocket. Se a URL configurada vier sem a barra final
      // (ex.: "wss://host/nats"), o nginx responde 308 -> "/nats/" e a conexão
      // morre com CloseEvent 1006. Garante a barra final no path.
      const normalizedNatsUrl = typeof natsUrl === 'string' && natsUrl && !natsUrl.endsWith('/')
        ? natsUrl + '/'
        : natsUrl;
      const socket = new WebSocket(normalizedNatsUrl);
      ws = socket;
      socket.binaryType = 'arraybuffer';
      wsRef.current = socket;

      socket.onopen = () => {
        if (cancelled || wsRef.current !== socket) return;
        console.log('[RemoteScreenViewer] WebSocket aberto; aguardando INFO do NATS');
      };

      socket.onmessage = (event) => {
        if (cancelled || wsRef.current !== socket) return;
        const bytes: Uint8Array<ArrayBufferLike> = typeof event.data === 'string'
          ? SHARED_TEXT_ENCODER.encode(event.data)
          : event.data instanceof ArrayBuffer
            ? new Uint8Array(event.data)
            : new Uint8Array();
        if (bytes.length === 0) return;

        if (protoOffset === protocolBuffer.length) {
          protocolBuffer = bytes;
          protoOffset = 0;
        } else {
          const unread = protocolBuffer.subarray(protoOffset);
          const merged = new Uint8Array(unread.length + bytes.length);
          merged.set(unread);
          merged.set(bytes, unread.length);
          protocolBuffer = merged;
          protoOffset = 0;
        }
        try {
          processProtocol();
        } catch (err) {
          console.error('[RemoteScreenViewer] Erro no parser NATS; reconectando', err);
          protocolBuffer = new Uint8Array();
          protoOffset = 0;
          try {
            socket.close(4001, 'NATS parser error');
          } catch {
            // ignore
          }
        }
      };

      socket.onerror = () => {
        if (cancelled || wsRef.current !== socket) return;
        console.error('[RemoteScreenViewer] NATS WebSocket error', {
          url: natsUrl,
          readyState: socket.readyState,
          reconnectAttempt: reconnectAttemptsRef.current,
        });
      };

      socket.onclose = (event) => {
        if (cancelled || wsRef.current !== socket) return;
        webRtcPeerRef.current?.close();
        webRtcPeerRef.current = null;

        console.warn('[RemoteScreenViewer] NATS WebSocket closed', {
          code: event.code,
          reason: event.reason,
          wasClean: event.wasClean,
          reconnectAttempt: reconnectAttemptsRef.current,
        });

        // Autorização/authentication recusada pelo servidor (-ERR + close com
        // o motivo): reconectar em loop com o MESMO token só acumula tentativas
        // — é erro terminal e o motivo vai na mensagem pro operador.
        if (/authorization|authentication|autentic|autoriz/i.test(event.reason || '')) {
          console.error('[RemoteScreenViewer] Conexão recusada por autorização:', event.reason);
          setConnectionState('error');
          onErrorRef.current?.(`Autorização NATS recusada: ${event.reason || 'credencial inválida'}`);
          return;
        }

        if (reconnectAttemptsRef.current < MAX_RECONNECT_ATTEMPTS) {
          const delay = RECONNECT_DELAYS[reconnectAttemptsRef.current];
          console.log(`[RemoteScreenViewer] Tentativa de reconexão ${reconnectAttemptsRef.current + 1}/${MAX_RECONNECT_ATTEMPTS} em ${delay}ms...`);
          reconnectTimer = setTimeout(() => {
            reconnectAttemptsRef.current++;
            connect();
          }, delay);
        } else {
          console.error('[RemoteScreenViewer] Esgotadas tentativas de reconexão');
          setConnectionState('error');
          onErrorRef.current?.('NATS connection closed — verifique se o servidor NATS está acessível.');
        }
      };
    };

    connect();

    // ── HUD honesto + watchdog de stall do RTP (1 Hz) ──────────────────────
    // Antes o FPS só era atualizado DENTRO do paint do canvas (ou pelo timer
    // que só rodava com rtpVideoActive verdadeiro): com um único quadro,
    // setFps nunca rodava e o HUD ficava em "0 FPS" para sempre.
    lastRtpTotalFrames = videoRef.current && typeof videoRef.current.getVideoPlaybackQuality === 'function'
      ? videoRef.current.getVideoPlaybackQuality().totalVideoFrames
      : 0;
    let hudTickBusy = false;
    let hudTickCount = 0;
    const hudTick = async () => {
      if (cancelled) return;
      if (isPausedRef.current || !activeRef.current) {
        // Aba oculta/inativa: o browser estrangula rAF e decoders — não mede.
        frameCountRef.current = 0;
        videoFrameCountRef.current = 0;
        const pausedVideo = videoRef.current;
        if (pausedVideo && typeof pausedVideo.getVideoPlaybackQuality === 'function') {
          lastRtpTotalFrames = pausedVideo.getVideoPlaybackQuality().totalVideoFrames;
        } else {
          lastRtpTotalFrames = rtpFallbackFramesRef.current;
        }
        return;
      }

      hudTickCount += 1;
      const hasTrack = rtpTrackPresentRef.current;

      // ── Estatísticas WebRTC RTP (1 Hz) ──
      // Coletadas ANTES de resolveVideoFpsDelta e do watchdog para termos
      // ΔframesDecoded, ΔpacketsReceived e roundTripMs reais nesta mesma janela.
      let decodedFromStats: number | null = null;
      let statsFramesDecodedDelta = 0;
      let packetsReceivedDelta: number | null = null;
      if (hasTrack) {
        try {
          const stats = await webRtcPeerRef.current?.getVideoStats();
          if (cancelled) return;
          if (typeof stats?.framesDecoded === 'number') {
            decodedFromStats = stats.framesDecoded;
            if (lastStatsFramesDecodedRef.current !== null && stats.framesDecoded >= lastStatsFramesDecodedRef.current) {
              statsFramesDecodedDelta = stats.framesDecoded - lastStatsFramesDecodedRef.current;
            }
            lastStatsFramesDecodedRef.current = stats.framesDecoded;
          }
          if (typeof stats?.packetsReceived === 'number') {
            if (lastStatsPacketsReceivedRef.current !== null && stats.packetsReceived >= lastStatsPacketsReceivedRef.current) {
              packetsReceivedDelta = stats.packetsReceived - lastStatsPacketsReceivedRef.current;
            } else {
              packetsReceivedDelta = 0;
            }
            lastStatsPacketsReceivedRef.current = stats.packetsReceived;
          }
          if (typeof stats?.roundTripMs === 'number' && Number.isFinite(stats.roundTripMs)) {
            lastLatMsRef.current = stats.roundTripMs;
            measuredRttMsRef.current = stats.roundTripMs;
            hasMeasuredRttRef.current = true;
            onLatencyRef.current?.(stats.roundTripMs);
          }
        } catch {
          decodedFromStats = null;
        }
      } else {
        lastStatsPacketsReceivedRef.current = null;
        lastStatsFramesDecodedRef.current = null;
        // Em modo 100% Canvas (sem track RTP), mede RTT real via ping/pong a cada 2s
        // e executa o Canvas TTFF Watchdog (2s -> keyframe, 5s -> fallback NATS/keyframe).
        if (hudTickCount % 2 === 1) {
          sendRttPing();
        }
        if (!hasRenderedFrameRef.current && wsRef.current?.readyState === WebSocket.OPEN) {
          if (hudTickCount === 2) {
            requestKeyframeNow();
          } else if (hudTickCount === 5) {
            // Se WebRTC conectado mas nenhum frame chegou ao canvas em 5s, fecha o peer
            // para cair automaticamente para o relay nativo NATS WSS e pede keyframe.
            if (webRtcPeerRef.current) {
              webRtcPeerRef.current.close('failed');
              webRtcPeerRef.current = null;
            }
            requestKeyframeNow();
          }
        }
      }

      // ── Amostra 1: frames decodificados (caminho RTP) ──
      const videoEl = videoRef.current;
      const quality = videoEl && typeof videoEl.getVideoPlaybackQuality === 'function'
        ? videoEl.getVideoPlaybackQuality()
        : null;
      const totalDecodedFrames = quality ? quality.totalVideoFrames : rtpFallbackFramesRef.current;
      const videoWindowFrames = videoFrameCountRef.current;
      videoFrameCountRef.current = 0;
      const usesRvfc = !!videoEl && typeof (videoEl as VideoFrameCallbackVideo).requestVideoFrameCallback === 'function';
      const fpsDelta = resolveVideoFpsDelta({
        usesRvfc,
        windowFrames: videoWindowFrames,
        totalDecodedFrames,
        lastTotalFrames: lastRtpTotalFrames,
        statsFramesDecodedDelta,
      });
      const rtpDelta = fpsDelta.delta;
      const decodedFramesGrew = rtpDelta > 0;
      lastRtpTotalFrames = fpsDelta.nextLastTotalFrames;

      // Frames de canvas/HVID pintados desde o último tick.
      const canvasDelta = frameCountRef.current;
      frameCountRef.current = 0;

      if (hasTrack && rtpDelta > 0) netFramesRef.current += rtpDelta;

      // ── Watchdog: só conta stall com evidência de pacotes/amostras sem decode ──
      if (hasTrack && !stallSuspendedRef.current) {
        if (decodedFromStats !== null) {
          rtpStatsSeenRef.current = true;
        } else if (!rtpStatsSeenRef.current && rtpFallbackFramesRef.current > 0) {
          decodedFromStats = rtpFallbackFramesRef.current;
        }
        markVideoReady({ totalDecodedFrames, statsFramesDecoded: decodedFromStats }, 'getVideoStats/totalVideoFrames');
        const agentMetricsSnapshot = agentMetricsRef.current;
        const agentRtpSamples =
          typeof agentMetricsSnapshot?.rtpSamples === 'number'
            ? agentMetricsSnapshot.rtpSamples
            : typeof agentMetricsSnapshot?.rtpPackets === 'number'
              ? agentMetricsSnapshot.rtpPackets
              : null;
        const action = rtpWatchdogRef.current?.sample(decodedFromStats, Date.now(), {
          packetsReceivedDelta,
          agentRtpSamples,
        }) ?? 'none';
        if (action !== 'none') rtpStalledRef.current = true;
        if (action === 'keyframe') {
          console.warn('[RemoteScreenViewer] RTP sem frames decodificados por ~2s; pedindo keyframe');
          requestKeyframeNow();
        } else if (action === 'suspend') {
          console.warn('[RemoteScreenViewer] RTP sem frames decodificados por ~4s; enviando video-suspend');
          stallSuspendedRef.current = true;
          videoReadySentRef.current = false;
          sendControlAction('video-suspend');
        }
      } else if (!hasTrack) {
        rtpWatchdogRef.current?.reset();
        rtpStalledRef.current = false;
      }

      if (decodedFramesGrew) {
        rtpStalledRef.current = false;
      }
      if (decodedFramesGrew && stallSuspendedRef.current) {
        stallSuspendedRef.current = false;
        rtpWatchdogRef.current?.reset();
        videoReadySentRef.current = false;
        videoResumeSentForTransitionRef.current = true;
        sendControlAction('video-resume');
        console.log('[RemoteScreenViewer] frames RTP voltaram a crescer; enviando video-resume e retomando vídeo');
        markVideoReady({ totalDecodedFrames }, 'frames voltaram a crescer');
      }

      // ── Caminho ativo (histerese) ──
      const decision = resolveVideoPath({
        current: videoPathRef.current,
        hasTrack,
        totalDecodedFrames,
        decodedFramesGrew,
        stallSuspended: stallSuspendedRef.current,
        userWantsVideo: userWantsVideoRef.current,
      });
      userWantsVideoRef.current = false;
      applyVideoPath(decision.path, decision.reason);

      // Tela legitimamente estática: já decodificou quadros e 0 pacotes novos.
      const isStaticIdle =
        hasTrack &&
        !rtpStalledRef.current &&
        totalDecodedFrames > 0 &&
        rtpDelta === 0 &&
        (packetsReceivedDelta === null || packetsReceivedDelta === 0);

      // ── FPS do caminho ATIVO ──
      const fpsResult = resolveActiveFps({
        path: videoPathRef.current,
        rtpDelta,
        canvasDelta,
        totalDecodedFrames,
        lastFps: lastNonZeroFpsRef.current,
        rtpStalled: rtpStalledRef.current,
        isStaticIdle,
      });
      if (fpsResult.fps > 0) lastNonZeroFpsRef.current = fpsResult.fps;
      const isIdleNow = fpsResult.source === 'idle';
      setFpsIdle((current) => (current === isIdleNow ? current : isIdleNow));
      setFps((current) => (current === fpsResult.fps ? current : fpsResult.fps));
      setHasMeasuredRtt((current) => (current === hasMeasuredRttRef.current ? current : hasMeasuredRttRef.current));
      setRtt((current) => (current === lastLatMsRef.current ? current : lastLatMsRef.current));
    };
    const hudTimer = setInterval(() => {
      if (hudTickBusy) return;
      hudTickBusy = true;
      void hudTick().finally(() => {
        hudTickBusy = false;
      });
    }, 1000);

    return () => {
      cancelled = true;
      clearInterval(hudTimer);
      stopVideoFrameCounter();
      clearFragBuffer();
      hvidDecodeTimeMapRef.current.clear();
      lastStatsPacketsReceivedRef.current = null;
      lastStatsFramesDecodedRef.current = null;
      measuredRttMsRef.current = null;
      hasMeasuredRttRef.current = false;
      natsLastFrameArrivalRef.current = null;
      natsJitterMaxMsRef.current = 0;
      if (reconnectTimer) {
        clearTimeout(reconnectTimer);
        reconnectTimer = null;
      }
      if (keyframeTimer) {
        clearTimeout(keyframeTimer);
        keyframeTimer = null;
      }
      if (rafPaintId !== null) {
        cancelAnimationFrame(rafPaintId);
        rafPaintId = null;
      }
      for (const p of pendingPaints) {
        for (const bmp of p.bitmaps) bmp?.close?.();
      }
      pendingPaints.length = 0;
      if (bgSnapshotRef.current) {
        bgSnapshotRef.current.width = 0;
        bgSnapshotRef.current.height = 0;
        bgSnapshotRef.current = null;
      }
      if (cursorImage?.bitmap) {
        cursorImage.bitmap.close();
        cursorImage = null;
      }
      webRtcPeerRef.current?.close();
      webRtcPeerRef.current = null;
      // Estado de caminho volta ao default: uma (re)conexão nova não pode
      // herdar 'video'/'suspended' de um track que já não existe.
      rtpVideoActiveRef.current = false;
      videoPathRef.current = 'canvas';
      setVideoPath((current) => (current === 'canvas' ? current : 'canvas'));
      rtpTrackPresentRef.current = false;
      setRtpTrackPresent(false);
      stallSuspendedRef.current = false;
      rtpStalledRef.current = false;
      userWantsVideoRef.current = false;
      lastRtpTotalFrames = 0;
      lastRtpTotalFramesRef.current = 0;
      lastNonZeroFpsRef.current = 0;
      rtpFallbackFramesRef.current = 0;
      videoFrameCountRef.current = 0;
      rtpStatsSeenRef.current = false;
      videoReadySentRef.current = false;
      rtpWatchdogRef.current?.reset();
      if (videoRef.current) {
        videoRef.current.onloadeddata = null;
        videoRef.current.onresize = null;
        videoRef.current.ontimeupdate = null;
        videoRef.current.srcObject = null;
      }
      webCodecsDecoder?.close();
      webCodecsDecoder = null;
      resetAnnotationHistoryRef.current();
      if (ws) ws.close();
    };
  }, [natsSubject, sessionId, natsUrl, jwt, decodeFrame, renderFrame, sendControlEnvelope, applyVideoPath, reconnectKey]);

  // Input capture (mouse/keyboard) — coordenadas corretas C2
  useEffect(() => {
    const canvas = canvasRef.current;
    // NOTA: NÃO checar wsRef.current aqui. Os listeners devem ser sempre
    // anexados, independente do estado da conexão. O sendInput já verifica
    // wsRef.current?.readyState === WebSocket.OPEN no momento do envio.
    // Se retornássemos cedo quando wsRef.current é null (ex: reconexão ou
    // conexão ainda não estabelecida), os listeners nunca seriam adicionados,
    // pois a dependência é apenas [natsSubject] e o efeito não re-roda.
    if (!canvas) return;

    // Foca o canvas no mount para capturar teclado imediatamente
    canvas.focus();

    const getFrameCoords = (clientX: number, clientY: number): { x: number; y: number } | null => {
      // Bloqueia cliques antes do 1º frame (evita enviar coordenadas 300x150).
      if (!hasRenderedFrameRef.current) return null;
      const videoEl = videoRef.current;
      const useVideo = directVideoActiveRef.current && videoEl && videoEl.videoWidth > 0 && videoEl.videoHeight > 0;
      const targetEl = useVideo ? videoEl : canvas;
      if (!targetEl) return null;
      const rect = targetEl.getBoundingClientRect();
      const cssW = rect.width;
      const cssH = rect.height;
      const bmpW = useVideo ? videoEl.videoWidth : canvas.width;
      const bmpH = useVideo ? videoEl.videoHeight : canvas.height;
      if (cssW <= 0 || cssH <= 0 || bmpW <= 0 || bmpH <= 0) return null;

      const ratio = Math.min(cssW / bmpW, cssH / bmpH);
      const letterboxW = bmpW * ratio;
      const letterboxH = bmpH * ratio;
      const offsetX = (cssW - letterboxW) / 2;
      const offsetY = (cssH - letterboxH) / 2;

      const imgX = (clientX - rect.left - offsetX) / ratio;
      const imgY = (clientY - rect.top - offsetY) / ratio;
      if (imgX < 0 || imgY < 0 || imgX > bmpW || imgY > bmpH) return null; // bars
      return { x: Math.round(imgX), y: Math.round(imgY) };
    };

    let moveThrottle: ReturnType<typeof setTimeout> | null = null;
    let lastMove: MouseEvent | null = null;
    const THROTTLE_MS = 16; // ~60 fps

    const sendInput = (type: string, data: Record<string, unknown>, opts?: { requireCoords?: boolean }) => {
      if (!natsSubject) return;

      const hasCoords = data.x !== undefined;
      const frameCoords = hasCoords ? getFrameCoords(data.x as number, data.y as number) : null;

      // Eventos que EXIGEM posição (mousemove, mousedown) são descartados quando
      // o cursor está fora da área útil do frame (abas/header/letterbox/vazio),
      // evitando que o agente normalize coordenadas de viewport contra o frame.
      // Eventos SEM exigência de posição (mouseup, wheel, keydown/keyup) NUNCA
      // são bloqueados — senão o botão do mouse remoto ficaria "preso" ao soltar
      // fora do canvas, e o scroll/botões parariam de funcionar no remoto.
      if (opts?.requireCoords && hasCoords && !frameCoords) return;

      const activeVideo = directVideoActiveRef.current ? videoRef.current : null;
      const frameW = (activeVideo && activeVideo.videoWidth > 0 ? activeVideo.videoWidth : canvas?.width) ?? 1920;
      const frameH = (activeVideo && activeVideo.videoHeight > 0 ? activeVideo.videoHeight : canvas?.height) ?? 1080;

      const payload = JSON.stringify({
        type,
        ...data,
        ...(frameCoords ? { x: frameCoords.x, y: frameCoords.y } : {}),
        frameWidth: frameW,
        frameHeight: frameH,
        ts: Date.now(),
      });
      if (webRtcPeerRef.current?.send('control', payload)) return;
      if (wsRef.current?.readyState !== WebSocket.OPEN) return;
      wsRef.current.send(`PUB ${natsSubject}.input ${SHARED_TEXT_ENCODER.encode(payload).length}\r\n${payload}\r\n`);
    };

    sendFrameAckRef.current = (seq: number) => {
      if (!natsSubject) return;
      const payload = JSON.stringify({ type: 'frame_ack', seq });
      if (webRtcPeerRef.current?.send('control', payload)) return;
      if (wsRef.current?.readyState !== WebSocket.OPEN) return;
      wsRef.current.send(`PUB ${natsSubject}.input ${SHARED_TEXT_ENCODER.encode(payload).length}\r\n${payload}\r\n`);
    };

    const hasControlTransport = () =>
      webRtcPeerRef.current?.isChannelOpen('control') === true ||
      wsRef.current?.readyState === WebSocket.OPEN;

    // Teclas especiais (Ctrl+Alt+Del, Win+L, Alt+Tab...): valida o id contra a
    // allow-list do agent e publica o evento "keycombo" no DataChannel 'control'
    // ou no NATS .input.
    sendSpecialKeyRef.current = (combo: string) => {
      if (!hasControlTransport() || !natsSubject) {
        toast.error('Sessão de tela não está conectada.');
        return;
      }
      try {
        sendInput(buildSpecialKeyInput(combo).type, { combo });
      } catch (err) {
        toast.error(err instanceof Error ? err.message : 'Combinação de teclas não suportada.');
        return;
      }
      // Aguarda a confirmação do agent; sem ela, provavelmente o agent da
      // máquina é antigo e ignora o evento (o clique "não faz nada").
      if (specialKeyPendingRef.current) clearTimeout(specialKeyPendingRef.current);
      specialKeyPendingRef.current = setTimeout(() => {
        specialKeyPendingRef.current = null;
        toast(
          'Sem confirmação do host remoto para a tecla especial. O agent dessa máquina pode estar desatualizado (sem suporte a teclas especiais).',
          { icon: '⚠️', duration: 5000 },
        );
      }, SPECIAL_KEY_ACK_TIMEOUT_MS);
    };

    // Bloqueio de entrada (KVM lock): comando pelo .control; o estado volta pelo
    // mesmo canal e alimenta o cadeado. O viewer NUNCA assume o estado local.
    sendInputLockRef.current = (locked: boolean) => {
      if (!natsSubject || !sessionId) {
        toast.error('Sessão de tela sem identificador para o bloqueio de entrada.');
        return;
      }
      controlSeqRef.current += 1;
      const sent = sendControlEnvelope(
        buildInputLockCommand(sessionId, controlSeqRef.current, locked),
      );
      if (!sent) {
        toast.error('Sessão de tela não está conectada.');
        return;
      }
      if (lockPendingRef.current) clearTimeout(lockPendingRef.current);
      lockPendingRef.current = setTimeout(() => {
        lockPendingRef.current = null;
        toast(
          'Sem confirmação do host remoto para o bloqueio de entrada. O agent dessa máquina pode estar desatualizado.',
          { icon: '⚠️', duration: 5000 },
        );
      }, SPECIAL_KEY_ACK_TIMEOUT_MS);
    };

    sendAnnotationRef.current = (cmd: AnnotationCommand) => {
      if (wsRef.current?.readyState !== WebSocket.OPEN || !natsSubject) return false;
      const payload = JSON.stringify(cmd);
      wsRef.current.send(
        `PUB ${natsSubject}.annotate ${SHARED_TEXT_ENCODER.encode(payload).length}\r\n${payload}\r\n`,
      );
      return true;
    };

    const onMouseDown = (e: MouseEvent) => {
      if (annotatingRef.current) return;
      (directVideoActiveRef.current ? videoRef.current : canvas)?.focus();
      sendInput('mousedown', { button: e.button, x: e.clientX, y: e.clientY }, { requireCoords: true });
    };
    // mouseup é registrado no DOCUMENT (não no canvas) e enviado SEM coordenadas:
    // ele libera o botão pressionado onde quer que o cursor termine (mesmo se o
    // usuário soltar fora da área útil do frame após arrastar). O agente ignora
    // x/y no mouseup — só precisa do `button` para liberar.
    const onMouseUp = (e: MouseEvent) => {
      if (!activeRef.current || annotatingRef.current) return;
      sendInput('mouseup', { button: e.button });
    };
    const onMouseMove = (e: MouseEvent) => {
      if (!activeRef.current) return;
      // Info overlay hover detection — sem pointer-events, detecta via coordenadas
      // com cache do rect a cada 250ms para evitar layout reflow a 125-1000 Hz.
      const overlay = infoOverlayRef.current;
      if (overlay) {
        const now = performance.now();
        let cached = infoOverlayRectRef.current;
        if (!cached || now - cached.at > 250) {
          cached = { rect: overlay.getBoundingClientRect(), at: now };
          infoOverlayRectRef.current = cached;
        }
        const r = cached.rect;
        setInfoHovered(e.clientX >= r.left && e.clientX <= r.right && e.clientY >= r.top && e.clientY <= r.bottom);
      }
      if (annotatingRef.current) return;
      lastMove = e;
      if (moveThrottle) return;
      moveThrottle = setTimeout(() => {
        if (lastMove && !annotatingRef.current) {
          sendInput('mousemove', { x: lastMove.clientX, y: lastMove.clientY }, { requireCoords: true });
        }
        moveThrottle = null;
      }, THROTTLE_MS);
    };
    const onWheel = (e: WheelEvent) => {
      if (annotatingRef.current) return;
      e.preventDefault();
      // Firefox pode mandar deltaMode≠0 em vez de pixels. O agente injeta o
      // wheel em pixels; sem normalizar o scroll fica quase imperceptível
      // (delta 3 vira 3 unidades). DOM_DELTA_LINE=1, DOM_DELTA_PAGE=2.
      const unit = WHEEL_DELTA_UNITS[e.deltaMode] ?? WHEEL_DELTA_UNITS[0];
      sendInput('wheel', { deltaX: e.deltaX * unit, deltaY: e.deltaY * unit });
    };

    // ── Clipboard local→remoto (front→agent) ──
    // Ao pressionar Ctrl+V no viewer, lê o clipboard local do navegador e
    // publica o texto em .clipboard.req. O agente aplica no clipboard do
    // Windows e injeta Ctrl+V no app remoto focado.
    const sendClipboard = async () => {
      if (wsRef.current?.readyState !== WebSocket.OPEN || !natsSubject) return;
      try {
        const text = await navigator.clipboard?.readText?.();
        if (!text) return;
        const payload = JSON.stringify({ text });
        wsRef.current.send(`PUB ${natsSubject}.clipboard.req ${SHARED_TEXT_ENCODER.encode(payload).length}\r\n${payload}\r\n`);
      } catch {
        // Clipboard API pode exigir permissão/foco — falha silenciosa.
      }
    };
    // K3: captura o teclado quando o foco está no canvas OU em qualquer
    // elemento dentro do container do viewer (ex: após clicar em controles
    // sobrepostos). Antes, clicar fora do canvas perdia o input de teclado
    // até clicar de volta no canvas.
    const isKeyboardTarget = () => {
      const active = document.activeElement;
      return active === canvas || containerRef.current?.contains(active);
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (!activeRef.current || annotatingRef.current) return;
      // Ignora se o foco está em um input/textarea/select/contentEditable (não rouba o teclado)
      const active = document.activeElement;
      if (
        active &&
        (active.tagName === 'INPUT' ||
          active.tagName === 'TEXTAREA' ||
          active.tagName === 'SELECT' ||
          (active instanceof HTMLElement && active.isContentEditable))
      ) {
        return;
      }
      if (!isKeyboardTarget()) return;

      // Clipboard: Ctrl+V → envia o clipboard local para o remoto (via .clipboard.req).
      // O agente aplica o texto no clipboard do Windows e injeta Ctrl+V no app remoto.
      // e.repeat: Ctrl+V segurado dispara keydown repetido (~30/s) — sem o guard,
      // cada repeat colaria o clipboard de novo no remoto.
      if (e.ctrlKey && e.key.toLowerCase() === 'v') {
        if (!e.repeat) {
          e.preventDefault();
          sendClipboard();
        }
        return;
      }
      // Ctrl+C → copia do remoto para o local (o agente publica em .clipboard
      // quando detecta mudança; o viewer já subscreve .clipboard).
      // As teclas são enviadas normalmente para o agente (Ctrl+C no remoto).

      e.preventDefault();
      sendInput('keydown', { key: e.key, code: e.code, ctrl: e.ctrlKey, shift: e.shiftKey, alt: e.altKey, meta: e.metaKey });
    };
    const onKeyUp = (e: KeyboardEvent) => {
      if (!activeRef.current || annotatingRef.current) return;
      // keyup é SEMPRE enviado, mesmo se o foco migrou para um input/textarea
      // local durante o hold (ex.: usuário segurou backspace no canvas e clicou
      // numa busca local antes de soltar). Sem isso o keyup se perde e a tecla
      // fica "presa" (logicamente down) no remoto até o watchdog do agent agir.
      // O guard de INPUT/TEXTAREA/SELECT continua apenas no keydown.
      sendInput('keyup', { key: e.key, code: e.code, ctrl: e.ctrlKey, shift: e.shiftKey, alt: e.altKey, meta: e.metaKey });
    };
    const onContextMenu = (e: MouseEvent) => { e.preventDefault(); };

    const videoEl = videoRef.current;
    canvas.addEventListener('mousedown', onMouseDown);
    videoEl?.addEventListener('mousedown', onMouseDown);
    // mouseup é no DOCUMENT (não no canvas) — libera o botão mesmo se o cursor
    // terminar fora da área útil do frame após um arrasto (evita botão "preso").
    document.addEventListener('mouseup', onMouseUp);
    document.addEventListener('mousemove', onMouseMove);
    canvas.addEventListener('wheel', onWheel);
    videoEl?.addEventListener('wheel', onWheel);
    canvas.addEventListener('contextmenu', onContextMenu);
    videoEl?.addEventListener('contextmenu', onContextMenu);
    document.addEventListener('keydown', onKeyDown);
    document.addEventListener('keyup', onKeyUp);

    // ── netstats (2s): evidência de congestão para o Auto do agent ──
    // Funciona tanto em WebRTC (DataChannel 'control' mesmo se WS NATS oscilar)
    // quanto em NATS puro (com RTT real via rtt-ping/rtt-pong e jitter de chegada).
    const netstatsTimer = setInterval(() => {
      if (!hasControlTransport() || !natsSubject) return;
      const bytes = netBytesRef.current;
      const frames = netFramesRef.current;
      netBytesRef.current = 0;
      netFramesRef.current = 0;
      const recvKbps = Math.round((bytes * 8) / 2 / 1000); // média na janela de 2s
      const queueAge = Math.max(0, netDecodeMaxMsRef.current);
      const queueSamples = netDecodeSamplesRef.current;
      netDecodeMaxMsRef.current = 0;
      netDecodeSamplesRef.current = 0;
      const natsJitterMs = Math.round(natsJitterMaxMsRef.current);
      natsJitterMaxMsRef.current = 0;
      const base = { recvKbps, recvFrames: frames };
      const hasRtpTrack = rtpTrackPresentRef.current && typeof webRtcPeerRef.current?.getVideoStats === 'function';
      if (!hasRtpTrack) {
        const measuredRtt = measuredRttMsRef.current ?? 0;
        const sampleCount = queueSamples > 0 ? queueSamples : (hasMeasuredRttRef.current ? 1 : 0);
        if (sampleCount > 0) {
          sendInput('netstats', {
            ...base,
            feedbackVersion: 2,
            lossPct: 0,
            jitterMs: natsJitterMs,
            frameAgeMs: Math.round(queueAge),
            rttMs: measuredRtt,
            samples: sampleCount,
          });
        }
        return;
      }
      void webRtcPeerRef.current?.getVideoStats().then((stats) => {
        if (!hasControlTransport() || !natsSubject) return;
        const { sample, baseline } = buildWebRtcCongestionSample(stats, netStatsBaselineRef.current);
        netStatsBaselineRef.current = baseline;
        if (!sample) return; // primeira amostra ou contadores sem avanço
        sendInput('netstats', {
          ...base, feedbackVersion: 2,
          lossPct: sample.lossPct, jitterMs: sample.jitterMs,
          frameAgeMs: Math.max(sample.frameAgeMs, queueAge),
          rttMs: sample.rttMs, samples: sample.samples,
        });
      }).catch(() => {
        // Falha na API de estatísticas não vira 0% de perda nem derruba o stream.
      });
    }, 2000);

    return () => {
      canvas.removeEventListener('mousedown', onMouseDown);
      videoEl?.removeEventListener('mousedown', onMouseDown);
      document.removeEventListener('mouseup', onMouseUp);
      document.removeEventListener('mousemove', onMouseMove);
      canvas.removeEventListener('wheel', onWheel);
      videoEl?.removeEventListener('wheel', onWheel);
      canvas.removeEventListener('contextmenu', onContextMenu);
      videoEl?.removeEventListener('contextmenu', onContextMenu);
      document.removeEventListener('keydown', onKeyDown);
      document.removeEventListener('keyup', onKeyUp);
      if (moveThrottle) clearTimeout(moveThrottle);
      clearInterval(netstatsTimer);
      hvidDecodeTimeMapRef.current.clear();
      sendSpecialKeyRef.current = () => {};
      sendInputLockRef.current = () => {};
      sendAnnotationRef.current = () => false;
      sendFrameAckRef.current = () => {};
      if (lockPendingRef.current) {
        clearTimeout(lockPendingRef.current);
        lockPendingRef.current = null;
      }
      if (specialKeyPendingRef.current) {
        clearTimeout(specialKeyPendingRef.current);
        specialKeyPendingRef.current = null;
      }
    };
  }, [natsSubject, sessionId, sendControlEnvelope]);

  // Pause on visibility change (M11) + request keyframe ao voltar.
  // Quando a aba do navegador fica oculta o browser pode descartar o canvas
  // (ou limpar o backing store); ao voltar, a tela fica PRETA até o próximo
  // dirty rect chegar. Fix: ao ficar visível de novo, publica {action:"keyframe"}
  // no subject .control — o agent força o próximo frame COMPLETO (sem tiles/
  // dirty rects) e a tela inteira é redesenhada imediatamente.
  useEffect(() => {
    const requestKeyframe = () => {
      const ws = wsRef.current;
      if (!ws || ws.readyState !== WebSocket.OPEN || !natsSubject) return;
      const payload = JSON.stringify({ action: 'keyframe' });
      ws.send(`PUB ${natsSubject}.control ${SHARED_TEXT_ENCODER.encode(payload).length}\r\n${payload}\r\n`);
    };
    let visibilityTimer: ReturnType<typeof setTimeout> | null = null;
    let resizeKeyframeTimer: ReturnType<typeof setTimeout> | null = null;
    const onVisibility = () => {
      setIsPaused(document.hidden);
      if (!document.hidden) {
        if (visibilityTimer) clearTimeout(visibilityTimer);
        visibilityTimer = setTimeout(() => {
          visibilityTimer = null;
          requestKeyframe();
        }, 100);
      }
    };
    document.addEventListener('visibilitychange', onVisibility);
    const canvas = canvasRef.current;
    const onContextLost = (e: Event) => {
      e.preventDefault();
    };
    const onContextRestored = () => {
      requestKeyframe();
    };
    canvas?.addEventListener('contextlost', onContextLost);
    canvas?.addEventListener('contextrestored', onContextRestored);

    const container = containerRef.current;
    let resizeObs: ResizeObserver | null = null;
    let firstResize = true;
    if (container) {
      resizeObs = new ResizeObserver(() => {
        infoOverlayRectRef.current = null;
        if (container.clientWidth > 0 && container.clientHeight > 0 && !firstResize) {
          // Suprime pedido de keyframe ao redimensionar o container quando o
          // caminho RTP H.264/AV1 já está ativo (o <video> escala no browser).
          if (videoPathRef.current === 'video') {
            firstResize = false;
            return;
          }
          if (resizeKeyframeTimer) clearTimeout(resizeKeyframeTimer);
          resizeKeyframeTimer = setTimeout(() => {
            resizeKeyframeTimer = null;
            const ws = wsRef.current;
            if (ws && ws.readyState === WebSocket.OPEN) {
              const nw = Math.round(container.clientWidth);
              const nh = Math.round(container.clientHeight);
              const mode = scaleRef.current === 'fit' ? 'fit' : 'native';
              const prev = lastViewportSentRef.current;
              const changed = !prev || prev.mode !== mode ||
                Math.abs(nw - prev.w) / Math.max(prev.w, 1) >= 0.1 ||
                Math.abs(nh - prev.h) / Math.max(prev.h, 1) >= 0.1;
              if (changed && nw > 0 && nh > 0) {
                const vpPayload = JSON.stringify({
                  action: 'viewport',
                  width: nw,
                  height: nh,
                  dpr: Math.min(window.devicePixelRatio || 1, 1.25),
                  scaleMode: mode,
                });
                ws.send(`PUB ${natsSubject}.control ${SHARED_TEXT_ENCODER.encode(vpPayload).length}\r\n${vpPayload}\r\n`);
                lastViewportSentRef.current = { w: nw, h: nh, mode };
              }
            }
          }, 500);
        }
        firstResize = false;
      });
      resizeObs.observe(container);
    }
    return () => {
      document.removeEventListener('visibilitychange', onVisibility);
      canvas?.removeEventListener('contextlost', onContextLost);
      canvas?.removeEventListener('contextrestored', onContextRestored);
      resizeObs?.disconnect();
      if (visibilityTimer) clearTimeout(visibilityTimer);
      if (resizeKeyframeTimer) clearTimeout(resizeKeyframeTimer);
    };
  }, [natsSubject]);

  useEffect(() => {
    const ws = wsRef.current;
    const container = containerRef.current;
    if (!natsSubject || !ws || ws.readyState !== WebSocket.OPEN || !container) return;
    const nw = Math.round(container.clientWidth);
    const nh = Math.round(container.clientHeight);
    if (nw <= 0 || nh <= 0) return;
    const mode = scale === 'fit' ? 'fit' : 'native';
    const prev = lastViewportSentRef.current;
    if (prev && prev.mode === mode) return;
    const vpPayload = JSON.stringify({
      action: 'viewport',
      width: nw,
      height: nh,
      dpr: Math.min(window.devicePixelRatio || 1, 1.25),
      scaleMode: mode,
    });
    ws.send(`PUB ${natsSubject}.control ${SHARED_TEXT_ENCODER.encode(vpPayload).length}\r\n${vpPayload}\r\n`);
    lastViewportSentRef.current = { w: nw, h: nh, mode };
  }, [scale, natsSubject]);

  useEffect(() => {
    if (!active || !natsSubject) return;
    const ws = wsRef.current;
    if (!ws || ws.readyState !== WebSocket.OPEN) return;
    const payload = JSON.stringify({ action: 'keyframe' });
    ws.send(`PUB ${natsSubject}.control ${SHARED_TEXT_ENCODER.encode(payload).length}\r\n${payload}\r\n`);
  }, [active, natsSubject]);

  // Ao alternar directVideoActive (<video> ↔ <canvas>):
  // 1. Se saiu de directVideoActive (true → false), copia imediatamente o quadro
  //    atual do <video> para o <canvas> (evita canvas preto/obsoleto em modo
  //    apresentação, cursor remoto ou video_suspended).
  // 2. Se o elemento anterior tinha foco de teclado, transfere o foco para o
  //    elemento recém-visível para não derrubar a captura de teclado.
  useLayoutEffect(() => {
    const prev = prevDirectVideoActiveRef.current;
    prevDirectVideoActiveRef.current = directVideoActive;
    if (prev === directVideoActive) return;

    const videoEl = videoRef.current;
    const canvas = canvasRef.current;

    if (prev && !directVideoActive && videoEl && canvas && videoEl.videoWidth > 0 && videoEl.videoHeight > 0) {
      const ctx = canvas.getContext('2d', { alpha: false, desynchronized: true });
      if (ctx) {
        if (canvas.width !== videoEl.videoWidth || canvas.height !== videoEl.videoHeight) {
          canvas.width = videoEl.videoWidth;
          canvas.height = videoEl.videoHeight;
        }
        try {
          ctx.drawImage(videoEl, 0, 0, canvas.width, canvas.height);
        } catch {
          // best-effort snapshot
        }
        applyFitScale();
      }
    }

    const prevEl = prev ? videoEl : canvas;
    const nextEl = directVideoActive ? videoEl : canvas;
    if (prevEl && nextEl && document.activeElement === prevEl) {
      nextEl.focus();
    }
  }, [directVideoActive, applyFitScale]);

  // Dimensionamento HiDPI: aplica escala tanto em 'fit' quanto em '100%'
  // (compensando window.devicePixelRatio para 1:1 nítido sem blur bilinear).
  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;

    const recalc = () => applyFitScale();

    const observer = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(recalc) : null;
    observer?.observe(container);
    window.addEventListener('resize', recalc);
    recalc();

    return () => {
      observer?.disconnect();
      window.removeEventListener('resize', recalc);
    };
  }, [scale, directVideoActive, applyFitScale]);

  // Toggle fullscreen — o pai (RemoteSession) controla o fullscreen: delega a
  // alternância para ele, que chama fullscreenApi no container correto e
  // sincroniza o estado via fullscreenchange. Sem pai, gerencia o próprio
  // container (fallback para uso isolado do viewer).
  const toggleFullscreen = useCallback(() => {
    if (onToggleFullscreen) {
      onToggleFullscreen();
      return;
    }
    const el = containerRef.current;
    if (!el) return;
    if (isFullscreen) {
      void fullscreenApi.exit();
    } else {
      void fullscreenApi.request(el);
    }
  }, [onToggleFullscreen, isFullscreen]);

  // Reconexão manual — força o useEffect de conexão a rodar de novo.
  const handleReconnect = useCallback(() => {
    setConnectionState('connecting');
    setReconnectKey((k) => k + 1);
  }, []);

  // "Retomar vídeo" (video-resume): só aparece quando o caminho foi suspenso
  // por stall. Reenvia a ação ao agente e deixa a política (histerese) decidir
  // o caminho no próximo tick — voltar a 'video' na força daria tela preta.
  const handleResumeVideo = useCallback(() => {
    // Retomada explícita: zera o veredito de stall para o HUD/política poderem
    // dar uma chance nova ao track (o watchdog rearma do zero).
    stallSuspendedRef.current = false;
    rtpStalledRef.current = false;
    rtpWatchdogRef.current?.reset();
    userWantsVideoRef.current = true;
    videoResumeSentForTransitionRef.current = true;
    if (!sendControlActionRef.current('video-resume')) {
      videoResumeSentForTransitionRef.current = false;
      toast.error('Sessão de tela não está conectada.');
    }
  }, []);

  const syncAnnotationHistory = useCallback(() => {
    if (annotationPruneTimerRef.current) {
      clearTimeout(annotationPruneTimerRef.current);
      annotationPruneTimerRef.current = null;
    }
    const now = Date.now();
    annotationHistoryRef.current = annotationHistoryRef.current.filter(
      (entry) => entry.expiresAt === null || entry.expiresAt > now,
    );
    setActiveAnnotationCount(annotationHistoryRef.current.length);
    setAnnotationShapes(annotationHistoryRef.current.map((entry) => entry.cmd));

    // Próximo número do selo = maior número ativo + 1 (Limpar volta ao 1).
    let maxLabel = 0;
    for (const entry of annotationHistoryRef.current) {
      if (entry.cmd.tool !== 'number') continue;
      const n = Number(entry.cmd.text);
      if (Number.isFinite(n) && n > maxLabel) maxLabel = n;
    }
    setNextLabelNumber(Math.floor(maxLabel) + 1);

    let nextExpiry: number | null = null;
    for (const entry of annotationHistoryRef.current) {
      if (entry.expiresAt !== null && (nextExpiry === null || entry.expiresAt < nextExpiry)) {
        nextExpiry = entry.expiresAt;
      }
    }
    if (nextExpiry !== null) {
      const delay = Math.max(50, nextExpiry - now + 20);
      annotationPruneTimerRef.current = setTimeout(() => {
        syncAnnotationHistory();
      }, delay);
    }
  }, []);

  useEffect(() => {
    return () => {
      if (annotationPruneTimerRef.current) {
        clearTimeout(annotationPruneTimerRef.current);
        annotationPruneTimerRef.current = null;
      }
    };
  }, []);

  const updateAnnotationSettings = useCallback((next: AnnotationSettings) => {
    setAnnotationSettings(next);
  }, []);

  resetAnnotationHistoryRef.current = () => {
    annotationHistoryRef.current = [];
    annotationRedoRef.current = [];
    setAnnotationRedoCount(0);
    syncAnnotationHistory();
    setAnnotationResetToken((t) => t + 1);
    setAnnotationClearToken((t) => t + 1);
  };

  // Handle imperativo para os controles do rodapé do pai. Delega para os refs
  // (sempre atualizados pelo efeito de conexão), então pode ser estável.
  useImperativeHandle(
    ref,
    () => ({
      sendSpecialKey: (id: string) => {
        sendSpecialKeyRef.current(id);
        // Os controles moram no rodapé do PAI: sem devolver o foco ao canvas,
        // as teclas seguintes não seriam capturadas pelo viewer.
        canvasRef.current?.focus();
      },
      setInputLock: (locked: boolean) => {
        sendInputLockRef.current(locked);
        canvasRef.current?.focus();
      },
      clearAnnotations: () => {
        annotationHistoryRef.current = [];
        annotationRedoRef.current = [];
        setAnnotationRedoCount(0);
        syncAnnotationHistory();
        setAnnotationResetToken((t) => t + 1);
        setAnnotationClearToken((t) => t + 1);
        sendAnnotationRef.current(buildClearAnnotationsCommand());
      },
    }),
    [syncAnnotationHistory],
  );

  const handleCommitAnnotation = useCallback((cmd: AnnotationCommand) => {
    const sent = sendAnnotationRef.current(cmd);
    if (!sent && cmd.op === 'add') {
      // Antes isto era silencioso: a anotação ficava no "histórico" local mas
      // NUNCA chegava ao desktop remoto. Avisa o operador e não a contabiliza.
      toast.error('Sessão de tela não está conectada — a anotação não foi enviada.');
      return;
    }
    if (cmd.op === 'add' && sent) {
      annotationHistoryRef.current.push({
        id: cmd.id,
        expiresAt: cmd.ttlMs > 0 ? Date.now() + cmd.ttlMs : null,
        cmd,
      });
      // Nova anotação invalida o que estava na pilha de refazer.
      annotationRedoRef.current = [];
      setAnnotationRedoCount(0);
      syncAnnotationHistory();
    }
  }, [syncAnnotationHistory]);

  const handleUndoAnnotation = useCallback(() => {
    syncAnnotationHistory();
    const last = annotationHistoryRef.current.pop();
    syncAnnotationHistory();
    setAnnotationResetToken((t) => t + 1);
    if (last) {
      // Guarda o comando original para poder refazer (re-add com o mesmo id).
      annotationRedoRef.current.push(last.cmd);
      setAnnotationRedoCount(annotationRedoRef.current.length);
    }
    sendAnnotationRef.current(buildUndoAnnotationCommand(last?.id));
  }, [syncAnnotationHistory]);

  const handleRedoAnnotation = useCallback(() => {
    const cmd = annotationRedoRef.current.pop();
    if (!cmd) return;
    if (!sendAnnotationRef.current(cmd)) {
      annotationRedoRef.current.push(cmd);
      toast.error('Sessão de tela não está conectada — não foi possível refazer.');
      return;
    }
    annotationHistoryRef.current.push({
      id: cmd.id,
      expiresAt: cmd.ttlMs > 0 ? Date.now() + cmd.ttlMs : null,
      cmd,
    });
    setAnnotationRedoCount(annotationRedoRef.current.length);
    setAnnotationResetToken((t) => t + 1);
    syncAnnotationHistory();
  }, [syncAnnotationHistory]);

  const handleClearAnnotations = useCallback(() => {
    annotationHistoryRef.current = [];
    annotationRedoRef.current = [];
    setAnnotationRedoCount(0);
    syncAnnotationHistory();
    setAnnotationResetToken((t) => t + 1);
    setAnnotationClearToken((t) => t + 1);
    sendAnnotationRef.current(buildClearAnnotationsCommand());
  }, [syncAnnotationHistory]);

  // Borracha: clique na forma → remove do histórico local e manda undo por id
  // (o agente apaga exatamente aquela forma). Nova ação zera a pilha de refazer.
  const handleEraseAnnotation = useCallback((id: string) => {
    const before = annotationHistoryRef.current.length;
    annotationHistoryRef.current = annotationHistoryRef.current.filter((entry) => entry.id !== id);
    if (annotationHistoryRef.current.length === before) return;
    annotationRedoRef.current = [];
    setAnnotationRedoCount(0);
    syncAnnotationHistory();
    setAnnotationResetToken((t) => t + 1);
    sendAnnotationRef.current(buildUndoAnnotationCommand(id));
  }, [syncAnnotationHistory]);

  // Salva a captura atual (suporta exibição direta de <video> RTP ou <canvas>).
  const handleSaveScreenshot = useCallback(() => {
    let sourceCanvas = canvasRef.current;
    const videoEl = videoRef.current;
    if (directVideoActiveRef.current && videoEl && videoEl.videoWidth > 0 && videoEl.videoHeight > 0) {
      const offscreen = document.createElement('canvas');
      offscreen.width = videoEl.videoWidth;
      offscreen.height = videoEl.videoHeight;
      offscreen.getContext('2d')?.drawImage(videoEl, 0, 0, offscreen.width, offscreen.height);
      sourceCanvas = offscreen;
    }
    if (!sourceCanvas || typeof sourceCanvas.toBlob !== 'function') return;
    try {
      sourceCanvas.toBlob((blob) => {
        if (!blob) return;
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        const stamp = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);
        a.href = url;
        a.download = `tela-remota-${stamp}.png`;
        document.body.appendChild(a);
        a.click();
        a.remove();
        window.setTimeout(() => URL.revokeObjectURL(url), 1000);
      }, 'image/png');
    } catch {
      toast.error('Não foi possível salvar a captura.');
    }
  }, []);

  /**
   * Reaplica o clamp com o tamanho ATUAL da barra e o container de agora.
   * Devolve a posição recebida sem alteração quando não dá para medir com
   * segurança (jsdom, container desmontado/oculto, barra ainda não renderizada):
   * sem medição não há como saber onde é "dentro", e NÃO se pode assumir
   * toolbarWidth/Height = 0 — com zeros o limite vira a borda do container e a
   * barra "pularia" para o canto.
   */
  const clampToolbarPositionToCurrentView = useCallback(
    (pos: ToolbarPosition): ToolbarPosition => {
      const container = containerRef.current;
      const containerRect = container?.getBoundingClientRect() ?? null;
      if (!container || !containerRect || containerRect.width <= 0 || containerRect.height <= 0) {
        return pos;
      }

      // A barra é o único [role="toolbar"] do viewer (alça, ferramentas, ações).
      const toolbar = container.querySelector<HTMLElement>('[role="toolbar"]');
      const toolbarRect = toolbar?.getBoundingClientRect() ?? null;
      if (!toolbarRect || !Number.isFinite(toolbarRect.width) || !Number.isFinite(toolbarRect.height)) {
        return pos;
      }

      return clampToolbarPosition(pos, {
        width: containerRect.width,
        height: containerRect.height,
        toolbarWidth: toolbarRect.width,
        toolbarHeight: toolbarRect.height,
      });
    },
    [],
  );

  /**
   * Reposicionamento da barra de anotação (alça de arraste): reclampa com o
   * tamanho atual da barra + o container de agora e grava a preferência.
   * null = voltar ao layout padrão (duplo clique na alça / tecla Home), que
   * também limpa a preferência salva.
   */
  const handleAnnotationToolbarPositionChange = useCallback(
    (pos: ToolbarPosition | null) => {
      // Efeito colateral FORA do updater do useState: o React pode invocar o
      // updater mais de uma vez (StrictMode / render duplo), o que escreveria no
      // localStorage repetidas vezes — e updater deve ser função pura.
      if (!pos) {
        // Preferência é opcional: se o storage falhar, o reset continua valendo
        // apenas na sessão atual.
        clearStoredToolbarPosition();
        annotationToolbarDesiredRef.current = null;
        setAnnotationToolbarPosition(null);
        return;
      }

      // Guarda a posição DESEJADA (sem clamp) antes de clampar: é ela que
      // preserva a intenção do operador quando a janela encolhe.
      annotationToolbarDesiredRef.current = pos;

      const clamped = clampToolbarPositionToCurrentView(pos);
      storeToolbarPosition(clamped);
      setAnnotationToolbarPosition(clamped);
    },
    [clampToolbarPositionToCurrentView],
  );

  /**
   * Reclampa a posição sempre que o container muda de tamanho (montagem, resize
   * da janela, fullscreen, troca de escala).
   *
   * PORQUÊ: a posição salva vale para o container em que foi escolhida. Numa
   * janela/resolução menor o canto salvo pode cair FORA da área visível — a
   * barra ficaria inacessível e o operador não conseguiria nem pegar a alça para
   * trazê-la de volta.
   *
   * O clamp é NÃO-DESTRUTIVO: partimos da posição DESEJADA (não da já clampada),
   * então encolher a janela e voltar a aumentar devolve a barra ao lugar
   * original em vez de perdê-lo para sempre no canto. Isso também cobra o
   * "des-clamp" no crescimento — o clamp roda nos dois sentidos.
   */
  useEffect(() => {
    const container = containerRef.current;
    if (!container || typeof ResizeObserver === 'undefined') return;

    const reclamp = () => {
      const desired =
        annotationToolbarDesiredRef.current ?? annotationToolbarPositionRef.current;
      if (!desired) return;

      const clamped = clampToolbarPositionToCurrentView(desired);
      setAnnotationToolbarPosition((current) =>
        current && current.x === clamped.x && current.y === clamped.y ? current : clamped,
      );
    };

    // A barra só é medida depois de renderizada (modo anotação): o observer
    // cobre justamente a entrada no modo, quando o container ganha o toolbar.
    //
    // Observamos TAMBÉM a própria barra: ela MUDA DE TAMANHO conforme a
    // ferramenta (o modo lupa acrescenta zoom/tamanho e a barra fica bem mais
    // larga). Sem observar a barra, escolher a lupa num container estreito
    // deixava a barra transbordar sem nenhum evento de resize para corrigir.
    const observer = new ResizeObserver(reclamp);
    observer.observe(container);

    // A barra pode ainda não existir neste instante (mount antes de entrar no
    // modo anotação); nesse caso o efeito roda de novo quando o modo entra,
    // porque a variável annotating está nas dependências.
    const toolbar = container.querySelector<HTMLElement>('[role="toolbar"]');
    if (toolbar) observer.observe(toolbar);

    reclamp();
    return () => observer.disconnect();
  }, [annotating, clampToolbarPositionToCurrentView]);

  /**
   * Clamp ANTES DO PRIMEIRO PAINT quando o modo anotação entra.
   *
   * O ResizeObserver sozinho não basta: ele é assíncrono e notifica DEPOIS do
   * paint, então uma posição absurda vinda do storage (ex.: gravada numa
   * resolução maior) renderizava a barra FORA DA TELA por pelo menos um frame —
   * e com ela a alça, que é o único jeito de trazê-la de volta.
   * useLayoutEffect roda após o DOM existir e antes do navegador pintar.
   */
  useLayoutEffect(() => {
    if (!annotating) return;
    const desired = annotationToolbarDesiredRef.current;
    if (!desired) return;
    const clamped = clampToolbarPositionToCurrentView(desired);
    setAnnotationToolbarPosition((current) =>
      current && current.x === clamped.x && current.y === clamped.y ? current : clamped,
    );
  }, [annotating, clampToolbarPositionToCurrentView]);

  const handleExitAnnotating = useCallback(() => {
    // Ao sair do modo anotação a imagem volta ao vivo.
    setPresentationMode(false);
    onAnnotatingChange?.(false);
    canvasRef.current?.focus();
  }, [onAnnotatingChange]);

  const handleTogglePresentation = useCallback(() => {
    setPresentationMode((v) => !v);
  }, []);


  // Keyboard shortcuts
  useEffect(() => {
    const isEditable = (el: EventTarget | null) =>
      el instanceof HTMLElement &&
      (el.tagName === 'INPUT' ||
        el.tagName === 'TEXTAREA' ||
        el.tagName === 'SELECT' ||
        el.isContentEditable);
    const handler = (e: KeyboardEvent) => {
      if (!activeRef.current || e.defaultPrevented) return;
      if (isEditable(e.target) || isEditable(document.activeElement)) return;
      if (e.ctrlKey && e.key.toLowerCase() === 'f') {
        e.preventDefault();
        toggleFullscreen();
      }
    };
    window.addEventListener('keydown', handler);
    return () => window.removeEventListener('keydown', handler);
  }, [toggleFullscreen]);

  // Estado RTP relatado pelo agente (campos novos, opcionais).
  const agentRtpTitle = agentMetrics ? buildAgentRtpTitle(agentMetrics) : null;
  const agentVideoQualityActive = agentMetrics ? hasActiveAgentVideoQuality(agentMetrics) : false;
  // Rótulo do pipeline (codec/HW/captura) — o que o operador está vendo.
  const pipelineLabel = agentMetrics ? buildPipelineLabel(agentMetrics) : null;
  const pipelineTitle = agentMetrics ? buildPipelineTitle(agentMetrics) : null;

  return (
    <div
      ref={containerRef}
      className={`relative flex bg-slate-950 rounded-lg h-full min-h-0 ${
        scale === 'fit'
          ? 'items-center justify-center overflow-hidden'
          : 'items-center justify-center overflow-auto'
      }`}
    >
      <div className={`relative inline-flex ${scale === 'fit' ? 'shrink-0' : 'm-auto'}`}>
        {/* Modo 100% Canvas: camada única sem sobreposição de <video>. */}
        <video ref={videoRef} className="hidden" muted playsInline aria-hidden="true" tabIndex={-1} />
        <canvas
          ref={canvasRef}
          className={`block ${cursorMode === 'remote' ? 'cursor-none' : 'cursor-default'} ${scale === 'fit' ? 'max-w-full max-h-full' : 'object-contain'}`}
          tabIndex={0}
        />
        <AnnotationCanvas
          active={annotating}
          settings={annotationSettings}
          onCommit={handleCommitAnnotation}
          nextNumber={nextLabelNumber}
          shapes={annotationShapes}
          onErase={handleEraseAnnotation}
          presentation={presentationMode}
          onUndo={handleUndoAnnotation}
          onRedo={handleRedoAnnotation}
          onExit={handleExitAnnotating}
          sourceCanvasRef={canvasRef}
          onChangeSettings={updateAnnotationSettings}
          resetToken={annotationResetToken}
          clearToken={annotationClearToken}
        />
      </div>

      {annotating && !sessionEnded && (
        <AnnotationToolbar
          settings={annotationSettings}
          onChange={updateAnnotationSettings}
          onUndo={handleUndoAnnotation}
          onRedo={handleRedoAnnotation}
          onClear={handleClearAnnotations}
          onExit={handleExitAnnotating}
          onSaveScreenshot={handleSaveScreenshot}
          presentation={presentationMode}
          onTogglePresentation={handleTogglePresentation}
          canUndo={activeAnnotationCount > 0}
          canRedo={annotationRedoCount > 0}
          activeCount={activeAnnotationCount}
          position={annotationToolbarPosition}
          onPositionChange={handleAnnotationToolbarPositionChange}
          boundsRef={containerRef}
        />
      )}

      {/* Info overlay — telemetria compacta em 1 linha.
           pointer-events-none na barra inteira; somente o botão (i) e seu
           popover diagnóstico têm pointer-events-auto para inspeção sob demanda. */}
      <div
        ref={infoOverlayRef}
        className={`absolute top-2 right-2 flex flex-col items-end gap-1 text-xs bg-surface/75 rounded px-2 py-1.5 backdrop-blur-sm pointer-events-none transition-all duration-300 ${infoHovered && !diagnosticsOpen ? '!opacity-[0.12] !bg-transparent !backdrop-blur-none' : ''}`}
      >
        <div className="flex max-w-[460px] flex-wrap items-center gap-x-3 gap-y-0.5">
          {fpsIdle ? (
            <span className="text-muted-foreground font-medium" title="Tela remota estática (sem alterações)">
              Idle
            </span>
          ) : (
            <span
              className={`font-medium ${
                fps >= 15
                  ? 'text-success'
                  : fps >= 5
                    ? 'text-warning'
                    : fps > 0
                      ? 'text-danger'
                      : 'text-muted-foreground'
              }`}
            >
              {fps} FPS
            </span>
          )}
          {pipelineLabel && (
            <span className="text-muted-foreground" title={pipelineTitle ?? undefined}>
              {pipelineLabel}
            </span>
          )}
          <span className="text-muted-foreground" title={hasMeasuredRtt ? 'Latência RTT medida' : 'Aguardando medição de RTT'}>
            {hasMeasuredRtt ? `${rtt}ms` : '—'}
          </span>
          {connectionState === 'connecting' && <span className="text-warning animate-pulse">conectando…</span>}
          {connectionState === 'error' && <span className="text-danger">desconectado</span>}
          {isPaused && <span className="text-warning">⏸</span>}
          {videoPath === 'suspended' && (
            <span
              className="text-warning"
              title="O vídeo WebRTC parou de entregar quadros decodificados; o canvas (frames do agent) está ativo"
            >
              vídeo suspenso
            </span>
          )}
          {agentMetrics && (
            <>
              <span
                title={buildAgentFpsTitle(agentMetrics)}
                className="text-muted-foreground"
              >
                Res. {agentMetrics.resolution}
              </span>
              <span className="font-medium text-foreground" data-testid="metrics-quality-badge">
                {buildAgentQualityBadge(agentMetrics)}
              </span>
              <div ref={diagnosticsRef} className="relative pointer-events-auto">
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    setDiagnosticsOpen((open) => !open);
                  }}
                  onMouseDown={(e) => e.stopPropagation()}
                  aria-label="Detalhes técnicos da transmissão"
                  aria-expanded={diagnosticsOpen}
                  aria-haspopup="dialog"
                  title="Detalhes técnicos (bitrate, limitador, encode, RTP)"
                  className="inline-flex h-4 w-4 items-center justify-center rounded-full border border-border/80 bg-surface/80 text-[10px] font-semibold text-muted-foreground hover:border-border-strong hover:text-foreground"
                >
                  i
                </button>
                {diagnosticsOpen && (
                  <div
                    role="dialog"
                    aria-label="Diagnóstico técnico da transmissão"
                    onMouseDown={(e) => e.stopPropagation()}
                    className="pointer-events-auto absolute right-0 top-full z-30 mt-1.5 w-72 space-y-1.5 rounded-lg border border-border bg-surface p-2.5 text-[11px] text-foreground shadow-xl"
                  >
                    <div className="flex items-center justify-between border-b border-border/60 pb-1">
                      <span className="font-semibold">Diagnóstico da transmissão</span>
                      <button
                        type="button"
                        onClick={() => setDiagnosticsOpen(false)}
                        aria-label="Fechar diagnóstico"
                        className="text-muted-foreground hover:text-foreground"
                      >
                        ✕
                      </button>
                    </div>
                    {pipelineTitle && (
                      <div className="text-muted-foreground break-words">{pipelineTitle}</div>
                    )}
                    <div className="grid grid-cols-2 gap-x-2 gap-y-1">
                      <span className="text-muted-foreground">Qualidade atual</span>
                      <span className="text-right font-medium">{buildAgentQualityBadge(agentMetrics)}</span>
                      {agentVideoQualityActive && (
                        <>
                          <span className="text-muted-foreground">Bitrate alvo</span>
                          <span className="text-right font-mono">{agentMetrics.videoBitrateTargetKbps ?? '—'} kbps</span>
                          <span className="text-muted-foreground">Bitrate aplicado</span>
                          <span className="text-right font-mono">{agentMetrics.videoBitrateAppliedKbps ?? 0} kbps</span>
                          <span className="text-muted-foreground">Limitador</span>
                          <span className="text-right">{agentMetrics.videoRateLimiter ?? '—'}</span>
                        </>
                      )}
                      {!agentVideoQualityActive && (
                        <>
                          <span className="text-muted-foreground">Compressão</span>
                          <span className="text-right font-mono">{agentMetrics.compressionRatio?.toFixed(1) ?? '—'}:1</span>
                        </>
                      )}
                      <span className="text-muted-foreground">Encode médio</span>
                      <span className="text-right font-mono">{agentMetrics.avgEncodeMs?.toFixed(1) ?? '—'} ms</span>
                      <span className="text-muted-foreground">Frames (5s)</span>
                      <span className="text-right font-mono">
                        {agentMetrics.framesSent5s} env / {agentMetrics.framesSkipped5s} pul
                      </span>
                      {typeof agentMetrics.videoSkips === 'number' && (
                        <>
                          <span className="text-muted-foreground">Video skips</span>
                          <span className="text-right font-mono">{agentMetrics.videoSkips}</span>
                        </>
                      )}
                      {typeof agentMetrics.videoIdr === 'number' && (
                        <>
                          <span className="text-muted-foreground">Keyframes IDR</span>
                          <span className="text-right font-mono">{agentMetrics.videoIdr}</span>
                        </>
                      )}
                    </div>
                    <div className="border-t border-border/60 pt-1 text-[10px] text-muted-foreground break-words">
                      {buildAgentFpsTitle(agentMetrics)}
                      {agentRtpTitle ? ` · ${agentRtpTitle}` : ''}
                      {agentMetrics.videoRateError ? ` · erro: ${agentMetrics.videoRateError}` : ''}
                    </div>
                  </div>
                )}
              </div>
            </>
          )}
        </div>
      </div>

      {/* Overlay de sessão encerrada (evita tela congelada sem explicação) */}
      {sessionEnded && (
        <div className="absolute inset-0 flex flex-col items-center justify-center gap-3 bg-slate-950/80 backdrop-blur-sm z-10">
          <div className="flex h-14 w-14 items-center justify-center rounded-2xl bg-white/10 ring-1 ring-white/15">
            <Icon name="power_settings_new" className="h-7 w-7 text-slate-300" aria-hidden />
          </div>
          <div className="text-slate-200 font-medium">Sessão encerrada</div>
          <div className="text-xs text-slate-400 max-w-xs text-center break-words px-4">{sessionEnded}</div>
          <button
            className="mt-1 inline-flex items-center gap-1 bg-slate-700 hover:bg-slate-600 text-white rounded px-3 py-1.5 text-xs font-medium"
            onClick={() => {
              setSessionEnded(null);
              if (onReconnectRef.current) {
                onReconnectRef.current();
              } else {
                handleReconnect();
              }
            }}
            title="Iniciar uma nova sessão remota"
          >
            <Icon name="refresh" className="h-3.5 w-3.5" aria-hidden />
            Reconectar
          </button>
        </div>
      )}

      {/* Controls — apenas reconexão em caso de erro (Fit/1:1 e Full ficam na barra do pai) */}
      <div className="absolute bottom-2 right-2 flex gap-1">
        {videoPath === 'suspended' && !sessionEnded && connectionState !== 'error' && (
          <button
            className="inline-flex items-center gap-1 bg-warning/90 hover:bg-warning text-slate-900 rounded px-2 py-1 text-xs backdrop-blur-sm font-medium"
            onClick={handleResumeVideo}
            title="Reintroduzir o vídeo WebRTC (o caminho foi suspenso por falta de quadros decodificados)"
          >
            <Icon name="videocam" className="h-3.5 w-3.5" aria-hidden />
            Retomar vídeo
          </button>
        )}
        {connectionState === 'error' && !sessionEnded && (
          <button
            className="inline-flex items-center gap-1 bg-danger/90 hover:bg-danger text-white rounded px-2 py-1 text-xs backdrop-blur-sm font-medium"
            onClick={handleReconnect}
            title="Reconectar ao servidor NATS"
          >
            <Icon name="refresh" className="h-3.5 w-3.5" aria-hidden />
            Reconectar
          </button>
        )}
      </div>
    </div>
  );
}
