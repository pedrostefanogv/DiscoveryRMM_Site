import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const {
  markAsReadMock,
  deleteNotificationMock,
  notificationMock,
  supportCallNotificationMock,
  notificationState,
  requestSupportCallRefreshMock,
  openAgentSupportChatWindowMock,
} = vi.hoisted(() => {
  const notificationMock = {
    id: 'n1',
    eventType: 'agent.offline',
    topic: 'agents',
    severity: 'Warning',
    title: 'Agente offline',
    message: 'O agente ATIVO-01 ficou offline.',
    payloadJson: null as string | null,
    isRead: true,
    createdAt: '2026-01-01T00:00:00Z',
  };
  const supportCallNotificationMock = {
    id: 'call-notice-1',
    eventType: 'support_call_requested',
    topic: 'support-call',
    severity: 'Critical',
    title: 'Pessoa atendida quer iniciar uma chamada',
    message: 'A pessoa atendida quer falar por voz ou vídeo. Entre no chat e aceite o convite para participar da chamada.',
    payloadJson: JSON.stringify({
      callId: 'call-1',
      sessionId: 'session-1',
      agentId: 'agent-1',
      iniciadoPor: 'agent',
    }),
    isRead: false,
    createdAt: '2026-12-21T22:00:00Z',
  };
  return {
    markAsReadMock: vi.fn(),
    deleteNotificationMock: vi.fn(),
    notificationMock,
    supportCallNotificationMock,
    notificationState: { current: [notificationMock], loading: false },
    requestSupportCallRefreshMock: vi.fn(),
    openAgentSupportChatWindowMock: vi.fn(),
  };
});

vi.mock('@/hooks/useNotifications', () => ({
  useNotifications: () => ({
    notifications: notificationState.current,
    unreadCount: 0,
    isLoading: notificationState.loading,
    isFetching: false,
    markAsRead: markAsReadMock,
    markAllAsRead: vi.fn(),
    deleteNotification: deleteNotificationMock,
    refetch: vi.fn(),
  }),
}));

vi.mock('@/modules/support-call/supportCallRefresh', () => ({
  requestSupportCallRefresh: requestSupportCallRefreshMock,
}));

vi.mock('@/pages/agents/agentSupportChatLauncher', () => ({
  openAgentSupportChatWindow: openAgentSupportChatWindowMock,
  agentSupportChatPopupUrl: (agentId: string, autoStart = true) =>
    `/agents/${agentId}/support-chat${autoStart ? '?start=1' : ''}`,
}));

import { NotificationBell } from './NotificationBell';

function renderBell() {
  return render(
    <MemoryRouter>
      <NotificationBell />
    </MemoryRouter>,
  );
}

function openBell() {
  fireEvent.click(screen.getByRole('button', { name: 'Abrir notificações' }));
  expect(screen.getByText('Notificações')).toBeTruthy();
}

describe('NotificationBell — card de notificações', () => {
  beforeEach(() => {
    notificationState.current = [notificationMock];
    notificationState.loading = false;
    markAsReadMock.mockReset().mockResolvedValue(undefined);
    deleteNotificationMock.mockReset().mockResolvedValue(undefined);
    requestSupportCallRefreshMock.mockReset();
    openAgentSupportChatWindowMock.mockReset();
  });

  afterEach(() => cleanup());

  it('fecha automaticamente ao clicar fora do card', () => {
    renderBell();
    openBell();

    fireEvent.mouseDown(document.body);

    expect(screen.queryByText('Notificações')).toBeNull();
  });

  it('não fecha ao clicar dentro do card', () => {
    renderBell();
    openBell();

    fireEvent.mouseDown(screen.getByText('Notificações'));

    expect(screen.getByText('Notificações')).toBeTruthy();
  });

  it('fecha com a tecla Escape', () => {
    renderBell();
    openBell();

    fireEvent.keyDown(document, { key: 'Escape' });

    expect(screen.queryByText('Notificações')).toBeNull();
  });

  it('exclui a notificação por um botão acessível, sem abrir o item', () => {
    renderBell();
    openBell();

    fireEvent.click(screen.getByRole('button', { name: 'Excluir notificação' }));

    expect(deleteNotificationMock).toHaveBeenCalledWith('n1');
    expect(markAsReadMock).not.toHaveBeenCalled();
  });

  it('abre a notificação com Enter (navegação por teclado)', () => {
    renderBell();
    openBell();

    fireEvent.keyDown(screen.getByRole('button', { name: 'Agente offline' }), { key: 'Enter' });

    expect(markAsReadMock).toHaveBeenCalledWith('n1');
  });

  it('acelera o controller e abre o chat da sessão ao receber support_call_requested nova', async () => {
    const view = renderBell();
    expect(requestSupportCallRefreshMock).not.toHaveBeenCalled();

    notificationState.current = [supportCallNotificationMock, notificationMock];
    view.rerender(
      <MemoryRouter>
        <NotificationBell />
      </MemoryRouter>,
    );

    await waitFor(() =>
      expect(requestSupportCallRefreshMock).toHaveBeenCalledWith({
        sessionId: 'session-1',
        callId: 'call-1',
        reason: 'support_call_requested',
      }),
    );
    expect(requestSupportCallRefreshMock).toHaveBeenCalledTimes(1);

    openBell();
    const card = screen.getByRole('button', {
      name: 'Abrir chat de suporte: Pessoa atendida quer iniciar uma chamada',
    });
    expect(card.textContent).toContain('Abrir chat de suporte');
    fireEvent.click(card);

    await waitFor(() =>
      expect(openAgentSupportChatWindowMock).toHaveBeenCalledWith('agent-1', true),
    );
    await waitFor(() => expect(markAsReadMock).toHaveBeenCalledWith('call-notice-1'));
    expect(requestSupportCallRefreshMock).toHaveBeenCalledTimes(1);
  });

  it('não acorda o controller pelo histórico de support_call_requested no primeiro carregamento', async () => {
    notificationState.loading = true;
    notificationState.current = [];
    const view = renderBell();
    expect(requestSupportCallRefreshMock).not.toHaveBeenCalled();

    notificationState.loading = false;
    notificationState.current = [supportCallNotificationMock];
    view.rerender(
      <MemoryRouter>
        <NotificationBell />
      </MemoryRouter>,
    );
    await Promise.resolve();
    expect(requestSupportCallRefreshMock).not.toHaveBeenCalled();
  });

  it('usa posicionamento fixo responsivo no mobile via portal com backdrop e fundo opaco', () => {
    renderBell();
    openBell();

    const dialog = screen.getByRole('dialog', { name: 'Notificações' });
    expect(dialog.className).toContain('fixed');
    expect(dialog.className).toContain('inset-x-3');
    expect(dialog.className).toContain('bg-surface');
    expect(dialog.className).not.toContain('bg-surface/90');
    expect(dialog.parentElement).toBe(document.body);

    const backdrop = dialog.previousElementSibling as HTMLElement;
    expect(backdrop).toBeTruthy();
    fireEvent.click(backdrop);
    expect(screen.queryByRole('dialog', { name: 'Notificações' })).toBeNull();
  });

  it('exibe botão de excluir visível no mobile e desabilita ações em lote vazias', () => {
    renderBell();
    openBell();

    const deleteBtn = screen.getByRole('button', { name: 'Excluir notificação' });
    expect(deleteBtn.className).toContain('opacity-100');
    expect(deleteBtn.className).toContain('sm:opacity-0');

    const markAllBtn = screen.getByRole('button', { name: 'Marcar todas como lidas' }) as HTMLButtonElement;
    expect(markAllBtn.disabled).toBe(true);

    const dismissReadBtn = screen.getByRole('button', { name: 'Dispensar notificações lidas' }) as HTMLButtonElement;
    expect(dismissReadBtn.disabled).toBe(false);
  });
});
