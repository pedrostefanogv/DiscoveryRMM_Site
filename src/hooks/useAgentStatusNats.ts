import { useEffect, useMemo } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { getNatsService, type DashboardEvent } from "@/api/nats";
import { realtimeConfig } from "@/config/realtime";
import type { Agent, AgentHardwareInfo, AgentHeartbeat } from "@/api";
import type { HardwareReport } from "@/api/agents";
import {
  heartbeatStore,
  extractHeartbeatMetrics,
  HEARTBEAT_METRICS_TTL_MS,
} from "@/stores/heartbeatStore";
import {
  setNatsConnectionDiagnostics,
  setNatsConnectionState,
  setServerPongState,
} from "@/utils/realtimeConnectionState";
import {
  buildDashboardNatsSubjects,
  type DashboardNatsScope,
} from "@/utils/natsSubjects";
import { invalidateThrottled as invalidateThrottledShared } from "@/utils/invalidationThrottle";
import {
  natsLogger,
  natsTelemetryLogger,
  natsDashboardLogger,
  natsGlobalPongLogger,
} from "@/utils/debugLogger";

type AgentRealtimeStatus = "Online" | "Offline";

export type AgentRealtimeScope =
  | { level: "global" }
  | { level: "client"; clientId: string }
  | { level: "site"; clientId: string; siteId: string }
  | { level: "agent"; agentId: string; clientId?: string; siteId?: string };

const GLOBAL_SCOPE: AgentRealtimeScope = { level: "global" };

function normalizeEventType(value: string | null | undefined): string {
  if (!value) return "";
  return value.trim().toLowerCase();
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

function isHeartbeatType(normalizedType: string): boolean {
  return (
    normalizedType === "agentheartbeat" || normalizedType === "heartbeatv2"
  );
}

function isStatusChangedType(normalizedType: string): boolean {
  return normalizedType === "agentstatuschanged";
}

function isCommandCompletedType(normalizedType: string): boolean {
  return normalizedType === "commandcompleted";
}

function isHardwareReportedType(normalizedType: string): boolean {
  return normalizedType === "agenthardwarereported";
}

function isPongType(normalizedType: string): boolean {
  return normalizedType === "pong";
}

const AGENT_LIFECYCLE_EVENT_TYPES = new Set([
  "agentregistered",
  "agentcreated",
  "agentapproved",
  "agentdeleted",
  "agentrestored",
  "agentpurged",
  "agenttransferred",
]);

function isAgentLifecycleType(normalizedType: string): boolean {
  return AGENT_LIFECYCLE_EVENT_TYPES.has(normalizedType);
}

function isMissingFromLoadedClientLists(
  queryClient: ReturnType<typeof useQueryClient>,
  agentId: string,
): boolean {
  const entries = queryClient.getQueriesData<Agent[]>({
    queryKey: ["agents", "byClient"],
  });
  let hasLoadedList = false;
  for (const [, data] of entries) {
    if (!Array.isArray(data)) continue;
    hasLoadedList = true;
    if (data.some((agent) => agent.id === agentId)) {
      return false;
    }
  }
  return hasLoadedList;
}

function getStringField(
  data: Record<string, unknown>,
  keys: string[],
): string | null {
  for (const key of keys) {
    for (const [candidateKey, candidateValue] of Object.entries(data)) {
      if (candidateKey.toLowerCase() !== key.toLowerCase()) {
        continue;
      }

      if (
        typeof candidateValue === "string" &&
        candidateValue.trim().length > 0
      ) {
        return candidateValue;
      }

      if (
        typeof candidateValue === "number" &&
        Number.isFinite(candidateValue)
      ) {
        return String(candidateValue);
      }
    }
  }
  return null;
}

/**
 * Como getStringField, mas preserva string vazia: "" é um valor válido
 * ("agent novo, sem sessão") e não pode ser confundido com campo ausente
 * ("agent antigo"), que cai para o último usuário conhecido.
 */
function getStringFieldAllowEmpty(
  data: Record<string, unknown>,
  keys: string[],
): string | null {
  for (const key of keys) {
    for (const [candidateKey, candidateValue] of Object.entries(data)) {
      if (candidateKey.toLowerCase() !== key.toLowerCase()) continue;
      if (typeof candidateValue === "string") return candidateValue;
    }
  }
  return null;
}

function getNumberField(
  data: Record<string, unknown>,
  keys: string[],
): number | undefined {
  for (const key of keys) {
    for (const [candidateKey, candidateValue] of Object.entries(data)) {
      if (candidateKey.toLowerCase() !== key.toLowerCase()) {
        continue;
      }

      if (typeof candidateValue === "number") return candidateValue;
      if (typeof candidateValue === "string") {
        const parsed = Number(candidateValue);
        if (Number.isFinite(parsed)) return parsed;
      }
    }
  }
  return undefined;
}

/**
 * Lê um booleano tolerando as formas que o backend/agente podem enviar
 * (true/false nativos, "true"/"1"/"sim"). Devolve undefined quando o campo
 * está AUSENTE — distinção obrigatória para energia: ausente = não reportado,
 * e não pode virar `false` (esconderia a bateria de um notebook real).
 */
function getBoolField(
  data: Record<string, unknown>,
  keys: string[],
): boolean | undefined {
  for (const key of keys) {
    for (const [candidateKey, candidateValue] of Object.entries(data)) {
      if (candidateKey.toLowerCase() !== key.toLowerCase()) continue;

      if (typeof candidateValue === "boolean") return candidateValue;
      if (typeof candidateValue === "number") {
        if (candidateValue === 1) return true;
        if (candidateValue === 0) return false;
      }
      if (typeof candidateValue === "string") {
        const normalized = candidateValue.trim().toLowerCase();
        if (normalized === "true" || normalized === "1" || normalized === "sim") return true;
        if (normalized === "false" || normalized === "0" || normalized === "nao" || normalized === "não") return false;
      }
    }
  }
  return undefined;
}

function getRecordField(
  data: Record<string, unknown>,
  keys: string[],
): Record<string, unknown> | null {
  for (const key of keys) {
    for (const [candidateKey, candidateValue] of Object.entries(data)) {
      if (candidateKey.toLowerCase() !== key.toLowerCase()) {
        continue;
      }

      if (isRecord(candidateValue)) {
        return candidateValue;
      }
    }
  }

  return null;
}

function parseNullableBoolean(value: unknown): boolean | null | undefined {
  if (typeof value === "boolean") return value;
  if (value === null) return null;

  if (typeof value === "string") {
    const normalized = value.trim().toLowerCase();
    if (normalized === "true") return true;
    if (normalized === "false") return false;
    if (normalized === "null") return null;
  }

  return undefined;
}

function toDashboardScope(scope: AgentRealtimeScope): DashboardNatsScope {
  if (scope.level === "site") {
    return {
      level: "site",
      clientId: scope.clientId,
      siteId: scope.siteId,
    };
  }

  if (scope.level === "client") {
    return {
      level: "client",
      clientId: scope.clientId,
    };
  }

  if (scope.level === "agent") {
    if (scope.clientId && scope.siteId) {
      return {
        level: "site",
        clientId: scope.clientId,
        siteId: scope.siteId,
      };
    }

    if (scope.clientId) {
      return {
        level: "client",
        clientId: scope.clientId,
      };
    }
  }

  return { level: "global" };
}

function describeScope(scope: AgentRealtimeScope): string {
  if (scope.level === "site") {
    return `site:${scope.clientId}:${scope.siteId}`;
  }

  if (scope.level === "client") {
    return `client:${scope.clientId}`;
  }

  if (scope.level === "agent") {
    return `agent:${scope.agentId}:${scope.clientId ?? "?"}:${scope.siteId ?? "?"}`;
  }

  return "global";
}

function parsePongMessage(message: Record<string, unknown>) {
  const eventType = normalizeEventType(getStringField(message, ["eventType"]));
  const payload = isRecord(message.data) ? message.data : message;

  const overloaded =
    parseNullableBoolean(payload.serverOverloaded) ??
    parseNullableBoolean(message.serverOverloaded);

  if (overloaded === undefined && !isPongType(eventType)) {
    return null;
  }

  const observedAtUtc =
    getStringField(payload, ["serverTimeUtc", "timestampUtc"]) ??
    getStringField(message, ["serverTimeUtc", "timestampUtc"]) ??
    new Date().toISOString();

  return {
    overloaded: overloaded ?? null,
    observedAtUtc,
  };
}

const NATS_URL = realtimeConfig.natsUrl;
const NATS_ENABLED = realtimeConfig.useNats && realtimeConfig.natsEnabled;
const NATS_AUTH_MODE = realtimeConfig.natsAuthMode;
const GLOBAL_PONG_SUBJECT = (
  import.meta.env.VITE_NATS_GLOBAL_PONG_SUBJECT ?? "tenant.global.pong"
).trim();
const INVALIDATE_MIN_INTERVAL_MS = 1_500;
// /realtime/stats é telemetria pesada (probe TCP do NATS, PING no Redis, ping
// no banco, threadpool, GC). Invalidar a cada evento gerava até ~0,7 req/s por
// aba PARA DADOS QUE MUDAM EM MINUTOS (uptime, working set, contadores de GC).
// 60 s é suficiente para um card de infraestrutura e derruba 4x esse tráfego.
const REALTIME_STATS_INVALIDATE_MIN_INTERVAL_MS = 60_000;
const BOOTSTRAP_DEBOUNCE_MS = 250;

function isIncompleteAgentScope(scope: AgentRealtimeScope): boolean {
  return scope.level === "agent" && (!scope.clientId || !scope.siteId);
}

let activeRealtimeStatusConsumers = 0;

function resetRealtimeUiStateIfIdle() {
  if (activeRealtimeStatusConsumers > 0) return;
  setNatsConnectionState("disconnected");
  setNatsConnectionDiagnostics(null, null, null);
  setServerPongState(null, null);
}

type InvalidateFn = (
  queryKey: string[],
  minIntervalMs?: number,
) => void;

function createInvalidateThrottler(
  queryClient: ReturnType<typeof useQueryClient>,
): InvalidateFn {
  // Estado do throttle vive em utils/invalidationThrottle, indexado por
  // QueryClient: assim este hook e o useDashboardRealtime compartilham a MESMA
  // janela por query key em vez de cada um ter a sua (o que dobrava a chamada
  // por evento no dashboard).
  return (queryKey, minIntervalMs = INVALIDATE_MIN_INTERVAL_MS) => {
    invalidateThrottledShared(queryClient, queryKey, minIntervalMs);
  };
}

/**
 * Invalida as queries afetadas por um evento do barramento.
 *
 * IMPORTANTE: o summary do dashboard NÃO é invalidado aqui. Quem é dono dele é
 * o `useDashboardRealtime`, montado exatamente nas páginas que exibem summary
 * (global, cliente e site). Antes os dois hooks invalidavam `["dashboard"]` a
 * cada heartbeat e o mesmo evento gerava duas requisições de
 * /dashboard/global/summary com ~4 ms de diferença (visível no HAR).
 * O que fica aqui é apenas o que este hook é dono: telemetria do processo,
 * coleções de agentes e logs.
 */
function invalidateEventQueries(
  normalizedType: string,
  invalidateThrottled: InvalidateFn,
) {
  const isHeartbeatLike =
    normalizedType === "agentheartbeat" ||
    normalizedType === "agentstatuschanged";

  if (isHeartbeatLike) {
    invalidateThrottled(
      ["realtime", "stats"],
      REALTIME_STATS_INVALIDATE_MIN_INTERVAL_MS,
    );
    return;
  }

  if (normalizedType === "commandcompleted") {
    invalidateThrottled(["agents"]);
    invalidateThrottled(["logs"]);
    invalidateThrottled(
      ["realtime", "stats"],
      REALTIME_STATS_INVALIDATE_MIN_INTERVAL_MS,
    );
    return;
  }

  if (
    normalizedType === "agenthardwarereported" ||
    normalizedType === "agentconnected" ||
    normalizedType === "agentdisconnected"
  ) {
    invalidateThrottled(
      ["realtime", "stats"],
      REALTIME_STATS_INVALIDATE_MIN_INTERVAL_MS,
    );
    return;
  }

  // Stats are aggregate numbers and should reflect every backend event.
  invalidateThrottled(["realtime", "stats"]);
}

export function toHeartbeatPayload(
  data: Record<string, unknown>,
  envelope?: Record<string, unknown>,
): AgentHeartbeat | null {
  const nestedPayload =
    getRecordField(data, ["data"]) ??
    getRecordField(data, ["payload"]) ??
    getRecordField(data, ["heartbeat"]);

  const source = nestedPayload ?? data;
  const metricsSource =
    getRecordField(source, ["metrics"]) ??
    getRecordField(source, ["telemetry"]);

  const agentId =
    getStringField(source, ["agentId", "agent_id"]) ??
    getStringField(data, ["agentId", "agent_id"]) ??
    (envelope ? getStringField(envelope, ["agentId", "agent_id"]) : null);

  if (!agentId) return null;

  const status = getStringField(source, ["status", "state"]);
  if (status) {
    const normalizedStatus = normalizeEventType(status);
    if (normalizedStatus === "offline" || normalizedStatus === "disconnected") {
      return null;
    }
  }

  const getMetric = (keys: string[]) =>
    getNumberField(source, keys) ??
    (metricsSource ? getNumberField(metricsSource, keys) : undefined);

  const ipAddress =
    getStringField(source, ["ipAddress", "ip", "ip_address"]) ??
    getStringField(data, ["ipAddress", "ip", "ip_address"]);

  const clientId =
    getStringField(source, ["clientId", "client_id"]) ??
    getStringField(data, ["clientId", "client_id"]) ??
    (envelope ? getStringField(envelope, ["clientId", "client_id"]) : null);

  const siteId =
    getStringField(source, ["siteId", "site_id"]) ??
    getStringField(data, ["siteId", "site_id"]) ??
    (envelope ? getStringField(envelope, ["siteId", "site_id"]) : null);

  const timestampUtc =
    getStringField(source, ["timestampUtc", "timestamp_utc", "timestamp"]) ??
    getStringField(data, ["timestampUtc", "timestamp_utc", "timestamp"]) ??
    (envelope
      ? getStringField(envelope, ["timestampUtc", "timestamp_utc", "timestamp"])
      : null);

  // loggedUser: "" = agent novo sem sessão (mostra "—"); ausente = agent antigo
  // (cai para o último usuário conhecido).
  const loggedUserRaw =
    getStringFieldAllowEmpty(source, ["loggedUser", "logged_user"]) ??
    getStringFieldAllowEmpty(data, ["loggedUser", "logged_user"]);
  const loggedUserSince =
    getStringField(source, ["loggedUserSince", "logged_user_since"]) ??
    getStringField(data, ["loggedUserSince", "logged_user_since"]) ??
    undefined;

  const hasGraphicalSession =
    getBoolField(source, ["hasGraphicalSession", "has_graphical_session"]) ??
    getBoolField(data, ["hasGraphicalSession", "has_graphical_session"]);
  const displayServerRaw =
    getStringFieldAllowEmpty(source, ["displayServer", "display_server"]) ??
    getStringFieldAllowEmpty(data, ["displayServer", "display_server"]);
  const displayServer =
    displayServerRaw !== null
      ? (displayServerRaw.trim() || null)
      : hasGraphicalSession === false
        ? null
        : undefined;

  return {
    agentId,
    status: "Online",
    clientId: clientId ?? undefined,
    siteId: siteId ?? undefined,
    ipAddress: ipAddress ?? undefined,
    hostname:
      getStringField(source, ["hostname", "hostName", "host_name"]) ??
      getStringField(data, ["hostname", "hostName", "host_name"]) ??
      undefined,
    agentVersion:
      getStringField(source, ["agentVersion", "agent_version", "version"]) ??
      getStringField(data, ["agentVersion", "agent_version", "version"]) ??
      undefined,
    loggedUser: loggedUserRaw === null ? undefined : loggedUserRaw.trim(),
    loggedUserSince,
    cpuPercent: getMetric(["cpuPercent", "cpu_percent", "cpu"]),
    memoryPercent: getMetric([
      "memoryPercent",
      "memory_percent",
      "ramPercent",
      "ram_percent",
    ]),
    diskPercent: getMetric(["diskPercent", "disk_percent"]),
    memoryTotalGb: getMetric([
      "memoryTotalGb",
      "memory_total_gb",
      "totalMemoryGb",
    ]),
    memoryUsedGb: getMetric(["memoryUsedGb", "memory_used_gb", "usedMemoryGb"]),
    diskTotalGb: getMetric(["diskTotalGb", "disk_total_gb", "totalDiskGb"]),
    diskUsedGb: getMetric(["diskUsedGb", "disk_used_gb", "usedDiskGb"]),
    diskReadPercent: getMetric(["diskReadPercent", "disk_read_percent"]),
    diskWritePercent: getMetric(["diskWritePercent", "disk_write_percent"]),
    diskResponseMs: getMetric(["diskResponseMs", "disk_response_ms"]),
    p2pPeers: getMetric(["p2pPeers", "p2p_peers"]),
    uptimeSeconds: getMetric(["uptimeSeconds", "uptime_seconds"]),
    processCount: getMetric(["processCount", "process_count"]),
    cpuTemperatureCelsius: getMetric(["cpuTemperatureCelsius", "cpu_temperature_celsius", "cpuTemp"]),
    // Energia (bateria × tomada). Booleans são lidos com distinção entre
    // ausente e false — o contrário esconderia o bloco de bateria de um
    // notebook real quando o agente ainda não reporta o campo.
    hasBattery: getBoolField(source, ["hasBattery", "has_battery"]),
    batteryPercent: getMetric(["batteryPercent", "battery_percent"]),
    batteryOnAc: getBoolField(source, ["batteryOnAc", "battery_on_ac", "onAc", "on_ac"]),
    batteryCharging: getBoolField(source, ["batteryCharging", "battery_charging", "charging"]),
    hasGraphicalSession,
    displayServer,
    timestampUtc: timestampUtc ?? undefined,
  };
}

function toHeartbeatEventData(
  envelope: Record<string, unknown>,
  eventData: Record<string, unknown> | null,
): Record<string, unknown> {
  if (eventData) {
    return eventData;
  }

  return envelope;
}

function describeKeys(record: Record<string, unknown> | null): string[] {
  if (!record) return [];
  return Object.keys(record);
}

function logDiscardedHeartbeat(
  normalizedType: string,
  envelope: Record<string, unknown>,
  payload: Record<string, unknown>,
) {
  natsDashboardLogger.debug("heartbeat descartado por payload inválido", {
    normalizedType,
    envelopeKeys: describeKeys(envelope),
    payloadKeys: describeKeys(payload),
  });
}

function toStatusChangedPayload(
  data: Record<string, unknown>,
): { agentId: string; status: AgentRealtimeStatus } | null {
  const agentId = getStringField(data, ["agentId"]);
  if (!agentId) return null;

  const rawStatus = getStringField(data, ["status"]);
  const normalizedStatus = normalizeEventType(rawStatus);
  if (normalizedStatus === "online") {
    return { agentId, status: "Online" };
  }
  if (normalizedStatus === "offline") {
    return { agentId, status: "Offline" };
  }

  return null;
}

function applyStatusUpdate(agent: Agent, status: AgentRealtimeStatus): Agent {
  const nowIso = new Date().toISOString();
  const lastSeenAt =
    status === "Online"
      ? nowIso
      : (agent.lastSeenAt ?? agent.lastSeen ?? nowIso);

  return {
    ...agent,
    status,
    isOnline: status === "Online",
    lastSeenAt,
    lastSeen: lastSeenAt,
    updatedAt: nowIso,
  };
}

function updateAgentInCollection(
  data: Agent[] | undefined,
  agentId: string,
  status: AgentRealtimeStatus,
  ipAddress?: string | null,
): Agent[] | undefined {
  if (!data) return data;
  let changed = false;
  const next = data.map((agent) => {
    if (agent.id !== agentId) return agent;
    changed = true;
    const updated = applyStatusUpdate(agent, status);
    if (ipAddress && !updated.lastIpAddress) {
      return { ...updated, lastIpAddress: ipAddress };
    }
    return updated;
  });
  return changed ? next : data;
}

export function useAgentStatusNats(
  enabled = true,
  scope: AgentRealtimeScope = GLOBAL_SCOPE,
) {
  const queryClient = useQueryClient();
  const scopeKey = describeScope(scope);
  const stableScope = useMemo(() => scope, [scopeKey]);

  useEffect(() => {
    if (!enabled || !NATS_ENABLED) {
      resetRealtimeUiStateIfIdle();
      return;
    }

    activeRealtimeStatusConsumers += 1;
    let disposed = false;
    const invalidateThrottled = createInvalidateThrottler(queryClient);

    const applyHeartbeat = (heartbeatData: AgentHeartbeat) => {
      const heartbeatAgentId = heartbeatData.agentId;
      const heartbeatIp = heartbeatData.ipAddress ?? null;

      heartbeatStore.setHeartbeat(heartbeatAgentId, heartbeatData);

      const metrics = extractHeartbeatMetrics(heartbeatData);

      const applyToCollection = (agent: Agent) => {
        if (agent.id !== heartbeatAgentId) return agent;
        const nowIso = new Date().toISOString();
        return {
          ...agent,
          status: "Online" as const,
          isOnline: true,
          lastSeenAt: nowIso,
          lastSeen: nowIso,
          updatedAt: nowIso,
          lastIpAddress: heartbeatIp ?? agent.lastIpAddress,
          loggedUser:
            heartbeatData.loggedUser !== undefined
              ? heartbeatData.loggedUser
              : agent.loggedUser,
          loggedUserSince:
            heartbeatData.loggedUserSince !== undefined
              ? heartbeatData.loggedUserSince
              : agent.loggedUserSince,
          hasGraphicalSession:
            heartbeatData.hasGraphicalSession !== undefined
              ? heartbeatData.hasGraphicalSession
              : agent.hasGraphicalSession,
          displayServer:
            heartbeatData.displayServer !== undefined
              ? heartbeatData.displayServer
              : agent.displayServer,
          heartbeatMetrics: metrics,
        };
      };

      queryClient.setQueryData<Agent | undefined>(
        ["agents", "detail", heartbeatAgentId],
        (current) => {
          if (!current) return current;
          const nowIso = new Date().toISOString();
          const updated: Agent = {
            ...current,
            status: "Online",
            isOnline: true,
            lastSeenAt: nowIso,
            lastSeen: nowIso,
            updatedAt: nowIso,
            loggedUser:
              heartbeatData.loggedUser !== undefined
                ? heartbeatData.loggedUser
                : current.loggedUser,
            loggedUserSince:
              heartbeatData.loggedUserSince !== undefined
                ? heartbeatData.loggedUserSince
                : current.loggedUserSince,
            hasGraphicalSession:
              heartbeatData.hasGraphicalSession !== undefined
                ? heartbeatData.hasGraphicalSession
                : current.hasGraphicalSession,
            displayServer:
              heartbeatData.displayServer !== undefined
                ? heartbeatData.displayServer
                : current.displayServer,
            heartbeatMetrics: metrics,
          };
          if (heartbeatIp && !updated.lastIpAddress) {
            updated.lastIpAddress = heartbeatIp;
          }
          return updated;
        },
      );

      queryClient.setQueriesData<Agent[]>(
        { queryKey: ["agents", "byClient"] },
        (current) => current?.map(applyToCollection),
      );

      queryClient.setQueriesData<Agent[]>(
        { queryKey: ["agents", "bySite"] },
        (current) => current?.map(applyToCollection),
      );

      if (isMissingFromLoadedClientLists(queryClient, heartbeatAgentId)) {
        if (heartbeatData.clientId) {
          invalidateThrottled(
            ["agents", "byClient", heartbeatData.clientId],
            2_000,
          );
        } else {
          invalidateThrottled(["agents", "byClient"], 2_000);
        }
        if (heartbeatData.siteId) {
          invalidateThrottled(["agents", "bySite", heartbeatData.siteId], 2_000);
        }
      }

      // IMPORTANTE: NÃO invalidar o prefixo ["agents"] a cada heartbeat!
      // O prefixo casa detail + hardware + softwarePage + softwareSnapshot —
      // com heartbeat a cada ~30s isso refetchava o lote completo da página
      // do agente de forma intermitente (incluindo a aba Aplicativos).
      // O heartbeat já é aplicado otimisticamente acima; aqui só reconciliamos
      // o detail do agente com o servidor, no máximo 1x por minuto.
      invalidateThrottled(["agents", "detail", heartbeatAgentId], 60_000);
      invalidateEventQueries("agentheartbeat", invalidateThrottled);
    };

    const handleDashboardEvent = (event: DashboardEvent) => {
      if (disposed) return;

      if (!isRecord(event)) return;

      const pong = parsePongMessage(event);
      if (pong) {
        setServerPongState(pong.overloaded, pong.observedAtUtc);
        return;
      }

      const eventEnvelope = event;
      const eventType = getStringField(eventEnvelope, ["eventType"]);
      const normalizedType = normalizeEventType(eventType);

      const eventData = eventEnvelope.data;
      const safeData = isRecord(eventData) ? eventData : null;

      natsDashboardLogger.log({
        eventType,
        normalizedType,
        hasData: Boolean(safeData),
      });

      if (isHeartbeatType(normalizedType)) {
        const heartbeatEventData = toHeartbeatEventData(
          eventEnvelope,
          safeData,
        );
        const heartbeatData = toHeartbeatPayload(
          heartbeatEventData,
          eventEnvelope,
        );
        if (!heartbeatData) {
          logDiscardedHeartbeat(
            normalizedType,
            eventEnvelope,
            heartbeatEventData,
          );
          return;
        }
        applyHeartbeat(heartbeatData);
        return;
      }

      if (isStatusChangedType(normalizedType)) {
        if (!safeData) return;

        const hasMaintenanceField =
          typeof safeData.maintenanceEnabled === "boolean" ||
          typeof safeData.maintenance_enabled === "boolean";
        const maintenanceEnabled =
          typeof safeData.maintenanceEnabled === "boolean"
            ? safeData.maintenanceEnabled
            : typeof safeData.maintenance_enabled === "boolean"
              ? safeData.maintenance_enabled
              : undefined;
        const maintenanceReason = getStringField(safeData, [
          "maintenanceReason",
          "maintenance_reason",
        ]);
        const maintenanceUntilUtc = getStringField(safeData, [
          "maintenanceUntilUtc",
          "maintenance_until_utc",
        ]);
        const maintenanceChangedAt = getStringField(safeData, [
          "maintenanceChangedAt",
          "maintenance_changed_at",
          "changedAtUtc",
        ]);

        const statusPayload = toStatusChangedPayload(safeData);
        const targetAgentId =
          statusPayload?.agentId ?? getStringField(safeData, ["agentId", "agent_id"]);

        if (!targetAgentId) return;

        const patchMaintenance = (agent: Agent): Agent => {
          if (!hasMaintenanceField || maintenanceEnabled === undefined) return agent;
          return {
            ...agent,
            maintenanceEnabled,
            maintenanceReason: maintenanceReason ?? (maintenanceEnabled ? agent.maintenanceReason : null),
            maintenanceUntilUtc: maintenanceEnabled ? (maintenanceUntilUtc ?? null) : null,
            maintenanceChangedAt: maintenanceChangedAt ?? agent.maintenanceChangedAt,
          };
        };

        if (statusPayload || hasMaintenanceField) {
          queryClient.setQueryData<Agent | undefined>(
            ["agents", "detail", targetAgentId],
            (current) => {
              if (!current) return current;
              const next = statusPayload ? applyStatusUpdate(current, statusPayload.status) : current;
              return patchMaintenance(next);
            },
          );

          queryClient.setQueriesData<Agent[]>(
            { queryKey: ["agents", "byClient"] },
            (current) => {
              const afterStatus = statusPayload
                ? updateAgentInCollection(current, targetAgentId, statusPayload.status)
                : current;
              if (!afterStatus || !hasMaintenanceField) return afterStatus;
              return afterStatus.map((a) => (a.id === targetAgentId ? patchMaintenance(a) : a));
            },
          );

          queryClient.setQueriesData<Agent[]>(
            { queryKey: ["agents", "bySite"] },
            (current) => {
              const afterStatus = statusPayload
                ? updateAgentInCollection(current, targetAgentId, statusPayload.status)
                : current;
              if (!afterStatus || !hasMaintenanceField) return afterStatus;
              return afterStatus.map((a) => (a.id === targetAgentId ? patchMaintenance(a) : a));
            },
          );
        }

        if (hasMaintenanceField) {
          invalidateThrottled(["sites"], 2_000);
        }

        const status = statusPayload?.status;
        if (status === "Offline") {
          heartbeatStore.removeHeartbeatIfStale(
            targetAgentId,
            HEARTBEAT_METRICS_TTL_MS,
          );
        }

        if (isMissingFromLoadedClientLists(queryClient, targetAgentId)) {
          const statusClientId =
            getStringField(safeData, ["clientId", "client_id"]) ??
            getStringField(eventEnvelope, ["clientId", "client_id"]);
          const statusSiteId =
            getStringField(safeData, ["siteId", "site_id"]) ??
            getStringField(eventEnvelope, ["siteId", "site_id"]);
          if (statusClientId) {
            invalidateThrottled(["agents", "byClient", statusClientId], 2_000);
          } else {
            invalidateThrottled(["agents", "byClient"], 2_000);
          }
          if (statusSiteId) {
            invalidateThrottled(["agents", "bySite", statusSiteId], 2_000);
          }
        }

        // Status change é raro (online↔offline): reconcilia só o detail do
        // agente afetado — nunca o prefixo ["agents"] inteiro.
        invalidateThrottled(["agents", "detail", targetAgentId], 5_000);
        invalidateEventQueries(normalizedType, invalidateThrottled);
        return;
      }

      if (isAgentLifecycleType(normalizedType)) {
        const payload = safeData ?? eventEnvelope;
        const lifecycleAgentId =
          getStringField(payload, ["agentId", "agent_id"]) ??
          getStringField(eventEnvelope, ["agentId", "agent_id"]);

        const clientIds = new Set<string>();
        const siteIds = new Set<string>();
        for (const key of [
          "clientId",
          "client_id",
          "previousClientId",
          "targetClientId",
        ]) {
          const val =
            getStringField(payload, [key]) ??
            getStringField(eventEnvelope, [key]);
          if (val) clientIds.add(val);
        }
        for (const key of [
          "siteId",
          "site_id",
          "previousSiteId",
          "targetSiteId",
        ]) {
          const val =
            getStringField(payload, [key]) ??
            getStringField(eventEnvelope, [key]);
          if (val) siteIds.add(val);
        }

        if (clientIds.size > 0) {
          for (const cid of clientIds) {
            invalidateThrottled(["agents", "byClient", cid], 500);
          }
        } else if (siteIds.size === 0) {
          invalidateThrottled(["agents", "byClient"], 500);
        }

        if (siteIds.size > 0) {
          for (const sid of siteIds) {
            invalidateThrottled(["agents", "bySite", sid], 500);
          }
        } else if (clientIds.size === 0) {
          invalidateThrottled(["agents", "bySite"], 500);
        }

        if (lifecycleAgentId) {
          invalidateThrottled(["agents", "detail", lifecycleAgentId], 500);
        }

        if (
          normalizedType === "agentdeleted" ||
          normalizedType === "agentrestored" ||
          normalizedType === "agentpurged"
        ) {
          invalidateThrottled(["agents", "deleted"], 500);
        }

        invalidateThrottled(
          ["realtime", "stats"],
          REALTIME_STATS_INVALIDATE_MIN_INTERVAL_MS,
        );
        return;
      }

      if (isCommandCompletedType(normalizedType)) {
        if (safeData) {
          const resultAgentId = getStringField(safeData, ["agentId"]);
          if (resultAgentId) {
            invalidateThrottled(["agents", "detail", resultAgentId], 500);
          }
        }

        invalidateEventQueries(normalizedType, invalidateThrottled);
        return;
      }

      if (isHardwareReportedType(normalizedType)) {
        if (safeData) {
          const hwAgentId = getStringField(safeData, ["agentId"]);
          if (hwAgentId) {
            // Update otimista: injeta os campos de hardware direto do evento NATS
            // no cache do React Query, sem esperar pelo refetch da API.
            queryClient.setQueryData<HardwareReport | undefined>(
              ["agents", "hardware", hwAgentId],
              (current) => {
                const existingHw =
                  current?.hardware ?? ({} as AgentHardwareInfo);
                return {
                  ...current,
                  hardware: {
                    ...existingHw,
                    processor:
                      getStringField(safeData, ["processor"]) ??
                      existingHw.processor ??
                      null,
                    processorCores:
                      getNumberField(safeData, ["processorCores"]) ??
                      existingHw.processorCores ??
                      null,
                    processorThreads:
                      getNumberField(safeData, ["processorThreads"]) ??
                      existingHw.processorThreads ??
                      null,
                    processorArchitecture:
                      getStringField(safeData, ["processorArchitecture"]) ??
                      existingHw.processorArchitecture ??
                      null,
                    totalMemoryBytes:
                      getNumberField(safeData, ["totalMemoryBytes"]) ??
                      existingHw.totalMemoryBytes ??
                      null,
                    machineScore:
                      getNumberField(safeData, ["machineScore"]) ??
                      existingHw.machineScore ??
                      null,
                    manufacturer:
                      getStringField(safeData, ["manufacturer"]) ??
                      existingHw.manufacturer ??
                      null,
                    model:
                      getStringField(safeData, ["model"]) ??
                      existingHw.model ??
                      null,
                    biosVersion:
                      getStringField(safeData, ["biosVersion"]) ??
                      existingHw.biosVersion ??
                      null,
                    serialNumber:
                      getStringField(safeData, ["serialNumber"]) ??
                      existingHw.serialNumber ??
                      null,
                  } as AgentHardwareInfo,
                } as HardwareReport;
              },
            );

            invalidateThrottled(["agents", "hardware", hwAgentId]);
          }
        }

        invalidateEventQueries(normalizedType, invalidateThrottled);
        return;
      }

      if (!normalizedType) return;
      invalidateEventQueries(normalizedType, invalidateThrottled);
    };

    const handleGlobalPong = (message: DashboardEvent) => {
      if (disposed) return;
      if (!isRecord(message)) return;

      const pong = parsePongMessage(message);
      if (!pong) return;

      natsGlobalPongLogger.log(pong);
      setServerPongState(pong.overloaded, pong.observedAtUtc);
    };

    const dashboardScope = toDashboardScope(stableScope);
    const dashboardSubjects = buildDashboardNatsSubjects(dashboardScope, {
      includeScopedFallbacks: true,
      includeSiteWildcardForClientScope: true,
      includeGlobalWildcardSubjects: true,
    });

    const subscriptions = new Map<string, (event: DashboardEvent) => void>();
    dashboardSubjects.forEach((subject) => {
      subscriptions.set(subject, handleDashboardEvent);
    });

    if (GLOBAL_PONG_SUBJECT) {
      subscriptions.set(GLOBAL_PONG_SUBJECT, handleGlobalPong);
    }

    const telemetryContext = {
      source: "frontend.nats.bootstrap",
      scope: describeScope(stableScope),
      subjectsRequested: subscriptions.size,
      authMode: NATS_AUTH_MODE,
    };

    const incompleteAgentScope = isIncompleteAgentScope(stableScope);

    natsLogger.log("Configurando serviço NATS:", {
      url: NATS_URL,
      enabled: NATS_ENABLED,
      scope: describeScope(stableScope),
      authMode: NATS_AUTH_MODE,
      scopeMode: incompleteAgentScope ? "preserve" : "replace",
    });
    const natsService = getNatsService({
      url: NATS_URL,
      enabled: NATS_ENABLED,
      authMode: NATS_AUTH_MODE,
      clientId:
        dashboardScope.level !== "global" ? dashboardScope.clientId : undefined,
      siteId:
        dashboardScope.level === "site" ? dashboardScope.siteId : undefined,
      scopeMode: incompleteAgentScope ? "preserve" : "replace",
    });

    let hasConnectedBefore = false;
    let needsReconcileOnReconnect = false;
    const unsubscribeConnectionState = natsService.onConnectionStateChange(
      (state) => {
        if (disposed) return;
        natsLogger.log("Estado da conexão mudou:", state);
        setNatsConnectionState(state);
        const diagnostics = natsService.getConnectionDiagnostics();
        setNatsConnectionDiagnostics(
          diagnostics.lastErrorType,
          diagnostics.lastErrorMessage,
          diagnostics.lastErrorAtUtc,
        );

        if (state === "connected") {
          if (hasConnectedBefore && needsReconcileOnReconnect) {
            needsReconcileOnReconnect = false;
            invalidateThrottled(["agents", "byClient"], 2_000);
            invalidateThrottled(["agents", "bySite"], 2_000);
          }
          hasConnectedBefore = true;
        } else if (
          hasConnectedBefore &&
          (state === "disconnected" ||
            state === "reconnecting" ||
            state === "auth_error")
        ) {
          needsReconcileOnReconnect = true;
        }
      },
    );

    let bootstrapStarted = false;
    const bootstrapTimer = window.setTimeout(() => {
      if (disposed) return;

      bootstrapStarted = true;
      natsTelemetryLogger.info({
        event: "bootstrap_start",
        ...telemetryContext,
        atUtc: new Date().toISOString(),
      });

      void (async () => {
        const connected = await natsService.connect();
        if (disposed) return;

        const diagnostics = natsService.getConnectionDiagnostics();
        setNatsConnectionDiagnostics(
          diagnostics.lastErrorType,
          diagnostics.lastErrorMessage,
          diagnostics.lastErrorAtUtc,
        );

        if (!connected) {
          natsLogger.warn(
            "Conexão não estabelecida. Bootstrap de subscriptions abortado.",
            diagnostics,
          );
          natsTelemetryLogger.warn({
            event: "bootstrap_connect_failed",
            ...telemetryContext,
            diagnostics,
          });
          return;
        }

        natsLogger.log("Conectado. Inscrevendo subjects...");

        const activeSubjects: string[] = [];
        const blockedSubjects: string[] = [];
        const failedSubjects: string[] = [];
        for (const [subject, handler] of subscriptions) {
          // B5: o cleanup pode ter rodado durante os awaits anteriores —
          // sem este guard, listeners órfãos ficavam registrados no serviço.
          if (disposed) break;
          if (!natsService.canSubscribeToSubject(subject)) {
            natsLogger.debug(
              "Subject fora da allow-list do token, ignorando:",
              subject,
            );
            blockedSubjects.push(subject);
            continue;
          }

          const subscribed = await natsService.subscribe(subject, handler, {
            connectIfNeeded: false,
          });
          if (subscribed) {
            activeSubjects.push(subject);
          } else {
            failedSubjects.push(subject);
          }
        }

        natsLogger.log("Subscriptions ativas:", activeSubjects);
        natsTelemetryLogger.info({
          event: "bootstrap_subscriptions_result",
          ...telemetryContext,
          connected,
          activeCount: activeSubjects.length,
          blockedCount: blockedSubjects.length,
          failedCount: failedSubjects.length,
          activeSubjects,
          blockedSubjects,
          failedSubjects,
        });
      })();
    }, BOOTSTRAP_DEBOUNCE_MS);

    return () => {
      disposed = true;
      window.clearTimeout(bootstrapTimer);
      natsLogger.log("Cleanup: removendo subscriptions.");
      unsubscribeConnectionState();
      subscriptions.forEach((handler, subject) => {
        natsService.unsubscribe(subject, handler);
      });
      activeRealtimeStatusConsumers -= 1;
      resetRealtimeUiStateIfIdle();
      if (bootstrapStarted) {
        natsTelemetryLogger.info({
          event: "bootstrap_cleanup",
          ...telemetryContext,
        });
      }
      natsLogger.log("Cleanup concluído.");
    };
  }, [enabled, queryClient, scopeKey, stableScope]);
}
