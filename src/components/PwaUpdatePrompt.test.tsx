import { act, cleanup, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const { updateServiceWorkerMock, registerConfigRef } = vi.hoisted(() => ({
  updateServiceWorkerMock: vi.fn().mockResolvedValue(undefined),
  registerConfigRef: {
    current: null as null | {
      onRegisteredSW?: (swUrl: string, registration: ServiceWorkerRegistration | undefined) => void;
    },
  },
}));

vi.mock('virtual:pwa-register/react', () => ({
  useRegisterSW: (config: {
    onRegisteredSW?: (swUrl: string, registration: ServiceWorkerRegistration | undefined) => void;
  }) => {
    registerConfigRef.current = config;
    return {
      needRefresh: [false, vi.fn()],
      offlineReady: [false, vi.fn()],
      updateServiceWorker: updateServiceWorkerMock,
    };
  },
}));

import { PwaUpdatePrompt } from './PwaUpdatePrompt';

describe('PwaUpdatePrompt', () => {
  const originalServiceWorker = navigator.serviceWorker;
  let listeners: Record<string, Array<() => void>>;
  let mockController: object | null;

  beforeEach(() => {
    listeners = {};
    mockController = null;
    updateServiceWorkerMock.mockClear();
    registerConfigRef.current = null;

    Object.defineProperty(navigator, 'serviceWorker', {
      configurable: true,
      value: {
        get controller() {
          return mockController;
        },
        addEventListener: vi.fn((event: string, cb: () => void) => {
          listeners[event] = listeners[event] ?? [];
          listeners[event].push(cb);
        }),
        removeEventListener: vi.fn((event: string, cb: () => void) => {
          listeners[event] = (listeners[event] ?? []).filter((fn) => fn !== cb);
        }),
      },
    });
  });

  afterEach(() => {
    cleanup();
    Object.defineProperty(navigator, 'serviceWorker', {
      configurable: true,
      value: originalServiceWorker,
    });
  });

  it('exibe o aviso de atualização quando controllerchange dispara com controller pré-existente', () => {
    mockController = {};
    render(<PwaUpdatePrompt />);

    expect(screen.queryByText('Nova versão da interface disponível')).toBeNull();

    act(() => {
      for (const cb of listeners.controllerchange ?? []) cb();
    });

    expect(screen.getByText('Nova versão da interface disponível')).toBeTruthy();
  });

  it('não exibe o aviso na primeira instalação (controller null)', () => {
    mockController = null;
    render(<PwaUpdatePrompt />);

    act(() => {
      for (const cb of listeners.controllerchange ?? []) cb();
    });

    expect(screen.queryByText('Nova versão da interface disponível')).toBeNull();
  });

  it('chama registration.update() ao voltar para a aba (visibilitychange)', () => {
    const updateMock = vi.fn().mockResolvedValue(undefined);
    render(<PwaUpdatePrompt />);

    act(() => {
      registerConfigRef.current?.onRegisteredSW?.('/sw.js', {
        update: updateMock,
      } as unknown as ServiceWorkerRegistration);
    });

    Object.defineProperty(document, 'visibilityState', {
      configurable: true,
      value: 'visible',
    });

    act(() => {
      document.dispatchEvent(new Event('visibilitychange'));
    });

    expect(updateMock).toHaveBeenCalledTimes(1);
  });
});
