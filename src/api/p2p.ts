import { api, type ApiRequestInit } from "./client";
import type { AutomationScopeDispatchResult, AutomationTaskDetail } from "./types";

export type P2PScope = "global" | "tenant" | "site" | "agent";

export interface P2PQueryScope {
  scope: P2PScope;
  tenantId?: string;
  siteId?: string;
  agentId?: string;
}

export interface P2POverviewParams extends P2PQueryScope {
  /** Janela em horas (24/168/720). O endpoint /ops/p2p/overview espera `windowHours`. */
  windowHours?: number;
}

export interface P2POverviewResponse {
  scope: P2PScope | string;
  scopeId?: string | null;
  window: string;
  kpis: {
    activeAgents: number;
    activeSeeders: number;
    /** Percentual 0..100 (consistente com o dashboard). */
    replicationSuccessRate: number;
    /** Replicações iniciadas na janela (delta cumulativo). */
    replicationsStartedDelta?: number;
    /** Replicações concluídas com sucesso na janela. */
    replicationsSucceededDelta?: number;
    bytesServedDelta: number;
    bytesDownloadedDelta: number;
    /** Pré-cargas evitadas na janela por o pacote já estar em estado final. */
    preloadSkippedFinalStateDelta?: number;
    queuePressure: number;
    artifactsWithPeers: number;
    lastTelemetryAtUtc?: string | null;
  };
  health: string;
  updatedAtUtc: string;
}

export interface P2PTimeseriesPoint {
  tsUtc: string;
  value: number;
}

export interface P2PTimeseriesResponse {
  metric: string;
  unit: string;
  points: P2PTimeseriesPoint[];
  summary: {
    min: number;
    max: number;
    avg: number;
    p95: number;
    total: number;
  };
}

export interface P2PAgentsRankingItem {
  agentId: string;
  siteId: string;
  clientId?: string | null;
  healthScore: number;
  replicationsStartedDelta: number;
  successRate: number;
  failureRate: number;
  bytesServedDelta: number;
  bytesDownloadedDelta: number;
  activeReplicationsAvg: number;
  queuedReplicationsAvg: number;
  lastTelemetryAtUtc?: string | null;
}

export interface P2PAgentsRankingParams {
  scope: P2PScope;
  tenantId?: string;
  siteId?: string;
  window?: string;
  sortBy?: string;
}

export type P2PAgentsRankingResponse = P2PAgentsRankingItem[];

export interface P2PSeedPlanItem {
  siteId?: string;
  totalAgents: number;
  configuredPercent: number;
  minSeeds: number;
  selectedSeeds: number;
  generatedAtUtc: string;
}

export type P2PSeedPlanResponse = P2PSeedPlanItem[];

export interface P2PTimeseriesParams extends P2PQueryScope {
  metric: string;
  interval?: string;
  from?: string;
  to?: string;
  fromUtc?: string;
  toUtc?: string;
}

function toTimeseriesQuery(params: P2PTimeseriesParams) {
  const { from, fromUtc, to, toUtc, ...rest } = params;

  return {
    ...rest,
    from: from ?? fromUtc,
    to: to ?? toUtc,
  };
}

function withoutAgentId<T extends { agentId?: unknown }>(
  params: T,
): Omit<T, "agentId"> {
  const { agentId: _agentId, ...rest } = params;
  return rest;
}

export interface P2pPreloadPackageInput {
  packageId: string;
  actionType?: string;
  installationType?: "winget" | "custom";
  version?: string | null;
  force?: boolean;
  pin?: boolean;
  respectMaintenanceWindow?: boolean;
}

export interface P2pPreloadRequest {
  action?: "preload" | "cancel" | "pin" | "unpin";
  packages: P2pPreloadPackageInput[];
}

export interface P2pPreloadScopeRequest extends P2pPreloadRequest {
  clientId?: string | null;
  siteId?: string | null;
  agentIds?: string[];
  includeTags?: string[];
  excludeTags?: string[];
  saveAsCampaign?: boolean;
  campaignName?: string;
  readinessThresholdPercent?: number;
  pinArtifact?: boolean;
  respectMaintenanceWindow?: boolean;
}

export interface UpdateP2pPreloadCampaignRequest {
  name?: string;
  actionType?: string;
  forceCache?: boolean;
  pinArtifact?: boolean;
  respectMaintenanceWindow?: boolean;
  readinessThresholdPercent?: number;
  includeTags?: string[];
  excludeTags?: string[];
}

export interface P2pPreloadCampaign {
  id: string;
  name: string;
  packageId: string;
  installationType: "winget" | "custom" | string;
  version?: string | null;
  actionType?: string | null;
  forceCache: boolean;
  pinArtifact: boolean;
  respectMaintenanceWindow: boolean;
  readinessThresholdPercent: number;
  scopeType: string;
  clientId?: string | null;
  siteId?: string | null;
  includeTags: string[];
  excludeTags: string[];
  totalTargeted: number;
  dispatchedCount: number;
  queuedCount: number;
  cachedCount: number;
  pendingCount: number;
  readinessPercent: number;
  thresholdReached: boolean;
  status: "active" | "ready" | "converted" | "cancelled" | string;
  linkedTaskId?: string | null;
  createdBy?: string | null;
  createdAtUtc: string;
  lastDispatchedAtUtc?: string | null;
  updatedAtUtc: string;
  linkedTaskDeleted?: boolean;
}

export interface P2pPreloadCampaignAgentDetail {
  agentId: string;
  hostname: string;
  isOnline: boolean;
  cached: boolean;
  cachedLastSeenAt?: string | null;
  lastCommandStatus?: string | null;
  lastCommandAt?: string | null;
  lastCommandOutput?: string | null;
  lastCommandError?: string | null;
}

export interface P2pPreloadCampaignDetail {
  campaign: P2pPreloadCampaign;
  agents: P2pPreloadCampaignAgentDetail[];
}

export interface P2pPreloadHistoryItem {
  commandId: string;
  agentId: string;
  hostname: string;
  action: string;
  packageIds: string[];
  status: string;
  createdAt: string;
  completedAt?: string | null;
  result?: string | null;
  errorMessage?: string | null;
}

export interface P2pPreloadAgentStatusItem {
  agentId: string;
  hostname: string;
  isOnline: boolean;
  cached: boolean;
  lastSeenAt?: string | null;
}

export interface P2pPreloadStatusResponse {
  packageId: string;
  installationType: "winget" | "custom" | string;
  version?: string | null;
  artifactKey: string;
  totalAgents: number;
  cachedCount: number;
  pendingCount: number;
  agents: P2pPreloadAgentStatusItem[];
}

const BASE = "/api/v1/ops/p2p";
const AGENTS_BASE = "/api/v1/agents";
const OPS_BASE = "/api/v1/automation/operations";

export const p2pApi = {
  getOverview: (params: P2POverviewParams, init?: ApiRequestInit) =>
    api.get<P2POverviewResponse>(
      `${BASE}/overview`,
      params as unknown as Record<string, unknown>,
      init,
    ),

  getTimeseries: (params: P2PTimeseriesParams) =>
    api.get<P2PTimeseriesResponse>(
      `${BASE}/timeseries`,
      toTimeseriesQuery(params) as unknown as Record<string, unknown>,
    ),

  getAgentsRanking: (params: P2PAgentsRankingParams) =>
    api.get<P2PAgentsRankingResponse>(
      `${BASE}/agents/ranking`,
      params as unknown as Record<string, unknown>,
    ),

  getSeedPlan: (params: P2PQueryScope) =>
    api.get<P2PSeedPlanResponse>(
      `${BASE}/seed-plan`,
      withoutAgentId(params) as unknown as Record<string, unknown>,
    ),

  preloadAgent: (agentId: string, request: P2pPreloadRequest) =>
    api.post<{ preload: string }>(`${AGENTS_BASE}/${agentId}/p2p/preload`, request),

  preloadForClient: (clientId: string, request: P2pPreloadScopeRequest) =>
    api.post<AutomationScopeDispatchResult>(`${OPS_BASE}/clients/${clientId}/p2p/preload`, request),

  preloadForSite: (clientId: string, siteId: string, request: P2pPreloadScopeRequest) =>
    api.post<AutomationScopeDispatchResult>(`${OPS_BASE}/clients/${clientId}/sites/${siteId}/p2p/preload`, request),

  preloadFleet: (request: P2pPreloadScopeRequest) =>
    api.post<AutomationScopeDispatchResult>(`${OPS_BASE}/p2p/preload`, request),

  getPreloadStatus: (params: {
    packageId: string;
    installationType?: "winget" | "custom";
    version?: string | null;
    scope?: string;
    tenantId?: string;
    siteId?: string;
    agentIds?: string[];
  }) => api.get<P2pPreloadStatusResponse>(`${BASE}/preload-status`, params as unknown as Record<string, unknown>),

  listCampaigns: (params?: { clientId?: string; siteId?: string; status?: string }) =>
    api.get<P2pPreloadCampaign[]>(`${BASE}/campaigns`, params as unknown as Record<string, unknown> | undefined),

  retryCampaignPending: (campaignId: string) =>
    api.post<AutomationScopeDispatchResult>(`${BASE}/campaigns/${campaignId}/retry-pending`),

  cancelCampaign: (campaignId: string) =>
    api.post<P2pPreloadCampaign>(`${BASE}/campaigns/${campaignId}/cancel`),

  convertCampaignToPolicy: (
    campaignId: string,
    body?: { policyName?: string; triggerImmediate?: boolean; triggerOnAgentCheckIn?: boolean },
  ) => api.post<AutomationTaskDetail>(`${BASE}/campaigns/${campaignId}/convert-to-policy`, body ?? {}),

  updateCampaign: (campaignId: string, body: UpdateP2pPreloadCampaignRequest) =>
    api.put<P2pPreloadCampaign>(`${BASE}/campaigns/${campaignId}`, body),

  getCampaignDetail: (campaignId: string) =>
    api.get<P2pPreloadCampaignDetail>(`${BASE}/campaigns/${campaignId}`),

  deleteCampaign: (campaignId: string) =>
    api.del<void>(`${BASE}/campaigns/${campaignId}`),

  listPreloadHistory: (params?: { agentId?: string; limit?: number }) =>
    api.get<P2pPreloadHistoryItem[]>(
      `${BASE}/preload-history`,
      params as unknown as Record<string, unknown> | undefined,
    ),
};
