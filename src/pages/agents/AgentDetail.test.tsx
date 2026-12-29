import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';

/**
 * AgentDetail: a página do agente ganhou a mesma barra de abas de
 * Clientes/Sites (DetailTabs). A aba principal é "Info" e deve abrir por
 * padrão, em duas colunas (dados do host + anotações fixadas). O antigo card
 * "Histórico de labels" virou aba. Aqui garantimos a aba inicial, a troca por
 * clique e o deep-link por ?tab= para as novas abas.
 */

const { refreshDataMock, recoverMock } = vi.hoisted(() => ({
  refreshDataMock: vi.fn(),
  // Recuperação de fábrica pelo menu "Ações" do detalhe.
  recoverMock: vi.fn(),
}));

vi.mock('@/api', () => ({
  ApiError: class ApiError extends Error {},
  agentUpdatesApi: {},
  agentsApi: { refreshData: refreshDataMock },
  // Usado pelo resumo de campos customizados (customFieldSchemaValue).
  formatCustomFieldValue: (value: unknown) =>
    value === null || value === undefined ? '' : String(value),
}));

vi.mock('@/utils/labels', () => ({
  getLogLevelMeta: () => ({ label: 'Info', color: 'slate' }),
  getTicketPriorityMeta: () => ({ label: 'Baixa', color: 'slate' }),
}));

vi.mock('@/hooks/useAgents', () => ({
  useAgent: () => ({
    data: {
      id: 'a1',
      hostname: 'AORUSAXV2',
      displayName: 'AORUSAXV2',
      operatingSystem: 'Windows 11 Pro',
      osVersion: '10.0 (25H2)',
      agentVersion: '1.2.1',
      commitHash: '1b1b344',
      lastIpAddress: '192.168.10.77',
      loggedUser: 'CORP\\pedro',
      loggedUserSince: '2026-04-10T20:48:36Z',
      lastSeen: '2026-04-10T20:48:36Z',
      lastSeenAt: '2026-04-10T20:48:36Z',
      isOnline: true,
      zeroTouchPending: false,
    },
    isLoading: false,
    isError: false,
    refetch: vi.fn(),
  }),
  useAgentHardware: () => ({
    data: {
      disks: [],
      networkAdapters: [],
      memoryModules: [],
      hardware: {
        manufacturer: 'Gigabyte Technology Co., Ltd.',
        model: 'B650 AORUS ELITE AX V2',
        processor: 'AMD Ryzen',
        processorCores: 8,
        processorThreads: 16,
      },
    },
    isLoading: false,
    isError: false,
    refetch: vi.fn(),
  }),
  useAgentHardwareComponents: () => ({
    // Contagens distintas de propósito: o badge da aba unificada deve refletir
    // a sub-aba ativa (não a soma 3).
    data: { printers: [], startupItems: [{}, {}], scheduledTasks: [{}] },
    isFetching: false,
    refetch: vi.fn(),
  }),
  useAgentListeningPortsPage: () => ({ data: { items: [], totalCount: 0, hasMore: false } }),
  useAgentOpenSocketsPage: () => ({ data: { items: [], totalCount: 0, hasMore: false } }),
  useAgentSoftwarePage: () => ({ data: { items: [], totalCount: 42, totalPages: 1 } }),
  useAgentSoftwareSnapshot: () => ({
    data: { totalInstalled: 0, updateAvailableCount: 0, lastCollectedAt: null },
    isLoading: false,
  }),
  useApproveZeroTouch: () => ({ isPending: false, mutate: vi.fn() }),
  useDeleteAgent: () => ({ isPending: false, mutate: vi.fn() }),
  useRestartAgent: () => ({ isPending: false, mutate: vi.fn() }),
  useShutdownAgent: () => ({ isPending: false, mutate: vi.fn() }),
  usePowerAction: () => ({ isPending: false, mutate: vi.fn() }),
  useWakeOnLan: () => ({ isPending: false, mutate: vi.fn() }),
  useRecoverAgent: () => ({ isPending: false, mutateAsync: recoverMock }),
  useSetAgentMachineType: () => ({ isPending: false, mutate: vi.fn() }),
}));

// Aba "Atualizações": o painel/hook usam react-query. Stub para o teste de abas
// não precisar de QueryClientProvider (a página sempre chama o snapshot p/ badge).
vi.mock('@/hooks/useAgentWindowsUpdates', () => ({
  useAgentWindowsUpdates: () => ({ data: { items: [], totalCount: 0, page: 1, pageSize: 25, pendingCount: 0, installedCount: 0 }, isLoading: false, isError: false, refetch: vi.fn() }),
  useApproveAgentPendingWindowsUpdates: () => ({ mutateAsync: vi.fn(), isPending: false }),
  useAgentWindowsUpdateSnapshot: () => ({
    data: {
      agentId: 'a1',
      pendingCount: 0,
      installedCount: 0,
      deniedCount: 0,
      approvedCount: 0,
      scanStatus: 'ok',
      scanError: null,
      scanDurationMs: null,
      lastCollectedAt: null,
      pendingReboot: false,
      pendingRebootReasons: [],
      rebootCheckedAt: null,
    },
    isLoading: false,
  }),
  useScanAgentWindowsUpdates: () => ({ isPending: false, mutateAsync: vi.fn() }),
  useSetAgentWindowsUpdateApproval: () => ({ isPending: false, mutateAsync: vi.fn() }),
  useInstallAgentWindowsUpdate: () => ({ isPending: false, mutateAsync: vi.fn() }),
  useInstallApprovedWindowsUpdates: () => ({ isPending: false, mutateAsync: vi.fn() }),
  useBulkAgentWindowsUpdates: () => ({ isPending: false, mutateAsync: vi.fn() }),
}));

// O card de campos customizados tem teste próprio e depende de react-query/API;
// aqui ele é substituído para o teste da página continuar focado nas abas.
vi.mock('@/components/custom-fields/AgentCustomFieldsCard', () => ({
  AgentCustomFieldsCard: () => null,
}));

// Schema dos campos do agente: um destacado (aparece no card "Informações") e um
// comum (aparece somente na aba "Extras").
vi.mock('@/hooks/useCustomFields', () => ({
  useAgentCustomFieldSchema: () => ({
    data: [
      {
        definitionId: 'd1',
        name: 'anydesk',
        label: 'ID do anydesk',
        isPinned: true,
        isSecret: false,
        valueJson: JSON.stringify('1602799292'),
      },
      {
        definitionId: 'd2',
        name: 'teamviewer_id',
        label: 'TeamViewer ID',
        isPinned: false,
        isSecret: false,
        valueJson: 'null',
      },
    ],
    isLoading: false,
    isError: false,
  }),
  useUpsertAgentCustomFieldValue: () => ({ mutateAsync: vi.fn(), isPending: false }),
}));

// Aba "Sensores": o painel e os hooks usam react-query; o teste de abas só
// precisa que o painel exista como aba (o fetch seria undefined de qualquer forma).
vi.mock('@/hooks/useSensors', () => ({
  useAgentSensors: () => ({
    data: undefined,
    isLoading: false,
    isError: false,
    isFetching: false,
    refetch: vi.fn(),
  }),
  useRunSensors: () => ({ mutateAsync: vi.fn(), isPending: false }),
  useSyncSensorsNow: () => ({ mutateAsync: vi.fn(), isPending: false }),
  useCreateSensor: () => ({ mutateAsync: vi.fn(), isPending: false }),
  useUpdateSensor: () => ({ mutateAsync: vi.fn(), isPending: false }),
  useDeleteSensor: () => ({ mutateAsync: vi.fn(), isPending: false }),
  useMuteSensor: () => ({ mutateAsync: vi.fn(), isPending: false }),
  usePinSensor: () => ({ mutateAsync: vi.fn(), isPending: false }),
  useResetSensorState: () => ({ mutateAsync: vi.fn(), isPending: false }),
  useSensorDefinitions: () => ({ data: [], isLoading: false }),
  useSensorEvents: () => ({ data: { items: [] }, isLoading: false, isError: false }),
  useSensorChannelCatalog: () => ({
    data: undefined,
    isLoading: false,
    isError: false,
    refetch: vi.fn(),
  }),
  useSensorsFleetSummary: () => ({
    data: undefined,
    isLoading: false,
    isError: false,
    isFetching: false,
    refetch: vi.fn(),
  }),
}));

// Realtime da aba Sensores usa useQueryClient (o teste não monta QueryClientProvider).
vi.mock('@/hooks/useSensorsRealtime', () => ({ useSensorsRealtime: () => {} }));

vi.mock('@/hooks/useAutomation', () => ({
  useForceAutomationSync: () => ({ mutateAsync: vi.fn(), isPending: false }),
  // A página passou a usar este hook (executar tarefa agora) e o mock não o
  // expunha: vi.mock substitui o módulo inteiro, então a ausência derrubava as
  // 35 provas com "No useRunAutomationTaskNow export is defined on the mock".
  // A página chama mutateAsync (AgentDetail.tsx:383), por isso os dois.
  useRunAutomationTaskNow: () => ({ mutateAsync: vi.fn(), mutate: vi.fn(), isPending: false }),
  useAgentAutomationPolicies: () => ({
    data: {
      agentId: 'a1',
      policyFingerprint: 'abc123def4567890',
      generatedAt: '2026-10-08T00:00:00Z',
      taskCount: 3,
      tasks: [],
      preloadPackages: [],
    },
    isLoading: false,
    isError: false,
    isFetching: false,
    refetch: vi.fn(),
  }),
}));
vi.mock('@/hooks/useTickets', () => ({ useTickets: () => ({ data: { items: [] }, isLoading: false }) }));
vi.mock('@/hooks/useLogs', () => ({ useLogs: () => ({ data: [], isLoading: false }) }));
vi.mock('@/hooks/useNowTick', () => ({ useNowTick: () => Date.now() }));
vi.mock('@/hooks/useAgentAlerts', () => ({
  useSendAgentNotification: () => ({ isPending: false, mutate: vi.fn() }),
}));
vi.mock('@/auth/authorization', () => ({
  useAuthorization: () => ({ hasAnyPermission: () => true }),
}));
vi.mock('@/stores/heartbeatStore', () => ({
  useAgentHeartbeat: () => null,
  useAgentHeartbeatSummary: () => '',
  isHeartbeatTimestampFresh: () => false,
}));
vi.mock('@/modules/agent-labels/api', () => ({
  agentLabelsApi: {
    getAgentLabels: vi.fn().mockResolvedValue([]),
    getRules: vi.fn().mockResolvedValue([]),
    getDistinctLabels: vi.fn().mockResolvedValue([]),
    getHistory: vi.fn().mockResolvedValue([
      {
        id: 'h1',
        label: 'Windows',
        action: 'Applied',
        occurredAt: '2026-04-10T20:48:36Z',
        ruleName: 'Servidores',
        actor: 'system',
        reason: null,
      },
    ]),
    addManualLabel: vi.fn(),
    removeManualLabel: vi.fn(),
  },
}));

vi.mock('./remoteDebugLauncher', () => ({ openRemoteDebugPopup: vi.fn() }));
vi.mock('./remoteSessionLauncher', () => ({ openRemoteSessionPopup: vi.fn() }));
vi.mock('@/components/agents/PowerActionModal', () => ({ default: () => null }));
vi.mock('@/components/agents/AgentNotificationModal', () => ({ default: () => null }));
vi.mock('@/components/agents/WakeOnLanModal', () => ({ default: () => null }));
vi.mock('@/components/agents/AgentStartupItemsPanel', () => ({ default: () => null }));
vi.mock('@/components/agents/AgentScheduledTasksPanel', () => ({ default: () => null }));
vi.mock('@/components/agents/AgentPoliciesPanel', () => ({ default: () => null }));
vi.mock('@/components/agents/AgentSensorsPanel', () => ({ default: () => null }));
vi.mock('@/components/agents/AgentAppInstallModal', () => ({
  AgentAppInstallModal: ({ open }: { open?: boolean }) =>
    open ? <div data-testid="agent-app-install-modal" /> : null,
}));
vi.mock('@/components/notes/NotesPanel', () => ({
  NotesPanel: () => <div data-testid="notes-panel">Notas</div>,
}));
vi.mock('@/components/notes/PinnedNotesCard', () => ({
  PinnedNotesCard: () => <div data-testid="pinned-notes">Anotações fixadas</div>,
}));

import AgentDetail from './AgentDetail';

function LocationProbe() {
  const location = useLocation();
  return <div data-testid="location">{location.search}</div>;
}

async function renderPage(search = '') {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const result = render(
    <QueryClientProvider client={queryClient}>
      <MemoryRouter initialEntries={[`/agents/a1${search}`]}>
        <Routes>
          <Route
            path="/agents/:id"
            element={
              <>
                <AgentDetail />
                <LocationProbe />
              </>
            }
          />
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  );
  // Drena o carregamento assíncrono das labels para evitar updates fora de act().
  await act(async () => {});
  return result;
}

afterEach(() => {
  refreshDataMock.mockReset();
  recoverMock.mockReset();
  cleanup();
});

describe('AgentDetail — abas do agente', () => {
  it('abre na aba principal Info com os dados do host e as anotações fixadas', async () => {
    await renderPage();
    const infoTab = screen.getByRole('tab', { name: /^Info$/ });
    expect(infoTab.getAttribute('aria-selected')).toBe('true');
    expect(screen.getByText('192.168.10.77')).toBeTruthy();
    expect(screen.getByTestId('pinned-notes')).toBeTruthy();
    expect(screen.queryByTestId('notes-panel')).toBeNull();
    // As abas mostram apenas o título — sem contadores ao lado do rótulo.
    expect(screen.getByRole('tab', { name: /Aplicativos/ }).textContent).toBe('Aplicativos');
    expect(screen.getByRole('tab', { name: /^Labels/ }).textContent).toBe('Labels');
    // Portas/Conexões e Inicialização/Tarefas saíram da barra principal: 13 abas
    // (incluindo "Extras", "Atualizações" e "Sensores").
    expect(screen.getAllByRole('tab')).toHaveLength(13);
  });

  it('mostra o usuário logado no card Informações', async () => {
    await renderPage();

    expect(screen.getByText('Usuário logado')).toBeTruthy();
    expect(screen.getByText('CORP\\pedro')).toBeTruthy();
    // Início da sessão também aparece ("· desde ...").
    expect(screen.getByText(/desde/)).toBeTruthy();
  });

  it('troca para a aba Anotações ao clicar', async () => {
    await renderPage();
    fireEvent.click(screen.getByRole('tab', { name: /Anotações/ }));
    expect(screen.getByTestId('notes-panel')).toBeTruthy();
    expect(screen.queryByTestId('pinned-notes')).toBeNull();
  });

  it('troca para a aba Labels ao clicar', async () => {
    await renderPage();
    fireEvent.click(screen.getByRole('tab', { name: /^Labels/ }));
    expect(await screen.findByText('Windows')).toBeTruthy();
  });

  it('abre direto na aba informada pela querystring', async () => {
    await renderPage('?tab=anotacoes');
    expect(screen.getByRole('tab', { name: /Anotações/ }).getAttribute('aria-selected')).toBe('true');
    expect(screen.getByTestId('notes-panel')).toBeTruthy();
  });

  it('cai na aba Info quando o ?tab= é inválido', async () => {
    await renderPage('?tab=nao-existe');
    expect(screen.getByRole('tab', { name: /^Info$/ }).getAttribute('aria-selected')).toBe('true');
    expect(screen.getByTestId('pinned-notes')).toBeTruthy();
  });

  it('mantém os deep links antigos das abas de dados', async () => {
    await renderPage('?tab=aplicativos');
    expect(screen.getByRole('tab', { name: /Aplicativos/ }).getAttribute('aria-selected')).toBe('true');
    expect(screen.queryByTestId('pinned-notes')).toBeNull();
  });

  it('unifica adaptadores, portas e conexões na aba Rede', async () => {
    await renderPage('?tab=rede');

    expect(screen.getByRole('tab', { name: /^Rede/ }).getAttribute('aria-selected')).toBe('true');
    expect(screen.getByRole('tab', { name: /Adaptadores/ }).getAttribute('aria-selected')).toBe('true');
    expect(screen.getByRole('tab', { name: /Portas em Escuta/ })).toBeTruthy();
    expect(screen.getByRole('tab', { name: /Conexões Abertas/ })).toBeTruthy();
    expect(screen.getByText('Nenhum adaptador de rede coletado para este agente.')).toBeTruthy();
  });

  it('abre a sub-aba de portas pelo deep link legado', async () => {
    await renderPage('?tab=portas-em-escuta');

    expect(screen.getByRole('tab', { name: /^Rede/ }).getAttribute('aria-selected')).toBe('true');
    expect(screen.getByRole('tab', { name: /Portas em Escuta/ }).getAttribute('aria-selected')).toBe('true');
    expect(screen.getByRole('heading', { name: 'Portas em Escuta' })).toBeTruthy();
  });

  it('troca para Conexões Abertas dentro da aba Rede', async () => {
    await renderPage('?tab=rede');
    fireEvent.click(screen.getByRole('tab', { name: /Conexões Abertas/ }));

    expect(screen.getByRole('tab', { name: /Conexões Abertas/ }).getAttribute('aria-selected')).toBe('true');
    expect(screen.getByRole('heading', { name: 'Conexões Abertas' })).toBeTruthy();
  });

  it('unifica inicialização e tarefas agendadas na aba Autoruns', async () => {
    await renderPage('?tab=execucao-automatica');

    expect(screen.getByRole('tab', { name: /Autoruns/ }).getAttribute('aria-selected')).toBe('true');
    expect(screen.getByRole('tab', { name: /^Inicialização/ }).getAttribute('aria-selected')).toBe('true');
    expect(screen.getByRole('tab', { name: /Tarefas Agendadas/ })).toBeTruthy();
  });

  it('abre a sub-aba de tarefas pelo deep link legado ?tab=tarefas-agendadas', async () => {
    await renderPage('?tab=tarefas-agendadas');

    expect(screen.getByRole('tab', { name: /Autoruns/ }).getAttribute('aria-selected')).toBe('true');
    expect(screen.getByRole('tab', { name: /Tarefas Agendadas/ }).getAttribute('aria-selected')).toBe('true');
    expect(screen.getByRole('tab', { name: /^Inicialização/ }).getAttribute('aria-selected')).toBe('false');
  });

  it('abre a sub-aba de inicialização pelo deep link legado ?tab=inicializacao', async () => {
    await renderPage('?tab=inicializacao');

    expect(screen.getByRole('tab', { name: /Autoruns/ }).getAttribute('aria-selected')).toBe('true');
    expect(screen.getByRole('tab', { name: /^Inicialização/ }).getAttribute('aria-selected')).toBe('true');
  });

  it('aba unificada Autoruns não exibe contador no rótulo', async () => {
    await renderPage('?tab=tarefas-agendadas');

    const autoruns = screen.getByRole('tab', { name: /Autoruns/ });
    expect(autoruns.textContent).toBe('Autoruns');
  });

  it('aba Autoruns mantém apenas o título na sub-aba de inicialização', async () => {
    await renderPage('?tab=inicializacao');

    const autoruns = screen.getByRole('tab', { name: /Autoruns/ });
    expect(autoruns.textContent).toBe('Autoruns');
  });

  it('abre a aba Políticas pelo deep link', async () => {
    await renderPage('?tab=politicas');

    const tab = screen.getByRole('tab', { name: /Políticas/ });
    expect(tab.getAttribute('aria-selected')).toBe('true');
    expect(tab.textContent).toBe('Políticas');
  });

  it('abre a aba Sensores pelo deep link', async () => {
    await renderPage('?tab=sensores');

    const tab = screen.getByRole('tab', { name: /Sensores/ });
    expect(tab.getAttribute('aria-selected')).toBe('true');
    expect(tab.textContent).toBe('Sensores');
  });

  it('troca para Tarefas Agendadas dentro da aba Autoruns', async () => {
    await renderPage('?tab=execucao-automatica');
    fireEvent.click(screen.getByRole('tab', { name: /Tarefas Agendadas/ }));

    expect(screen.getByRole('tab', { name: /Tarefas Agendadas/ }).getAttribute('aria-selected')).toBe('true');
    expect(screen.getByRole('tab', { name: /^Inicialização/ }).getAttribute('aria-selected')).toBe('false');
  });

  it('resume no card Informações apenas os campos customizados destacados', async () => {
    await renderPage();

    expect(screen.getByText('ID do anydesk:')).toBeTruthy();
    expect(screen.getByText('1602799292')).toBeTruthy();
    // Campo sem destaque fica fora do card (aparece na aba completa).
    expect(screen.queryByText('TeamViewer ID:')).toBeNull();
  });

  it('abre a aba Extras pelo deep link', async () => {
    await renderPage('?tab=campos-customizados');

    const tab = screen.getByRole('tab', { name: /Extras/ });
    expect(tab.getAttribute('aria-selected')).toBe('true');
    expect(tab.textContent).toBe('Extras');
    expect(screen.queryByTestId('pinned-notes')).toBeNull();
  });

  it('a aba Extras não deixa card vazio pendurado', async () => {
    const { container } = await renderPage('?tab=campos-customizados');

    expect(screen.getByRole('tab', { name: /Extras/ }).getAttribute('aria-selected')).toBe('true');
    // O wrapper ".surface-card" das abas de tabela não deve ser montado nesta aba.
    expect(container.querySelector('#agent-tabs-panel .surface-card')).toBeNull();

    // Controle: nas abas de tabela o wrapper existe — garante que o seletor
    // acima realmente detectaria o card vazio (regressão pega de verdade).
    cleanup();
    const tableTab = await renderPage('?tab=aplicativos');
    expect(tableTab.container.querySelector('#agent-tabs-panel .surface-card')).not.toBeNull();
  });

  it('navega para a aba Extras e atualiza a URL', async () => {
    await renderPage();
    fireEvent.click(screen.getByRole('tab', { name: /Extras/ }));

    expect(screen.getByRole('tab', { name: /Extras/ }).getAttribute('aria-selected')).toBe('true');
    expect(screen.getByTestId('location').textContent).toContain('tab=campos-customizados');
  });

  it('o botão de instalar aplicativo abre o modal da loja', async () => {
    await renderPage('?tab=aplicativos');

    fireEvent.click(screen.getByRole('button', { name: /Instalar aplicativo/ }));

    expect(screen.getByTestId('agent-app-install-modal')).toBeTruthy();
  });

  it('mantém os StatCards visíveis nas abas de dados e exibe filtros na aba Logs', async () => {
    await renderPage('?tab=logs');

    expect(screen.getByText('MachineScore')).toBeTruthy();
    expect(screen.getByText('Memória RAM')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Erros' })).toBeTruthy();
    expect(screen.getByPlaceholderText('Filtrar logs por mensagem...')).toBeTruthy();
  });

  it('exibe seção de labels ativas na aba Labels', async () => {
    await renderPage('?tab=historico-de-labels');

    expect(screen.getByText(/Labels ativas/)).toBeTruthy();
  });
});

describe('AgentDetail — menu "Ações" e recoleta de inventário', () => {
  function openActionsMenu() {
    fireEvent.click(screen.getByRole('button', { name: /Ações/ }));
  }

  /**
   * Abre o submenu "Avançado" do menu de ações (inventário, debug, reinícios
   * especiais e Recovery). O gatilho revela os itens no hover.
   */
  function openAdvancedSubmenu() {
    const label = screen.getByText('Avançado');
    const wrapper = label.closest('div.relative.flex');
    expect(wrapper).not.toBeNull();
    fireEvent.mouseOver(wrapper as HTMLElement);
    return screen.getByRole('menu', { name: 'Opções avançadas' });
  }

  it('oferece "Recoletar inventário" no menu de ações', async () => {
    await renderPage();

    openActionsMenu();
    openAdvancedSubmenu();

    const item = screen.getByRole('button', { name: /Recoletar inventário/ }) as HTMLButtonElement;
    expect(item.disabled).toBe(false);
  });

  it('abre a confirmação em vez de disparar direto', async () => {
    await renderPage();

    openActionsMenu();
    openAdvancedSubmenu();
    fireEvent.click(screen.getByRole('button', { name: /Recoletar inventário/ }));

    // O diálogo existe sobretudo para permitir desmarcar o Windows Update.
    expect(refreshDataMock).not.toHaveBeenCalled();
    expect(screen.getByText('Serão coletados e enviados ao servidor:')).toBeTruthy();
  });

  it('envia as OITO flags true ao confirmar (recoleta completa)', async () => {
    refreshDataMock.mockResolvedValue({ success: true, commandId: 'c1', sent: true, queued: false, status: 'Sent' });
    await renderPage();

    openActionsMenu();
    openAdvancedSubmenu();
    fireEvent.click(screen.getByRole('button', { name: /Recoletar inventário/ }));
    fireEvent.click(screen.getByRole('button', { name: 'Recoletar' }));

    await waitFor(() => expect(refreshDataMock).toHaveBeenCalledTimes(1));
    const [agentId, flags] = refreshDataMock.mock.calls[0] as [string, Record<string, boolean>];

    expect(agentId).toBe('a1');
    expect(flags).toEqual({
      listeningPorts: true,
      openConnections: true,
      software: true,
      printers: true,
      hardware: true,
      startupItems: true,
      scheduledTasks: true,
      windowsUpdates: true,
    });
  });

  it('permite desmarcar a varredura de Windows Update', async () => {
    refreshDataMock.mockResolvedValue({ success: true, commandId: 'c1', sent: true, queued: false, status: 'Sent' });
    await renderPage();

    openActionsMenu();
    openAdvancedSubmenu();
    fireEvent.click(screen.getByRole('button', { name: /Recoletar inventário/ }));
    fireEvent.click(screen.getByLabelText(/Incluir varredura de Windows Update/i));
    fireEvent.click(screen.getByRole('button', { name: 'Recoletar' }));

    await waitFor(() => expect(refreshDataMock).toHaveBeenCalledTimes(1));
    const [, flags] = refreshDataMock.mock.calls[0] as [string, Record<string, boolean>];

    expect(flags.windowsUpdates).toBe(false);
    expect(flags.hardware).toBe(true);
  });

  // ── Recovery ───────────────────────────────────────────────────────────────

  it('oferece "Recovery" no menu de ações', async () => {
    await renderPage();

    openActionsMenu();
    openAdvancedSubmenu();

    const item = screen.getByRole('button', { name: /Recovery/ }) as HTMLButtonElement;
    expect(item.disabled).toBe(false);
  });

  it('abre a confirmação em vez de disparar direto', async () => {
    await renderPage();

    openActionsMenu();
    openAdvancedSubmenu();
    fireEvent.click(screen.getByRole('button', { name: /Recovery/ }));

    // Ação irreversível no cliente: exige confirmação com o nome do agente.
    expect(recoverMock).not.toHaveBeenCalled();
    expect(screen.getByText(/Recovery: limpar configuração local do agente/i)).toBeTruthy();
  });

  it('fecha o menu de ações ao escolher uma ação do Avançado', async () => {
    await renderPage();

    openActionsMenu();
    openAdvancedSubmenu();
    fireEvent.click(screen.getByRole('button', { name: /Ver debug/ }));

    // Sem isto o menu ficaria aberto por cima da janela que a ação abre —
    // comportamento diferente de todos os outros itens deste menu.
    await waitFor(() => expect(screen.queryByRole('menu')).toBeNull());
  });

  it('não reabre o submenu Avançado já expandido depois de fechar o menu', async () => {
    await renderPage();

    openActionsMenu();
    openAdvancedSubmenu();
    expect(screen.getByRole('menu', { name: 'Opções avançadas' })).toBeTruthy();

    // Fecha clicando fora do wrapper do menu.
    fireEvent.mouseDown(document.body);
    await waitFor(() => expect(screen.queryByRole('menu')).toBeNull());

    // O estado do submenu é do componente PAI: sem reset ele voltaria aberto.
    openActionsMenu();
    expect(screen.queryByRole('menu', { name: 'Opções avançadas' })).toBeNull();
    expect(screen.getByRole('menuitem', { name: /Avançado/ }).getAttribute('aria-expanded')).toBe('false');
  });

  it('exige digitar o nome do agente para confirmar', async () => {
    await renderPage();

    openActionsMenu();
    openAdvancedSubmenu();
    fireEvent.click(screen.getByRole('button', { name: /Recovery/ }));

    const confirmar = screen.getByRole('button', { name: /Executar Recovery/ }) as HTMLButtonElement;
    expect(confirmar.disabled).toBe(true);

    // O diálogo é o único textbox do teste (a página não tem busca aqui).
    const dialog = screen.getByRole('dialog');
    fireEvent.change(within(dialog).getByRole('textbox'), { target: { value: 'AORUSAXV2' } });
    expect(confirmar.disabled).toBe(false);
  });

  it('confirmar dispara a recuperação do agente aberto', async () => {
    recoverMock.mockResolvedValue({ sent: true, queued: false, message: 'enviado' });
    await renderPage();

    openActionsMenu();
    openAdvancedSubmenu();
    fireEvent.click(screen.getByRole('button', { name: /Recovery/ }));
    const dialog = screen.getByRole('dialog');
    fireEvent.change(within(dialog).getByRole('textbox'), { target: { value: 'AORUSAXV2' } });
    fireEvent.click(screen.getByRole('button', { name: /Executar Recovery/ }));

    await waitFor(() => expect(recoverMock).toHaveBeenCalledWith('a1'));
  });
});
