import { getNatsService } from "./nats";
import { api, type ApiRequestInit } from "./client";

export interface AgentCommand {
  commandId: string;
  commandType: string;
  payload: string;
}

export interface AgentHeartbeat {
  agentId: string;
  status: "Online";
  clientId?: string;
  siteId?: string;
  ipAddress?: string;
  hostname?: string;
  agentVersion?: string;
  commitHash?: string;
  timestampUtc?: string;
  /**
   * Usuário da sessão interativa (console) reportado no heartbeat.
   * "" = agent novo sem sessão; ausente = agent antigo (campo não reportado).
   */
  loggedUser?: string;
  /** Início da sessão interativa atual (ISO 8601), quando reportado. */
  loggedUserSince?: string;

  // Métricas percentuais (0-100)
  cpuPercent?: number;
  memoryPercent?: number;
  diskPercent?: number;

  // Métricas absolutas
  memoryTotalGb?: number;
  memoryUsedGb?: number;
  diskTotalGb?: number;
  diskUsedGb?: number;
  diskReadPercent?: number;
  diskWritePercent?: number;
  diskResponseMs?: number;

  p2pPeers?: number;
  uptimeSeconds?: number;
  processCount?: number;
  cpuTemperatureCelsius?: number;

  // ── Energia (bateria × tomada) ──
  // Canal frequente (≈15 s). Ausente = agente antigo/leitura incerta — a UI
  // esconde o bloco em vez de afirmar "sem bateria" ou "na bateria".
  hasBattery?: boolean;
  batteryPercent?: number;
  batteryOnAc?: boolean;
  batteryCharging?: boolean;

  // ── Sessão gráfica (Linux Desktop vs Headless) ──
  hasGraphicalSession?: boolean;
  displayServer?: string | null;
}

export interface RealtimeStatsResponse {
  checkedAtUtc?: string;
  application: {
    environment?: string | null;
    version?: string | null;
    runtime?: string | null;
    os?: string | null;
    machineName?: string | null;
    processId?: number | null;
    startedAtUtc?: string | null;
    uptime?: string | number | null;
    uptimeSeconds?: number | null;
  };
  realtime: {
    natsConnected: boolean;
    /** Indica se ha URL do NATS configurada (a URL em si nao e exposta). */
    natsConfigured?: boolean;
    natsConnectionState?: string | null;
    /**
     * Probe TCP cacheado do backend. null/ausente = "nao verificado" — a UI
     * NUNCA deve tratar ausencia como "fora do ar".
     */
    natsTcpReachable?: boolean | null;
    natsTcpLatencyMs?: number | null;
    natsTcpCheckedAtUtc?: string | null;
    natsRttMs?: number | null;
    natsRttCheckedAtUtc?: string | null;
    natsLastError?: string | null;
    redisConnected: boolean;
    redisConnectionState?: string | null;
    redisPingMs?: number | null;
  };
  database: {
    provider?: string | null;
    connected: boolean;
  };
  processMetrics: {
    workingSetBytes?: number | null;
    gcHeapBytes?: number | null;
    workingSetMb?: number | null;
    gcManagedMemoryMb?: number | null;
    threadCount?: number | null;
    uptimeSeconds?: number | null;
    uptimeFormatted?: string | null;
  };
  threadPool: {
    workerAvailable?: number | null;
    ioAvailable?: number | null;
    workerMin?: number | null;
    ioMin?: number | null;
    availableWorkers?: number | null;
    availableIo?: number | null;
    minWorkers?: number | null;
    minIo?: number | null;
  };
  business: {
    available: boolean;
    clients?: { total: number };
    sites?: { total: number };
    agents?: {
      total: number;
      online: number;
      offline: number;
      maintenance?: number;
      error?: number;
    };
    commands?: {
      total: number;
      pending: number;
      sent: number;
      running: number;
      completed: number;
      failed: number;
    };
    tickets?: {
      total: number;
      open: number;
      closed: number;
    };
  };
}

/**
 * Send a command to an agent via NATS
 * Falls back to REST API if NATS is not available
 */
export async function sendAgentCommand(
  agentId: string,
  command: AgentCommand,
): Promise<void> {
  const natsService = getNatsService();

  if (natsService.isConnected()) {
    try {
      const subject = `agent.${agentId}.command`;
      await natsService.publish(
        subject,
        command as unknown as Record<string, unknown>,
      );
      return;
    } catch (error) {
      console.error(
        "Failed to send command via NATS, falling back to REST:",
        error,
      );
    }
  }

  // Fallback to REST API
  return api.post(`/api/v1/agents/${agentId}/commands`, command);
}

/**
 * Endpoint resumido/legado do backend (`GET /api/v1/realtime`).
 * Contagens de conexoes/fila nao tem fonte barata — use getRealtimeStats.
 */
export async function getRealtimeStatus() {
  return api.get<{
    activeConnections: number;
    queuedMessages: number;
    lastHeartbeat: string | null;
  }>("/api/v1/realtime");
}

/**
 * Get full realtime/infra/business telemetry for the dashboard.
 */
export async function getRealtimeStats(init?: ApiRequestInit) {
  return api.get<RealtimeStatsResponse>("/api/v1/realtime/stats", {}, init);
}
