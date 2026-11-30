import { beforeEach, describe, expect, it, vi } from 'vitest';

// Espiões em vi.hoisted: as fábricas de vi.mock são içadas, então um `const`
// comum ainda estaria em TDZ quando a fábrica roda.
const spies = vi.hoisted(() => ({ refreshData: vi.fn() }));

vi.mock('@/api', () => ({
  agentsApi: { refreshData: spies.refreshData },
}));

import {
  buildFullInventoryFlags,
  requestFullInventory,
  type InventoryRefreshFlags,
} from './agentInventoryRefresh';

/** As sete coletas base — sempre solicitadas, nunca opcionais. */
const BASE_FLAGS: Array<keyof InventoryRefreshFlags> = [
  'listeningPorts',
  'openConnections',
  'software',
  'printers',
  'hardware',
  'startupItems',
  'scheduledTasks',
];

/** Resposta real do endpoint (AgentsController.RefreshAgentData). */
const DISPATCH_SENT = {
  success: true,
  commandId: 'cmd-1',
  sent: true,
  queued: false,
  status: 'Sent',
};

beforeEach(() => {
  spies.refreshData.mockReset();
  spies.refreshData.mockResolvedValue(DISPATCH_SENT);
});

describe('buildFullInventoryFlags', () => {
  it('pede TODAS as sete coletas base', () => {
    const flags = buildFullInventoryFlags();

    for (const flag of BASE_FLAGS) {
      expect(flags[flag], `flag '${flag}' deveria ser true`).toBe(true);
    }
  });

  it('nenhuma flag fica false por padrão (flag omitida = coleta parcial no agente)', () => {
    // Regressão-guarda: o agente Go (systeminfo_handler.go, handleRefreshOnDemand)
    // interpreta "nenhuma flag true" como "só Ports + Connections". Uma flag
    // faltando aqui degradaria a recoleta completa de forma silenciosa.
    const flags = buildFullInventoryFlags();
    const falsas = Object.entries(flags)
      .filter(([, valor]) => valor !== true)
      .map(([nome]) => nome);

    expect(falsas).toEqual([]);
  });

  it('inclui a varredura de Windows Update por padrão', () => {
    expect(buildFullInventoryFlags().windowsUpdates).toBe(true);
  });

  it('respeita includeWindowsUpdates: false e mantém as demais coletas ligadas', () => {
    const flags = buildFullInventoryFlags({ includeWindowsUpdates: false });

    expect(flags.windowsUpdates).toBe(false);
    for (const flag of BASE_FLAGS) {
      expect(flags[flag], `flag '${flag}' deveria continuar true`).toBe(true);
    }
  });

  it('respeita includeWindowsUpdates: true explícito', () => {
    expect(buildFullInventoryFlags({ includeWindowsUpdates: true }).windowsUpdates).toBe(true);
  });

  it('objeto vazio de opções equivale ao padrão', () => {
    expect(buildFullInventoryFlags({})).toEqual(buildFullInventoryFlags());
  });
});

describe('requestFullInventory', () => {
  it('envia o id do agente e as oito flags', async () => {
    await requestFullInventory('agent-42');

    expect(spies.refreshData).toHaveBeenCalledTimes(1);
    const [agentId, flags] = spies.refreshData.mock.calls[0] as [string, InventoryRefreshFlags];

    expect(agentId).toBe('agent-42');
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

  it('repassa includeWindowsUpdates: false para a API', async () => {
    await requestFullInventory('agent-7', { includeWindowsUpdates: false });

    const [, flags] = spies.refreshData.mock.calls[0] as [string, InventoryRefreshFlags];
    expect(flags.windowsUpdates).toBe(false);
  });

  it('devolve a resposta da API com o desfecho do dispatch', async () => {
    await expect(requestFullInventory('agent-1')).resolves.toEqual(DISPATCH_SENT);
  });

  it('propaga queued=true (agente offline) para a UI avisar da fila', async () => {
    spies.refreshData.mockResolvedValue({
      success: true,
      commandId: 'cmd-2',
      sent: false,
      queued: true,
      status: 'Pending',
    });

    const response = await requestFullInventory('agent-9', { includeWindowsUpdates: false });
    expect(response.queued).toBe(true);
    expect(response.sent).toBe(false);
  });

  it('propaga o erro da API para o chamador tratar no toast', async () => {
    spies.refreshData.mockRejectedValue(new Error('403 Sem permissão'));

    await expect(requestFullInventory('agent-1')).rejects.toThrow('403 Sem permissão');
  });
});
