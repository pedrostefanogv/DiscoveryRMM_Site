import { useCallback, useEffect, useRef } from 'react';
import {
  ANNOTATION_COLORS,
  ANNOTATION_MAGNIFIER_MAX_ZOOM,
  ANNOTATION_MAGNIFIER_MIN_ZOOM,
  ANNOTATION_WIDTHS,
  buildAddAnnotationCommand,
  buildLaserCommand,
  buildMagnifierCommand,
  constrainShapePoint,
  drawPreviewShape,
  hitTestAnnotation,
  normalizePoint,
  type AnnotationAddCommand,
  type AnnotationCommand,
  type AnnotationLaserCommand,
  type AnnotationMagnifierCommand,
  type AnnotationPoint,
  type AnnotationSettings,
  type AnnotationTool,
  type RemoteAnnotationTool,
} from './types';

interface AnnotationCanvasProps {
  active: boolean;
  settings: AnnotationSettings;
  onCommit: (cmd: AnnotationCommand) => void;
  /** Próximo número da etiqueta numerada (1,2,3…). */
  nextNumber?: number;
  /** Formas ativas (para a borracha por clique). */
  shapes?: AnnotationAddCommand[];
  /** Remover a forma clicada (borracha): o viewer envia undo por id. */
  onErase?: (id: string) => void;
  /** Modo apresentação: imagem congelada; as formas são desenhadas localmente. */
  presentation?: boolean;
  onUndo: () => void;
  /** Refazer a última anotação desfeita (Ctrl+Shift+Z / Ctrl+Y). Opcional. */
  onRedo?: () => void;
  onExit: () => void;
  sourceCanvasRef?: React.RefObject<HTMLCanvasElement | null>;
  onChangeSettings?: (next: AnnotationSettings) => void;
  resetToken?: number;
  clearToken?: number;
}

interface PendingPreview {
  tool: RemoteAnnotationTool;
  color: string;
  width: number;
  points: AnnotationPoint[];
}

const TOOL_SHORTCUTS: Record<string, AnnotationTool> = {
  '1': 'arrow',
  '2': 'ellipse',
  '3': 'rect',
  '4': 'freehand',
  '5': 'laser',
  '6': 'magnifier',
  '7': 'number',
  '8': 'eraser',
};

const OPTIMISTIC_PREVIEW_MS = 220;
const MAGNIFIER_THROTTLE_MS = 33;
const LASER_THROTTLE_MS = 33;

export default function AnnotationCanvas({
  active,
  settings,
  onCommit,
  nextNumber = 1,
  shapes,
  onErase,
  presentation = false,
  onUndo,
  onRedo,
  onExit,
  sourceCanvasRef: _sourceCanvasRef,
  onChangeSettings,
  resetToken = 0,
  clearToken = 0,
}: AnnotationCanvasProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const drawingRef = useRef(false);
  const pointsRef = useRef<AnnotationPoint[]>([]);
  const pendingPreviewRef = useRef<PendingPreview | null>(null);
  const pendingTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const cssSizeRef = useRef<{ w: number; h: number; dpr: number }>({ w: 1, h: 1, dpr: 1 });

  // Estado da lupa remota (coordenadas normalizadas [0..1])
  const lensNormPosRef = useRef<AnnotationPoint | null>(null);
  const lensPinnedRef = useRef(false);
  const remoteMagnifierActiveRef = useRef(false);
  const magThrottleTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const magLastSentAtRef = useRef(0);
  const magPendingCmdRef = useRef<AnnotationMagnifierCommand | null>(null);

  // Estado do apontador laser ao vivo (coordenadas normalizadas [0..1])
  const laserNormPosRef = useRef<AnnotationPoint | null>(null);
  const remoteLaserActiveRef = useRef(false);
  const laserThrottleTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const laserLastSentAtRef = useRef(0);
  const laserPendingCmdRef = useRef<AnnotationLaserCommand | null>(null);

  const settingsRef = useRef(settings);
  settingsRef.current = settings;
  const onChangeSettingsRef = useRef(onChangeSettings);
  onChangeSettingsRef.current = onChangeSettings;
  const onCommitRef = useRef(onCommit);
  onCommitRef.current = onCommit;

  const clearPendingTimer = useCallback(() => {
    if (pendingTimerRef.current) {
      clearTimeout(pendingTimerRef.current);
      pendingTimerRef.current = null;
    }
  }, []);

  const clearMagThrottle = useCallback(() => {
    if (magThrottleTimerRef.current) {
      clearTimeout(magThrottleTimerRef.current);
      magThrottleTimerRef.current = null;
    }
    magPendingCmdRef.current = null;
  }, []);

  const computeNormalizedRadius = useCallback(
    (magnifierSize: number, rectHint?: Pick<DOMRect, 'width' | 'height'>): number => {
      // OTIMIZAÇÃO: os handlers de ponteiro já têm o rect do evento; passar o
      // rect evita um getBoundingClientRect() extra a cada pointermove (o
      // layout-read forçado era o custo dominante da lupa).
      const rect = rectHint ?? canvasRef.current?.getBoundingClientRect();
      if (!rect) return 0.15;
      const minDim = Math.min(rect.width, rect.height);
      if (minDim <= 0) return 0.15;
      return Math.min(0.45, Math.max(0.05, magnifierSize / 2 / minDim));
    },
    [],
  );

  const sendMagnifierNow = useCallback(
    (cmd: AnnotationMagnifierCommand) => {
      clearMagThrottle();
      magLastSentAtRef.current = Date.now();
      remoteMagnifierActiveRef.current = cmd.active;
      onCommitRef.current(cmd);
    },
    [clearMagThrottle],
  );

  const sendMagnifierThrottled = useCallback(
    (cmd: AnnotationMagnifierCommand) => {
      const now = Date.now();
      const elapsed = now - magLastSentAtRef.current;
      if (elapsed >= MAGNIFIER_THROTTLE_MS) {
        sendMagnifierNow(cmd);
        return;
      }
      magPendingCmdRef.current = cmd;
      if (!magThrottleTimerRef.current) {
        magThrottleTimerRef.current = setTimeout(() => {
          magThrottleTimerRef.current = null;
          const pending = magPendingCmdRef.current;
          magPendingCmdRef.current = null;
          if (pending) {
            magLastSentAtRef.current = Date.now();
            remoteMagnifierActiveRef.current = pending.active;
            onCommitRef.current(pending);
          }
        }, MAGNIFIER_THROTTLE_MS - elapsed);
      }
    },
    [sendMagnifierNow],
  );

  const hideRemoteMagnifier = useCallback(() => {
    clearMagThrottle();
    if (remoteMagnifierActiveRef.current) {
      sendMagnifierNow(buildMagnifierCommand(false));
    }
  }, [clearMagThrottle, sendMagnifierNow]);

  const clearLaserThrottle = useCallback(() => {
    if (laserThrottleTimerRef.current) {
      clearTimeout(laserThrottleTimerRef.current);
      laserThrottleTimerRef.current = null;
    }
    laserPendingCmdRef.current = null;
  }, []);

  const sendLaserNow = useCallback(
    (cmd: AnnotationLaserCommand) => {
      clearLaserThrottle();
      laserLastSentAtRef.current = Date.now();
      remoteLaserActiveRef.current = cmd.active;
      onCommitRef.current(cmd);
    },
    [clearLaserThrottle],
  );

  const sendLaserThrottled = useCallback(
    (cmd: AnnotationLaserCommand) => {
      const now = Date.now();
      const elapsed = now - laserLastSentAtRef.current;
      if (elapsed >= LASER_THROTTLE_MS) {
        sendLaserNow(cmd);
        return;
      }
      laserPendingCmdRef.current = cmd;
      if (!laserThrottleTimerRef.current) {
        laserThrottleTimerRef.current = setTimeout(() => {
          laserThrottleTimerRef.current = null;
          const pending = laserPendingCmdRef.current;
          laserPendingCmdRef.current = null;
          if (pending) {
            laserLastSentAtRef.current = Date.now();
            remoteLaserActiveRef.current = pending.active;
            onCommitRef.current(pending);
          }
        }, LASER_THROTTLE_MS - elapsed);
      }
    },
    [sendLaserNow],
  );

  const hideRemoteLaser = useCallback(() => {
    clearLaserThrottle();
    if (remoteLaserActiveRef.current) {
      sendLaserNow(buildLaserCommand(false));
    }
  }, [clearLaserThrottle, sendLaserNow]);

  useEffect(
    () => () => {
      clearPendingTimer();
      hideRemoteMagnifier();
      hideRemoteLaser();
    },
    [clearPendingTimer, hideRemoteMagnifier, hideRemoteLaser],
  );

  const clearPreview = useCallback(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, canvas.width, canvas.height);
  }, []);

  const syncSize = useCallback((rectHint?: Pick<DOMRect, 'width' | 'height'>) => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    // rectHint: o chamador (pointermove) já mediu o rect deste evento — não
    // repetir o layout-read dentro do renderPreview a cada movimento.
    const rect = rectHint ?? canvas.getBoundingClientRect();
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const cssW = Math.max(1, rect.width);
    const cssH = Math.max(1, rect.height);
    cssSizeRef.current = { w: cssW, h: cssH, dpr };
    const w = Math.max(1, Math.round(cssW * dpr));
    const h = Math.max(1, Math.round(cssH * dpr));
    if (canvas.width !== w || canvas.height !== h) {
      canvas.width = w;
      canvas.height = h;
    }
  }, []);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    syncSize();
    if (typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(() => syncSize());
    observer.observe(canvas);
    return () => observer.disconnect();
  }, [syncSize]);

  useEffect(() => {
    pendingPreviewRef.current = null;
    clearPendingTimer();
    clearPreview();
  }, [resetToken, clearPendingTimer, clearPreview]);

  useEffect(() => {
    drawingRef.current = false;
    pointsRef.current = [];
    clearPreview();
  }, [settings.tool, clearPreview]);

  useEffect(() => {
    clearMagThrottle();
    lensNormPosRef.current = null;
    lensPinnedRef.current = false;
    remoteMagnifierActiveRef.current = false;
    clearLaserThrottle();
    laserNormPosRef.current = null;
    remoteLaserActiveRef.current = false;
  }, [clearToken, clearMagThrottle, clearLaserThrottle]);

  useEffect(() => {
    if (!active) {
      drawingRef.current = false;
      pointsRef.current = [];
      pendingPreviewRef.current = null;
      lensNormPosRef.current = null;
      lensPinnedRef.current = false;
      laserNormPosRef.current = null;
      clearPendingTimer();
      clearPreview();
      hideRemoteMagnifier();
      hideRemoteLaser();
      return;
    }

    const onKeyDown = (e: KeyboardEvent) => {
      const currentSettings = settingsRef.current;

      // Este listener está em WINDOW com capture=true, então ele roda ANTES de
      // qualquer handler no elemento focado — o stopPropagation da alça de
      // arraste não tem como impedi-lo. Sem esta guarda, com a ALÇA focada:
      //   · digitar "3" trocava a ferramenta para retângulo (roubo de atalho);
      //   · Escape saía do modo anotação e desmontava a barra no meio do uso;
      //   · as setas chegavam ao viewer remoto antes de moverem a barra.
      // Com a alça focada, os atalhos globais do canvas não devem valer.
      const active = document.activeElement;
      if (active instanceof HTMLElement && active.dataset.testid === 'annotation-toolbar-drag-handle') {
        return;
      }
      const targetEl = e.target instanceof Element ? e.target : null;
      if (
        targetEl?.closest('[data-support-call-hud]') ||
        (active instanceof Element && active.closest('[data-support-call-hud]'))
      ) {
        return;
      }

      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        if (currentSettings.tool === 'magnifier' && lensPinnedRef.current) {
          lensPinnedRef.current = false;
          const pos = lensNormPosRef.current;
          if (pos) {
            sendMagnifierNow(
              buildMagnifierCommand(true, {
                x: pos.x,
                y: pos.y,
                zoom: currentSettings.magnifierZoom,
                radius: computeNormalizedRadius(currentSettings.magnifierSize),
                pinned: false,
              }),
            );
          } else {
            hideRemoteMagnifier();
          }
          return;
        }
        drawingRef.current = false;
        pointsRef.current = [];
        pendingPreviewRef.current = null;
        clearPendingTimer();
        clearPreview();
        hideRemoteMagnifier();
        hideRemoteLaser();
        onExit();
        return;
      }

      // Refazer: Ctrl+Shift+Z ou Ctrl+Y. Vem ANTES do desfazer porque o
      // handler de undo aceitava a combinação com Shift também e desfaria.
      if (
        (e.ctrlKey || e.metaKey) &&
        ((e.shiftKey && e.key.toLowerCase() === 'z') || e.key.toLowerCase() === 'y')
      ) {
        e.preventDefault();
        e.stopPropagation();
        pendingPreviewRef.current = null;
        clearPendingTimer();
        onRedo?.();
        return;
      }

      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z') {
        e.preventDefault();
        e.stopPropagation();
        pendingPreviewRef.current = null;
        clearPendingTimer();
        onUndo();
        return;
      }

      if (e.ctrlKey || e.metaKey || e.altKey) return;
      const activeEl = document.activeElement;
      if (
        activeEl &&
        (activeEl.tagName === 'INPUT' ||
          activeEl.tagName === 'TEXTAREA' ||
          activeEl.tagName === 'SELECT')
      ) {
        return;
      }

      const shortcutTool = TOOL_SHORTCUTS[e.key];
      const changeSettings = onChangeSettingsRef.current;
      if (shortcutTool && changeSettings) {
        e.preventDefault();
        e.stopPropagation();
        if (shortcutTool !== currentSettings.tool) {
          changeSettings({ ...currentSettings, tool: shortcutTool });
        }
        return;
      }

      // Espessura: [ (fina) / ] (grossa). Cor: C cicla as cores.
      if ((e.key === '[' || e.key === ']') && changeSettings) {
        e.preventDefault();
        e.stopPropagation();
        const values: number[] = ANNOTATION_WIDTHS.map((w) => w.value);
        const idx = values.indexOf(currentSettings.width);
        const step = e.key === ']' ? 1 : -1;
        const next = values[Math.min(values.length - 1, Math.max(0, (idx < 0 ? 1 : idx) + step))];
        if (next !== currentSettings.width) {
          changeSettings({ ...currentSettings, width: next });
        }
        return;
      }
      if (e.key.toLowerCase() === 'c' && changeSettings) {
        e.preventDefault();
        e.stopPropagation();
        const idx = ANNOTATION_COLORS.findIndex((c) => c.value === currentSettings.color);
        const next = ANNOTATION_COLORS[(idx + 1) % ANNOTATION_COLORS.length].value;
        changeSettings({ ...currentSettings, color: next });
        return;
      }
    };

    window.addEventListener('keydown', onKeyDown, true);
    return () => {
      window.removeEventListener('keydown', onKeyDown, true);
    };
  }, [
    active,
    clearPendingTimer,
    clearPreview,
    computeNormalizedRadius,
    hideRemoteLaser,
    hideRemoteMagnifier,
    onExit,
    onRedo,
    onUndo,
    sendMagnifierNow,
  ]);

  const renderPreview = useCallback((rectHint?: Pick<DOMRect, 'width' | 'height'>) => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    syncSize(rectHint);
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const { w: cssW, h: cssH, dpr } = cssSizeRef.current;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

    // MODO APRESENTAÇÃO: a imagem está congelada no canvas principal e os
    // frames do agente (que trariam o overlay desenhado lá) não são aplicados.
    // Então as formas ativas são desenhadas AQUI, na camada de anotação.
    if (presentation && shapes) {
      for (const sh of shapes) {
        drawPreviewShape(ctx, cssW, cssH, sh.tool, sh.color, sh.width, sh.points, 1, sh.text);
      }
    }

    const pending = pendingPreviewRef.current;
    if (pending && pending.points.length >= 2) {
      drawPreviewShape(
        ctx,
        cssW,
        cssH,
        pending.tool,
        pending.color,
        pending.width,
        pending.points,
        0.85,
      );
    }

    if (settings.tool !== 'magnifier' && settings.tool !== 'eraser' && pointsRef.current.length >= 2) {
      drawPreviewShape(
        ctx,
        cssW,
        cssH,
        settings.tool,
        settings.color,
        settings.width,
        pointsRef.current,
      );
    }
  }, [settings.color, settings.tool, settings.width, syncSize, presentation, shapes]);

  const renderPreviewRef = useRef(renderPreview);
  renderPreviewRef.current = renderPreview;

  // Redesenha a camada de anotação quando as formas ou o modo apresentação
  // mudam (sem isso, congelar/desfazer não refletiria no que está na tela).
  useEffect(() => {
    renderPreview();
  }, [presentation, shapes, renderPreview]);

  // Sincronização da lupa remota ao trocar ferramenta ou ajustar zoom/tamanho
  useEffect(() => {
    if (!active || settings.tool !== 'magnifier') {
      lensNormPosRef.current = null;
      lensPinnedRef.current = false;
      hideRemoteMagnifier();
      return;
    }

    const pos = lensNormPosRef.current;
    if (pos) {
      sendMagnifierNow(
        buildMagnifierCommand(true, {
          x: pos.x,
          y: pos.y,
          zoom: settings.magnifierZoom,
          radius: computeNormalizedRadius(settings.magnifierSize),
          pinned: lensPinnedRef.current,
        }),
      );
    }
  }, [
    active,
    computeNormalizedRadius,
    hideRemoteMagnifier,
    sendMagnifierNow,
    settings.magnifierSize,
    settings.magnifierZoom,
    settings.tool,
  ]);

  // Sincronização do apontador laser ao vivo
  useEffect(() => {
    if (!active || settings.tool !== 'laser') {
      laserNormPosRef.current = null;
      hideRemoteLaser();
      return;
    }

    const pos = laserNormPosRef.current;
    if (pos) {
      sendLaserNow(
        buildLaserCommand(true, {
          x: pos.x,
          y: pos.y,
          color: settings.color,
          width: settings.width,
        }),
      );
    }
  }, [active, hideRemoteLaser, sendLaserNow, settings.color, settings.tool, settings.width]);

  const handlePointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (!active || e.button !== 0) return;
    e.preventDefault();
    e.stopPropagation();

    const canvas = canvasRef.current;
    if (!canvas) return;
    const rect = canvas.getBoundingClientRect();

    if (settings.tool === 'magnifier') {
      const pt = normalizePoint(e.clientX, e.clientY, rect);
      lensNormPosRef.current = pt;
      lensPinnedRef.current = !lensPinnedRef.current;
      sendMagnifierNow(
        buildMagnifierCommand(true, {
          x: pt.x,
          y: pt.y,
          zoom: settings.magnifierZoom,
          radius: computeNormalizedRadius(settings.magnifierSize, rect),
          pinned: lensPinnedRef.current,
        }),
      );
      return;
    }

    if (settings.tool === 'eraser') {
      // Borracha: clique remove a forma mais acima (hit-test local) → o viewer
      // manda undo com o ID dela. Sem formas ou sem handler, é no-op.
      if (!shapes || shapes.length === 0 || !onErase) return;
      const pt = normalizePoint(e.clientX, e.clientY, rect);
      const aspect = rect.height > 0 ? rect.width / rect.height : 1;
      for (let i = shapes.length - 1; i >= 0; i--) {
        if (hitTestAnnotation(shapes[i], pt, aspect)) {
          onErase(shapes[i].id);
          return;
        }
      }
      return;
    }

    if (settings.tool === 'number') {
      // Etiqueta numerada: um CLIQUE coloca o selo com o próximo número
      // (numeração automática 1,2,3…; o viewer calcula o próximo).
      const pt = normalizePoint(e.clientX, e.clientY, rect);
      onCommit(
        buildAddAnnotationCommand(
          { ...settings, tool: 'number' },
          [pt, pt],
          undefined,
          String(Math.max(1, Math.floor(nextNumber))),
        ),
      );
      return;
    }

    if (settings.tool === 'laser') {
      const pt = normalizePoint(e.clientX, e.clientY, rect);
      laserNormPosRef.current = pt;
      sendLaserNow(
        buildLaserCommand(true, {
          x: pt.x,
          y: pt.y,
          color: settings.color,
          width: settings.width,
        }),
      );
      return;
    }

    try {
      canvas.setPointerCapture(e.pointerId);
    } catch {
      // pointerId pode não ser capturável em eventos sintéticos ou já liberados.
    }
    pendingPreviewRef.current = null;
    clearPendingTimer();

    const pt = normalizePoint(e.clientX, e.clientY, rect);
    drawingRef.current = true;
    pointsRef.current = [pt, pt];
    renderPreview(rect);
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (!active) return;

    const canvas = canvasRef.current;
    if (!canvas) return;
    const rect = canvas.getBoundingClientRect();

    if (settings.tool === 'magnifier') {
      if (!lensPinnedRef.current) {
        const pt = normalizePoint(e.clientX, e.clientY, rect);
        lensNormPosRef.current = pt;
        sendMagnifierThrottled(
          buildMagnifierCommand(true, {
            x: pt.x,
            y: pt.y,
            zoom: settings.magnifierZoom,
            radius: computeNormalizedRadius(settings.magnifierSize, rect),
            pinned: false,
          }),
        );
      }
      return;
    }

    if (settings.tool === 'laser') {
      const pt = normalizePoint(e.clientX, e.clientY, rect);
      laserNormPosRef.current = pt;
      sendLaserThrottled(
        buildLaserCommand(true, {
          x: pt.x,
          y: pt.y,
          color: settings.color,
          width: settings.width,
        }),
      );
      return;
    }

    if (settings.tool === 'eraser') return;
    if (!drawingRef.current) return;
    e.preventDefault();
    e.stopPropagation();
    const rawPt = normalizePoint(e.clientX, e.clientY, rect);
    const aspect = rect.height > 0 ? rect.width / rect.height : 1;
    const pt = constrainShapePoint(settings.tool, pointsRef.current[0], rawPt, aspect, e.shiftKey);

    if (settings.tool === 'freehand') {
      // getCoalescedEvents: em mouse/caneta de alta taxa o browser agrupa vários
      // pontos num único pointermove. Usar só o último deixava o traço com
      // quinas em movimento rápido. Os eventos coalescidos trazem TODOS os
      // pontos desde o último evento — o traço fica fiel ao movimento.
      const native = e.nativeEvent as PointerEvent & { getCoalescedEvents?: () => PointerEvent[] };
      const coalesced = typeof native.getCoalescedEvents === 'function' ? native.getCoalescedEvents() : [];
      if (coalesced.length > 0) {
        for (const ev of coalesced) {
          pointsRef.current.push(normalizePoint(ev.clientX, ev.clientY, rect));
        }
        // A spec diz que o próprio evento costuma ser o ÚLTIMO coalescido, mas
        // nem todo browser garante isso: se o ponto atual não estiver na lista,
        // acrescenta (sem duplicar quando já está).
        const last = pointsRef.current[pointsRef.current.length - 1];
        if (Math.abs(last.x - pt.x) > 1e-6 || Math.abs(last.y - pt.y) > 1e-6) {
          pointsRef.current.push(pt);
        }
      } else {
        pointsRef.current.push(pt);
      }
    } else {
      pointsRef.current = [pointsRef.current[0], pt];
    }
    renderPreview(rect);
  };

  const finishStroke = (e: React.PointerEvent<HTMLCanvasElement>, commit: boolean) => {
    if (
      settings.tool === 'magnifier' ||
      settings.tool === 'laser' ||
      settings.tool === 'eraser' ||
      !drawingRef.current
    )
      return;
    e.preventDefault();
    e.stopPropagation();
    const canvas = canvasRef.current;
    if (canvas?.hasPointerCapture(e.pointerId)) {
      canvas.releasePointerCapture(e.pointerId);
    }

    if (commit && settings.tool !== 'freehand' && canvas) {
      const rect = canvas.getBoundingClientRect();
      const rawPt = normalizePoint(e.clientX, e.clientY, rect);
      const aspect = rect.height > 0 ? rect.width / rect.height : 1;
      const pt = constrainShapePoint(settings.tool, pointsRef.current[0], rawPt, aspect, e.shiftKey);
      pointsRef.current = [pointsRef.current[0], pt];
    }

    const pts = pointsRef.current;
    drawingRef.current = false;
    pointsRef.current = [];

    if (!commit || pts.length < 2) {
      clearPreview();
      return;
    }
    const first = pts[0];
    const last = pts[pts.length - 1];
    const moved = Math.hypot(last.x - first.x, last.y - first.y) > 0.002 || pts.length > 3;
    if (!moved) {
      clearPreview();
      return;
    }

    const cmd = buildAddAnnotationCommand(
      {
        tool: settings.tool,
        color: settings.color,
        width: settings.width,
        ttlMs: settings.ttlMs,
        magnifierZoom: settings.magnifierZoom,
        magnifierSize: settings.magnifierSize,
      },
      pts,
    );

    // Mantém preview otimista breve enquanto o frame do agente chega, evitando flicker
    pendingPreviewRef.current = {
      tool: settings.tool,
      color: settings.color,
      width: settings.width,
      points: cmd.points,
    };
    clearPendingTimer();
    renderPreview();
    pendingTimerRef.current = setTimeout(() => {
      pendingPreviewRef.current = null;
      pendingTimerRef.current = null;
      renderPreviewRef.current();
    }, OPTIMISTIC_PREVIEW_MS);

    onCommit(cmd);
  };

  const handlePointerLeave = () => {
    if (settings.tool === 'magnifier' && !lensPinnedRef.current) {
      lensNormPosRef.current = null;
      hideRemoteMagnifier();
    } else if (settings.tool === 'laser') {
      laserNormPosRef.current = null;
      hideRemoteLaser();
    }
  };

  // Listener wheel nativo com { passive: false } para permitir preventDefault()
  // sem warning/erro no Chrome/React 19 ao ajustar o zoom da lupa.
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas || !active || settings.tool !== 'magnifier') return;

    const onWheel = (e: WheelEvent) => {
      const changeSettings = onChangeSettingsRef.current;
      if (!changeSettings) return;
      e.preventDefault();
      e.stopPropagation();
      const current = settingsRef.current;
      const step = e.deltaY < 0 ? 0.5 : -0.5;
      const nextZoom = Math.max(
        ANNOTATION_MAGNIFIER_MIN_ZOOM,
        Math.min(ANNOTATION_MAGNIFIER_MAX_ZOOM, Math.round((current.magnifierZoom + step) * 2) / 2),
      );
      if (nextZoom !== current.magnifierZoom) {
        changeSettings({ ...current, magnifierZoom: nextZoom });
      }
    };

    canvas.addEventListener('wheel', onWheel, { passive: false });
    return () => canvas.removeEventListener('wheel', onWheel);
  }, [active, settings.tool]);

  const cursorClass =
    settings.tool === 'magnifier'
      ? 'cursor-zoom-in'
      : settings.tool === 'eraser'
        ? 'cursor-pointer'
        : 'cursor-crosshair';

  return (
    <canvas
      ref={canvasRef}
      data-testid="annotation-canvas"
      className={`absolute inset-0 h-full w-full ${
        active
          ? `pointer-events-auto ring-2 ring-inset ring-primary/50 ${cursorClass}`
          : 'pointer-events-none'
      }`}
      onPointerDown={handlePointerDown}
      onPointerMove={handlePointerMove}
      onPointerUp={(e) => finishStroke(e, true)}
      onPointerCancel={(e) => finishStroke(e, false)}
      onPointerLeave={handlePointerLeave}
    />
  );
}
