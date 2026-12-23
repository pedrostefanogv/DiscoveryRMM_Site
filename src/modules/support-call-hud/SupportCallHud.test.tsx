import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, fireEvent, render, screen } from '@testing-library/react';
import { useRef } from 'react';
import SupportCallHud from './SupportCallHud';
import {
  SUPPORT_CALL_HUD_STORAGE_KEY,
  readStoredHudPosition,
} from './hudPosition';
import type {
  SupportCallHudFeed,
  SupportCallHudProps,
  SupportCallHudStatus,
} from './types';

function rect(width: number, height: number): DOMRect {
  return {
    x: 0,
    y: 0,
    left: 0,
    top: 0,
    right: width,
    bottom: height,
    width,
    height,
    toJSON: () => ({}),
  } as DOMRect;
}

const primaryStream = { id: 'video-pessoa-atendida' } as unknown as MediaStream;
const guestStream = { id: 'video-convidado' } as unknown as MediaStream;

const PRIMARY_FEED: SupportCallHudFeed = {
  id: 'pessoa-atendida',
  label: 'Pessoa atendida',
  stream: primaryStream,
};
const GUEST_FEED: SupportCallHudFeed = {
  id: 'convidado-1',
  label: 'Carlos — Apoio',
  stream: guestStream,
};

type HarnessProps = Omit<SupportCallHudProps, 'boundsRef' | 'primaryVideo'> & {
  primaryVideo?: SupportCallHudFeed;
};

function Harness({ primaryVideo = PRIMARY_FEED, ...props }: HarnessProps) {
  const boundsRef = useRef<HTMLDivElement | null>(null);
  return (
    <div data-testid="hud-bounds" ref={boundsRef}>
      <SupportCallHud boundsRef={boundsRef} primaryVideo={primaryVideo} {...props} />
    </div>
  );
}

let containerSize: { width: number; height: number };
let hudSize: { width: number; height: number };

function setContainerSize(width: number, height: number) {
  containerSize = { width, height };
}

function setHudSize(width: number, height: number) {
  hudSize = { width, height };
}

function dispatchResize() {
  act(() => {
    window.dispatchEvent(new Event('resize'));
  });
}

function transformOf(element: HTMLElement): string {
  // O jsdom 31 (CSSOM) serializa o zero do eixo Z como 0px; mantém a asserção estável.
  return element.style.transform.replace(/, 0px\)$/, ', 0)');
}

beforeEach(() => {
  localStorage.clear();
  containerSize = { width: 1000, height: 600 };
  hudSize = { width: 320, height: 260 };

  // jsdom não mede layout: estes rects são a fonte de verdade dos testes.
  vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function (
    this: HTMLElement,
  ) {
    if (this.dataset.testid === 'hud-bounds') return rect(containerSize.width, containerSize.height);
    if (this.dataset.testid === 'support-call-hud') return rect(hudSize.width, hudSize.height);
    return rect(0, 0);
  });
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  localStorage.clear();
});

describe('SupportCallHud — posição, layout e persistência', () => {
  it('nasce no canto superior direito, visível depois de medir o contêiner', () => {
    render(<Harness />);
    const hud = screen.getByTestId('support-call-hud');
    expect(hud.getAttribute('aria-label')).toBe('HUD da chamada de suporte');
    expect(transformOf(hud)).toBe('translate3d(668px, 12px, 0)');
    expect(hud.style.visibility).toBe('visible');
  });

  it('restaura a preferência local e a limita ao contêiner atual', () => {
    localStorage.setItem(SUPPORT_CALL_HUD_STORAGE_KEY, JSON.stringify({ x: 120, y: 90 }));
    const { unmount } = render(<Harness />);
    expect(transformOf(screen.getByTestId('support-call-hud'))).toBe(
      'translate3d(120px, 90px, 0)',
    );
    unmount();

    localStorage.setItem(SUPPORT_CALL_HUD_STORAGE_KEY, JSON.stringify({ x: 5000, y: 5000 }));
    render(<Harness />);
    // Limites do contêiner 1000x600: 668 / 328.
    expect(transformOf(screen.getByTestId('support-call-hud'))).toBe(
      'translate3d(668px, 328px, 0)',
    );
  });

  it('acompanha o resize sem prender a preferência original no canto pequeno', () => {
    localStorage.setItem(SUPPORT_CALL_HUD_STORAGE_KEY, JSON.stringify({ x: 500, y: 200 }));
    render(<Harness />);
    const hud = screen.getByTestId('support-call-hud');
    expect(transformOf(hud)).toBe('translate3d(500px, 200px, 0)');

    setContainerSize(400, 300);
    dispatchResize();
    // 400-320-12=68; 300-260-12=28.
    expect(transformOf(hud)).toBe('translate3d(68px, 28px, 0)');

    setContainerSize(1000, 600);
    dispatchResize();
    // Parte da preferência ORIGINAL (500,200), não do último valor clampado.
    expect(transformOf(hud)).toBe('translate3d(500px, 200px, 0)');
  });

  it('mantém o HUD no canto padrão quando o contêiner cresce e não há preferência', () => {
    render(<Harness />);
    const hud = screen.getByTestId('support-call-hud');
    expect(transformOf(hud)).toBe('translate3d(668px, 12px, 0)');

    setContainerSize(800, 500);
    dispatchResize();
    expect(transformOf(hud)).toBe('translate3d(468px, 12px, 0)');
  });

  it('reclampa quando o HUD cresce (mini-grade), sem perder a posição desejada', () => {
    let observerCallback: ResizeObserverCallback | null = null;
    vi.stubGlobal(
      'ResizeObserver',
      class {
        constructor(callback: ResizeObserverCallback) {
          observerCallback = callback;
        }
        observe = vi.fn();
        unobserve = vi.fn();
        disconnect = vi.fn();
      },
    );

    localStorage.setItem(SUPPORT_CALL_HUD_STORAGE_KEY, JSON.stringify({ x: 500, y: 200 }));
    render(<Harness guestVideos={[GUEST_FEED]} />);
    const hud = screen.getByTestId('support-call-hud');
    expect(transformOf(hud)).toBe('translate3d(500px, 200px, 0)');

    fireEvent.click(screen.getByTestId('support-call-hud-guests-toggle'));
    setHudSize(320, 400);
    act(() => observerCallback?.([], {} as ResizeObserver));
    // O HUD maior passou dos 600px do contêiner: 600-400-12=188.
    expect(transformOf(hud)).toBe('translate3d(500px, 188px, 0)');

    setHudSize(320, 260);
    act(() => observerCallback?.([], {} as ResizeObserver));
    // A posição desejada (500,200) sobreviveu ao crescimento temporário.
    expect(transformOf(hud)).toBe('translate3d(500px, 200px, 0)');
  });
});

describe('SupportCallHud — arraste por Pointer Capture', () => {
  function installPointerCapture(handle: HTMLElement) {
    const setPointerCapture = vi.fn();
    const releasePointerCapture = vi.fn();
    const hasPointerCapture = vi.fn(() => true);
    Object.defineProperties(handle, {
      setPointerCapture: { value: setPointerCapture, configurable: true },
      releasePointerCapture: { value: releasePointerCapture, configurable: true },
      hasPointerCapture: { value: hasPointerCapture, configurable: true },
    });
    return { setPointerCapture, releasePointerCapture };
  }

  beforeEach(() => {
    vi.useFakeTimers();
    localStorage.setItem(SUPPORT_CALL_HUD_STORAGE_KEY, JSON.stringify({ x: 100, y: 100 }));
  });

  it('arrasta em tempo real, clampa e persiste só no fim do gesto', () => {
    render(<Harness />);
    const hud = screen.getByTestId('support-call-hud');
    const handle = screen.getByTestId('support-call-hud-drag-handle');
    const capture = installPointerCapture(handle);

    fireEvent.pointerDown(handle, { button: 0, pointerId: 7, clientX: 100, clientY: 100 });
    expect(capture.setPointerCapture).toHaveBeenCalledWith(7);
    expect(hud.dataset.dragging).toBe('true');

    fireEvent.pointerMove(handle, { pointerId: 7, clientX: 120, clientY: 130 });
    act(() => vi.advanceTimersByTime(20));
    expect(transformOf(hud)).toBe('translate3d(120px, 130px, 0)');
    // O arraste ainda não terminou: a preferência persistida segue sendo a antiga.
    expect(readStoredHudPosition()).toEqual({ x: 100, y: 100 });

    fireEvent.pointerMove(handle, { pointerId: 7, clientX: 5000, clientY: 5000 });
    act(() => vi.advanceTimersByTime(20));
    expect(transformOf(hud)).toBe('translate3d(668px, 328px, 0)');

    fireEvent.pointerUp(handle, { pointerId: 7, clientX: 5000, clientY: 5000 });
    expect(capture.releasePointerCapture).toHaveBeenCalledWith(7);
    expect(hud.dataset.dragging).toBeUndefined();
    expect(readStoredHudPosition()).toEqual({ x: 668, y: 328 });
  });

  it('não fica preso no limite: voltar o ponteiro move de volta na hora', () => {
    render(<Harness />);
    const hud = screen.getByTestId('support-call-hud');
    const handle = screen.getByTestId('support-call-hud-drag-handle');
    installPointerCapture(handle);

    fireEvent.pointerDown(handle, { button: 0, pointerId: 9, clientX: 100, clientY: 100 });
    fireEvent.pointerMove(handle, { pointerId: 9, clientX: 9000, clientY: 9000 });
    act(() => vi.advanceTimersByTime(20));
    expect(transformOf(hud)).toBe('translate3d(668px, 328px, 0)');

    fireEvent.pointerMove(handle, { pointerId: 9, clientX: 8800, clientY: 8800 });
    act(() => vi.advanceTimersByTime(20));
    expect(transformOf(hud)).toBe('translate3d(468px, 128px, 0)');

    fireEvent.pointerUp(handle, { pointerId: 9, clientX: 8800, clientY: 8800 });
  });

  it('pointercancel reverte o gesto e não grava movimento abortado', () => {
    render(<Harness />);
    const hud = screen.getByTestId('support-call-hud');
    const handle = screen.getByTestId('support-call-hud-drag-handle');
    installPointerCapture(handle);

    fireEvent.pointerDown(handle, { button: 0, pointerId: 11, clientX: 100, clientY: 100 });
    fireEvent.pointerMove(handle, { pointerId: 11, clientX: 300, clientY: 220 });
    act(() => vi.advanceTimersByTime(20));
    expect(transformOf(hud)).toBe('translate3d(300px, 220px, 0)');

    fireEvent.pointerCancel(handle, { pointerId: 11 });
    expect(transformOf(hud)).toBe('translate3d(100px, 100px, 0)');
    expect(readStoredHudPosition()).toEqual({ x: 100, y: 100 });
  });

  it('encerra com pointerup fora da alça e não segue o mouse depois', () => {
    render(<Harness />);
    const hud = screen.getByTestId('support-call-hud');
    const handle = screen.getByTestId('support-call-hud-drag-handle');
    installPointerCapture(handle);

    fireEvent.pointerDown(handle, { button: 0, pointerId: 13, clientX: 100, clientY: 100 });
    fireEvent.pointerMove(handle, { pointerId: 13, clientX: 120, clientY: 130 });
    act(() => vi.advanceTimersByTime(20));
    fireEvent.pointerUp(window, { pointerId: 13, clientX: 120, clientY: 130 });
    expect(transformOf(hud)).toBe('translate3d(120px, 130px, 0)');
    expect(readStoredHudPosition()).toEqual({ x: 120, y: 130 });

    fireEvent.pointerMove(handle, { pointerId: 13, clientX: 500, clientY: 400 });
    act(() => vi.advanceTimersByTime(20));
    expect(transformOf(hud)).toBe('translate3d(120px, 130px, 0)');
  });

  it('um clique sem movimento não vira preferência customizada', () => {
    localStorage.clear();
    render(<Harness />);
    const handle = screen.getByTestId('support-call-hud-drag-handle');
    fireEvent.pointerDown(handle, { button: 0, pointerId: 3, clientX: 50, clientY: 50 });
    fireEvent.pointerUp(handle, { pointerId: 3, clientX: 50, clientY: 50 });
    expect(readStoredHudPosition()).toBeNull();
    expect(transformOf(screen.getByTestId('support-call-hud'))).toBe(
      'translate3d(668px, 12px, 0)',
    );
  });
});

describe('SupportCallHud — teclado e isolamento de eventos', () => {
  it('setas movem 8px, Shift move 32px e Home restaura o padrão', () => {
    localStorage.setItem(SUPPORT_CALL_HUD_STORAGE_KEY, JSON.stringify({ x: 100, y: 100 }));
    render(<Harness />);
    const hud = screen.getByTestId('support-call-hud');
    const handle = screen.getByTestId('support-call-hud-drag-handle');

    fireEvent.keyDown(handle, { key: 'ArrowRight' });
    expect(transformOf(hud)).toBe('translate3d(108px, 100px, 0)');
    fireEvent.keyDown(handle, { key: 'ArrowDown', shiftKey: true });
    expect(transformOf(hud)).toBe('translate3d(108px, 132px, 0)');
    expect(readStoredHudPosition()).toEqual({ x: 108, y: 132 });

    fireEvent.keyDown(handle, { key: 'Home' });
    expect(transformOf(hud)).toBe('translate3d(668px, 12px, 0)');
    expect(readStoredHudPosition()).toBeNull();
  });

  it('duplo clique na alça restaura o padrão e limpa a preferência', () => {
    localStorage.setItem(SUPPORT_CALL_HUD_STORAGE_KEY, JSON.stringify({ x: 250, y: 150 }));
    render(<Harness />);
    const hud = screen.getByTestId('support-call-hud');
    expect(transformOf(hud)).toBe('translate3d(250px, 150px, 0)');
    fireEvent.doubleClick(screen.getByTestId('support-call-hud-drag-handle'));
    expect(transformOf(hud)).toBe('translate3d(668px, 12px, 0)');
    expect(readStoredHudPosition()).toBeNull();
  });

  it('não regrava/notifica quando a seta só encontra o limite', () => {
    localStorage.setItem(SUPPORT_CALL_HUD_STORAGE_KEY, JSON.stringify({ x: 668, y: 328 }));
    render(<Harness />);
    const handle = screen.getByTestId('support-call-hud-drag-handle');
    const setItem = vi.spyOn(Storage.prototype, 'setItem');
    fireEvent.keyDown(handle, { key: 'ArrowRight' });
    fireEvent.keyDown(handle, { key: 'ArrowDown' });
    expect(setItem).not.toHaveBeenCalled();
    expect(transformOf(screen.getByTestId('support-call-hud'))).toBe(
      'translate3d(668px, 328px, 0)',
    );
  });

  it('a alça descreve seus atalhos e não deixa ponteiro/teclado vazarem para o viewer', () => {
    const onPointerDown = vi.fn();
    const onPointerMove = vi.fn();
    const onKeyDown = vi.fn();
    render(
      <div onPointerDown={onPointerDown} onPointerMove={onPointerMove} onKeyDown={onKeyDown}>
        <Harness controls={<button type="button">Silenciar microfone</button>} />
      </div>,
    );
    const handle = screen.getByTestId('support-call-hud-drag-handle');
    expect(handle.getAttribute('aria-label')).toContain('Arrastar HUD da chamada');
    const describedBy = handle.getAttribute('aria-describedby');
    expect(describedBy).toBeTruthy();
    expect(document.getElementById(describedBy ?? '')?.textContent).toContain('Use as setas');

    fireEvent.pointerDown(handle, { button: 0, pointerId: 2, clientX: 10, clientY: 10 });
    fireEvent.pointerMove(handle, { pointerId: 2, clientX: 60, clientY: 60 });
    fireEvent.pointerCancel(handle, { pointerId: 2 });
    fireEvent.keyDown(handle, { key: 'ArrowRight' });
    fireEvent.keyDown(screen.getByRole('button', { name: 'Silenciar microfone' }), {
      key: 'Escape',
    });

    expect(onPointerDown).not.toHaveBeenCalled();
    expect(onPointerMove).not.toHaveBeenCalled();
    expect(onKeyDown).not.toHaveBeenCalled();
  });
});

describe('SupportCallHud — vídeos, estado e controles', () => {
  it('mostra vídeo mudo, status e controles fornecidos pelo consumidor', () => {
    render(<Harness controls={<button type="button">Encerrar chamada</button>} />);
    const primary = screen.getByLabelText('Vídeo de Pessoa atendida') as HTMLVideoElement;
    expect(primary.srcObject).toBe(primaryStream);
    expect(primary.muted).toBe(true);
    expect(primary.autoplay).toBe(true);
    expect(primary.getAttribute('playsinline')).not.toBeNull();
    expect(screen.getByTestId('support-call-hud-status').textContent).toContain('Conectado');
    expect(screen.getByTestId('support-call-hud-controls').textContent).toContain('Encerrar chamada');
  });

  it('respeita muted=false quando explicitamente pedido, mantendo o padrão mudo', () => {
    const { rerender } = render(<Harness muted={false} />);
    expect((screen.getByLabelText('Vídeo de Pessoa atendida') as HTMLVideoElement).muted).toBe(false);
    rerender(<Harness />);
    expect((screen.getByLabelText('Vídeo de Pessoa atendida') as HTMLVideoElement).muted).toBe(true);
  });

  it('abre a mini-grade de convidados dentro do mesmo HUD, não em cards soltos', () => {
    render(<Harness guestVideos={[GUEST_FEED]} />);
    const toggle = screen.getByTestId('support-call-hud-guests-toggle');
    expect(toggle.textContent).toContain('Convidados (1)');
    expect(toggle.getAttribute('aria-expanded')).toBe('false');
    expect(screen.queryByLabelText('Vídeo de Carlos — Apoio')).toBeNull();

    fireEvent.click(toggle);
    expect(toggle.getAttribute('aria-expanded')).toBe('true');
    expect(
      screen
        .getByTestId('support-call-hud')
        .contains(screen.getByLabelText('Vídeo de Carlos — Apoio')),
    ).toBe(true);
    expect(screen.getByRole('group', { name: 'Outros participantes com câmera' })).toBeTruthy();
    for (const video of document.querySelectorAll('video')) expect(video.muted).toBe(true);
    expect(screen.getAllByTestId('support-call-hud')).toHaveLength(1);
  });

  it('não exibe câmera de convidado se ela não tem stream', () => {
    render(
      <Harness guestVideos={[{ id: 'sem-video', label: 'Sem câmera', stream: null }]} />,
    );
    expect(screen.queryByTestId('support-call-hud-guests-toggle')).toBeNull();
  });

  it('esconde os quadros durante reconexão e volta a ligar o stream ao reconectar', () => {
    const endButton = <button type="button">Encerrar chamada</button>;
    const { rerender } = render(
      <Harness guestVideos={[GUEST_FEED]} controls={endButton} />,
    );
    expect(screen.getByLabelText('Vídeo de Pessoa atendida').tagName).toBe('VIDEO');
    fireEvent.click(screen.getByTestId('support-call-hud-guests-toggle'));
    expect(screen.getByLabelText('Vídeo de Carlos — Apoio')).toBeTruthy();

    rerender(
      <Harness guestVideos={[GUEST_FEED]} controls={endButton} status="reconnecting" />,
    );
    expect(screen.queryByLabelText('Vídeo de Pessoa atendida')).toBeNull();
    expect(screen.queryByLabelText('Vídeo de Carlos — Apoio')).toBeNull();
    expect(screen.getByTestId('support-call-hud-status').textContent).toContain('Reconectando…');
    expect(screen.getByTestId('support-call-hud-controls')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Encerrar chamada' })).toBeTruthy();

    rerender(
      <Harness guestVideos={[GUEST_FEED]} controls={endButton} status="connected" />,
    );
    expect((screen.getByLabelText('Vídeo de Pessoa atendida') as HTMLVideoElement).srcObject).toBe(
      primaryStream,
    );
    expect(screen.getByLabelText('Vídeo de Carlos — Apoio')).toBeTruthy();
  });

  it('mostra um estado, não um quadro preto congelado, quando ainda não há stream', () => {
    const semStream: SupportCallHudStatus = 'connecting';
    render(
      <Harness primaryVideo={{ ...PRIMARY_FEED, stream: null }} status={semStream} />,
    );
    expect(screen.queryByLabelText('Vídeo de Pessoa atendida')).toBeNull();
    expect(screen.getByText('Conectando vídeo…')).toBeTruthy();
    expect(screen.getByTestId('support-call-hud-status').textContent).toContain('Conectando…');
  });

  it('HudVideo chama play() ao montar e pause() antes de limpar srcObject ao desmontar', () => {
    const playSpy = vi.spyOn(HTMLMediaElement.prototype, 'play').mockResolvedValue(undefined);
    const pauseSpy = vi.spyOn(HTMLMediaElement.prototype, 'pause').mockImplementation(() => undefined);

    const { unmount } = render(<Harness />);
    const primary = screen.getByLabelText('Vídeo de Pessoa atendida') as HTMLVideoElement;
    expect(primary.muted).toBe(true);
    expect(playSpy).toHaveBeenCalled();

    unmount();
    expect(pauseSpy).toHaveBeenCalled();
    expect(primary.srcObject).toBeNull();
  });
});
