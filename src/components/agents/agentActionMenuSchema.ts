import { ADVANCED_ACTIONS } from './advancedActions';
import { getRemoteAccessModes, type RemoteAccessMode } from './remoteAccessActions';

export type AgentActionTopLevelKey =
  | 'remote'
  | 'chat'
  | 'notify'
  | 'update'
  | 'automation'
  | 'patches'
  | 'power'
  | 'wol'
  | 'advanced'
  | 'approve-zero-touch'
  | 'maintenance'
  | 'transfer'
  | 'delete';

export interface AgentActionVisibilityContext {
  isLinux: boolean;
  supportsScreen: boolean;
  isOnlineNow: boolean;
  canManageAgent: boolean;
  zeroTouchPending: boolean;
}

export interface AgentActionMenuPlan {
  topLevelKeys: AgentActionTopLevelKey[];
  remoteModes: RemoteAccessMode[];
  advancedActionKinds: string[];
  allowSessionLock: boolean;
  allowWindowsUpdatePower: boolean;
}

/**
 * Fonte única da especificação de visibilidade e ordem das ações do agente
 * (compartilhada como contrato entre AgentContextMenu, AgentList e AgentDetail).
 *
 * Ações sem suporte no agente Linux (chat, notificação, patches, lock,
 * restart-firmware, restart-advanced, rdp, registry) são sempre suprimidas
 * quando `isLinux === true`.
 */
export function buildAgentActionMenuPlan(
  ctx: AgentActionVisibilityContext,
): AgentActionMenuPlan {
  const { isLinux, supportsScreen, isOnlineNow, canManageAgent, zeroTouchPending } = ctx;

  const topLevelKeys: AgentActionTopLevelKey[] = ['remote'];

  if (!isLinux) {
    topLevelKeys.push('chat', 'notify');
  }

  topLevelKeys.push('update', 'automation');

  if (!isLinux) {
    topLevelKeys.push('patches');
  }

  topLevelKeys.push(isOnlineNow ? 'power' : 'wol');
  topLevelKeys.push('advanced');

  if (canManageAgent && zeroTouchPending) {
    topLevelKeys.push('approve-zero-touch');
  }

  if (canManageAgent) {
    topLevelKeys.push('maintenance', 'transfer', 'delete');
  }

  const remoteModes = getRemoteAccessModes({ isLinux, supportsScreen });

  const advancedActionKinds: string[] = [];
  for (const action of ADVANCED_ACTIONS) {
    if (isLinux && (action.kind === 'restart-advanced' || action.kind === 'restart-firmware')) {
      continue;
    }
    advancedActionKinds.push(action.kind);
    if (action.kind === 'debug' && canManageAgent) {
      advancedActionKinds.push('machine-type');
    }
  }

  return {
    topLevelKeys,
    remoteModes,
    advancedActionKinds,
    allowSessionLock: !isLinux,
    allowWindowsUpdatePower: !isLinux,
  };
}
