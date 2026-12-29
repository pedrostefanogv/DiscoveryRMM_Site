import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

/**
 * Lista de agentes: catálogo x lixeira (restaurar / excluir definitivamente),
 * confirmação por digitação e coerência da contagem de labels com a lista.
 */

const { restoreMock, purgeMock, deleteMock, deletedParamsMock, heartbeatsMock, statusFlag, permissionFlag, customFieldMapMock, refreshDataMock, recoverMock, toastSuccessMock, toastErrorMock } = vi.hoisted(() => ({
  restoreMock: vi.fn(),
  purgeMock: vi.fn(),
  deleteMock: vi.fn(),
  // Recuperação de fábrica pelo menu de contexto (POST /recovery).
  recoverMock: vi.fn(),
  // Recoleta de inventário pelo menu de contexto (POST refresh-data).
  refreshDataMock: vi.fn(),
  toastSuccessMock: vi.fn(),
  toastErrorMock: vi.fn(),
  deletedParamsMock: vi.fn(),
  heartbeatsMock: new Map<string, unknown>(),
  // Controla o status online dos cards/menu em cada teste.
  // `online` mantém os dois predicados juntos (comportamento padrão dos testes).
  // `onlineNow`/`possiblyOnline` permitem DIVERGI-los para cobrir a janela em que
  // a UI já considera a máquina offline mas o status do servidor ainda diz Online.
  statusFlag: { online: true, onlineNow: null as boolean | null, possiblyOnline: null as boolean | null },
  // Controla a permissão devolvida por useAuthorization em cada teste.
  permissionFlag: { allowed: true },
  // Mapa de campos customizados real: permite exercitar o filtro avançado.
  customFieldMapMock: {
    definitions: [
      { definitionId: 'd1', name: 'anydesk', label: 'ID do anydesk', dataType: 0, allowAgentWrite: true },
      { definitionId: 'd2', name: 'ativo', label: 'Ativo', dataType: 3, allowAgentWrite: false },
    ],
    values: [
      { definitionId: 'd1', agentId: 'a1', valueJson: '"123 456 789"' },
      { definitionId: 'd1', agentId: 'a2', valueJson: '"999 888 777"' },
    ],
  },
}));

const activeAgent = {
  id: 'a1',
  clientId: 'c1',
  siteId: 's1',
  hostname: 'ATIVO-01',
  displayName: 'ATIVO-01',
  operatingSystem: 'Windows 11 Pro',
  osVersion: '10.0 (25H2)',
  agentVersion: '1.0.0',
  commitHash: null,
  isOnline: true,
  lastSeen: '2026-01-01T00:00:00Z',
  lastSeenAt: '2026-01-01T00:00:00Z',
  lastIpAddress: '10.0.0.1',
  loggedUser: 'pedro.silva',
  createdAt: '2026-01-01T00:00:00Z',
  updatedAt: '2026-01-01T00:00:00Z',
};

const secondAgent = { ...activeAgent, id: 'a2', hostname: 'ATIVO-02', displayName: 'ATIVO-02', lastIpAddress: '10.0.0.2', loggedUser: 'maria.souza' };

const deletedAgent = {
  ...activeAgent,
  id: 'a3',
  hostname: 'EXCLUIDO-01',
  displayName: 'EXCLUIDO-01',
  isOnline: false,
  deletedAt: '2026-09-20T10:00:00Z',
};

vi.mock('@tanstack/react-query', () => ({
  // A lista monta uma query por cliente; devolvemos os mesmos agentes ativos.
  useQueries: (options: { queries: unknown[] }) =>
    options.queries.map(() => ({ data: [activeAgent, secondAgent], isLoading: false })),
  // A página importa os hooks de Windows Update (useAgentWindowsUpdates), cujo
  // invalidador chama useQueryClient(). Sem estes dois stubs o import do módulo
  // explode com "No useQueryClient export is defined on the mock" e TODOS os
  // testes do arquivo falham — não é um problema do menu em si.
  useQueryClient: () => ({ invalidateQueries: vi.fn() }),
  useMutation: (options: { mutationFn?: unknown }) => ({
    mutateAsync: vi.fn(),
    mutate: vi.fn(),
    isPending: false,
    mutationFn: options?.mutationFn,
  }),
}));

vi.mock('@/api', () => ({
  ApiError: class ApiError extends Error {
    status: number;
    constructor(status: number, message: string) {
      super(message);
      this.status = status;
      this.name = 'ApiError';
    }
  },
  agentsApi: { listByClient: vi.fn(), refreshData: refreshDataMock },
  agentUpdatesApi: { forceAgentCheck: vi.fn() },
}));

vi.mock('react-hot-toast', () => ({
  default: { success: toastSuccessMock, error: toastErrorMock },
}));

vi.mock('@/hooks/useAgents', () => ({
  useDeleteAgent: () => ({ mutateAsync: deleteMock, isPending: false }),
  useSetAgentMachineType: () => ({ mutate: vi.fn(), isPending: false }),
  useRestoreAgent: () => ({ mutateAsync: restoreMock, isPending: false }),
  usePurgeAgent: () => ({ mutateAsync: purgeMock, isPending: false }),
  useRequestDecommission: () => ({ mutateAsync: vi.fn(), isPending: false }),
  useDeletedAgents: (params: { page?: number }) => {
    deletedParamsMock(params);
    return {
      data: { items: [deletedAgent], total: 250, page: params?.page ?? 1, pageSize: 200 },
      isLoading: false,
      isError: false,
      refetch: vi.fn(),
    };
  },
  useApproveZeroTouch: () => ({ mutateAsync: vi.fn(), isPending: false }),
  useRestartAgent: () => ({ mutateAsync: vi.fn(), isPending: false }),
  useShutdownAgent: () => ({ mutateAsync: vi.fn(), isPending: false }),
  usePowerAction: () => ({ mutateAsync: vi.fn(), isPending: false }),
  useWakeOnLan: () => ({ mutateAsync: vi.fn(), isPending: false }),
  useRecoverAgent: () => ({ mutateAsync: recoverMock, isPending: false }),
  getDeleteAgentErrorMessage: (error: unknown) => (error instanceof Error ? error.message : 'erro'),
  getPurgeAgentErrorMessage: (error: unknown) => (error instanceof Error ? error.message : 'erro'),
}));

vi.mock('@/hooks/useClients', () => ({
  useClients: () => ({ data: [{ id: 'c1', name: 'Acme' }], isLoading: false, isError: false, refetch: vi.fn() }),
}));

vi.mock('@/hooks/useSites', () => ({
  useAllSites: () => ({ data: [{ id: 's1', name: 'Site Matriz' }] }),
}));

vi.mock('@/hooks/useCustomFields', () => ({
  // Mapa disponível para exercitar o filtro por campo customizado (avançado).
  useAgentCustomFieldMap: () => ({ data: customFieldMapMock, isLoading: false, isError: false }),
}));

vi.mock('@/hooks/useAgentLabels', () => ({
  useAgentLabelUsage: () => ({ data: [{ label: 'Windows', agentCount: 2 }] }),
  useAgentIdsByLabel: () => ({ data: { ids: ['a1', 'a2'], total: 2, truncated: false }, isLoading: false }),
  useAgentLabelsByAgentIds: () => new Map([['a1', ['Windows']], ['a2', ['Windows']]]),
}));

vi.mock('@/stores/heartbeatStore', () => ({
  useAllAgentHeartbeats: () => heartbeatsMock,
  isHeartbeatTimestampFresh: () => true,
}));

vi.mock('@/hooks/useNowTick', () => ({ useNowTick: () => Date.now() }));
// Online por padrão (exercita o submenu "Energia"); os testes de offline ligam
// statusFlag.online = false. Os dois predicados são controlados juntos porque o
// menu usa isAgentPossiblyOnline para gatear ações e isAgentOnlineNow para o
// ramo de energia/Wake-on-LAN.
vi.mock('@/utils/agentStatus', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/utils/agentStatus')>();
  return {
    ...actual,
    isAgentOnlineNow: () => statusFlag.onlineNow ?? statusFlag.online,
    isAgentPossiblyOnline: () => statusFlag.possiblyOnline ?? statusFlag.online,
  };
});
vi.mock('@/auth/authorization', () => ({
  useAuthorization: () => ({ hasAnyPermission: () => permissionFlag.allowed }),
}));
vi.mock('@/hooks/useAgentAlerts', () => ({ useSendAgentNotification: () => ({ mutateAsync: vi.fn(), isPending: false }) }));
vi.mock('./remoteDebugLauncher', () => ({ openRemoteDebugPopup: vi.fn() }));
vi.mock('./remoteSessionLauncher', () => ({ openRemoteSessionPopup: vi.fn() }));
vi.mock('@/components/agents/TransferAgentModal', () => ({ TransferAgentModal: () => null }));
vi.mock('@/components/agents/PowerActionModal', () => ({ default: () => null }));
vi.mock('@/components/agents/AgentNotificationModal', () => ({ default: () => null }));
vi.mock('@/components/agents/WakeOnLanModal', () => ({ default: () => null }));

import AgentList from './AgentList';
import { ApiError } from '@/api';

function renderPage() {
  return render(
    <MemoryRouter>
      <AgentList />
    </MemoryRouter>,
  );
}

/** "Excluídos" agora é uma opção do filtro (select), não mais um botão. */
function selectDeletedView() {
  fireEvent.change(screen.getByDisplayValue('Todos'), { target: { value: 'deleted' } });
}

describe('AgentList — lixeira e filtros', () => {
  beforeEach(() => {
    restoreMock.mockReset().mockResolvedValue(undefined);
    purgeMock.mockReset().mockResolvedValue(undefined);
    deleteMock.mockReset().mockResolvedValue(undefined);
    deletedParamsMock.mockReset();
  });

  afterEach(() => {
    heartbeatsMock.clear();
    statusFlag.online = true;
    cleanup();
  });

  it('no catálogo não mostra o agente excluído', () => {
    renderPage();
    expect(screen.getByText('ATIVO-01')).toBeTruthy();
    expect(screen.queryByText('EXCLUIDO-01')).toBeNull();
  });

  it('busca agentes pelo usuário logado reportado', () => {
    renderPage();

    fireEvent.change(screen.getByPlaceholderText(/usuário logado/), { target: { value: 'pedro.silva' } });

    expect(screen.getByText('ATIVO-01')).toBeTruthy();
    expect(screen.queryByText('ATIVO-02')).toBeNull();
  });

  it('mostra no card o usuário logado ao vivo (heartbeat) e o inclui na busca', () => {
    heartbeatsMock.set('a2', {
      agentId: 'a2',
      status: 'Online',
      loggedUser: 'maria.souza',
      timestampUtc: new Date().toISOString(),
    });

    renderPage();

    expect(screen.getByText('maria.souza')).toBeTruthy();

    fireEvent.change(screen.getByPlaceholderText(/usuário logado/), { target: { value: 'maria.souza' } });

    expect(screen.getByText('ATIVO-02')).toBeTruthy();
    expect(screen.queryByText('ATIVO-01')).toBeNull();

    heartbeatsMock.clear();
  });

  it('heartbeat sem sessão (loggedUser vazio) prevalece sobre o último conhecido', () => {
    heartbeatsMock.set('a1', {
      agentId: 'a1',
      status: 'Online',
      loggedUser: '',
      timestampUtc: new Date().toISOString(),
    });

    renderPage();

    // ATIVO-01 tem "pedro.silva" no REST, mas o heartbeat diz que não há sessão.
    expect(screen.queryByText('pedro.silva')).toBeNull();
    // ATIVO-02 (sem heartbeat fresco) mantém o último usuário conhecido.
    expect(screen.getByText('maria.souza')).toBeTruthy();
  });

  it('"Todos" não mostra excluídos e a opção "Excluídos" abre a lixeira', async () => {
    renderPage();

    expect(screen.getByText('ATIVO-01')).toBeTruthy();
    expect(screen.queryByText('EXCLUIDO-01')).toBeNull();
    // O botão antigo de excluídos foi removido; agora só existe o select.
    expect(screen.queryByRole('button', { name: /Excluídos/ })).toBeNull();

    selectDeletedView();

    expect(await screen.findByText('EXCLUIDO-01')).toBeTruthy();
    expect(screen.queryByText('ATIVO-01')).toBeNull();

    fireEvent.change(screen.getByDisplayValue('Excluídos'), { target: { value: 'all' } });

    expect(screen.getByText('ATIVO-01')).toBeTruthy();
    expect(screen.queryByText('EXCLUIDO-01')).toBeNull();
  });

  it('clicar em Online sai da lixeira e volta ao catálogo ativo', async () => {
    renderPage();

    selectDeletedView();
    expect(await screen.findByText('EXCLUIDO-01')).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: /^Online/ }));

    expect(screen.getByText('ATIVO-01')).toBeTruthy();
    expect(screen.queryByText('EXCLUIDO-01')).toBeNull();
  });

  it('abre a lixeira, mostra o excluído e restaura', async () => {
    renderPage();

    selectDeletedView();

    expect(await screen.findByText('EXCLUIDO-01')).toBeTruthy();
    expect(screen.queryByText('ATIVO-01')).toBeNull();
    expect(screen.getByText('Excluído')).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: /Restaurar/ }));

    await waitFor(() => expect(restoreMock).toHaveBeenCalledWith('a3'));
  });

  it('exige digitar o nome e confirma a exclusão definitiva', async () => {
    renderPage();

    selectDeletedView();
    await screen.findByText('EXCLUIDO-01');

    fireEvent.click(screen.getByRole('button', { name: /Excluir definitivamente/ }));

    const confirmButton = screen.getAllByRole('button', { name: 'Excluir definitivamente' }).at(-1)!;
    expect(confirmButton.hasAttribute('disabled')).toBe(true);

    fireEvent.change(screen.getByPlaceholderText('EXCLUIDO-01'), { target: { value: 'EXCLUIDO-01' } });
    expect(confirmButton.hasAttribute('disabled')).toBe(false);

    fireEvent.click(confirmButton);

    await waitFor(() => expect(purgeMock).toHaveBeenCalledWith({ id: 'a3', force: false }));
  });

  it('com 409 pede a confirmação reforçada (force)', async () => {
    renderPage();

    purgeMock.mockRejectedValueOnce(new ApiError(409, 'Agente vinculado a 1 chamado(s).'));

    selectDeletedView();
    await screen.findByText('EXCLUIDO-01');

    fireEvent.click(screen.getByRole('button', { name: /Excluir definitivamente/ }));
    fireEvent.change(screen.getByPlaceholderText('EXCLUIDO-01'), { target: { value: 'EXCLUIDO-01' } });
    fireEvent.click(screen.getAllByRole('button', { name: 'Excluir definitivamente' }).at(-1)!);

    expect(await screen.findByText('Agente vinculado a chamados')).toBeTruthy();

    const forceButton = screen.getAllByRole('button', { name: 'Excluir definitivamente' }).at(-1)!;
    fireEvent.click(forceButton);

    await waitFor(() => expect(purgeMock).toHaveBeenLastCalledWith({ id: 'a3', force: true }));
  });

  it('pagina a lixeira quando há mais de uma página', async () => {
    renderPage();

    selectDeletedView();
    await screen.findByText('EXCLUIDO-01');

    expect(screen.getByText('1 / 2')).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: 'Próxima página' }));

    await waitFor(() =>
      expect(deletedParamsMock).toHaveBeenLastCalledWith(expect.objectContaining({ page: 2 })),
    );
    expect(screen.getByText('2 / 2')).toBeTruthy();
  });

  it('recolhe labels, campo customizado e ordenação na barra principal', () => {
    renderPage();

    // Barra principal: só busca e filtros de uso frequente.
    expect(screen.queryByDisplayValue('Todas as labels')).toBeNull();
    expect(screen.queryByDisplayValue('Todos os campos')).toBeNull();
    expect(screen.queryByDisplayValue('Cliente')).toBeNull();
    expect(screen.queryByRole('button', { name: 'Ordenação crescente' })).toBeNull();

    fireEvent.click(screen.getByRole('button', { name: /Mais filtros/ }));

    expect(screen.getByDisplayValue('Todas as labels')).toBeTruthy();
    expect(screen.getByDisplayValue('Todos os campos')).toBeTruthy();
    expect(screen.getByDisplayValue('Cliente')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Ordenação crescente' })).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: /Mais filtros/ }));

    expect(screen.queryByDisplayValue('Todas as labels')).toBeNull();
    expect(screen.queryByDisplayValue('Todos os campos')).toBeNull();
    expect(screen.queryByDisplayValue('Cliente')).toBeNull();
  });

  it('aplica o filtro avançado por campo mesmo com o painel recolhido', () => {
    renderPage();

    fireEvent.click(screen.getByRole('button', { name: /Mais filtros/ }));
    fireEvent.change(screen.getByDisplayValue('Todos os campos'), { target: { value: 'd1' } });
    fireEvent.change(screen.getByPlaceholderText('Valor do campo...'), { target: { value: '123 456' } });

    // Só ATIVO-01 tem o valor "123 456 789" no campo d1.
    expect(screen.getByText('ATIVO-01')).toBeTruthy();
    expect(screen.queryByText('ATIVO-02')).toBeNull();
    expect(screen.getByRole('button', { name: 'Mais filtros (1 ativo)' })).toBeTruthy();

    // Recolher o painel não pode desligar o filtro.
    fireEvent.click(screen.getByRole('button', { name: /Mais filtros/ }));

    expect(screen.queryByPlaceholderText('Valor do campo...')).toBeNull();
    expect(screen.getByText(/Campo "ID do anydesk" = "123 456"/)).toBeTruthy();
    expect(screen.getByText('ATIVO-01')).toBeTruthy();
    expect(screen.queryByText('ATIVO-02')).toBeNull();
  });

  it('mantém a ordenação aplicada ao recolher o painel avançado', () => {
    renderPage();

    expect(screen.getByText(/Ordenação: Cliente \(crescente\)/)).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: /Mais filtros/ }));
    fireEvent.click(screen.getByRole('button', { name: 'Ordenação crescente' }));
    expect(screen.getByText(/Ordenação: Cliente \(decrescente\)/)).toBeTruthy();

    // Recolhe: o botão some, mas a ordenação escolhida continua valendo.
    fireEvent.click(screen.getByRole('button', { name: /Mais filtros/ }));
    expect(screen.queryByRole('button', { name: 'Ordenação decrescente' })).toBeNull();
    expect(screen.getByText(/Ordenação: Cliente \(decrescente\)/)).toBeTruthy();

    // Reabre e "Limpar avançados" volta ao padrão.
    fireEvent.click(screen.getByRole('button', { name: /Mais filtros/ }));
    fireEvent.click(screen.getByRole('button', { name: 'Limpar avançados' }));
    expect(screen.getByText(/Ordenação: Cliente \(crescente\)/)).toBeTruthy();
  });

  it('a contagem da label bate com a lista exibida', async () => {
    renderPage();

    // A label agora vive no painel de filtros avançados.
    fireEvent.click(screen.getByRole('button', { name: /Mais filtros/ }));
    const labelSelect = screen.getByDisplayValue('Todas as labels');
    fireEvent.change(labelSelect, { target: { value: 'Windows' } });

    // O filtro vale mesmo com o painel recolhido e conta no badge.
    fireEvent.click(screen.getByRole('button', { name: /Mais filtros/ }));
    expect(screen.queryByDisplayValue('Todas as labels')).toBeNull();
    expect(screen.getByRole('button', { name: 'Mais filtros (1 ativo)' })).toBeTruthy();

    expect(await screen.findByText(/Label "Windows": 2 agente\(s\)/)).toBeTruthy();
    expect(screen.getByText(/2 agentes exibidos/)).toBeTruthy();

    // "Limpar avançados" também limpa a label (e some o resumo).
    fireEvent.click(screen.getByRole('button', { name: /Mais filtros/ }));
    fireEvent.click(screen.getByRole('button', { name: 'Limpar avançados' }));
    expect(screen.queryByText(/Label "Windows"/)).toBeNull();
  });
});

describe('AgentList — menu de contexto e submenu de energia', () => {
  beforeEach(() => {
    restoreMock.mockReset().mockResolvedValue(undefined);
    purgeMock.mockReset().mockResolvedValue(undefined);
    deleteMock.mockReset().mockResolvedValue(undefined);
    recoverMock.mockReset().mockResolvedValue({ sent: true, queued: false, message: 'enviado' });
    deletedParamsMock.mockReset();
  });

  afterEach(() => {
    statusFlag.online = true;
    // Testes que divergem os dois sinais precisam devolver o estado neutro.
    statusFlag.onlineNow = null;
    statusFlag.possiblyOnline = null;
    permissionFlag.allowed = true;
    refreshDataMock.mockReset();
    recoverMock.mockReset();
    toastSuccessMock.mockReset();
    toastErrorMock.mockReset();
    cleanup();
  });

  function openContextMenuFor(name: string, clientX: number, clientY: number) {
    const card = screen.getByText(name).closest('[role="button"]');
    expect(card).not.toBeNull();
    fireEvent.contextMenu(card as Element, { clientX, clientY });
    return screen.getByRole('menu');
  }

  function energyTrigger() {
    // O rótulo "Energia" é texto direto do <button>, então o wrapper com os
    // handlers de hover é o elemento pai.
    const label = screen.getByText('Energia');
    const wrapper = label.closest('div.relative.flex');
    expect(wrapper).not.toBeNull();
    return wrapper as HTMLElement;
  }

  /**
   * Abre o submenu "Avançado" (inventário, debug, reinícios especiais e
   * Recovery). Mesmo mecanismo do `energyTrigger`: o hover no wrapper é quem
   * revela os itens.
   */
  function openAdvancedSubmenu() {
    const label = screen.getByText('Avançado');
    const wrapper = label.closest('div.relative.flex');
    expect(wrapper).not.toBeNull();
    fireEvent.mouseOver(wrapper as HTMLElement);
    return screen.getByRole('menu', { name: 'Opções avançadas' });
  }

  it('fecha o submenu de energia ao abrir o menu de contexto de outro agente', () => {
    renderPage();

    openContextMenuFor('ATIVO-01', 40, 40);
    fireEvent.mouseOver(energyTrigger());
    expect(screen.getByText('Reiniciar')).toBeTruthy();

    // Botão direito em outro agente: o submenu não deve continuar aberto.
    openContextMenuFor('ATIVO-02', 120, 80);

    expect(screen.queryByText('Reiniciar')).toBeNull();
    expect(screen.queryByText('Desligar')).toBeNull();
  });

  it('não oferece "Ligar" com o agente online (só Reiniciar/Desligar)', () => {
    renderPage();

    openContextMenuFor('ATIVO-01', 40, 40);
    fireEvent.mouseOver(energyTrigger());

    expect(screen.getByText('Reiniciar')).toBeTruthy();
    expect(screen.getByText('Desligar')).toBeTruthy();
    expect(screen.queryByText('Ligar')).toBeNull();
  });

  it('oferece "Reiniciar na BIOS/UEFI" no submenu Avançado e pede confirmação', () => {
    renderPage();

    openContextMenuFor('ATIVO-01', 40, 40);
    openAdvancedSubmenu();

    // O verbo de firmware fica no Avançado (saiu do submenu de energia).
    const item = screen.getByText('Reiniciar na BIOS/UEFI');
    fireEvent.click(item);

    // Não dispara o comando direto: abre o dialog de confirmação (aviso de
    // BitLocker + validação de UEFI ficam no texto).
    const confirm = screen.getByRole('button', { name: 'Reiniciar no firmware' });
    expect(confirm).toBeTruthy();
  });

  it('oferece "Reiniciar nas Opções Avançadas" (WinRE) e pede confirmação', () => {
    renderPage();

    openContextMenuFor('ATIVO-01', 40, 40);
    openAdvancedSubmenu();

    // Opções Avançadas de inicialização (menu do WinRE, com modo de segurança e
    // reparo). Diferente do /fw, funciona também em BIOS legado — por isso a UI
    // não faz gate de capacidade; o desfecho vem do histórico do comando.
    fireEvent.click(screen.getByText('Reiniciar nas Opções Avançadas'));

    const confirm = screen.getByRole('button', { name: 'Entrar nas Opções Avançadas' });
    expect(confirm).toBeTruthy();
  });


  it('mantém o gate ESTRITO dos reinícios quando os dois sinais divergem', () => {
    // Janela crítica (~90s a ~3min): a UI já considera a máquina offline pelo
    // frescor, mas o servidor ainda a trata como Online. Nessa faixa o submenu de
    // energia NÃO aparece e o reinício precisa continuar desabilitado — ele é
    // comando DIRETO e falharia no dispatch.
    statusFlag.onlineNow = false;
    statusFlag.possiblyOnline = true;
    renderPage();

    openContextMenuFor('ATIVO-01', 40, 40);

    // Sem energia (gate estrito)...
    expect(screen.queryByText('Energia')).toBeNull();

    // ...e o Avançado, que aparece sempre, mantém o reinício bloqueado. Se o
    // call site tivesse trocado para o sinal conservador, viria habilitado.
    openAdvancedSubmenu();
    const bios = screen.getByRole('button', { name: /Reiniciar na BIOS\/UEFI/ }) as HTMLButtonElement;
    expect(bios.disabled).toBe(true);
    expect(bios.getAttribute('title')).toMatch(/offline/i);
  });

  it('não oferece mais os reinícios especiais dentro do submenu de energia', () => {
    renderPage();

    openContextMenuFor('ATIVO-01', 40, 40);
    fireEvent.mouseOver(energyTrigger());

    // Eles migraram para o submenu "Avançado": ficar nos dois lugares deixaria a
    // mesma ação duplicada em menus diferentes.
    expect(screen.queryByText('Reiniciar na BIOS/UEFI')).toBeNull();
    expect(screen.queryByText('Reiniciar nas Opções Avançadas')).toBeNull();
    // Bloquear sessão permanece no Energia (é operação de sessão, não de reparo).
    expect(screen.getByText('Bloquear sessão')).toBeTruthy();
  });

  it('não exibe "Cancelar energia pendente" e oferece "Bloquear sessão" no submenu', () => {
    renderPage();

    openContextMenuFor('ATIVO-01', 40, 40);
    fireEvent.mouseOver(energyTrigger());

    expect(screen.queryByText('Cancelar energia pendente')).toBeNull();

    // Bloquear sessão é reversível: confirmação própria, sem aviso de perda de
    // trabalho nem de BitLocker.
    fireEvent.click(screen.getByText('Bloquear sessão'));
    expect(screen.getByRole('button', { name: 'Bloquear agora' })).toBeTruthy();
  });

  it('oculta "Atualizar e reiniciar/desligar" quando não há atualização pendente de reinício no Windows', () => {
    renderPage();

    openContextMenuFor('ATIVO-01', 40, 40);
    fireEvent.mouseOver(energyTrigger());

    expect(screen.queryByText('Atualizar e reiniciar')).toBeNull();
    expect(screen.queryByText('Atualizar e desligar')).toBeNull();
  });

  it('exibe "Atualizar e reiniciar/desligar" quando há pendingReboot de Windows Update', () => {
    const mutableAgent = activeAgent as Record<string, unknown>;
    mutableAgent.pendingReboot = true;
    mutableAgent.pendingRebootReasons = JSON.stringify(['windows_update']);
    try {
      renderPage();

      openContextMenuFor('ATIVO-01', 40, 40);
      fireEvent.mouseOver(energyTrigger());

      expect(screen.getByText('Atualizar e reiniciar')).toBeTruthy();
      expect(screen.getByText('Atualizar e desligar')).toBeTruthy();
    } finally {
      delete mutableAgent.pendingReboot;
      delete mutableAgent.pendingRebootReasons;
    }
  });

  it('oculta "Atualizar e reiniciar/desligar" quando pendingReboot é apenas file_rename', () => {
    const mutableAgent = activeAgent as Record<string, unknown>;
    mutableAgent.pendingReboot = true;
    mutableAgent.pendingRebootReasons = JSON.stringify(['file_rename']);
    try {
      renderPage();

      openContextMenuFor('ATIVO-01', 40, 40);
      fireEvent.mouseOver(energyTrigger());

      expect(screen.queryByText('Atualizar e reiniciar')).toBeNull();
      expect(screen.queryByText('Atualizar e desligar')).toBeNull();
    } finally {
      delete mutableAgent.pendingReboot;
      delete mutableAgent.pendingRebootReasons;
    }
  });

  it('offline: bloqueia sessões ao vivo e mantém comandos enfileirados', () => {
    statusFlag.online = false;
    renderPage();

    openContextMenuFor('ATIVO-01', 40, 40);

    // Sessões ao vivo não conectam sem o agent: ficam desabilitadas.
    const remote = screen.getByRole('button', { name: 'Acesso remoto' }) as HTMLButtonElement;
    const chat = screen.getByRole('button', { name: 'Abrir chat' }) as HTMLButtonElement;
    expect(remote.disabled).toBe(true);
    expect(chat.disabled).toBe(true);
    expect(remote.getAttribute('title')).toMatch(/sessão ao vivo indisponível/i);

    // Comandos persistidos pelo dispatcher continuam disponíveis, com aviso de fila.
    const update = screen.getByRole('button', { name: 'Atualizar agente' }) as HTMLButtonElement;
    const notify = screen.getByRole('button', { name: 'Enviar notificação' }) as HTMLButtonElement;
    expect(update.disabled).toBe(false);
    expect(notify.disabled).toBe(false);
    expect(update.getAttribute('title')).toMatch(/entra na fila/i);
    expect(notify.getAttribute('title')).toMatch(/entra na fila/i);

    // Debug (sessão ao vivo) fica desabilitado; inventário e Recovery (comandos
    // persistidos) seguem disponíveis — tudo dentro do submenu "Avançado".
    openAdvancedSubmenu();
    const debug = screen.getByRole('button', { name: 'Ver debug' }) as HTMLButtonElement;
    const inventory = screen.getByRole('button', { name: 'Recoletar inventário' }) as HTMLButtonElement;
    const recovery = screen.getByRole('button', { name: /^Recovery$/ }) as HTMLButtonElement;
    expect(debug.disabled).toBe(true);
    expect(inventory.disabled).toBe(false);
    expect(recovery.disabled).toBe(false);
    expect(inventory.getAttribute('title')).toMatch(/entra na fila/i);
    expect(recovery.getAttribute('title')).toMatch(/entra na fila/i);
    // Os itens habilitados mostram o selo "na fila" (não dependem de tooltip):
    // Atualizar agente, Enviar notificação, Recoletar inventário e Recovery.
    expect(screen.getAllByText('na fila')).toHaveLength(4);

    // Cabeçalho explica o estado ao usuário.
    expect(screen.getByText('Agente offline')).toBeTruthy();
  });

  it('com o agente offline oferece Wake-on-LAN e nenhuma ação de energia', () => {
    statusFlag.online = false;
    renderPage();

    openContextMenuFor('ATIVO-01', 40, 40);

    expect(screen.getByText('Wake-on-LAN')).toBeTruthy();
    expect(screen.queryByText('Energia')).toBeNull();
    expect(screen.queryByText('Ligar')).toBeNull();
  });

  it('fecha o submenu de energia quando o menu de contexto fecha', () => {
    renderPage();

    openContextMenuFor('ATIVO-01', 40, 40);
    fireEvent.mouseOver(energyTrigger());
    expect(screen.getByText('Reiniciar')).toBeTruthy();

    fireEvent.mouseDown(document.body);

    expect(screen.queryByRole('menu')).toBeNull();
    expect(screen.queryByText('Reiniciar')).toBeNull();
  });

  it('mantém o menu de contexto dentro da viewport ao abrir junto à borda', () => {
    renderPage();

    const menu = openContextMenuFor('ATIVO-01', window.innerWidth - 5, window.innerHeight - 5);

    // O clique foi a 5px das bordas; o menu deve ser trazido para dentro com a
    // margem de 8px (e não para um deslocamento fixo como no código antigo).
    expect(menu.style.left).toBe(`${window.innerWidth - 8}px`);
    expect(menu.style.top).toBe(`${window.innerHeight - 8}px`);
  });

  it('abre o submenu de energia por clique (touch/teclado)', () => {
    renderPage();

    openContextMenuFor('ATIVO-01', 40, 40);
    fireEvent.click(screen.getByText('Energia'));

    expect(screen.getByText('Reiniciar')).toBeTruthy();
  });

  it('posiciona o submenu de energia dentro da viewport', () => {
    renderPage();

    openContextMenuFor('ATIVO-01', window.innerWidth - 30, window.innerHeight - 30);
    fireEvent.mouseOver(energyTrigger());

    const submenu = screen.getByRole('menu', { name: 'Opções de energia' });
    // O submenu agora é posicionado via coordenadas no viewport (position: fixed),
    // em vez de ficar escondido fora da tela com left-full.
    expect(submenu.className).toContain('fixed');
    expect(submenu.style.left).toBe('8px');
    expect(submenu.style.top).toBe('8px');
  });

  it('exige digitar o nome antes de mover um agente ONLINE para a lixeira', async () => {
    renderPage();

    openContextMenuFor('ATIVO-01', 40, 40);
    fireEvent.click(screen.getByText('Mover para a lixeira'));

    // isAgentOnlineNow está mockado para true neste arquivo: a confirmação vira
    // destrutiva (o backend também desinstala o agente do PC).
    const confirmButton = await screen.findByRole('button', { name: 'Mover e desinstalar' });
    expect((confirmButton as HTMLButtonElement).disabled).toBe(true);

    fireEvent.change(screen.getByLabelText(/ATIVO-01/), { target: { value: 'ATIVO-01' } });
    expect((confirmButton as HTMLButtonElement).disabled).toBe(false);

    fireEvent.click(confirmButton);

    await waitFor(() => expect(deleteMock).toHaveBeenCalledWith('a1'));
  });

  // ── Submenu Patches (Windows Update) ────────────────────────────────────────
  // A tela /agents tem menu de contexto PRÓPRIO (inline), separado do componente
  // compartilhado AgentContextMenu. Estes testes travam o submenu Patches aqui:
  // sem eles, uma futura edição pode remover o item sem ninguém perceber — foi
  // exatamente o que aconteceu antes (o Patches existia só no compartilhado).

  function patchesTrigger() {
    const label = screen.getByText('Patches');
    const wrapper = label.closest('div.relative.flex');
    expect(wrapper).not.toBeNull();
    return wrapper as HTMLElement;
  }

  it('oferece o submenu Patches com as três ações de Windows Update', () => {
    renderPage();

    openContextMenuFor('ATIVO-01', 40, 40);
    fireEvent.mouseOver(patchesTrigger());

    const submenu = screen.getByRole('menu', { name: 'Opções de patches' });
    expect(within(submenu).getByText('Verificar atualizações')).toBeTruthy();
    expect(within(submenu).getByText('Aprovar pendentes')).toBeTruthy();
    expect(within(submenu).getByText('Instalar aprovadas')).toBeTruthy();
    expect(within(submenu).getByText('Abrir aba de atualizações')).toBeTruthy();
  });

  it('mostra o submenu Patches também com o agente offline (comandos enfileirados)', () => {
    statusFlag.online = false;
    renderPage();

    openContextMenuFor('ATIVO-01', 40, 40);

    // Diferente do Energia, o Patches não desaparece offline: as ações viram
    // comando persistido e são entregues quando o agente reconectar.
    expect(screen.getByText('Patches')).toBeTruthy();
    fireEvent.mouseOver(patchesTrigger());

    const submenu = screen.getByRole('menu', { name: 'Opções de patches' });
    const scan = within(submenu).getByRole('button', { name: /Verificar atualizações/ }) as HTMLButtonElement;
    expect(scan.disabled).toBe(false);
    // O aviso de fila aparece em vez de bloquear.
    expect(scan.getAttribute('title')).toMatch(/entra na fila/i);
  });

  it('fecha o submenu Patches ao abrir o menu de contexto de outro agente', () => {
    renderPage();

    openContextMenuFor('ATIVO-01', 40, 40);
    fireEvent.mouseOver(patchesTrigger());
    expect(screen.getByText('Verificar atualizações')).toBeTruthy();

    openContextMenuFor('ATIVO-02', 120, 80);

    // Sem o efeito de reset o submenu ficaria órfão apontando para o agente anterior.
    expect(screen.queryByText('Verificar atualizações')).toBeNull();
    expect(screen.queryByText('Aprovar pendentes')).toBeNull();
  });

  it('posiciona o submenu Patches dentro da viewport', () => {
    renderPage();

    openContextMenuFor('ATIVO-01', window.innerWidth - 30, window.innerHeight - 30);
    fireEvent.mouseOver(patchesTrigger());

    const submenu = screen.getByRole('menu', { name: 'Opções de patches' });
    expect(submenu.className).toContain('fixed');
    expect(submenu.style.left).toBe('8px');
    expect(submenu.style.top).toBe('8px');
  });

  it('abre o submenu Patches por clique (touch/teclado)', () => {
    renderPage();

    openContextMenuFor('ATIVO-01', 40, 40);
    fireEvent.click(screen.getByText('Patches'));

    expect(screen.getByText('Verificar atualizações')).toBeTruthy();
  });

  // ── Recoleta de inventário ─────────────────────────────────────────────────
  // Mesmo motivo do bloco Patches acima: a listagem /agents tem menu de contexto
  // PRÓPRIO (inline), então a ação precisa de teste aqui — cobrir só o
  // componente compartilhado AgentContextMenu não protegeria esta tela.

  function openInventoryModal() {
    openContextMenuFor('ATIVO-01', 40, 40);
    openAdvancedSubmenu();
    fireEvent.click(screen.getByText('Recoletar inventário'));
  }

  it('oferece "Recoletar inventário" no submenu Avançado', () => {
    renderPage();

    openContextMenuFor('ATIVO-01', 40, 40);
    const menu = openAdvancedSubmenu();

    const item = within(menu).getByRole('button', { name: /Recoletar inventário/ }) as HTMLButtonElement;
    expect(item.disabled).toBe(false);
  });

  it('abre a confirmação em vez de disparar direto', () => {
    renderPage();
    refreshDataMock.mockResolvedValue({ success: true, commandId: 'c1', sent: true, queued: false, status: 'Sent' });

    openInventoryModal();

    // Nada foi enviado ainda: o operador precisa poder desmarcar o Windows Update.
    expect(refreshDataMock).not.toHaveBeenCalled();
    expect(screen.getByText('Serão coletados e enviados ao servidor:')).toBeTruthy();
  });

  it('envia as OITO flags true ao confirmar (recoleta completa)', async () => {
    renderPage();
    refreshDataMock.mockResolvedValue({ success: true, commandId: 'c1', sent: true, queued: false, status: 'Sent' });

    openInventoryModal();
    fireEvent.click(screen.getByRole('button', { name: 'Recoletar' }));

    await waitFor(() => expect(refreshDataMock).toHaveBeenCalledTimes(1));
    const [agentId, flags] = refreshDataMock.mock.calls[0] as [string, Record<string, boolean>];

    expect(agentId).toBe('a1');
    // Uma flag faltando degradaria a coleta em silêncio: o agente faria default
    // apenas para portas + conexões.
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

  it('permite desmarcar a varredura de Windows Update na confirmação', async () => {
    renderPage();
    refreshDataMock.mockResolvedValue({ success: true, commandId: 'c1', sent: true, queued: false, status: 'Sent' });

    openInventoryModal();
    fireEvent.click(screen.getByLabelText(/Incluir varredura de Windows Update/i));
    fireEvent.click(screen.getByRole('button', { name: 'Recoletar' }));

    await waitFor(() => expect(refreshDataMock).toHaveBeenCalledTimes(1));
    const [, flags] = refreshDataMock.mock.calls[0] as [string, Record<string, boolean>];

    expect(flags.windowsUpdates).toBe(false);
    // As demais continuam ligadas.
    expect(flags.hardware).toBe(true);
    expect(flags.startupItems).toBe(true);
  });

  it('avisa "na fila" quando o servidor responde queued (agente offline)', async () => {
    statusFlag.online = false;
    renderPage();
    refreshDataMock.mockResolvedValue({ success: true, commandId: 'c1', sent: false, queued: true, status: 'Pending' });

    openInventoryModal();
    fireEvent.click(screen.getByRole('button', { name: 'Recoletar' }));

    await waitFor(() => expect(toastSuccessMock).toHaveBeenCalledTimes(1));
    expect(String(toastSuccessMock.mock.calls[0][0])).toMatch(/fila/i);
  });

  it('reporta sucesso normal quando o comando foi realmente enviado', async () => {
    renderPage();
    refreshDataMock.mockResolvedValue({ success: true, commandId: 'c1', sent: true, queued: false, status: 'Sent' });

    openInventoryModal();
    fireEvent.click(screen.getByRole('button', { name: 'Recoletar' }));

    await waitFor(() => expect(toastSuccessMock).toHaveBeenCalledTimes(1));
    expect(String(toastSuccessMock.mock.calls[0][0])).toMatch(/solicitada/i);
    expect(String(toastSuccessMock.mock.calls[0][0])).not.toMatch(/fila/i);
  });

  it('mostra erro e mantém o diálogo aberto quando a API falha', async () => {
    renderPage();
    refreshDataMock.mockRejectedValue(new Error('403 Sem permissão'));

    openInventoryModal();
    fireEvent.click(screen.getByRole('button', { name: 'Recoletar' }));

    await waitFor(() => expect(toastErrorMock).toHaveBeenCalledTimes(1));
    expect(String(toastErrorMock.mock.calls[0][0])).toMatch(/403/);
    // O diálogo permanece para o operador tentar de novo.
    expect(screen.getByText('Serão coletados e enviados ao servidor:')).toBeTruthy();
  });

  it('desabilita a ação sem permissão de execução (Agents.Execute)', () => {
    permissionFlag.allowed = false;
    renderPage();

    openContextMenuFor('ATIVO-01', 40, 40);
    openAdvancedSubmenu();

    const item = screen.getByRole('button', { name: /Recoletar inventário/ }) as HTMLButtonElement;
    expect(item.disabled).toBe(true);
    expect(item.getAttribute('title')).toMatch(/sem permissão/i);
  });

  // ── Recovery ───────────────────────────────────────────────────────────────
  // A listagem /agents tem menu de contexto PRÓPRIO (inline): cobrir só o
  // componente compartilhado AgentContextMenu não protegeria esta tela — foi
  // exatamente essa a regressão histórica do submenu de Patches.

  function openRecoveryModal() {
    openContextMenuFor('ATIVO-01', 40, 40);
    openAdvancedSubmenu();
    fireEvent.click(screen.getByRole('button', { name: /^Recovery$/ }));
  }

  /**
   * Campo de digitação do diálogo de confirmação. A página tem outros textboxes
   * (busca, filtros), então a busca precisa ficar restrita ao diálogo.
   */
  function confirmDialogTextbox(): HTMLInputElement {
    const dialog = screen.getByRole('dialog');
    return within(dialog).getByRole('textbox') as HTMLInputElement;
  }

  it('oferece "Recovery" no submenu Avançado', () => {
    renderPage();

    openContextMenuFor('ATIVO-01', 40, 40);
    const menu = openAdvancedSubmenu();

    const item = within(menu).getByRole('button', { name: /Recovery/ }) as HTMLButtonElement;
    expect(item.disabled).toBe(false);
  });

  it('abre a confirmação em vez de disparar direto', () => {
    renderPage();

    openRecoveryModal();

    // Nada foi enviado ainda: a ação é irreversível e exige confirmação.
    expect(recoverMock).not.toHaveBeenCalled();
    expect(screen.getByText(/Recovery: limpar configuração local do agente/i)).toBeTruthy();
  });

  it('exige digitar o nome do agente quando ele está online', () => {
    renderPage();

    openRecoveryModal();

    const confirmar = screen.getByRole('button', { name: /Executar Recovery/ }) as HTMLButtonElement;
    expect(confirmar.disabled).toBe(true);

    fireEvent.change(confirmDialogTextbox(), { target: { value: 'OUTRO-NOME' } });
    expect(confirmar.disabled).toBe(true);

    fireEvent.change(confirmDialogTextbox(), { target: { value: 'ATIVO-01' } });
    expect(confirmar.disabled).toBe(false);
  });

  it('confirmar dispara a recuperação para o agente do menu', async () => {
    renderPage();
    recoverMock.mockResolvedValue({ sent: true, queued: false, message: 'enviado' });

    openRecoveryModal();
    fireEvent.change(confirmDialogTextbox(), { target: { value: 'ATIVO-01' } });
    fireEvent.click(screen.getByRole('button', { name: /Executar Recovery/ }));

    await waitFor(() => expect(recoverMock).toHaveBeenCalledWith('a1'));
    expect(toastSuccessMock).toHaveBeenCalledTimes(1);
  });

  it('desfecho "queued" NÃO é anunciado como enviado', async () => {
    renderPage();
    recoverMock.mockResolvedValue({ sent: false, queued: true, message: 'na fila' });

    openRecoveryModal();
    fireEvent.change(confirmDialogTextbox(), { target: { value: 'ATIVO-01' } });
    fireEvent.click(screen.getByRole('button', { name: /Executar Recovery/ }));

    await waitFor(() => expect(toastSuccessMock).toHaveBeenCalledTimes(1));
    expect(String(toastSuccessMock.mock.calls[0][0])).toMatch(/na fila|sem conexão/i);
  });

  it('falha na recuperação mostra erro e mantém o diálogo aberto', async () => {
    renderPage();
    recoverMock.mockRejectedValue(new Error('403 Sem permissão'));

    openRecoveryModal();
    fireEvent.change(confirmDialogTextbox(), { target: { value: 'ATIVO-01' } });
    fireEvent.click(screen.getByRole('button', { name: /Executar Recovery/ }));

    await waitFor(() => expect(toastErrorMock).toHaveBeenCalledTimes(1));
    expect(String(toastErrorMock.mock.calls[0][0])).toMatch(/403/);
    expect(screen.getByText(/Recovery: limpar configuração local do agente/i)).toBeTruthy();
  });

  it('sem permissão de execução a ação fica desabilitada (não some do submenu)', () => {
    permissionFlag.allowed = false;
    renderPage();

    openContextMenuFor('ATIVO-01', 40, 40);
    const menu = openAdvancedSubmenu();

    // O nome acessível inclui o Badge "sem permissão" renderizado no item.
    const item = within(menu).getByRole('button', { name: /^Recovery/ }) as HTMLButtonElement;
    expect(item.disabled).toBe(true);
    expect(item.getAttribute('title')).toMatch(/sem permissão/i);
  });

  it('agente offline continua oferecendo a ação (o comando entra na fila)', () => {
    statusFlag.online = false;
    renderPage();

    openContextMenuFor('ATIVO-01', 40, 40);
    const menu = openAdvancedSubmenu();

    const item = within(menu).getByRole('button', { name: /Recovery/ }) as HTMLButtonElement;
    expect(item.disabled).toBe(false);
  });
});


describe('AgentList — abas Ativos/Lixeira e melhorias de filtros', () => {
  it('alterna entre as abas Ativos e Lixeira', async () => {
    renderPage();

    const activeTab = screen.getByRole('tab', { name: /Ativos/ });
    const trashTab = screen.getByRole('tab', { name: 'Lixeira' });
    expect(activeTab.getAttribute('aria-selected')).toBe('true');

    fireEvent.click(trashTab);
    expect(trashTab.getAttribute('aria-selected')).toBe('true');
    expect(await screen.findByText('EXCLUIDO-01')).toBeTruthy();

    fireEvent.click(activeTab);
    expect(activeTab.getAttribute('aria-selected')).toBe('true');
    expect(screen.getByText('ATIVO-01')).toBeTruthy();
  });

  it('exibe o filtro de Site ao selecionar um cliente e limpa busca pelo botão ×', () => {
    renderPage();

    expect(screen.queryByLabelText('Filtrar por site')).toBeNull();
    fireEvent.change(screen.getByDisplayValue('Todos os clientes'), { target: { value: 'c1' } });
    expect(screen.getByLabelText('Filtrar por site')).toBeTruthy();

    const searchInput = screen.getByPlaceholderText(/Buscar por nome/) as HTMLInputElement;
    fireEvent.change(searchInput, { target: { value: 'ATIVO-02' } });
    expect(screen.queryByText('ATIVO-01')).toBeNull();
    expect(screen.getByText('ATIVO-02')).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: 'Limpar busca' }));
    expect(searchInput.value).toBe('');
    expect(screen.getByText('ATIVO-01')).toBeTruthy();
  });
});

describe('AgentList — cabeçalho', () => {
  afterEach(() => {
    permissionFlag.allowed = true;
    cleanup();
  });

  it('não oferece a Pré-carga P2P no cabeçalho da listagem', () => {
    renderPage();

    expect(screen.queryByRole('button', { name: /Pré-carga P2P/i })).toBeNull();
    expect(screen.queryByText(/Pré-carga P2P/i)).toBeNull();
    // As demais ações do cabeçalho continuam disponíveis.
    expect(screen.getByRole('button', { name: /Instalar agente/i })).toBeTruthy();
    expect(screen.getByRole('button', { name: /Atualizar/i })).toBeTruthy();
  });
});
