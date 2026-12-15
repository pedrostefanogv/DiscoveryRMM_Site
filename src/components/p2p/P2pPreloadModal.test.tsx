import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { AppInstallationType } from '@/api';
import { P2pPreloadModal } from './P2pPreloadModal';

const { getCatalogMock, preloadFleetMock, getPreloadStatusMock } = vi.hoisted(() => ({
  getCatalogMock: vi.fn(),
  preloadFleetMock: vi.fn(),
  getPreloadStatusMock: vi.fn(),
}));

vi.mock('@/api', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/api')>();
  return {
    ...actual,
    appStoreApi: {
      ...actual.appStoreApi,
      getCatalog: getCatalogMock,
    },
    p2pApi: {
      ...actual.p2pApi,
      preloadFleet: preloadFleetMock,
      getPreloadStatus: getPreloadStatusMock,
    },
  };
});

vi.mock('@/hooks/useClients', () => ({
  useClients: () => ({ data: [{ id: 'c1', name: 'Cliente A' }], isLoading: false }),
}));

vi.mock('@/hooks/useSites', () => ({
  useSites: () => ({ data: [{ id: 's1', name: 'Matriz' }], isLoading: false }),
}));

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

function renderModal() {
  const qc = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  return render(
    <QueryClientProvider client={qc}>
      <P2pPreloadModal open onClose={vi.fn()} target={{ mode: 'scope' }} />
    </QueryClientProvider>,
  );
}

describe('P2pPreloadModal', () => {
  it('permite selecionar app customizado e disparar pré-carga P2P no parque', async () => {
    getCatalogMock.mockImplementation(async (params: { installationType?: AppInstallationType }) => {
      if (params.installationType === AppInstallationType.Custom) {
        return {
          items: [
            {
              packageId: 'erp-custom',
              name: 'ERP Custom',
              version: '2.0.0',
              fileName: 'erp-setup.exe',
              fileSizeBytes: 2048,
            },
          ],
          hasMore: false,
        };
      }
      return { items: [], hasMore: false };
    });

    preloadFleetMock.mockResolvedValue({
      scope: 'global',
      scopeId: '00000000-0000-0000-0000-000000000000',
      correlationId: 'corr-1',
      totalAgents: 5,
      eligibleAgents: 5,
      dispatched: 4,
      queued: 1,
      failed: 0,
      skippedOffline: 0,
      skippedMaintenance: 0,
      items: [],
    });

    getPreloadStatusMock.mockResolvedValue({
      packageId: 'erp-custom',
      installationType: 'custom',
      version: '2.0.0',
      artifactKey: 'custom:erpcustom:v2.0.0',
      totalAgents: 5,
      cachedCount: 2,
      pendingCount: 3,
      agents: [],
    });

    renderModal();

    const itemCheckbox = await screen.findByLabelText(/ERP Custom/i);
    fireEvent.click(itemCheckbox);

    fireEvent.click(screen.getByLabelText(/Fixar no cache P2P/i));
    fireEvent.click(screen.getByLabelText(/Respeitar janela de manutenção/i));

    const dispatchBtn = screen.getByRole('button', { name: /Disparar pré-carga P2P \(1\)/ });
    fireEvent.click(dispatchBtn);

    await waitFor(() => {
      expect(preloadFleetMock).toHaveBeenCalledTimes(1);
    });
    expect(preloadFleetMock.mock.calls[0][0]).toMatchObject({
      saveAsCampaign: true,
      pinArtifact: true,
      respectMaintenanceWindow: true,
      readinessThresholdPercent: 80,
    });
    expect(preloadFleetMock.mock.calls[0][0].packages[0]).toMatchObject({
      packageId: 'erp-custom',
      installationType: 'custom',
      version: '2.0.0',
      pin: true,
      respectMaintenanceWindow: true,
    });
    expect(await screen.findByText(/Lote despachado \(5 agente\(s\) no escopo\)/)).toBeTruthy();
  });

  it('permite adicionar PackageId Winget manualmente', async () => {
    getCatalogMock.mockResolvedValue({ items: [], hasMore: false });
    renderModal();

    fireEvent.click(screen.getByRole('button', { name: 'Winget' }));
    const input = screen.getByPlaceholderText(/AnyDesk\.AnyDesk/i);
    fireEvent.change(input, { target: { value: 'AnyDesk.AnyDesk' } });
    fireEvent.click(screen.getByRole('button', { name: 'Adicionar' }));

    expect(screen.getByText(/AnyDesk\.AnyDesk \(winget\)/)).toBeTruthy();
  });
});
