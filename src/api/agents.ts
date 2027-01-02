import { api, type ApiRequestInit } from "./client";
import type { AgentHeartbeat } from "./realtime";
import type {
  Agent,
  AgentHardwareInfo,
  DiskInfo,
  StartupItemInfo,
  ScheduledTaskInfo,
  StartupItemActionRequest,
  ScheduledTaskActionRequest,
  NetworkAdapterInfo,
  MemoryModuleInfo,
  BatteryInfo,
  ListeningPortInfo,
  OpenSocketInfo,
  AgentListeningPortsPage,
  AgentOpenSocketsPage,
  PrinterInfo,
  AgentSoftwareInventoryPage,
  AgentSoftwareInventorySnapshot,
  AgentSoftwarePage,
  AgentSoftwareOrder,
  AgentCommand,
  AgentToken,
  ApproveZeroTouchResponse,
  CreateAgentRequest,
  DeletedAgentsPage,
  UpdateAgentRequest,
  SendCommandRequest,
  CreateTokenRequest,
  HardwareReportRequest,
  StartRemoteDebugSessionRequest,
  StartRemoteDebugSessionResponse,
  RemoteDebugNatsCredentialsResponse,
  RemoteDebugRenewalResponse,
  RemoteDebugLevelResponse,
  RemoteDebugLogLevel,
  AppInstallationType,
  TransferAgentRequest,
  TransferAgentResponse,
  TransferAgentBulkRequest,
  TransferBulkResult,
  ValidateTransferResponse,
  RestartRequest,
  ShutdownRequest,
  PowerActionRequest,
  WakeOnLanRequest,
  WakeOnLanResponse,
  PowerCommandResponse,
  SetMaintenanceRequest,
  SetBulkAgentsMaintenanceRequest,
  BulkMaintenanceResult,
} from "./types";

const BASE = "/api/v1/agents";

/**
 * Desfecho do pedido de desinstalacao remota. O backend distingue "enviado
 * agora" (sent) de "ficou na fila esperando o agente reconectar" (queued) para
 * a UI nao anunciar uma desinstalacao que ainda nao vai acontecer.
 */
export interface AgentDecommissionDispatchResponse {
  sent: boolean;
  queued: boolean;
  message: string;
}

/**
 * Desfecho do pedido de recuperacao de fabrica (recovery). Mesmo contrato do
 * decommission: "sent" = comando publicado agora, "queued" = ficou na fila
 * esperando o agente reconectar — a UI precisa distinguir os dois para nao
 * prometer uma limpeza que ainda nao vai acontecer.
 */
export interface AgentRecoveryDispatchResponse {
  sent: boolean;
  queued: boolean;
  message: string;
}

export interface HardwareComponentsResponse {
  printers: PrinterInfo[];
  listeningPorts: ListeningPortInfo[];
  openSockets: OpenSocketInfo[];
  disks: DiskInfo[];
  networkAdapters: NetworkAdapterInfo[];
  memoryModules: MemoryModuleInfo[];
  startupItems: StartupItemInfo[];
  scheduledTasks: ScheduledTaskInfo[];
  collectedAt: string;
  /** Baterias: pequenas e independentes de IncludeNetwork. */
  batteries?: BatteryInfo[];
}

export interface HardwareReport {
  hardware: AgentHardwareInfo | null;
  disks: DiskInfo[];
  networkAdapters: NetworkAdapterInfo[];
  memoryModules: MemoryModuleInfo[];
  printers?: unknown[];
  inventoryRaw?: unknown;
  listeningPorts?: ListeningPortInfo[];
  openSockets?: OpenSocketInfo[];
  /**
   * Baterias (notebook). Vazio/ausente em desktop, VM e agente antigo que ainda
   * não envia a lista — o detalhe simplesmente não renderiza o card.
   */
  batteries?: BatteryInfo[];
}

interface StartRemoteDebugSessionWireResponse extends Omit<
  StartRemoteDebugSessionResponse,
  "natsTenantSubject" | "natsWssUrl"
> {
  natsTenantSubject?: string | null;
  natsWssUrl?: string | null;
}

function normalizeStartRemoteDebugSessionResponse(
  session: StartRemoteDebugSessionWireResponse,
): StartRemoteDebugSessionResponse {
  const natsTenantSubject = session.natsTenantSubject ?? null;
  const natsWssUrl = session.natsWssUrl ?? null;

  const { natsTenantSubject: _t, natsWssUrl: _w, ...base } = session;

  return {
    ...base,
    natsTenantSubject,
    natsWssUrl,
  };
}

export const agentsApi = {
  listBySite: (siteId: string, init?: ApiRequestInit) =>
    api.get<Agent[]>(`${BASE}/by-site/${siteId}`, {}, init),

  listByClient: (clientId: string, init?: ApiRequestInit) =>
    api.get<Agent[]>(`${BASE}/by-client/${clientId}`, {}, init),

  get: (id: string, init?: ApiRequestInit) =>
    api.get<Agent>(`${BASE}/${id}`, {}, init),

  create: (data: CreateAgentRequest) => api.post<Agent>(BASE, data),

  update: (id: string, data: UpdateAgentRequest) =>
    api.put<Agent>(`${BASE}/${id}`, data),

  delete: (id: string, linkedAssetAction?: "Retire" | "KeepActive" | "DeleteAsset") => {
    const query = linkedAssetAction ? `?linkedAssetAction=${encodeURIComponent(linkedAssetAction)}` : "";
    return api.del<void>(`${BASE}/${id}${query}`);
  },

  /** Lixeira: agentes soft-deleted (paginado), opcionalmente por cliente/site. */
  listDeleted: (
    params?: { clientId?: string; siteId?: string; search?: string; page?: number; pageSize?: number },
    init?: ApiRequestInit,
  ) =>
    api.get<DeletedAgentsPage>(`${BASE}/deleted`, {
      clientId: params?.clientId,
      siteId: params?.siteId,
      search: params?.search,
      page: params?.page,
      pageSize: params?.pageSize,
    }, init),

  /** Tira o agente da lixeira (volta a listagem normal). */
  restore: (id: string) => api.post<void>(`${BASE}/${id}/restore`),

  /**
   * Reenvia o comando de desinstalacao remota (decommission). Uso: o primeiro
   * envio nao chegou (agente offline no delete, NATS indisponivel) e o agente
   * continua instalado na maquina.
   *
   * A resposta informa o DESFECHO: `sent` = publicado no transporte agora;
   * `queued` = ficou na fila (agente sem conexao) e so sera entregue quando ele
   * reconectar. A UI precisa distinguir os dois — tratar ambos como sucesso
   * prometia uma desinstalacao que nao aconteceria.
   */
  requestDecommission: (id: string) =>
    api.post<AgentDecommissionDispatchResponse>(`${BASE}/${id}/decommission`),

  /**
   * Exclusao definitiva (hard delete). force=true confirma a remocao mesmo
   * quando o agente tem chamados vinculados (o historico e preservado sem
   * vinculo).
   */
  purge: (id: string, force = false) =>
    api.del<void>(`${BASE}/${id}?permanent=true&force=${force ? 'true' : 'false'}`),

  // Hardware
  getHardware: (id: string, init?: ApiRequestInit) =>
    api.get<HardwareReport>(`${BASE}/${id}/hardware`, {}, init),

  getHardwareComponents: (id: string, params?: { includeNetwork?: boolean }) =>
    api.get<HardwareComponentsResponse>(`${BASE}/${id}/hardware/components`, {
      includeNetwork: params?.includeNetwork,
    }),

  // Portas em escuta — paginação por cursor (ponteiro) sobre o snapshot de
  // componentes; o browser carrega uma página por vez em vez da lista inteira.
  getListeningPortsPage: (
    id: string,
    params?: { cursor?: string; limit?: number; search?: string },
    init?: ApiRequestInit,
  ) =>
    api.get<AgentListeningPortsPage>(`${BASE}/${id}/hardware/network/ports`, {
      cursor: params?.cursor,
      limit: params?.limit,
      search: params?.search,
    }, init),

  // Conexões abertas — paginação por cursor (ponteiro) com estado TCP.
  getOpenSocketsPage: (
    id: string,
    params?: { cursor?: string; limit?: number; search?: string; state?: string },
    init?: ApiRequestInit,
  ) =>
    api.get<AgentOpenSocketsPage>(`${BASE}/${id}/hardware/network/sockets`, {
      cursor: params?.cursor,
      limit: params?.limit,
      search: params?.search,
      state: params?.state,
    }, init),

  reportHardware: (id: string, data: HardwareReportRequest) =>
    api.post<void>(`${BASE}/${id}/hardware`, data),

  // Software inventory — returns paginated CursorPageDto
  getSoftware: (
    id: string,
    params?: {
      cursor?: string;
      limit?: number;
      search?: string;
      order?: AgentSoftwareOrder;
    },
  ) =>
    api.get<AgentSoftwareInventoryPage>(`${BASE}/${id}/software`, {
      cursor: params?.cursor,
      limit: params?.limit,
      search: params?.search,
      order: params?.order,
    }),

  getSoftwareSnapshot: (id: string) =>
    api.get<AgentSoftwareInventorySnapshot>(`${BASE}/${id}/software/snapshot`),

  // Software inventory — paginação por offset com total filtrado (detalhe do agente)
  getSoftwarePage: (
    id: string,
    params?: {
      page?: number;
      pageSize?: number;
      search?: string;
      order?: AgentSoftwareOrder;
      /** Quando true, retorna apenas apps com atualização pendente (server-side). */
      onlyUpdates?: boolean;
    },
    init?: ApiRequestInit,
  ) =>
    api.get<AgentSoftwarePage>(
      `${BASE}/${id}/software/page`,
      {
        page: params?.page,
        pageSize: params?.pageSize,
        search: params?.search,
        order: params?.order,
        onlyUpdates: params?.onlyUpdates,
      },
      init,
    ),

  // Commands
  listCommands: (id: string, limit = 50) =>
    api.get<AgentCommand[]>(`${BASE}/${id}/commands`, { limit }),

  sendCommand: (id: string, data: SendCommandRequest) =>
    api.post<AgentCommand>(`${BASE}/${id}/commands`, data),

  // Tokens
  listTokens: (id: string) => api.get<AgentToken[]>(`${BASE}/${id}/tokens`),

  createToken: (id: string, data: CreateTokenRequest) =>
    api.post<AgentToken>(`${BASE}/${id}/tokens`, data),

  deleteAllTokens: (id: string) => api.del<void>(`${BASE}/${id}/tokens`),

  deleteToken: (id: string, tokenId: string) =>
    api.del<void>(`${BASE}/${id}/tokens/${tokenId}`),

  // Install token
  createInstallToken: (agentId: string) =>
    api.post<{ token: string }>(`/api/v1/agent-install/${agentId}/token`),

  // Remote debug
  startRemoteDebugSession: async (
    id: string,
    data?: StartRemoteDebugSessionRequest,
  ) => {
    const response = await api.post<StartRemoteDebugSessionWireResponse>(
      `${BASE}/${id}/remote-debug/start`,
      data,
    );

    return normalizeStartRemoteDebugSessionResponse(response);
  },

  stopRemoteDebugSession: (id: string, sessionId: string) =>
    api.post<void>(`${BASE}/${id}/remote-debug/${sessionId}/stop`),

  getRemoteDebugNatsCredentials: (id: string, sessionId: string) =>
    api.post<RemoteDebugNatsCredentialsResponse>(
      `${BASE}/${id}/remote-debug/${sessionId}/nats-credentials`,
    ),

  /**
   * Keepalive/renovação do TTL da sessão de debug remoto. Sem renovação o
   * servidor encerra por keepalive-timeout (evita sessão presa quando o
   * navegador morre sem avisar).
   */
  renewRemoteDebugSession: (id: string, sessionId: string) =>
    api.post<RemoteDebugRenewalResponse>(
      `${BASE}/${id}/remote-debug/${sessionId}/renew`,
    ),

  /**
   * Troca o nível de log da sessão viva, SEM reiniciar. O servidor entrega o
   * comando ao agente pelo canal de controle (setLevel).
   */
  setRemoteDebugLogLevel: (
    id: string,
    sessionId: string,
    logLevel: RemoteDebugLogLevel,
  ) =>
    api.put<RemoteDebugLevelResponse>(
      `${BASE}/${id}/remote-debug/${sessionId}/level`,
      { logLevel },
    ),

  // Zero-touch approval
  approveZeroTouch: (agentId: string) =>
    api.post<ApproveZeroTouchResponse>(
      `/api/v1/agents/${agentId}/approve-zero-touch`,
    ),

  // Heartbeat do agente autenticado (fallback REST — métricas mais recentes do Redis).
  // ATENÇÃO: Este endpoint retorna o heartbeat do USUÁRIO/AGENTE AUTENTICADO,
  // NÃO de um agente arbitrário. Para heartbeat de agentes específicos, use
  // a heartbeatStore alimentada por NATS (useAgentHeartbeat).
  getMyHeartbeat: () =>
    api.get<AgentHeartbeat>(`/api/v1/agent-auth/me/heartbeat`),

  // Operações de automação (run-now/force-sync/execuções) ficam em
  // `automationApi` (@/api/automation): a cópia que existia aqui não enviava o
  // header X-Correlation-Id nem os filtros do histórico.

  // Transfer
  transfer: (agentId: string, data: TransferAgentRequest) =>
    api.post<TransferAgentResponse>(`${BASE}/${agentId}/transfer`, data),

  transferBulk: (data: TransferAgentBulkRequest) =>
    api.post<TransferBulkResult>(`${BASE}/transfer/bulk`, data),

  validateTransfer: (agentId: string, targetSiteId: string) =>
    api.get<ValidateTransferResponse>(
      `${BASE}/${agentId}/validate-transfer?targetSiteId=${targetSiteId}`,
    ),

  // Power management
  restart: (id: string, data?: RestartRequest) =>
    api.post<PowerCommandResponse>(`${BASE}/${id}/restart`, data ?? {}),

  shutdown: (id: string, data?: ShutdownRequest) =>
    api.post<PowerCommandResponse>(`${BASE}/${id}/shutdown`, data ?? {}),

  // Comando genérico de energia (hoje: restart-firmware = reiniciar na BIOS/UEFI).
  // Passa pelo dispatcher persistente; o desfecho real vem no histórico do comando.
  powerAction: (id: string, data: PowerActionRequest) =>
    api.post<PowerCommandResponse>(`${BASE}/${id}/power`, data),

  wakeOnLan: (id: string, data?: WakeOnLanRequest) =>
    api.post<WakeOnLanResponse>(`${BASE}/${id}/wake-on-lan`, data ?? {}),

  // Recuperação de fábrica: o agente apaga a configuração local e reinicia o
  // serviço. Corpo opcional (sem parâmetros) — o backend devolve o mesmo
  // desfecho do decommission (sent/queued) porque o comando passa pelo
  // dispatcher persistente e pode ficar na fila com o agente offline.
  recovery: (id: string) =>
    api.post<AgentRecoveryDispatchResponse>(`${BASE}/${id}/recovery`, {}),

  // On-demand data refresh (ports, connections, software, printers, hardware,
  // startup items, scheduled tasks, Windows Updates).
  //
  // ATENÇÃO ao contrato: a coleta é ASSÍNCRONA — o comando é persistido pelo
  // dispatcher e executado pelo agente; os dados chegam depois, pelo upload do
  // próprio agente. `success` confirma o DESPACHO, não a conclusão da coleta.
  //
  // `queued = true` significa que o agente estava offline (ou o transporte caiu)
  // e o comando só será entregue na reentrega — a UI deve avisar o operador em
  // vez de prometer uma coleta que ainda não começou.
  //
  // O tipo já declarou `{ success, commandId, status, flags }` no formato
  // anterior à migração para CQRS (commit 9a6689e), quando `flags` era um eco
  // dos flags enviados. `flags` nunca voltou à resposta.
  //
  // Envie as flags SEMPRE explícitas: o agente trata "nenhuma flag true" como
  // default "Ports + Connections" apenas (coleta parcial silenciosa), e o
  // servidor rejeita (400) um pedido sem nenhuma flag.
  // Use `requestFullInventory` (@/utils/agentInventoryRefresh) para "tudo".
  refreshData: (
    id: string,
    flags: {
      listeningPorts?: boolean;
      openConnections?: boolean;
      software?: boolean;
      printers?: boolean;
      hardware?: boolean;
      startupItems?: boolean;
      scheduledTasks?: boolean;
      windowsUpdates?: boolean;
    },
  ) =>
    api.post<{
      success: boolean;
      /** Id do AgentCommand persistido (para acompanhar o desfecho). */
      commandId: string;
      /** true = publicado no transporte E o agente estava online. */
      sent: boolean;
      /** true = persistido como Pending; entrega na reentrega do agente. */
      queued: boolean;
      status: string;
    }>(`${BASE}/${id}/refresh-data`, flags),

  // Software — dispara a atualização de um app instalado (winget/choco).
  // confirmUnapproved = true quando o app não é aprovado na loja e o operador
  // confirmou explicitamente (o servidor responde 409 sem essa confirmação).
  updateSoftware: (id: string, inventoryId: string, confirmUnapproved = false) =>
    api.post<{ success: boolean; dispatched: boolean }>(
      `${BASE}/${id}/software/${inventoryId}/update`,
      { confirmUnapproved },
    ),

  // Software — desinstala um app instalado (gerenciador → MSI → UninstallString).
  uninstallSoftware: (id: string, inventoryId: string) =>
    api.post<{ success: boolean; dispatched: boolean }>(
      `${BASE}/${id}/software/${inventoryId}/uninstall`,
      {},
    ),

  // Software — instala um app da loja que ainda não existe no agente
  // (winget/choco/personalizado). O agente pode estar offline: o servidor
  // aceita o pedido (202) e entrega o comando quando o agente voltar.
  // confirmUnapproved = true quando o app não é aprovado na loja e o operador
  // confirmou explicitamente (o servidor responde 409 sem essa confirmação).
  installSoftware: (
    id: string,
    data: { packageId: string; installationType: AppInstallationType; confirmUnapproved?: boolean },
  ) =>
    api.post<{ success: boolean; dispatched: boolean }>(
      `${BASE}/${id}/software/install`,
      data,
    ),

  // Inicialização do Windows — habilitar/desabilitar item
  startupItemAction: (id: string, data: StartupItemActionRequest) =>
    api.post<{ success: boolean; dispatched: boolean }>(
      `${BASE}/${id}/startup-items/action`,
      data,
    ),

  // Tarefas agendadas — habilitar/desabilitar/executar/excluir/editar
  scheduledTaskAction: (id: string, data: ScheduledTaskActionRequest) =>
    api.post<{ success: boolean; dispatched: boolean }>(
      `${BASE}/${id}/scheduled-tasks/action`,
      data,
    ),

  setMaintenance: (id: string, data: SetMaintenanceRequest) =>
    api.patch<Agent>(`${BASE}/${id}/maintenance`, data),

  setMaintenanceBulk: (data: SetBulkAgentsMaintenanceRequest) =>
    api.patch<BulkMaintenanceResult>(`${BASE}/maintenance/bulk`, data),

  setMachineType: (id: string, machineType: string | null) =>
    api.patch<Agent>(`${BASE}/${id}/machine-type`, { machineType }),

  setMachineTypeBulk: (agentIds: string[], machineType: string | null) =>
    api.patch<{ updated: number }>(`${BASE}/machine-type/bulk`, { agentIds, machineType }),
};
