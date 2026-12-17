import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ContextMenu, type ContextMenuItem } from './ContextMenu';

describe('ContextMenu — submenu acordeão no mobile (< 640px)', () => {
  const originalMatchMedia = window.matchMedia;

  function mockMobile(matches: boolean) {
    Object.defineProperty(window, 'matchMedia', {
      writable: true,
      configurable: true,
      value: vi.fn().mockImplementation((query: string) => ({
        matches,
        media: query,
        onchange: null,
        addEventListener: vi.fn(),
        removeEventListener: vi.fn(),
        addListener: vi.fn(),
        removeListener: vi.fn(),
        dispatchEvent: vi.fn(),
      })),
    });
  }

  afterEach(() => {
    cleanup();
    Object.defineProperty(window, 'matchMedia', {
      writable: true,
      configurable: true,
      value: originalMatchMedia,
    });
  });

  it('expande o submenu inline ao tocar e dispara o item filho', () => {
    mockMobile(true);
    const onRestart = vi.fn();
    const onClose = vi.fn();

    const items: ContextMenuItem[] = [
      {
        key: 'power',
        label: 'Energia',
        children: [
          { key: 'restart', label: 'Reiniciar', onClick: onRestart },
        ],
      },
    ];

    render(
      <ContextMenu
        position={{ x: 100, y: 100 }}
        items={items}
        onClose={onClose}
      />,
    );

    expect(screen.queryByRole('menuitem', { name: 'Reiniciar' })).toBeNull();

    const trigger = screen.getByRole('button', { name: 'Energia' });
    fireEvent.click(trigger);

    const restartBtn = screen.getByRole('menuitem', { name: 'Reiniciar' });
    const inlineSubmenu = restartBtn.closest('[role="menu"]');
    expect(inlineSubmenu?.className).not.toContain('fixed');

    fireEvent.click(restartBtn);
    expect(onRestart).toHaveBeenCalledTimes(1);
    expect(onClose).toHaveBeenCalledTimes(1);
  });
});
