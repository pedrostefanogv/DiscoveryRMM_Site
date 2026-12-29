import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import toast from 'react-hot-toast';
import { ApiError, agentUpdatesApi, type PowerActionKind } from '@/api';
import { Icon, ConfirmDialog, ContextMenu, type ContextMenuItem } from '@/components/ui';
import { TransferAgentModal } from '@/components/agents/TransferAgentModal';
import { MaintenanceModeModal } from '@/components/agents/MaintenanceModeModal';
import PowerActionModal from '@/components/agents/PowerActionModal';
import UpdatePowerActionModal from '@/components/agents/UpdatePowerActionModal';
import AgentNotificationModal, { type AgentNotificationPayload } from '@/components/agents/AgentNotificationModal';
import WakeOnLanModal from '@/components/agents/WakeOnLanModal';
import { PowerActionVerbDialog } from '@/components/agents/PowerActionVerbDialog';
import { POWER_ACTION_VERBS, getPowerActionVerb, powerVerbIcon, type PowerActionVerb } from '@/components/agents/powerActionVerbs';
import { ADVANCED_ACTIONS, ADVANCED_MENU_ICON, advancedActionIcon } from '@/components/agents/advancedActions';
import { requestFullInventory } from '@/utils/agentInventoryRefresh';
import { useApproveZeroTouch, useDeleteAgent, usePowerAction, useRecoverAgent, useRestartAgent, useSetAgentMachineType, useShutdownAgent, useWakeOnLan } from '@/hooks/useAgents';
import { useSendAgentNotification } from '@/hooks/useAgentAlerts';
import {
  useApproveAgentPendingWindowsUpdates,
  useInstallApprovedWindowsUpdates,
  useScanAgentWindowsUpdates,
} from '@/hooks/useAgentWindowsUpdates';
import { useAuthorization } from '@/auth/authorization';
import { isAgentOnlineNow, isAgentPossiblyOnline } from '@/utils/agentStatus';
import { agentSupportsRemoteScreen, isLinuxAgent } from '@/utils/agentPlatform';
import { hasPendingWindowsUpdatePowerOption } from '@/utils/agentReboot';
import { awaitAgentCommandById, notifyAgentCommandOutcome } from '@/pages/agents/agentDetailUtils';
import { openRemoteDebugPopup } from '@/pages/agents/remoteDebugLauncher';
import { openRemoteSessionPopup } from '@/pages/agents/remoteSessionLauncher';
import { openAgentSupportChatWindow } from '@/pages/agents/agentSupportChatLauncher';
import type { AgentCardAgent } from './AgentCard';

interface AgentContextMenuProps {
  agent: AgentCardAgent;
  now: number;
  position: { x: number; y: number };
  onClose: () => void;
}

/**
 * Menu de contexto do agente (botão direito), com as mesmas ações da listagem
 * geral /agents. Encapsula os modais de transferência, energia, WoL,
 * notificação e exclusão.
 */
export function AgentContextMenu({ agent, now, position, onClose }: AgentContextMenuProps) {
  const approveZeroTouch = useApproveZeroTouch();
  const restartAgent = useRestartAgent();
  const shutdownAgent = useShutdownAgent();
  const powerAction = usePowerAction();
  const recoverAgent = useRecoverAgent();
  const wakeOnLan = useWakeOnLan();
  const deleteAgent = useDeleteAgent();
  const setMachineType = useSetAgentMachineType();
  const sendAgentNotification = useSendAgentNotification();
  // Ações de Windows Update do agente (aba "Atualizações"): mesmos hooks usados
  // pelo AgentWindowsUpdatesPanel/PatchesPending, que já invalidam as queries
  // de patches no onSuccess.
  const scanWindowsUpdates = useScanAgentWindowsUpdates();
  const approvePendingWindowsUpdates = useApproveAgentPendingWindowsUpdates();
  const installApprovedWindowsUpdates = useInstallApprovedWindowsUpdates();
  const navigate = useNavigate();
  const { hasAnyPermission } = useAuthorization();

  const canManageAgent = hasAnyPermission(['Agents.Edit', 'agents.*', 'admin.*']);
  const canExecuteAgent = hasAnyPermission(['Agents.Execute', 'Agents.Edit', 'agents.*', 'admin.*']);
  // Patches são um domínio de permissão PRÓPRIO: o menu não usa Agents.* aqui
  // (mesma convenção do AgentWindowsUpdatesPanel e das telas de /patches).
  const canApprovePatches = hasAnyPermission(['Patches.Edit', 'patches.*', 'admin.*']);
  const canExecutePatches = hasAnyPermission(['Patches.Execute', 'patches.*', 'admin.*']);
  const online = isAgentOnlineNow(agent, now);
  const isLinux = isLinuxAgent(agent);
  const supportsScreen = agentSupportsRemoteScreen(agent);
  // Considera Linux headless quando não há sessão gráfica nem usuário reportado.
  const isHeadlessLinux = isLinux && !agent.hasGraphicalSession && !agent.loggedUser?.trim();
  // Sessões AO VIVO (acesso remoto, chat, debug) exigem a máquina acessível.
  // Já update e notificação passam pelo dispatcher de comandos: são persistidos
  // e reentregues quando o agent reconectar, então seguem habilitados offline
  // (apenas com aviso de fila).
  const canReachAgent = isAgentPossiblyOnline(agent, now);
  const offlineLiveHint = 'agente offline';
  const offlineQueueHint = 'agente offline — o comando entra na fila e é entregue quando ele reconectar';
  // Sinal mais conservador, só para a confirmação destrutiva de exclusão: o
  // servidor ainda pode considerar o agente online (status no banco) depois de
  // a UI já o tratar como offline.
  const deleteConfirmOnline = isAgentPossiblyOnline(agent, now);

  const [remoteDebugAgentId, setRemoteDebugAgentId] = useState<string | null>(null);
  const [refreshingInventoryAgentId, setRefreshingInventoryAgentId] = useState<string | null>(null);
  const [updatingAgentId, setUpdatingAgentId] = useState<string | null>(null);
  const [scanningPatchesAgentId, setScanningPatchesAgentId] = useState<string | null>(null);
  const [approvingPatchesAgentId, setApprovingPatchesAgentId] = useState<string | null>(null);
  const [installingPatchesAgentId, setInstallingPatchesAgentId] = useState<string | null>(null);
  const [approvingAgentId, setApprovingAgentId] = useState<string | null>(null);
  const [transferAgent, setTransferAgent] = useState<AgentCardAgent | null>(null);
  const [powerActionAgent, setPowerActionAgent] = useState<{ agent: AgentCardAgent; action: 'restart' | 'shutdown' } | null>(null);
  const [updatePowerAction, setUpdatePowerAction] = useState<{ agent: AgentCardAgent; action: 'restart' | 'shutdown' } | null>(null);
  // Verbo de energia genérico pendente de confirmação (BIOS/UEFI, Opções
  // Avançadas, bloquear sessão).
  const [powerVerbAgent, setPowerVerbAgent] = useState<{ agent: AgentCardAgent; verb: PowerActionVerb } | null>(null);
  const [wolAgent, setWolAgent] = useState<AgentCardAgent | null>(null);
  const [notificationAgent, setNotificationAgent] = useState<AgentCardAgent | null>(null);
  const [deleteConfirmOpen, setDeleteConfirmOpen] = useState(false);
  // Recuperação de fábrica é destrutiva (apaga a config local do agente): exige
  // confirmação explícita antes de despachar o comando.
  const [recoveryConfirmOpen, setRecoveryConfirmOpen] = useState(false);
  const [maintenanceModalMode, setMaintenanceModalMode] = useState<'enable' | 'disable' | null>(null);

  const openRemoteControl = () => {
    void openRemoteSessionPopup(
      supportsScreen
        ? { agentId: agent.id, kind: 'screen', transport: 'nats' }
        : { agentId: agent.id, kind: 'terminal', transport: 'nats', tab: 'terminal' },
    ).catch((error) => {
      toast.error(error instanceof Error ? error.message : 'Falha ao abrir o acesso remoto.');
    });
  };

  // Chat de suporte com a MÁQUINA (conversa avulsa, sem chamado) numa janela
  // dedicada. window.open é síncrono: bloqueadores de popup barram a abertura
  // depois de um await.
  const openSupportChat = () => {
    try {
      openAgentSupportChatWindow(agent.id, true);
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'Falha ao abrir o chat de suporte.');
    }
  };

  const openRemoteDebug = async () => {
    if (remoteDebugAgentId) return;
    setRemoteDebugAgentId(agent.id);
    try {
      await openRemoteDebugPopup({ agentId: agent.id, payload: { logLevel: 'debug', preferredTransport: 'nats', ttlMinutes: 20 } });
      toast.success(`Debug remoto aberto para ${agent.displayName ?? agent.hostname}.`);
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'Falha ao abrir o console de remote debug.');
    } finally {
      setRemoteDebugAgentId(null);
    }
  };

  // Recoleta COMPLETA de inventário (recoleta de todas as fatias de uma vez).
  // Assíncrona: o comando é persistido pelo dispatcher e o resultado chega no
  // upload do próprio agente. Offline NÃO bloqueia — só entra na fila.
  const handleRefreshInventory = async () => {
    if (refreshingInventoryAgentId) return;
    setRefreshingInventoryAgentId(agent.id);
    try {
      const response = await requestFullInventory(agent.id);
      toast.success(
        response.queued
          ? `Recoleta de inventário na fila para ${agent.displayName ?? agent.hostname}. Será executada quando o agente reconectar.`
          : `Recoleta de inventário solicitada para ${agent.displayName ?? agent.hostname}.`,
      );
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'Falha ao solicitar a recoleta de inventário.');
    } finally {
      setRefreshingInventoryAgentId(null);
    }
  };

  const handleTriggerAgentUpdate = async () => {
    if (updatingAgentId) return;
    setUpdatingAgentId(agent.id);
    try {
      await agentUpdatesApi.forceAgentCheck(agent.id);
      toast.success(`Verificação de update disparada para ${agent.displayName ?? agent.hostname}.`);
    } catch (error) {
      const message = error instanceof ApiError
        ? error.message
        : error instanceof Error
          ? error.message
          : 'Falha ao disparar atualização do agente.';
      toast.error(message);
    } finally {
      setUpdatingAgentId(null);
    }
  };

  const handleApproveZeroTouch = async () => {
    if (!agent.zeroTouchPending || !canManageAgent || approvingAgentId) return;
    if (!window.confirm(`Aprovar o provisionamento Zero-Touch do agente "${agent.displayName ?? agent.hostname}"?`)) return;

    setApprovingAgentId(agent.id);
    try {
      await approveZeroTouch.mutateAsync(agent.id);
      toast.success(`Agente ${agent.displayName ?? agent.hostname} aprovado para comunicação com a API.`);
    } catch (error) {
      const message = error instanceof ApiError
        ? error.message
        : error instanceof Error
          ? error.message
          : 'Falha ao aprovar o agente.';
      toast.error(message);
    } finally {
      setApprovingAgentId(null);
    }
  };

  const handleDeleteAgent = async () => {
    try {
      await deleteAgent.mutateAsync(agent.id);
      toast.success(
        deleteConfirmOnline
          ? `Agente ${agent.displayName ?? agent.hostname} movido para a lixeira. Comando de desinstalação enviado.`
          : `Agente ${agent.displayName ?? agent.hostname} movido para a lixeira (offline — não foi desinstalado).`,
      );
      setDeleteConfirmOpen(false);
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'Falha ao mover o agente para a lixeira.');
    }
  };

  // Desfecho do SERVIDOR: "sent" = comando publicado agora; "queued" = o agente
  // está offline e a recuperação só acontece quando ele reconectar. As duas
  // mensagens precisam ser diferentes para não prometer uma limpeza imediata.
  const handleRecoverAgent = async () => {
    try {
      const response = await recoverAgent.mutateAsync(agent.id);
      toast.success(
        response.queued
          ? `Recuperação na fila para ${agent.displayName ?? agent.hostname}. O agente está sem conexão: a recuperação ocorrerá quando ele reconectar.`
          : `Recuperação enviada para ${agent.displayName ?? agent.hostname}. O agente vai limpar a configuração local e reiniciar o serviço.`,
      );
      setRecoveryConfirmOpen(false);
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'Falha ao enviar a recuperação de fábrica do agente.');
    }
  };

  const handlePowerActionConfirm = async (data: { delaySeconds: number; force: boolean; message: string; notifyUser: boolean }) => {
    if (!powerActionAgent) return;
    const { agent, action } = powerActionAgent;
    // O POST devolve commandId: confirma só o despacho. O desfecho real vem do
    // histórico de comandos — polling único em background (helper compartilhado).
    const response = action === 'restart'
      ? await restartAgent.mutateAsync({ id: agent.id, data })
      : await shutdownAgent.mutateAsync({ id: agent.id, data });
    void awaitAgentCommandById(agent.id, response.commandId).then(notifyAgentCommandOutcome);
  };

  // Verbos do comando genérico "poweraction" (BIOS/UEFI, Opções Avançadas,
  // bloquear sessão). O agent valida a capacidade de cada verbo (ex.: /fw
  // exige UEFI) e devolve falha tipada no acompanhamento.
  const handlePowerVerbConfirm = async () => {
    if (!powerVerbAgent) return;
    const { agent, verb } = powerVerbAgent;
    try {
      const response = await powerAction.mutateAsync({ id: agent.id, data: verb.request });
      void awaitAgentCommandById(agent.id, response.commandId).then(notifyAgentCommandOutcome);
      setPowerVerbAgent(null);
    } catch (error) {
      toast.error(error instanceof Error ? error.message : verb.errorMessage);
    }
  };

  const handleWakeOnLanConfirm = async (data: { broadcastAddress?: string }) => {
    if (!wolAgent) throw new Error('No agent selected');
    return await wakeOnLan.mutateAsync({ id: wolAgent.id, data });
  };

  const handleNotificationConfirm = async (data: AgentNotificationPayload) => {
    if (!notificationAgent) return;
    await sendAgentNotification.mutateAsync({ agentId: notificationAgent.id, ...data });
  };

  // Ações de Windows Update. Diferente de "Atualizar agente"/"Atualizar e
  // reiniciar" (que são auto-update do BINÁRIO), aqui é Windows Update.
  // O dispatcher persiste o comando: offline NÃO bloqueia, só entra na fila.
  const handleScanWindowsUpdates = async () => {
    if (!canExecutePatches || scanningPatchesAgentId) return;
    setScanningPatchesAgentId(agent.id);
    try {
      const result = await scanWindowsUpdates.mutateAsync({ agentId: agent.id, reason: 'menu de contexto do agente' });
      toast.success(result.message);
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'Falha ao solicitar varredura de atualizações.');
    } finally {
      setScanningPatchesAgentId(null);
    }
  };

  const handleApprovePendingWindowsUpdates = async () => {
    if (!canApprovePatches || approvingPatchesAgentId) return;
    setApprovingPatchesAgentId(agent.id);
    try {
      // Escopo "Agent": aprova só o que está pendente nesta máquina.
      const result = await approvePendingWindowsUpdates.mutateAsync({
        agentId: agent.id,
        action: 'Approve',
        scope: 'Agent',
        reason: 'aprovação em lote pelo menu de contexto do agente',
      });
      toast.success(result.message);
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'Falha ao aprovar as atualizações pendentes.');
    } finally {
      setApprovingPatchesAgentId(null);
    }
  };

  const handleInstallApprovedWindowsUpdates = async () => {
    if (!canExecutePatches || installingPatchesAgentId) return;
    setInstallingPatchesAgentId(agent.id);
    try {
      // postAction 'none': instalar não reinicia nem desliga a máquina.
      const result = await installApprovedWindowsUpdates.mutateAsync({ agentId: agent.id, postAction: 'none' });
      toast.success(result.message);
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'Falha ao instalar as atualizações aprovadas.');
    } finally {
      setInstallingPatchesAgentId(null);
    }
  };

  const items: ContextMenuItem[] = [
    {
      key: 'remote',
      label: supportsScreen ? 'Acesso remoto' : 'Acesso remoto (Terminal)',
      icon: <Icon name={supportsScreen ? 'desktop_windows' : 'terminal'} className="h-4 w-4" />,
      // Sessão ao vivo: sem o agent online a sessão não conecta.
      disabled: !canReachAgent,
      hint: canReachAgent ? undefined : offlineLiveHint,
      onClick: openRemoteControl,
    },
    ...(isHeadlessLinux
      ? []
      : [
          {
            key: 'chat',
            label: 'Abrir chat',
            icon: <Icon name="chat" className="h-4 w-4" />,
            // Conversa avulsa exige a máquina online no servidor. Usa o sinal
            // conservador: o status do banco pode ficar defasado da UI por ~3min.
            disabled: !canReachAgent,
            hint: canReachAgent ? undefined : offlineLiveHint,
            onClick: openSupportChat,
          },
        ]),
    {
      key: 'update',
      label: updatingAgentId === agent.id ? 'Disparando update...' : 'Atualizar agente',
      icon: <Icon name="refresh" className="h-4 w-4" />,
      // Comando persistido pelo dispatcher: funciona offline (entrega depois).
      disabled: updatingAgentId === agent.id,
      hint: canReachAgent ? undefined : offlineQueueHint,
      onClick: () => { void handleTriggerAgentUpdate(); },
    },
    ...(isHeadlessLinux
      ? []
      : [
          {
            key: 'notify',
            label: 'Enviar notificação',
            icon: <Icon name="notifications" className="h-4 w-4" />,
            // Comando persistido: só a permissão bloqueia; offline entra na fila.
            disabled: !canExecuteAgent,
            hint: !canExecuteAgent ? 'sem permissão' : canReachAgent ? undefined : offlineQueueHint,
            onClick: () => setNotificationAgent(agent),
          },
        ]),
  ];

  // Windows Update do agente, agrupado junto das demais ações de máquina.
  // Diferente de "Energia" (que só aparece online), este submenu é oferecido
  // SEMPRE em agentes Windows: as três primeiras ações viram comando persistido
  // e são entregues quando o agente reconectar.
  if (!isLinux) {
    items.push({
    key: 'patches',
    label: 'Patches',
    // "inventory_2" (pacotes): não existe glifo "system_update" no registro de
    // materialSymbols.ts — as três ações internas já têm ícones próprios.
    icon: <Icon name="inventory_2" className="h-4 w-4" />,
    children: [
      {
        key: 'patches-scan',
        label: scanningPatchesAgentId === agent.id ? 'Verificando...' : 'Verificar atualizações',
        icon: <Icon name="refresh" className="h-4 w-4" />,
        disabled: !canExecutePatches || scanningPatchesAgentId === agent.id,
        hint: !canExecutePatches ? 'sem permissão' : canReachAgent ? undefined : offlineQueueHint,
        onClick: () => { void handleScanWindowsUpdates(); },
      },
      {
        key: 'patches-approve',
        label: approvingPatchesAgentId === agent.id ? 'Aprovando...' : 'Aprovar pendentes',
        icon: <Icon name="check_circle" className="h-4 w-4" />,
        disabled: !canApprovePatches || approvingPatchesAgentId === agent.id,
        hint: !canApprovePatches ? 'sem permissão' : canReachAgent ? undefined : offlineQueueHint,
        onClick: () => { void handleApprovePendingWindowsUpdates(); },
      },
      {
        key: 'patches-install',
        label: installingPatchesAgentId === agent.id ? 'Instalando...' : 'Instalar aprovadas',
        icon: <Icon name="download" className="h-4 w-4" />,
        disabled: !canExecutePatches || installingPatchesAgentId === agent.id,
        hint: !canExecutePatches ? 'sem permissão' : canReachAgent ? undefined : offlineQueueHint,
        onClick: () => { void handleInstallApprovedWindowsUpdates(); },
      },
      {
        key: 'patches-open-tab',
        label: 'Abrir aba de atualizações',
        icon: <Icon name="open_in_new" className="h-4 w-4" />,
        // Só navegação local: sem permissão de patch e sem o agente online? O
        // item continua útil (o agente está na lista de qualquer forma).
        separatorBefore: true,
        // Slug da aba mapeado em agentDetailUtils (windowsUpdates:
        // 'atualizacoes') e já usado por PatchesInventory/PatchesPending.
        onClick: () => navigate(`/agents/${agent.id}?tab=atualizacoes`),
      },
    ],
  });
  }

  if (online) {
    items.push({
      key: 'power',
      label: 'Energia',
      icon: <Icon name="bolt" className="h-4 w-4" />,
      children: [
        {
          key: 'restart',
          label: 'Reiniciar',
          icon: <Icon name="restart_alt" className="h-4 w-4" />,
          onClick: () => setPowerActionAgent({ agent, action: 'restart' }),
        },
        {
          key: 'shutdown',
          label: 'Desligar',
          icon: <Icon name="power_settings_new" className="h-4 w-4" />,
          danger: true,
          onClick: () => setPowerActionAgent({ agent, action: 'shutdown' }),
        },
        // Os reinícios em BIOS/UEFI e nas Opções Avançadas saíram daqui: agora
        // vivem no submenu "Avançado" (advancedActions.tsx). "Bloquear sessão",
        // que era um verbo do mesmo comando genérico, continua no submenu de
        // energia por ser uma operação de energia/ sessão.
        ...(isHeadlessLinux
          ? []
          : POWER_ACTION_VERBS.map((verb) => ({
              key: verb.kind,
              label: verb.label,
              icon: powerVerbIcon(verb),
              danger: verb.danger,
              separatorBefore: verb.separatorBefore,
              hint: verb.hint,
              onClick: () => setPowerVerbAgent({ agent, verb }),
            }))),
        ...(hasPendingWindowsUpdatePowerOption(agent)
          ? [
              {
                key: 'update-restart',
                label: 'Atualizar e reiniciar',
                icon: <Icon name="refresh" className="h-4 w-4" />,
                separatorBefore: true,
                onClick: () => setUpdatePowerAction({ agent, action: 'restart' }),
              },
              {
                key: 'update-shutdown',
                label: 'Atualizar e desligar',
                icon: <Icon name="refresh" className="h-4 w-4" />,
                danger: true,
                onClick: () => setUpdatePowerAction({ agent, action: 'shutdown' }),
              },
            ]
          : []),
        // "Ligar" não aparece com o agente online: o despertar só faz sentido
        // com a máquina desligada, onde o item "Wake-on-LAN" é oferecido abaixo.
      ],
    });
  } else {
    items.push({
      key: 'wol',
      label: wakeOnLan.isPending ? 'Enviando...' : 'Wake-on-LAN',
      icon: <Icon name="bolt" className="h-4 w-4" />,
      disabled: wakeOnLan.isPending,
      onClick: () => setWolAgent(agent),
    });
  }

  if (canManageAgent && agent.zeroTouchPending) {
    items.push({
      key: 'approve',
      label: approvingAgentId === agent.id ? 'Aprovando...' : 'Aprovar Zero-Touch',
      icon: <Icon name="verified_user" className="h-4 w-4" />,
      disabled: approvingAgentId === agent.id,
      onClick: () => { void handleApproveZeroTouch(); },
    });
  }

  // Submenu "Avançado": operações de diagnóstico e reparo que antes ficavam no
  // nível de topo (Ver debug, Recovery) ou dentro de "Energia" (os dois
  // reinícios especiais). Agrupá-las encurta o menu principal sem tirar nenhuma
  // capacidade. A ordem/catálogo vêm de advancedActions.tsx (fonte única dos
  // três menus); aqui só se resolve o handler de cada kind.
  //
  // Disponibilidade por item (mesma semântica de antes):
  //  - inventário e recovery: comando persistido pelo dispatcher — offline NÃO
  //    bloqueia, só entra na fila;
  //  - debug: sessão ao vivo NATS — exige o agente alcançável;
  //  - reinícios BIOS/UEFI e Opções Avançadas: comando direto — exigem online.
  items.push({
    key: 'advanced',
    label: 'Avançado',
    icon: <Icon name={ADVANCED_MENU_ICON} className="h-4 w-4" />,
    separatorBefore: true,
    children: ADVANCED_ACTIONS.filter((action) => !(isLinux && action.kind === 'restart-advanced')).map((action) => {
      if (action.kind === 'inventory') {
        return {
          key: action.kind,
          label: refreshingInventoryAgentId === agent.id ? 'Solicitando...' : action.label,
          icon: advancedActionIcon(action),
          hint: !canExecuteAgent ? 'sem permissão' : canReachAgent ? undefined : offlineQueueHint,
          disabled: !canExecuteAgent || refreshingInventoryAgentId === agent.id,
          onClick: () => { void handleRefreshInventory(); },
        };
      }
      if (action.kind === 'debug') {
        return {
          key: action.kind,
          label: remoteDebugAgentId === agent.id ? 'Abrindo debug...' : action.label,
          icon: advancedActionIcon(action),
          hint: canReachAgent ? action.hint : offlineLiveHint,
          disabled: remoteDebugAgentId === agent.id || !canReachAgent,
          onClick: () => { void openRemoteDebug(); },
        };
      }
      if (action.kind === 'recovery') {
        return {
          key: action.kind,
          label: recoverAgent.isPending ? 'Recuperando...' : action.label,
          icon: advancedActionIcon(action),
          danger: true,
          separatorBefore: action.separatorBefore,
          hint: !canExecuteAgent ? 'sem permissão' : canReachAgent ? undefined : offlineQueueHint,
          disabled: !canExecuteAgent || recoverAgent.isPending,
          onClick: () => setRecoveryConfirmOpen(true),
        };
      }
      // Reinícios especiais: verbos do comando genérico "poweraction".
      const verb = getPowerActionVerb(action.kind as PowerActionKind);
      return {
        key: action.kind,
        label: verb.label,
        icon: powerVerbIcon(verb),
        danger: verb.danger,
        separatorBefore: action.separatorBefore,
        hint: canReachAgent ? verb.hint : offlineLiveHint,
        disabled: !online,
        onClick: () => setPowerVerbAgent({ agent, verb }),
      };
    }),
  });

  if (canManageAgent) {
    const inMaintenance = agent.maintenanceEnabled === true;
    const currentOverride = agent.machineTypeOverride?.trim().toLowerCase() || null;
    const handleSetMachineType = (nextType: string | null, label: string) => {
      setMachineType.mutate(
        { id: agent.id, machineType: nextType },
        {
          onSuccess: () => toast.success(`Tipo de máquina definido para "${label}".`),
          onError: (err) => toast.error(err instanceof Error ? err.message : 'Erro ao atualizar tipo de máquina.'),
        },
      );
    };
    const machineTypeOptions: Array<{ value: string | null; label: string; icon: 'settings' | 'dns' | 'desktop_windows' | 'laptop_mac' | 'devices' }> = [
      { value: null, label: 'Automático', icon: 'settings' },
      { value: 'server', label: 'Servidor', icon: 'dns' },
      { value: 'desktop', label: 'Desktop / Workstation', icon: 'desktop_windows' },
      { value: 'notebook', label: 'Notebook', icon: 'laptop_mac' },
      { value: 'tablet', label: 'Tablet', icon: 'devices' },
    ];
    items.push({
      key: 'machine-type',
      label: 'Tipo de máquina',
      icon: <Icon name="devices" className="h-4 w-4" />,
      separatorBefore: true,
      children: machineTypeOptions.map((opt) => {
        const isCurrent = currentOverride === opt.value;
        return {
          key: `machine-type-${opt.value ?? 'auto'}`,
          label: opt.label,
          icon: <Icon name={isCurrent ? 'check' : opt.icon} className="h-4 w-4" />,
          disabled: setMachineType.isPending || isCurrent,
          onClick: () => handleSetMachineType(opt.value, opt.label),
        };
      }),
    });
    items.push({
      key: 'maintenance',
      label: inMaintenance ? 'Desativar modo de manutenção' : 'Ativar modo de manutenção',
      icon: <Icon name="build" className="h-4 w-4" />,
      separatorBefore: false,
      onClick: () => setMaintenanceModalMode(inMaintenance ? 'disable' : 'enable'),
    });
    items.push({
      key: 'transfer',
      label: 'Transferir agente',
      icon: <Icon name="open_with" className="h-4 w-4" />,
      onClick: () => setTransferAgent(agent),
    });
    items.push({
      key: 'delete',
      label: 'Mover para a lixeira',
      icon: <Icon name="delete" className="h-4 w-4" />,
      danger: true,
      separatorBefore: true,
      disabled: deleteAgent.isPending,
      onClick: () => setDeleteConfirmOpen(true),
    });
  }

  return (
    <>
      <ContextMenu position={position} items={items} onClose={onClose} />

      <ConfirmDialog
        open={deleteConfirmOpen}
        title={deleteConfirmOnline ? 'Mover para a lixeira e desinstalar do PC' : 'Mover agente para a lixeira'}
        message={
          deleteConfirmOnline ? (
            <>
              O agente <span className="font-semibold">{agent.displayName ?? agent.hostname}</span> será movido para a lixeira e, como está <span className="font-semibold">online</span>, receberá um comando para se <span className="font-semibold">desinstalar deste computador</span> (serviço, binários e dados locais). Essa desinstalação é <span className="font-semibold">irreversível</span>: restaurar o agente da lixeira não o reinstala na máquina.
            </>
          ) : (
            <>
              O agente <span className="font-semibold">{agent.displayName ?? agent.hostname}</span> será movido para a lixeira e poderá ser restaurado depois. Os dados (hardware, software, comandos, tokens) são mantidos. Ele está <span className="font-semibold">offline</span>: o comando de desinstalação será <span className="font-semibold">agendado</span> e executado quando o agente voltar a se comunicar com o servidor.
            </>
          )
        }
        confirmLabel={deleteConfirmOnline ? 'Mover e desinstalar' : 'Mover para a lixeira'}
        requireText={deleteConfirmOnline ? (agent.displayName ?? agent.hostname) : undefined}
        isLoading={deleteAgent.isPending}
        onClose={() => { if (!deleteAgent.isPending) setDeleteConfirmOpen(false); }}
        onConfirm={() => { void handleDeleteAgent(); }}
      />

      <ConfirmDialog
        open={recoveryConfirmOpen}
        title="Recovery: limpar configuração local do agente"
        tone="danger"
        confirmLabel="Executar Recovery"
        requireText={canReachAgent ? (agent.displayName ?? agent.hostname) : undefined}
        isLoading={recoverAgent.isPending}
        onClose={() => { if (!recoverAgent.isPending) setRecoveryConfirmOpen(false); }}
        onConfirm={() => { void handleRecoverAgent(); }}
        message={
          isLinux ? (
            <>
              O agente <span className="font-semibold">{agent.displayName ?? agent.hostname}</span> vai <span className="font-semibold">APAGAR a configuração local</span> em <span className="font-semibold">/etc/discovery-rmm</span> e <span className="font-semibold">/var/lib/discovery-rmm</span> — config, banco, logs, caches e a identidade mTLS/P2P — e em seguida <span className="font-semibold">reiniciar o serviço</span>. São preservados apenas o <span className="font-semibold">token de comunicação com a API</span> e o <span className="font-semibold">endereço do servidor</span>. Os <span className="font-semibold">logs e o histórico local serão perdidos</span>.
            </>
          ) : (
            <>
              O agente <span className="font-semibold">{agent.displayName ?? agent.hostname}</span> vai <span className="font-semibold">APAGAR a configuração local</span> em <span className="font-semibold">C:\ProgramData\Discovery</span> — config, banco, logs, caches e a identidade mTLS/P2P — além de limpar o cache de artefatos P2P em <span className="font-semibold">%WINDIR%\Temp\Discovery</span>, e em seguida <span className="font-semibold">reiniciar o serviço</span>. São preservados apenas o <span className="font-semibold">token de comunicação com a API</span> e o <span className="font-semibold">endereço do servidor</span>. Os <span className="font-semibold">logs e o histórico local serão perdidos</span>.
            </>
          )
        }
      />

      <TransferAgentModal
        open={!!transferAgent}
        onClose={() => setTransferAgent(null)}
        agent={transferAgent ? { id: transferAgent.id, siteId: transferAgent.siteId, hostname: transferAgent.hostname, displayName: transferAgent.displayName } as AgentCardAgent : null}
      />

      <MaintenanceModeModal
        open={maintenanceModalMode !== null}
        mode={maintenanceModalMode ?? 'enable'}
        target={{ scope: 'agent', id: agent.id, name: agent.displayName ?? agent.hostname }}
        onClose={() => setMaintenanceModalMode(null)}
      />

      {powerActionAgent && (
        <PowerActionModal
          agent={powerActionAgent.agent}
          action={powerActionAgent.action}
          onClose={() => setPowerActionAgent(null)}
          onConfirm={handlePowerActionConfirm}
          isLoading={restartAgent.isPending || shutdownAgent.isPending}
        />
      )}

      {updatePowerAction && (
        <UpdatePowerActionModal
          open
          agentId={updatePowerAction.agent.id}
          agentName={updatePowerAction.agent.displayName ?? updatePowerAction.agent.hostname}
          action={updatePowerAction.action}
          hasPendingWindowsUpdate={hasPendingWindowsUpdatePowerOption(updatePowerAction.agent)}
          onClose={() => setUpdatePowerAction(null)}
        />
      )}

      <PowerActionVerbDialog
        verb={powerVerbAgent?.verb ?? null}
        agentName={powerVerbAgent?.agent.displayName ?? powerVerbAgent?.agent.hostname ?? ''}
        isLoading={powerAction.isPending}
        onClose={() => { if (!powerAction.isPending) setPowerVerbAgent(null); }}
        onConfirm={() => { void handlePowerVerbConfirm(); }}
      />

      {wolAgent && (
        <WakeOnLanModal
          agent={wolAgent}
          onClose={() => setWolAgent(null)}
          onConfirm={handleWakeOnLanConfirm}
          isLoading={wakeOnLan.isPending}
        />
      )}

      {notificationAgent && (
        <AgentNotificationModal
          agent={notificationAgent}
          onClose={() => setNotificationAgent(null)}
          onConfirm={handleNotificationConfirm}
          isLoading={sendAgentNotification.isPending}
        />
      )}
    </>
  );
}
