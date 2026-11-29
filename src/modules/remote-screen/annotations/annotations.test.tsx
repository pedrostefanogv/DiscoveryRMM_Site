import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import { useRef } from 'react';
import AnnotationCanvas from './AnnotationCanvas';
import AnnotationToolbar from './AnnotationToolbar';
import {
  ANNOTATION_LASER_TTL_MS,
  ANNOTATION_MAX_POINTS,
  buildAddAnnotationCommand,
  buildClearAnnotationsCommand,
  buildLaserCommand,
  buildMagnifierCommand,
  buildUndoAnnotationCommand,
  constrainShapePoint,
  DEFAULT_ANNOTATION_SETTINGS,
  normalizePoint,
  simplifyFreehandPoints,
} from './types';

describe('annotations helpers', () => {
  it('normaliza e faz clamp das coordenadas para [0, 1]', () => {
    const rect = { left: 100, top: 50, width: 200, height: 100 };
    expect(normalizePoint(200, 100, rect)).toEqual({ x: 0.5, y: 0.5 });
    expect(normalizePoint(0, 0, rect)).toEqual({ x: 0, y: 0 });
    expect(normalizePoint(500, 300, rect)).toEqual({ x: 1, y: 1 });
  });

  it('simplifica pontos freehand e respeita o limite máximo', () => {
    const dense = Array.from({ length: 500 }, (_, i) => ({
      x: i / 500,
      y: 0.5 + 0.1 * Math.sin(i / 20),
    }));
    const simplified = simplifyFreehandPoints(dense, 0.004, ANNOTATION_MAX_POINTS);
    expect(simplified.length).toBeLessThanOrEqual(ANNOTATION_MAX_POINTS);
    expect(simplified[0].x).toBe(0);
    expect(simplified[simplified.length - 1]).toEqual({
      x: dense[dense.length - 1].x,
      y: dense[dense.length - 1].y,
    });
  });

  it('constrói comandos add, undo e clear corretamente', () => {
    const addRect = buildAddAnnotationCommand(
      { ...DEFAULT_ANNOTATION_SETTINGS, tool: 'rect', ttlMs: 8000 },
      [
        { x: 0.1, y: 0.2 },
        { x: 0.5, y: 0.5 },
        { x: 0.8, y: 0.9 },
      ],
      'id-1',
    );
    expect(addRect).toEqual({
      op: 'add',
      id: 'id-1',
      tool: 'rect',
      color: '#FF3B30',
      width: 5,
      ttlMs: 8000,
      points: [
        { x: 0.1, y: 0.2 },
        { x: 0.8, y: 0.9 },
      ],
    });

    const addLaser = buildAddAnnotationCommand(
      { ...DEFAULT_ANNOTATION_SETTINGS, tool: 'laser', ttlMs: 0 },
      [
        { x: 0.1, y: 0.1 },
        { x: 0.2, y: 0.2 },
      ],
      'id-2',
    );
    expect(addLaser.ttlMs).toBe(ANNOTATION_LASER_TTL_MS);

    expect(buildUndoAnnotationCommand('id-1')).toEqual({ op: 'undo', id: 'id-1' });
    expect(buildUndoAnnotationCommand()).toEqual({ op: 'undo' });
    expect(buildClearAnnotationsCommand()).toEqual({ op: 'clear' });

    expect(buildMagnifierCommand(false)).toEqual({ op: 'magnifier', active: false });
    expect(
      buildMagnifierCommand(true, { x: -0.2, y: 1.5, zoom: 10, radius: 0.9, pinned: true }),
    ).toEqual({
      op: 'magnifier',
      active: true,
      x: 0,
      y: 1,
      zoom: 5,
      radius: 0.45,
      pinned: true,
    });

    expect(buildLaserCommand(false)).toEqual({ op: 'laser', active: false });
    expect(
      buildLaserCommand(true, { x: 1.4, y: -0.1, color: '#FF3B30', width: 5 }),
    ).toEqual({
      op: 'laser',
      active: true,
      x: 1,
      y: 0,
      color: '#FF3B30',
      width: 5,
    });
  });

  it('constrainShapePoint força quadrado, círculo e ângulos de 45° quando Shift está pressionado', () => {
    const start = { x: 0.2, y: 0.2 };
    const current = { x: 0.5, y: 0.3 };

    expect(constrainShapePoint('rect', start, current, 1, false)).toEqual(current);

    const sq = constrainShapePoint('rect', start, current, 2, true);
    // dxVis = 0.3 * 2 = 0.6, dyVis = 0.1 -> side = 0.6 -> x = 0.2 + 0.6/2 = 0.5, y = 0.2 + 0.6 = 0.8
    expect(sq.x).toBeCloseTo(0.5, 5);
    expect(sq.y).toBeCloseTo(0.8, 5);

    const circ = constrainShapePoint('ellipse', start, { x: 0.4, y: 0.5 }, 1, true);
    expect(circ.x).toBeCloseTo(0.5, 5);
    expect(circ.y).toBeCloseTo(0.5, 5);

    const arrow = constrainShapePoint('arrow', start, { x: 0.5, y: 0.22 }, 1, true);
    expect(arrow.y).toBeCloseTo(0.2, 5);
    expect(arrow.x).toBeGreaterThan(0.49);
  });
});

describe('AnnotationToolbar', () => {
  it('permite trocar ferramenta, cor, duração e acionar undo/clear/exit', () => {
    const onChange = vi.fn();
    const onUndo = vi.fn();
    const onClear = vi.fn();
    const onExit = vi.fn();

    render(
      <AnnotationToolbar
        settings={DEFAULT_ANNOTATION_SETTINGS}
        onChange={onChange}
        onUndo={onUndo}
        onClear={onClear}
        onExit={onExit}
      />,
    );

    fireEvent.click(screen.getByTitle('Retângulo (3)'));
    expect(onChange).toHaveBeenCalledWith({
      ...DEFAULT_ANNOTATION_SETTINGS,
      tool: 'rect',
    });

    fireEvent.click(screen.getByLabelText('Cor Azul'));
    expect(onChange).toHaveBeenCalledWith({
      ...DEFAULT_ANNOTATION_SETTINGS,
      color: '#0A84FF',
    });

    fireEvent.click(screen.getByText('Fixo'));
    expect(onChange).toHaveBeenCalledWith({
      ...DEFAULT_ANNOTATION_SETTINGS,
      ttlMs: 0,
    });

    fireEvent.click(screen.getByText('Desfazer'));
    expect(onUndo).toHaveBeenCalledTimes(1);

    fireEvent.click(screen.getByText('Limpar'));
    expect(onClear).toHaveBeenCalledTimes(1);

    fireEvent.click(screen.getByText('Controlar'));
    expect(onExit).toHaveBeenCalledTimes(1);
  });

  it('exibe controles contextuais de zoom e tamanho no modo lupa e oculta cores/TTL', () => {
    const onChange = vi.fn();
    render(
      <AnnotationToolbar
        settings={{ ...DEFAULT_ANNOTATION_SETTINGS, tool: 'magnifier' }}
        onChange={onChange}
        onUndo={vi.fn()}
        onClear={vi.fn()}
        onExit={vi.fn()}
      />,
    );

    expect(screen.queryByLabelText('Cor Azul')).toBeNull();
    expect(screen.queryByLabelText('Duração da anotação')).toBeNull();

    fireEvent.click(screen.getByText('3×'));
    expect(onChange).toHaveBeenCalledWith({
      ...DEFAULT_ANNOTATION_SETTINGS,
      tool: 'magnifier',
      magnifierZoom: 3,
    });

    fireEvent.click(screen.getByLabelText('Lupa Grande'));
    expect(onChange).toHaveBeenCalledWith({
      ...DEFAULT_ANNOTATION_SETTINGS,
      tool: 'magnifier',
      magnifierSize: 280,
    });
  });

  it('desabilita o botão Desfazer quando canUndo é false', () => {
    const onUndo = vi.fn();
    render(
      <AnnotationToolbar
        settings={DEFAULT_ANNOTATION_SETTINGS}
        onChange={vi.fn()}
        onUndo={onUndo}
        onClear={vi.fn()}
        onExit={vi.fn()}
        canUndo={false}
      />,
    );

    const undoBtn = screen.getByTitle('Desfazer última anotação (Ctrl+Z)') as HTMLButtonElement;
    expect(undoBtn.disabled).toBe(true);
    fireEvent.click(undoBtn);
    expect(onUndo).not.toHaveBeenCalled();
  });
});

describe('AnnotationCanvas', () => {
  it('responde aos atalhos numéricos, Ctrl+Z, Esc e scroll da lupa', () => {
    const onCommit = vi.fn();
    const onUndo = vi.fn();
    const onExit = vi.fn();
    const onChangeSettings = vi.fn();

    const { rerender } = render(
      <AnnotationCanvas
        active
        settings={DEFAULT_ANNOTATION_SETTINGS}
        onCommit={onCommit}
        onUndo={onUndo}
        onExit={onExit}
        onChangeSettings={onChangeSettings}
      />,
    );

    fireEvent.keyDown(window, { key: '6' });
    expect(onChangeSettings).toHaveBeenCalledWith({
      ...DEFAULT_ANNOTATION_SETTINGS,
      tool: 'magnifier',
    });

    fireEvent.keyDown(window, { key: 'z', ctrlKey: true });
    expect(onUndo).toHaveBeenCalledTimes(1);

    rerender(
      <AnnotationCanvas
        active
        settings={{ ...DEFAULT_ANNOTATION_SETTINGS, tool: 'magnifier', magnifierZoom: 2 }}
        onCommit={onCommit}
        onUndo={onUndo}
        onExit={onExit}
        onChangeSettings={onChangeSettings}
      />,
    );

    const canvas = screen.getByTestId('annotation-canvas');
    fireEvent.wheel(canvas, { deltaY: -100 });
    expect(onChangeSettings).toHaveBeenCalledWith({
      ...DEFAULT_ANNOTATION_SETTINGS,
      tool: 'magnifier',
      magnifierZoom: 2.5,
    });

    fireEvent.keyDown(window, { key: 'Escape' });
    expect(onExit).toHaveBeenCalledTimes(1);
  });

  it('envia comandos de lupa remota ao mover, fixar, ajustar zoom e desativar', () => {
    const onCommit = vi.fn();
    const onChangeSettings = vi.fn();

    const { rerender } = render(
      <AnnotationCanvas
        active
        settings={{ ...DEFAULT_ANNOTATION_SETTINGS, tool: 'magnifier', magnifierZoom: 2 }}
        onCommit={onCommit}
        onUndo={vi.fn()}
        onExit={vi.fn()}
        onChangeSettings={onChangeSettings}
      />,
    );

    const canvas = screen.getByTestId('annotation-canvas');
    vi.spyOn(canvas, 'getBoundingClientRect').mockReturnValue({
      left: 0,
      top: 0,
      width: 1000,
      height: 500,
      right: 1000,
      bottom: 500,
      x: 0,
      y: 0,
      toJSON: () => ({}),
    });

    fireEvent.pointerMove(canvas, { clientX: 500, clientY: 250 });
    expect(onCommit).toHaveBeenLastCalledWith({
      op: 'magnifier',
      active: true,
      x: 0.5,
      y: 0.5,
      zoom: 2,
      radius: 0.22,
      pinned: false,
    });

    fireEvent.pointerDown(canvas, { button: 0, clientX: 300, clientY: 100 });
    expect(onCommit).toHaveBeenLastCalledWith({
      op: 'magnifier',
      active: true,
      x: 0.3,
      y: 0.2,
      zoom: 2,
      radius: 0.22,
      pinned: true,
    });

    // Enquanto fixada, pointerLeave não oculta a lupa
    onCommit.mockClear();
    fireEvent.pointerLeave(canvas);
    expect(onCommit).not.toHaveBeenCalled();

    // Alterar zoom reenvia imediatamente com a posição fixada
    rerender(
      <AnnotationCanvas
        active
        settings={{ ...DEFAULT_ANNOTATION_SETTINGS, tool: 'magnifier', magnifierZoom: 3 }}
        onCommit={onCommit}
        onUndo={vi.fn()}
        onExit={vi.fn()}
        onChangeSettings={onChangeSettings}
      />,
    );
    expect(onCommit).toHaveBeenLastCalledWith({
      op: 'magnifier',
      active: true,
      x: 0.3,
      y: 0.2,
      zoom: 3,
      radius: 0.22,
      pinned: true,
    });

    // Trocar de ferramenta desativa a lupa remota
    rerender(
      <AnnotationCanvas
        active
        settings={{ ...DEFAULT_ANNOTATION_SETTINGS, tool: 'arrow', magnifierZoom: 3 }}
        onCommit={onCommit}
        onUndo={vi.fn()}
        onExit={vi.fn()}
        onChangeSettings={onChangeSettings}
      />,
    );
    expect(onCommit).toHaveBeenLastCalledWith({ op: 'magnifier', active: false });
  });

  it('mantém a lupa sincronizada após resetToken (undo) e limpa estado local apenas com clearToken', () => {
    const onCommit = vi.fn();

    const { rerender } = render(
      <AnnotationCanvas
        active
        settings={{ ...DEFAULT_ANNOTATION_SETTINGS, tool: 'magnifier', magnifierZoom: 2 }}
        onCommit={onCommit}
        onUndo={vi.fn()}
        onExit={vi.fn()}
        resetToken={0}
        clearToken={0}
      />,
    );

    const canvas = screen.getByTestId('annotation-canvas');
    vi.spyOn(canvas, 'getBoundingClientRect').mockReturnValue({
      left: 0,
      top: 0,
      width: 1000,
      height: 500,
      right: 1000,
      bottom: 500,
      x: 0,
      y: 0,
      toJSON: () => ({}),
    });

    fireEvent.pointerDown(canvas, { button: 0, clientX: 400, clientY: 200 });
    expect(onCommit).toHaveBeenLastCalledWith({
      op: 'magnifier',
      active: true,
      x: 0.4,
      y: 0.4,
      zoom: 2,
      radius: 0.22,
      pinned: true,
    });
    onCommit.mockClear();

    // Undo (resetToken) não deve apagar o estado remoto da lupa
    rerender(
      <AnnotationCanvas
        active
        settings={{ ...DEFAULT_ANNOTATION_SETTINGS, tool: 'magnifier', magnifierZoom: 2 }}
        onCommit={onCommit}
        onUndo={vi.fn()}
        onExit={vi.fn()}
        resetToken={1}
        clearToken={0}
      />,
    );

    // Ao sair do modo anotação após um undo, deve enviar active: false
    rerender(
      <AnnotationCanvas
        active={false}
        settings={{ ...DEFAULT_ANNOTATION_SETTINGS, tool: 'magnifier', magnifierZoom: 2 }}
        onCommit={onCommit}
        onUndo={vi.fn()}
        onExit={vi.fn()}
        resetToken={1}
        clearToken={0}
      />,
    );
    expect(onCommit).toHaveBeenCalledWith({ op: 'magnifier', active: false });
  });

  it('envia apontador laser em tempo real ao mover e desativa ao sair', () => {
    const onCommit = vi.fn();

    const { rerender } = render(
      <AnnotationCanvas
        active
        settings={{ ...DEFAULT_ANNOTATION_SETTINGS, tool: 'laser', color: '#FF3B30', width: 5 }}
        onCommit={onCommit}
        onUndo={vi.fn()}
        onExit={vi.fn()}
      />,
    );

    const canvas = screen.getByTestId('annotation-canvas');
    vi.spyOn(canvas, 'getBoundingClientRect').mockReturnValue({
      left: 0,
      top: 0,
      width: 1000,
      height: 500,
      right: 1000,
      bottom: 500,
      x: 0,
      y: 0,
      toJSON: () => ({}),
    });

    fireEvent.pointerMove(canvas, { clientX: 250, clientY: 125 });
    expect(onCommit).toHaveBeenLastCalledWith({
      op: 'laser',
      active: true,
      x: 0.25,
      y: 0.25,
      color: '#FF3B30',
      width: 5,
    });

    fireEvent.pointerLeave(canvas);
    expect(onCommit).toHaveBeenLastCalledWith({ op: 'laser', active: false });

    fireEvent.pointerDown(canvas, { button: 0, clientX: 500, clientY: 250 });
    expect(onCommit).toHaveBeenLastCalledWith({
      op: 'laser',
      active: true,
      x: 0.5,
      y: 0.5,
      color: '#FF3B30',
      width: 5,
    });

    rerender(
      <AnnotationCanvas
        active={false}
        settings={{ ...DEFAULT_ANNOTATION_SETTINGS, tool: 'laser', color: '#FF3B30', width: 5 }}
        onCommit={onCommit}
        onUndo={vi.fn()}
        onExit={vi.fn()}
      />,
    );
    expect(onCommit).toHaveBeenLastCalledWith({ op: 'laser', active: false });
  });
});

/**
 * Helper de rect: o jsdom não faz layout, então todo teste de arraste mocka
 * getBoundingClientRect à mão.
 */
function rect(left: number, top: number, width: number, height: number): DOMRect {
  return {
    left,
    top,
    width,
    height,
    right: left + width,
    bottom: top + height,
    x: left,
    y: top,
    toJSON: () => ({}),
  } as DOMRect;
}

describe('AnnotationToolbar arraste', () => {
  // O arraste agenda a atualização em requestAnimationFrame (um por frame, para
  // não forçar layout a cada pointermove): os testes avançam os timers falsos em
  // 20ms para o frame rodar — mesma técnica de useSensorsRealtime.test.tsx.
  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  /**
   * Container 1000x600 e barra 300x48 (os rects são a fonte de verdade do
   * clamp, já que o jsdom devolve tudo zero):
   *   limite x = 1000 - 300 - 12 = 688
   *   limite y = 600 - 48 - 12 = 540
   *   margem   = 12
   */
  function renderComPosicao(overrides?: { position?: { x: number; y: number } | null }) {
    const onPositionChange = vi.fn();

    // O container ref é criado por um componente real (e não por createRef
    // solto) para o boundsRef chegar preenchido no momento do arraste.
    const Wrapper = () => {
      const containerRef = useRef<HTMLDivElement | null>(null);
      return (
        <div data-testid="viewer-container" ref={containerRef}>
          <AnnotationToolbar
            settings={DEFAULT_ANNOTATION_SETTINGS}
            onChange={vi.fn()}
            onUndo={vi.fn()}
            onClear={vi.fn()}
            onExit={vi.fn()}
            position={overrides?.position ?? { x: 40, y: 30 }}
            onPositionChange={onPositionChange}
            boundsRef={containerRef}
          />
        </div>
      );
    };

    render(<Wrapper />);

    const container = screen.getByTestId('viewer-container');
    const toolbar = screen.getByRole('toolbar');
    const handle = screen.getByTestId('annotation-toolbar-drag-handle');
    vi.spyOn(container, 'getBoundingClientRect').mockReturnValue(rect(0, 0, 1000, 600));
    vi.spyOn(toolbar, 'getBoundingClientRect').mockReturnValue(rect(0, 0, 300, 48));
    vi.spyOn(handle, 'getBoundingClientRect').mockReturnValue(rect(0, 0, 24, 32));

    return { onPositionChange, container, toolbar, handle };
  }

  it('mantém o layout padrão (bottom-center) quando não há position', () => {
    render(
      <AnnotationToolbar
        settings={DEFAULT_ANNOTATION_SETTINGS}
        onChange={vi.fn()}
        onUndo={vi.fn()}
        onClear={vi.fn()}
        onExit={vi.fn()}
      />,
    );

    const toolbar = screen.getByRole('toolbar');
    expect(toolbar.className).toContain('bottom-3');
    expect(toolbar.className).toContain('left-1/2');
    expect(toolbar.className).toContain('-translate-x-1/2');
    // Sem posição não existe transform inline: o visual atual fica intacto.
    expect(toolbar.style.transform).toBe('');
  });

  it('aplica translate3d e as classes de canto quando há position', () => {
    renderComPosicao();
    const toolbar = screen.getByRole('toolbar');
    expect(toolbar.style.transform).toBe('translate3d(40px, 30px, 0)');
    expect(toolbar.className).toContain('left-0');
    expect(toolbar.className).toContain('top-0');
    expect(toolbar.className).not.toContain('bottom-3');
    expect(toolbar.className).not.toContain('-translate-x-1/2');
  });

  it('arrasta a alça em tempo real e limita a posição ao container do viewer', () => {
    const { onPositionChange, handle } = renderComPosicao();

    fireEvent.pointerDown(handle, { button: 0, pointerId: 1, clientX: 100, clientY: 100 });
    // Movimento pequeno: 40+10 = 50 e 30+20 = 50 (dentro dos limites).
    fireEvent.pointerMove(handle, { pointerId: 1, clientX: 110, clientY: 120 });
    vi.advanceTimersByTime(20);
    expect(onPositionChange).toHaveBeenLastCalledWith({ x: 50, y: 50 });

    // Movimento absurdo: precisa ser limitado a 688/540.
    fireEvent.pointerMove(handle, { pointerId: 1, clientX: 5000, clientY: 5000 });
    vi.advanceTimersByTime(20);
    expect(onPositionChange).toHaveBeenLastCalledWith({ x: 688, y: 540 });

    fireEvent.pointerUp(handle, { pointerId: 1, clientX: 5000, clientY: 5000 });

    const chamadas = onPositionChange.mock.calls.map(([p]) => p as { x: number; y: number });
    expect(chamadas.length).toBeGreaterThan(0);
    expect(chamadas).toContainEqual({ x: 50, y: 50 });
    // A última chamada (fim do gesto) é sempre o valor clampado.
    expect(chamadas[chamadas.length - 1]).toEqual({ x: 688, y: 540 });
    for (const p of chamadas) {
      expect(Number.isFinite(p.x) && Number.isFinite(p.y)).toBe(true);
    }
  });

  it('não propaga o pointerdown/move da alça para o canvas de anotação', () => {
    const onPositionChange = vi.fn();
    const onCanvasPointerDown = vi.fn();
    const onCanvasPointerMove = vi.fn();

    render(
      <div onPointerDown={onCanvasPointerDown} onPointerMove={onCanvasPointerMove}>
        <AnnotationToolbar
          settings={DEFAULT_ANNOTATION_SETTINGS}
          onChange={vi.fn()}
          onUndo={vi.fn()}
          onClear={vi.fn()}
          onExit={vi.fn()}
          position={{ x: 40, y: 30 }}
          onPositionChange={onPositionChange}
        />
      </div>,
    );

    const handle = screen.getByTestId('annotation-toolbar-drag-handle');
    fireEvent.pointerDown(handle, { button: 0, pointerId: 2, clientX: 10, clientY: 10 });
    fireEvent.pointerMove(handle, { pointerId: 2, clientX: 60, clientY: 60 });

    expect(onCanvasPointerDown).not.toHaveBeenCalled();
    expect(onCanvasPointerMove).not.toHaveBeenCalled();
  });

  it('duplo clique na alça restaura o layout padrão', () => {
    const { onPositionChange, handle } = renderComPosicao();
    fireEvent.doubleClick(handle);
    expect(onPositionChange).toHaveBeenCalledWith(null);
  });

  it('setas movem 8px, Shift move 32px e Home restaura o padrão', () => {
    const { onPositionChange, handle, toolbar } = renderComPosicao();

    fireEvent.keyDown(handle, { key: 'ArrowRight' });
    fireEvent.keyDown(handle, { key: 'ArrowDown' });
    // Um único frame aplica os dois passos (8px + 8px somados ao querido).
    vi.advanceTimersByTime(20);
    expect(onPositionChange).toHaveBeenCalledWith({ x: 48, y: 38 });

    // O componente é controlado: reaplicamos o resultado do passo anterior
    // (medida do rect muda junto com a posição) antes do próximo teste.
    vi.spyOn(toolbar, 'getBoundingClientRect').mockReturnValue(rect(48, 38, 300, 48));

    onPositionChange.mockClear();
    fireEvent.keyDown(handle, { key: 'ArrowRight', shiftKey: true });
    vi.advanceTimersByTime(20);
    expect(onPositionChange).toHaveBeenCalledWith({ x: 80, y: 38 });

    onPositionChange.mockClear();
    fireEvent.keyDown(handle, { key: 'Home' });
    expect(onPositionChange).toHaveBeenCalledWith(null);
  });

  it('aplica o clamp também no movimento por teclado', () => {
    // Já no limite direito/inferior: mais um passo não pode sair do container.
    const { onPositionChange, handle } = renderComPosicao({ position: { x: 688, y: 540 } });

    fireEvent.keyDown(handle, { key: 'ArrowRight' });
    fireEvent.keyDown(handle, { key: 'ArrowDown' });
    vi.advanceTimersByTime(20);
    expect(onPositionChange).toHaveBeenCalledWith({ x: 688, y: 540 });
  });

  it('degrada com segurança quando não há container/rect válido', () => {
    const onPositionChange = vi.fn();
    render(
      <AnnotationToolbar
        settings={DEFAULT_ANNOTATION_SETTINGS}
        onChange={vi.fn()}
        onUndo={vi.fn()}
        onClear={vi.fn()}
        onExit={vi.fn()}
        position={{ x: 40, y: 30 }}
        onPositionChange={onPositionChange}
      />,
    );

    const handle = screen.getByTestId('annotation-toolbar-drag-handle');
    expect(() => {
      fireEvent.pointerDown(handle, { button: 0, pointerId: 3, clientX: 10, clientY: 10 });
      fireEvent.pointerMove(handle, { pointerId: 3, clientX: 400, clientY: 400 });
      fireEvent.pointerUp(handle, { pointerId: 3, clientX: 400, clientY: 400 });
      fireEvent.keyDown(handle, { key: 'ArrowLeft' });
    }).not.toThrow();
    // Sem medida confiável não há movimento: a barra fica onde está.
    expect(onPositionChange).not.toHaveBeenCalled();
  });
});