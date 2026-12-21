import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { EntityHeaderActions } from './EntityHeaderActions';

describe('EntityHeaderActions', () => {
  afterEach(() => cleanup());

  it('exibe motivo de desabilitação no menu mobile e impede disparo de ações desabilitadas', () => {
    const onNotify = vi.fn();
    const onEdit = vi.fn();
    const onDelete = vi.fn();

    render(
      <EntityHeaderActions
        isActive={true}
        range="24h"
        onRangeChange={vi.fn()}
        onRefresh={vi.fn()}
        isRefreshing={false}
        menuTitle="Ações do site"
        actions={[
          {
            id: 'notify',
            label: 'Notificar',
            icon: 'notifications',
            onClick: onNotify,
            disabled: true,
            title: 'Nenhum agente neste site',
          },
          {
            id: 'edit',
            label: 'Editar',
            icon: 'edit',
            onClick: onEdit,
          },
          {
            id: 'delete',
            label: 'Excluir site',
            icon: 'delete',
            onClick: onDelete,
            variant: 'danger',
            iconOnlyDesktop: true,
            title: 'Excluir site',
          },
        ]}
      />,
    );

    const trigger = screen.getByRole('button', { name: 'Mais ações' });
    fireEvent.click(trigger);

    const menu = screen.getByRole('menu', { name: 'Ações do site' });
    const notifyItem = within(menu).getByRole('menuitem', { name: /Notificar/ });
    expect(notifyItem.textContent).toContain('Nenhum agente neste site');
    expect((notifyItem as HTMLButtonElement).disabled).toBe(true);

    fireEvent.click(notifyItem);
    expect(onNotify).not.toHaveBeenCalled();

    fireEvent.click(within(menu).getByRole('menuitem', { name: 'Editar' }));
    expect(onEdit).toHaveBeenCalledTimes(1);
    expect(screen.queryByRole('menu', { name: 'Ações do site' })).toBeNull();
  });

  it('fecha menu mobile ao clicar no backdrop', () => {
    render(
      <EntityHeaderActions
        isActive={false}
        range="7d"
        onRangeChange={vi.fn()}
        onRefresh={vi.fn()}
        isRefreshing={false}
        menuTitle="Ações do cliente"
        actions={[
          { id: 'edit', label: 'Editar', icon: 'edit', onClick: vi.fn() },
        ]}
      />,
    );

    expect(screen.getByText('Inativo')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Mais ações' }));
    const menu = screen.getByRole('menu', { name: 'Ações do cliente' });
    expect(menu).toBeTruthy();

    const backdrop = menu.previousElementSibling as HTMLElement;
    fireEvent.click(backdrop);
    expect(screen.queryByRole('menu', { name: 'Ações do cliente' })).toBeNull();
  });

  it('não renderiza botão Mais ações quando lista de ações está vazia', () => {
    render(
      <EntityHeaderActions
        isActive={true}
        range="30d"
        onRangeChange={vi.fn()}
        onRefresh={vi.fn()}
        isRefreshing={false}
        menuTitle="Ações"
        actions={[]}
      />,
    );

    expect(screen.queryByRole('button', { name: 'Mais ações' })).toBeNull();
    expect(screen.getByRole('button', { name: /Atualizar/ })).toBeTruthy();
  });

  it('isola ações inline do desktop em wrapper hidden sm:contents sem conflitar com inline-flex do Button', () => {
    render(
      <EntityHeaderActions
        isActive={true}
        range="24h"
        onRangeChange={vi.fn()}
        onRefresh={vi.fn()}
        isRefreshing={false}
        menuTitle="Ações do cliente"
        actions={[
          { id: 'notify', label: 'Notificar', icon: 'notifications', onClick: vi.fn() },
          { id: 'edit', label: 'Editar', icon: 'edit', onClick: vi.fn() },
        ]}
      />,
    );

    const desktopNotify = screen.getByRole('button', { name: 'Notificar' });
    expect(desktopNotify.className).not.toContain('hidden');
    expect(desktopNotify.parentElement?.className).toBe('hidden sm:contents');
  });
});
