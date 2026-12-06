import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { TicketApprovalsSummary } from '@/api/tickets';

const {
  approvalsState,
  approversState,
  createMutateMock,
  decideMutateMock,
  cancelMutateMock,
  decideIsPending,
} = vi.hoisted(() => ({
  approvalsState: { data: undefined as TicketApprovalsSummary | undefined },
  approversState: {
    data: [
      { id: 'u-approver', fullName: 'Maria Gestora', login: 'maria', isActive: true },
      { id: 'u-other', fullName: 'João Técnico', login: 'joao', isActive: true },
    ],
    isError: false,
  },
  createMutateMock: vi.fn(),
  decideMutateMock: vi.fn(),
  cancelMutateMock: vi.fn(),
  decideIsPending: { value: false },
}));

vi.mock('@/hooks/useTickets', () => ({
  useTicketApprovals: () => approvalsState,
  useTicketApprovers: () => approversState,
  useCreateTicketApproval: () => ({ mutate: createMutateMock, isPending: false }),
  useDecideTicketApproval: () => ({ mutate: decideMutateMock, isPending: decideIsPending.value }),
  useCancelTicketApproval: () => ({ mutate: cancelMutateMock, isPending: false }),
}));

import { TicketApprovalsSection } from './TicketApprovalsSection';

describe('TicketApprovalsSection', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    decideIsPending.value = false;
  });

  afterEach(() => {
    cleanup();
  });

  it('exibe banner do template quando templateNeedsApprovalRequest é true mesmo após cancelamento', () => {
    approvalsState.data = {
      templateRequiresApproval: true,
      templateNeedsApprovalRequest: true,
      templateApprovalPrompt: 'Validar com gestor da área',
      pendingCount: 0,
      blocksClose: true,
      items: [
        {
          id: 'a1',
          ticketId: 't1',
          title: 'Aprovação anterior',
          status: 'Cancelled',
          requestedByUserId: 'u-req',
          requestedByName: 'Pedro',
          approverUserId: 'u-approver',
          approverName: 'Maria Gestora',
          decidedByUserId: 'u-req',
          decidedByName: 'Pedro',
          pauseSla: true,
          blockCloseUntilApproved: true,
          createdAt: '2026-12-06T10:00:00Z',
          decidedAt: '2026-12-06T11:00:00Z',
        },
      ],
    };

    render(
      <TicketApprovalsSection
        ticketId="t1"
        canEdit={true}
        canDelete={false}
        currentUserId="u-req"
      />,
    );

    expect(screen.getByText('Este modelo requer aprovação.')).toBeTruthy();
    expect(screen.getByText('Validar com gestor da área')).toBeTruthy();
    expect(screen.getByText(/Solicitado por/i)).toBeTruthy();
    expect(screen.getByText(/Cancelado por/i)).toBeTruthy();
  });

  it('exibe badges de SLA/fechamento, override de decisão e isola loading no item clicado', () => {
    approvalsState.data = {
      templateRequiresApproval: false,
      templateNeedsApprovalRequest: false,
      pendingCount: 2,
      blocksClose: true,
      items: [
        {
          id: 'a1',
          ticketId: 't1',
          title: 'Aprovar acesso 1',
          status: 'Pending',
          requestedByUserId: 'u-req',
          requestedByName: 'Pedro',
          approverUserId: 'u-approver',
          approverName: 'Maria Gestora',
          pauseSla: true,
          blockCloseUntilApproved: true,
          createdAt: '2026-12-06T10:00:00Z',
        },
        {
          id: 'a2',
          ticketId: 't1',
          title: 'Aprovar acesso 2',
          status: 'Pending',
          requestedByUserId: 'u-req',
          requestedByName: 'Pedro',
          approverUserId: 'u-approver',
          approverName: 'Maria Gestora',
          pauseSla: false,
          blockCloseUntilApproved: false,
          createdAt: '2026-12-06T10:05:00Z',
        },
        {
          id: 'a3',
          ticketId: 't1',
          title: 'Aprovar acesso 3',
          status: 'Approved',
          requestedByUserId: 'u-req',
          requestedByName: 'Pedro',
          approverUserId: 'u-approver',
          approverName: 'Maria Gestora',
          decidedByUserId: 'u-admin',
          decidedByName: 'Admin',
          pauseSla: true,
          blockCloseUntilApproved: true,
          createdAt: '2026-12-06T09:00:00Z',
          decidedAt: '2026-12-06T09:30:00Z',
        },
      ],
    };

    render(
      <TicketApprovalsSection
        ticketId="t1"
        canEdit={true}
        canDelete={false}
        currentUserId="u-approver"
      />,
    );

    expect(
      screen.getByText('O encerramento deste chamado está bloqueado até a conclusão das aprovações.'),
    ).toBeTruthy();
    expect(screen.getByText('Pausa SLA')).toBeTruthy();
    expect(screen.getByText('Bloqueia fechamento')).toBeTruthy();
    expect(screen.getByText(/\(override\)/i)).toBeTruthy();

    const approveButtons = screen.getAllByRole('button', { name: 'Aprovar' });
    const rejectButtons = screen.getAllByRole('button', { name: 'Rejeitar' });

    fireEvent.click(approveButtons[0]);

    expect(decideMutateMock).toHaveBeenCalledTimes(1);
    expect(decideMutateMock.mock.calls[0][0]).toEqual({
      ticketId: 't1',
      approvalId: 'a1',
      data: { approved: true, comment: undefined },
    });
    // Apenas o primeiro card fica desabilitado enquanto a decisão está pendente
    expect((approveButtons[0] as HTMLButtonElement).disabled).toBe(true);
    expect((rejectButtons[0] as HTMLButtonElement).disabled).toBe(true);
    expect((approveButtons[1] as HTMLButtonElement).disabled).toBe(false);
  });

  it('envia solicitação de aprovação com aprovador selecionado', () => {
    approvalsState.data = {
      templateRequiresApproval: false,
      templateNeedsApprovalRequest: false,
      pendingCount: 0,
      blocksClose: false,
      items: [],
    };

    render(
      <TicketApprovalsSection
        ticketId="t1"
        canEdit={true}
        canDelete={false}
        currentUserId="u-req"
      />,
    );

    fireEvent.click(screen.getByRole('button', { name: '+ Solicitar aprovação' }));
    fireEvent.change(
      screen.getByPlaceholderText(/O que precisa ser aprovado/i),
      { target: { value: 'Liberar acesso VPN' } },
    );
    fireEvent.change(screen.getByRole('combobox'), { target: { value: 'u-approver' } });
    fireEvent.click(screen.getByRole('button', { name: 'Enviar solicitação' }));

    expect(createMutateMock).toHaveBeenCalledTimes(1);
    expect(createMutateMock.mock.calls[0][0]).toEqual({
      ticketId: 't1',
      data: {
        title: 'Liberar acesso VPN',
        approverUserIds: ['u-approver'],
        reason: undefined,
        pauseSla: true,
        blockCloseUntilApproved: true,
      },
    });
  });
});
