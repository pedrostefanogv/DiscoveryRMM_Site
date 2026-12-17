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

  it('mantém duração e motivo selecionados quando o componente pai re-renderiza com novo objeto target', async () => {
    const onClose = vi.fn();
    const { rerender } = render(
      <MaintenanceModeModal
        open
        mode="enable"
        target={{ scope: 'agent', id: 'a1', name: 'PC-01' }}
        onClose={onClose}
      />,
    );

    const fourHoursBtn = screen.getByRole('button', { name: '4 horas' });
    fireEvent.click(fourHoursBtn);
    fireEvent.click(screen.getByRole('button', { name: 'Atualização manual' }));

    rerender(
      <MaintenanceModeModal
        open
        mode="enable"
        target={{ scope: 'agent', id: 'a1', name: 'PC-01' }}
        onClose={onClose}
      />,
    );

    expect(screen.getByRole('button', { name: '4 horas' }).getAttribute('aria-pressed')).toBe('true');

    const beforeSubmit = Date.now();
    fireEvent.click(screen.getByRole('button', { name: 'Ativar manutenção' }));

    await waitFor(() => {
      expect(setAgentSpy).toHaveBeenCalledTimes(1);
    });

    const payload = setAgentSpy.mock.calls[0][0] as {
      id: string;
      enabled: boolean;
      reason: string | null;
      untilUtc: string | null;
    };
    expect(payload.id).toBe('a1');
    expect(payload.enabled).toBe(true);
    expect(payload.reason).toBe('Atualização manual');
    expect(payload.untilUtc).toBeTruthy();

    const diffHours = (new Date(payload.untilUtc!).getTime() - beforeSubmit) / (60 * 60 * 1000);
    expect(diffHours).toBeGreaterThan(3.9);
    expect(diffHours).toBeLessThan(4.1);
  });

  it('permite desmarcar chip de motivo rápido ao clicar novamente', () => {
    render(
      <MaintenanceModeModal
        open
        mode="enable"
        target={{ scope: 'agent', id: 'a1', name: 'PC-01' }}
        onClose={vi.fn()}
      />,
    );

    const chip = screen.getByRole('button', { name: 'Troca de hardware' });
    fireEvent.click(chip);
    expect(chip.getAttribute('aria-pressed')).toBe('true');
    expect((screen.getByPlaceholderText(/Troca de SSD/) as HTMLInputElement).value).toBe('Troca de hardware');

    fireEvent.click(chip);
    expect(chip.getAttribute('aria-pressed')).toBe('false');
    expect((screen.getByPlaceholderText(/Troca de SSD/) as HTMLInputElement).value).toBe('');
  });

  it('rejeita data/hora no passado na duração personalizada', () => {
    render(
      <MaintenanceModeModal
        open
        mode="enable"
        target={{ scope: 'agent', id: 'a1', name: 'PC-01' }}
        onClose={vi.fn()}
      />,
    );

    fireEvent.click(screen.getByRole('button', { name: 'Personalizado' }));

    const dateInput = document.querySelector('input[type="datetime-local"]') as HTMLInputElement;
    expect(dateInput).toBeTruthy();

    fireEvent.change(dateInput, { target: { value: '2020-01-01T10:00' } });
    expect(screen.getByText('Informe uma data e hora futura para o término da manutenção.')).toBeTruthy();
    expect((screen.getByRole('button', { name: 'Ativar manutenção' }) as HTMLButtonElement).disabled).toBe(true);

    fireEvent.change(dateInput, { target: { value: '2099-01-01T10:00' } });
    expect(screen.queryByText('Informe uma data e hora futura para o término da manutenção.')).toBeNull();
    expect((screen.getByRole('button', { name: 'Ativar manutenção' }) as HTMLButtonElement).disabled).toBe(false);
  });
});
