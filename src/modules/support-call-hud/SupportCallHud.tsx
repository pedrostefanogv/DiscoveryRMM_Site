import {
  useCallback,
  useEffect,
  useId,
  useRef,
  useState,
  type KeyboardEvent as ReactKeyboardEvent,
  type PointerEvent as ReactPointerEvent,
} from 'react';
import {
  clearStoredHudPosition,
  clampHudPosition,
  defaultHudPosition,
  readStoredHudPosition,
  storeHudPosition,
  type HudPosition,
} from './hudPosition';
import type { SupportCallHudFeed, SupportCallHudProps, SupportCallHudStatus } from './types';

// ─────────────────────────────────────────────────────────────────────────────
// HUD DA CHAMADA DE SUPORTE — card flutuante, MUDO, para ficar DENTRO da raiz
// da sessão remota (o elemento que entra em fullscreen). Não usa portal: um
// portal para body desapareceria quando a tela remota entrasse em fullscreen.
//
// O HUD é só apresentação e posição. Quem decide se há câmera ligada, quem é a
// pessoa dona da mídia e onde toca o áudio é o consumidor. O áudio NÃO mora
// aqui: todas as cópias visuais são mudas por padrão, para HUD + mini-grade +
// painel não tocarem a mesma voz três vezes.
//
// Posição/preferência: canto superior direito por padrão; depois de um arraste
// ou de uma seta, a posição fica em localStorage e é sempre limitada ao
// contêiner atual. O valor DESEJADO é preservado: um resize não o reescreve.
// ─────────────────────────────────────────────────────────────────────────────

const KEYBOARD_STEP_PX = 8;
const KEYBOARD_STEP_FAST_PX = 32;
const MOVE_EPSILON_PX = 0.5;

const STATUS_LABELS: Record<SupportCallHudStatus, string> = {
  connected: 'Conectado',
  connecting: 'Conectando…',
  reconnecting: 'Reconectando…',
};

type HudPlacement =
  | { kind: 'default' }
  | { kind: 'custom'; position: HudPosition };

function initialPlacement(): HudPlacement {
  const stored = readStoredHudPosition();
  return stored ? { kind: 'custom', position: stored } : { kind: 'default' };
}

function samePosition(a: HudPosition | null, b: HudPosition | null): boolean {
  if (a === b) return true;
  return a !== null && b !== null && a.x === b.x && a.y === b.y;
}

/** Mede o HUD e o contêiner agora. null = ainda não há layout confiável. */
function measurePlacement(
  root: HTMLElement | null,
  bounds: HTMLElement | null,
  placement: HudPlacement,
): HudPosition | null {
  if (!root || !bounds) return null;
  const rootRect = root.getBoundingClientRect();
  const boundsRect = bounds.getBoundingClientRect();
  const measures = [rootRect.width, rootRect.height, boundsRect.width, boundsRect.height];
  if (!measures.every(Number.isFinite)) return null;
  if (rootRect.width <= 0 || rootRect.height <= 0) return null;
  if (boundsRect.width <= 0 || boundsRect.height <= 0) return null;

  const size = {
    width: boundsRect.width,
    height: boundsRect.height,
    hudWidth: rootRect.width,
    hudHeight: rootRect.height,
  };
  return placement.kind === 'custom'
    ? clampHudPosition(placement.position, size)
    : defaultHudPosition(size);
}

/** jsdom não implementa captura; um TypeError aqui derrubaria o arraste inteiro. */
function capturePointer(el: HTMLButtonElement, pointerId: number): void {
  if (typeof el.setPointerCapture !== 'function') return;
  try {
    el.setPointerCapture(pointerId);
  } catch {
    /* ponteiro já liberado pelo navegador — o gesto segue sem captura */
  }
}

function releasePointer(el: HTMLButtonElement, pointerId: number): void {
  if (typeof el.releasePointerCapture !== 'function') return;
  try {
    if (typeof el.hasPointerCapture === 'function' && !el.hasPointerCapture(pointerId)) return;
    el.releasePointerCapture(pointerId);
  } catch {
    /* idem: liberar um ponteiro já liberado não é erro de app */
  }
}

function HudVideo({
  feed,
  muted,
  className,
}: {
  feed: SupportCallHudFeed;
  muted: boolean;
  className: string;
}) {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const mutedRef = useRef(muted);
  mutedRef.current = muted;

  // srcObject é propriedade, não atributo: precisa ser ligada depois do render.
  // muted é aplicado ANTES de srcObject para respeitar políticas de autoplay.
  useEffect(() => {
    const el = videoRef.current;
    if (!el) return;
    el.muted = mutedRef.current;
    el.srcObject = feed.stream;
    try {
      const attempt = el.play();
      if (attempt && typeof attempt.then === 'function') {
        void attempt.catch(() => {});
      }
    } catch {
      // jsdom/autoplay sem suporte a play
    }
    return () => {
      try {
        el.pause();
      } catch {
        // jsdom/browser sem implementação de pause
      }
      el.srcObject = null;
    };
  }, [feed.stream]);

  // muted também é propriedade. O valor padrão do HUD continua sendo mudo, mas
  // refletimos explicitamente para o browser não ignorar o atributo em rerender.
  useEffect(() => {
    if (videoRef.current) videoRef.current.muted = muted;
  }, [muted]);

  return (
    <video
      ref={videoRef}
      className={className}
      autoPlay
      playsInline
      muted={muted}
      draggable={false}
      aria-label={`Vídeo de ${feed.label}`}
      title={feed.label}
    />
  );
}

export default function SupportCallHud({
  boundsRef,
  primaryVideo,
  guestVideos = [],
  controls,
  status = 'connected',
  muted = true,
  className = '',
}: SupportCallHudProps) {
  const rootRef = useRef<HTMLElement | null>(null);
  const [placement, setPlacement] = useState<HudPlacement>(initialPlacement);
  const [position, setPosition] = useState<HudPosition | null>(null);
  const positionRef = useRef<HudPosition | null>(null);
  const [dragging, setDragging] = useState(false);
  const [showGuests, setShowGuests] = useState(false);

  const dragBaseRef = useRef<HudPosition | null>(null);
  const dragOriginRef = useRef<HudPosition | null>(null);
  const dragStartRef = useRef<HudPosition | null>(null);
  const latestDragRef = useRef<HudPosition | null>(null);
  const dragMovedRef = useRef(false);
  const activePointerRef = useRef<number | null>(null);

  const pendingPositionRef = useRef<HudPosition | null>(null);
  const frameRef = useRef<number | null>(null);

  const instructionsId = useId();
  const guestGridId = useId();

  const updatePosition = useCallback((next: HudPosition | null) => {
    if (samePosition(positionRef.current, next)) return;
    positionRef.current = next;
    setPosition(next);
  }, []);

  const cancelPendingFrame = useCallback(() => {
    if (frameRef.current !== null) {
      if (typeof cancelAnimationFrame === 'function') cancelAnimationFrame(frameRef.current);
      frameRef.current = null;
    }
  }, []);

  const flushPending = useCallback(() => {
    frameRef.current = null;
    const next = pendingPositionRef.current;
    pendingPositionRef.current = null;
    if (next) updatePosition(next);
  }, [updatePosition]);

  const schedulePosition = useCallback(
    (next: HudPosition) => {
      pendingPositionRef.current = next;
      if (typeof requestAnimationFrame !== 'function') {
        flushPending();
        return;
      }
      if (frameRef.current !== null) return;
      frameRef.current = requestAnimationFrame(flushPending);
    },
    [flushPending],
  );

  const commitCustomPosition = useCallback(
    (next: HudPosition) => {
      setPlacement({ kind: 'custom', position: next });
      updatePosition(next);
      storeHudPosition(next);
    },
    [updatePosition],
  );

  // Layout: recalcula SEMPRE a partir da preferência desejada (não da posição
  // já clampada). Assim encolher e voltar a aumentar a janela não prende o HUD
  // no canto da janela pequena. ResizeObserver cobre também o HUD crescendo
  // quando a mini-grade de convidados é aberta.
  useEffect(() => {
    const root = rootRef.current;
    const bounds = boundsRef.current;
    if (!root || !bounds) return;

    const sync = () => {
      updatePosition(measurePlacement(rootRef.current, boundsRef.current, placement));
    };
    sync();

    let observer: ResizeObserver | null = null;
    if (typeof ResizeObserver === 'function') {
      observer = new ResizeObserver(sync);
      observer.observe(root);
      observer.observe(bounds);
    }
    window.addEventListener('resize', sync);
    const viewport = window.visualViewport;
    viewport?.addEventListener('resize', sync);
    return () => {
      observer?.disconnect();
      window.removeEventListener('resize', sync);
      viewport?.removeEventListener('resize', sync);
    };
  }, [boundsRef, placement, updatePosition]);

  useEffect(() => cancelPendingFrame, [cancelPendingFrame]);

  const stopDragging = useCallback(
    (commit = true) => {
      const origin = dragOriginRef.current;
      const latest = latestDragRef.current;
      const moved = dragMovedRef.current;
      dragBaseRef.current = null;
      dragOriginRef.current = null;
      dragStartRef.current = null;
      latestDragRef.current = null;
      dragMovedRef.current = false;
      activePointerRef.current = null;
      setDragging(false);
      cancelPendingFrame();
      pendingPositionRef.current = null;

      if (!commit) {
        // pointercancel/lost capture: gesto abortado não é escolha do operador.
        if (origin) updatePosition(origin);
        return;
      }
      if (!moved || !latest) return;
      // Persistência só no FIM do gesto: não gravar dezenas de vezes por segundo.
      commitCustomPosition(latest);
    },
    [cancelPendingFrame, commitCustomPosition, updatePosition],
  );

  // Rede de segurança para pointerup que não chega à alça (captura indisponível,
  // alt-tab, gesto do SO). Sem ela o HUD ficaria 'grudado' no cursor.
  useEffect(() => {
    if (!dragging) return;
    const onWindowUp = (event: PointerEvent) => {
      if (activePointerRef.current !== null && event.pointerId !== activePointerRef.current) return;
      stopDragging(true);
    };
    const onWindowCancel = (event: PointerEvent) => {
      if (activePointerRef.current !== null && event.pointerId !== activePointerRef.current) return;
      stopDragging(false);
    };
    const onWindowBlur = () => stopDragging(false);
    window.addEventListener('pointerup', onWindowUp);
    window.addEventListener('pointercancel', onWindowCancel);
    window.addEventListener('blur', onWindowBlur);
    return () => {
      window.removeEventListener('pointerup', onWindowUp);
      window.removeEventListener('pointercancel', onWindowCancel);
      window.removeEventListener('blur', onWindowBlur);
    };
  }, [dragging, stopDragging]);

  const handleDragPointerDown = (e: ReactPointerEvent<HTMLButtonElement>) => {
    if (e.button !== 0 || activePointerRef.current !== null) return;
    e.preventDefault();
    e.stopPropagation();
    const base = positionRef.current;
    if (!base) return;
    dragBaseRef.current = base;
    dragOriginRef.current = base;
    dragStartRef.current = { x: e.clientX, y: e.clientY };
    latestDragRef.current = null;
    dragMovedRef.current = false;
    activePointerRef.current = e.pointerId;
    setDragging(true);
    capturePointer(e.currentTarget, e.pointerId);
  };

  const handleDragPointerMove = (e: ReactPointerEvent<HTMLButtonElement>) => {
    if (activePointerRef.current !== e.pointerId) return;
    const base = dragBaseRef.current;
    const start = dragStartRef.current;
    if (!base || !start) return;
    e.stopPropagation();
    e.preventDefault();

    const candidate = {
      x: base.x + (e.clientX - start.x),
      y: base.y + (e.clientY - start.y),
    };
    const clamped = measurePlacement(rootRef.current, boundsRef.current, {
      kind: 'custom',
      position: candidate,
    });
    if (!clamped) return;

    const movedEnough = Math.hypot(clamped.x - base.x, clamped.y - base.y) >= MOVE_EPSILON_PX;
    if (!movedEnough && !dragMovedRef.current) return;

    // REBASE a cada movimento: evita histerese de clamp (empurrar muito além do
    // limite e voltar não pode exigir percorrer o excedente descartado).
    dragBaseRef.current = clamped;
    dragStartRef.current = { x: e.clientX, y: e.clientY };
    dragMovedRef.current = true;
    latestDragRef.current = clamped;
    schedulePosition(clamped);
  };

  const handleDragPointerUp = (e: ReactPointerEvent<HTMLButtonElement>) => {
    if (activePointerRef.current !== e.pointerId) return;
    e.stopPropagation();
    stopDragging(true);
    releasePointer(e.currentTarget, e.pointerId);
  };

  const handleDragPointerCancel = (e: ReactPointerEvent<HTMLButtonElement>) => {
    if (activePointerRef.current !== e.pointerId) return;
    e.stopPropagation();
    stopDragging(false);
    releasePointer(e.currentTarget, e.pointerId);
  };

  const handleLostPointerCapture = () => {
    if (activePointerRef.current === null) return;
    stopDragging(false);
  };

  const resetToDefaultLayout = useCallback(() => {
    cancelPendingFrame();
    pendingPositionRef.current = null;
    latestDragRef.current = null;
    dragMovedRef.current = false;
    dragBaseRef.current = null;
    dragOriginRef.current = null;
    dragStartRef.current = null;
    activePointerRef.current = null;
    setDragging(false);
    clearStoredHudPosition();
    const next = measurePlacement(rootRef.current, boundsRef.current, { kind: 'default' });
    setPlacement({ kind: 'default' });
    updatePosition(next);
  }, [boundsRef, cancelPendingFrame, updatePosition]);

  const handleHandleDoubleClick = (e: React.MouseEvent<HTMLButtonElement>) => {
    e.preventDefault();
    e.stopPropagation();
    resetToDefaultLayout();
  };

  const handleHandleKeyDown = (e: ReactKeyboardEvent<HTMLButtonElement>) => {
    if (e.key === 'Home') {
      e.preventDefault();
      e.stopPropagation();
      resetToDefaultLayout();
      return;
    }

    const step = e.shiftKey ? KEYBOARD_STEP_FAST_PX : KEYBOARD_STEP_PX;
    let dx = 0;
    let dy = 0;
    if (e.key === 'ArrowLeft') dx = -step;
    else if (e.key === 'ArrowRight') dx = step;
    else if (e.key === 'ArrowUp') dy = -step;
    else if (e.key === 'ArrowDown') dy = step;
    else return;

    e.preventDefault();
    e.stopPropagation();
    const base = positionRef.current;
    if (!base) return;
    const clamped = measurePlacement(rootRef.current, boundsRef.current, {
      kind: 'custom',
      position: { x: base.x + dx, y: base.y + dy },
    });
    if (!clamped) return;
    if (Math.hypot(clamped.x - base.x, clamped.y - base.y) < MOVE_EPSILON_PX) return;
    commitCustomPosition(clamped);
  };

  const connected = status === 'connected';
  const visibleGuests = guestVideos.filter((guest) => guest.stream !== null);
  const statusLabel = STATUS_LABELS[status];
  const placeholderLabel = connected
    ? 'Vídeo indisponível'
    : status === 'reconnecting'
      ? 'Reconectando vídeo…'
      : 'Conectando vídeo…';
  // Pais que escutam teclado/ponteiro em WINDOW com capture=true devem ignorar
  // eventos cujo alvo esteja em [data-support-call-hud]; o stopPropagation abaixo
  // cobre os listeners de document (bubble) usados pelo viewer.
  const rootClass =
    `absolute left-0 top-0 z-30 w-80 max-w-[calc(100%-1.5rem)] overflow-hidden rounded-2xl border border-border bg-surface/95 text-foreground shadow-2xl backdrop-blur-md ${className}`.trim();

  return (
    <aside
      ref={rootRef}
      data-testid="support-call-hud"
      data-support-call-hud=""
      data-dragging={dragging ? 'true' : undefined}
      aria-label="HUD da chamada de suporte"
      className={rootClass}
      style={{
        transform: position ? `translate3d(${position.x}px, ${position.y}px, 0)` : undefined,
        visibility: position ? 'visible' : 'hidden',
      }}
      // A raiz do viewer remoto escuta ponteiro/teclado no document. Parar no
      // HUD impede que arrastar/acionar um controle vire input na máquina.
      onPointerDown={(e) => e.stopPropagation()}
      onPointerMove={(e) => e.stopPropagation()}
      onPointerUp={(e) => e.stopPropagation()}
      onPointerCancel={(e) => e.stopPropagation()}
      onMouseDown={(e) => e.stopPropagation()}
      onMouseMove={(e) => e.stopPropagation()}
      onMouseUp={(e) => e.stopPropagation()}
      onWheel={(e) => e.stopPropagation()}
      onContextMenu={(e) => e.stopPropagation()}
      onDragStart={(e) => e.stopPropagation()}
      onKeyDown={(e) => e.stopPropagation()}
    >
      <header className="flex items-center gap-2 border-b border-border bg-surface px-2 py-1.5">
        <button
          type="button"
          data-testid="support-call-hud-drag-handle"
          aria-label="Arrastar HUD da chamada (setas movem, Shift acelera, Home restaura)"
          aria-describedby={instructionsId}
          title="Arrastar HUD (setas movem, Shift acelera, Home restaura)"
          className={`inline-flex h-11 w-11 shrink-0 cursor-grab touch-none select-none items-center justify-center rounded-lg text-muted transition-colors hover:bg-surface-hover hover:text-foreground active:cursor-grabbing lg:h-9 lg:w-8 ${
            dragging ? 'cursor-grabbing text-foreground' : ''
          }`}
          onPointerDown={handleDragPointerDown}
          onPointerMove={handleDragPointerMove}
          onPointerUp={handleDragPointerUp}
          onPointerCancel={handleDragPointerCancel}
          onLostPointerCapture={handleLostPointerCapture}
          onKeyDown={handleHandleKeyDown}
          onDoubleClick={handleHandleDoubleClick}
        >
          {/* Seis pontos verticais: mesma convenção de alça do produto. */}
          <svg viewBox="0 0 16 16" className="h-4 w-4" fill="currentColor" aria-hidden="true">
            <circle cx="6" cy="3.5" r="1.35" />
            <circle cx="10" cy="3.5" r="1.35" />
            <circle cx="6" cy="8" r="1.35" />
            <circle cx="10" cy="8" r="1.35" />
            <circle cx="6" cy="12.5" r="1.35" />
            <circle cx="10" cy="12.5" r="1.35" />
          </svg>
          <span id={instructionsId} className="sr-only">
            Use as setas para mover. Shift acelera. Home restaura a posição padrão.
          </span>
        </button>

        <div className="min-w-0 flex-1">
          <p className="truncate text-xs font-semibold text-foreground" title={primaryVideo.label}>
            {primaryVideo.label}
          </p>
          <span
            role="status"
            aria-live="polite"
            data-testid="support-call-hud-status"
            className="inline-flex items-center gap-1 text-[11px] text-muted"
          >
            <span
              aria-hidden="true"
              className={`inline-block h-1.5 w-1.5 rounded-full ${connected ? 'bg-success' : 'bg-warning'}`}
            />
            {statusLabel}
          </span>
        </div>

        {connected && visibleGuests.length > 0 && (
          <button
            type="button"
            data-testid="support-call-hud-guests-toggle"
            aria-expanded={showGuests}
            aria-controls={guestGridId}
            onClick={() => setShowGuests((open) => !open)}
            className="min-h-11 shrink-0 rounded-lg border border-border bg-surface-light px-2 py-1 text-[11px] font-medium text-foreground transition-colors hover:bg-surface-hover lg:min-h-8"
          >
            {showGuests ? 'Ocultar convidados' : `Convidados (${visibleGuests.length})`}
          </button>
        )}
      </header>

      <div className="relative aspect-video w-full overflow-hidden bg-black" aria-busy={!connected}>
        {connected && primaryVideo.stream ? (
          <HudVideo
            feed={primaryVideo}
            muted={muted}
            className="h-full w-full object-cover"
          />
        ) : (
          <div className="flex h-full w-full items-center justify-center px-4 text-center text-xs text-white/80">
            {placeholderLabel}
          </div>
        )}
      </div>

      {connected && showGuests && visibleGuests.length > 0 && (
        <div
          id={guestGridId}
          role="group"
          aria-label="Outros participantes com câmera"
          className="grid grid-cols-2 gap-1 border-t border-border bg-black p-1"
        >
          {visibleGuests.map((guest) => (
            <div key={guest.id} className="relative h-24 overflow-hidden rounded-lg bg-black">
              <HudVideo feed={guest} muted={muted} className="h-full w-full object-cover" />
              <span className="pointer-events-none absolute inset-x-1 bottom-1 truncate rounded bg-black/65 px-1.5 py-0.5 text-[10px] text-white">
                {guest.label}
              </span>
            </div>
          ))}
        </div>
      )}

      {controls ? (
        <div
          role="group"
          aria-label="Controles da chamada"
          data-testid="support-call-hud-controls"
          className="flex flex-wrap items-center justify-end gap-1 border-t border-border bg-surface px-2 py-1.5"
        >
          {controls}
        </div>
      ) : null}
    </aside>
  );
}
