import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { P2pCampaignsPanel } from './P2pCampaignsPanel';

const { listCampaignsMock, retryMock, convertMock, updateMock } = vi.hoisted(() => ({
  listCampaignsMock: vi.fn(),
  retryMock: vi.fn(),
  convertMock: vi.fn(),
  updateMock: vi.fn(),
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

  it('permite editar nome, limiar e flags de uma campanha ativa', async () => {
    listCampaignsMock.mockResolvedValue([
      {
        id: 'camp-2',
        name: 'Rollout Inicial',
        packageId: '7zip.7zip',
        installationType: 'winget',
        actionType: 'UpdateOrInstallPackage',
        forceCache: false,
        pinArtifact: false,
        respectMaintenanceWindow: false,
        readinessThresholdPercent: 80,
        scopeType: 'global',
        includeTags: ['ti'],
        excludeTags: [],
        totalTargeted: 5,
        dispatchedCount: 5,
        queuedCount: 0,
        cachedCount: 3,
        pendingCount: 2,
        readinessPercent: 60,
        thresholdReached: false,
        status: 'active',
        createdAtUtc: '2026-12-15T12:00:00Z',
        updatedAtUtc: '2026-12-15T12:00:00Z',
      },
    ]);
    updateMock.mockResolvedValue({ id: 'camp-2', name: 'Rollout Editado' });

    renderPanel();

    expect(await screen.findByText('Rollout Inicial')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: /Editar/ }));

    const nameInput = screen.getByPlaceholderText('Nome da campanha');
    fireEvent.change(nameInput, { target: { value: 'Rollout Editado' } });

    const thresholdInput = screen.getByDisplayValue('80');
    fireEvent.change(thresholdInput, { target: { value: '95' } });

    fireEvent.click(screen.getByRole('button', { name: 'Salvar alterações' }));

    await waitFor(() => expect(updateMock).toHaveBeenCalledTimes(1));
    expect(updateMock).toHaveBeenCalledWith(
      'camp-2',
      expect.objectContaining({
        name: 'Rollout Editado',
        readinessThresholdPercent: 95,
        includeTags: ['ti'],
      }),
    );
  });
});
