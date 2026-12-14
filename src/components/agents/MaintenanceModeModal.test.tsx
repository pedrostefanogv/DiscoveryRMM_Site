import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { MaintenanceModeModal } from './MaintenanceModeModal';

const setAgentSpy = vi.fn().mockResolvedValue({});
const setBulkSpy = vi.fn().mockResolvedValue({});
const setSiteSpy = vi.fn().mockResolvedValue({});
const setClientSpy = vi.fn().mockResolvedValue({});

vi.mock('@/hooks/useAgents', () => ({
  useSetAgentMaintenance: () => ({ mutateAsync: setAgentSpy, isPending: false }),
  useSetBulkAgentsMaintenance: () => ({ mutateAsync: setBulkSpy, isPending: false }),
}));

vi.mock('@/hooks/useSites', () => ({
  useSetSiteMaintenance: () => ({ mutateAsync: setSiteSpy, isPending: false }),
}));

vi.mock('@/hooks/useClients', () => ({
  useSetClientMaintenance: () => ({ mutateAsync: setClientSpy, isPending: false }),
}));

describe('MaintenanceModeModal', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('ativa manutenção para agente individual com motivo rápido e duração indeterminada', async () => {
    const onClose = vi.fn();
    render(
      <MaintenanceModeModal
        open
        mode="enable"
        target={{ scope: 'agent', id: 'a1', name: 'PC-01' }}
        onClose={onClose}
      />,
    );

    fireEvent.click(screen.getByRole('button', { name: 'Indeterminado' }));
    fireEvent.click(screen.getByRole('button', { name: 'Troca de hardware' }));
    fireEvent.click(screen.getByRole('button', { name: 'Ativar manutenção' }));

    await waitFor(() => {
      expect(setAgentSpy).toHaveBeenCalledWith({
        id: 'a1',
        enabled: true,
        reason: 'Troca de hardware',
        untilUtc: null,
      });
    });
    expect(onClose).toHaveBeenCalled();
  });

  it('desativa manutenção para site inteiro enviando enabled=false e untilUtc=null', async () => {
    const onClose = vi.fn();
    render(
      <MaintenanceModeModal
        open
        mode="disable"
        target={{ scope: 'site', id: 's1', name: 'Filial SP', agentCount: 12 }}
        onClose={onClose}
      />,
    );

    fireEvent.click(screen.getByRole('button', { name: 'Desativar manutenção' }));

    await waitFor(() => {
      expect(setSiteSpy).toHaveBeenCalledWith({
        siteId: 's1',
        enabled: false,
        reason: null,
        untilUtc: null,
      });
    });
    expect(onClose).toHaveBeenCalled();
  });
});
