import { describe, expect, it } from 'vitest';
import { buildAgentActionMenuPlan } from './agentActionMenuSchema';
import { getRemoteAccessModes } from './remoteAccessActions';

describe('getRemoteAccessModes', () => {
  it('expõe todas as 8 abas para Windows com suporte a tela', () => {
    const tabs = getRemoteAccessModes({ isLinux: false, supportsScreen: true }).map((m) => m.tab);
    expect(tabs).toEqual([
      'screen',
      'terminal',
      'files',
      'rdp',
      'processes',
      'services',
      'registry',
      'proxy',
    ]);
  });

  it('suprime rdp e registry em Linux Desktop, mantendo screen', () => {
    const tabs = getRemoteAccessModes({ isLinux: true, supportsScreen: true }).map((m) => m.tab);
    expect(tabs).toEqual(['screen', 'terminal', 'files', 'processes', 'services', 'proxy']);
  });

  it('suprime screen, rdp e registry em Linux Headless', () => {
    const tabs = getRemoteAccessModes({ isLinux: true, supportsScreen: false }).map((m) => m.tab);
    expect(tabs).toEqual(['terminal', 'files', 'processes', 'services', 'proxy']);
  });
});

describe('buildAgentActionMenuPlan — paridade e supressão Linux', () => {
  it('exibe ações exclusivas de Windows apenas quando isLinux=false', () => {
    const plan = buildAgentActionMenuPlan({
      isLinux: false,
      supportsScreen: true,
      isOnlineNow: true,
      canManageAgent: true,
      zeroTouchPending: true,
    });

    expect(plan.topLevelKeys).toEqual([
      'remote',
      'chat',
      'notify',
      'update',
      'automation',
      'patches',
      'power',
      'advanced',
      'approve-zero-touch',
      'maintenance',
      'transfer',
      'delete',
    ]);
    expect(plan.advancedActionKinds).toEqual([
      'inventory',
      'debug',
      'machine-type',
      'restart-firmware',
      'restart-advanced',
      'recovery',
    ]);
    expect(plan.allowSessionLock).toBe(true);
    expect(plan.allowWindowsUpdatePower).toBe(true);
  });

  it('suprime chat, notify, patches, lock, restart-firmware e restart-advanced em todo agente Linux', () => {
    const plan = buildAgentActionMenuPlan({
      isLinux: true,
      supportsScreen: true,
      isOnlineNow: true,
      canManageAgent: true,
      zeroTouchPending: false,
    });

    expect(plan.topLevelKeys).toEqual([
      'remote',
      'update',
      'automation',
      'power',
      'advanced',
      'maintenance',
      'transfer',
      'delete',
    ]);
    expect(plan.advancedActionKinds).toEqual(['inventory', 'debug', 'machine-type', 'recovery']);
    expect(plan.allowSessionLock).toBe(false);
    expect(plan.allowWindowsUpdatePower).toBe(false);
  });

  it('troca power por wol quando offline e esconde machine-type sem permissão de gestão', () => {
    const plan = buildAgentActionMenuPlan({
      isLinux: true,
      supportsScreen: false,
      isOnlineNow: false,
      canManageAgent: false,
      zeroTouchPending: true,
    });

    expect(plan.topLevelKeys).toEqual(['remote', 'update', 'automation', 'wol', 'advanced']);
    expect(plan.advancedActionKinds).toEqual(['inventory', 'debug', 'recovery']);
  });
});
