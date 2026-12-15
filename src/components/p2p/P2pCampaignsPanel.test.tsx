import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { P2pCampaignsPanel } from './P2pCampaignsPanel';

const {
  listCampaignsMock,
  retryMock,
  convertMock,
  updateMock,
  deleteMock,
  detailMock,
  historyMock,
} = vi.hoisted(() => ({
  listCampaignsMock: vi.fn(),
  retryMock: vi.fn(),
  convertMock: vi.fn(),
  updateMock: vi.fn(),
  deleteMock: vi.fn(),
  detailMock: vi.fn(),
  historyMock: vi.fn(),
}));

vi.mock('@/api/p2p', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/api/p2p')>();
  return {
    ...actual,
    p2pApi: {
      ...actual.p2pApi,
      listCampaigns: listCampaignsMock,
      retryCampaignPending: retryMock,
      convertCampaignToPolicy: convertMock,
      updateCampaign: updateMock,
      deleteCampaign: deleteMock,
      getCampaignDetail: detailMock,
      listPreloadHistory: historyMock,
    },
  };
});

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

function renderPanel(onPolicyCreated = vi.fn()) {
  const qc = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  return render(
    <QueryClientProvider client={qc}>
      <P2pCampaignsPanel
        canExecute
        onOpenNewCampaign={vi.fn()}
        onPolicyCreated={onPolicyCreated}
      />
    </QueryClientProvider>,
  );
}

describe('P2pCampaignsPanel', () => {
  it('exibe progresso da campanha e permite re-enviar pendentes e converter em política', async () => {
    listCampaignsMock.mockResolvedValue([
      {
        id: 'camp-1',
        name: 'Rollout ERP',
        packageId: 'erp-custom',
        installationType: 'custom',
        version: '2.0.0',
        actionType: 'UpdateOrInstallPackage',
        forceCache: false,
        pinArtifact: true,
        respectMaintenanceWindow: true,
        readinessThresholdPercent: 80,
        scopeType: 'site',
        includeTags: [],
        excludeTags: [],
        totalTargeted: 10,
        dispatchedCount: 8,
        queuedCount: 2,
        cachedCount: 8,
        pendingCount: 2,
        readinessPercent: 80,
        thresholdReached: true,
        status: 'ready',
        createdAtUtc: '2026-12-15T12:00:00Z',
        updatedAtUtc: '2026-12-15T12:05:00Z',
      },
    ]);

    retryMock.mockResolvedValue({ dispatched: 2, queued: 0 });
    convertMock.mockResolvedValue({ id: 'task-99', name: 'Instalar erp-custom' });

    const onPolicyCreated = vi.fn();
    renderPanel(onPolicyCreated);

    expect(await screen.findByText('Rollout ERP')).toBeTruthy();
    expect(screen.getByText('Pronta para rollout')).toBeTruthy();
    expect(screen.getByText('Pin (sem TTL)')).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: /Re-enviar pendentes \(2\)/ }));
    await waitFor(() => expect(retryMock).toHaveBeenCalledWith('camp-1'));

    fireEvent.click(screen.getByRole('button', { name: /Converter em Política/ }));
    await waitFor(() => expect(convertMock).toHaveBeenCalledWith('camp-1'));
    expect(onPolicyCreated).toHaveBeenCalledWith('task-99');
  });

  it('permite editar, ver detalhes por máquina e excluir campanha', async () => {
    listCampaignsMock.mockResolvedValue([
      {
        id: 'camp-2',
        name: 'Rollout Firefox',
        packageId: 'mozilla.firefox.br',
        installationType: 'winget',
        actionType: 'UpdateOrInstallPackage',
        forceCache: false,
        pinArtifact: false,
        respectMaintenanceWindow: false,
        readinessThresholdPercent: 80,
        scopeType: 'global',
        includeTags: ['ti'],
        excludeTags: [],
        totalTargeted: 2,
        dispatchedCount: 2,
        queuedCount: 0,
        cachedCount: 0,
        pendingCount: 2,
        readinessPercent: 0,
        thresholdReached: false,
        status: 'active',
        linkedTaskDeleted: true,
        createdAtUtc: '2026-12-15T12:00:00Z',
        updatedAtUtc: '2026-12-15T12:00:00Z',
      },
    ]);
    updateMock.mockResolvedValue({ id: 'camp-2', name: 'Rollout Editado' });
    deleteMock.mockResolvedValue(undefined);
    detailMock.mockResolvedValue({
      campaign: {
        id: 'camp-2',
        name: 'Rollout Firefox',
        packageId: 'mozilla.firefox.br',
        cachedCount: 0,
        totalTargeted: 2,
        readinessPercent: 0,
      },
      agents: [
        {
          agentId: 'a1',
          hostname: 'PC-01',
          isOnline: true,
          cached: false,
          lastCommandStatus: 'Failed',
          lastCommandError: 'erro teste',
        },
      ],
    });

    renderPanel();

    expect(await screen.findByText('Rollout Firefox')).toBeTruthy();
    expect(screen.getByText('Política anterior excluída')).toBeTruthy();

    // Detalhes
    fireEvent.click(screen.getByRole('button', { name: /Detalhes/ }));
    expect(await screen.findByText('PC-01')).toBeTruthy();
    fireEvent.click(screen.getAllByRole('button', { name: 'Fechar' })[0]);

    // Editar
    fireEvent.click(screen.getByRole('button', { name: /Editar/ }));
    const nameInput = screen.getByPlaceholderText('Nome da campanha');
    fireEvent.change(nameInput, { target: { value: 'Rollout Editado' } });
    fireEvent.click(screen.getByRole('button', { name: 'Salvar alterações' }));
    await waitFor(() => expect(updateMock).toHaveBeenCalledTimes(1));

    // Excluir
    fireEvent.click(screen.getByRole('button', { name: /Excluir/ }));
    fireEvent.click(screen.getByRole('button', { name: /Confirmar exclusão/ }));
    await waitFor(() => expect(deleteMock).toHaveBeenCalledWith('camp-2'));
  });

  it('exibe a aba Histórico de Disparos P2P', async () => {
    listCampaignsMock.mockResolvedValue([]);
    historyMock.mockResolvedValue([
      {
        commandId: 'cmd-1',
        agentId: 'a1',
        hostname: 'DESKTOP-8027HSF',
        action: 'preload',
        packageIds: ['anydesk.anydesk'],
        status: 'Completed',
        createdAt: '2026-12-15T15:23:55Z',
        result: 'p2ppreload: agendado',
      },
    ]);

    renderPanel();

    fireEvent.click(screen.getByRole('button', { name: /Histórico de Disparos P2P/ }));
    expect(await screen.findByText('DESKTOP-8027HSF')).toBeTruthy();
    expect(screen.getByText('anydesk.anydesk')).toBeTruthy();
    expect(screen.getByText('Concluído')).toBeTruthy();
  });
});
