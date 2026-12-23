import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, fireEvent, render, screen } from '@testing-library/react';
import { useRef, useState } from 'react';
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
  drawPreviewShape,
  hitTestAnnotation,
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


describe('hitTestAnnotation (borracha)', () => {
  const arrow = { tool: 'arrow' as const, points: [{ x: 0, y: 0 }, { x: 1, y: 1 }] };
  it('seta: acerta o segmento e erra longe dele', () => {
    expect(hitTestAnnotation(arrow, { x: 0.5, y: 0.5 }, 1)).toBe(true);
    expect(hitTestAnnotation(arrow, { x: 0.9, y: 0.1 }, 1)).toBe(false);
  });
  it('retângulo: dentro acerta; fora não', () => {
    const r = { tool: 'rect' as const, points: [{ x: 0.2, y: 0.2 }, { x: 0.6, y: 0.6 }] };
    expect(hitTestAnnotation(r, { x: 0.4, y: 0.4 }, 1)).toBe(true);
    expect(hitTestAnnotation(r, { x: 0.8, y: 0.8 }, 1)).toBe(false);
  });
  it('número: acerta perto do centro do selo', () => {
    const n = { tool: 'number' as const, points: [{ x: 0.5, y: 0.5 }, { x: 0.5, y: 0.5 }] };
    expect(hitTestAnnotation(n, { x: 0.51, y: 0.5 }, 1.5)).toBe(true);
    expect(hitTestAnnotation(n, { x: 0.9, y: 0.9 }, 1.5)).toBe(false);
  });
});

describe('AnnotationToolbar', () => {
  it('Refazer (canRedo) e Salvar captura ficam disponíveis na barra', () => {
    const onRedo = vi.fn();
    const onSave = vi.fn();
    const base = {
      settings: DEFAULT_ANNOTATION_SETTINGS,
      onChange: vi.fn(),
      onUndo: vi.fn(),
      onClear: vi.fn(),
      onExit: vi.fn(),
    };
    const { rerender } = render(
      <AnnotationToolbar {...base} onRedo={onRedo} canRedo={false} onSaveScreenshot={onSave} />,
    );
    const redo = screen.getByLabelText('Refazer') as HTMLButtonElement;
    expect(redo.disabled).toBe(true);
    fireEvent.click(screen.getByLabelText('Salvar captura'));
    expect(onSave).toHaveBeenCalledTimes(1);

    rerender(<AnnotationToolbar {...base} onRedo={onRedo} canRedo onSaveScreenshot={onSave} />);
    fireEvent.click(screen.getByLabelText('Refazer'));
    expect(onRedo).toHaveBeenCalledTimes(1);
  });

  it('mostra o botão do modo apresentação e dispara onTogglePresentation', () => {
    const onToggle = vi.fn();
    render(
      <AnnotationToolbar
        settings={DEFAULT_ANNOTATION_SETTINGS}
        onChange={vi.fn()}
        onUndo={vi.fn()}
        onClear={vi.fn()}
        onExit={vi.fn()}
        presentation={false}
        onTogglePresentation={onToggle}
      />,
    );
    fireEvent.click(screen.getByLabelText('Congelar imagem'));
    expect(onToggle).toHaveBeenCalledTimes(1);
  });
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

  it('atalhos: Ctrl+Shift+Z chama onRedo (não onUndo), [ ] trocam espessura e C cicla a cor', () => {
    const onUndo = vi.fn();
    const onRedo = vi.fn();
    const onChangeSettings = vi.fn();
    render(
      <AnnotationCanvas
        active
        settings={DEFAULT_ANNOTATION_SETTINGS}
        onCommit={vi.fn()}
        onUndo={onUndo}
        onRedo={onRedo}
        onExit={vi.fn()}
        onChangeSettings={onChangeSettings}
      />,
    );

    // Ctrl+Shift+Z e Ctrl+Y = refazer; NÃO podem cair no desfazer (Ctrl+Z).
    fireEvent.keyDown(window, { key: 'z', ctrlKey: true, shiftKey: true });
    expect(onRedo).toHaveBeenCalledTimes(1);
    expect(onUndo).not.toHaveBeenCalled();
    fireEvent.keyDown(window, { key: 'y', ctrlKey: true });
    expect(onRedo).toHaveBeenCalledTimes(2);
    expect(onUndo).not.toHaveBeenCalled();

    fireEvent.keyDown(window, { key: ']' });
    expect(onChangeSettings).toHaveBeenLastCalledWith({ ...DEFAULT_ANNOTATION_SETTINGS, width: 8 });
    fireEvent.keyDown(window, { key: '[' });
    expect(onChangeSettings).toHaveBeenLastCalledWith({ ...DEFAULT_ANNOTATION_SETTINGS, width: 3 });

    fireEvent.keyDown(window, { key: 'c' });
    expect(onChangeSettings).toHaveBeenLastCalledWith({ ...DEFAULT_ANNOTATION_SETTINGS, color: '#FFCC00' });
  });

  it('ferramenta Número: um clique emite ADD number com nextNumber (numeração automática)', () => {
    const onCommit = vi.fn();
    render(
      <AnnotationCanvas
        active
        settings={{ ...DEFAULT_ANNOTATION_SETTINGS, tool: 'number' }}
        nextNumber={3}
        onCommit={onCommit}
        onUndo={vi.fn()}
        onExit={vi.fn()}
      />,
    );
    const canvas = screen.getByTestId('annotation-canvas');
    vi.spyOn(canvas, 'getBoundingClientRect').mockReturnValue(rect(0, 0, 100, 100));
    fireEvent.pointerDown(canvas, { button: 0, clientX: 50, clientY: 25 });
    expect(onCommit).toHaveBeenCalledTimes(1);
    const cmd = onCommit.mock.calls[0][0];
    expect(cmd.op).toBe('add');
    expect(cmd.tool).toBe('number');
    expect(cmd.text).toBe('3');
    expect(cmd.points[0]).toEqual({ x: 0.5, y: 0.25 });
  });

  it('borracha: clique numa forma chama onErase com o id dela', () => {
    const onErase = vi.fn();
    const shape = {
      op: 'add' as const,
      id: 'shape-1',
      tool: 'arrow' as const,
      color: '#FF3B30',
      width: 5,
      ttlMs: 8000,
      points: [{ x: 0, y: 0 }, { x: 1, y: 1 }],
    };
    render(
      <AnnotationCanvas
        active
        settings={{ ...DEFAULT_ANNOTATION_SETTINGS, tool: 'eraser' }}
        shapes={[shape]}
        onErase={onErase}
        onCommit={vi.fn()}
        onUndo={vi.fn()}
        onExit={vi.fn()}
      />,
    );
    const canvas = screen.getByTestId('annotation-canvas');
    vi.spyOn(canvas, 'getBoundingClientRect').mockReturnValue(rect(0, 0, 100, 100));
    fireEvent.pointerDown(canvas, { button: 0, clientX: 50, clientY: 50 });
    expect(onErase).toHaveBeenCalledWith('shape-1');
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

  it('no traço livre usa os eventos COALESCED do pointermove (pontos intermediários)', () => {
    const onCommit = vi.fn();
    render(
      <AnnotationCanvas
        active
        settings={{ ...DEFAULT_ANNOTATION_SETTINGS, tool: 'freehand' }}
        onCommit={onCommit}
        onUndo={vi.fn()}
        onExit={vi.fn()}
      />,
    );
    const canvas = screen.getByTestId('annotation-canvas') as HTMLCanvasElement;
    vi.spyOn(canvas, 'getBoundingClientRect').mockReturnValue(rect(0, 0, 100, 100));
    // jsdom não implementa pointer capture.
    (canvas as unknown as { setPointerCapture: unknown }).setPointerCapture = vi.fn();
    (canvas as unknown as { releasePointerCapture: unknown }).releasePointerCapture = vi.fn();
    (canvas as unknown as { hasPointerCapture: unknown }).hasPointerCapture = vi.fn(() => false);

    fireEvent.pointerDown(canvas, { button: 0, clientX: 0, clientY: 0 });

    const move = new MouseEvent('pointermove', {
      bubbles: true,
      cancelable: true,
      clientX: 80,
      clientY: 80,
    });
    Object.defineProperty(move, 'getCoalescedEvents', {
      value: () => [
        { clientX: 20, clientY: 20 },
        { clientX: 50, clientY: 50 },
        { clientX: 80, clientY: 80 },
      ],
    });
    fireEvent(canvas, move);

    fireEvent.pointerUp(canvas, { button: 0, clientX: 80, clientY: 80 });
    expect(onCommit).toHaveBeenCalledTimes(1);
    const cmd = onCommit.mock.calls[0][0];
    expect(cmd.op).toBe('add');
    expect(cmd.tool).toBe('freehand');
    // Antes só o último ponto (80) entrava; com coalesced os intermediários
    // (20 e 50) também entram — é o que deixa o traço fiel em movimento rápido.
    expect(cmd.points.map((p: { x: number }) => Math.round(p.x * 100))).toEqual([0, 20, 50, 80]);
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
    expect(toolbar.style.transform).toMatch(/^translate3d\(40px, 30px, 0(?:px)?\)$/);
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
    const { onPositionChange, handle } = renderComPosicao();

    fireEvent.keyDown(handle, { key: 'ArrowRight' });
    fireEvent.keyDown(handle, { key: 'ArrowDown' });
    // Um único frame aplica os dois passos (8px + 8px somados ao querido).
    vi.advanceTimersByTime(20);
    expect(onPositionChange).toHaveBeenCalledWith({ x: 48, y: 38 });

    // Este harness é ESTÁTICO: o `position` continua {40,30} porque o teste não
    // re-renderiza com o valor devolvido. O acumulador de teclado zera junto com
    // a entrega do frame, então o Shift+seta conta a partir de {40,30} -> 72.
    // (Antes o acumulador persistia e somava o histórico: o valor 80 aqui era o
    // próprio bug de aceleração, não o comportamento desejado.)
    onPositionChange.mockClear();
    fireEvent.keyDown(handle, { key: 'ArrowRight', shiftKey: true });
    vi.advanceTimersByTime(20);
    expect(onPositionChange).toHaveBeenCalledWith({ x: 72, y: 30 });

    onPositionChange.mockClear();
    fireEvent.keyDown(handle, { key: 'Home' });
    expect(onPositionChange).toHaveBeenCalledWith(null);
  });

  it('cada seta soma exatamente 8px — o acumulador de teclado não pode persistir', () => {
    // Regressão (achado na auditoria): o acumulador keyStepRef só era zerado por
    // gestos de PONTEIRO. Como o componente é controlado e a base é remedida a
    // cada render, somar o histórico sobre a base nova fazia a barra ACELERAR:
    // 4 setas moviam 80px em vez de 32px. Este teste trava o passo constante.
    vi.useFakeTimers();
    const onPositionChange = vi.fn();

    const Wrapper = () => {
      const cref = useRef<HTMLDivElement | null>(null);
      const [pos, setPos] = useState<{ x: number; y: number } | null>({ x: 100, y: 100 });
      return (
        <div data-testid="kb-container" ref={cref}>
          <AnnotationToolbar
            settings={DEFAULT_ANNOTATION_SETTINGS}
            onChange={vi.fn()}
            onUndo={vi.fn()}
            onClear={vi.fn()}
            onExit={vi.fn()}
            position={pos}
            onPositionChange={(p) => {
              onPositionChange(p);
              setPos(p);
            }}
            boundsRef={cref}
          />
        </div>
      );
    };

    render(<Wrapper />);
    const container = screen.getByTestId('kb-container');
    const toolbar = screen.getByRole('toolbar');
    const handle = screen.getByTestId('annotation-toolbar-drag-handle');

    vi.spyOn(container, 'getBoundingClientRect').mockReturnValue(rect(0, 0, 1000, 600));
    let x = 100;
    vi.spyOn(toolbar, 'getBoundingClientRect').mockImplementation(() => rect(x, 100, 300, 48));
    vi.spyOn(handle, 'getBoundingClientRect').mockReturnValue(rect(100, 100, 24, 32));

    const xs: number[] = [];
    for (let i = 0; i < 4; i++) {
      fireEvent.keyDown(handle, { key: 'ArrowRight' });
      act(() => {
        vi.advanceTimersByTime(20);
      });
      const m = toolbar.style.transform.match(/translate3d\((-?[\d.]+)px/);
      x = m ? Number(m[1]) : x;
      xs.push(x);
      vi.spyOn(toolbar, 'getBoundingClientRect').mockImplementation(() => rect(x, 100, 300, 48));
    }

    // Passo CONSTANTE de 8px (e não 8, 16, 24, 32 acumulados).
    expect(xs).toEqual([108, 116, 124, 132]);
    vi.useRealTimers();
  });

  it('aplica o clamp no teclado sem notificar quando já está no limite', () => {
    // Já no limite direito/inferior: mais um passo não pode sair do container —
    // e também NÃO deve notificar o pai, porque não houve movimento efetivo
    // (antes o epsilon era checado depois do agendamento e o pai era chamado
    // à toa, gravando a mesma posição no storage a cada seta).
    const { onPositionChange, handle } = renderComPosicao({ position: { x: 688, y: 540 } });

    fireEvent.keyDown(handle, { key: 'ArrowRight' });
    fireEvent.keyDown(handle, { key: 'ArrowDown' });
    vi.advanceTimersByTime(20);
    expect(onPositionChange).not.toHaveBeenCalled();
  });

  it('não fica presa no limite: depois de clampar, volta a mover na direção oposta', () => {
    // Histerese de clamp: a base do gesto PRECISA acompanhar o limite. Sem o
    // rebase, o excedente jogado fora era perdido e a barra não voltava.
    const { onPositionChange, handle } = renderComPosicao({ position: { x: 688, y: 540 } });

    fireEvent.keyDown(handle, { key: 'ArrowLeft' });
    vi.advanceTimersByTime(20);
    expect(onPositionChange).toHaveBeenCalledWith({ x: 680, y: 540 });
  });

  it('ao arrastar até o limite e voltar o ponteiro, a barra acompanha de volta', () => {
    const { onPositionChange, handle } = renderComPosicao();

    fireEvent.pointerDown(handle, { button: 0, pointerId: 9, clientX: 100, clientY: 100 });
    // Vai MUITO além do limite: clampa em 688/540.
    fireEvent.pointerMove(handle, { pointerId: 9, clientX: 9000, clientY: 9000 });
    vi.advanceTimersByTime(20);
    expect(onPositionChange).toHaveBeenLastCalledWith({ x: 688, y: 540 });

    // Volta o ponteiro 200px: a barra tem de voltar 200px (antes ficava parada).
    fireEvent.pointerMove(handle, { pointerId: 9, clientX: 8800, clientY: 8800 });
    vi.advanceTimersByTime(20);
    expect(onPositionChange).toHaveBeenLastCalledWith({ x: 488, y: 340 });

    fireEvent.pointerUp(handle, { pointerId: 9, clientX: 8800, clientY: 8800 });
  });

  it('pointercancel REVERTE a posição em vez de gravar o movimento abortado', () => {
    const { onPositionChange, handle } = renderComPosicao();
    onPositionChange.mockClear();

    fireEvent.pointerDown(handle, { button: 0, pointerId: 11, clientX: 100, clientY: 100 });
    fireEvent.pointerMove(handle, { pointerId: 11, clientX: 300, clientY: 220 });
    vi.advanceTimersByTime(20);
    expect(onPositionChange).toHaveBeenLastCalledWith({ x: 240, y: 150 });

    // Gesto abortado pelo SO (scroll no touch, troca de app): volta para a base.
    fireEvent.pointerCancel(handle, { pointerId: 11 });
    expect(onPositionChange).toHaveBeenLastCalledWith({ x: 40, y: 30 });
    // E não grava o movimento intermediário como se fosse escolha do operador.
    expect(onPositionChange.mock.calls.at(-1)?.[0]).toEqual({ x: 40, y: 30 });
  });

  it('não fica "grudada" no cursor se o pointerup não chegar à alça', () => {
    const { onPositionChange, handle } = renderComPosicao();
    onPositionChange.mockClear();

    fireEvent.pointerDown(handle, { button: 0, pointerId: 13, clientX: 100, clientY: 100 });
    // O up acontece FORA da alça (só o window recebe) — antes o estado dragging
    // ficava preso e a barra seguia o mouse em qualquer hover, sem botão.
    fireEvent.pointerUp(window, { pointerId: 13, clientX: 300, clientY: 220 });

    onPositionChange.mockClear();
    // Um hover posterior NÃO pode mover a barra.
    fireEvent.pointerMove(handle, { pointerId: 13, clientX: 500, clientY: 400 });
    vi.advanceTimersByTime(20);
    expect(onPositionChange).not.toHaveBeenCalled();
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

/**
 * REGRESSÃO (achado na auditoria adversarial): a alça de arraste focada "roubava"
 * os atalhos globais do canvas de anotação.
 *
 * O AnnotationCanvas registra keydown em WINDOW com capture=true, então ele roda
 * ANTES de qualquer handler do elemento focado — o stopPropagation da alça não
 * tem como impedi-lo. Sem a guarda, com a alça focada:
 *   · digitar "3" trocava a ferramenta para retângulo;
 *   · Escape saía do modo anotação e desmontava a barra no meio do uso.
 * A guarda ignora os atalhos globais quando o foco está na alça.
 */
describe('AnnotationCanvas — atalhos não são roubados com a alça focada', () => {
  function renderComAlca() {
    const onExit = vi.fn();
    const onChangeSettings = vi.fn();
    const container = document.createElement('div');
    document.body.appendChild(container);

    render(
      <>
        <AnnotationCanvas
          active
          settings={DEFAULT_ANNOTATION_SETTINGS}
          onCommit={vi.fn()}
          onUndo={vi.fn()}
          onExit={onExit}
          onChangeSettings={onChangeSettings}
        />
        <AnnotationToolbar
          settings={DEFAULT_ANNOTATION_SETTINGS}
          onChange={onChangeSettings}
          onUndo={vi.fn()}
          onClear={vi.fn()}
          onExit={onExit}
          position={{ x: 40, y: 30 }}
          onPositionChange={vi.fn()}
        />
      </>,
    );

    const handle = screen.getByTestId('annotation-toolbar-drag-handle');
    handle.focus();
    return { handle, onExit, onChangeSettings };
  }

  it('não troca de ferramenta quando a tecla numérica é digitada com a alça focada', () => {
    const { handle, onChangeSettings } = renderComAlca();
    expect(document.activeElement).toBe(handle);

    fireEvent.keyDown(handle, { key: '3' });
    expect(onChangeSettings).not.toHaveBeenCalled();
  });

  it('não sai do modo anotação com Escape quando a alça está focada', () => {
    const { handle, onExit } = renderComAlca();

    fireEvent.keyDown(handle, { key: 'Escape' });
    expect(onExit).not.toHaveBeenCalled();
  });

  it('continua funcionando normalmente quando o foco NÃO está na alça', () => {
    // Garante que a guarda não desativou os atalhos de forma geral.
    const onExit = vi.fn();
    const onChangeSettings = vi.fn();
    render(
      <AnnotationCanvas
        active
        settings={DEFAULT_ANNOTATION_SETTINGS}
        onCommit={vi.fn()}
        onUndo={vi.fn()}
        onExit={onExit}
        onChangeSettings={onChangeSettings}
      />,
    );

    fireEvent.keyDown(window, { key: '3' });
    expect(onChangeSettings).toHaveBeenCalledWith({
      ...DEFAULT_ANNOTATION_SETTINGS,
      tool: 'rect',
    });

    fireEvent.keyDown(window, { key: 'Escape' });
    expect(onExit).toHaveBeenCalledTimes(1);
  });
});


/**
 * REGRESSÃO — geometria da ponta da SETA (reclamação do operador: "a sombra da
 * seta está estranha, muito grande e desproporcional").
 *
 * A causa era dupla, e as duas estão travadas aqui:
 *  1) headHalfW tinha piso fixo de 9px -> em traço fino a cabeça saía mais LARGA
 *     (18px) que LONGA (16px), ou seja, achatada;
 *  2) o triângulo era preenchido E contornado com o mesmo passWidth — e como a
 *     passada do halo usa strokeWidth+3, o contorno inflava a cabeça em ~33-38%
 *     e o lineJoin 'round' arredondava as pontas. Era essa a "sombra" grande.
 *
 * O agente desenha a seta no frame remoto; aqui garantimos que o PREVIEW local
 * (drawPreviewShape) tem proporção sadia e não contorna a cabeça.
 */
describe('drawPreviewShape — ponta da seta', () => {
  /** Contexto 2D falso que registra as operações de desenho. */
  function fakeCtx() {
    const ops: { op: string; args: number[] }[] = [];
    const state = { strokeStyle: '', fillStyle: '', lineWidth: 0, globalAlpha: 1, lineCap: '', lineJoin: '' };
    const ctx = {
      save: () => ops.push({ op: 'save', args: [] }),
      restore: () => ops.push({ op: 'restore', args: [] }),
      beginPath: () => ops.push({ op: 'beginPath', args: [] }),
      closePath: () => ops.push({ op: 'closePath', args: [] }),
      moveTo: (...a: number[]) => ops.push({ op: 'moveTo', args: a }),
      lineTo: (...a: number[]) => ops.push({ op: 'lineTo', args: a }),
      stroke: () => ops.push({ op: 'stroke', args: [state.lineWidth] }),
      fill: () => ops.push({ op: 'fill', args: [state.lineWidth] }),
      strokeRect: (...a: number[]) => ops.push({ op: 'strokeRect', args: a }),
      ellipse: (...a: number[]) => ops.push({ op: 'ellipse', args: a }),
    } as unknown as CanvasRenderingContext2D;
    return { ctx, ops, state };
  }

  /**
   * Reconstrói a geometria da cabeça a partir das chamadas registradas.
   *
   * IMPORTANTE: drawPreviewShape desenha DUAS passadas (halo e cor), então
   * existem DOIS triângulos nos ops. A geometria de verdade é a da ÚLTIMA
   * passada (a colorida) — usar a primeira mediria o halo, que é
   * propositalmente maior (strokeWidth+3).
   */
  function headPoints(ops: { op: string; args: number[] }[]) {
    let idx = -1;
    for (let i = ops.length - 1; i >= 0; i--) {
      if (ops[i].op === 'closePath') { idx = i; break; }
    }
    if (idx < 0) return null;
    let start = idx;
    while (start >= 0 && ops[start].op !== 'beginPath') start--;
    const pts = ops.slice(start + 1, idx).filter((o) => o.op === 'moveTo' || o.op === 'lineTo');
    return pts.map((o) => ({ x: o.args[0], y: o.args[1] }));
  }

  it('mantém a cabeça mais LONGA que larga e proporcional em todas as espessuras', () => {
    for (const width of [3, 5, 8]) {
      const { ctx, ops } = fakeCtx();
      // Seta horizontal de 400px (o comprimento não deve achatar a cabeça).
      drawPreviewShape(ctx, 800, 400, 'arrow', '#FF3B30', width, [
        { x: 0.1, y: 0.5 },
        { x: 0.6, y: 0.5 },
      ]);

      const pts = headPoints(ops);
      expect(pts, `esperava um triangulo preenchido para width=${width}`).not.toBeNull();
      const [tip, a, b] = pts as { x: number; y: number }[];
      const headLen = Math.hypot(tip.x - (a.x + b.x) / 2, tip.y - (a.y + b.y) / 2);
      const headW = Math.hypot(a.x - b.x, a.y - b.y);

      // Comprimento > largura: a cabeça não pode ser "achatada".
      expect(headLen).toBeGreaterThan(headW);
      // Proporção estável (~1.6:1), sem deformar com a espessura.
      expect(headLen / headW).toBeCloseTo(1.6, 1);
      // Escala com a espessura: traço grosso -> cabeça maior (mas proporcional).
      expect(headLen).toBeGreaterThanOrEqual(width * 4.5);
    }
  });

  it('não contorna o triângulo da cabeça (o contorno do halo inflava a ponta)', () => {
    const { ctx, ops } = fakeCtx();
    drawPreviewShape(ctx, 800, 400, 'arrow', '#FF3B30', 5, [
      { x: 0.1, y: 0.5 },
      { x: 0.6, y: 0.5 },
    ]);

    // Na ÚLTIMA passada (a colorida), a cabeça termina em fill e nenhum stroke
    // acontece depois do triângulo — era o contorno do triângulo que inflava a
    // ponta em ~33-38% (o halo da passada anterior é esperado, não conta).
    let closeIdx = -1;
    for (let i = ops.length - 1; i >= 0; i--) {
      if (ops[i].op === 'closePath') { closeIdx = i; break; }
    }
    expect(closeIdx).toBeGreaterThan(-1);
    const fillIdx = ops.findIndex((o, i) => i > closeIdx && o.op === 'fill');
    expect(fillIdx).toBeGreaterThan(closeIdx);
    const afterHead = ops.slice(closeIdx + 1);
    expect(afterHead.some((o) => o.op === 'stroke')).toBe(false);
  });

  it('num traço curto a cabeça encolhe junto em vez de dominar a seta', () => {
    const { ctx, ops } = fakeCtx();
    // Seta de 24px: a cabeça não pode ocupar o traço inteiro de forma achatada.
    drawPreviewShape(ctx, 800, 400, 'arrow', '#FF3B30', 5, [
      { x: 0.5, y: 0.5 },
      { x: 0.53, y: 0.5 },
    ]);

    const pts = headPoints(ops);
    expect(pts).not.toBeNull();
    const [tip, a, b] = pts as { x: number; y: number }[];
    const headLen = Math.hypot(tip.x - (a.x + b.x) / 2, tip.y - (a.y + b.y) / 2);
    // O comprimento da seta é 0.03*800 = 24px; a cabeça não pode passar disso.
    expect(headLen).toBeLessThanOrEqual(24);
  });
});
