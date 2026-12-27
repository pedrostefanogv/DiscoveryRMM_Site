import { fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { describe, expect, it, vi, beforeEach } from 'vitest';
import ServiceBoardPage, { formatAge } from './ServiceBoardPage';
import type { ServiceBoardDto } from '@/api/serviceBoard';

vi.mock('@/auth/AuthContext', () => ({
  useAuth: () => ({ session: { accessToken: null } }),
}));

vi.mock('@/auth/authorization', () => ({
  useAuthorization: () => ({
    hasAnyPermission: () => true,
  }),
}));

vi.mock('@/hooks/useClients', () => ({
  useClients: () => ({ data: [{ id: 'c1', name: 'Cliente Um' }], isLoading: false, isError: false, refetch: vi.fn() }),
}));

vi.mock('@/hooks/useSites', () => ({
  useSites: () => ({ data: [{ id: 's1', name: 'Site Um' }], isLoading: false, isError: false, refetch: vi.fn() }),
}));

vi.mock('@/hooks/useDepartments', () => ({
  useDepartments: () => ({ data: [{ id: 'd1', name: 'TI' }, { id: 'd2', name: 'Compras' }] }),
}));

vi.mock('@/hooks/useTicketCapabilities', () => ({
  useMyDepartments: () => ({ data: { departmentIds: ['d1'] } }),
  useTicketCapabilities: () => ({
    capabilities: {
      canView: true,
      canTreat: true,
      canEdit: true,
      canAssign: true,
      canMerge: false,
      canDelete: false,
      canExecuteRunbook: false,
      canSeeInternalNotes: true,
      canClose: true,
      closableStateIds: [],
      isRequester: false,
      isDepartmentTeamMember: true,
      shadowMode: false,
    },
  }),
}));

vi.mock('@/hooks/useWorkflow', () => ({
  useWorkflowStates: () => ({ data: [{ id: 'wf1', name: 'Em análise', color: '#2563eb', sortOrder: 1 }] }),
}));

vi.mock('@/hooks/useIdentity', () => ({
  useIamUsers: () => ({ data: [{ id: 'u1', fullName: 'Ana Silva', login: 'ana' }] }),
}));

vi.mock('@/hooks/useTickets', () => ({
  useTicket: () => ({ data: null }),
  useTicketComments: () => ({ data: { items: [] } }),
  useUpdateTicket: () => ({ mutateAsync: vi.fn(), isPending: false }),
  useUpdateTicketWorkflow: () => ({ mutateAsync: vi.fn(), isPending: false }),
  useAddComment: () => ({ mutateAsync: vi.fn(), isPending: false }),
  useCreateTicketWorklog: () => ({ mutateAsync: vi.fn(), isPending: false }),
}));

vi.mock('@/hooks/useServiceBoard', () => ({
  useServiceBoard: vi.fn(),
}));

import { useServiceBoard } from '@/hooks/useServiceBoard';

const SAMPLE: ServiceBoardDto = {
  generatedAtUtc: '2026-10-21T12:00:00Z',
  counts: { ticket: 1, automation: 1, patch: 0, alert: 1 },
  allowedKinds: ['ticket', 'automation', 'patch', 'alert'],
  filteredTotal: 3,
  page: 1,
  pageSize: 50,
  kpis: {
    slaBreached: 1,
    slaAtRisk: 0,
    unassigned: 1,
    aiEscalated: 1,
    mine: 0,
    myDepartments: 1,
    paused: 0,
    withoutWorklog: 1,
  },
  items: [
    {
      kind: 'ticket',
      id: 't1',
      title: '[Escalonamento IA] Impressora não responde',
      shortCode: '#t1abcdef',
      status: 'Em análise',
      workflowStateName: 'Em análise',
      workflowStateColor: '#2563eb',
      priority: 'High',
      ageHours: 3,
      clientId: 'c1',
      clientName: 'Cliente Um',
      siteId: 's1',
      siteName: 'Site Um',
      departmentId: 'd1',
      departmentName: 'TI',
      slaStatus: 'breached',
      isAiEscalated: true,
      hasWorklog: false,
      canTreat: true,
      deepLink: '/tickets/t1',
    },
    {
      kind: 'automation',
      id: 'a1',
      title: 'Backup falhou',
      status: 'Failed',
      priority: 'Critical',
      ageHours: 30,
      clientId: 'c1',
      clientName: 'Cliente Um',
      siteId: null,
      deepLink: '/automation/operations',
    },
    {
      kind: 'alert',
      id: 'al1',
      title: 'CPU acima de 90%',
      status: 'Failing',
      priority: 'Critical',
      ageHours: 1,
      clientId: null,
      clientName: null,
      siteId: null,
      agentId: 'ag1',
      resourceType: 'sensor',
      deepLink: '/sensors?agentId=ag1',
    },
  ],
};

function mockBoard(data: ServiceBoardDto | undefined, extra: Record<string, unknown> = {}) {
  (useServiceBoard as unknown as ReturnType<typeof vi.fn>).mockReturnValue({
    data,
    isLoading: false,
    isError: false,
    isFetching: false,
    refetch: vi.fn(),
    ...extra,
  });
}

function renderBoard() {
  return render(
    <MemoryRouter>
      <ServiceBoardPage />
    </MemoryRouter>,
  );
}

describe('ServiceBoardPage', () => {
  beforeEach(() => {
    window.localStorage.clear();
  });

  it('renderiza lentes, departamento, estado real PT-BR, SLA e selo IA', () => {
    mockBoard(SAMPLE);
    renderBoard();

    expect(screen.getByText('Meus')).toBeTruthy();
    expect(screen.getAllByText('Sem dono').length).toBeGreaterThanOrEqual(2);
    expect(screen.getByText('SLA em risco')).toBeTruthy();
    expect(screen.getByText('Escalonados IA')).toBeTruthy();
    expect(screen.getByText('Em análise')).toBeTruthy();
    expect(screen.getByText('SLA vencido')).toBeTruthy();
    expect(screen.getByText('TI')).toBeTruthy();
    expect(screen.getByText('IA')).toBeTruthy();
  });

  it('ordena SLA vencido antes de prioridade crítica sem SLA', () => {
    mockBoard(SAMPLE);
    renderBoard();
    const rows = screen.getAllByTestId(/service-board-item-/);
    expect(rows[0].getAttribute('data-testid')).toBe('service-board-item-ticket');
  });

  it('abre o Drawer lateral de triagem sem navegar para outra página', () => {
    mockBoard(SAMPLE);
    renderBoard();

    fireEvent.click(screen.getByTestId('service-board-item-ticket'));
    expect(screen.getByTestId('service-board-drawer')).toBeTruthy();
    expect(screen.getByText('Lançar tempo (Worklog)')).toBeTruthy();
    expect(screen.getByText('Faturável')).toBeTruthy();
  });

  it('adapta interface para departamentos não-TI (oculta RMM quando allowedKinds = [ticket])', () => {
    mockBoard({
      ...SAMPLE,
      allowedKinds: ['ticket'],
      counts: { ticket: 1, automation: 0, patch: 0, alert: 0 },
      items: [SAMPLE.items[0]],
    });
    renderBoard();

    expect(screen.queryByText('Unificada RMM')).toBeNull();
    expect(screen.queryByText('Patches')).toBeNull();
    expect(screen.getByText('Kanban por status')).toBeTruthy();
  });

  it('fila vazia mostra estado vazio', () => {
    mockBoard({ ...SAMPLE, items: [], filteredTotal: 0 });
    renderBoard();
    expect(screen.getByText('Fila vazia')).toBeTruthy();
  });

  it('avisa quando há itens em outras páginas', () => {
    mockBoard({
      ...SAMPLE,
      filteredTotal: 120,
    });
    renderBoard();
    expect(screen.getByText(/em outras páginas/)).toBeTruthy();
  });

  it('formatAge corrige idade zero (não mostra +1h falso)', () => {
    expect(formatAge(0)).toBeNull();
    expect(formatAge(0.4)).toBe('< 1h');
    expect(formatAge(3)).toBe('+3h');
    expect(formatAge(23.4)).toBe('+23h');
    expect(formatAge(48)).toBe('+2d');
  });

  it('exibe botão Visão Gestão e barra executiva quando ManagerSummary está presente', () => {
    mockBoard({
      ...SAMPLE,
      managerSummary: {
        slaComplianceRatePct: 80,
        openTicketsCount: 5,
        slaBreachedCount: 1,
        ticketsWithoutWorklogCount: 3,
        aiEscalatedOpenCount: 2,
        aiEscalatedResolvedLast30dCount: 4,
        departments: [
          {
            departmentId: 'd1',
            departmentName: 'TI',
            canExecuteOnMachines: true,
            openCount: 5,
            slaBreachedCount: 1,
            unassignedCount: 2,
            withoutWorklogCount: 3,
          },
        ],
      },
    });
    renderBoard();

    fireEvent.click(screen.getByRole('button', { name: /Visão Gestão/i }));
    expect(screen.getByTestId('service-board-manager-bar')).toBeTruthy();
    expect(screen.getByText('80.0%')).toBeTruthy();
  });
});
