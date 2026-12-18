import { useCallback, useEffect, useRef, useState, type ReactNode, type RefObject } from 'react';
import { Icon } from '@/components/ui';
import {
  ANNOTATION_COLORS,
  ANNOTATION_MAGNIFIER_SIZES,
  ANNOTATION_MAGNIFIER_ZOOMS,
  ANNOTATION_TTLS,
  ANNOTATION_WIDTHS,
  type AnnotationSettings,
  type AnnotationTool,
} from './types';
import { clampToolbarPosition, type ToolbarPosition } from './toolbarPosition';

interface AnnotationToolbarProps {
  settings: AnnotationSettings;
  onChange: (next: AnnotationSettings) => void;
  onUndo: () => void;
  /** Refazer a última anotação desfeita (Ctrl+Shift+Z). Opcional. */
  onRedo?: () => void;
  onClear: () => void;
  onExit: () => void;
  /** Salvar a captura atual (canvas do viewer) como PNG. Opcional. */
  onSaveScreenshot?: () => void;
  /** Modo apresentação (imagem congelada para anotar). */
  presentation?: boolean;
  onTogglePresentation?: () => void;
  canUndo?: boolean;
  canRedo?: boolean;
  activeCount?: number;
  /**
   * Posição do canto superior esquerdo da barra, em px, relativa ao container
   * do viewer. null/undefined = layout padrão (fixo em bottom-center): é o que
   * torna o recurso opt-in e preserva o visual de quem nunca arrastou.
   */
  position?: ToolbarPosition | null;
  /**
   * Notifica o pai a cada movimento. Recebe null quando a barra volta ao padrão
   * (duplo clique na alça ou tecla Home) — por isso a assinatura aceita null.
   */
  onPositionChange?: (pos: ToolbarPosition | null) => void;
  /**
   * Container que limita o arraste (o div do viewer). Sem ele caímos no
   * offsetParent da própria barra; se nenhum dos dois existir/estiver medido
   * (jsdom, layout zerado) nenhum movimento é aplicado — degradação segura.
   */
  boundsRef?: RefObject<HTMLElement | null>;
}

const TOOLS: { id: AnnotationTool; label: string; shortcut: string; icon: ReactNode }[] = [
  {
    id: 'arrow',
    label: 'Seta',
    shortcut: '1',
    icon: <Icon name="arrow_outward" className="h-4 w-4" />,
  },
  {
    id: 'ellipse',
    label: 'Círculo / Elipse',
    shortcut: '2',
    icon: (
      <svg viewBox="0 0 16 16" className="h-4 w-4" fill="none" aria-hidden="true">
        <ellipse cx="8" cy="8" rx="5.5" ry="4.5" stroke="currentColor" strokeWidth="1.75" />
      </svg>
    ),
  },
  {
    id: 'rect',
    label: 'Retângulo',
    shortcut: '3',
    icon: (
      <svg viewBox="0 0 16 16" className="h-4 w-4" fill="none" aria-hidden="true">
        <rect x="2.5" y="3.5" width="11" height="9" rx="1.25" stroke="currentColor" strokeWidth="1.75" />
      </svg>
    ),
  },
  {
    id: 'freehand',
    label: 'Caneta',
    shortcut: '4',
    icon: <Icon name="edit" className="h-4 w-4" />,
  },
  {
    id: 'laser',
    label: 'Apontador laser',
    shortcut: '5',
    icon: (
      <svg viewBox="0 0 16 16" className="h-4 w-4" fill="none" aria-hidden="true">
        <circle cx="11" cy="5" r="2" fill="currentColor" />
        <path
          d="M11 1.5v1.2M14.5 5h-1.2M13.5 2.5l-.85.85M8.5 2.5l.85.85M13.5 7.5l-.85-.85M8.8 7.2L3 13"
          stroke="currentColor"
          strokeWidth="1.5"
          strokeLinecap="round"
        />
      </svg>
    ),
  },
  {
    id: 'magnifier',
    label: 'Lupa',
    shortcut: '6',
    icon: <Icon name="search" className="h-4 w-4" />,
  },
  {
    id: 'eraser',
    label: 'Borracha (clique na forma)',
    shortcut: '8',
    icon: <Icon name="ink_eraser" className="h-4 w-4" />,
  },
  {
    id: 'number',
    label: 'Número',
    shortcut: '7',
    icon: (
      <svg viewBox="0 0 16 16" className="h-4 w-4" aria-hidden="true">
        <circle cx="8" cy="8" r="6" fill="currentColor" />
        <text x="8" y="11" textAnchor="middle" fontSize="8" fontWeight="700" fill="var(--color-surface, white)">
          1
        </text>
      </svg>
    ),
  },
];

const WIDTH_DOT_PX: Record<number, number> = {
  3: 4,
  5: 7,
  8: 10,
};

/** Passo do movimento por teclado; com Shift multiplica por 4 (8px -> 32px). */
const KEYBOARD_STEP_PX = 8;
const KEYBOARD_STEP_FAST_PX = 32;

/**
 * Tolerância de sub-pixel: evita aplicar/gravar um movimento imperceptível
 * (o clique de 1px na alça não deve virar mudança de preferência).
 */
const MOVE_EPSILON_PX = 0.5;

/** Classes do layout padrão (bottom-center) — inalteradas de propósito. */
const DEFAULT_CLASSES =
  'absolute bottom-3 left-1/2 z-20 -translate-x-1/2 flex max-w-[calc(100%-1.5rem)] flex-wrap items-center justify-center gap-1.5 rounded-xl border border-border/80 bg-surface/95 px-2 py-1.5 text-xs shadow-2xl backdrop-blur-md';

/**
 * Quando há posição salva, a barra fica ancorada em left-0/top-0 e é deslocada
 * por transform (translate3d). Usar transform em vez de left/top mantém o
 * arraste na camada de composição — sem layout/repaint a cada pointermove.
 */
const POSITIONED_CLASSES =
  'absolute left-0 top-0 z-20 flex max-w-[calc(100%-1.5rem)] flex-wrap items-center justify-center gap-1.5 rounded-xl border border-border/80 bg-surface/95 px-2 py-1.5 text-xs shadow-2xl backdrop-blur-md';

/**
 * Pointer capture defensivo: jsdom não implementa setPointerCapture/
 * releasePointerCapture, e um TypeError aqui quebraria os testes (e, num
 * navegador antigo, o arraste inteiro).
 */
function capturePointer(el: HTMLButtonElement, pointerId: number): void {
  if (typeof el.setPointerCapture !== 'function') return;
  try {
    el.setPointerCapture(pointerId);
  } catch {
    /* ponteiro já liberado pelo navegador — o arraste segue sem captura */
  }
}

function releasePointer(el: HTMLButtonElement, pointerId: number): void {
  if (typeof el.releasePointerCapture !== 'function') return;
  try {
    if (typeof el.hasPointerCapture === 'function' && !el.hasPointerCapture(pointerId)) return;
    el.releasePointerCapture(pointerId);
  } catch {
    /* idem: liberar um ponteiro que já foi liberado não é erro de app */
  }
}

export default function AnnotationToolbar({
  settings,
  onChange,
  onUndo,
  onRedo,
  onClear,
  onExit,
  onSaveScreenshot,
  presentation = false,
  onTogglePresentation,
  canUndo = true,
  canRedo = false,
  activeCount,
  position,
  onPositionChange,
  boundsRef,
}: AnnotationToolbarProps) {
  const isLaser = settings.tool === 'laser';
  const isMagnifier = settings.tool === 'magnifier';
  const isPresetZoom = (ANNOTATION_MAGNIFIER_ZOOMS as readonly number[]).includes(
    settings.magnifierZoom,
  );

  // Ref da div raiz: o clamp precisa do tamanho REAL da barra, que varia com a
  // ferramenta selecionada (no modo lupa ela ganha controles e fica maior).
  const rootRef = useRef<HTMLDivElement | null>(null);
  // Estado do arraste em refs (e não em state) porque o pointermove precisa do
  // valor imediatamente, sem esperar o próximo render.
  const dragBaseRef = useRef<ToolbarPosition | null>(null);
  /**
   * Posição em que o gesto COMEÇOU. `dragBaseRef` é rebaseada a cada movimento
   * (para não perder o delta do clamp), então ela não serve para reverter um
   * gesto abortado — esta aqui é preservada do pointerdown até o fim.
   */
  const dragOriginRef = useRef<ToolbarPosition | null>(null);
  const startPointerRef = useRef<ToolbarPosition | null>(null);
  const pendingPosRef = useRef<ToolbarPosition | null>(null);
  // Soma os passos de teclado que chegam ANTES do próximo frame: o componente é
  // controlado, então sem esse acumulador duas setas seguidas em menos de um
  // frame partiriam as duas da mesma posição e só uma seria aplicada.
  const keyStepRef = useRef<ToolbarPosition>({ x: 0, y: 0 });
  const frameRef = useRef<number | null>(null);
  const [dragging, setDragging] = useState(false);

  /**
   * Limita uma posição candidata usando o container do viewer como bounds e o
   * tamanho real da barra. Devolve null quando não dá para medir com segurança
   * (jsdom, container desmontado, rect zerado) — quem chama simplesmente ignora.
   */
  const computeClamped = useCallback(
    (candidate: ToolbarPosition): ToolbarPosition | null => {
      const bar = rootRef.current;
      const boundsEl = boundsRef?.current ?? bar?.offsetParent ?? null;
      if (!bar || !boundsEl) return null;

      const barRect = bar.getBoundingClientRect();
      const boundsRect = boundsEl.getBoundingClientRect();
      if (!Number.isFinite(boundsRect.width) || !Number.isFinite(boundsRect.height)) return null;
      if (boundsRect.width <= 0 || boundsRect.height <= 0) return null;
      if (!Number.isFinite(barRect.width) || !Number.isFinite(barRect.height)) return null;

      return clampToolbarPosition(candidate, {
        width: boundsRect.width,
        height: boundsRect.height,
        toolbarWidth: barRect.width,
        toolbarHeight: barRect.height,
      });
    },
    [boundsRef],
  );

  /**
   * Base do gesto: a posição atual ou, no layout padrão, o canto real da barra
   * medido no DOM. Assim pegar a alça em qualquer layout continua o arraste a
   * partir de onde a barra está (sem "salto" na primeira pegada).
   */
  const resolveBasePosition = useCallback((): ToolbarPosition | null => {
    if (position) return { x: position.x, y: position.y };

    const bar = rootRef.current;
    if (!bar) return null;

    // A base do gesto TEM de ser medida contra o MESMO elemento usado como
    // bounds no clamp (boundsRef/container do viewer). Usar offsetParent aqui
    // era um bug: ele é o ancestral POSICIONADO mais próximo, que não é
    // necessariamente o container do viewer — no layout padrão o arraste
    // simplesmente não acontecia (base null -> gesto ignorado). O offsetParent
    // fica só como último recurso, para quem renderizar a barra sem boundsRef.
    const boundsEl = boundsRef?.current ?? bar.offsetParent ?? null;
    if (!boundsEl) return null;

    const barRect = bar.getBoundingClientRect();
    const boundsRect = boundsEl.getBoundingClientRect();
    if (boundsRect.width <= 0 || boundsRect.height <= 0) return null;
    if (!Number.isFinite(barRect.left) || !Number.isFinite(barRect.top)) return null;

    // Converte a posição RENDERIZADA (já com translate/centralização) para
    // coordenadas relativas ao container, descontando o scroll do pai.
    return {
      x: barRect.left - boundsRect.left + boundsEl.scrollLeft,
      y: barRect.top - boundsRect.top + boundsEl.scrollTop,
    };
  }, [boundsRef, position]);

  const cancelPendingFrame = useCallback(() => {
    if (frameRef.current !== null) {
      cancelAnimationFrame(frameRef.current);
      frameRef.current = null;
    }
  }, []);

  const flushPending = useCallback(() => {
    frameRef.current = null;
    const next = pendingPosRef.current;
    pendingPosRef.current = null;
    // Zera o acumulador de teclado JUNTO com a entrega: o passo já foi aplicado à
    // posição, então o próximo keydown deve medir a partir dela (e não somar o
    // histórico de novo). Sem isto a barra acelerava a cada seta pressionada.
    keyStepRef.current = { x: 0, y: 0 };
    if (next) onPositionChange?.(next);
  }, [onPositionChange]);

  /**
   * Agenda a atualização com UM requestAnimationFrame por frame: o pointermove
   * chega dezenas de vezes por segundo e o clamp lê o DOM
   * (getBoundingClientRect) — sem isso, cada evento força layout síncrono e o
   * arraste engasga.
   */
  const schedulePosition = useCallback(
    (next: ToolbarPosition) => {
      pendingPosRef.current = next;
      if (typeof requestAnimationFrame !== 'function') {
        // Ambiente sem rAF: aplica imediatamente para não perder o movimento.
        flushPending();
        return;
      }
      if (frameRef.current !== null) return;
      frameRef.current = requestAnimationFrame(flushPending);
    },
    [flushPending],
  );

  // rAF agendado não pode sobreviver ao desmonte (a barra sai de cena quando o
  // operador sai do modo anotação).
  useEffect(() => cancelPendingFrame, [cancelPendingFrame]);

  /**
   * Fim do gesto. `commit = true` (pointerup) aplica o movimento pendente;
   * `commit = false` (pointercancel / captura perdida / blur) DESCARTA o
   * pendente e volta para a base do gesto.
   *
   * Por quê: um gesto ABORTADO não é uma escolha do operador. Se o SO roubar o
   * ponteiro (scroll no touch, troca de app) ou a captura cair, gravar a posição
   * como se fosse intencional é errado — e no touch acontece com frequência.
   */
  const stopDragging = useCallback(
    (commit = true) => {
      const origin = dragOriginRef.current;
      dragOriginRef.current = null;
      dragBaseRef.current = null;
      startPointerRef.current = null;
      keyStepRef.current = { x: 0, y: 0 };
      setDragging(false);
      cancelPendingFrame();
      const pending = pendingPosRef.current;
      pendingPosRef.current = null;
      if (!commit) {
        // Reverte para onde o gesto COMEÇOU (não para a última base rebaseada):
        // o pai é controlado e pode já ter recebido movimentos via rAF antes do
        // cancel chegar, então é preciso devolvê-lo explicitamente à origem.
        if (origin) onPositionChange?.(origin);
        return;
      }
      // O pai só persiste a posição aqui, no fim do gesto: gravar no meio do
      // arraste encheria o localStorage dezenas de vezes por segundo.
      if (pending) onPositionChange?.(pending);
    },
    [cancelPendingFrame, onPositionChange],
  );

  /**
   * Rede de segurança: o pointerup pode NUNCA chegar à alça (captura não
   * suportada, elemento removido, alt-tab, gesto do SO). Sem estes listeners o
   * estado `dragging` ficava preso em true e a barra passava a seguir o mouse
   * sozinha em qualquer hover, sem botão pressionado.
   */
  useEffect(() => {
    if (!dragging) return;

    const onWindowUp = () => stopDragging(true);
    const onWindowCancel = () => stopDragging(false);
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

  const handleDragPointerDown = (e: React.PointerEvent<HTMLButtonElement>) => {
    if (!onPositionChange || e.button !== 0) return;
    // preventDefault: a alça é um <button>; sem isso o foco/estado de clique do
    // navegador interfere no gesto. stopPropagation: o canvas de anotação é um
    // irmão sobreposto e NÃO pode começar um traço a partir da alça.
    e.preventDefault();
    e.stopPropagation();
    const base = resolveBasePosition();
    if (!base) return;
    dragBaseRef.current = base;
    dragOriginRef.current = base;
    startPointerRef.current = { x: e.clientX, y: e.clientY };
    setDragging(true);
    // Captura o ponteiro: os moves continuam chegando mesmo se o cursor sair da
    // alça (essencial para o arraste não "soltar" no meio do caminho).
    capturePointer(e.currentTarget, e.pointerId);
  };

  const handleDragPointerMove = (e: React.PointerEvent<HTMLButtonElement>) => {
    // stopPropagation também no move: se o pointerdown escapasse (ou o pai
    // tivesse listener no canvas), o arraste não pode virar traço.
    e.stopPropagation();
    const base = dragBaseRef.current;
    const start = startPointerRef.current;
    if (!base || !start) return;
    e.preventDefault();

    const candidate = {
      x: base.x + (e.clientX - start.x),
      y: base.y + (e.clientY - start.y),
    };
    const clamped = computeClamped(candidate);
    if (!clamped) return;

    // REBASE a cada movimento — é o que evita a "histerese de clamp".
    //
    // Sem isto, a base ficava congelada no ponto do pointerdown e o excedente
    // jogado fora pelo clamp era perdido para sempre: arrastar até o canto e
    // depois voltar o mouse 200px NÃO movia a barra (parecia travada). Com o
    // rebase, a base acompanha o limite e o delta passa a contar de onde a barra
    // realmente está, então ela volta na hora.
    dragBaseRef.current = clamped;
    startPointerRef.current = { x: e.clientX, y: e.clientY };
    // Clamp em tempo real: a barra nunca sai do container do viewer.
    schedulePosition(clamped);
  };

  const handleDragPointerUp = (e: React.PointerEvent<HTMLButtonElement>) => {
    e.stopPropagation();
    releasePointer(e.currentTarget, e.pointerId);
    stopDragging(true);
  };

  /** pointercancel = gesto abortado: reverte, NÃO commita (ver stopDragging). */
  const handleDragPointerCancel = (e: React.PointerEvent<HTMLButtonElement>) => {
    e.stopPropagation();
    releasePointer(e.currentTarget, e.pointerId);
    stopDragging(false);
  };

  /**
   * O navegador pode liberar a captura sem pointerup (elemento removido, gesto
   * do SO). Sem tratar, o arraste ficava "grudado" no cursor. Só encerramos se
   * ainda estivermos arrastando — este evento também chega no release normal.
   */
  const handleLostPointerCapture = () => {
    if (!dragBaseRef.current) return;
    stopDragging(false);
  };

  const resetToDefaultLayout = useCallback(() => {
    pendingPosRef.current = null;
    keyStepRef.current = { x: 0, y: 0 };
    cancelPendingFrame();
    // onPositionChange(null) devolve a barra ao layout padrão (bottom-center).
    onPositionChange?.(null);
  }, [cancelPendingFrame, onPositionChange]);

  /** Duplo clique na alça = restaurar o padrão, como na barra de captura. */
  const handleHandleDoubleClick = (e: React.MouseEvent<HTMLButtonElement>) => {
    e.preventDefault();
    e.stopPropagation();
    resetToDefaultLayout();
  };

  /** Acessibilidade: setas movem 8px (Shift 32px), Home restaura o padrão. */
  const handleHandleKeyDown = (e: React.KeyboardEvent<HTMLButtonElement>) => {
    if (!onPositionChange) return;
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

    // Mover por teclado a partir do layout padrão exige medir o canto real da
    // barra; se não houver como medir, não movemos (em vez de "teleportar").
    const base = resolveBasePosition();
    if (!base) return;
    // O acumulador existe só para COALESCER vários keydowns dentro do MESMO frame
    // (o pai é controlado e só re-renderiza no frame). Ele precisa ser zerado
    // quando o frame é aplicado: sem isso, cada nova seta somava TODO o histórico
    // em cima de uma base já atualizada, e a barra acelerava (4 setas moviam 80px
    // em vez de 32px). flushPending cuida do zeramento ao notificar o pai.
    keyStepRef.current = { x: keyStepRef.current.x + dx, y: keyStepRef.current.y + dy };
    const clamped = computeClamped({
      x: base.x + keyStepRef.current.x,
      y: base.y + keyStepRef.current.y,
    });
    if (!clamped) return;

    // O guard de epsilon tem de vir ANTES de schedulePosition: depois, a
    // notificação já estava agendada e o pai era chamado mesmo sem movimento
    // efetivo (barra travada no limite), contradizendo o próprio comentário.
    // Compara com a posição ATUAL: se o clamp não mudou nada, não notifica.
    const current = position ?? base;
    if (Math.hypot(clamped.x - current.x, clamped.y - current.y) < MOVE_EPSILON_PX) return;

    // schedulePosition já cuida do caso sem requestAnimationFrame (aplica na hora).
    schedulePosition(clamped);
  };

  return (
    <div
      ref={rootRef}
      role="toolbar"
      aria-label="Ferramentas de anotação na tela"
      title="Atalhos: 1–6 ferramentas · [ ] espessura · C cor · Ctrl+Z desfazer · Ctrl+Shift+Z refazer · Esc sair"
      className={position ? POSITIONED_CLASSES : DEFAULT_CLASSES}
      style={position ? { transform: `translate3d(${position.x}px, ${position.y}px, 0)` } : undefined}
      onMouseDown={(e) => e.stopPropagation()}
      onPointerDown={(e) => e.stopPropagation()}
      onPointerMove={(e) => e.stopPropagation()}
      onPointerUp={(e) => e.stopPropagation()}
      onWheel={(e) => e.stopPropagation()}
    >
      {/* Alça de arraste: existe porque a barra fixa em bottom-center cobria
          justamente a região que o operador precisa anotar (menu Iniciar/barra
          de tarefas do Windows remoto, que ficam embaixo e no centro). */}
      <button
        type="button"
        data-testid="annotation-toolbar-drag-handle"
        aria-label="Arrastar barra de anotações (setas movem, Home restaura)"
        title="Arrastar barra (setas movem, Shift acelera, Home restaura o padrão)"
        className={`inline-flex h-8 w-6 shrink-0 cursor-grab touch-none select-none items-center justify-center rounded-lg text-muted-foreground transition-colors hover:bg-surface-hover hover:text-foreground active:cursor-grabbing ${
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
        {/* Ícone da alça: 2 COLUNAS x 3 LINHAS de pontinhos, o mesmo desenho
            da barra de captura de print do produto (o "drag_indicator" do
            Material Symbols é 3x2 — deitado —, por isso o SVG inline). A
            orientação vertical é a convenção de "agarre" do produto.
            aria-hidden: a alça já tem aria-label/title; sem isso o leitor de
            tela anunciaria um gráfico vazio dentro de um botão rotulado. */}
        <svg viewBox="0 0 16 16" className="h-4 w-4" fill="currentColor" aria-hidden="true">
          <circle cx="6" cy="3.5" r="1.35" />
          <circle cx="10" cy="3.5" r="1.35" />
          <circle cx="6" cy="8" r="1.35" />
          <circle cx="10" cy="8" r="1.35" />
          <circle cx="6" cy="12.5" r="1.35" />
          <circle cx="10" cy="12.5" r="1.35" />
        </svg>
      </button>

      <span className="h-5 w-px bg-border/80" />

      {/* Ferramentas */}
      <div className="flex items-center gap-0.5" role="group" aria-label="Ferramentas">
        {TOOLS.map((t) => {
          const selected = settings.tool === t.id;
          return (
            <button
              key={t.id}
              type="button"
              aria-pressed={selected}
              title={`${t.label} (${t.shortcut})`}
              onClick={() => onChange({ ...settings, tool: t.id })}
              className={`inline-flex h-8 w-8 items-center justify-center rounded-lg transition-colors ${
                selected
                  ? 'bg-primary text-primary-foreground shadow-sm'
                  : 'text-foreground hover:bg-surface-hover'
              }`}
            >
              {t.icon}
              <span className="sr-only">{t.label}</span>
            </button>
          );
        })}
      </div>

      <span className="h-5 w-px bg-border/80" />

      {isMagnifier ? (
        <>
          {/* Zoom da Lupa */}
          <div className="flex items-center gap-0.5" role="group" aria-label="Nível de zoom da lupa">
            {ANNOTATION_MAGNIFIER_ZOOMS.map((z) => {
              const selected = settings.magnifierZoom === z;
              return (
                <button
                  key={z}
                  type="button"
                  aria-pressed={selected}
                  title={`Ampliação ${z}×`}
                  onClick={() => onChange({ ...settings, magnifierZoom: z })}
                  className={`rounded-md px-2 py-1 font-mono text-[11px] transition-colors ${
                    selected
                      ? 'bg-primary/20 text-primary font-semibold'
                      : 'text-muted-foreground hover:bg-surface-hover hover:text-foreground'
                  }`}
                >
                  {z}×
                </button>
              );
            })}
            {!isPresetZoom && (
              <span
                className="rounded-md bg-primary/20 px-2 py-1 font-mono text-[11px] font-semibold text-primary"
                title="Zoom ajustado pelo scroll"
              >
                {settings.magnifierZoom.toFixed(1)}×
              </span>
            )}
          </div>

          <span className="h-5 w-px bg-border/80" />

          {/* Tamanho da Lupa */}
          <div className="flex items-center gap-0.5" role="group" aria-label="Tamanho da lupa">
            {ANNOTATION_MAGNIFIER_SIZES.map((s) => {
              const selected = settings.magnifierSize === s.value;
              return (
                <button
                  key={s.value}
                  type="button"
                  aria-pressed={selected}
                  aria-label={`Lupa ${s.label}`}
                  title={`Lupa ${s.label}`}
                  onClick={() => onChange({ ...settings, magnifierSize: s.value })}
                  className={`h-7 w-7 rounded-md font-mono text-[11px] transition-colors ${
                    selected
                      ? 'bg-primary/20 text-primary font-semibold'
                      : 'text-muted-foreground hover:bg-surface-hover hover:text-foreground'
                  }`}
                >
                  {s.short}
                </button>
              );
            })}
          </div>

          <span className="hidden lg:inline px-1 text-[11px] text-muted-foreground">
            Scroll: zoom · Clique: fixar
          </span>
        </>
      ) : (
        <>
          {/* Cores */}
          <div className="flex items-center gap-0.5" role="group" aria-label="Cor da anotação">
            {ANNOTATION_COLORS.map((c) => {
              const selected = settings.color.toUpperCase() === c.value.toUpperCase();
              return (
                <button
                  key={c.value}
                  type="button"
                  aria-label={`Cor ${c.label}`}
                  aria-pressed={selected}
                  title={c.label}
                  onClick={() => onChange({ ...settings, color: c.value })}
                  className="inline-flex h-6 w-6 items-center justify-center rounded-full transition-transform hover:scale-110"
                >
                  <span
                    className={`h-4 w-4 rounded-full border transition-transform ${
                      selected
                        ? 'scale-110 border-white ring-2 ring-primary'
                        : 'border-border/80'
                    }`}
                    style={{ backgroundColor: c.value }}
                  />
                </button>
              );
            })}
          </div>

          <span className="h-5 w-px bg-border/80" />

          {/* Espessura */}
          <div className="flex items-center gap-0.5" role="group" aria-label="Espessura do traço">
            {ANNOTATION_WIDTHS.map((w) => {
              const selected = settings.width === w.value;
              const dotPx = WIDTH_DOT_PX[w.value] ?? 6;
              return (
                <button
                  key={w.value}
                  type="button"
                  aria-label={`Espessura ${w.label}`}
                  aria-pressed={selected}
                  title={`Espessura ${w.label}`}
                  onClick={() => onChange({ ...settings, width: w.value })}
                  className={`inline-flex h-7 w-7 items-center justify-center rounded-md transition-colors ${
                    selected
                      ? 'bg-primary/20 text-primary'
                      : 'text-muted-foreground hover:bg-surface-hover hover:text-foreground'
                  }`}
                >
                  <span
                    className="rounded-full bg-current"
                    style={{ width: dotPx, height: dotPx }}
                    aria-hidden="true"
                  />
                </button>
              );
            })}
          </div>

          <span className="h-5 w-px bg-border/80" />

          {/* Duração */}
          <div className="flex items-center gap-0.5" role="group" aria-label="Duração da anotação">
            <Icon name="timer" className="mr-0.5 h-3.5 w-3.5 text-muted-foreground" />
            {isLaser ? (
              <span
                className="rounded-md bg-warning/15 px-1.5 py-0.5 text-[11px] font-medium text-warning"
                title="Apontador laser acompanha o cursor em tempo real"
              >
                Ao vivo
              </span>
            ) : (
              ANNOTATION_TTLS.map((t) => {
                const selected = settings.ttlMs === t.value;
                return (
                  <button
                    key={t.value}
                    type="button"
                    aria-pressed={selected}
                    title={
                      t.value === 0
                        ? 'Manter na tela até limpar'
                        : `Apagar automaticamente após ${t.label}`
                    }
                    onClick={() => onChange({ ...settings, ttlMs: t.value })}
                    className={`rounded-md px-1.5 py-1 text-[11px] transition-colors ${
                      selected
                        ? 'bg-primary/20 text-primary font-semibold'
                        : 'text-muted-foreground hover:bg-surface-hover hover:text-foreground'
                    }`}
                  >
                    {t.label}
                  </button>
                );
              })
            )}
          </div>
        </>
      )}

      <span className="h-5 w-px bg-border/80" />

      {/* Ações */}
      <div className="flex items-center gap-1">
        <button
          type="button"
          disabled={!canUndo}
          title="Desfazer última anotação (Ctrl+Z)"
          onClick={onUndo}
          className="inline-flex h-8 items-center gap-1 rounded-lg px-2 text-foreground transition-colors hover:bg-surface-hover disabled:cursor-not-allowed disabled:opacity-40"
        >
          <Icon name="undo" className="h-3.5 w-3.5" />
          <span>Desfazer</span>
          {typeof activeCount === 'number' && activeCount > 0 && (
            <span className="rounded bg-surface-hover px-1 font-mono text-[10px] text-muted-foreground">
              {activeCount}
            </span>
          )}
        </button>
        {onRedo && (
          <button
            type="button"
            disabled={!canRedo}
            title="Refazer a última anotação desfeita (Ctrl+Shift+Z)"
            aria-label="Refazer"
            onClick={onRedo}
            className="inline-flex h-8 items-center gap-1 rounded-lg px-2 text-foreground transition-colors hover:bg-surface-hover disabled:cursor-not-allowed disabled:opacity-40"
          >
            {/* Não há glyph "redo" no conjunto: o undo espelhado é o redo. */}
            <Icon name="undo" className="h-3.5 w-3.5" style={{ transform: 'scaleX(-1)' }} />
            <span>Refazer</span>
          </button>
        )}
        {onTogglePresentation && (
          <button
            type="button"
            title={
              presentation
                ? 'Voltar ao vivo (descongelar a imagem)'
                : 'Congelar a imagem para anotar (modo apresentação)'
            }
            aria-label={presentation ? 'Voltar ao vivo' : 'Congelar imagem'}
            onClick={onTogglePresentation}
            className={`inline-flex h-8 items-center gap-1 rounded-lg px-2 transition-colors hover:bg-surface-hover ${
              presentation ? 'bg-warning/20 text-warning' : 'text-foreground'
            }`}
          >
            <Icon name={presentation ? 'play_arrow' : 'lock'} className="h-3.5 w-3.5" />
            <span>{presentation ? 'Ao vivo' : 'Congelar'}</span>
          </button>
        )}
        {onSaveScreenshot && (
          <button
            type="button"
            title="Salvar a captura atual da tela remota como PNG"
            aria-label="Salvar captura"
            onClick={onSaveScreenshot}
            className="inline-flex h-8 items-center gap-1 rounded-lg px-2 text-foreground transition-colors hover:bg-surface-hover"
          >
            <Icon name="download" className="h-3.5 w-3.5" />
            <span>Salvar</span>
          </button>
        )}
        <button
          type="button"
          title="Limpar todas as anotações da tela"
          onClick={onClear}
          className="inline-flex h-8 items-center gap-1 rounded-lg px-2 text-danger transition-colors hover:bg-danger/10"
        >
          <Icon name="delete" className="h-3.5 w-3.5" />
          <span>Limpar</span>
        </button>
        <button
          type="button"
          title="Voltar a controlar o PC remoto (Esc)"
          onClick={onExit}
          className="inline-flex h-8 items-center gap-1.5 rounded-lg bg-surface-hover px-2.5 font-medium text-foreground transition-colors hover:bg-border"
        >
          <Icon name="desktop_windows" className="h-3.5 w-3.5" />
          <span>Controlar</span>
        </button>
      </div>
    </div>
  );
}
