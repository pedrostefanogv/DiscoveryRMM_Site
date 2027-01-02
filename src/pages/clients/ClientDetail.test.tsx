import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom';
import { afterEach, describe, expect, it, vi } from 'vitest';

/**
 * ClientDetail: os cards de Sites, Chamados, Logs e Agentes viraram abas no
 * estilo de Departamentos, e o resumo/notas/informações/campos customizados
 * foram para a aba "Info" (a padrão). Aqui garantimos a aba inicial, a troca por
 * clique, o deep-link por ?tab= e a coexistência com ?window=.
 */

vi.mock('@/api', () => ({
  // Enums de valor consumidos por @/utils/labels e pelos handlers de notificação.
  LogLevel: { Trace: 0, Debug: 1, Info: 2, Warn: 3, Warning: 3, Error: 4, Fatal: 5, Critical: 5 },
  AlertScopeType: { Agent: 0, Site: 1, Client: 2, Label: 3 },
  // Usados só dentro dos handlers das ações em massa (AgentBulkActionsBar).
  agentsApi: { refreshData: vi.fn() },
  agentUpdatesApi: { forceAgentCheck: vi.fn() },
}));

// O card de campos customizados tem teste próprio e depende de react-query/API.
vi.mock('@/components/custom-fields/ClientCustomFieldsCard', () => ({
  ClientCustomFieldsCard: () => null,
}));

vi.mock('@/hooks/useClients', () => ({
  useClient: () => ({
    data: {
      id: 'c1',
      name: 'Acme',
      isActive: true,
      notes: null,
      createdAt: '2026-01-01T00:00:00Z',
      updatedAt: '2026-02-01T00:00:00Z',
    },
    isLoading: false,
    isError: false,
    refetch: vi.fn(),
  }),
  useDeleteClient: () => ({ mutate: vi.fn(), isPending: false }),
  useSetClientMaintenance: () => ({ mutateAsync: vi.fn(), isPending: false }),
}));

vi.mock('@/hooks/useSites', () => ({
  useSites: () => ({
    data: [
      { id: 's1', name: 'Site Matriz', isActive: true, notes: null },
      { id: 's2', name: 'Site Inativo', isActive: false, notes: null },
    ],
    isLoading: false,
    isFetching: false,
    refetch: vi.fn(),
  }),
  useSetSiteMaintenance: () => ({ mutateAsync: vi.fn(), isPending: false }),
}));

vi.mock('@/hooks/usePatchRings', () => ({
  usePatchRings: () => ({ data: [], isLoading: false }),
  useAssignAgentsToRing: () => ({ mutate: vi.fn(), mutateAsync: vi.fn(), isPending: false }),
}));

vi.mock('@/hooks/useAgents', () => ({
  useAgentsByClient: () => ({
    data: [
      {
        id: 'a1',
        clientId: 'c1',
        siteId: 's1',
        hostname: 'HOST-01',
        displayName: 'HOST-01',
        operatingSystem: 'Windows 11',
        isOnline: true,
        lastSeen: '2026-01-01T00:00:00Z',
        lastSeenAt: '2026-01-01T00:00:00Z',
      },
    ],
    isLoading: false,
    isFetching: false,
    refetch: vi.fn(),
  }),
  // Ações em massa da aba Agentes (barra só monta com seleção).
  useRestartAgent: () => ({ mutateAsync: vi.fn(), isPending: false }),
  useShutdownAgent: () => ({ mutateAsync: vi.fn(), isPending: false }),
  useWakeOnLan: () => ({ mutateAsync: vi.fn(), isPending: false }),
  useSetBulkAgentsMachineType: () => ({ mutateAsync: vi.fn(), isPending: false }),
  useSetAgentMaintenance: () => ({ mutateAsync: vi.fn(), isPending: false }),
  useSetBulkAgentsMaintenance: () => ({ mutateAsync: vi.fn(), isPending: false }),
}));

vi.mock('@/hooks/useTickets', () => ({
  useTicketsByClient: () => ({
    data: [{ id: 't1', title: 'Chamado Um', priority: 1, category: 'Rede' }],
    isLoading: false,
    isFetching: false,
    refetch: vi.fn(),
  }),
}));

vi.mock('@/hooks/useLogs', () => ({
  useLogs: () => ({
    data: [{ id: 'l1', level: 1, message: 'Log do cliente' }],
    isLoading: false,
    isFetching: false,
    refetch: vi.fn(),
  }),
}));

vi.mock('@/hooks/useSoftwareInventory', () => ({
  useSoftwareInventorySnapshot: () => ({
    data: { totalInstalled: 5, distinctSoftware: 3, distinctAgents: 1 },
    isLoading: false,
    isFetching: false,
    refetch: vi.fn(),
  }),
}));

vi.mock('@/hooks/useDashboardSummary', () => ({
  useDashboardSummary: () => ({ data: null, isLoading: false, isFetching: false, refetch: vi.fn() }),
}));

vi.mock('@/hooks/useDashboardRealtime', () => ({ useDashboardRealtime: vi.fn() }));
vi.mock('@/hooks/useNowTick', () => ({ useNowTick: () => Date.now() }));
vi.mock('@/hooks/useAgentAlerts', () => ({
  useSendScopeNotification: () => ({ mutateAsync: vi.fn(), isPending: false }),
  useSendAgentNotification: () => ({ mutateAsync: vi.fn(), isPending: false }),
}));
vi.mock('@/auth/authorization', () => ({
  useAuthorization: () => ({ hasAnyPermission: () => true }),
}));

vi.mock('@/components/notes/NotesPanel', () => ({ NotesPanel: () => null }));
vi.mock('@/components/entity/ClientFormModal', () => ({ ClientFormModal: () => null }));
vi.mock('@/components/entity/SiteFormModal', () => ({ SiteFormModal: () => null }));
// A listagem compartilhada tem cobertura própria; aqui só interessa o vínculo da aba.
vi.mock('./SiteList', () => ({
  default: ({ clientId }: { clientId?: string }) => (
    <div data-testid="client-sites-list" data-client-id={clientId ?? ''} />
  ),
}));
// A aba real é coberta em ScopePoliciesTab.test.tsx; aqui validamos só a integração.
vi.mock('@/components/automation/ScopePoliciesTab', () => ({
  ScopePoliciesTab: ({
    scope,
    clientId,
    clientName,
  }: {
    scope: string;
    clientId: string;
    clientName: string;
  }) => (
    <div
      data-testid="scope-policies-tab"
      data-scope={scope}
      data-client-id={clientId}
      data-client-name={clientName}
    />
  ),
}));
vi.mock('@/components/entity/CreateDeployTokenModal', () => ({ CreateDeployTokenModal: () => null }));
vi.mock('@/components/entity/DashboardSummaryCard', () => ({ DashboardSummaryCard: () => null }));
vi.mock('@/components/notifications/NotificationComposerModal', () => ({ default: () => null }));
vi.mock('@/components/agents/TransferBeforeDeleteModal', () => ({ TransferBeforeDeleteModal: () => null }));

import ClientDetail from './ClientDetail';

function LocationProbe() {
  const location = useLocation();
  return <div data-testid="location">{location.search}</div>;
}

function renderPage(search = '', queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } })) {
  return render(
    <QueryClientProvider client={queryClient}>
      <MemoryRouter initialEntries={[`/clients/c1${search}`]}>
        <Routes>
          <Route
            path="/clients/:id"
            element={
              <>
                <ClientDetail />
                <LocationProbe />
              </>
            }
          />
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

afterEach(() => cleanup());

describe('ClientDetail — abas de recursos', () => {
  it('inicia na aba Info (resumo/notas/informações) e não renderiza as demais', () => {
    renderPage();
    expect(screen.getByRole('tab', { name: /Info/ }).getAttribute('aria-selected')).toBe('true');
    // Conteúdo da aba Info: card "Informações" (o resumo e as notas são mockados).
    expect(screen.getByText('Inventário de software')).toBeTruthy();
    expect(screen.queryByText('Site Matriz')).toBeNull();
    expect(screen.queryByText('HOST-01')).toBeNull();
  });

  it('troca para a aba Sites ao clicar e sai da Info', () => {
    renderPage();
    fireEvent.click(screen.getByRole('tab', { name: /Sites/ }));
    const sitesList = screen.getByTestId('client-sites-list');
    expect(sitesList.getAttribute('data-client-id')).toBe('c1');
    expect(screen.queryByText('Inventário de software')).toBeNull();
  });

  it('mantém no card de Sites os totais de ativos e inativos', () => {
    renderPage();
    expect(screen.getByText('1 ativo · 1 inativo')).toBeTruthy();
  });

  it('troca para a aba Políticas (dentro de Config & Docs) e entrega o cliente atual ao componente', () => {
    renderPage();
    fireEvent.click(screen.getByRole('tab', { name: /Config & Docs/ }));
    const policies = screen.getByTestId('scope-policies-tab');
    expect(policies.getAttribute('data-scope')).toBe('client');
    expect(policies.getAttribute('data-client-id')).toBe('c1');
    expect(policies.getAttribute('data-client-name')).toBe('Acme');
    expect(screen.queryByText('Inventário de software')).toBeNull();
  });

  it('abre direto na aba Políticas pela querystring legada', () => {
    renderPage('?tab=policies');
    expect(screen.getByTestId('scope-policies-tab')).toBeTruthy();
    expect(screen.getByRole('tab', { name: /Config & Docs/ }).getAttribute('aria-selected')).toBe('true');
    expect(screen.getByRole('tab', { name: /Políticas/ }).getAttribute('aria-selected')).toBe('true');
  });

  it('troca para a aba Agentes ao clicar', () => {
    renderPage();
    fireEvent.click(screen.getByRole('tab', { name: /Agentes/ }));
    expect(screen.getByText('HOST-01')).toBeTruthy();
    expect(screen.queryByText('Site Matriz')).toBeNull();
  });

  it('mostra os logs ao selecionar Config & Docs → Logs', () => {
    renderPage();
    fireEvent.click(screen.getByRole('tab', { name: /Config & Docs/ }));
    fireEvent.click(screen.getByRole('tab', { name: /Logs/ }));
    expect(screen.getByText('Log do cliente')).toBeTruthy();
    expect(screen.queryByText('Site Matriz')).toBeNull();
  });

  it('abre direto na aba informada pela querystring', () => {
    renderPage('?tab=agentes');
    expect(screen.getByText('HOST-01')).toBeTruthy();
    expect(screen.getByRole('tab', { name: /Agentes/ }).getAttribute('aria-selected')).toBe('true');
    expect(screen.queryByText('Site Matriz')).toBeNull();
  });

  it('cai em Info quando o ?tab= é inválido', () => {
    renderPage('?tab=nao-existe');
    expect(screen.getByText('Inventário de software')).toBeTruthy();
    expect(screen.getByRole('tab', { name: /Info/ }).getAttribute('aria-selected')).toBe('true');
  });

  it('usa o StatCard para trocar de aba', () => {
    renderPage();
    fireEvent.click(screen.getByRole('button', { name: /Agentes/ }));
    expect(screen.getByText('HOST-01')).toBeTruthy();
  });

  it('preserva ?window= ao trocar de aba', () => {
    renderPage('?window=7d');
    fireEvent.click(screen.getByRole('tab', { name: /Chamados/ }));
    const location = screen.getByTestId('location').textContent ?? '';
    expect(location).toContain('window=7d');
    expect(location).toContain('tab=chamados');
  });

  it('Atualizar do cabeçalho invalida a lista de Sites e as Políticas', () => {
    const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const invalidate = vi.spyOn(queryClient, 'invalidateQueries');
    renderPage('', queryClient);

    fireEvent.click(screen.getByRole('button', { name: /Atualizar/ }));

    expect(invalidate).toHaveBeenCalledWith({ queryKey: ['sites'] });
    expect(invalidate).toHaveBeenCalledWith({ queryKey: ['automationTasks'] });
  });

  it('menu compacto de ações no mobile abre, exibe itens e fecha com Escape', () => {
    renderPage('');

    const trigger = screen.getByRole('button', { name: 'Mais ações' });
    expect(trigger.getAttribute('aria-expanded')).toBe('false');

    fireEvent.click(trigger);

    expect(trigger.getAttribute('aria-expanded')).toBe('true');
    const menu = screen.getByRole('menu', { name: 'Ações do cliente' });
    expect(within(menu).getByRole('menuitem', { name: /Notificar/ })).toBeTruthy();
    expect(within(menu).getByRole('menuitem', { name: /Conhecimento/ })).toBeTruthy();
    expect(within(menu).getByRole('menuitem', { name: /Editar/ })).toBeTruthy();
    expect(within(menu).getByRole('menuitem', { name: /Excluir cliente/ })).toBeTruthy();

    fireEvent.keyDown(document, { key: 'Escape' });
    expect(screen.queryByRole('menu', { name: 'Ações do cliente' })).toBeNull();
    expect(trigger.getAttribute('aria-expanded')).toBe('false');
  });
});

describe('ClientDetail — ações em massa na aba Agentes', () => {
  it('mostra a barra de ações ao selecionar um agente', () => {
    renderPage('?tab=agentes');
    expect(screen.queryByRole('region', { name: /Ações em massa/ })).toBeNull();

    fireEvent.click(screen.getByRole('checkbox', { name: 'Selecionar HOST-01' }));

    const bar = screen.getByRole('region', { name: /Ações em massa/ });
    expect(bar.textContent).toContain('1 selecionado(s)');
    // Escopo na barra: o cabeçalho da página também tem um botão "Notificar"
    // (broadcast para o cliente inteiro).
    for (const label of ['Notificar', 'Reiniciar', 'Desligar', 'Ligar', 'Atualizar agente', 'Atualizar inventário']) {
      expect(within(bar).getByRole('button', { name: new RegExp(label) })).toBeTruthy();
    }
  });

  it('usa "Selecionar todos" e limpa a seleção', () => {
    renderPage('?tab=agentes');
    fireEvent.click(screen.getByRole('checkbox', { name: /Selecionar todos os agentes visíveis/ }));
    expect(screen.getByRole('region', { name: /Ações em massa/ }).textContent).toContain('1 selecionado(s)');

    fireEvent.click(screen.getByRole('button', { name: /Limpar seleção/ }));
    expect(screen.queryByRole('region', { name: /Ações em massa/ })).toBeNull();
  });
});
