import { Fragment, useState, useMemo, useEffect, useLayoutEffect, useRef, useDeferredValue, type KeyboardEvent as ReactKeyboardEvent } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';

import { useQueries } from '@tanstack/react-query';
import { useAgentLabelUsage, useAgentIdsByLabel, useAgentLabelsByAgentIds } from '@/hooks/useAgentLabels';
import { useAgentCustomFieldMap } from '@/hooks/useCustomFields';
import {
  agentCustomFieldOptions,
  agentMatchesCustomFieldValue,
  buildAgentCustomFieldIndex,
  getAgentCustomFieldValue,
} from '@/utils/agentCustomFieldMap';
import toast from 'react-hot-toast';
import { useClients } from '@/hooks/useClients';
import { useAllSites } from '@/hooks/useSites';
import { getDeleteAgentErrorMessage, getPurgeAgentErrorMessage, useApproveZeroTouch, useDeleteAgent, useDeletedAgents, usePowerAction, usePurgeAgent, useRecoverAgent, useRequestDecommission, useRestartAgent, useRestoreAgent, useShutdownAgent, useWakeOnLan } from '@/hooks/useAgents';
import { ApiError, agentUpdatesApi, agentsApi } from '@/api';
import { Icon, Badge, ErrorDisplay, Input, Select, StatCard, Modal, MobileFilterDrawer, PageHeader, SkeletonCard, EmptyState, Button, ConfirmDialog, Pagination } from '@/components/ui';
import { useIsBelowSm } from '@/hooks/useMediaQuery';
import { TransferAgentModal } from '@/components/agents/TransferAgentModal';
import { MaintenanceModeModal } from '@/components/agents/MaintenanceModeModal';
import { MachineTypeModal } from '@/components/agents/MachineTypeModal';
import { REMOTE_ACCESS_MENU_ICON, getRemoteAccessModes, remoteAccessModeIcon } from '@/components/agents/remoteAccessActions';
import { AgentCard, formatDateBrazil, resolveEffectiveMachineType } from '@/components/agents/AgentCard';
import { AgentListView } from '@/components/agents/AgentListView';
import PowerActionModal from '@/components/agents/PowerActionModal';
import UpdatePowerActionModal from '@/components/agents/UpdatePowerActionModal';
import AgentNotificationModal, { type AgentNotificationPayload } from '@/components/agents/AgentNotificationModal';
import WakeOnLanModal from '@/components/agents/WakeOnLanModal';
import { PowerActionVerbDialog } from '@/components/agents/PowerActionVerbDialog';
import { POWER_ACTION_VERBS, getPowerActionVerb, powerVerbIcon, type PowerActionVerb } from '@/components/agents/powerActionVerbs';
import { ADVANCED_ACTIONS, ADVANCED_MENU_ICON } from '@/components/agents/advancedActions';
import type { Agent, PowerActionKind } from '@/api';
import { getAgentLastSeen, isAgentOnlineNow, isAgentPossiblyOnline, isAgentStaleNow } from '@/utils/agentStatus';
import { agentSupportsRemoteScreen, getAgentPlatform, isLinuxAgent } from '@/utils/agentPlatform';
import { hasPendingWindowsUpdatePowerOption } from '@/utils/agentReboot';
import { requestFullInventory } from '@/utils/agentInventoryRefresh';
import InventoryRefreshModal from '@/components/agents/InventoryRefreshModal';
import { useNowTick } from '@/hooks/useNowTick';
import { useRealtimeStatus } from '@/hooks/useRealtimeStatus';
import { isHeartbeatTimestampFresh, useAllAgentHeartbeats } from '@/stores/heartbeatStore';
import { useAuthorization } from '@/auth/authorization';
import {
  useApproveAgentPendingWindowsUpdates,
  useInstallApprovedWindowsUpdates,
  useScanAgentWindowsUpdates,
} from '@/hooks/useAgentWindowsUpdates';
import { useSendAgentNotification } from '@/hooks/useAgentAlerts';
import { openRemoteDebugPopup } from './remoteDebugLauncher';
import { awaitAgentCommandById, notifyAgentCommandOutcome } from './agentDetailUtils';
import { openRemoteSessionPopup } from './remoteSessionLauncher';
import { openAgentSupportChatWindow } from './agentSupportChatLauncher';

type AgentWithClient = Agent & { clientName: string; clientId: string; siteName?: string };
type ContextMenuState = { x: number; y: number; agent: AgentWithClient } | null;
type ProvisioningFilter = 'all' | 'pendingApproval' | 'approved' | 'deleted';
type PlatformFilter = 'all' | 'windows' | 'linux';
type MachineTypeFilter = 'all' | 'server' | 'desktop' | 'notebook' | 'tablet';
type AgentSortField = 'name' | 'site' | 'client' | 'lastSeen' | 'status';
type SortDirection = 'asc' | 'desc';
const DELETED_PAGE_SIZE = 200;
const VIEW_MODE_STORAGE_KEY = 'rmm:agents:viewMode';

function readStoredViewMode(): 'card' | 'list' {
  try {
    if (typeof window !== 'undefined' && window.localStorage.getItem(VIEW_MODE_STORAGE_KEY) === 'list') {
      return 'list';
    }
  } catch {
    // ignore storage errors
  }
  return 'card';
}

function normalizeIp(value: string | null | undefined): string | null {
  if (typeof value !== 'string') return null;
  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : null;
}

function compareText(a: string, b: string): number {
  return a.localeCompare(b, 'pt-BR', { sensitivity: 'base' });
}

/** Selo de estado dos itens do menu de contexto ("offline" nos itens que
 *  exigem sessão ao vivo; "na fila" nos comandos que serão reentregues).
 *  aria-hidden para não poluir o nome acessível do botão — o motivo completo
 *  aparece no atributo title e no cabeçalho do menu. */
function MenuTag({ label }: { label: string }) {
  return (
    <span
      aria-hidden="true"
      className="ml-auto rounded bg-surface-hover px-1.5 py-0.5 text-[10px] text-muted-foreground"
    >
      {label}
    </span>
  );
}

function getAgentDisplayName(agent: AgentWithClient): string {
  return (agent.displayName ?? agent.hostname).trim();
}

function getAgentLastSeenMs(agent: AgentWithClient): number | null {
  const value = getAgentLastSeen(agent);
  if (!value) return null;
  const ms = new Date(value).getTime();
  return Number.isFinite(ms) ? ms : null;
}

function compareAgentsTieBreaker(a: AgentWithClient, b: AgentWithClient): number {
  const byClient = a.clientName.localeCompare(b.clientName, 'pt-BR', { sensitivity: 'base' });
  if (byClient !== 0) return byClient;

  const byName = compareText(getAgentDisplayName(a), getAgentDisplayName(b));
  if (byName !== 0) return byName;

  const byHostname = compareText(a.hostname, b.hostname);
  if (byHostname !== 0) return byHostname;

  return a.id.localeCompare(b.id);
}

function compareAgentsBySort(
  a: AgentWithClient,
  b: AgentWithClient,
  sortBy: AgentSortField,
  sortDirection: SortDirection,
  now: number,
): number {
  const directionMultiplier = sortDirection === 'asc' ? 1 : -1;
  let baseComparison = 0;

  if (sortBy === 'name') {
    baseComparison = compareText(getAgentDisplayName(a), getAgentDisplayName(b));
  } else if (sortBy === 'site') {
    baseComparison = compareText(a.siteName ?? a.siteId, b.siteName ?? b.siteId);
  } else if (sortBy === 'client') {
    baseComparison = compareText(a.clientName, b.clientName);
  } else if (sortBy === 'status') {
    const aRank = isAgentOnlineNow(a, now) ? 0 : isAgentStaleNow(a, now) ? 1 : 2;
    const bRank = isAgentOnlineNow(b, now) ? 0 : isAgentStaleNow(b, now) ? 1 : 2;
    baseComparison = aRank - bRank;
  } else if (sortBy === 'lastSeen') {
    const aSeen = getAgentLastSeenMs(a);
    const bSeen = getAgentLastSeenMs(b);

    if (aSeen === null && bSeen === null) {
      baseComparison = 0;
    } else if (aSeen === null) {
      baseComparison = 1;
    } else if (bSeen === null) {
      baseComparison = -1;
    } else {
      baseComparison = aSeen - bSeen;
    }
  }

  if (baseComparison !== 0) {
    return baseComparison * directionMultiplier;
  }

  return compareAgentsTieBreaker(a, b);
}



export default function AgentList() {
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  const now = useNowTick(5_000);
  const { natsConnected } = useRealtimeStatus();
  const clients = useClients();
  const deleteAgent = useDeleteAgent();
  const restoreAgent = useRestoreAgent();
  const purgeAgent = usePurgeAgent();
  const requestDecommission = useRequestDecommission();
  const approveZeroTouch = useApproveZeroTouch();
  const restartAgent = useRestartAgent();
  const shutdownAgent = useShutdownAgent();
  const powerAction = usePowerAction();
  // Recuperação de fábrica: apaga a configuração local do agente (preservando
  // token e endereço do servidor), limpa o cache P2P e reinicia o serviço.
  const recoverAgent = useRecoverAgent();
  const wakeOnLan = useWakeOnLan();
  const sendAgentNotification = useSendAgentNotification();
  const { hasAnyPermission } = useAuthorization();
  const canManageAgent = hasAnyPermission(['Agents.Edit', 'agents.*', 'admin.*']);
  // Enviar notificação é uma ação de execução no endpoint (Agents.Execute).
  const canExecuteAgent = hasAnyPermission(['Agents.Execute', 'Agents.Edit', 'agents.*', 'admin.*']);
  // Windows Update é um domínio de permissão PRÓPRIO (Patches.*), separado de
  // Agents.*: quem só cuida de patch não deve ganhar/perder acesso por causa
  // deste menu. Mesma convenção do AgentContextMenu e das telas de /patches.
  const scanWindowsUpdates = useScanAgentWindowsUpdates();
  const approvePendingWindowsUpdates = useApproveAgentPendingWindowsUpdates();
  const installApprovedWindowsUpdates = useInstallApprovedWindowsUpdates();
  const canApprovePatches = hasAnyPermission(['Patches.Edit', 'patches.*', 'admin.*']);
  const canExecutePatches = hasAnyPermission(['Patches.Execute', 'patches.*', 'admin.*']);

  const [search, setSearch] = useState(() => searchParams.get('q') ?? '');
  const deferredSearch = useDeferredValue(search);
  const [filterClient, setFilterClient] = useState(() => searchParams.get('client') ?? '');
  const [filterSite, setFilterSite] = useState(() => searchParams.get('site') ?? '');
  const [filterStatus, setFilterStatus] = useState<'all' | 'online' | 'offline' | 'stale' | 'maintenance'>(() => {
    const raw = searchParams.get('status');
    return raw === 'online' || raw === 'offline' || raw === 'stale' || raw === 'maintenance' ? raw : 'all';
  });
  const [filterProvisioning, setFilterProvisioning] = useState<ProvisioningFilter>(() => {
    const raw = searchParams.get('prov');
    return raw === 'pendingApproval' || raw === 'approved' || raw === 'deleted' ? raw : 'all';
  });
  const [filterPlatform, setFilterPlatform] = useState<PlatformFilter>(() => {
    const raw = searchParams.get('platform');
    return raw === 'windows' || raw === 'linux' ? raw : 'all';
  });
  const [filterMachineType, setFilterMachineType] = useState<MachineTypeFilter>(() => {
    const raw = searchParams.get('type');
    return raw === 'server' || raw === 'desktop' || raw === 'notebook' || raw === 'tablet' ? raw : 'all';
  });
  const [filterLabel, setFilterLabel] = useState(() => searchParams.get('label') ?? '');
  // Filtro/coluna por campo customizado do agente (campos visíveis no portal).
  const [filterCustomField, setFilterCustomField] = useState(() => searchParams.get('cf') ?? '');
  const [filterCustomFieldValue, setFilterCustomFieldValue] = useState(() => searchParams.get('cfv') ?? '');
  const [sortBy, setSortBy] = useState<AgentSortField>(() => {
    const raw = searchParams.get('sort');
    return raw === 'name' || raw === 'site' || raw === 'client' || raw === 'lastSeen' || raw === 'status' ? raw : 'client';
  });
  const [sortDirection, setSortDirection] = useState<SortDirection>(() =>
    searchParams.get('dir') === 'desc' ? 'desc' : 'asc',
  );
  // Filtros avançados (campo customizado + ordenação) ficam recolhidos por
  // padrão: a barra principal mostra só busca e filtros de uso frequente.
  const isBelowSm = useIsBelowSm();
  const [mobileFiltersOpen, setMobileFiltersOpen] = useState(false);
  const [showAdvancedFilters, setShowAdvancedFilters] = useState(false);
  const [viewMode, setViewMode] = useState<'card' | 'list'>(readStoredViewMode);
  const viewTabRefs = useRef<{ active: HTMLButtonElement | null; deleted: HTMLButtonElement | null }>({
    active: null,
    deleted: null,
  });
  const [contextMenu, setContextMenu] = useState<ContextMenuState>(null);
  // Recoleta completa de inventário em andamento (um agente por vez): trava o
  // item do menu enquanto o POST está em voo e permite o rótulo "Solicitando...".
  const [refreshingInventoryAgentId, setRefreshingInventoryAgentId] = useState<string | null>(null);
  // Agente cujo diálogo de recoleta de inventário está aberto.
  const [inventoryRefreshAgent, setInventoryRefreshAgent] = useState<AgentWithClient | null>(null);
  const [remoteDebugAgentId, setRemoteDebugAgentId] = useState<string | null>(null);
  const [approvingAgentId, setApprovingAgentId] = useState<string | null>(null);
  const [zeroTouchConfirmAgent, setZeroTouchConfirmAgent] = useState<AgentWithClient | null>(null);
  const [deletingAgentId, setDeletingAgentId] = useState<string | null>(null);
  // "Excluídos" agora é uma opção do próprio filtro de autorização.
  const showDeleted = filterProvisioning === 'deleted';
  const [deletedPage, setDeletedPage] = useState(1);
  // Soft delete (mover para a lixeira) — confirmação simples. Quando o agente
  // está online o backend também manda ele se desinstalar do PC: a confirmação
  // fica destrutiva e exige digitar o nome.
  const [deleteConfirmAgent, setDeleteConfirmAgent] = useState<AgentWithClient | null>(null);
  // isAgentPossiblyOnline (e não isAgentOnlineNow): o servidor decide o
  // descomissionamento pelo status Online dele, que pode ficar obsoleto por até
  // ~3min. Nessa janela a confirmação destrutiva não pode ser pulada.
  const deleteConfirmOnline = deleteConfirmAgent !== null && isAgentPossiblyOnline(deleteConfirmAgent, now);
  const deleteConfirmName = deleteConfirmAgent?.displayName ?? deleteConfirmAgent?.hostname ?? '';
  // Recovery: limpeza irreversível da configuração local do agente. Exige
  // confirmação forte (digitar o nome), como o delete destrutivo — o sinal
  // conservador de online evita pular a confirmação numa janela de status
  // defasado do servidor.
  const [recoveryConfirmAgent, setRecoveryConfirmAgent] = useState<AgentWithClient | null>(null);
  const [recoveringAgentId, setRecoveringAgentId] = useState<string | null>(null);
  const recoveryConfirmOnline = recoveryConfirmAgent !== null && isAgentPossiblyOnline(recoveryConfirmAgent, now);
  const recoveryConfirmName = recoveryConfirmAgent?.displayName ?? recoveryConfirmAgent?.hostname ?? '';
  // Menu de contexto de um agente. Só as AÇÕES DE SESSÃO AO VIVO (acesso
  // remoto, chat, debug) exigem a máquina acessível: elas falham na hora se o
  // agent estiver offline. Já update/notificação passam pelo dispatcher e são
  // persistidos/reentregues quando o agent reconectar — ficam habilitados com
  // um aviso. Usa o sinal conservador (UI + status do servidor) para o gate.
  const contextAgentOnline = contextMenu
    ? isAgentPossiblyOnline(contextMenu.agent, now)
    : false;
  const contextAgentOffline = contextMenu !== null && !contextAgentOnline;
  // Sinal ESTRITO (frescor/servidor), separado de `contextAgentOnline`: os
  // reinícios em BIOS/UEFI e nas Opções Avançadas são comandos DIRETOS e sempre
  // usaram `isAgentOnlineNow`. Trocar pelo sinal conservador (mais permissivo)
  // habilitaria o reinício numa janela de ~90s a 3min em que a UI já considera a
  // máquina offline — exatamente o caso em que o comando falha no dispatch.
  const contextAgentOnlineNow = contextMenu
    ? isAgentOnlineNow(contextMenu.agent, now)
    : false;
  const contextAgentIsLinux = contextMenu
    ? isLinuxAgent(contextMenu.agent)
    : false;
  const contextAgentSupportsScreen = contextMenu
    ? agentSupportsRemoteScreen(contextMenu.agent)
    : true;
  const offlineHint = 'Máquina offline — sessão ao vivo indisponível';
  const offlineQueueHint = 'Máquina offline — o comando entra na fila e é entregue quando o agente reconectar';
  // Hard delete (exclusão definitiva) — exige digitar o nome do agente.
  const [purgeTarget, setPurgeTarget] = useState<AgentWithClient | null>(null);
  const [purgeConfirmName, setPurgeConfirmName] = useState('');
  // Segundo passo quando o backend responde 409 (agente com chamados vinculados).
  const [purgeForceTarget, setPurgeForceTarget] = useState<AgentWithClient | null>(null);
  const [restoringAgentId, setRestoringAgentId] = useState<string | null>(null);
  const [decommissioningAgentId, setDecommissioningAgentId] = useState<string | null>(null);
  const [updatingAgentId, setUpdatingAgentId] = useState<string | null>(null);
  const [transferAgent, setTransferAgent] = useState<AgentWithClient | null>(null);
  const [maintenanceModal, setMaintenanceModal] = useState<{ agent: AgentWithClient; mode: 'enable' | 'disable' } | null>(null);
  const [machineTypeModalAgent, setMachineTypeModalAgent] = useState<AgentWithClient | null>(null);
  const [powerActionAgent, setPowerActionAgent] = useState<{ agent: AgentWithClient; action: "restart" | "shutdown" } | null>(null);
  const [updatePowerAction, setUpdatePowerAction] = useState<{ agent: AgentWithClient; action: "restart" | "shutdown" } | null>(null);
  // Verbo de energia genérico pendente de confirmação (BIOS/UEFI, Opções
  // Avançadas, bloquear sessão).
  const [powerVerbAgent, setPowerVerbAgent] = useState<{ agent: AgentWithClient; verb: PowerActionVerb } | null>(null);
  const [wolAgent, setWolAgent] = useState<AgentWithClient | null>(null);
  const [notificationAgent, setNotificationAgent] = useState<AgentWithClient | null>(null);
  const contextMenuRef = useRef<HTMLDivElement | null>(null);
  const powerSubmenuRef = useRef<HTMLDivElement | null>(null);
  // Submenu de energia ("Reiniciar / Desligar") aberto ao lado via hover.
  const [powerSubmenuOpen, setPowerSubmenuOpen] = useState(false);
  // Retângulo do item "Energia" que ancora o submenu no viewport (position: fixed).
  const [powerSubmenuAnchor, setPowerSubmenuAnchor] = useState<{ top: number; left: number; right: number } | null>(null);
  // Submenu "Patches" (Windows Update): mesmo mecanismo do Energia, mas em par
  // próprio — os dois podem estar abertos em momentos diferentes e compartilhar
  // o estado faria um fechar o outro ao trocar o hover.
  const patchesSubmenuRef = useRef<HTMLDivElement | null>(null);
  const [patchesSubmenuOpen, setPatchesSubmenuOpen] = useState(false);
  const [patchesSubmenuAnchor, setPatchesSubmenuAnchor] = useState<{ top: number; left: number; right: number } | null>(null);
  // Submenu "Avançado" (inventário, debug, reinícios especiais, recovery):
  // terceiro par de estado âncora/aberto, pelo mesmo motivo do Patches — os
  // submenus são independentes e compartilhar estado faria um fechar o outro.
  const advancedSubmenuRef = useRef<HTMLDivElement | null>(null);
  const [advancedSubmenuOpen, setAdvancedSubmenuOpen] = useState(false);
  const [advancedSubmenuAnchor, setAdvancedSubmenuAnchor] = useState<{ top: number; left: number; right: number } | null>(null);
  const remoteSubmenuRef = useRef<HTMLDivElement | null>(null);
  const [remoteSubmenuOpen, setRemoteSubmenuOpen] = useState(false);
  const [remoteSubmenuAnchor, setRemoteSubmenuAnchor] = useState<{ top: number; left: number; right: number } | null>(null);
  const lastKnownIpByAgentRef = useRef<Map<string, string>>(new Map());

  // Lixeira: busca somente quando a visão de excluídos está aberta.
  const deletedAgents = useDeletedAgents(
    {
      clientId: filterClient || undefined,
      search: search.trim() || undefined,
      page: deletedPage,
      pageSize: DELETED_PAGE_SIZE,
    },
    { enabled: showDeleted },
  );

  useEffect(() => {
    if (!contextMenu) return;

    const closeMenu = (event: Event) => {
      // Não fecha se o clique for DENTRO do context menu
      if (contextMenuRef.current?.contains(event.target as Node)) return;
      setContextMenu(null);
    };
    // BUG-06: removido listener de 'contextmenu' que fechava o menu ao abrir outro.
    // Em vez disso, usamos stopPropagation no handler que abre o context menu
    // e mousedown com capture para detectar cliques fora do menu.
    window.addEventListener('mousedown', closeMenu, true);
    window.addEventListener('scroll', closeMenu, true);

    return () => {
      window.removeEventListener('mousedown', closeMenu, true);
      window.removeEventListener('scroll', closeMenu, true);
    };
  }, [contextMenu]);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return;
      setContextMenu(null);
    };

    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  // Ao trocar de agente (ou fechar o menu), o submenu de energia não pode permanecer aberto.
  useEffect(() => {
    setPowerSubmenuOpen(false);
    setPowerSubmenuAnchor(null);
    // Mesmo motivo para o submenu Patches: sem isto ele ficaria órfão aberto
    // apontando para a posição do agente anterior.
    setPatchesSubmenuOpen(false);
    setPatchesSubmenuAnchor(null);
    setAdvancedSubmenuOpen(false);
    setAdvancedSubmenuAnchor(null);
    setRemoteSubmenuOpen(false);
    setRemoteSubmenuAnchor(null);
  }, [contextMenu]);

  // Mantém o menu de contexto inteiro dentro da viewport (bordas direita/inferior).
  useLayoutEffect(() => {
    const el = contextMenuRef.current;
    if (!contextMenu || !el) return;

    const place = () => {
      const rect = el.getBoundingClientRect();
      const margin = 8;
      const left = Math.max(margin, Math.min(contextMenu.x, window.innerWidth - rect.width - margin));
      const top = Math.max(margin, Math.min(contextMenu.y, window.innerHeight - rect.height - margin));
      el.style.left = `${left}px`;
      el.style.top = `${top}px`;
    };

    place();
    window.addEventListener('resize', place);
    return () => window.removeEventListener('resize', place);
  }, [contextMenu]);

  // Mantém o submenu de energia dentro da viewport: vira para a esquerda
  // quando não há espaço à direita e sobe quando passaria da base da tela.
  useLayoutEffect(() => {
    const el = powerSubmenuRef.current;
    if (!powerSubmenuOpen || !powerSubmenuAnchor || !el) return;

    const margin = 8;
    const rect = el.getBoundingClientRect();
    let left = powerSubmenuAnchor.right;
    if (left + rect.width > window.innerWidth - margin) {
      left = powerSubmenuAnchor.left - rect.width;
    }
    left = Math.max(margin, Math.min(left, window.innerWidth - rect.width - margin));
    const top = Math.max(margin, Math.min(powerSubmenuAnchor.top, window.innerHeight - rect.height - margin));
    el.style.left = `${left}px`;
    el.style.top = `${top}px`;
  }, [powerSubmenuOpen, powerSubmenuAnchor]);

  const openPowerSubmenu = (anchor: HTMLElement) => {
    const rect = anchor.getBoundingClientRect();
    setPowerSubmenuAnchor({ top: rect.top, left: rect.left, right: rect.right });
    setPowerSubmenuOpen(true);
  };

  // Mesma regra de posicionamento dos demais submenus: vira para a esquerda
  // quando não há espaço à direita e sobe quando passaria da base da tela.
  useLayoutEffect(() => {
    const el = advancedSubmenuRef.current;
    if (!advancedSubmenuOpen || !advancedSubmenuAnchor || !el) return;

    const margin = 8;
    const rect = el.getBoundingClientRect();
    let left = advancedSubmenuAnchor.right;
    if (left + rect.width > window.innerWidth - margin) {
      left = advancedSubmenuAnchor.left - rect.width;
    }
    left = Math.max(margin, Math.min(left, window.innerWidth - rect.width - margin));
    const top = Math.max(margin, Math.min(advancedSubmenuAnchor.top, window.innerHeight - rect.height - margin));
    el.style.left = `${left}px`;
    el.style.top = `${top}px`;
  }, [advancedSubmenuOpen, advancedSubmenuAnchor]);

  const openAdvancedSubmenu = (anchor: HTMLElement) => {
    const rect = anchor.getBoundingClientRect();
    setAdvancedSubmenuAnchor({ top: rect.top, left: rect.left, right: rect.right });
    setAdvancedSubmenuOpen(true);
  };

  useLayoutEffect(() => {
    const el = remoteSubmenuRef.current;
    if (!remoteSubmenuOpen || !remoteSubmenuAnchor || !el) return;

    const margin = 8;
    const rect = el.getBoundingClientRect();
    let left = remoteSubmenuAnchor.right;
    if (left + rect.width > window.innerWidth - margin) {
      left = remoteSubmenuAnchor.left - rect.width;
    }
    left = Math.max(margin, Math.min(left, window.innerWidth - rect.width - margin));
    const top = Math.max(margin, Math.min(remoteSubmenuAnchor.top, window.innerHeight - rect.height - margin));
    el.style.left = `${left}px`;
    el.style.top = `${top}px`;
  }, [remoteSubmenuOpen, remoteSubmenuAnchor]);

  const openRemoteSubmenu = (anchor: HTMLElement) => {
    const rect = anchor.getBoundingClientRect();
    setRemoteSubmenuAnchor({ top: rect.top, left: rect.left, right: rect.right });
    setRemoteSubmenuOpen(true);
  };

  const openRemoteTab = (agent: AgentWithClient, tab: string) => {
    setContextMenu(null);
    void openRemoteSessionPopup({ agentId: agent.id, tab }).catch((error) => {
      toast.error(error instanceof Error ? error.message : 'Falha ao abrir o acesso remoto.');
    });
  };

  // Despacha o item do submenu "Avançado" pelo `kind` do catálogo
  // (advancedActions.tsx). Os reinícios especiais reutilizam o fluxo dos verbos
  // de energia (`handlePowerVerb`), que é quem abre o diálogo de confirmação.
  const handleAdvancedAction = (agent: AgentWithClient, kind: string) => {
    setContextMenu(null);
    if (kind === 'inventory') return handleRefreshInventory(agent);
    if (kind === 'debug') return void openRemoteDebug(agent);
    // Recovery confirma por diálogo próprio (requireText quando online).
    if (kind === 'recovery') return setRecoveryConfirmAgent(agent);
    return handlePowerVerb(agent, getPowerActionVerb(kind as PowerActionKind));
  };

  // Mesma regra de posicionamento do submenu de energia: vira para a esquerda
  // quando não há espaço à direita e sobe quando passaria da base da tela.
  useLayoutEffect(() => {
    const el = patchesSubmenuRef.current;
    if (!patchesSubmenuOpen || !patchesSubmenuAnchor || !el) return;

    const margin = 8;
    const rect = el.getBoundingClientRect();
    let left = patchesSubmenuAnchor.right;
    if (left + rect.width > window.innerWidth - margin) {
      left = patchesSubmenuAnchor.left - rect.width;
    }
    left = Math.max(margin, Math.min(left, window.innerWidth - rect.width - margin));
    const top = Math.max(margin, Math.min(patchesSubmenuAnchor.top, window.innerHeight - rect.height - margin));
    el.style.left = `${left}px`;
    el.style.top = `${top}px`;
  }, [patchesSubmenuOpen, patchesSubmenuAnchor]);

  const openPatchesSubmenu = (anchor: HTMLElement) => {
    const rect = anchor.getBoundingClientRect();
    setPatchesSubmenuAnchor({ top: rect.top, left: rect.left, right: rect.right });
    setPatchesSubmenuOpen(true);
  };

  // Chat de suporte com a MÁQUINA (conversa avulsa, sem chamado) numa janela
  // dedicada. window.open é síncrono: bloqueadores de popup barram a abertura
  // depois de um await.
  const openSupportChat = (agent: AgentWithClient) => {
    setContextMenu(null);
    try {
      openAgentSupportChatWindow(agent.id, true);
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'Falha ao abrir o chat de suporte.');
    }
  };

  const openRemoteDebug = async (agent: AgentWithClient) => {
    setContextMenu(null);
    if (remoteDebugAgentId) return;

    setRemoteDebugAgentId(agent.id);
    try {
      await openRemoteDebugPopup({
        agentId: agent.id,
        payload: {
          logLevel: 'debug',
          preferredTransport: 'nats',
          ttlMinutes: 20,
        },
      });
      toast.success(`Debug remoto aberto para ${agent.displayName ?? agent.hostname}.`);
    } catch (error) {
      const message = error instanceof Error
        ? error.message
        : 'Falha ao abrir o console de remote debug.';
      toast.error(message);
    } finally {
      setRemoteDebugAgentId(null);
    }
  };

  // ── Soft delete: mover para a lixeira ────────────────────────────────────
  const openDeleteAgentModal = (agent: AgentWithClient) => {
    setContextMenu(null);
    setDeleteConfirmAgent(agent);
  };

  const closeDeleteAgentModal = () => {
    if (deleteAgent.isPending) return;
    setDeleteConfirmAgent(null);
  };

  const handleDeleteAgent = async () => {
    if (!deleteConfirmAgent) return;
    const agent = deleteConfirmAgent;
    setDeletingAgentId(agent.id);
    try {
      const wasOnline = isAgentPossiblyOnline(agent, now);
      await deleteAgent.mutateAsync(agent.id);
      toast.success(
        wasOnline
          ? `Agente ${agent.displayName ?? agent.hostname} movido para a lixeira. Comando de desinstalação enviado.`
          : `Agente ${agent.displayName ?? agent.hostname} movido para a lixeira. Como está offline, o comando de desinstalação ficou agendado e será executado quando o agente voltar a se comunicar.`,
      );
      setDeleteConfirmAgent(null);
    } catch (error) {
      toast.error(getDeleteAgentErrorMessage(error));
    } finally {
      setDeletingAgentId(null);
    }
  };

  // ── Recovery: limpeza da configuração local + restart do serviço ─────────
  const handleRecoverAgent = async () => {
    if (!recoveryConfirmAgent) return;
    const agent = recoveryConfirmAgent;
    setRecoveringAgentId(agent.id);
    try {
      const response = await recoverAgent.mutateAsync(agent.id);
      // O desfecho real do dispatch: "queued" significa que o agente está sem
      // conexão e a recuperação só ocorrerá quando ele reconectar. Tratar os
      // dois casos como sucesso prometeria uma limpeza que não começou.
      toast.success(
        response.queued
          ? `Recuperação na fila para ${agent.displayName ?? agent.hostname}. O agente está sem conexão: a recuperação ocorrerá quando ele reconectar.`
          : `Recuperação enviada para ${agent.displayName ?? agent.hostname}. O agente vai limpar a configuração local e reiniciar o serviço.`,
      );
      setRecoveryConfirmAgent(null);
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Falha ao solicitar a recuperação do agente.");
    } finally {
      setRecoveringAgentId(null);
    }
  };

  const closeRecoveryModal = () => {
    if (recoveringAgentId) return;
    setRecoveryConfirmAgent(null);
  };

  // ── Hard delete: exclusão definitiva (com digitação do nome) ─────────────
  const runPurge = async (agent: AgentWithClient, force: boolean) => {
    try {
      await purgeAgent.mutateAsync({ id: agent.id, force });
      toast.success(`Agente ${agent.displayName ?? agent.hostname} excluído definitivamente.`);
      setPurgeTarget(null);
      setPurgeConfirmName('');
      setPurgeForceTarget(null);
    } catch (error) {
      if (!force && error instanceof ApiError && error.status === 409) {
        // Agente com chamados vinculados: exige a confirmação reforçada.
        setPurgeForceTarget(agent);
        setPurgeTarget(null);
        setPurgeConfirmName('');
        return;
      }
      toast.error(getPurgeAgentErrorMessage(error));
    }
  };

  const openPurgeAgentModal = (agent: AgentWithClient) => {
    setContextMenu(null);
    setPurgeTarget(agent);
    setPurgeConfirmName('');
  };

  const closePurgeAgentModal = () => {
    if (purgeAgent.isPending) return;
    setPurgeTarget(null);
    setPurgeConfirmName('');
  };

  const handlePurgeAgent = async () => {
    if (!purgeTarget) return;
    const agent = purgeTarget;
    const expectedName = (agent.displayName ?? agent.hostname).trim();
    if (purgeConfirmName.trim() !== expectedName) {
      toast.error('O nome digitado não confere. Verifique e tente novamente.');
      return;
    }
    await runPurge(agent, false);
  };

  const handleForcePurge = async () => {
    if (!purgeForceTarget) return;
    await runPurge(purgeForceTarget, true);
  };

  // ── Reenviar desinstalação remota (decommission) na lixeira ──────────────
  //
  // O backend informa o DESFECHO. "Queued" significa que o agente não está
  // conectado: o comando ficou na fila e SÓ será executado quando ele
  // reconectar. Anunciar isso como sucesso (como antes) fazia o operador
  // acreditar numa desinstalação que não ia acontecer.
  const handleRequestDecommission = async (agent: AgentWithClient) => {
    if (decommissioningAgentId) return;
    setDecommissioningAgentId(agent.id);
    const nome = agent.displayName ?? agent.hostname;
    try {
      const result = await requestDecommission.mutateAsync(agent.id);
      if (result?.sent) {
        toast.success(`Comando de desinstalação enviado para ${nome}.`);
      } else {
        toast(
          `Comando de desinstalação na fila para ${nome}. ` +
          'O agente está sem conexão: a desinstalação só ocorrerá quando ele reconectar.',
          { icon: '⏳' },
        );
      }
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'Falha ao reenviar o comando de desinstalação.');
    } finally {
      setDecommissioningAgentId(null);
    }
  };

  const handleRestoreAgent = async (agent: AgentWithClient) => {
    if (restoringAgentId) return;
    setRestoringAgentId(agent.id);
    try {
      await restoreAgent.mutateAsync(agent.id);
      toast.success(`Agente ${agent.displayName ?? agent.hostname} restaurado.`);
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'Falha ao restaurar o agente.');
    } finally {
      setRestoringAgentId(null);
    }
  };

  const openTransferAgentModal = (agent: AgentWithClient) => {
    setContextMenu(null);
    setTransferAgent(agent);
  };

  const closeTransferAgentModal = () => {
    setTransferAgent(null);
  };

  const handleTriggerAgentUpdate = async (agent: AgentWithClient) => {
    setContextMenu(null);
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

  // Recoleta COMPLETA do inventário (hardware, software, impressoras, portas,
  // conexões, inicialização, tarefas agendadas e Windows Update). Passa pelo
  // dispatcher persistente: offline NÃO bloqueia, o comando entra na fila e é
  // entregue quando o agente reconectar — por isso só a PERMISSÃO desabilita.
  //
  // Abre o diálogo de confirmação (e não dispara direto) porque a varredura de
  // Windows Update é pesada e o operador precisa poder desmarcá-la.
  const handleRefreshInventory = (agent: AgentWithClient) => {
    setContextMenu(null);
    if (refreshingInventoryAgentId) return;

    setInventoryRefreshAgent(agent);
  };

  const handleConfirmRefreshInventory = async (
    options: { includeWindowsUpdates: boolean },
  ) => {
    const agent = inventoryRefreshAgent;
    if (!agent || refreshingInventoryAgentId) return;

    setRefreshingInventoryAgentId(agent.id);
    try {
      // O desfecho real vem do SERVIDOR (`queued`): o status do agente na UI pode
      // estar defasado, e o dispatcher sabe se o comando saiu ou só ficou na fila.
      const response = await requestFullInventory(agent.id, options);
      toast.success(
        response.queued
          ? `Agente ${agent.displayName ?? agent.hostname} offline — a recoleta entrou na fila e será executada quando ele reconectar.`
          : `Recoleta de inventário solicitada para ${agent.displayName ?? agent.hostname}.`,
      );
      setInventoryRefreshAgent(null);
    } catch (error) {
      const message = error instanceof ApiError
        ? error.message
        : error instanceof Error
          ? error.message
          : 'Falha ao solicitar a recoleta de inventário.';
      toast.error(message);
    } finally {
      setRefreshingInventoryAgentId(null);
    }
  };

  const handleApproveZeroTouch = (agent: AgentWithClient) => {
    setContextMenu(null);
    if (!agent.zeroTouchPending || !canManageAgent || approvingAgentId) return;
    setZeroTouchConfirmAgent(agent);
  };

  const handleConfirmApproveZeroTouch = async () => {
    const agent = zeroTouchConfirmAgent;
    if (!agent || approvingAgentId) return;

    setApprovingAgentId(agent.id);
    try {
      await approveZeroTouch.mutateAsync(agent.id);
      toast.success(`Agente ${agent.displayName ?? agent.hostname} aprovado para comunicação com a API.`);
      setZeroTouchConfirmAgent(null);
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

  // ── Windows Update pelo menu de contexto ───────────────────────────────
  // Diferente de "Atualizar agente" (auto-update do BINÁRIO), estas três ações
  // são Windows Update. O dispatcher persiste o comando: offline NÃO bloqueia,
  // só entra na fila e é entregue quando o agente reconectar. O menu fecha
  // antes do await (mesmo padrão dos itens vizinhos).
  const handleScanWindowsUpdates = async (agent: AgentWithClient) => {
    setContextMenu(null);
    if (!canExecutePatches) return;
    try {
      const result = await scanWindowsUpdates.mutateAsync({
        agentId: agent.id,
        reason: 'menu de contexto da listagem de agentes',
      });
      toast.success(result.message);
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'Falha ao solicitar varredura de atualizações.');
    }
  };

  const handleApprovePendingWindowsUpdates = async (agent: AgentWithClient) => {
    setContextMenu(null);
    if (!canApprovePatches) return;
    try {
      // Escopo "Agent": aprova só o que está pendente nesta máquina.
      const result = await approvePendingWindowsUpdates.mutateAsync({
        agentId: agent.id,
        action: 'Approve',
        scope: 'Agent',
        reason: 'aprovação em lote pelo menu de contexto da listagem',
      });
      toast.success(result.message);
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'Falha ao aprovar as atualizações pendentes.');
    }
  };

  const handleInstallApprovedWindowsUpdates = async (agent: AgentWithClient) => {
    setContextMenu(null);
    if (!canExecutePatches) return;
    try {
      // postAction 'none': instalar não reinicia nem desliga a máquina.
      const result = await installApprovedWindowsUpdates.mutateAsync({ agentId: agent.id, postAction: 'none' });
      toast.success(result.message);
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'Falha ao instalar as atualizações aprovadas.');
    }
  };

  const handleRestartAgent = (agent: AgentWithClient) => {
    setContextMenu(null);
    setPowerActionAgent({ agent, action: "restart" });
  };

  const handleShutdownAgent = (agent: AgentWithClient) => {
    setContextMenu(null);
    setPowerActionAgent({ agent, action: "shutdown" });
  };

  // Verbos do comando genérico "poweraction" (BIOS/UEFI, Opções Avançadas,
  // bloquear sessão). O agent valida a capacidade de cada verbo (ex.: /fw
  // exige UEFI) e devolve falha tipada no acompanhamento.
  const handlePowerVerb = (agent: AgentWithClient, verb: PowerActionVerb) => {
    setContextMenu(null);
    setPowerVerbAgent({ agent, verb });
  };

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

  const handleWakeOnLan = (agent: AgentWithClient) => {
    setContextMenu(null);
    setWolAgent(agent);
  };

  const openNotificationModal = (agent: AgentWithClient) => {
    setContextMenu(null);
    setNotificationAgent(agent);
  };

  const handleNotificationConfirm = async (data: AgentNotificationPayload) => {
    if (!notificationAgent) return;
    await sendAgentNotification.mutateAsync({ agentId: notificationAgent.id, ...data });
  };

  const handlePowerActionConfirm = async (data: { delaySeconds: number; force: boolean; message: string; notifyUser: boolean }) => {
    if (!powerActionAgent) return;
    const { agent, action } = powerActionAgent;
    // O POST devolve commandId: confirma só o despacho. O desfecho real vem do
    // histórico de comandos — polling único em background (helper compartilhado).
    const response = action === "restart"
      ? await restartAgent.mutateAsync({ id: agent.id, data })
      : await shutdownAgent.mutateAsync({ id: agent.id, data });
    void awaitAgentCommandById(agent.id, response.commandId).then(notifyAgentCommandOutcome);
  };

  const handleWakeOnLanConfirm = async (data: { broadcastAddress?: string }) => {
    if (!wolAgent) throw new Error("No agent selected");
    return await wakeOnLan.mutateAsync({ id: wolAgent.id, data });
  };

  // Carrega os agentes de TODOS os clientes (decisão de produto): a contagem
  // das labels mostrada na tela precisa bater com a lista exibida. Um cliente
  // selecionado no filtro continua reduzindo o escopo para 1 requisição.
  const queriedClients = useMemo(() => {
    const allClients = clients.data ?? [];
    if (filterClient) {
      return allClients.filter(c => c.id === filterClient);
    }
    return allClients;
  }, [clients.data, filterClient]);

  const agentQueries = useQueries({
    queries: queriedClients.map(c => ({
      queryKey: ['agents', 'byClient', c.id] as const,
      queryFn: ({ signal }: { signal: AbortSignal }) =>
        agentsApi.listByClient(c.id, { signal }),
      refetchInterval: natsConnected ? false : 60_000,
      refetchIntervalInBackground: false,
    })),
  });

  const agentQueriesRef = useRef(agentQueries);
  agentQueriesRef.current = agentQueries;
  const agentQueriesKey = agentQueries
    .map((q) => `${q.dataUpdatedAt}:${q.data?.length ?? -1}`)
    .join('|');

  // Uma única requisição global de sites (antes era 1 por cliente) para o
  // nome do site exibido em cada agente.
  const allSitesQuery = useAllSites(true);

  const clientNameMap = useMemo(() => {
    const map = new Map<string, string>();
    for (const c of clients.data ?? []) {
      map.set(c.id, c.name);
    }
    return map;
  }, [clients.data]);

  const siteNameMap = useMemo(() => {
    const map = new Map<string, string>();
    for (const s of allSitesQuery.data ?? []) {
      map.set(s.id, s.name);
    }
    return map;
  }, [allSitesQuery.data]);

  const allAgents = useMemo<AgentWithClient[]>(() => {
    if (!queriedClients.length || !agentQueriesKey) return [];
    return queriedClients.flatMap((c, i) => {
      const q = agentQueriesRef.current[i];
      if (!q?.data) return [];
      return q.data.map(a => ({
        ...a,
        clientName: c.name,
        clientId: c.id,
        siteName: siteNameMap.get(a.siteId),
      }));
    });
  }, [queriedClients, siteNameMap, agentQueriesKey]);

  // Merge live heartbeat metrics from the reactive store \u2014 survives REST polling overwrites
  const allHeartbeats = useAllAgentHeartbeats();

  const agentsWithHeartbeat = useMemo<AgentWithClient[]>(() => {
    return allAgents.map((agent) => {
      const live = allHeartbeats.get(agent.id);
      const hasFreshLiveHeartbeat =
        live &&
        isHeartbeatTimestampFresh(
          live.timestampUtc,
          now,
          undefined,
          live.receivedAtUtc,
        );

      const freshFallbackMetrics =
        agent.heartbeatMetrics &&
        isHeartbeatTimestampFresh(
          agent.heartbeatMetrics.timestampUtc,
          now,
          undefined,
          agent.heartbeatMetrics.receivedAtUtc,
        )
          ? agent.heartbeatMetrics
          : undefined;

      if (!hasFreshLiveHeartbeat) {
        if (freshFallbackMetrics === agent.heartbeatMetrics) {
          return agent;
        }

        return {
          ...agent,
          heartbeatMetrics: freshFallbackMetrics,
        };
      }

      return {
        ...agent,
        // Usuário logado acompanha o heartbeat. "" = agent novo sem sessão
        // (mostra "—"); undefined = agent antigo (mantém o último conhecido).
        loggedUser: live.loggedUser !== undefined ? live.loggedUser : agent.loggedUser,
        loggedUserSince:
          live.loggedUserSince !== undefined ? live.loggedUserSince : agent.loggedUserSince,
        hasGraphicalSession:
          live.hasGraphicalSession !== undefined
            ? live.hasGraphicalSession
            : agent.hasGraphicalSession,
        displayServer:
          live.displayServer !== undefined ? live.displayServer : agent.displayServer,
        heartbeatMetrics: {
          cpuPercent: live.cpuPercent,
          memoryPercent: live.memoryPercent,
          diskPercent: live.diskPercent,
          memoryTotalGb: live.memoryTotalGb,
          memoryUsedGb: live.memoryUsedGb,
          diskTotalGb: live.diskTotalGb,
          diskUsedGb: live.diskUsedGb,
          diskReadPercent: live.diskReadPercent,
          diskWritePercent: live.diskWritePercent,
          diskResponseMs: live.diskResponseMs,
          p2pPeers: live.p2pPeers,
          uptimeSeconds: live.uptimeSeconds,
          processCount: live.processCount,
          cpuTemperatureCelsius: live.cpuTemperatureCelsius,
          // Energia (bateria × tomada) acompanha o heartbeat ao vivo: é o
          // único jeito de a listagem mostrar "na tomada" sem esperar o
          // inventário de 24 h.
          hasBattery: live.hasBattery,
          batteryPercent: live.batteryPercent,
          batteryOnAc: live.batteryOnAc,
          batteryCharging: live.batteryCharging,
          hasGraphicalSession: live.hasGraphicalSession,
          displayServer: live.displayServer,
          ipAddress: live.ipAddress,
          hostname: live.hostname,
          agentVersion: live.agentVersion,
          commitHash: live.commitHash,
          timestampUtc: live.timestampUtc,
        },
      };
    });
  }, [allAgents, allHeartbeats, now]);

  useEffect(() => {
    for (const agent of agentsWithHeartbeat) {
      const ip = normalizeIp(agent.lastIpAddress);
      if (ip) {
        lastKnownIpByAgentRef.current.set(agent.id, ip);
      }
    }
  }, [agentsWithHeartbeat]);

  const agentsWithStableIp = useMemo<AgentWithClient[]>(() => {
    return agentsWithHeartbeat.map((agent) => {
      const currentIp = normalizeIp(agent.lastIpAddress);
      const stableIp = currentIp ?? lastKnownIpByAgentRef.current.get(agent.id) ?? null;

      if (stableIp === currentIp) {
        return agent;
      }

      return {
        ...agent,
        lastIpAddress: stableIp,
      };
    });
  }, [agentsWithHeartbeat]);

  // Labels de todos os agentes listados: 1 query em vez de N (evita N+1 na UI).
  const agentIds = useMemo(
    () => agentsWithStableIp.map((agent) => agent.id),
    [agentsWithStableIp],
  );
  const labelsByAgentId = useAgentLabelsByAgentIds(agentIds);

  // Filtro por label resolvido no SERVIDOR (paginado por cursor): antes a UI dependia
  // das labels já carregadas, o que quebrava em frotas maiores que o limite de 500.
  const labelUsage = useAgentLabelUsage();
  const agentsWithFilterLabel = useAgentIdsByLabel(filterLabel || null);
  // O mapa só é buscado quando há campo selecionado (filtro/coluna).
  const customFieldMap = useAgentCustomFieldMap(Boolean(filterCustomField));
  const customFieldIndex = useMemo(
    () => buildAgentCustomFieldIndex(customFieldMap.data),
    [customFieldMap.data],
  );
  const customFieldFilterOptions = useMemo(
    () => agentCustomFieldOptions(customFieldMap.data?.definitions, customFieldIndex),
    [customFieldMap.data, customFieldIndex],
  );
  const selectedCustomField = customFieldMap.data?.definitions.find(
    definition => definition.definitionId === filterCustomField,
  );
  const customFieldValuesByAgentId = useMemo(() => {
    if (!filterCustomField) return undefined;
    const values = new Map<string, string>();
    for (const agentId of customFieldIndex.keys()) {
      const value = getAgentCustomFieldValue(customFieldIndex, agentId, filterCustomField);
      if (value) values.set(agentId, value);
    }
    return values;
  }, [customFieldIndex, filterCustomField]);

  const distinctLabels = useMemo(() => {
    const set = new Set<string>();
    for (const usage of labelUsage.data ?? []) set.add(usage.label);
    // Inclui labels dos agentes já carregados que ainda não apareceram no ranking.
    for (const labels of labelsByAgentId.values()) {
      for (const label of labels) set.add(label);
    }
    return [...set].sort((a, b) => a.localeCompare(b, 'pt-BR'));
  }, [labelUsage.data, labelsByAgentId]);

  const labelFilterIds = useMemo(
    () => new Set(agentsWithFilterLabel.data?.ids ?? []),
    [agentsWithFilterLabel.data],
  );

  const { totalOnline, totalOffline, totalPendingApproval } = useMemo(() => {
    let online = 0;
    let offline = 0;
    let pendingApproval = 0;
    for (const agent of agentsWithStableIp) {
      const isOnline = isAgentOnlineNow(agent, now);
      if (isOnline) online += 1;
      else if (!isAgentStaleNow(agent, now)) offline += 1;
      if (agent.zeroTouchPending === true) pendingApproval += 1;
    }
    return {
      totalOnline: online,
      totalOffline: offline,
      totalPendingApproval: pendingApproval,
    };
  }, [agentsWithStableIp, now]);

  const baseFiltered = useMemo(() => agentsWithStableIp.filter(a => {
    const online = isAgentOnlineNow(a, now);
    const stale = isAgentStaleNow(a, now);
    if (filterStatus === 'online' && !online) return false;
    if (filterStatus === 'stale' && !stale) return false;
    if (filterStatus === 'offline' && (online || stale)) return false;
    if (filterStatus === 'maintenance' && !a.maintenanceEnabled) return false;
    if (filterClient && a.clientId !== filterClient) return false;
    if (filterSite && a.siteId !== filterSite) return false;
    // "Todos" lista o catálogo ativo (nunca inclui excluídos, que têm visão própria).
    if (filterProvisioning === 'deleted') return false;
    if (filterProvisioning === 'pendingApproval' && !a.zeroTouchPending) return false;
    if (filterProvisioning === 'approved' && a.zeroTouchPending) return false;
    if (filterPlatform === 'linux' && !isLinuxAgent(a)) return false;
    if (filterPlatform === 'windows' && getAgentPlatform(a) !== 'windows') return false;
    if (filterMachineType !== 'all' && resolveEffectiveMachineType(a) !== filterMachineType) return false;
    if (filterLabel && !labelFilterIds.has(a.id)) return false;
    if (
      filterCustomField
      && filterCustomFieldValue.trim()
      && !agentMatchesCustomFieldValue(customFieldIndex, a.id, filterCustomField, filterCustomFieldValue)
    ) {
      return false;
    }
    if (deferredSearch) {
      const q = deferredSearch.toLowerCase();
      const agentLabels = (labelsByAgentId.get(a.id) ?? []).join(' ').toLowerCase();
      return (
        (a.displayName ?? a.hostname).toLowerCase().includes(q) ||
        a.hostname.toLowerCase().includes(q) ||
        (a.operatingSystem ?? '').toLowerCase().includes(q) ||
        (a.lastIpAddress ?? '').includes(q) ||
        // Busca pelo usuário logado reportado pelo agent (DOMINIO\usuario).
        (a.loggedUser ?? '').toLowerCase().includes(q) ||
        a.clientName.toLowerCase().includes(q) ||
        agentLabels.includes(q) ||
        // Com um campo selecionado, a busca também considera o valor dele.
        (filterCustomField
          ? getAgentCustomFieldValue(customFieldIndex, a.id, filterCustomField).toLowerCase().includes(q)
          : false)
      );
    }
    return true;
  }), [agentsWithStableIp, filterStatus, filterClient, filterSite, filterProvisioning, filterPlatform, filterMachineType, deferredSearch, filterLabel, labelFilterIds, labelsByAgentId, filterCustomField, filterCustomFieldValue, customFieldIndex, now]);

  const filtered = useMemo(
    () => [...baseFiltered].sort((a, b) => compareAgentsBySort(a, b, sortBy, sortDirection, now)),
    [baseFiltered, sortBy, sortDirection, now],
  );

  // A busca da lixeira é resolvida no servidor (GET /agents/deleted?search=).
  const deletedItems = deletedAgents.data?.items ?? [];

  const deletedTotal = deletedAgents.data?.total ?? 0;
  const deletedTotalPages = Math.max(1, Math.ceil(deletedTotal / DELETED_PAGE_SIZE));

  // Se a última página da lixeira ficar vazia (ex.: excluir o último item),
  // volta automaticamente para uma página válida.
  useEffect(() => {
    setDeletedPage(page => Math.min(page, deletedTotalPages));
  }, [deletedTotalPages]);

  // Trocar o cliente filtrado ou a busca reinicia a paginação da lixeira.
  useEffect(() => {
    setDeletedPage(1);
  }, [filterClient, search]);

  // Persiste modo de visualização (card/lista) no navegador.
  useEffect(() => {
    try {
      window.localStorage.setItem(VIEW_MODE_STORAGE_KEY, viewMode);
    } catch {
      // ignore storage errors
    }
  }, [viewMode]);

  // Sincroniza filtros ativos na URL para preservar recorte ao voltar de um agente.
  useEffect(() => {
    const next = new URLSearchParams();
    if (search) next.set('q', search);
    if (filterClient) next.set('client', filterClient);
    if (filterSite) next.set('site', filterSite);
    if (filterStatus !== 'all') next.set('status', filterStatus);
    if (filterProvisioning !== 'all') next.set('prov', filterProvisioning);
    if (filterPlatform !== 'all') next.set('platform', filterPlatform);
    if (filterMachineType !== 'all') next.set('type', filterMachineType);
    if (filterLabel) next.set('label', filterLabel);
    if (filterCustomField) next.set('cf', filterCustomField);
    if (filterCustomFieldValue) next.set('cfv', filterCustomFieldValue);
    if (sortBy !== 'client') next.set('sort', sortBy);
    if (sortDirection !== 'asc') next.set('dir', sortDirection);
    if (next.toString() !== searchParams.toString()) {
      setSearchParams(next, { replace: true });
    }
  }, [
    search,
    filterClient,
    filterSite,
    filterStatus,
    filterProvisioning,
    filterPlatform,
    filterMachineType,
    filterLabel,
    filterCustomField,
    filterCustomFieldValue,
    sortBy,
    sortDirection,
    searchParams,
    setSearchParams,
  ]);

  const siteOptions = useMemo(() => {
    const sitesForClient = filterClient
      ? (allSitesQuery.data ?? []).filter(s => s.clientId === filterClient)
      : [];
    return [
      { value: '', label: 'Todos os sites' },
      ...sitesForClient.map(s => ({ value: s.id, label: s.name })),
    ];
  }, [allSitesQuery.data, filterClient]);

  if (clients.isError) return <ErrorDisplay onRetry={() => clients.refetch()} />;

  const clientOptions = [
    { value: '', label: 'Todos os clientes' },
    ...(clients.data ?? []).map(c => ({ value: c.id, label: c.name })),
  ];

  const hasAnyActiveFilter = Boolean(
    search ||
    filterClient ||
    filterSite ||
    filterStatus !== 'all' ||
    filterProvisioning !== 'all' ||
    filterPlatform !== 'all' ||
    filterMachineType !== 'all' ||
    filterLabel ||
    filterCustomField,
  );

  const clearAllFilters = () => {
    setSearch('');
    setFilterClient('');
    setFilterSite('');
    setFilterStatus('all');
    setFilterProvisioning('all');
    setFilterPlatform('all');
    setFilterMachineType('all');
    setFilterLabel('');
    setFilterCustomField('');
    setFilterCustomFieldValue('');
  };

  const isRefreshing =
    clients.isFetching ||
    allSitesQuery.isFetching ||
    agentQueries.some(q => q.isFetching) ||
    (showDeleted && deletedAgents.isFetching);

  const handleRefreshAll = () => {
    void clients.refetch();
    void allSitesQuery.refetch();
    for (const q of agentQueries) {
      void q.refetch();
    }
    if (showDeleted) {
      void deletedAgents.refetch();
    }
  };

  const selectViewTab = (target: 'active' | 'deleted') => {
    if (target === 'deleted') {
      setFilterProvisioning('deleted');
      setDeletedPage(1);
    } else if (showDeleted) {
      setFilterProvisioning('all');
    }
    setContextMenu(null);
    viewTabRefs.current[target]?.scrollIntoView?.({
      behavior: 'smooth',
      block: 'nearest',
      inline: 'center',
    });
  };

  const handleViewTabKeyDown = (
    event: ReactKeyboardEvent<HTMLButtonElement>,
    current: 'active' | 'deleted',
  ) => {
    if (
      event.key !== 'ArrowRight' &&
      event.key !== 'ArrowLeft' &&
      event.key !== 'Home' &&
      event.key !== 'End'
    ) {
      return;
    }
    event.preventDefault();
    const next: 'active' | 'deleted' =
      event.key === 'Home'
        ? 'active'
        : event.key === 'End'
          ? 'deleted'
          : current === 'active'
            ? 'deleted'
            : 'active';
    selectViewTab(next);
    viewTabRefs.current[next]?.focus();
  };

  const statusOptions = [
    { value: 'all', label: 'Todos os status' },
    { value: 'online', label: 'Online' },
    { value: 'offline', label: 'Offline' },
    { value: 'stale', label: 'Indeterminado' },
    { value: 'maintenance', label: 'Em manutenção' },
  ];

  const provisioningOptions = [
    { value: 'all', label: 'Todos' },
    { value: 'approved', label: 'Autorizados' },
    { value: 'pendingApproval', label: 'Aguardando aprovação' },
    { value: 'deleted', label: 'Excluídos' },
  ];

  const platformOptions = [
    { value: 'all', label: 'Todas as plataformas' },
    { value: 'windows', label: 'Windows' },
    { value: 'linux', label: 'Linux' },
  ];

  const machineTypeFilterOptions = [
    { value: 'all', label: 'Todos os tipos' },
    { value: 'server', label: 'Servidores' },
    { value: 'desktop', label: 'Desktops / Workstations' },
    { value: 'notebook', label: 'Notebooks' },
    { value: 'tablet', label: 'Tablets' },
  ];

  const sortOptions: Array<{ value: AgentSortField; label: string }> = [
    { value: 'name', label: 'Nome' },
    { value: 'site', label: 'Site' },
    { value: 'client', label: 'Cliente' },
    { value: 'lastSeen', label: 'Último ping' },
    { value: 'status', label: 'Status' },
  ];

  const activeSortLabel = sortOptions.find((option) => option.value === sortBy)?.label ?? 'Cliente';
  // Badge do botão de filtros avançados: conta os filtros ativos do painel
  // (campo customizado + label).
  const advancedFilterCount = (filterCustomField ? 1 : 0) + (filterLabel ? 1 : 0);

  const isLoadingAgents = clients.isLoading || agentQueries.some(q => q.isLoading && !q.data);

  return (
    <div className="space-y-6">
      {/* Header */}
      <PageHeader title="Agentes" description="Gerenciamento de dispositivos monitorados">
        <Button
          variant="secondary"
          onClick={handleRefreshAll}
          disabled={isRefreshing}
        >
          <Icon name="refresh" className={`h-4 w-4 ${isRefreshing ? 'animate-spin' : ''}`} />
          Atualizar
        </Button>
        <Button
          variant="primary"
          onClick={() => {
            const params = new URLSearchParams();
            if (filterClient) params.set('client', filterClient);
            if (filterSite) params.set('site', filterSite);
            const query = params.toString();
            navigate(query ? `/deploy?${query}` : '/deploy');
          }}
        >
          <Icon name="add" className="h-4 w-4" />
          Instalar agente
        </Button>
      </PageHeader>

      {/* StatCards */}
      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <StatCard
          icon="desktop_windows"
          label="Total de Agentes"
          value={agentsWithStableIp.length}
          tone="primary"
          onClick={() => {
            setFilterStatus('all');
            setFilterProvisioning('all');
          }}
          active={filterStatus === 'all' && filterProvisioning === 'all'}
        />
        <StatCard
          icon="wifi"
          label="Online"
          value={totalOnline}
          tone="success"
          onClick={() => {
            setFilterStatus('online');
            // Sair da visão de excluídos: o status não se aplica à lixeira.
            setFilterProvisioning('all');
          }}
          active={filterStatus === 'online' && !showDeleted}
          trend={
            agentsWithStableIp.length > 0 ? (
              <span className="text-success text-sm font-medium">
                {Math.round((totalOnline / agentsWithStableIp.length) * 100)}%
              </span>
            ) : undefined
          }
        />
        <StatCard
          icon="wifi_off"
          label="Offline"
          value={totalOffline}
          tone="warning"
          onClick={() => {
            setFilterStatus('offline');
            // Sair da visão de excluídos: o status não se aplica à lixeira.
            setFilterProvisioning('all');
          }}
          active={filterStatus === 'offline' && !showDeleted}
          trend={
            agentsWithStableIp.length > 0 && totalOffline > 0 ? (
              <span className="text-warning text-sm font-medium">
                {Math.round((totalOffline / agentsWithStableIp.length) * 100)}%
              </span>
            ) : undefined
          }
        />
        <StatCard
          icon="verified_user"
          label="Aguardando autorização/aprovação"
          value={totalPendingApproval}
          tone="accent"
          onClick={() => setFilterProvisioning('pendingApproval')}
          active={filterProvisioning === 'pendingApproval'}
          trend={
            agentsWithStableIp.length > 0 && totalPendingApproval > 0 ? (
              <span className="text-accent text-sm font-medium">
                {Math.round((totalPendingApproval / agentsWithStableIp.length) * 100)}%
              </span>
            ) : undefined
          }
        />
      </div>

      {/* Abas Ativos / Lixeira */}
      <div
        role="tablist"
        aria-label="Visão de agentes"
        className="flex flex-nowrap overflow-x-auto border-b border-border gap-1"
      >
        {(
          [
            { id: 'active' as const, label: `Ativos (${agentsWithStableIp.length})`, icon: 'desktop_windows' as const },
            { id: 'deleted' as const, label: 'Lixeira', icon: 'delete' as const },
          ]
        ).map((tab) => {
          const isSelected = tab.id === 'deleted' ? showDeleted : !showDeleted;
          return (
            <button
              key={tab.id}
              ref={(el) => {
                viewTabRefs.current[tab.id] = el;
              }}
              type="button"
              role="tab"
              aria-selected={isSelected}
              tabIndex={isSelected ? 0 : -1}
              onClick={() => selectViewTab(tab.id)}
              onKeyDown={(e) => handleViewTabKeyDown(e, tab.id)}
              className={[
                'relative flex-none whitespace-nowrap inline-flex min-h-11 items-center gap-2 px-4 py-2.5 text-sm font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/50 sm:min-h-0',
                isSelected
                  ? 'text-primary after:absolute after:inset-x-0 after:bottom-0 after:border-b-2 after:border-primary'
                  : 'text-text-secondary hover:text-text-primary',
              ].join(' ')}
            >
              <Icon name={tab.icon} className="h-4 w-4" />
              {tab.label}
            </button>
          );
        })}
      </div>

      {/* Filtros + toggle de visualização */}
      <div className="flex flex-wrap items-start gap-3">
        <div className="flex min-w-0 flex-1 flex-wrap items-start gap-3">
          <div className="relative w-full min-w-0 sm:min-w-[240px] sm:flex-1">
            <Input
              placeholder="Buscar por nome, hostname, OS, IP, cliente ou usuário logado..."
              value={search}
              onChange={e => setSearch(e.target.value)}
            />
            {search && (
              <button
                type="button"
                onClick={() => setSearch('')}
                aria-label="Limpar busca"
                className="absolute right-2.5 top-1/2 -translate-y-1/2 rounded-full p-1 text-muted hover:bg-surface-hover hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/50"
              >
                <Icon name="close" className="h-3.5 w-3.5" />
              </button>
            )}
          </div>
          {isBelowSm ? (
            <MobileFilterDrawer
              open={mobileFiltersOpen}
              onOpen={() => setMobileFiltersOpen(true)}
              onClose={() => setMobileFiltersOpen(false)}
              activeCount={[
                filterClient,
                filterSite,
                filterStatus !== 'all' ? filterStatus : '',
                filterProvisioning !== 'all' ? filterProvisioning : '',
                filterPlatform !== 'all' ? filterPlatform : '',
                filterMachineType !== 'all' ? filterMachineType : '',
              ].filter(Boolean).length}
              onClear={clearAllFilters}
            >
              <Select
                label="Cliente"
                options={clientOptions}
                value={filterClient}
                onChange={e => {
                  setFilterClient(e.target.value);
                  setFilterSite('');
                }}
              />
              {!showDeleted && Boolean(filterClient) && (
                <Select
                  label="Site"
                  aria-label="Filtrar por site"
                  options={siteOptions}
                  value={filterSite}
                  onChange={e => setFilterSite(e.target.value)}
                />
              )}
              <Select
                label="Status"
                options={statusOptions}
                value={filterStatus}
                disabled={showDeleted}
                onChange={e => setFilterStatus(e.target.value as 'all' | 'online' | 'offline' | 'stale' | 'maintenance')}
              />
              <Select
                label="Provisionamento"
                options={provisioningOptions}
                value={filterProvisioning}
                onChange={e => {
                  const value = e.target.value as ProvisioningFilter;
                  setFilterProvisioning(value);
                  if (value === 'deleted') setDeletedPage(1);
                  setContextMenu(null);
                }}
              />
              <Select
                label="Plataforma"
                aria-label="Filtrar por plataforma"
                options={platformOptions}
                value={filterPlatform}
                disabled={showDeleted}
                onChange={e => setFilterPlatform(e.target.value as PlatformFilter)}
              />
              <Select
                label="Tipo de máquina"
                aria-label="Filtrar por tipo de máquina"
                options={machineTypeFilterOptions}
                value={filterMachineType}
                disabled={showDeleted}
                onChange={e => setFilterMachineType(e.target.value as MachineTypeFilter)}
              />
            </MobileFilterDrawer>
          ) : (
            <>
              <Select
                fullWidth={false}
                options={clientOptions}
                value={filterClient}
                onChange={e => {
                  setFilterClient(e.target.value);
                  setFilterSite('');
                }}
              />
              {!showDeleted && Boolean(filterClient) && (
                <Select
                  fullWidth={false}
                  aria-label="Filtrar por site"
                  options={siteOptions}
                  value={filterSite}
                  onChange={e => setFilterSite(e.target.value)}
                />
              )}
              <Select
                fullWidth={false}
                options={statusOptions}
                value={filterStatus}
                disabled={showDeleted}
                onChange={e => setFilterStatus(e.target.value as 'all' | 'online' | 'offline' | 'stale' | 'maintenance')}
              />
              <Select
                fullWidth={false}
                options={provisioningOptions}
                value={filterProvisioning}
                onChange={e => {
                  const value = e.target.value as ProvisioningFilter;
                  setFilterProvisioning(value);
                  if (value === 'deleted') setDeletedPage(1);
                  setContextMenu(null);
                }}
              />
              <Select
                fullWidth={false}
                aria-label="Filtrar por plataforma"
                options={platformOptions}
                value={filterPlatform}
                disabled={showDeleted}
                onChange={e => setFilterPlatform(e.target.value as PlatformFilter)}
              />
              <Select
                fullWidth={false}
                aria-label="Filtrar por tipo de máquina"
                options={machineTypeFilterOptions}
                value={filterMachineType}
                disabled={showDeleted}
                onChange={e => setFilterMachineType(e.target.value as MachineTypeFilter)}
              />
            </>
          )}
          {!showDeleted && (
            /* Botão só com ícone de funil: o título/aria-label carregam o
               significado e o badge indica quantos filtros avançados estão ativos. */
            <button
              type="button"
              onClick={() => setShowAdvancedFilters(current => !current)}
              aria-expanded={showAdvancedFilters}
              aria-controls="agent-advanced-filters"
              title="Mais filtros"
              aria-label={advancedFilterCount > 0
                ? `Mais filtros (${advancedFilterCount} ativo${advancedFilterCount > 1 ? 's' : ''})`
                : 'Mais filtros'}
              className={`relative flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border transition-colors ${
                showAdvancedFilters
                  ? 'border-primary/40 bg-primary/10 text-primary'
                  : 'border-border bg-surface-light text-foreground hover:bg-surface-hover'
              }`}
            >
              <Icon name="filter_alt" className="h-4 w-4" />
              {advancedFilterCount > 0 && (
                <span className="absolute -right-1 -top-1 flex h-4 min-w-4 items-center justify-center rounded-full bg-primary px-1 text-[10px] font-semibold leading-none text-white">
                  {advancedFilterCount}
                </span>
              )}
            </button>
          )}
        </div>
        {/* Lixeira + toggle card / lista */}
        <div className="flex shrink-0 items-center gap-2">
          {hasAnyActiveFilter && (
            <Button size="sm" variant="ghost" onClick={clearAllFilters}>
              <Icon name="close" className="h-3.5 w-3.5" />
              Limpar filtros
            </Button>
          )}
          {/* O toggle card/lista não se aplica à lixeira (sempre tabela). */}
          {!showDeleted && (
          <div className="flex overflow-hidden rounded-lg border border-border">
            <button
              type="button"
              aria-pressed={viewMode === 'card'}
              onClick={() => setViewMode('card')}
              className={`flex h-9 w-9 items-center justify-center transition-colors ${viewMode === 'card' ? 'bg-primary/20 text-primary' : 'bg-surface-light text-muted hover:text-foreground'}`}
              title="Visualização em cards"
            >
              <Icon name="grid_view" className="h-4 w-4" />
            </button>
            <button
              type="button"
              aria-pressed={viewMode === 'list'}
              onClick={() => setViewMode('list')}
              className={`flex h-9 w-9 items-center justify-center transition-colors ${viewMode === 'list' ? 'bg-primary/20 text-primary' : 'bg-surface-light text-muted hover:text-foreground'}`}
              title="Visualização em lista"
            >
              <Icon name="list" className="h-4 w-4" />
            </button>
          </div>
          )}
        </div>
      </div>

      {/* Filtros avançados (recolhidos por padrão): labels, campo customizado e
          ordenação só aparecem aqui, liberando espaço na barra principal. */}
      {!showDeleted && showAdvancedFilters && (
        <div
          id="agent-advanced-filters"
          className="flex flex-wrap items-start gap-3 rounded-xl border border-border bg-surface-light/60 p-3"
        >
          <Select
            fullWidth={false}
            options={[
              { value: '', label: 'Todas as labels' },
              ...distinctLabels.map(label => {
                const count = labelUsage.data?.find(usage => usage.label === label)?.agentCount;
                return { value: label, label: count ? `${label} (${count})` : label };
              }),
            ]}
            value={filterLabel}
            onChange={e => setFilterLabel(e.target.value)}
          />
          <Select
            fullWidth={false}
            options={[{ value: '', label: 'Todos os campos' }, ...customFieldFilterOptions]}
            value={filterCustomField}
            onChange={e => {
              setFilterCustomField(e.target.value);
              setFilterCustomFieldValue('');
            }}
          />
          <Input
            placeholder="Valor do campo..."
            value={filterCustomFieldValue}
            onChange={e => setFilterCustomFieldValue(e.target.value)}
            disabled={!filterCustomField}
          />
          <Select
            fullWidth={false}
            options={sortOptions}
            value={sortBy}
            onChange={e => setSortBy(e.target.value as AgentSortField)}
          />
          <button
            type="button"
            onClick={() => setSortDirection((current) => (current === 'asc' ? 'desc' : 'asc'))}
            className="flex h-10 w-12 shrink-0 items-center justify-center rounded-xl border border-border bg-surface-light text-foreground transition-colors hover:bg-surface-hover"
            title={sortDirection === 'asc' ? 'Ordenação crescente' : 'Ordenação decrescente'}
            aria-label={sortDirection === 'asc' ? 'Ordenação crescente' : 'Ordenação decrescente'}
          >
            {sortDirection === 'asc' ? <Icon name="arrow_upward" className="h-4 w-4" /> : <Icon name="arrow_downward" className="h-4 w-4" />}
          </button>
          <button
            type="button"
            onClick={() => {
              setFilterLabel('');
              setFilterCustomField('');
              setFilterCustomFieldValue('');
              setSortBy('client');
              setSortDirection('asc');
            }}
            className="flex h-10 shrink-0 items-center rounded-xl px-3 text-sm text-muted transition-colors hover:bg-surface-hover hover:text-foreground"
          >
            Limpar avançados
          </button>
        </div>
      )}

      {!showDeleted && filterCustomField ? (
        <p className="text-xs text-muted">
          Campo "{selectedCustomField?.label ?? filterCustomField}"
          {filterCustomFieldValue.trim() ? ` = "${filterCustomFieldValue.trim()}"` : ''}: {filtered.length} agente(s).
          {customFieldMap.isLoading ? ' Carregando valores...' : ''}
        </p>
      ) : null}

      {!showDeleted && filterLabel ? (
        <p className="text-xs text-muted">
          {agentsWithFilterLabel.isLoading
            ? `Filtrando por "${filterLabel}"...`
            : `Label "${filterLabel}": ${agentsWithFilterLabel.data?.total ?? 0} agente(s).`}
          {agentsWithFilterLabel.data?.truncated
            ? ' Exibindo os primeiros 20.000; refine com outra label.'
            : ''}
        </p>
      ) : null}


      {/* Conteúdo */}
      {showDeleted ? (
        deletedAgents.isLoading ? (
          <div className="grid gap-4 grid-cols-1 sm:grid-cols-2 xl:grid-cols-3 2xl:grid-cols-4 3xl:grid-cols-5">
            {Array.from({ length: 6 }).map((_, i) => <SkeletonCard key={i} />)}
          </div>
        ) : deletedAgents.isError ? (
          <ErrorDisplay onRetry={() => deletedAgents.refetch()} />
        ) : deletedItems.length === 0 ? (
          <EmptyState
            icon="delete"
            title="A lixeira está vazia"
            description="Agentes excluídos aparecem aqui e podem ser restaurados ou removidos definitivamente."
          />
        ) : (
          <>
            <div className="flex flex-wrap items-center justify-between gap-3">
              <p className="text-xs text-muted">
                {deletedTotal} agente{deletedTotal !== 1 ? 's' : ''} excluído{deletedTotal !== 1 ? 's' : ''}
                {deletedItems.length < deletedTotal ? ' (mostrando ' + deletedItems.length + ' nesta página)' : ''}
              </p>
              {deletedTotalPages > 1 && (
                <Pagination
                  page={deletedPage}
                  totalPages={deletedTotalPages}
                  onPageChange={setDeletedPage}
                  totalItems={deletedTotal}
                  pageSize={DELETED_PAGE_SIZE}
                />
              )}
            </div>
            <div tabIndex={0} role="region" aria-label="Agentes excluídos" className="overflow-x-auto rounded-xl border border-border bg-surface">
              <table className="w-full text-sm">
                <thead>
                  <tr className="border-b border-border text-left">
                    <th className="px-4 py-3 text-xs font-medium uppercase tracking-wide text-muted">Agente</th>
                    <th className="px-4 py-3 text-xs font-medium uppercase tracking-wide text-muted">Cliente / Site</th>
                    <th className="hidden px-4 py-3 text-xs font-medium uppercase tracking-wide text-muted md:table-cell">Sistema Operacional</th>
                    <th className="hidden px-4 py-3 text-xs font-medium uppercase tracking-wide text-muted lg:table-cell">IP</th>
                    <th className="px-4 py-3 text-xs font-medium uppercase tracking-wide text-muted">Excluído em</th>
                    <th className="px-4 py-3 text-xs font-medium uppercase tracking-wide text-muted">Ações</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-black/10 dark:divide-white/5">
                  {deletedItems.map(agent => {
                    const displayName = agent.displayName ?? agent.hostname;
                    const clientName = clientNameMap.get(agent.clientId ?? '') ?? '—';
                    const siteName = siteNameMap.get(agent.siteId);
                    const deletedLabel = agent.deletedAt ? formatDateBrazil(agent.deletedAt) : '—';
                    const trashAgent: AgentWithClient = {
                      ...agent,
                      clientName,
                      clientId: agent.clientId ?? '',
                      siteName,
                    };
                    return (
                      <tr key={agent.id} className="align-top">
                        <td className="px-4 py-3">
                          <div className="flex items-center gap-3">
                            <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-danger/10">
                              <Icon name="unarchive" className="h-4 w-4 text-danger" />
                            </div>
                            <div className="min-w-0">
                              <p className="truncate font-medium text-foreground">{displayName}</p>
                              {agent.displayName && agent.displayName !== agent.hostname && (
                                <p className="truncate font-mono text-xs text-muted">{agent.hostname}</p>
                              )}
                              <Badge color="danger">Excluído</Badge>
                            </div>
                          </div>
                        </td>
                        <td className="px-4 py-3 text-muted">
                          <span className="block">{clientName}</span>
                          {siteName && <span className="block text-xs text-muted/80">{siteName}</span>}
                        </td>
                        <td className="hidden px-4 py-3 text-muted md:table-cell">{agent.operatingSystem ?? '—'}{agent.osVersion ? ` · ${agent.osVersion}` : ''}</td>
                        <td className="hidden px-4 py-3 font-mono text-muted lg:table-cell">{agent.lastIpAddress ?? '—'}</td>
                        <td className="px-4 py-3 text-muted">{deletedLabel}</td>
                        <td className="px-4 py-3">
                          <div className="flex flex-wrap items-center gap-2">
                            <Button
                              size="sm"
                              variant="secondary"
                              onClick={() => { void handleRestoreAgent(trashAgent); }}
                              loading={restoringAgentId === agent.id}
                              disabled={restoreAgent.isPending || purgeAgent.isPending}
                            >
                              <Icon name="unarchive" className="h-4 w-4" /> Restaurar
                            </Button>
                            <Button
                              size="sm"
                              variant="secondary"
                              onClick={() => { void handleRequestDecommission(trashAgent); }}
                              loading={decommissioningAgentId === agent.id}
                              disabled={restoreAgent.isPending || purgeAgent.isPending}
                              title="Reenvia o comando de desinstalação remota (o agente se desinstala quando voltar a se comunicar com o servidor)"
                            >
                              <Icon name="refresh" className="h-4 w-4" /> Reenviar desinstalação
                            </Button>
                            <Button
                              size="sm"
                              variant="danger"
                              onClick={() => openPurgeAgentModal(trashAgent)}
                              disabled={restoreAgent.isPending || purgeAgent.isPending}
                            >
                              <Icon name="delete" className="h-4 w-4" /> Excluir definitivamente
                            </Button>
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </>
        )
      ) : isLoadingAgents ? (
        <div className="grid gap-4 grid-cols-1 sm:grid-cols-2 xl:grid-cols-3 2xl:grid-cols-4 3xl:grid-cols-5">
          {Array.from({ length: 10 }).map((_, i) => <SkeletonCard key={i} />)}
        </div>
      ) : filtered.length === 0 ? (
        <EmptyState
          icon="desktop_windows"
          title={agentsWithStableIp.length === 0 ? 'Nenhum agente encontrado' : 'Nenhum agente corresponde aos filtros'}
          description={agentsWithStableIp.length === 0 ? 'Nenhum dispositivo registrado no sistema.' : 'Tente ajustar os filtros de busca.'}
          action={hasAnyActiveFilter ? {
            label: 'Limpar filtros',
            onClick: clearAllFilters,
          } : undefined}
        />
      ) : (
        <>
          <p className="text-xs text-muted">
            {filtered.length} agente{filtered.length !== 1 ? 's' : ''} exibido{filtered.length !== 1 ? 's' : ''} · Ordenação: {activeSortLabel} ({sortDirection === 'asc' ? 'crescente' : 'decrescente'})
          </p>

          {/* -- CARD VIEW -- */}
          {viewMode === 'card' && (
            <div className="grid gap-4 grid-cols-1 sm:grid-cols-2 xl:grid-cols-3 2xl:grid-cols-4 3xl:grid-cols-5">
              {filtered.map(a => (
                <AgentCard
                  key={a.id}
                  agent={a}
                  now={now}
                  onOpen={(agent) => navigate(`/agents/${agent.id}`)}
                  onContextMenu={(event, agent) => {
                    event.preventDefault();
                    event.stopPropagation();
                    setContextMenu({ x: event.clientX, y: event.clientY, agent });
                  }}
                  canApprove={canManageAgent}
                  isApproving={approvingAgentId === a.id}
                  onApprove={handleApproveZeroTouch}
                />
              ))}
            </div>
          )}

          {/* -- LIST VIEW -- */}
          {viewMode === 'list' && (
            <AgentListView
              agents={filtered}
              now={now}
              onOpen={(agent) => navigate(`/agents/${agent.id}`)}
              onContextMenu={(event, agent) => {
                event.preventDefault();
                event.stopPropagation();
                setContextMenu({ x: event.clientX, y: event.clientY, agent });
              }}
              canApprove={canManageAgent}
              isApprovingId={approvingAgentId}
              onApprove={handleApproveZeroTouch}
              customField={
                filterCustomField && selectedCustomField
                  ? {
                      label: selectedCustomField.label,
                      valuesByAgentId: customFieldValuesByAgentId ?? new Map<string, string>(),
                    }
                  : undefined
              }
            />
          )}
        </>
      )}

      {contextMenu && (
        <>
          <div className="fixed inset-0 z-40" onClick={() => setContextMenu(null)} />
          <div
            ref={contextMenuRef}
            role="menu"
            aria-label={`Ações do agente ${contextMenu.agent.displayName ?? contextMenu.agent.hostname}`}
            className="fixed z-50 max-h-[calc(100dvh-1rem)] max-w-[calc(100vw-1rem)] min-w-[200px] overflow-y-auto rounded-lg border border-border bg-surface shadow-xl"
            style={{ left: contextMenu.x, top: contextMenu.y }}
          >
            {contextAgentOffline && (
              <div className="border-b border-border bg-surface-hover/60 px-3 py-1.5 text-[11px] leading-snug text-muted">
                <span className="flex items-center gap-2">
                  <Icon name="wifi_off" className="h-3.5 w-3.5 shrink-0" />
                  Agente offline
                </span>
                <span className="mt-0.5 block">Sessões ao vivo indisponíveis; comandos entram na fila.</span>
              </div>
            )}
            <div
              className="relative flex w-full"
              onMouseEnter={event => openRemoteSubmenu(event.currentTarget)}
              onMouseLeave={() => setRemoteSubmenuOpen(false)}
            >
              <button
                type="button"
                aria-haspopup="menu"
                aria-expanded={remoteSubmenuOpen}
                onClick={event => {
                  if (!contextAgentOnline) return;
                  openRemoteSubmenu(event.currentTarget);
                }}
                onFocus={event => {
                  if (!contextAgentOnline) return;
                  openRemoteSubmenu(event.currentTarget);
                }}
                disabled={!contextAgentOnline}
                title={contextAgentOnline ? undefined : offlineHint}
                className="flex w-full items-center gap-2 px-3 py-2 text-left text-sm text-foreground transition-colors hover:bg-surface-hover disabled:cursor-not-allowed disabled:opacity-60"
              >
                <Icon name={REMOTE_ACCESS_MENU_ICON} className="h-4 w-4" />
                Acesso remoto
                {!contextAgentOnline && <MenuTag label="offline" />}
                <Icon name="chevron_right" className="ml-auto h-4 w-4" />
              </button>
              {remoteSubmenuOpen && remoteSubmenuAnchor && (
                <div
                  ref={remoteSubmenuRef}
                  role="menu"
                  aria-label="Opções de acesso remoto"
                  className="fixed z-[60] max-h-[calc(100dvh-1rem)] max-w-[calc(100vw-1rem)] min-w-[190px] overflow-y-auto rounded-lg border border-border bg-surface shadow-xl"
                  style={{ left: remoteSubmenuAnchor.right, top: remoteSubmenuAnchor.top }}
                >
                  {getRemoteAccessModes({
                    isLinux: contextAgentIsLinux,
                    supportsScreen: contextAgentSupportsScreen,
                  }).map(mode => (
                    <Fragment key={mode.tab}>
                      {mode.separatorBefore && <div className="my-1 border-t border-border" />}
                      <button
                        type="button"
                        className="flex w-full items-center gap-2 px-3 py-2 text-left text-sm text-foreground transition-colors hover:bg-surface-hover disabled:cursor-not-allowed disabled:opacity-60"
                        disabled={!contextAgentOnline}
                        title={contextAgentOnline ? undefined : offlineHint}
                        onClick={() => openRemoteTab(contextMenu.agent, mode.tab)}
                      >
                        {remoteAccessModeIcon(mode)}
                        {mode.label}
                      </button>
                    </Fragment>
                  ))}
                </div>
              )}
            </div>
            {!contextAgentIsLinux && (
              <button
                className="flex w-full items-center gap-2 px-3 py-2 text-left text-sm text-foreground transition-colors hover:bg-surface-hover disabled:cursor-not-allowed disabled:opacity-60"
                onClick={() => openSupportChat(contextMenu.agent)}
                disabled={!contextAgentOnline}
                title={contextAgentOnline ? undefined : offlineHint}
              >
                <Icon name="chat" className="h-4 w-4" />
                Abrir chat
                {!contextAgentOnline && <MenuTag label="offline" />}
              </button>
            )}
            {!contextAgentIsLinux && (
              <button
                className="flex w-full items-center gap-2 px-3 py-2 text-left text-sm text-foreground transition-colors hover:bg-surface-hover disabled:cursor-not-allowed disabled:opacity-60"
                onClick={() => openNotificationModal(contextMenu.agent)}
                disabled={!canExecuteAgent}
                title={!canExecuteAgent
                  ? 'Sem permissão para executar ações no agente'
                  : contextAgentOnline ? undefined : offlineQueueHint}
              >
                <Icon name="notifications" className="h-4 w-4" />
                Enviar notificação
                {!canExecuteAgent && <Badge>sem permissão</Badge>}
                {canExecuteAgent && !contextAgentOnline && <MenuTag label="na fila" />}
              </button>
            )}
            <button
              className="flex w-full items-center gap-2 border-t border-border px-3 py-2 text-left text-sm text-foreground transition-colors hover:bg-surface-hover disabled:cursor-not-allowed disabled:opacity-60"
              onClick={() => {
                void handleTriggerAgentUpdate(contextMenu.agent);
              }}
              disabled={updatingAgentId === contextMenu.agent.id || !canExecuteAgent}
              title={!canExecuteAgent
                ? 'Sem permissão para executar ações no agente'
                : contextAgentOnline ? undefined : offlineQueueHint}
            >
              <Icon name="refresh" className="h-4 w-4" />
              {updatingAgentId === contextMenu.agent.id ? 'Atualizando...' : 'Atualizar agente'}
              {!canExecuteAgent && <Badge>sem permissão</Badge>}
              {canExecuteAgent && !contextAgentOnline && <MenuTag label="na fila" />}
            </button>
            <button
              className="flex w-full items-center gap-2 px-3 py-2 text-left text-sm text-foreground transition-colors hover:bg-surface-hover"
              onClick={() => {
                const targetId = contextMenu.agent.id;
                setContextMenu(null);
                navigate(`/automation/operations?agentId=${targetId}`);
              }}
            >
              <Icon name="web_asset" className="h-4 w-4" />
              Automação
            </button>
            {/* Windows Update do agente. Diferente de "Atualizar agente" (auto-update
                do BINÁRIO), aqui é Windows Update. Aparece SEMPRE em agentes Windows — online e
                offline: as três primeiras ações viram comando persistido e são
                entregues quando o agente reconectar, então o sinal de online não
                é bloqueio (só a permissão é). Mesmo comportamento do submenu
                Patches do menu de contexto compartilhado (AgentContextMenu). */}
            {!contextAgentIsLinux && (
              <div
                className="relative flex w-full"
                onMouseEnter={event => openPatchesSubmenu(event.currentTarget)}
                onMouseLeave={() => setPatchesSubmenuOpen(false)}
              >
              <button
                type="button"
                aria-haspopup="menu"
                aria-expanded={patchesSubmenuOpen}
                onClick={event => openPatchesSubmenu(event.currentTarget)}
                onFocus={event => openPatchesSubmenu(event.currentTarget)}
                className="flex w-full items-center gap-2 px-3 py-2 text-left text-sm text-foreground transition-colors hover:bg-surface-hover"
              >
                <Icon name="inventory_2" className="h-4 w-4" />
                Patches
                <Icon name="chevron_right" className="ml-auto h-4 w-4" />
              </button>
              {patchesSubmenuOpen && patchesSubmenuAnchor && (
                <div
                  ref={patchesSubmenuRef}
                  role="menu"
                  aria-label="Opções de patches"
                  className="fixed z-[60] max-h-[calc(100dvh-1rem)] max-w-[calc(100vw-1rem)] min-w-[200px] overflow-y-auto rounded-lg border border-border bg-surface shadow-xl"
                  style={{ left: patchesSubmenuAnchor.right, top: patchesSubmenuAnchor.top }}
                >
                  <button
                    className="flex w-full items-center gap-2 px-3 py-2 text-left text-sm text-foreground transition-colors hover:bg-surface-hover disabled:cursor-not-allowed disabled:opacity-60"
                    onClick={() => {
                      void handleScanWindowsUpdates(contextMenu.agent);
                    }}
                    disabled={!canExecutePatches}
                    title={!canExecutePatches
                      ? 'Sem permissão para executar ações de patch'
                      : contextAgentOnline ? undefined : offlineQueueHint}
                  >
                    <Icon name="refresh" className="h-4 w-4" />
                    Verificar atualizações
                    {!canExecutePatches && <Badge>sem permissão</Badge>}
                    {canExecutePatches && !contextAgentOnline && <MenuTag label="na fila" />}
                  </button>
                  <button
                    className="flex w-full items-center gap-2 px-3 py-2 text-left text-sm text-foreground transition-colors hover:bg-surface-hover disabled:cursor-not-allowed disabled:opacity-60"
                    onClick={() => {
                      void handleApprovePendingWindowsUpdates(contextMenu.agent);
                    }}
                    disabled={!canApprovePatches}
                    title={!canApprovePatches
                      ? 'Sem permissão para aprovar atualizações'
                      : contextAgentOnline ? undefined : offlineQueueHint}
                  >
                    <Icon name="check_circle" className="h-4 w-4" />
                    Aprovar pendentes
                    {!canApprovePatches && <Badge>sem permissão</Badge>}
                    {canApprovePatches && !contextAgentOnline && <MenuTag label="na fila" />}
                  </button>
                  <button
                    className="flex w-full items-center gap-2 px-3 py-2 text-left text-sm text-foreground transition-colors hover:bg-surface-hover disabled:cursor-not-allowed disabled:opacity-60"
                    onClick={() => {
                      void handleInstallApprovedWindowsUpdates(contextMenu.agent);
                    }}
                    disabled={!canExecutePatches}
                    title={!canExecutePatches
                      ? 'Sem permissão para executar ações de patch'
                      : contextAgentOnline ? undefined : offlineQueueHint}
                  >
                    <Icon name="download" className="h-4 w-4" />
                    Instalar aprovadas
                    {!canExecutePatches && <Badge>sem permissão</Badge>}
                    {canExecutePatches && !contextAgentOnline && <MenuTag label="na fila" />}
                  </button>
                  <div className="my-1 border-t border-border" />
                  <button
                    className="flex w-full items-center gap-2 px-3 py-2 text-left text-sm text-foreground transition-colors hover:bg-surface-hover"
                    onClick={() => {
                      setContextMenu(null);
                      navigate(`/agents/${contextMenu.agent.id}?tab=atualizacoes`);
                    }}
                  >
                    <Icon name="open_in_new" className="h-4 w-4" />
                    Abrir aba de atualizações
                  </button>
                </div>
              )}
            </div>
            )}
            {isAgentOnlineNow(contextMenu.agent, now) && (
              <div
                className="relative flex w-full"
                onMouseEnter={event => openPowerSubmenu(event.currentTarget)}
                onMouseLeave={() => setPowerSubmenuOpen(false)}
              >
                <button
                  type="button"
                  aria-haspopup="menu"
                  aria-expanded={powerSubmenuOpen}
                  onClick={event => openPowerSubmenu(event.currentTarget)}
                  onFocus={event => openPowerSubmenu(event.currentTarget)}
                  className="flex w-full items-center gap-2 px-3 py-2 text-left text-sm text-amber-700 transition-colors hover:bg-amber-50 dark:text-amber-300 dark:hover:bg-amber-500/10"
                >
                  <Icon name="bolt" className="h-4 w-4" />
                  Energia
                  <Icon name="chevron_right" className="ml-auto h-4 w-4" />
                </button>
                {powerSubmenuOpen && powerSubmenuAnchor && (
                  <div
                    ref={powerSubmenuRef}
                    role="menu"
                    aria-label="Opções de energia"
                    className="fixed z-[60] max-h-[calc(100dvh-1rem)] max-w-[calc(100vw-1rem)] min-w-[180px] overflow-y-auto rounded-lg border border-border bg-surface shadow-xl"
                    style={{ left: powerSubmenuAnchor.right, top: powerSubmenuAnchor.top }}
                  >
                    <button
                      className="flex w-full items-center gap-2 px-3 py-2 text-left text-sm text-foreground transition-colors hover:bg-surface-hover disabled:cursor-not-allowed disabled:opacity-60"
                      onClick={() => handleRestartAgent(contextMenu.agent)}
                    >
                      <Icon name="restart_alt" className="h-4 w-4" />
                      Reiniciar
                    </button>
                    <button
                      className="flex w-full items-center gap-2 px-3 py-2 text-left text-sm text-red-600 transition-colors hover:bg-red-50 disabled:cursor-not-allowed disabled:opacity-60 dark:text-red-300 dark:hover:bg-red-500/10"
                      onClick={() => handleShutdownAgent(contextMenu.agent)}
                    >
                      <Icon name="power_settings_new" className="h-4 w-4" />
                      Desligar
                    </button>
                    {/* Os reinícios em BIOS/UEFI e nas Opções Avançadas saíram
                        do submenu de energia: agora vivem no submenu "Avançado"
                        (advancedActions.tsx). "Bloquear sessão" — o único verbo
                        restante — continua aqui. */}
                    {!contextAgentIsLinux && POWER_ACTION_VERBS.map(verb => (
                      <Fragment key={verb.kind}>
                        {verb.separatorBefore && <div className="my-1 border-t border-border" />}
                        <button
                          className={`flex w-full items-center gap-2 px-3 py-2 text-left text-sm transition-colors hover:bg-surface-hover disabled:cursor-not-allowed disabled:opacity-60 ${verb.danger ? 'text-red-600 hover:bg-red-50 dark:text-red-300 dark:hover:bg-red-500/10' : 'text-foreground'}`}
                          onClick={() => handlePowerVerb(contextMenu.agent, verb)}
                          title={verb.hint}
                        >
                          {powerVerbIcon(verb)}
                          {verb.label}
                        </button>
                      </Fragment>
                    ))}
                    {hasPendingWindowsUpdatePowerOption(contextMenu.agent) && (
                      <>
                        <div className="my-1 border-t border-border" />
                        <button
                          className="flex w-full items-center gap-2 px-3 py-2 text-left text-sm text-foreground transition-colors hover:bg-surface-hover disabled:cursor-not-allowed disabled:opacity-60"
                          onClick={() => {
                            setContextMenu(null);
                            setUpdatePowerAction({ agent: contextMenu.agent, action: 'restart' });
                          }}
                        >
                          <Icon name="refresh" className="h-4 w-4" />
                          Atualizar e reiniciar
                        </button>
                        <button
                          className="flex w-full items-center gap-2 px-3 py-2 text-left text-sm text-red-600 transition-colors hover:bg-red-50 disabled:cursor-not-allowed disabled:opacity-60 dark:text-red-300 dark:hover:bg-red-500/10"
                          onClick={() => {
                            setContextMenu(null);
                            setUpdatePowerAction({ agent: contextMenu.agent, action: 'shutdown' });
                          }}
                        >
                          <Icon name="refresh" className="h-4 w-4" />
                          Atualizar e desligar
                        </button>
                      </>
                    )}
                  </div>
                )}
              </div>
            )}
            {!isAgentOnlineNow(contextMenu.agent, now) && (
              <button
                className="flex w-full items-center gap-2 px-3 py-2 text-left text-sm text-violet-700 dark:text-violet-300 transition-colors hover:bg-violet-500/10 disabled:cursor-not-allowed disabled:opacity-60"
                onClick={() => handleWakeOnLan(contextMenu.agent)}
                disabled={wakeOnLan.isPending}
              >
                <Icon name="bolt" className="h-4 w-4" />
                {wakeOnLan.isPending ? 'Enviando...' : 'Wake-on-LAN'}
              </button>
            )}
            {/* Submenu "Avançado": inventário, debug, reinícios especiais e
                Recovery — ações de diagnóstico/reparo que antes ocupavam o topo
                do menu (ou o submenu de energia). Catálogo/ordem vêm de
                advancedActions.tsx (fonte única dos três menus); aqui só se
                resolve o handler de cada kind em handleAdvancedAction. */}
            <div
              className="relative flex w-full"
              onMouseEnter={event => openAdvancedSubmenu(event.currentTarget)}
              onMouseLeave={() => setAdvancedSubmenuOpen(false)}
            >
              <button
                type="button"
                aria-haspopup="menu"
                aria-expanded={advancedSubmenuOpen}
                onClick={event => openAdvancedSubmenu(event.currentTarget)}
                onFocus={event => openAdvancedSubmenu(event.currentTarget)}
                className="flex w-full items-center gap-2 border-t border-border px-3 py-2 text-left text-sm text-foreground transition-colors hover:bg-surface-hover"
              >
                <Icon name={ADVANCED_MENU_ICON} className="h-4 w-4" />
                Avançado
                <Icon name="chevron_right" className="ml-auto h-4 w-4" />
              </button>
              {advancedSubmenuOpen && advancedSubmenuAnchor && (
                <div
                  ref={advancedSubmenuRef}
                  role="menu"
                  aria-label="Opções avançadas"
                  className="fixed z-[60] max-h-[calc(100dvh-1rem)] max-w-[calc(100vw-1rem)] min-w-[200px] overflow-y-auto rounded-lg border border-border bg-surface shadow-xl"
                  style={{ left: advancedSubmenuAnchor.right, top: advancedSubmenuAnchor.top }}
                >
                  {ADVANCED_ACTIONS.filter(action => !(contextAgentIsLinux && (action.kind === 'restart-advanced' || action.kind === 'restart-firmware'))).map(action => {
                    const isInventory = action.kind === 'inventory';
                    const isDebug = action.kind === 'debug';
                    const isRecovery = action.kind === 'recovery';
                    // Disponibilidade por item, preservando a semântica anterior:
                    // inventário/recovery são persistidos (só a permissão bloqueia);
                    // debug e os reinícios especiais exigem a máquina alcançável.
                    const disabled = isInventory
                      ? !canExecuteAgent || refreshingInventoryAgentId === contextMenu.agent.id
                      : isDebug
                        ? !contextAgentOnline || remoteDebugAgentId === contextMenu.agent.id
                        : isRecovery
                          ? !canExecuteAgent || recoveringAgentId === contextMenu.agent.id
                          : !contextAgentOnlineNow;
                    const label = isInventory
                      ? (refreshingInventoryAgentId === contextMenu.agent.id ? 'Solicitando...' : action.label)
                      : isDebug
                        ? (remoteDebugAgentId === contextMenu.agent.id ? 'Abrindo debug...' : action.label)
                        : isRecovery
                          ? (recoveringAgentId === contextMenu.agent.id ? 'Recuperando...' : action.label)
                          : action.label;
                    const title = isDebug
                      ? (contextAgentOnline ? action.hint : offlineHint)
                      : !canExecuteAgent && (isInventory || isRecovery)
                        ? 'Sem permissão para executar ações no agente'
                        : isInventory || isRecovery
                          ? (contextAgentOnline ? action.hint : offlineQueueHint)
                          : (contextAgentOnlineNow ? action.hint : offlineHint);
                    return (
                      <Fragment key={action.kind}>
                        {action.separatorBefore && <div className="my-1 border-t border-border" />}
                        <button
                          className={`flex w-full items-center gap-2 px-3 py-2 text-left text-sm transition-colors hover:bg-surface-hover disabled:cursor-not-allowed disabled:opacity-60 ${action.danger ? 'text-red-600 hover:bg-red-50 dark:text-red-300 dark:hover:bg-red-500/10' : 'text-foreground'}`}
                          onClick={() => handleAdvancedAction(contextMenu.agent, action.kind)}
                          disabled={disabled}
                          title={title}
                        >
                          <Icon name={action.icon} className="h-4 w-4" />
                          {label}
                          {isInventory && !canExecuteAgent && <Badge>sem permissão</Badge>}
                          {isRecovery && !canExecuteAgent && <Badge>sem permissão</Badge>}
                          {isInventory && canExecuteAgent && !contextAgentOnline && <MenuTag label="na fila" />}
                          {isRecovery && canExecuteAgent && !contextAgentOnline && <MenuTag label="na fila" />}
                          {isDebug && !contextAgentOnline && <MenuTag label="offline" />}
                        </button>
                        {isDebug && canManageAgent && (
                          <button
                            type="button"
                            className="flex w-full items-center gap-2 px-3 py-2 text-left text-sm text-foreground transition-colors hover:bg-surface-hover"
                            onClick={() => {
                              const target = contextMenu.agent;
                              setContextMenu(null);
                              setMachineTypeModalAgent(target);
                            }}
                          >
                            <Icon name="devices" className="h-4 w-4" />
                            Tipo de máquina
                          </button>
                        )}
                      </Fragment>
                    );
                  })}
                </div>
              )}
            </div>
            {canManageAgent && contextMenu.agent.zeroTouchPending && (
              <button
                className="flex w-full items-center gap-2 px-3 py-2 text-left text-sm text-warning transition-colors hover:bg-warning/10 disabled:cursor-not-allowed disabled:opacity-60"
                onClick={() => {
                  void handleApproveZeroTouch(contextMenu.agent);
                }}
                disabled={approvingAgentId === contextMenu.agent.id}
              >
                <Icon name="verified_user" className="h-4 w-4" />
                {approvingAgentId === contextMenu.agent.id ? 'Aprovando...' : 'Aprovar Zero-Touch'}
              </button>
            )}
            {canManageAgent && (
              <button
                className="flex w-full items-center gap-2 border-t border-border px-3 py-2 text-left text-sm text-foreground transition-colors hover:bg-surface-hover"
                onClick={() => {
                  const target = contextMenu.agent;
                  setContextMenu(null);
                  setMaintenanceModal({
                    agent: target,
                    mode: target.maintenanceEnabled ? 'disable' : 'enable',
                  });
                }}
              >
                <Icon name="build" className="h-4 w-4" />
                {contextMenu.agent.maintenanceEnabled ? 'Desativar modo de manutenção' : 'Ativar modo de manutenção'}
              </button>
            )}
            {canManageAgent && (
              <button
                className="flex w-full items-center gap-2 px-3 py-2 text-left text-sm text-foreground transition-colors hover:bg-surface-hover"
                onClick={() => {
                  openTransferAgentModal(contextMenu.agent);
                }}
              >
                <Icon name="open_with" className="h-4 w-4" />
                Transferir agente
              </button>
            )}
            {canManageAgent && (
              <button
                className="flex w-full items-center gap-2 border-t border-border px-3 py-2 text-left text-sm text-red-600 transition-colors hover:bg-red-50 disabled:cursor-not-allowed disabled:opacity-60 dark:text-red-300 dark:hover:bg-red-500/10"
                onClick={() => {
                  openDeleteAgentModal(contextMenu.agent);
                }}
                disabled={deleteAgent.isPending}
              >
                <Icon name="delete" className="h-4 w-4" />
                {deletingAgentId === contextMenu.agent.id ? 'Movendo...' : 'Mover para a lixeira'}
              </button>
            )}
          </div>
        </>
      )}

      {/* Recoleta completa do inventário: confirmação com opt-out da varredura
          de Windows Update (a coleta mais pesada do conjunto). */}
      {inventoryRefreshAgent && (
        <InventoryRefreshModal
          agent={inventoryRefreshAgent}
          online={isAgentPossiblyOnline(inventoryRefreshAgent, now)}
          onClose={() => { if (!refreshingInventoryAgentId) setInventoryRefreshAgent(null); }}
          onConfirm={handleConfirmRefreshInventory}
          isLoading={refreshingInventoryAgentId === inventoryRefreshAgent.id}
        />
      )}

      {/* Soft delete: mover para a lixeira (restaurável). Agente online também
          é desinstalado deste computador — irreversível. */}
      <ConfirmDialog
        open={deleteConfirmAgent !== null}
        title={deleteConfirmOnline ? 'Mover para a lixeira e desinstalar do PC' : 'Mover agente para a lixeira'}
        message={
          deleteConfirmOnline ? (
            <>
              O agente <span className="font-semibold">{deleteConfirmName}</span> será movido para a lixeira e, como está <span className="font-semibold">online</span>, receberá um comando para se <span className="font-semibold">desinstalar deste computador</span> (serviço, binários e dados locais). Essa desinstalação é <span className="font-semibold">irreversível</span>: restaurar o agente da lixeira não o reinstala na máquina.
            </>
          ) : (
            <>
              O agente <span className="font-semibold">{deleteConfirmName}</span> será movido para a lixeira e poderá ser restaurado depois. Os dados (hardware, software, comandos, tokens) são mantidos. Ele está <span className="font-semibold">offline</span>: o comando de desinstalação será <span className="font-semibold">agendado</span> e executado quando o agente voltar a se comunicar com o servidor.
            </>
          )
        }
        confirmLabel={deleteConfirmOnline ? 'Mover e desinstalar' : 'Mover para a lixeira'}
        requireText={deleteConfirmOnline ? deleteConfirmName : undefined}
        isLoading={deleteAgent.isPending}
        onClose={closeDeleteAgentModal}
        onConfirm={() => { void handleDeleteAgent(); }}
      />

      {/* Recovery: limpeza irreversível da configuração local do agente
          (preserva apenas o token de comunicação e o endereço do servidor) e
          reinício do serviço. Exige digitar o nome — mesma convenção do delete
          destrutivo, porque o efeito no cliente é irreversível. */}
      <ConfirmDialog
        open={recoveryConfirmAgent !== null}
        title="Recovery: limpar configuração local do agente"
        message={
          <>
            O agente <span className="font-semibold">{recoveryConfirmName}</span> vai <span className="font-semibold">apagar toda a configuração local</span> (configuração, banco de dados, logs, caches e identidades mTLS/P2P) e <span className="font-semibold">limpar o cache de artefatos P2P</span>. Ao final o serviço é <span className="font-semibold">reiniciado</span> para recarregar tudo do zero.
            <br />
            <br />
            O <span className="font-semibold">token de comunicação com a API</span> e o <span className="font-semibold">endereço do servidor</span> são preservados: o agente volta a se conectar sem novo provisionamento. Os <span className="font-semibold">logs e o histórico local da máquina serão perdidos</span>.
            {!recoveryConfirmOnline && (
              <>
                <br />
                <br />
                O agente está <span className="font-semibold">offline</span>: o comando ficará <span className="font-semibold">agendado</span> e será executado quando ele voltar a se comunicar com o servidor.
              </>
            )}
          </>
        }
        confirmLabel="Executar Recovery"
        requireText={recoveryConfirmOnline ? recoveryConfirmName : undefined}
        isLoading={recoveringAgentId !== null}
        onClose={closeRecoveryModal}
        onConfirm={() => { void handleRecoverAgent(); }}
      />

      {/* Hard delete: exclusão definitiva (exige digitar o nome) */}
      <Modal
        open={!!purgeTarget}
        onClose={closePurgeAgentModal}
        title="Excluir agente definitivamente"
        maxWidth="max-w-lg"
      >
        {purgeTarget && (
          <div className="space-y-4">
            <div className="rounded-lg border border-danger/30 bg-danger/10 p-3 text-sm text-foreground">
              <p>
                Você está prestes a excluir DEFINITIVAMENTE o agente{' '}
                <span className="font-semibold text-foreground">{purgeTarget.displayName ?? purgeTarget.hostname}</span>.
              </p>
              <p className="mt-1 text-muted">Esta ação não pode ser desfeita. Hardware, software, comandos, tokens, labels e histórico do agente são removidos do banco. Chamados e logs já registrados permanecem no histórico, mas deixam de ficar vinculados ao agente.</p>
            </div>

            <div className="space-y-2">
              <label htmlFor="purge-confirm-name" className="text-sm font-medium text-foreground">
                Digite <span className="font-semibold text-danger">{purgeTarget.displayName ?? purgeTarget.hostname}</span> para confirmar:
              </label>
              <Input
                id="purge-confirm-name"
                value={purgeConfirmName}
                onChange={(e) => setPurgeConfirmName(e.target.value)}
                placeholder={purgeTarget.displayName ?? purgeTarget.hostname}
                disabled={purgeAgent.isPending}
                autoFocus
              />
            </div>

            <div className="flex justify-end gap-2">
              <Button
                variant="secondary"
                onClick={closePurgeAgentModal}
                disabled={purgeAgent.isPending}
              >
                Cancelar
              </Button>
              <Button
                variant="danger"
                onClick={() => {
                  void handlePurgeAgent();
                }}
                loading={purgeAgent.isPending}
                disabled={purgeConfirmName.trim() !== (purgeTarget.displayName ?? purgeTarget.hostname).trim() || purgeAgent.isPending}
              >
                Excluir definitivamente
              </Button>
            </div>
          </div>
        )}
      </Modal>

      {/* Agente com chamados vinculados: confirmação reforçada (force) */}
      <ConfirmDialog
        open={purgeForceTarget !== null}
        title="Agente vinculado a chamados"
        message={
          <>
            O agente <span className="font-semibold">{purgeForceTarget?.displayName ?? purgeForceTarget?.hostname}</span> possui chamados vinculados. Eles continuam registrados no histórico, mas sem vínculo com o agente. Excluir definitivamente?
          </>
        }
        confirmLabel="Excluir definitivamente"
        isLoading={purgeAgent.isPending}
        onClose={() => { if (!purgeAgent.isPending) setPurgeForceTarget(null); }}
        onConfirm={() => { void handleForcePurge(); }}
      />

      <TransferAgentModal
        open={!!transferAgent}
        onClose={closeTransferAgentModal}
        agent={transferAgent ? { id: transferAgent.id, siteId: transferAgent.siteId, hostname: transferAgent.hostname, displayName: transferAgent.displayName } as Agent : null}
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

      <PowerActionVerbDialog
        verb={powerVerbAgent?.verb ?? null}
        agentName={powerVerbAgent?.agent.displayName ?? powerVerbAgent?.agent.hostname ?? ''}
        isLoading={powerAction.isPending}
        onClose={() => { if (!powerAction.isPending) setPowerVerbAgent(null); }}
        onConfirm={() => { void handlePowerVerbConfirm(); }}
      />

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
      <ConfirmDialog
        open={Boolean(zeroTouchConfirmAgent)}
        title="Aprovar provisionamento Zero-Touch"
        message={
          zeroTouchConfirmAgent
            ? `Aprovar o provisionamento Zero-Touch do agente "${zeroTouchConfirmAgent.displayName ?? zeroTouchConfirmAgent.hostname}"?`
            : ''
        }
        confirmLabel="Aprovar"
        tone="primary"
        isLoading={approveZeroTouch.isPending}
        onClose={() => { if (!approveZeroTouch.isPending) setZeroTouchConfirmAgent(null); }}
        onConfirm={() => { void handleConfirmApproveZeroTouch(); }}
      />

      <MaintenanceModeModal
        open={maintenanceModal !== null}
        mode={maintenanceModal?.mode ?? 'enable'}
        target={
          maintenanceModal
            ? {
                scope: 'agent',
                id: maintenanceModal.agent.id,
                name: maintenanceModal.agent.displayName ?? maintenanceModal.agent.hostname,
              }
            : null
        }
        onClose={() => setMaintenanceModal(null)}
      />

      <MachineTypeModal
        agent={machineTypeModalAgent}
        onClose={() => setMachineTypeModalAgent(null)}
      />
    </div>
  );
}
